import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { createServer as createNetServer } from 'node:net';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';

async function freePort(){
  const s=createNetServer();await new Promise(r=>s.listen(0,'127.0.0.1',r));
  const p=s.address().port;await new Promise(r=>s.close(r));return p;
}
const ids=['11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222'];
const emails=['one@example.test','two@example.test'];
test('THRIVE isolated PostgreSQL and HTTP flows', {timeout:180000}, async t=>{
  const db=await PGlite.create();
  let socket,child,auth;
  t.after(async()=>{
    if(child){child.kill();await new Promise(r=>child.once('exit',r));}
    if(auth)await new Promise(r=>auth.close(r));
    if(socket)await socket.stop();
    await db.close();
  });
  await db.exec(`create role anon; create role authenticated;
    create schema auth; create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    grant usage on schema auth to authenticated,anon;
    create schema storage;
    create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
    create table storage.objects(id text,bucket_id text,name text);`);
  for(const file of ['202612300001_initial_schema.sql','202612300002_rls_and_storage.sql','20270101080509_life_os_private_records.sql','20270101081012_life_savings_history.sql','20270101081327_preserve_habit_checkins.sql','20270101082139_life_active_member_policies.sql','20270101090937_disable_financial_attachment_writes.sql','20270101120000_growth_features.sql']){
    await db.exec((await readFile('supabase/migrations/'+file,'utf8')).replace(/create extension if not exists pgcrypto;/gi,''));
  }
  for(let i=0;i<2;i++){
    await db.query('insert into auth.users(id) values ($1)',[ids[i]]);
    await db.query(`insert into profiles(id,auth_user_id,email,password_hash,display_name,username,role,status,joined_at,updated_at)
      values ($1,$2,$3,'supabase-auth',$4,$4,'member','active',now(),now())`,['member-'+i,ids[i],emails[i],'member'+i]);
  }
  // The restrictive policies block proof writes while leaving existing objects untouched.
  await db.exec(`alter table storage.objects enable row level security;
    grant usage on schema storage to authenticated;
    grant select,insert,update,delete on storage.objects to authenticated;
    create policy test_allow_storage on storage.objects for all to authenticated using (true) with check (true);
    insert into storage.objects(id,bucket_id,name) values ('old','proofs','historical.png');
    set role authenticated;`);
  await assert.rejects(db.exec("insert into storage.objects values ('new','proofs','new.png')"),/row-level security/i);
  await db.exec("insert into storage.objects values ('avatar','avatars','avatar.png')");
  await db.exec("delete from storage.objects where id='old'");
  await db.exec("reset role");
  assert.equal((await db.query("select count(*)::int as n from storage.objects where id='old'")).rows[0].n,1);
  await db.query("insert into exchange_rates values ('rate','USD','INR',85,current_date::text,'test',now())");
  await db.exec("set role authenticated; select set_config('request.jwt.claim.sub','"+ids[0]+"',false)");
  await assert.rejects(db.exec("update profiles set xp=999999"),/permission denied/i);
  await assert.rejects(db.exec("select * from transactions"),/permission denied/i);
  await assert.rejects(db.exec("select * from public_leaderboard"),/permission denied/i);
  await db.exec("reset role");
  const socketPort=await freePort();
  socket=new PGLiteSocketServer({db,port:socketPort,host:'127.0.0.1'});
  await socket.start();
  auth=createServer(async(req,res)=>{
    let body='';for await(const chunk of req)body+=chunk;
    res.setHeader('Content-Type','application/json');
    if(req.url?.startsWith('/auth/v1/signup')){
      const b=JSON.parse(body||'{}'),id='33333333-3333-4333-8333-333333333333';
      await db.query('insert into auth.users(id) values ($1)',[id]);
      res.end(JSON.stringify({access_token:'test-token',user:{id,email:b.email}}));return;
    }
    if(req.url?.startsWith('/auth/v1/token')){
      const b=JSON.parse(body||'{}'),i=emails.indexOf(b.email);
      if(i>=0&&b.password==='test-password'){res.end(JSON.stringify({user:{id:ids[i],email:emails[i]}}));return;}
      res.statusCode=400;res.end(JSON.stringify({error:'invalid_credentials'}));return;
    }
    res.end('{}');
  });
  await new Promise(r=>auth.listen(0,'127.0.0.1',r));
  const port=await freePort(),base='http://127.0.0.1:'+port;
  const env={...process.env,NODE_ENV:'production',PORT:String(port),APP_URL:base,
    SUPABASE_DB_URL:'postgres://postgres:postgres@127.0.0.1:'+socketPort+'/postgres',
    SUPABASE_URL:'http://127.0.0.1:'+auth.address().port,SUPABASE_PUBLISHABLE_KEY:'test-publishable',SUPABASE_SECRET_KEY:'test-secret',
    DATA_DIR:'/tmp/thrive-test-data',STORAGE_DIR:'/tmp/thrive-test-storage'};
  await db.query("update profiles set email='fixture@thrive.local' where id='member-0'");
  const probe=spawn(process.execPath,['--import','tsx','server/index.ts'],{env,stdio:['ignore','pipe','pipe']});
  let probeOutput='';probe.stdout.on('data',b=>probeOutput+=b);probe.stderr.on('data',b=>probeOutput+=b);
  const probeCode=await new Promise((resolve,reject)=>{probe.once('exit',resolve);probe.once('error',reject);});
  assert.notEqual(probeCode,0);
  assert.match(probeOutput,/Production launch blocked/);
  await db.query("update profiles set email=$1 where id='member-0'",[emails[0]]);
  child=spawn(process.execPath,['--import','tsx','server/index.ts'],{env,stdio:['ignore','pipe','pipe']});
  let output='';child.stdout.on('data',b=>output+=b);child.stderr.on('data',b=>output+=b);
  let ready=false;
  for(let i=0;i<160;i++){
    if(child.exitCode!==null)break;
    try{if((await fetch(base+'/api/health')).ok){ready=true;break;}}catch{}
    await new Promise(r=>setTimeout(r,250));
  }
  assert.ok(ready,'server did not start: '+output);
  async function req(path,method='GET',body, cookie,origin=base){
    const headers={Origin:origin,...(cookie?{Cookie:cookie}:{}),...(body!==undefined?{'Content-Type':'application/json'}:{})};
    const r=await fetch(base+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body)});
    const text=await r.text();let data;try{data=JSON.parse(text);}catch{data=text;}
    return {status:r.status,data,cookie:r.headers.get('set-cookie')?.split(';')[0],type:r.headers.get('content-type')};
  }
  const joined=await req('/api/auth/join','POST',{email:'new@example.test',password:'long-test-password1'});
  assert.equal(joined.status,200,JSON.stringify(joined.data)+' '+output.slice(-2000));
  assert.equal(joined.data.authenticated,true);
  assert.equal((await req('/api/life/snapshot','GET',undefined,joined.cookie)).status,200);
  assert.equal((await req('/api/life/snapshot')).status,401);
  assert.equal((await req('/api/life/public')).status,200);
  const a=await req('/api/auth/login','POST',{email:emails[0],password:'test-password'});
  assert.equal(a.status,200,JSON.stringify(a.data));
  const b=await req('/api/auth/login','POST',{email:emails[1],password:'test-password'});
  assert.equal(b.status,200,JSON.stringify(b.data));
  const A=a.cookie,B=b.cookie;assert.ok(A&&B);
  assert.equal((await req('/api/life/timezone','PUT',{timezone:'Not/AZone'},A)).status,422);
  assert.equal((await req('/api/life/timezone','PUT',{timezone:'Asia/Kolkata'},A)).status,200);
  assert.equal((await req('/api/life/money','POST',{kind:'income',amount:100,currency:'INR',category:'Test',day:'2026-12-01'},A,'https://evil.example')).status,403);
  const day=new Date().toISOString().slice(0,10);
  const h=await req('/api/life/habits','POST',{name:'Water',category:'Wellness',kind:'water',unit:'ml',target:2000,period:'daily',days:[0,1,2,3,4,5,6],start:day,end:null,visual:'auto',reminder:null},A);
  assert.equal(h.status,201,JSON.stringify(h.data));
  const log=await req('/api/life/habits/'+h.data.id+'/log','POST',{day,amount:1000},A);
  assert.equal(log.status,201,JSON.stringify(log.data));
  assert.equal((await req('/api/life/habits/'+h.data.id+'/log','POST',{day,amount:500},B)).status,404);
  assert.equal((await req('/api/life/journal','POST',{day,reflection:'Private',gratitude:'नमस्ते ₹',notes:''},A)).status,201);
  const money=await req('/api/life/money','POST',{kind:'expense',amount:200,currency:'INR',category:'Food',day,description:'Lunch',payment_method:'Cash'},A);
  assert.equal(money.status,201,JSON.stringify(money.data));
  assert.equal((await req('/api/life/money/'+money.data.id,'DELETE',undefined,B)).status,404);
  const transaction={kind:'income',amount:987654.32,currency:'USD',category:'Private category',day,description:'Private transaction',payment_method:'Bank'};
  assert.equal((await req('/api/life/money','POST',{...transaction,proof:'data:image/png;base64,iVBORw0KGgoAAAAAAAAAAAA'},A)).status,422);
  assert.equal((await req('/api/life/money','POST',{...transaction,description:'data:image/png;base64,iVBORw0KGgoAAAAAAAAAAAA'},A)).status,422);
  assert.equal((await req('/api/life/money/'+money.data.id,'PATCH',{...transaction,receipt:'image'},A)).status,422);
  const form=new FormData();form.append('receipt',new Blob(['image'],{type:'image/png'}),'receipt.png');
  const upload=await fetch(base+'/api/life/money',{method:'POST',headers:{Origin:base,Cookie:A},body:form});
  assert.equal(upload.status,415);
  assert.equal((await req('/api/proofs','POST',{},A)).status,404);
  const income=await req('/api/life/money','POST',transaction,A);
  assert.equal(income.status,201);
  assert.equal((await req('/api/life/money/'+income.data.id,'PATCH',{...transaction,description:'Edited'},A)).status,200);

  for(const [resource,body] of [
    ['focus',{day,minutes:25,label:'Test'}],
    ['goals',{title:'Hydration',period:'weekly',target:3,progress:0,habit_id:h.data.id,start_date:day}],
    ['savings',{title:'Reserve',target:1000,saved:100,currency:'INR',due_date:null}],
    ['budgets',{category:'Food',monthly_limit:500,currency:'INR'}]
  ]){
    const r=await req('/api/life/'+resource,'POST',body,A);assert.equal(r.status,201,resource+': '+JSON.stringify(r.data));
  }
  const snap=await req('/api/life/snapshot','GET',undefined,A);
  assert.equal(snap.data.habits[0].amounts[day],1000);
  assert.equal(snap.data.journal[0].reflection,'Private');
  await db.exec("set role authenticated; select set_config('request.jwt.claim.sub','"+ids[1]+"',false)");
  assert.equal((await db.query('select count(*)::int as n from life_journal')).rows[0].n,0);
  await db.exec("reset role; update profiles set approval_status='pending' where id='member-0'; set role authenticated; select set_config('request.jwt.claim.sub','"+ids[0]+"',false)");
  assert.equal((await db.query('select count(*)::int as n from life_journal')).rows[0].n,1);
  await assert.rejects(db.exec("update life_journal set reflection='bad'"),/permission denied/i);
  await db.exec('reset role');
  assert.equal((await req('/api/life/snapshot','GET',undefined,A)).status,200);
  const other=await req('/api/life/snapshot','GET',undefined,B);
  for(const k of ['habits','journal','money','focus','goals','savings','budgets'])assert.equal(other.data[k].length,0,k);
  const prefs={widgets:['habits','money'],focus_minutes:25,break_minutes:5,reminders_enabled:false,routine_time:null,leaderboard_opt_in:true,artwork:'city'};
  const pref=await req('/api/life/preferences','PUT',prefs,A);assert.equal(pref.status,200,JSON.stringify(pref.data));
  const board=await req('/api/life/public?period=all');assert.equal(board.data.leaderboard.length,1);
  assert.equal(JSON.stringify(board.data).includes('Private'),false);
  assert.deepEqual(Object.keys(board.data.leaderboard[0]).sort(),['avatar','badges','level','name','rank','username','xp']);
  assert.equal(JSON.stringify(board.data).includes('987654'),false);
  assert.equal(JSON.stringify(board.data).includes('Private category'),false);
  // One journal day and one financial day earn 5 XP each. Manual focus logs do not earn XP.
  assert.equal(board.data.leaderboard[0].xp,10);
  assert.equal((await req('/api/life/snapshot','GET',undefined,A)).data.stats.xp,10);
  for(const period of ['weekly','monthly']){
    const ranking=await req('/api/life/public?period='+period);
    assert.equal(ranking.data.leaderboard[0].xp,10);
  }
  assert.equal((await req('/api/life/profile-details','PUT',{displayName:'Member One',details:{age:25,height:170,weight:65,allergies:'peanut'},onboardingComplete:true},A)).status,200);
  assert.equal((await req('/api/life/showcase','PUT',{codes:['journal_1']},A)).status,200);
  assert.equal((await req('/api/life/showcase','PUT',{codes:['finance_1']},A)).status,422);
  assert.equal((await req('/api/life/showcase','PUT',{codes:['journal_1']},B)).status,422);
  const pub=await req('/api/life/profile/member0');
  assert.deepEqual(pub.data.badges,['First Reflection']);
  assert.equal(JSON.stringify(pub.data).includes('peanut'),false);
  assert.equal((await req('/api/life/profile/member1')).status,404);
  await req('/api/life/preferences','PUT',prefs,B);
  assert.equal((await req('/api/life/public?period=all')).data.leaderboard.length,2);
  assert.equal((await req('/api/life/rank?period=all','GET',undefined,B)).data.rank.rank,2);
  const session=await req('/api/life/focus-session/start','POST',{minutes:1},A);
  assert.equal(session.status,201);
  assert.equal((await req('/api/life/focus-session/'+session.data.id+'/finish','POST',{},A)).status,409);
  assert.equal((await req('/api/life/focus-session/'+session.data.id+'/finish','POST',{},B)).status,404);
  await db.query("update life_focus_sessions set started_at=now()-interval '2 minutes' where id=$1",[session.data.id]);
  assert.equal((await req('/api/life/focus-session/'+session.data.id+'/finish','POST',{},A)).status,200);
  assert.equal((await req('/api/life/focus-session/'+session.data.id+'/finish','POST',{},A)).status,200);
  assert.equal((await req('/api/life/rank?period=all','GET',undefined,A)).data.rank.xp,15);
  const annual=await req('/api/life/annual-goals','POST',{target:1000,currency:'USD',start_date:day,deadline:day},A);
  assert.equal(annual.status,201);
  assert.equal((await req('/api/life/annual-goals/'+annual.data.id,'DELETE',undefined,B)).status,404);
  assert.equal((await req('/api/life/meals','POST',{day,food:'Idli',servings:1,calories:120,protein:4},A)).status,201);
  assert.equal((await req('/api/life/restores','POST',{tracker:'journal',day},A)).status,422);
  await db.exec("set role authenticated; select set_config('request.jwt.claim.sub','"+ids[1]+"',false)");
  assert.equal((await db.query('select count(*)::int n from life_profile_details')).rows[0].n,0);
  await assert.rejects(db.exec('update life_xp_events set xp=99999'),/permission denied/i);
  await assert.rejects(db.exec('select * from life_badge_catalog'),/permission denied/i);
  await db.exec('reset role');

  for(const fmt of ['csv','pdf','json']){
    const r=await req('/api/life/export/'+fmt,'GET',undefined,A);
    assert.equal(r.status,200,fmt+' '+(r.status===200?'':JSON.stringify(r.data).slice(0,300)+' '+output.slice(-2500)));
    if(fmt==='pdf')assert.ok(r.data.startsWith('%PDF-'));assert.equal((await req('/api/life/export/'+fmt)).status,401);
  }
  assert.equal((await req('/api/life/money/'+income.data.id,'DELETE',undefined,A)).status,200);
  const edit=await req('/api/life/money/'+money.data.id,'PATCH',{kind:'expense',amount:250,currency:'INR',category:'Food',day,description:'Lunch',payment_method:'Cash'},A);
  assert.equal(edit.status,200,JSON.stringify(edit.data));
  assert.equal((await req('/api/life/money/'+money.data.id,'DELETE',undefined,A)).status,200);
  assert.equal((await req('/api/life/snapshot','GET',undefined,A)).data.money.length,0);
  assert.equal((await req('/api/life/habits/'+h.data.id+'/log','POST',{day,amount:1000},A)).status,201);
  assert.equal((await db.query('select count(*)::int as n from habit_checkins where archived_at is null')).rows[0].n,1);
  assert.equal((await req('/api/life/habits/'+h.data.id+'/uncheck','POST',{day},A)).status,200);
  assert.equal((await db.query('select count(*)::int as n from habit_checkins where archived_at is not null')).rows[0].n,1);
  assert.equal((await req('/api/life/habits/'+h.data.id+'/log','POST',{day,amount:2000},A)).status,201);
  assert.equal((await db.query('select count(*)::int as n from habit_checkins where archived_at is null')).rows[0].n,1);
  assert.equal((await db.query('select count(*)::int as n from habit_checkins')).rows[0].n,1);
  const requestId='44444444-4444-4444-8444-444444444444';
  for(let i=0;i<2;i++)assert.equal((await req('/api/life/habits/'+h.data.id+'/log','POST',{day,amount:250,requestId},A)).status,201);
  assert.equal((await db.query('select count(*)::int n from habit_measurements where client_request_id=$1',[requestId])).rows[0].n,1);
  const current=await req('/api/life/rank?period=all','GET',undefined,A);
  assert.equal(current.data.rank.xp,30); // habit 10, routine 10, focus 5, journal 5; archived money earns nothing
  const waterLog=(await db.query('select id from habit_measurements where client_request_id=$1',[requestId])).rows[0];
  assert.equal((await req('/api/life/measurements/'+waterLog.id,'DELETE',undefined,B)).status,404);
  assert.equal((await req('/api/life/measurements/'+waterLog.id,'DELETE',undefined,A)).status,200);
  assert.equal((await req('/api/life/snapshot','GET',undefined,A)).data.habits[0].amounts[day],2000);
});
