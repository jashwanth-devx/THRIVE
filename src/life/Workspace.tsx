import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, Navigate, useParams, useSearchParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Activity, ArrowDown, ArrowDownLeft, ArrowUp, ArrowUpRight, CalendarDays, Check, Clock3, Droplets, Download, Dumbbell, Eye, EyeOff, Flame, GripVertical, Heart, Lock, Medal, Pencil, Plus, RotateCcw, Settings2, Target, Trash2, Trophy, Wallet } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useLife, type Row } from '../context/LifeContext';
import { useToast } from '../context/ToastContext';
import { api, downloadFromApi, errorMessage } from '../lib/api';
import { clampProgress, dashboardWidgets, shiftDay, streaks, widgetNames, weekStart, measuredStreaks } from '../shared/life';
import { HabitVisual, Progress, WaterBottle } from './Visuals';
import { AmbientToggle, BloomFlower, FocusScene, SoundSettingsPanel, ZenScene } from './Cinematic';
import { BodyWidgetVisual, FocusWidgetVisual, GoalsWidgetVisual, LeaderboardWidgetVisual, MoneyWidgetVisual } from './WidgetVisuals';
import { AnnualGoal, BodyPlanner, JournalPage, ProfilePage, RestorePanel } from './GrowthPages';
import { LifeForm, type FormRequest } from './Forms';
import { greeting, habitAmount, habitProgress, habitComplete, habitSummary, localDay, moneyRows, moneyText, moneyTotals, scheduled, habitDueOn, habitCompletedOn } from './types';
import { annualProgress } from '../shared/growth';
import { playUiSound } from './sound';
import { Modal, Input } from '../components/ui';
import { createBackup, openBackup } from './backup';
import { AnimatedMoney, TrendChart, balanceSeries, savingsSeries } from './Trends';

export function Workspace(){
  const {section='today'}=useParams(),{data,loading,error,reload,save,signIn}=useLife(),{user}=useAuth(),toast=useToast();
  const [searchParams]=useSearchParams();
  const [form,setForm]=useState<FormRequest|null>(null),[currency,setCurrency]=useState<'INR'|'USD'>('INR');
  const [editLayout,setEditLayout]=useState(false),[dragId,setDragId]=useState<string|null>(null),[dropId,setDropId]=useState<string|null>(null);
  const [guestWidgets,setGuestWidgets]=useState<string[]>(()=>{
    try{const v=JSON.parse(localStorage.getItem('thrive-widgets-guest')||'null');if(Array.isArray(v)&&v.length)return v.filter((w:string)=>(dashboardWidgets as readonly string[]).includes(w));}catch{}
    return [...dashboardWidgets];
  });
  const today=data?.today||localDay();
  useEffect(()=>setForm(null),[section]);
  const open=(kind:FormRequest['kind'],row?:Row,habit?:Row)=>setForm({kind,row,habit});
  async function action(path:string,method:string,body?:unknown){
    try{await save(async()=>{await api(path,{method,body});});}catch(e){toast.error(errorMessage(e));}
  }
  function quick(h:Row,amount:number){
    playUiSound(h.kind==='water'?'waterAdd':'habitComplete');
    void action('/api/life/habits/'+h.id+'/log','POST',{day:today,amount,detail:'',requestId:crypto.randomUUID()});
  }
  function archive(kind:string,id:string){
    if(window.confirm('Archive this record? Its history will be retained.'))void action('/api/life/'+kind+'/'+id,'DELETE');
  }
  const summary=data?habitSummary(data,today):null;
  const rows=data?moneyRows(data):[];
  const totals=moneyTotals(rows,currency);
  const water=data?.habits.find(h=>h.kind==='water'&&scheduled(h,today));
  const waterAmount=water?habitAmount(water,today):0;
  const focusToday=data?.focus.filter(f=>f.day===today).reduce((n,f)=>n+Number(f.minutes),0)||0;
  const validWidgets=(list:readonly string[])=>list.filter(w=>(dashboardWidgets as readonly string[]).includes(w));
  const activeWidgets=data?.preferences?validWidgets(data.preferences.widgets):validWidgets(guestWidgets);
  const persistWidgets=(next:string[])=>{
    const cleaned=validWidgets(next);
    if(!user){setGuestWidgets(cleaned);try{localStorage.setItem('thrive-widgets-guest',JSON.stringify(cleaned));}catch{}return;}
    const p=data?.preferences;
    void save(async()=>{await api('/api/life/preferences',{method:'PUT',body:{widgets:cleaned,focus_minutes:p?.focus_minutes||25,break_minutes:p?.break_minutes||5,reminders_enabled:!!p?.reminders_enabled,routine_time:p?.routine_time?.slice(0,5)||null,leaderboard_opt_in:!!p?.leaderboard_opt_in,artwork:p?.artwork||'city'}});}).catch(e=>toast.error(errorMessage(e)));
  };
  const moveWidget=(from:string,to:string)=>{
    if(from===to)return;
    const list=[...activeWidgets];
    const fromIdx=list.indexOf(from),toIdx=list.indexOf(to);
    if(fromIdx<0||toIdx<0)return;
    const [moved]=list.splice(fromIdx,1);
    list.splice(toIdx,0,moved);
    playUiSound('tap');
    persistWidgets(list);
  };
  const toggleWidget=(name:string)=>{
    const next=activeWidgets.includes(name)?activeWidgets.filter(w=>w!==name):[...activeWidgets,name];
    playUiSound('tap');
    persistWidgets(next);
  };
  const shiftWidget=(name:string,delta:number)=>{
    const list=[...activeWidgets],i=list.indexOf(name),j=i+delta;
    if(i<0||j<0||j>=list.length)return;
    [list[i],list[j]]=[list[j],list[i]];
    playUiSound('tap');
    persistWidgets(list);
  };
  const annual2027=(data?.annualGoals||[]).find(g=>String(g.start_date).startsWith('2027'))||(data?.annualGoals||[])[0];
  const earningStats=annual2027?annualProgress({target:Number(annual2027.target),start_date:annual2027.start_date,deadline:annual2027.deadline,currency:annual2027.currency},rows.map(r=>({kind:String(r.kind),amount:Number(r.amount),currency:String(r.currency),day:String(r.day)})),today):null;
  const goalsPct=data?.goals?.length?Math.round(data.goals.reduce((n,g)=>n+clampProgress(g.progress,g.target),0)/data.goals.length):0;
  const Empty=({children}:{children:React.ReactNode})=><div className="life-empty"><Lock size={18}/><span>{children}</span></div>;
  const Add=({kind,label}:{kind:FormRequest['kind'];label:string})=><button className="life-button" onClick={()=>open(kind)}><Plus size={16}/>{label}</button>;
  const Heading=({title,sub,children}:{title:string;sub?:string;children?:React.ReactNode})=><div className="life-section-head"><div><h2>{title}</h2>{sub&&<p>{sub}</p>}</div>{children}</div>;
  const HabitCard=({h}:{h:Row})=>{
    const amount=habitProgress(h,today),target=Number(h.target_amount),pct=clampProgress(amount,target);
    return <article className="life-panel habit-card">
      <div className="habit-card-top"><span className="life-eyebrow">{h.category||h.kind}</span><div className="life-actions">
        <button className="life-icon" aria-label={'Edit '+h.name} onClick={()=>open('habits',h)}><Pencil size={15}/></button>
        <button className="life-icon" aria-label={'Archive '+h.name} onClick={()=>archive('habits',h.id)}><Trash2 size={15}/></button>
      </div></div>
      <div className="habit-card-body"><HabitVisual kind={h.kind} amount={amount} target={target} style={h.visual_style}/>
        <div><h3>{h.name}</h3><p>{amount.toLocaleString()} / {target.toLocaleString()} {h.measurement_unit}{h.target_period==='weekly'?' this week':''}</p>
          <p className="life-small"><Flame size={14}/> {h.streak?.current||0} {h.target_period==='weekly'?'week':'day'} streak</p></div>
      </div>
      <Progress value={pct}/>
      <div className="life-actions habit-buttons">
        {h.kind==='water'?[100,200,250,500].map(n=><button key={n} className="life-button secondary" onClick={()=>quick(h,n)}>+{n} ml</button>)
        :h.kind==='check'?<button className="life-button" onClick={()=>{
          if(amount>=target){
            void action('/api/life/habits/'+h.id+'/uncheck','POST',{day:today});
          }else quick(h,1);
        }}>{amount>=target?<><Check size={15}/> Completed</>:'Mark complete'}</button>
        :<button className="life-button secondary" onClick={()=>open('log',undefined,h)}><Plus size={15}/> Log {h.measurement_unit}</button>}
      </div>
    </article>;
  };
  let content:React.ReactNode;
  if(section==='today'){
    const widgetMap:Record<string,React.ReactNode>={
      habits:<>
        <Heading title="Daily habits" sub="Your scheduled routine"/>
        <div className="completion-overview"><div><div className="dashboard-number">{summary?summary.done:0}<small> / {summary?.due.length||0} complete</small></div>
        <p className="life-muted">Daily completion</p></div><BloomFlower progress={summary?.percent||0}/></div>
        <Progress value={summary?.percent||0}/>
        {summary?.due.length?<div className="life-list">{summary.due.map(h=><div className="life-list-row" key={h.id}><span>{h.name}</span><Link to="/app/habits">{clampProgress(habitProgress(h,today),Number(h.target_amount))}%</Link></div>)}</div>
          :<Empty>Start a habit to track your daily progress.</Empty>}
      </>,
      water:<>
        <Heading title="Water" sub="Daily hydration"/>
        <div className="water-dashboard"><WaterBottle amount={waterAmount} target={Number(water?.target_amount||0)}/><div><div className="dashboard-number">{waterAmount}<small> ml</small></div>
          <p className="life-muted">{water?'of '+water.target_amount+' ml · '+Math.max(0,Number(water.target_amount)-waterAmount)+' ml remaining':'Set a water target'}</p>
          {water?<button className="life-button secondary" onClick={()=>quick(water,250)}>+ 250 ml</button>:<button className="life-button secondary" onClick={()=>open('habits')}>Add habit</button>}
        </div></div>
      </>,
      body:<>
        <Heading title="Body" sub="Movement and sleep"/>
        <BodyWidgetVisual count={(data?.habits||[]).filter(h=>['exercise','sleep','walking','meditation'].includes(h.kind)&&habitAmount(h,today)>0).length}/>
        <div className="life-list">{(data?.habits||[]).filter(h=>['exercise','sleep','walking','meditation'].includes(h.kind)).map(h=><div className="life-list-row" key={h.id}><span>{h.name}</span><span>{habitAmount(h,today)} {h.measurement_unit}</span></div>)}</div>
        <Link className="life-link" to="/app/body">Open body</Link>
      </>,
      focus:<>
        <Heading title="Focus" sub="Completed sessions"/>
        <div className="widget-inline-visual"><FocusWidgetVisual minutes={focusToday}/><div><div className="dashboard-number">{focusToday}<small> min today</small></div><Link className="life-link" to="/app/focus">Start a session</Link></div></div>
      </>,
      money:<>
        <Heading title="Money" sub={'Private balance · '+currency}/>
        <MoneyWidgetVisual percent={earningStats?.percent??(totals.income>0?Math.min(100,totals.balance/totals.income*100):0)}/>
        <div className="dashboard-number"><AnimatedMoney value={totals.balance} currency={currency}/></div>
        <p className="life-muted">{moneyText(totals.income,currency)} in · {moneyText(totals.expense,currency)} out</p>
        {earningStats&&annual2027&&<p className="life-small">Annual goal: {earningStats.percent.toFixed(1)}% of {moneyText(Number(annual2027.target),annual2027.currency)}</p>}
        <Link className="life-link" to="/app/money">Open money</Link>
        {rows.slice(0,3).map(r=><div className="life-list-row" key={r.id}><span>{r.category}</span><span>{moneyText(Number(r.amount),r.currency)}</span></div>)}
        {(data?.savings||[]).slice(0,2).map(r=><div className="life-list-row" key={r.id}><span>{r.title}</span><span>{clampProgress(r.saved,r.target)}%</span></div>)}
      </>,
      goals:<>
        <Heading title="Goals" sub="Weekly and monthly targets"/>
        <div className="widget-inline-visual"><GoalsWidgetVisual percent={goalsPct}/><div><div className="dashboard-number">{goalsPct}%</div><p className="life-muted">{data?.goals?.length||0} active goals</p></div></div>
        {(data?.goals||[]).slice(0,3).map(g=><div className="life-list-row" key={g.id}><span>{g.title}</span><span>{clampProgress(g.progress,g.target)}%</span></div>)}
        <Link className="life-link" to="/app/goals">View goals</Link>
      </>,
      weekly:<>
        <Heading title="Consistency" sub="Last seven days"/>
        <WeekStrip today={today} data={data}/><p className="life-small"><Flame size={15}/> {summary?.streak.current||0} day streak · {summary?.xp||0} XP · Level {summary?.level||1}</p>
        <Link className="life-link" to="/app/achievements">View achievements</Link>
      </>,
      leaderboard:<>
        <Heading title="Leaderboard" sub="Opt-in community ranking"/>
        <LeaderboardWidgetVisual/>
        <DashboardRank optedIn={!!data?.preferences?.leaderboard_opt_in} username={user?.username}/>
        <Link className="life-link" to="/app/leaderboard">Explore rankings</Link>
      </>,
    };
    const hiddenWidgets=dashboardWidgets.filter(w=>!activeWidgets.includes(w));
    content=<>
      <section className="life-hero">{data?.preferences?.artwork!=='plain'&&<ZenScene/>}<div className="hero-copy">
        <span className="life-eyebrow">{new Date().toLocaleDateString(undefined,{weekday:'long',month:'long',day:'numeric'})}</span>
        <h2>{greeting()}{user?', '+user.displayName.split(' ')[0]:''}.</h2>
        <p>Build a little momentum today.</p><YearCountdown/>
        <div className="life-actions"><Add kind="habits" label="Add a habit"/><Link className="life-button secondary" to="/app/week">View your week</Link><AmbientToggle/></div>
      </div></section>
      <div className="life-actions layout-toolbar">
        <button type="button" className={'life-button '+(editLayout?'':'secondary')} onClick={()=>{setEditLayout(e=>!e);playUiSound('tap');}}>
          <Settings2 size={15}/> {editLayout?'Done rearranging':'Customize layout'}
        </button>
        {editLayout&&<button type="button" className="life-button secondary" onClick={()=>{persistWidgets([...dashboardWidgets]);playUiSound('tap');}}>
          <RotateCcw size={14}/> Reset default
        </button>}
      </div>
      {editLayout&&<section className="life-panel widget-manager">
        <p className="life-muted">Drag any widget to reorder, use arrows on mobile, or toggle visibility below.</p>
        <div className="life-actions">
          {dashboardWidgets.map(w=><button key={w} type="button" className={'life-button '+(activeWidgets.includes(w)?'':'secondary')} aria-pressed={activeWidgets.includes(w)} onClick={()=>toggleWidget(w)}>
            {activeWidgets.includes(w)?<Eye size={14}/>:<EyeOff size={14}/>} {w}
          </button>)}
        </div>
      </section>}
      <div className="life-dashboard-grid">
        {activeWidgets.map((id,idx)=>widgetMap[id]?<motion.section
          key={id}
          layout
          transition={{type:'spring',stiffness:360,damping:32}}
          draggable
          onDragStart={()=>setDragId(id)}
          onDragOver={e=>{e.preventDefault();if(dropId!==id)setDropId(id);}}
          onDragLeave={()=>{if(dropId===id)setDropId(null);}}
          onDrop={e=>{e.preventDefault();if(dragId&&dragId!==id)moveWidget(dragId,id);setDragId(null);setDropId(null);}}
          onDragEnd={()=>{setDragId(null);setDropId(null);}}
          className={'life-panel widget-card '+(id==='habits'?'dashboard-habits ':'')+(dragId===id?'is-dragging ':'')+(dropId===id&&dragId!==id?'drop-target ':'')}
        >
          <div className="widget-drag-bar">
            <span className="drag-handle" title="Drag to rearrange"><GripVertical size={15}/> {id}</span>
            {editLayout&&<div className="life-actions">
              <button type="button" className="life-icon" aria-label={'Move '+id+' earlier'} disabled={idx===0} onClick={()=>shiftWidget(id,-1)}><ArrowUp size={13}/></button>
              <button type="button" className="life-icon" aria-label={'Move '+id+' later'} disabled={idx===activeWidgets.length-1} onClick={()=>shiftWidget(id,1)}><ArrowDown size={13}/></button>
              <button type="button" className="life-icon" aria-label={'Hide '+id} onClick={()=>toggleWidget(id)}><EyeOff size={13}/></button>
            </div>}
          </div>
          {widgetMap[id]}
        </motion.section>:null)}
      </div>
      {hiddenWidgets.length>0&&!editLayout&&<p className="life-small">{hiddenWidgets.length} hidden widget{hiddenWidgets.length>1?'s':''} · click Customize layout to show.</p>}
      <HabitActivityGraph data={data} today={today}/>
    </>;
  }else if(['habits','body'].includes(section)){
    const filtered=(data?.habits||[]).filter(h=>section==='habits'?(!searchParams.get('kind')||h.kind===searchParams.get('kind')):(['water','exercise','sleep','meditation','walking'].includes(h.kind)));
    content=<><Heading title={section==='habits'?'Habit studio':'Health & wellness'} sub="Log real progress and review your history."><Add kind="habits" label="Add habit"/></Heading>
      {filtered.length?<div className="life-grid">{filtered.map(h=><HabitCard key={h.id} h={h}/>)}</div>:<Empty>No habits yet. Add one using a template or your own target.</Empty>}
      <section className="life-panel"><Heading title="Habit heatmap" sub="Completed habits by day over the last 12 weeks"/><Heatmap data={data} today={today}/></section>
      {section==='body'&&<><BodyInsights data={data} today={today} Heading={Heading}/><BodyPlanner/></>}
      <section className="life-panel"><Heading title="Measurement history"/>
        {(data?.measurements||[]).filter(l=>filtered.some(h=>h.id===l.habit_id)).slice().reverse().slice(0,40).map(l=><div className="life-list-row" key={l.id}>
          <span>{filtered.find(h=>h.id===l.habit_id)?.name} · {l.day}</span><span>{l.amount} {filtered.find(h=>h.id===l.habit_id)?.measurement_unit}{l.detail?' · '+l.detail:''}</span>
          <button className="life-icon" aria-label="Archive measurement" onClick={()=>void action('/api/life/measurements/'+l.id,'DELETE')}><Trash2 size={14}/></button>
        </div>)}
        {!data?.measurements.length&&<Empty>No measurements logged yet.</Empty>}
      </section>
    </>;
  }else if(section==='water')content=<WaterPage data={data} open={open}/>;
  else if(section==='profile')content=<ProfilePage/>;
  else if(section==='journal')content=<JournalPage/>;
  else if(section==='money'){
    content=<MoneyPage {...{data,today,rows,currency,setCurrency,open,archive,Heading,Empty,Add}}/>;
  }else if(section==='goals'){
    const kind:'goals'='goals', list=data?.[kind]||[];
    content=<><Heading title={'Personal goals'} sub={'Set weekly and monthly targets.'}><Add kind={kind} label={'Add goal'}/></Heading>
      {list.length?<div className="life-grid">{list.map(r=>{
        const linked=data?.habits.find(h=>h.id===r.habit_id);
        const progress=Number(r.progress);
        return <article className="life-panel" key={r.id}><span className="life-eyebrow">{r.period}</span>
          <h3>{r.title}</h3>
          {<><p className="life-muted">{progress} / {r.target}{linked?' · linked habit':''}</p><Progress value={clampProgress(progress,r.target)}/></>}
          <div className="life-actions"><button className="life-button secondary" onClick={()=>open(kind,r)}><Pencil size={14}/> Edit</button>
            <button className="life-icon" aria-label="Archive entry" onClick={()=>archive(kind,r.id)}><Trash2 size={15}/></button></div>
        </article>;
      })}</div>:<Empty>{'No goals yet.'}</Empty>}</>;
  }else if(section==='focus')content=<FocusPage open={open} data={data} Heading={Heading}/>;
  else if(section==='week'||section==='calendar')content=<CalendarPage data={data} today={today} month={section==='calendar'} Heading={Heading}/>;
  else if(section==='analytics'||section==='achievements')content=<AnalyticsPage data={data} today={today} achievements={section==='achievements'} Heading={Heading}/>;
  else if(section==='leaderboard')content=<LeaderboardPage/>;
  else if(section==='music')content=<Navigate to="/app/today" replace/>;
  else if(section==='settings')content=<SettingsPage/>;
  else content=<Empty>Page not found. <Link to="/app/today">Return to Today</Link></Empty>;
  return <>
    {loading&&<p className="life-muted" role="status">Updating your workspace…</p>}
    {error&&<div className="life-panel" role="alert">{error} <button className="life-button secondary" onClick={()=>void reload()}>Retry</button></div>}
    {content}
    {form&&<LifeForm key={form.kind+(form.row?.id||form.habit?.id||'')} request={form} onClose={()=>setForm(null)}/>}
  </>;
}
function BodyInsights({data,today,Heading}:{data:Data;today:string;Heading:Head}){
  const habits=data?.habits||[],logs=data?.measurements||[];
  const exerciseIds=new Set(habits.filter(h=>h.kind==='exercise'&&['minutes','min'].includes(String(h.measurement_unit).toLowerCase())).map(h=>h.id));
  const minutes=logs.filter(l=>exerciseIds.has(l.habit_id)&&l.day>=shiftDay(today,-6)&&l.day<=today).reduce((n,l)=>n+Number(l.amount),0);
  const sleepIds=new Set(habits.filter(h=>h.kind==='sleep').map(h=>h.id));
  const bedtimes=logs.filter(l=>sleepIds.has(l.habit_id)&&l.day>=shiftDay(today,-6)&&l.day<=today)
    .map(l=>String(l.detail||'').match(/(\d{2}):(\d{2})[–-](\d{2}):(\d{2})/))
    .filter((m):m is RegExpMatchArray=>!!m).map(m=>Number(m[1])*60+Number(m[2]));
  let deviation:number|null=null;
  if(bedtimes.length>=2){
    const angles=bedtimes.map(m=>m/1440*2*Math.PI);
    const center=Math.atan2(angles.reduce((n,a)=>n+Math.sin(a),0),angles.reduce((n,a)=>n+Math.cos(a),0))*1440/(2*Math.PI);
    deviation=Math.round(bedtimes.reduce((n,m)=>n+Math.abs(((m-center+2160)%1440)-720),0)/bedtimes.length);
  }
  return <section className="life-panel"><Heading title="Weekly wellness" sub="Last seven days"/>
    <div className="life-list-row"><span>Exercise time</span><strong>{minutes} min</strong></div>
    <div className="life-list-row"><span>Bedtime variation</span><strong>{deviation===null?'At least two sleep logs needed':deviation+' min average'}</strong></div>
  </section>;
}
function WeekStrip({today,data}:{today:string;data:ReturnType<typeof useLife>['data']}){
  const s=data?habitSummary(data,today):null;
  return <div className="week-strip">{Array.from({length:7},(_,i)=>shiftDay(today,i-6)).map(d=>{
    const a=s?.activity[d];const pct=clampProgress(a?.done||0,a?.due||0);
    return <div key={d}><span className="life-small">{new Date(d+'T12:00:00').toLocaleDateString(undefined,{weekday:'short'})}</span>
      <span className="week-dot" style={{background:'rgba(255,255,255,'+(0.05+pct*.0085)+')'}} title={pct+'% complete'}/></div>;
  })}</div>;
}
function Heatmap({data,today}:{data:ReturnType<typeof useLife>['data'];today:string}){
  const days=Array.from({length:84},(_,i)=>shiftDay(today,i-83));
  return <div className="heatmap" aria-label="Habit completion heatmap">{days.map(d=>{
    const due=(data?.habits||[]).filter(h=>habitDueOn(h,d)),done=due.filter(h=>habitCompletedOn(h,d)).length;
    const pct=clampProgress(done,due.length);
    return <span key={d} title={d+': '+done+'/'+due.length+' completed'} style={{background:'rgba(255,255,255,'+(0.06+pct*.0084)+')'}}/>;
  })}</div>;
}
type Data=ReturnType<typeof useLife>['data'];
type Open=(kind:FormRequest['kind'],row?:Row,habit?:Row)=>void;
type Head=({title,sub,children}:{title:string;sub?:string;children?:React.ReactNode})=>React.ReactElement;
type EmptyView=({children}:{children:React.ReactNode})=>React.ReactElement;
type AddView=({kind,label}:{kind:FormRequest['kind'];label:string})=>React.ReactElement;
function MoneyPage({data,today,rows,currency,setCurrency,open,archive,Heading,Empty,Add}:{
  data:Data;today:string;rows:Row[];currency:'INR'|'USD';setCurrency:(c:'INR'|'USD')=>void;open:Open;
  archive:(kind:string,id:string)=>void;Heading:Head;Empty:EmptyView;Add:AddView;
}){
  const [search,setSearch]=useState(''),[kind,setKind]=useState('all'),[period,setPeriod]=useState<'week'|'month'>('month');
  const start=period==='month'?today.slice(0,7)+'-01':shiftDay(today,-6);
  const periodRows=rows.filter(r=>r.day>=start&&r.day<=today);
  const total=moneyTotals(rows,currency),monthly=moneyTotals(periodRows,currency);
  const filtered=rows.filter(r=>(kind==='all'||r.kind===kind)&&[r.category,r.description,r.payment_method].join(' ').toLowerCase().includes(search.toLowerCase()));
  const balance=balanceSeries(rows,start,today,currency);
  const savings=savingsSeries(data?.savingsEvents||[],start,today,currency);
  const categories:Record<string,number>={};
  for(const r of periodRows.filter(r=>r.kind==='expense'&&r.currency===currency))categories[r.category]=(categories[r.category]||0)+Number(r.amount);
  return <>
    <Heading title="Money overview" sub="Private finances · totals shown in the selected currency"><Add kind="money" label="Add transaction"/></Heading>
    <div className="life-actions"><select className="field-input compact" aria-label="Display currency" value={currency} onChange={e=>setCurrency(e.target.value as 'INR'|'USD')}><option>INR</option><option>USD</option></select></div>
    <AnnualGoal/>
    <div className="life-grid">{[['Balance',total.balance,Wallet],['Income',total.income,ArrowDownLeft],['Expenses',total.expense,ArrowUpRight]].map(([label,value,Icon]:any)=><div className="life-panel" key={label}>
      <div className="life-small"><Icon size={17}/> {label}</div><div className="dashboard-number"><AnimatedMoney value={value} currency={currency}/></div>
    </div>)}</div>
    <section className="life-panel"><Heading title="Financial report" sub="Income, spending and net balance for the selected period">
      <select className="field-input compact" aria-label="Report period" value={period} onChange={e=>setPeriod(e.target.value as 'week'|'month')}><option value="week">Last 7 days</option><option value="month">This month</option></select>
    </Heading>
    <div className="life-bars">{[['Income',monthly.income],['Expenses',monthly.expense],['Net balance',monthly.balance]].map(([label,n])=><div key={label}><span>{label}</span><Progress value={Math.abs(Number(n))/Math.max(monthly.income,monthly.expense,1)*100}/><strong>{moneyText(Number(n),currency)}</strong></div>)}</div>
    <p className="life-muted">Spending by category</p>{Object.entries(categories).map(([c,n])=><div className="life-list-row" key={c}><span>{c}</span><span>{moneyText(n,currency)}</span></div>)}
    {!Object.keys(categories).length&&<p className="life-muted">No expenses in this period.</p>}
    <div className="life-grid">
      <TrendChart label="Balance trend" values={balance.values} days={balance.days} currency={currency}/>
      {savings.hasData?<TrendChart label="Savings trend" values={savings.values} days={savings.days} currency={currency}/>:<p className="life-muted">Savings trends appear after a saved balance is recorded.</p>}
    </div>
    </section>
    <section className="life-panel"><Heading title="Transaction history"><Add kind="money" label="Add transaction"/></Heading>
      <div className="life-actions"><input className="field-input compact" placeholder="Search transactions" aria-label="Search transactions" value={search} onChange={e=>setSearch(e.target.value)}/>
      <select className="field-input compact" aria-label="Transaction type" value={kind} onChange={e=>setKind(e.target.value)}><option value="all">All types</option><option value="income">Income</option><option value="expense">Expenses</option></select></div>
      {filtered.map(r=><div className="life-list-row" key={r.id}><div><strong>{r.category}</strong><p className="life-small">{r.day} · {r.kind}{r.legacy?' · historical':''}</p><p className="life-small">{r.description}</p></div>
        <span>{moneyText(Number(r.amount),r.currency)}</span>{!r.legacy&&<div className="life-actions"><button className="life-icon" aria-label="Edit transaction" onClick={()=>open('money',r)}><Pencil size={15}/></button>
        <button className="life-icon" aria-label="Archive transaction" onClick={()=>archive('money',r.id)}><Trash2 size={15}/></button></div>}</div>)}
      {!filtered.length&&<Empty>No matching transactions.</Empty>}
    </section>
    <section className="life-panel"><Heading title="Monthly budgets" sub="Warnings appear as spending approaches your limit."><Add kind="budgets" label="Set budget"/></Heading>
      {(data?.budgets||[]).map(b=>{
        const used=rows.filter(r=>r.kind==='expense'&&r.category===b.category&&r.currency===b.currency&&r.day>=today.slice(0,7)+'-01'&&r.day<=today).reduce((n,r)=>n+Number(r.amount),0);
        const pct=clampProgress(used,Number(b.monthly_limit));
        return <div className="life-list" key={b.id}><div className="life-list-row"><strong>{b.category}</strong><span>{moneyText(used,b.currency)} / {moneyText(b.monthly_limit,b.currency)}</span>
          <button className="life-icon" aria-label="Edit budget" onClick={()=>open('budgets',b)}><Pencil size={15}/></button>
          <button className="life-icon" aria-label="Archive budget" onClick={()=>archive('budgets',b.id)}><Trash2 size={15}/></button></div>
          <Progress value={pct}/><p className="life-small">{pct>=100?'Limit reached':pct>=80?'Approaching limit':moneyText(Math.max(0,b.monthly_limit-used),b.currency)+' remaining'}</p></div>;
      })}
      {!data?.budgets.length&&<Empty>No budgets set.</Empty>}
    </section>
    <section className="life-panel"><Heading title="Savings goals"><Add kind="savings" label="Add savings goal"/></Heading>
      <div className="life-grid">{(data?.savings||[]).map(s=><article className="life-panel" key={s.id}><h3>{s.title}</h3><p>{moneyText(s.saved,s.currency)} / {moneyText(s.target,s.currency)}</p>
        <Progress value={clampProgress(s.saved,s.target)}/><p className="life-small">{s.due_date?'Target '+s.due_date:'No target date'}</p>
        <div className="life-actions"><button className="life-button secondary" onClick={()=>open('savings',s)}>Edit</button><button className="life-icon" aria-label="Archive savings goal" onClick={()=>archive('savings',s.id)}><Trash2 size={15}/></button></div>
      </article>)}</div>{!data?.savings.length&&<Empty>No savings goals yet.</Empty>}
    </section>
  </>;
}
function FocusPage({open,data,Heading}:{open:Open;data:Data;Heading:Head}){
  const {save}=useLife(),toast=useToast(),{user}=useAuth();
  const [savedTimer]=useState(()=>{
    try{
      const v=JSON.parse(sessionStorage.getItem('thrive-focus-timer')||'null');
      if(v&&Number.isInteger(v.focus)&&v.focus>=1&&v.focus<=180&&Number.isInteger(v.rest)&&v.rest>=1&&v.rest<=60&&
        ['focus','break'].includes(v.mode)&&Number.isFinite(v.remaining)&&v.remaining>=0&&
        (v.end===null||Number.isFinite(v.end)))return v as {focus:number;rest:number;mode:'focus'|'break';remaining:number;end:number|null;finished:boolean};
    }catch{}
    return null;
  });
  const [focus,setFocus]=useState(savedTimer?.focus||Number(data?.preferences?.focus_minutes||25)),[rest,setRest]=useState(savedTimer?.rest||Number(data?.preferences?.break_minutes||5));
  const [mode,setMode]=useState<'focus'|'break'>(savedTimer?.mode||'focus'),[remaining,setRemaining]=useState(savedTimer?.remaining??focus*60),[end,setEnd]=useState<number|null>(savedTimer?.end||null),[finished,setFinished]=useState(!!savedTimer?.finished);
  const [session,setSession]=useState(()=>{try{return sessionStorage.getItem('thrive-focus-session')||'';}catch{return '';}});
  const [busy,setBusy]=useState(false);
  function sessionId(value:string){setSession(value);try{if(value)sessionStorage.setItem('thrive-focus-session',value);else sessionStorage.removeItem('thrive-focus-session');}catch{}}
  useEffect(()=>{
    try{sessionStorage.setItem('thrive-focus-timer',JSON.stringify({focus,rest,mode,remaining,end,finished}));}catch{}
  },[focus,rest,mode,remaining,end,finished]);
  useEffect(()=>{
    if(!end)return;
    const tick=()=>{const n=Math.max(0,Math.ceil((end-Date.now())/1000));setRemaining(n);if(!n){setEnd(null);setFinished(true);}};
    tick();const timer=setInterval(tick,250);return ()=>clearInterval(timer);
  },[end]);
  function reset(m=mode){
    if(session&&user)void api('/api/life/focus-session/'+session+'/cancel',{body:{}}).catch(()=>{});
    sessionId('');setEnd(null);setMode(m);setRemaining((m==='focus'?focus:rest)*60);setFinished(false);
  }
  async function toggle(){
    setBusy(true);
    try{
      if(mode==='focus'&&user){
        if(session)await api('/api/life/focus-session/'+session+'/'+(end?'pause':'resume'),{body:{}});
        else {
          const r=await api<{id:string}>('/api/life/focus-session/start',{body:{minutes:focus}});
          sessionId(r.id);setRemaining(focus*60);
          setEnd(Date.now()+focus*60000);return;
        }
      }
      setEnd(end?null:Date.now()+remaining*1000);
    }catch(e){toast.error(errorMessage(e));}finally{setBusy(false);}
  }
  async function durations(){
    try{await save(async()=>{const p=data?.preferences;await api('/api/life/preferences',{method:'PUT',body:{widgets:p?.widgets||[...widgetNames],focus_minutes:focus,break_minutes:rest,reminders_enabled:!!p?.reminders_enabled,routine_time:p?.routine_time?.slice(0,5)||null,leaderboard_opt_in:!!p?.leaderboard_opt_in,artwork:p?.artwork||'city'}});});}
    catch(e){toast.error(errorMessage(e));}
  }
  async function record(){
    setBusy(true);
    try{
      if(session&&user){
        await save(async()=>{await api('/api/life/focus-session/'+session+'/finish',{body:{}});});
        sessionId('');setEnd(null);setRemaining(focus*60);setFinished(false);
      }else {toast.info('Guest timers cannot earn verified focus XP. Sign in and start a new session to earn it.');reset();}
    }catch(e){toast.error(errorMessage(e));}finally{setBusy(false);}
  }
  return <>
    <section className="life-panel focus-panel"><Heading title="Focus timer" sub="A quiet interval for one task."/><FocusScene/>
      <div className="life-actions">{(['focus','break'] as const).map(m=><button key={m} className={'life-button '+(mode===m?'':'secondary')} onClick={()=>reset(m)}>{m}</button>)}</div>
      <div className="timer-face" style={{'--timer':Math.max(0,Math.min(100,remaining/((mode==='focus'?focus:rest)*60)*100))+'%'} as React.CSSProperties}>
        <span>{String(Math.floor(remaining/60)).padStart(2,'0')}:{String(remaining%60).padStart(2,'0')}</span>
      </div>
      <div className="life-actions"><button className="life-button" onClick={()=>void toggle()} disabled={finished||busy}>{end?'Pause':'Start'}</button>
      <button className="life-button secondary" onClick={()=>reset()}>Reset</button></div>
      {finished&&mode==='focus'&&<button className="life-button" disabled={busy} onClick={()=>void record()}>Save completed session</button>}
      {finished&&mode==='break'&&<button className="life-button" onClick={()=>reset('focus')}>Start next focus</button>}
      <div className="life-actions">{[['Focus',focus,setFocus],['Break',rest,setRest]].map(([label,value,set]:any)=><label key={label} className="life-label">{label} minutes
        <input type="number" disabled={!!session} min="1" max={label==='Focus'?180:60} value={value} className="field-input compact" onChange={e=>{const n=Number(e.target.value);if(n>=1&&n<=(label==='Focus'?180:60)){set(n);setEnd(null);setFinished(false);setRemaining((label==='Focus'?n:focus)*60);}}}/>
      </label>)}<button className="life-button secondary" onClick={()=>void durations()}>Save durations</button></div>
    </section>
    <section className="life-panel"><Heading title="Session history" sub={String((data?.focus||[]).filter(f=>f.day===(data?.today||localDay())).reduce((n,f)=>n+Number(f.minutes),0))+' minutes today'}/>
      {(data?.focus||[]).slice().sort((a,b)=>String(b.created_at).localeCompare(String(a.created_at))).map(f=><div className="life-list-row" key={f.id}><span>{f.label||'Focus session'} · {f.day}</span><strong>{f.minutes} min</strong></div>)}
      {!data?.focus.length&&<p className="life-muted">Completed sessions will appear here.</p>}
      <button className="life-button secondary" onClick={()=>open('focus')}>Log a session</button>
    </section>
  </>;
}
function CalendarPage({data,today,month,Heading}:{data:Data;today:string;month:boolean;Heading:Head}){
  const [anchor,setAnchor]=useState(today),[selected,setSelected]=useState(today);
  const first=month?anchor.slice(0,7)+'-01':shiftDay(anchor,-((new Date(anchor+'T12:00:00Z').getUTCDay()+6)%7));
  const gridStart=month?shiftDay(first,-((new Date(first+'T12:00:00Z').getUTCDay()+6)%7)):first;
  const days=Array.from({length:month?42:7},(_,i)=>shiftDay(gridStart,i));
  function move(n:number){
    let d:Date;
    if(month){d=new Date(anchor.slice(0,7)+'-01T12:00:00Z');d.setUTCMonth(d.getUTCMonth()+n);setAnchor(d.toISOString().slice(0,10));}
    else setAnchor(shiftDay(anchor,n*7));
  }
  const events=(d:string)=>[
    ...(data?.habits||[]).filter(h=>habitCompletedOn(h,d)).map(h=>'Habit · '+h.name),
    ...(data?.focus||[]).filter(f=>f.day===d).map(f=>'Focus · '+f.minutes+' min'),
    ...moneyRows(data||{money:[],legacyMoney:[]} as any).filter(r=>r.day===d).map(r=>'Money · '+r.category),
    ...(data?.journal||[]).filter(j=>j.day===d).map(()=> 'Private journal'),
  ];
  return <section className="life-panel"><Heading title={month?'Monthly calendar':'Weekly planning'} sub={new Date(first+'T12:00:00').toLocaleDateString(undefined,{month:'long',year:'numeric'})}>
    <div className="life-actions"><button className="life-button secondary" onClick={()=>move(-1)}>Previous</button><button className="life-button secondary" onClick={()=>move(1)}>Next</button></div></Heading>
    <div className="calendar-grid">{['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(d=><span className="life-small" key={d}>{d}</span>)}
      {days.map(d=><button key={d} className={selected===d?'selected':''} onClick={()=>setSelected(d)} aria-label={d+', '+events(d).length+' entries'}>
        {Number(d.slice(-2))}<span>{events(d).length?'•'.repeat(Math.min(3,events(d).length)):''}</span></button>)}</div>
    <h3>{selected}</h3>{events(selected).length?events(selected).map((e,i)=><div className="life-list-row" key={i}>{e}</div>):<p className="life-muted">No recorded activity for this day.</p>}
  </section>;
}
function AnalyticsPage({data,today,achievements,Heading}:{data:Data;today:string;achievements:boolean;Heading:Head}){
  const [period,setPeriod]=useState(7),[currency,setCurrency]=useState<'INR'|'USD'>('INR');
  const summary=data?habitSummary(data,today):null;
  const days=Array.from({length:period},(_,i)=>shiftDay(today,i-period+1));
  const series=days.map(d=>{
    const due=(data?.habits||[]).filter(h=>habitDueOn(h,d)),done=due.filter(h=>habitCompletedOn(h,d)).length;
    const focus=(data?.focus||[]).filter(f=>f.day===d).reduce((n,f)=>n+Number(f.minutes),0);
    return {d,due:due.length,done,focus};
  });
  const totalDone=series.reduce((n,x)=>n+x.done,0),totalDue=series.reduce((n,x)=>n+x.due,0);
  if(achievements){
    return <><Heading title="Achievements" sub="Earned milestones from your recorded activity."/>
      <div className="life-grid">{(data?.badges||[]).map(b=><div className="life-panel" key={b.code}><Medal size={28}/><h3>{b.title}</h3>
        <p className="life-muted">Earned {String(b.earned_at).slice(0,10)} · {b.showcase_allowed?'Eligible for showcase':'Private'}</p></div>)}</div>
      {!data?.badges?.length&&<p className="life-muted">Your earned achievements will appear here.</p>}
      <Link className="life-link" to="/app/profile">Manage your showcase</Link></>;
  }
  const financial=moneyTotals(moneyRows(data||{money:[],legacyMoney:[]} as any).filter(r=>r.day>=days[0]&&r.day<=today),currency);
  const records=(data?.habits||[]).map(h=>({name:h.name,id:h.id,unit:h.target_period==='weekly'?'weeks':'days',...measuredStreaks(h.amounts||{},Number(h.target_amount),h.target_period==='weekly',today)})).filter(r=>r.best>0).sort((a,b)=>b.best-a.best);
  const habits=data?.habits||[];
  const weeks=[...new Set(habits.flatMap(h=>Object.keys(h.amounts||{}).map(weekStart)))];
  const bestWeeks=weeks.map(start=>{
    const dates=Array.from({length:7},(_,i)=>shiftDay(start,i)).filter(d=>d<=today);
    let due=0,done=0;
    for(const h of habits){
      const scheduledDays=dates.filter(d=>scheduled(h,d));
      if(h.target_period==='weekly'){if(scheduledDays.length){due++;if(habitComplete(h,dates[dates.length-1]))done++;}}
      else for(const d of scheduledDays){due++;if(habitComplete(h,d))done++;}
    }
    return {start,due,done};
  }).filter(w=>w.due>0&&w.done>0).sort((a,b)=>b.done/b.due-a.done/a.due||b.done-a.done);
  const months=[...new Set(habits.flatMap(h=>Object.keys(h.amounts||{}).map(d=>d.slice(0,7))))];
  const monthly=months.map(month=>({month,completions:habits.reduce((n,h)=>{
    const keys=Object.keys(h.amounts||{}).filter(d=>d.startsWith(month)&&habitComplete(h,d));
    return n+(h.target_period==='weekly'?new Set(keys.map(weekStart)).size:keys.length);
  },0)})).filter(m=>m.completions>0).sort((a,b)=>b.completions-a.completions);
  return <>
    <Heading title="Personal analytics" sub="Reports from your saved records."><select className="field-input compact" value={period} aria-label="Analytics period" onChange={e=>setPeriod(Number(e.target.value))}><option value={7}>Weekly</option><option value={30}>Monthly</option></select></Heading>
    <div className="life-grid">{[['Completion',clampProgress(totalDone,totalDue)+'%'],['Current streak',(summary?.streak.current||0)+' days'],['XP',summary?.xp||0],['Focus',series.reduce((n,s)=>n+s.focus,0)+' min']].map(([l,v])=><div className="life-panel" key={l}><span className="life-small">{l}</span><div className="dashboard-number">{v}</div></div>)}</div>
    <section className="life-panel"><Heading title="Habit consistency" sub="Daily completion percentage"/>
      <div className="chart-columns">{series.map(s=><div key={s.d} title={s.d+' · '+s.done+'/'+s.due}><span style={{height:clampProgress(s.done,s.due)+'%'}}/></div>)}</div>
    </section>
    <section className="life-panel"><Heading title="Financial summary" sub={currency+' entries only'}><select className="field-input compact" aria-label="Report currency" value={currency} onChange={e=>setCurrency(e.target.value as 'INR'|'USD')}><option>INR</option><option>USD</option></select></Heading><div className="life-list-row"><span>Income</span><strong>{moneyText(financial.income,currency)}</strong></div>
      <div className="life-list-row"><span>Expenses</span><strong>{moneyText(financial.expense,currency)}</strong></div><div className="life-list-row"><span>Net balance</span><strong>{moneyText(financial.balance,currency)}</strong></div></section>
    <RestorePanel/>
    <section className="life-panel"><Heading title="Personal records" sub="Longest recorded streak by habit"/>
      {records.map(r=><div key={r.id} className="life-list-row"><span>{r.name}</span><strong>{r.best} {r.unit}</strong></div>)}
      {!records.length&&<p className="life-muted">Records appear after you log habits.</p>}
    </section>
    <section className="life-panel"><Heading title="Best completion week" sub="Highest scheduled completion rate"/>
      {bestWeeks[0]?<div className="life-list-row"><span>Week of {bestWeeks[0].start}</span><strong>{clampProgress(bestWeeks[0].done,bestWeeks[0].due)}%</strong></div>:<p className="life-muted">Log habits to establish a record.</p>}
    </section>
    <section className="life-panel"><Heading title="Monthly achievements" sub="Months with completed habits"/>
      {monthly.sort((a,b)=>b.month.localeCompare(a.month)).map(m=><div key={m.month} className="life-list-row"><span>{m.month}</span><strong>{m.completions} completions</strong></div>)}
      {!monthly.length&&<p className="life-muted">No monthly achievements yet.</p>}
    </section>
  </>;
}
function DashboardRank({optedIn,username}:{optedIn:boolean;username?:string}){
  const [rank,setRank]=useState<number|null>(null);
  useEffect(()=>{
    let live=true;setRank(null);
    if(optedIn&&username)void api<{leaderboard:Array<{username:string;rank:number}>}>('/api/life/public?period=weekly')
      .then(r=>{if(live)setRank(r.leaderboard.find(p=>p.username===username)?.rank||null);}).catch(()=>{});
    return ()=>{live=false;};
  },[optedIn,username]);
  return rank?<div className="dashboard-number">#{rank}<small> this week</small></div>:<p className="life-muted">{optedIn?'Ranking unavailable or outside the top 100.':'Participation is optional.'}</p>;
}
function LeaderboardPage(){
  const {user}=useAuth();
  const [period,setPeriod]=useState('weekly'),[rows,setRows]=useState<Row[]>([]),[error,setError]=useState(''),[own,setOwn]=useState<Row|null>(null),[profile,setProfile]=useState<Row|null>(null);
  useEffect(()=>{
    let live=true;setOwn(null);setRows([]);
    api<{leaderboard:Row[]}>('/api/life/public?period='+period).then(r=>{if(live){setRows(r.leaderboard);setError('');}}).catch(e=>{if(live)setError(errorMessage(e));});
    if(user)void api<{rank:Row|null}>('/api/life/rank?period='+period).then(r=>{if(live)setOwn(r.rank);}).catch(()=>{});
    return ()=>{live=false;};
  },[period,user?.id]);
  async function view(username:string){
    try{setProfile(await api<Row>('/api/life/profile/'+encodeURIComponent(username)));}catch(e){setError(errorMessage(e));}
  }
  return <section className="life-panel"><div className="life-section-head"><div><h2>Community rankings</h2><p>Opt-in scores from habits, focus, goals and financial activity. Financial activity earns 5 XP per recorded day, regardless of amount.</p></div>
    <select className="field-input compact" aria-label="Ranking period" value={period} onChange={e=>setPeriod(e.target.value)}><option value="weekly">Weekly</option><option value="monthly">Monthly</option><option value="all">All time</option></select></div>
    <p className="life-muted">10 XP per habit, 10 for a complete daily routine, 5 per verified focus session, journal day or financial day, 25 per eligible goal and 5 per fitness completion.</p>
    {user&&<p className="life-muted">{own?'Your rank: #'+own.rank+' · '+own.xp+' XP':'Your rank is private until you opt in.'}</p>}
    <div className="life-grid leaderboard-podium">{rows.slice(0,3).map(r=><motion.button
      whileHover={{y:-4}} transition={{duration:0.2}}
      className={'life-panel podium-card podium-rank-'+r.rank} key={r.username} onClick={()=>void view(r.username)}>
      {r.avatar?<img src={r.avatar} alt="" referrerPolicy="no-referrer"/>:<span className="rank-initial">{r.name?.slice(0,1)}</span>}
      <span className="life-eyebrow">#{r.rank}</span><h3>{r.name}</h3><p>Level {r.level} · {r.xp} XP</p>
      {Array.isArray(r.badges)&&r.badges.length>0&&<div className="podium-badges">{r.badges.slice(0,3).map((b:string)=><span key={b}><Medal size={12}/> {b}</span>)}</div>}
    </motion.button>)}</div>
    {error&&<p role="alert">{error}</p>}{rows.slice(3).map(r=><div className="life-list-row" key={r.username}>
      <button className="life-link" onClick={()=>void view(r.username)}>#{r.rank} · {r.avatar?<img className="inline-rank-avatar" src={r.avatar} alt="" referrerPolicy="no-referrer"/>:null}{r.name}</button>
      <span>{Array.isArray(r.badges)&&r.badges.length>0?r.badges.slice(0,2).join(' · ')+' · ':''}Level {r.level} · {r.xp} XP</span>
    </div>)}
    {!rows.length&&!error&&<p className="life-muted">No participants have opted in yet.</p>}
    <Link className="life-link" to="/app/settings">Manage participation</Link>
    {profile&&<Modal open onClose={()=>setProfile(null)} title={profile.name} subtitle={profile.rank?'Rank #'+profile.rank+' · Level '+profile.level+' · '+profile.xp+' XP':'Public Thrive profile'}>
      <div className="public-profile-head">
        {profile.avatar?<img className="public-rank-avatar" src={profile.avatar} alt="Profile picture" referrerPolicy="no-referrer"/>:<span className="rank-initial">{profile.name?.slice(0,1)}</span>}
        <div><h3>{profile.name}</h3>{profile.bio&&<p className="life-muted">{profile.bio}</p>}</div>
      </div>
      {Array.isArray(profile.milestones)&&profile.milestones.length>0&&<><h4 className="life-eyebrow">Public milestones</h4>{profile.milestones.map((m:string)=><div className="life-list-row" key={m}><Target size={14}/> {m}</div>)}</>}
      <h4 className="life-eyebrow">Showcased achievements</h4>
      {(profile.badges||[]).map((b:string)=><div className="life-list-row" key={b}><Medal size={16}/>{b}</div>)}
      {!profile.badges?.length&&<p className="life-muted">No achievements showcased.</p>}
      <p className="life-small"><Lock size={12}/> Only explicitly shared public information is displayed.</p>
    </Modal>}
  </section>;
}
function SettingsPage(){
  const {data,save}=useLife(),{user}=useAuth(),toast=useToast();
  const [backup,setBackup]=useState<'create'|'open'|null>(null);
  const [timezone,setTimezone]=useState(data?.timezone||Intl.DateTimeFormat().resolvedOptions().timeZone);
  const [widgets,setWidgets]=useState<string[]>(data?.preferences?data.preferences.widgets:[...widgetNames]);
  const [reminders,setReminders]=useState(!!data?.preferences?.reminders_enabled),[routine,setRoutine]=useState(data?.preferences?.routine_time?.slice(0,5)||'');
  const [optIn,setOptIn]=useState(!!data?.preferences?.leaderboard_opt_in),[art,setArt]=useState(data?.preferences?.artwork||'city');
  useEffect(()=>{if(data?.timezone)setTimezone(data.timezone);},[data?.timezone]);
  useEffect(()=>{const p=data?.preferences;setWidgets(p?p.widgets:[...widgetNames]);setReminders(!!p?.reminders_enabled);setRoutine(p?.routine_time?.slice(0,5)||'');setOptIn(!!p?.leaderboard_opt_in);setArt(p?.artwork||'city');},[data?.preferences]);
  async function persist(){
    try{await save(async()=>{if(timezone!==data?.timezone)await api('/api/life/timezone',{method:'PUT',body:{timezone}});await api('/api/life/preferences',{method:'PUT',body:{widgets,focus_minutes:data?.preferences?.focus_minutes||25,break_minutes:data?.preferences?.break_minutes||5,reminders_enabled:reminders,routine_time:routine||null,leaderboard_opt_in:optIn,artwork:art}});});}catch(e){toast.error(errorMessage(e));}
  }
  return <>
    <section className="life-panel"><h2>Dashboard widgets</h2><p className="life-muted">Choose what appears on Today. Drag widgets directly on Today to reorder.</p>
      <div className="life-actions">{dashboardWidgets.map(w=><button key={w} className={'life-button '+(widgets.includes(w)?'':'secondary')} aria-pressed={widgets.includes(w)} onClick={()=>setWidgets(v=>v.includes(w)?v.filter(x=>x!==w):[...v,w])}>{w}</button>)}
      <button type="button" className="life-button secondary" onClick={()=>setWidgets([...dashboardWidgets])}><RotateCcw size={14}/> Reset layout</button></div>
    </section>
    <SoundSettingsPanel/>
    <section className="life-panel"><h2>Reminders</h2><p className="life-muted">Browser reminders run while Thrive is open.</p>
      <label className="life-check"><input type="checkbox" checked={reminders} onChange={async e=>{
        if(e.target.checked){if(!('Notification' in window)){toast.error('Browser notifications are unavailable.');return;}
          const permission=await Notification.requestPermission();if(permission!=='granted'){toast.error('Notification permission was not granted.');return;}}
        setReminders(e.target.checked);
      }}/> Enable notifications</label>
      <label className="life-label">Daily routine time<input className="field-input compact" type="time" value={routine} onChange={e=>setRoutine(e.target.value)}/></label>
      <label className="life-label">Timezone<input className="field-input" value={timezone} onChange={e=>setTimezone(e.target.value)} placeholder="Asia/Kolkata"/></label>
      <button className="life-link" onClick={()=>setTimezone(Intl.DateTimeFormat().resolvedOptions().timeZone)}>Use device timezone</button>
    </section>
    <section className="life-panel"><h2>Privacy & appearance</h2><label className="life-check"><input type="checkbox" checked={optIn} onChange={e=>setOptIn(e.target.checked)}/> Show my name, level and XP on the public leaderboard</label>
      <label className="life-label">Dashboard artwork<select className="field-input compact" value={art} onChange={e=>setArt(e.target.value)}><option value="city">Monochrome city</option><option value="plain">Plain black</option></select></label>
      <p className="life-muted">Monochrome dark appearance is active.</p>
      <button className="life-button" onClick={()=>void persist()}>Save preferences</button>
    </section>
    <section className="life-panel"><h2>Export & backup</h2><p className="life-muted">Download your private records. Store backups securely.</p>
      <div className="life-actions">{(['csv','pdf','json'] as const).map(format=><button key={format} className="life-button secondary" onClick={()=>void save(()=>downloadFromApi('/api/life/export/'+format,'thrive.'+format)).catch(e=>toast.error(errorMessage(e)))}><Download size={15}/> {format==='json'?'JSON export':format.toUpperCase()}</button>)}</div>
      <div className="life-actions"><button className="life-button" onClick={()=>setBackup('create')}>Encrypted backup</button>
        <button className="life-button secondary" onClick={()=>setBackup('open')}>Open backup locally</button></div>
    </section>
    {backup&&<BackupModal mode={backup} close={()=>setBackup(null)} save={save}/>}
  </>;
}

function BackupModal({mode,close,save}:{mode:'create'|'open';close:()=>void;save:ReturnType<typeof useLife>['save']}){
  const [password,setPassword]=useState(''),[confirm,setConfirm]=useState(''),[file,setFile]=useState<File|null>(null);
  const [error,setError]=useState(''),[busy,setBusy]=useState(false);
  async function submit(e:React.FormEvent){
    e.preventDefault();setError('');
    if(mode==='create'&&(password.length<12||password!==confirm)){setError('Use matching passwords of at least 12 characters.');return;}
    if(mode==='open'&&!file){setError('Choose a Thrive backup file.');return;}
    setBusy(true);
    try{
      if(mode==='create')await save(()=>createBackup(password));
      else await openBackup(file!,password);
      close();
    }catch(e){setError(errorMessage(e));}finally{setBusy(false);}
  }
  return <Modal open onClose={close} title={mode==='create'?'Encrypted backup':'Open backup locally'} subtitle="Your password stays in this browser. Keep it safe.">
    <form className="life-form" onSubmit={submit}>
      {mode==='open'&&<label>Backup file<Input type="file" accept=".thrive" required onChange={e=>setFile(e.target.files?.[0]||null)}/></label>}
      <label>Password<Input type="password" autoComplete="off" required minLength={mode==='create'?12:1} value={password} onChange={e=>setPassword(e.target.value)}/></label>
      {mode==='create'&&<label>Confirm password<Input type="password" autoComplete="off" required value={confirm} onChange={e=>setConfirm(e.target.value)}/></label>}
      {mode==='open'&&<p className="life-muted">Opens the file as a JSON download on this device. It does not change database records.</p>}
      {error&&<p role="alert">{error}</p>}<div className="life-actions"><button className="life-button" disabled={busy} type="submit">{mode==='create'?'Download backup':'Recover JSON'}</button>
        <button className="life-button secondary" type="button" onClick={close}>Cancel</button></div>
    </form>
  </Modal>;
}

function YearCountdown(){
  const [now,setNow]=useState(()=>new Date());
  useEffect(()=>{const timer=setInterval(()=>setNow(new Date()),30000);return ()=>clearInterval(timer);},[]);
  const start=Date.UTC(now.getFullYear(),now.getMonth(),now.getDate()),end=Date.UTC(now.getFullYear(),11,31);
  return <p className="year-countdown"><span>{Math.max(0,Math.round((end-start)/86400000))}</span> days until December 31</p>;
}
function HabitActivityGraph({data,today}:{data:Data;today:string}){
  const [habit,setHabit]=useState('all'),[range,setRange]=useState(7);
  const hs=(data?.habits||[]).filter(h=>habit==='all'||h.id===habit);
  const days=Array.from({length:range},(_,i)=>shiftDay(today,i-range+1));
  const points=days.map(day=>{
    const due=hs.filter(h=>habitDueOn(h,day)),done=due.filter(h=>habitCompletedOn(h,day)).length;
    const restored=(data?.restores||[]).some(r=>r.day===day&&r.tracker==='habit'&&(habit==='all'||r.tracker_id===habit));
    return {day,due:due.length,done,restored,pct:clampProgress(done,due.length)};
  });
  const due=points.reduce((n,p)=>n+p.due,0),done=points.reduce((n,p)=>n+p.done,0);
  const missed=points.filter(p=>p.day<today&&p.due>0&&p.done<p.due&&!p.restored).length;
  let run=0;const history=points.map(p=>{run=p.done>0||p.restored?run+1:0;return {...p,streak:run};});
  return <section className="life-panel activity-graph"><div className="life-section-head"><div><h2>Habit activity</h2>
    <p>Today {points.at(-1)?.done||0}/{points.at(-1)?.due||0} · {clampProgress(done,due)}% consistency · {missed} missed days</p></div>
    <div className="life-actions"><select className="field-input compact" aria-label="Habit graph filter" value={habit} onChange={e=>setHabit(e.target.value)}>
      <option value="all">All habits</option>{(data?.habits||[]).map(h=><option value={h.id} key={h.id}>{h.name}</option>)}</select>
      <select className="field-input compact" aria-label="Graph period" value={range} onChange={e=>setRange(Number(e.target.value))}><option value={7}>7 days</option><option value={30}>30 days</option></select></div>
    </div>
    <div className="activity-bars" role="img" aria-label="Daily habit completion and streak history">
      {history.map(p=><div key={p.day} title={p.day+' · '+p.done+'/'+p.due+' completed · '+p.streak+' day streak'+(p.restored?' · restored':'')}>
        <span style={{height:p.pct+'%'}} className={p.restored?'restored':''}/><i style={{bottom:Math.min(100,p.streak/range*100)+'%'}}/></div>)}
    </div>
    <div className="life-list-row life-small"><span>{days[0]}</span><span>Bars · completion / dots · streak</span><span>{today}</span></div>
    <details><summary>Daily activity details</summary>{history.map(p=><div className="life-list-row" key={p.day}><span>{p.day}</span><span>{p.done}/{p.due} · {p.streak} day streak{p.restored?' · restored':''}</span></div>)}</details>
  </section>;
}
function WaterPage({data,open}:{data:Data;open:Open}){
  const {save}=useLife(),toast=useToast(),today=data?.today||localDay();
  const pending=useRef<{key:string;id:string}|null>(null),inFlight=useRef(false);
  const waters=(data?.habits||[]).filter(h=>h.kind==='water');
  const [selected,setSelected]=useState(''),[custom,setCustom]=useState(''),[busy,setBusy]=useState(false);
  const h=waters.find(w=>w.id===selected)||waters[0],amount=h?habitAmount(h,today):0,target=Number(h?.target_amount||0);
  const logs=(data?.measurements||[]).filter(l=>l.habit_id===h?.id).slice().reverse();
  async function add(n:number){if(!h||!Number.isFinite(n)||n<=0||inFlight.current)return;setBusy(true);inFlight.current=true;
    const key=h.id+':'+today+':'+n;
    if(pending.current?.key!==key)pending.current={key,id:crypto.randomUUID()};
    const requestId=pending.current.id;
    try{await save(async()=>{await api('/api/life/habits/'+h.id+'/log',{body:{day:today,amount:n,detail:'',requestId}});});pending.current=null;setCustom('');}
    catch(e){toast.error(errorMessage(e));}finally{setBusy(false);inFlight.current=false;}}
  async function undo(){const l=logs.find(l=>l.day===today);if(!l)return;setBusy(true);
    playUiSound('waterRemove');
    try{await save(async()=>{await api('/api/life/measurements/'+l.id,{method:'DELETE'});});}
    catch(e){toast.error(errorMessage(e));}finally{setBusy(false);}}
  return <><section className="life-panel"><div className="life-section-head"><h2>Water tracker</h2>
    <button className="life-button secondary" onClick={()=>h?open('habits',h):open('habits',undefined,{kind:'water'})}>{h?'Edit target':'Add water habit'}</button></div>
    {waters.length>1&&<select className="field-input" value={h?.id||''} onChange={e=>setSelected(e.target.value)}>{waters.map(w=><option key={w.id} value={w.id}>{w.name}</option>)}</select>}
    <div className="water-dashboard"><WaterBottle amount={amount} target={target}/><div><div className="dashboard-number">{amount}<small> ml today</small></div>
      <p>{Math.max(0,target-amount)} ml remaining · target {target} ml</p></div></div>
    {h&&<><div className="life-actions">{[100,200,250,500].map(n=><button className="life-button" disabled={busy} key={n} onClick={()=>void add(n)}>+ {n} ml</button>)}
      <button className="life-button secondary" disabled={busy||!logs.some(l=>l.day===today)} onClick={()=>void undo()}>− Undo last entry</button></div>
      <form className="life-actions" onSubmit={e=>{e.preventDefault();void add(Number(custom));}}><input className="field-input compact" type="number" min="1" step="1" required placeholder="Custom ml" value={custom} onChange={e=>setCustom(e.target.value)}/>
        <button className="life-button secondary" disabled={busy}>Add amount</button></form></>}
  </section><section className="life-panel"><h2>Water history</h2>{logs.map(l=><div className="life-list-row" key={l.id}><span>{l.day}</span><strong>{l.amount} ml</strong></div>)}
    {!logs.length&&<p className="life-muted">No water entries yet.</p>}</section></>;
}
