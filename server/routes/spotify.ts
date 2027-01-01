import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { APP_URL, IS_PROD } from '../config';
import { get, run } from '../db';
import { requireAuth } from '../lib/auth';
import { asyncRoute, HttpError, parseBody } from '../lib/http';

export const spotifyRouter=Router();
const clientId=process.env.SPOTIFY_CLIENT_ID || '', secret=process.env.SPOTIFY_CLIENT_SECRET || '';
function key(){
  const k=Buffer.from(process.env.SPOTIFY_TOKEN_KEY || '', 'base64');
  if(k.length!==32)throw new HttpError(503,'Spotify connection is not configured.');
  return k;
}
function encrypt(value:unknown){
  const iv=crypto.randomBytes(12), c=crypto.createCipheriv('aes-256-gcm',key(),iv);
  const bytes=Buffer.concat([c.update(JSON.stringify(value),'utf8'),c.final()]);
  return Buffer.concat([iv,c.getAuthTag(),bytes]).toString('base64');
}
function decrypt(value:string):Token{
  const b=Buffer.from(value,'base64'), d=crypto.createDecipheriv('aes-256-gcm',key(),b.subarray(0,12));
  d.setAuthTag(b.subarray(12,28));
  return JSON.parse(Buffer.concat([d.update(b.subarray(28)),d.final()]).toString('utf8')) as Token;
}
type Token={access_token:string;refresh_token:string;expires_at:number};
const callback=()=>new URL('/api/spotify/callback',APP_URL).toString();
function configured(){return !!(clientId&&secret&&Buffer.from(process.env.SPOTIFY_TOKEN_KEY||'','base64').length===32);}
async function exchange(params:Record<string,string>){
  const r=await fetch('https://accounts.spotify.com/api/token',{method:'POST',headers:{
    Authorization:'Basic '+Buffer.from(clientId+':'+secret).toString('base64'),'Content-Type':'application/x-www-form-urlencoded'
  },body:new URLSearchParams(params)});
  if(!r.ok)throw new HttpError(502,'Spotify authorization failed. Reconnect your account.');
  return await r.json() as {access_token:string;refresh_token?:string;expires_in:number};
}
function storeToken(member:string,t:Token){
  run('INSERT INTO life_spotify_tokens (member_id,ciphertext) VALUES (?,?) ON CONFLICT(member_id) DO UPDATE SET ciphertext=excluded.ciphertext,updated_at=now()',member,encrypt(t));
}
spotifyRouter.get('/catalog',asyncRoute(async (_req,res)=>{
  res.json({configured:configured()});
}));
const artworkCache=new Map<string,{data:{title:string;thumbnail_url:string};at:number}>();
spotifyRouter.get('/artwork/:id',asyncRoute(async (req,res)=>{
  const id=req.params.id;
  if(!/^[A-Za-z0-9]{22}$/.test(id))throw new HttpError(400,'Invalid playlist.');
  const cached=artworkCache.get(id);
  if(cached && Date.now()-cached.at<3600000){res.json(cached.data);return;}
  const r=await fetch('https://open.spotify.com/oembed?url='+encodeURIComponent('https://open.spotify.com/playlist/'+id),{signal:AbortSignal.timeout(8000)});
  if(!r.ok)throw new HttpError(502,'Artwork unavailable.');
  const data=await r.json() as {title:string;thumbnail_url:string};
  if(artworkCache.size>100)artworkCache.clear();
  artworkCache.set(id,{data,at:Date.now()});res.json(data);
}));
spotifyRouter.get('/connect',requireAuth,asyncRoute(async (req,res)=>{
  if(!configured())throw new HttpError(503,'Spotify connection is not configured.');
  const state=crypto.randomBytes(32).toString('base64url');
  res.cookie('thrive_spotify_state',state,{httpOnly:true,sameSite:'lax',secure:IS_PROD&&APP_URL.startsWith('https:'),path:'/api/spotify',maxAge:600000});
  const url=new URL('https://accounts.spotify.com/authorize');
  for(const [k,v] of Object.entries({client_id:clientId,response_type:'code',redirect_uri:callback(),state,
    scope:'user-read-currently-playing user-read-playback-state user-modify-playback-state'}))url.searchParams.set(k,v);
  res.redirect(url.toString());
}));
spotifyRouter.get('/callback',requireAuth,asyncRoute(async (req,res)=>{
  const state=String(req.query.state||''), stored=String(req.cookies?.thrive_spotify_state||'');
  res.clearCookie('thrive_spotify_state',{path:'/api/spotify'});
  if(!/^[A-Za-z0-9_-]+$/.test(state)||state.length!==stored.length||!crypto.timingSafeEqual(Buffer.from(state),Buffer.from(stored))||!req.query.code||!configured()){
    res.redirect('/app/music?connection=failed');return;
  }
  const t=await exchange({grant_type:'authorization_code',code:String(req.query.code),redirect_uri:callback()});
  if(!t.refresh_token)throw new HttpError(502,'Spotify did not return a refresh token.');
  storeToken(req.member!.id,{access_token:t.access_token,refresh_token:t.refresh_token,expires_at:Date.now()+t.expires_in*1000});
  res.redirect('/app/music?connection=ok');
}));
spotifyRouter.use(requireAuth);
async function access(member:string){
  const row=get<{ciphertext:string}>('SELECT ciphertext FROM life_spotify_tokens WHERE member_id=?',member);
  if(!row)throw new HttpError(409,'Connect Spotify first.');
  let t=decrypt(row.ciphertext);
  if(t.expires_at<Date.now()+30000){
    const n=await exchange({grant_type:'refresh_token',refresh_token:t.refresh_token});
    t={access_token:n.access_token,refresh_token:n.refresh_token||t.refresh_token,expires_at:Date.now()+n.expires_in*1000};storeToken(member,t);
  }
  return t.access_token;
}
spotifyRouter.get('/status',asyncRoute(async (req,res)=>{
  res.json({configured:configured(),connected:!!get('SELECT member_id FROM life_spotify_tokens WHERE member_id=?',req.member!.id)});
}));
spotifyRouter.get('/playing',asyncRoute(async (req,res)=>{
  const token=await access(req.member!.id);
  const r=await fetch('https://api.spotify.com/v1/me/player/currently-playing',{headers:{Authorization:'Bearer '+token}});
  if(r.status===204){res.json({playing:false,track:null});return;}
  if(!r.ok)throw new HttpError(502,'Spotify playback is unavailable.');
  const v=await r.json() as any;
  res.json({playing:!!v.is_playing,track:v.item?{name:v.item.name,artist:v.item.artists?.map((a:any)=>a.name).join(', '),image:v.item.album?.images?.[0]?.url,url:v.item.external_urls?.spotify}:null});
}));
spotifyRouter.post('/control',asyncRoute(async (req,res)=>{
  const {action}=parseBody(z.object({action:z.enum(['play','pause','next','previous'])}),req.body);
  const token=await access(req.member!.id), r=await fetch('https://api.spotify.com/v1/me/player/'+action,{
    method:action==='next'||action==='previous'?'POST':'PUT',headers:{Authorization:'Bearer '+token}
  });
  if(!r.ok)throw new HttpError(409,'Playback requires an eligible Spotify account and active device.');
  res.json({ok:true});
}));
spotifyRouter.post('/disconnect',asyncRoute(async (req,res)=>{
  run("UPDATE life_spotify_tokens SET ciphertext='' WHERE member_id=?",req.member!.id);
  // Remove only the connection credential, keeping all personal records.
  run('DELETE FROM life_spotify_tokens WHERE member_id=?',req.member!.id);
  res.json({ok:true});
}));
