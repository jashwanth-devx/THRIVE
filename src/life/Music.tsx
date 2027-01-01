import { useEffect, useState } from 'react';
import { ExternalLink, Music2, Pause, Play, SkipBack, SkipForward, X } from 'lucide-react';
import { api, errorMessage } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { useLife } from '../context/LifeContext';

const collections=[
  ['Deep Focus','19btKKOB255dgQsBhN4knw','Soundscapes'],
  ['Coding','6jrrCrrx8TtXMkegxPXpn1','Chillhop Music'],
  ['Study','37i9dQZF1DX9sIqqvKsjG8','Spotify'],
  ['Workout','37i9dQZF1DX70RN3TfWWJh','Spotify'],
  ['Morning Motivation','37i9dQZF1DXc5e2bJhV6pu','Spotify'],
  ['Lo-fi','3BK1GzU4I3eBQ4qY8mcMtv','Robby Ch'],
  ['Relaxation','6VBXGtBloLEBnJNfN48mlM','Rest & Relaxation'],
  ['Sleep','2QQzaLB8Wc9ZvQjS9WV5Qy','Calmly'],
  ['Instrumental','0kGwBArUpfzJ56buuMmtHr','Soothe Sounds'],
];
export function MusicPage(){
  const [covers,setCovers]=useState<Record<string,string>>({});
  const {user}=useAuth(),{signIn}=useLife(),toast=useToast();
  const [status,setStatus]=useState<{configured:boolean;connected:boolean}|null>(null);
  const [track,setTrack]=useState<{name:string;artist:string;image?:string;url?:string}|null>(null),[playing,setPlaying]=useState(false);
  const refresh=async()=>{
    if(!user)return;
    try{
      const s=await api<{configured:boolean;connected:boolean}>('/api/spotify/status');setStatus(s);
      if(s.connected){const p=await api<{track:typeof track;playing:boolean}>('/api/spotify/playing');setTrack(p.track);setPlaying(p.playing);window.dispatchEvent(new Event('thrive-spotify-refresh'));}
    }catch(e){toast.error(errorMessage(e));}
  };
  useEffect(()=>{void refresh();},[user?.id]);
  useEffect(()=>{
    let live=true;
    for(const [,id] of collections) void fetch('/api/spotify/artwork/'+id)
      .then(r=>r.ok?r.json():null).then(v=>{if(live&&v?.thumbnail_url)setCovers(c=>({...c,[id]:v.thumbnail_url}));}).catch(()=>{});
    return ()=>{live=false;};
  },[]);
  async function control(action:string){
    try{await api('/api/spotify/control',{body:{action}});await refresh();}catch(e){toast.error(errorMessage(e));}
  }
  return <>
    <div className="life-panel life-music-intro"><Music2 size={24}/><div><h2>Sound for your routine</h2><p>Explore real Spotify collections. Playback is provided by Spotify.</p></div>
      <button className="life-button" onClick={()=>{if(!user)signIn();else if(status?.configured)location.assign('/api/spotify/connect');else toast.info('Spotify account connection is not configured. Embeds remain available.');}}>{status?.connected?'Reconnect Spotify':'Connect Spotify'}</button>
    </div>
    {status?.connected&&<div className="life-panel life-music-intro">
      {track?.image&&<img className="track-cover" src={track.image} alt=""/>}
      <div><h3>{track?.name||'No active track'}</h3><p>{track?.artist||'Open Spotify on an eligible playback device.'}</p></div>
      <div className="life-actions">{(['previous',playing?'pause':'play','next'] as string[]).map((a,i)=>{
        const Icon=[SkipBack,playing?Pause:Play,SkipForward][i];return <button key={a} className="life-icon" aria-label={a} onClick={()=>void control(a)}><Icon size={17}/></button>;
      })}</div>
      <button className="life-link" onClick={()=>void api('/api/spotify/disconnect',{body:{}}).then(()=>{setStatus(s=>s&&({...s,connected:false}));setTrack(null);window.dispatchEvent(new Event('thrive-spotify-refresh'));}).catch(e=>toast.error(errorMessage(e)))}>Disconnect</button>
    </div>}
    <div className="life-grid">{collections.map(([name,id,creator])=><article className="life-panel music-card" key={id}>
      {covers[id]?<img src={covers[id]} alt={name+' playlist artwork'} loading="lazy"/>:<div className="music-cover-empty"><Music2 size={32}/></div>}
      <div><span className="life-eyebrow">{name}</span><h3>{creator}</h3>
      <div className="life-actions"><button className="life-button" onClick={()=>window.dispatchEvent(new CustomEvent('thrive-playlist',{detail:id}))}><Play size={15}/> Embed</button>
      <a className="life-icon" aria-label={'Open '+name+' on Spotify'} href={'https://open.spotify.com/playlist/'+id} target="_blank" rel="noreferrer"><ExternalLink size={16}/></a></div></div>
    </article>)}</div>

  </>;
}

export function FloatingSpotify(){
  const {user}=useAuth(),toast=useToast();
  const [selected,setSelected]=useState('');
  const [playback,setPlayback]=useState<{playing:boolean;track:{name:string;artist:string;image?:string;url?:string}|null}|null>(null);
  useEffect(()=>{
    const onSelect=(e:Event)=>setSelected((e as CustomEvent<string>).detail);
    window.addEventListener('thrive-playlist',onSelect);
    return ()=>window.removeEventListener('thrive-playlist',onSelect);
  },[]);
  useEffect(()=>{
    let live=true;
    setPlayback(null);
    if(!user)return;
    let timer:ReturnType<typeof setInterval>|undefined;
    const refresh=async()=>{
      try{const p=await api<{playing:boolean;track:{name:string;artist:string;image?:string;url?:string}|null}>('/api/spotify/playing');if(live)setPlayback(p);}
      catch{if(live)setPlayback(null);}
    };
    void api<{connected:boolean}>('/api/spotify/status').then(s=>{
      if(live&&s.connected){void refresh();timer=setInterval(()=>void refresh(),30000);}
    }).catch(()=>{});
    const reconnect=()=>void refresh();
    window.addEventListener('thrive-spotify-refresh',reconnect);
    return ()=>{live=false;if(timer)clearInterval(timer);window.removeEventListener('thrive-spotify-refresh',reconnect);};
  },[user?.id]);
  async function control(action:string){
    try{
      await api('/api/spotify/control',{body:{action}});
      setPlayback(await api('/api/spotify/playing'));
    }catch(e){toast.error(errorMessage(e));}
  }
  if(selected)return <div className="spotify-float"><button className="life-icon" aria-label="Close Spotify player" onClick={()=>setSelected('')}><X size={16}/></button>
    <iframe title="Spotify playlist player" src={'https://open.spotify.com/embed/playlist/'+selected+'?theme=0'} width="100%" height="152" allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture" loading="lazy"/>
  </div>;
  if(!playback?.track)return null;
  return <div className="spotify-float spotify-mini" aria-label="Spotify playback">
    {playback.track.image&&<img src={playback.track.image} alt=""/>}
    <div className="spotify-mini-title"><strong>{playback.track.name}</strong><span>{playback.track.artist}</span></div>
    <div className="life-actions">{(['previous',playback.playing?'pause':'play','next'] as string[]).map((a,i)=>{
      const Icon=[SkipBack,playback.playing?Pause:Play,SkipForward][i];
      return <button key={a} className="life-icon" aria-label={a} onClick={()=>void control(a)}><Icon size={16}/></button>;
    })}</div>
  </div>;
}
