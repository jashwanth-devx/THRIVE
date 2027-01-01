import { useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { motion } from 'framer-motion';
import { CalendarDays, Droplets, CircleCheck, Clock3, NotebookPen, Dumbbell, Wallet, Trophy, Sun, Target, ChartNoAxesCombined, Medal, Settings, Menu, LogOut, UserRound, X, ListChecks } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useLife } from '../context/LifeContext';
import { Logo } from '../components/Logo';
import { GrowthOnboarding } from './GrowthPages';
const nav=[
  ['today','Today',Sun],['week','Week',CalendarDays],['goals','Goals',Target],['habits','Habits',CircleCheck],
  ['focus','Focus',Clock3],['journal','Journal',NotebookPen],['body','Body',Dumbbell],['water','Water',Droplets],
  ['money','Money',Wallet],['leaderboard','Leaderboard',Trophy],
] as const;
const extra=[['profile','Profile',UserRound],['calendar','Calendar',CalendarDays],['analytics','Analytics',ChartNoAxesCombined],['achievements','Achievements',Medal],['settings','Settings',Settings]] as const;
export const pageNames=Object.fromEntries([...nav,...extra].map(([k,v])=>[k,v]));
export function LifeShell(){
  const {user,logout}=useAuth(),{signIn}=useLife(),[menu,setMenu]=useState(false),location=useLocation();
  const current=location.pathname.split('/')[2]||'today';
  function items(list:typeof nav|typeof extra){
    return list.map(([key,label,Icon])=><NavLink key={key} to={'/app/'+key} onClick={()=>setMenu(false)} className={'life-nav-item '+(current===key?'active':'')}>
      {current===key&&<motion.span className="life-nav-active" layoutId="life-active" transition={{type:'spring',stiffness:420,damping:36}}/>}
      <Icon size={19} strokeWidth={1.7}/><span>{label}</span>
    </NavLink>);
  }
  return <div className="life-app">
    <a className="life-skip" href="#workspace-content">Skip to content</a>
    <header className="life-mobile-header"><Logo to="/app/today"/><button className="life-icon" onClick={()=>setMenu(!menu)} aria-label="Toggle navigation">{menu?<X size={20}/>:<Menu size={20}/>}</button></header>
    <aside className={'life-sidebar '+(menu?'mobile-open':'')}>
      <div className="life-brand" onClick={()=>setMenu(false)}><Logo to="/app/today"/></div>
      <p className="life-nav-label">Workspace</p><nav aria-label="Thrive navigation">{items(nav)}</nav>
      <p className="life-nav-label">Insights & settings</p><nav aria-label="More workspace pages">{items(extra)}</nav>
      <div className="life-account">{user?<><span><UserRound size={17}/>{user.displayName}</span><button className="life-icon" aria-label="Sign out" onClick={()=>void logout()}><LogOut size={16}/></button></>
        :<button className="life-button" onClick={signIn}><UserRound size={16}/> Sign in to save</button>}</div>
    </aside>
    {menu&&<button className="life-scrim" aria-label="Close navigation" onClick={()=>setMenu(false)}/>}
    <main className="life-main" id="workspace-content">
      <div className="life-top"><div><span className="life-eyebrow">Thrive</span><h1>{pageNames[current]||'Today'}</h1></div>
        {!user&&<button className="life-button secondary" onClick={signIn}><UserRound size={16}/> Sign in</button>}
      </div>
      <motion.div
        key={current}
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
        className="life-page-stage"
      >
        <Outlet/>
      </motion.div>
      <footer className="life-footer"><ListChecks size={14}/> Thrive · Build. Earn. Grow. Repeat.</footer>
    </main>
    <GrowthOnboarding/>
  </div>;
}
