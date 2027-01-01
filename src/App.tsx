import { lazy, Suspense, useEffect } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { LifeProvider } from './context/LifeContext';
import { LifeShell } from './life/Shell';
import { useAuth } from './context/AuthContext';
import { useRef } from 'react';
import { scheduled, habitComplete } from './life/types';
import { useLife } from './context/LifeContext';
import { api } from './lib/api';
import { localDay } from './life/types';

const Workspace=lazy(()=>import('./life/Workspace').then(m=>({default:m.Workspace})));
function AuthComplete(){
  const {refresh}=useAuth();
  useEffect(()=>{
    if(window.opener){
      window.opener.postMessage({type:'thrive-auth',error:new URLSearchParams(location.search).has('error')},location.origin);
      window.close();
    }else void refresh();
  },[refresh]);
  return <main className="life-auth-complete">Sign-in finished. <a href="/app/today">Return to THRIVE</a></main>;
}
function Reminders(){
  const {data}=useLife(),{user}=useAuth();
  const sent=useRef(new Set<string>());
  useEffect(()=>{
    if(!user||!data?.preferences?.reminders_enabled||!('Notification' in window)||Notification.permission!=='granted')return;
    function check(){
      const now=new Date();
      let day=localDay(now),time=String(now.getHours()).padStart(2,'0')+':'+String(now.getMinutes()).padStart(2,'0');
      try{
        if(data?.timezone){
          const parts=new Intl.DateTimeFormat('en-GB',{timeZone:data.timezone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(now);
          const part=(k:string)=>parts.find(p=>p.type===k)?.value||'';
          day=part('year')+'-'+part('month')+'-'+part('day');time=part('hour')+':'+part('minute');
        }
      }catch{}
      const notify=(id:string,title:string)=>{const key=day+':'+id;if(!sent.current.has(key)){
        sent.current.add(key);
        const fallback=()=>{try{new Notification('THRIVE',{body:title});}catch{}};
        if('serviceWorker' in navigator)void navigator.serviceWorker.getRegistration()
          .then(r=>r?r.showNotification('THRIVE',{body:title}):fallback()).catch(fallback);
        else fallback();
      }};
      if(data?.preferences?.routine_time?.slice(0,5)===time)notify('routine','Time for your daily routine.');
      for(const h of data?.habits||[])if(scheduled(h,day)&&!habitComplete(h,day)&&h.reminder_time?.slice(0,5)===time)notify(h.id,'Time for '+h.name+'.');
    }
    check();const timer=setInterval(check,30000);return ()=>clearInterval(timer);
  },[user?.id,data]);
  return null;
}
export default function App(){
  useEffect(()=>{
    if(import.meta.env.PROD&&'serviceWorker' in navigator)void navigator.serviceWorker.register('/sw.js').catch(()=>{});
  },[]);
  return <LifeProvider>
    <Reminders/>
    <Routes>
      <Route path="/auth-complete" element={<AuthComplete/>}/>
      <Route path="/" element={<Navigate to="/app/today" replace/>}/>
      <Route path="/app" element={<LifeShell/>}>
        <Route index element={<Navigate to="today" replace/>}/>
        <Route path=":section" element={<Suspense fallback={<p className="life-muted">Loading workspace…</p>}><Workspace/></Suspense>}/>
        <Route path="*" element={<Navigate to="/app/today" replace/>}/>
      </Route>
      <Route path="*" element={<Navigate to="/app/today" replace/>}/>
    </Routes>
  </LifeProvider>;
}
