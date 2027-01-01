import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowDown, ArrowUp, Check, Lock, Medal, Pencil, Plus, Trash2 } from 'lucide-react';
import { useLife, type Row } from '../context/LifeContext';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { api, errorMessage } from '../lib/api';
import { Modal } from '../components/ui';
import { annualProgress, reflectionPrompt } from '../shared/growth';
import { streaks } from '../shared/life';
import { localDay, moneyRows, moneyText } from './types';
import { Progress } from './Visuals';

const input='field-input';
export function GrowthOnboarding(){
  const {user}=useAuth(),{data}=useLife();
  const [dismissed,setDismissed]=useState(false);
  useEffect(()=>{setDismissed(false);},[user?.id]);
  if(!user||!data||data.profileDetails?.onboarding_complete||dismissed)return null;
  return <Modal open onClose={()=>setDismissed(true)} title="Welcome to THRIVE" subtitle="Set up your private workspace at your own pace.">
    <ProfileEditor onboarding onDone={()=>setDismissed(true)}/>
  </Modal>;
}

function ProfileEditor({onboarding=false,onDone}:{onboarding?:boolean;onDone?:()=>void}){
  const {data,save}=useLife(),{user,refresh}=useAuth(),toast=useToast();
  const d=data?.profileDetails?.details||{};
  const [step,setStep]=useState(Math.min(2,Math.max(0,Number(d.onboardingStep)||0))),[busy,setBusy]=useState(false);
  const [values,setValues]=useState<Record<string,string>>(()=>({
    displayName:user?.displayName||'',avatarUrl:user?.avatarUrl||'',age:String(d.age||''),height:String(d.height||''),weight:String(d.weight||''),
    goals:d.goals||'',scrolling:d.scrolling||'',phoneTime:d.phoneTime||'',distraction:d.distraction||'',
    bodyGoal:d.bodyGoal||'',activity:d.activity||'',diet:d.diet||'',allergies:d.allergies||'',equipment:d.equipment||'',
  }));
  const [caution,setCaution]=useState(!!d.medicalCaution);
  const set=(k:string,v:string)=>setValues(x=>({...x,[k]:v}));
  const field=(k:string,label:string,type='text',placeholder='')=><label>{label}<input className={input} type={type} value={values[k]} placeholder={placeholder}
    min={k==='age'?13:k==='height'?50:k==='weight'?20:undefined} max={k==='age'?120:k==='height'?260:k==='weight'?500:undefined}
    step={type==='number'?'any':undefined} onChange={e=>set(k,e.target.value)}/></label>;
  async function persist(complete=false){
    setBusy(true);
    try{
      const details:Record<string,unknown>={medicalCaution:caution,...(onboarding?{onboardingStep:complete?2:Math.min(2,step+1)}:{})};
      for(const k of ['age','height','weight'])details[k]=values[k]?Number(values[k]):null;
      for(const k of ['goals','scrolling','phoneTime','distraction','bodyGoal','activity','diet','allergies','equipment'])details[k]=values[k];
      await save(async()=>{await api('/api/life/profile-details',{method:'PUT',body:{
        ...(values.displayName.trim()?{displayName:values.displayName.trim()}:{}),avatarUrl:values.avatarUrl.trim(),details,...(complete?{onboardingComplete:true}:{})
      }});});
      await refresh();
      if(onboarding&&step<2)setStep(step+1);else if(complete)onDone?.();
    }catch(e){toast.error(errorMessage(e));}finally{setBusy(false);}
  }
  return <div className="life-form profile-editor">
    {onboarding&&<p className="life-eyebrow">Step {step+1} of 3</p>}
    {(!onboarding||step===0)&&<><h3>Your profile</h3>{field('displayName','Display name')}{field('avatarUrl','Profile picture HTTPS URL (optional)')}{field('age','Age (optional)','number')}{field('goals','Personal goals','text','What would you like to work toward?')}</>}
    {(!onboarding||step===1)&&<><h3>Lifestyle reflection</h3>{field('scrolling','Approximate daily scrolling','text','e.g. 1–2 hours')}
      {field('phoneTime','How often do you lose track of phone time?')}{field('distraction','What usually distracts you?')}
      <p className="life-muted">Try a short phone-free interval, then choose a walk, a book or another activity you enjoy.</p></>}
    {(!onboarding||step===2)&&<><h3>Body preferences</h3><BodyGoalPicker value={values.bodyGoal} onChange={v=>set('bodyGoal',v)}/>
      {field('height','Height (cm, optional)','number')}{field('weight','Current weight (kg, optional)','number')}
      {field('activity','Activity level')}{field('diet','Dietary preference')}{field('allergies','Food allergies or restrictions')}{field('equipment','Available exercise equipment')}
      <label className="life-check"><input type="checkbox" checked={caution} onChange={e=>setCaution(e.target.checked)}/> Prefer non-prescriptive guidance for health or personal reasons</label></>}
    <div className="life-actions">{onboarding&&step>0&&<button className="life-button secondary" onClick={()=>setStep(step-1)}>Back</button>}
      <button className="life-button" disabled={busy} onClick={()=>void persist(!onboarding||step===2)}>{onboarding?(step===2?'Finish setup':'Save and continue'):'Save profile'}</button>
      {onboarding&&<button className="life-button secondary" disabled={busy} onClick={()=>void persist(step===2)}>Skip step</button>}</div>
    <p className="life-muted"><Lock size={13}/> Personal measurements and answers stay private.</p>
  </div>;
}
const bodyGoals=['Lean / athletic','Muscular','Bodybuilding / muscular development','Strength and performance','General fitness','Healthy weight management'];
function BodyGoalPicker({value,onChange}:{value:string;onChange:(v:string)=>void}){
  return <div className="body-options">{bodyGoals.map((g,i)=><button type="button" key={g} aria-pressed={value===g} onClick={()=>onChange(g)}>
    <svg viewBox="0 0 64 86" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round">
      <circle cx="32" cy="12" r="7"/><path d={`M25 22 Q${19-i%3} 23 ${17-i%3} 30 L12 51 17 53 23 37 25 49 22 65 26 82 31 82 32 61 34 82 39 82 42 65 39 49 41 37 47 53 52 51 ${47+i%3} 30 Q${45+i%3} 23 39 22Z`}/>
      <path d="M25 30q7 6 14 0m-13 14q6 4 12 0" opacity=".5"/>
    </svg><span>{g}</span>{value===g&&<Check size={15}/>}</button>)}</div>;
}
export function ProfilePage(){
  const {data,save}=useLife(),toast=useToast();
  const [codes,setCodes]=useState<string[]>([]),[avatar,setAvatar]=useState(false);
  useEffect(()=>{setCodes((data?.badges||[]).filter(b=>b.showcase_position!==null).sort((a,b)=>a.showcase_position-b.showcase_position).map(b=>b.code));setAvatar(!!data?.profileDetails?.show_avatar);},[data]);
  function move(i:number,delta:number){setCodes(old=>{const next=[...old];[next[i],next[i+delta]]=[next[i+delta],next[i]];return next;});}
  async function saveShowcase(){
    try{await save(async()=>{await api('/api/life/showcase',{method:'PUT',body:{codes}});await api('/api/life/profile-details',{method:'PUT',body:{showAvatar:avatar}});});}
    catch(e){toast.error(errorMessage(e));}
  }
  return <><section className="life-panel"><h2>Private profile</h2><ProfileEditor/></section>
    <section className="life-panel"><h2>Achievement showcase</h2><p>Choose up to six eligible earned badges. Financial badges remain private.</p>
      {(data?.badges||[]).map(b=><label className="life-check" key={b.code}><input type="checkbox" disabled={!b.showcase_allowed||(!codes.includes(b.code)&&codes.length>=6)}
        checked={codes.includes(b.code)} onChange={e=>setCodes(c=>e.target.checked?[...c,b.code]:c.filter(x=>x!==b.code))}/>{b.title}{!b.showcase_allowed?' · private':''}</label>)}
      {!data?.badges?.length&&<p className="life-muted">Earned achievements will appear here.</p>}
      <h3>Showcase order</h3>{codes.map((c,i)=><div className="life-list-row" key={c}><span>{data?.badges.find(b=>b.code===c)?.title}</span>
        <div className="life-actions"><button className="life-icon" disabled={!i} aria-label="Move up" onClick={()=>move(i,-1)}><ArrowUp size={15}/></button>
          <button className="life-icon" disabled={i===codes.length-1} aria-label="Move down" onClick={()=>move(i,1)}><ArrowDown size={15}/></button></div></div>)}
      <label className="life-check"><input type="checkbox" checked={avatar} onChange={e=>setAvatar(e.target.checked)}/> Show my profile picture on the leaderboard</label>
      <button className="life-button" onClick={()=>void saveShowcase()}>Save showcase</button>
    </section></>;
}
export function JournalPage(){
  const {data,save}=useLife(),toast=useToast(),day=data?.today||localDay(),prompt=reflectionPrompt(day);
  const [editing,setEditing]=useState<Row|null>(null),[reflection,setReflection]=useState(''),[notes,setNotes]=useState(''),[entryDay,setEntryDay]=useState(day),[busy,setBusy]=useState(false);
  const journalStreak=streaks([...(data?.journal||[]).filter(r=>r.reflection||r.notes||r.gratitude).map(r=>String(r.day).slice(0,10)),
    ...(data?.restores||[]).filter(r=>r.tracker==='journal').map(r=>String(r.day).slice(0,10))],day);
  function edit(r:Row|null){setEditing(r);setReflection(r?.reflection||'');setNotes(r?.notes||'');setEntryDay(r?.day||day);}
  async function persist(e:React.FormEvent){
    e.preventDefault();if(!reflection.trim()&&!notes.trim())return;setBusy(true);
    try{await save(async()=>{await api('/api/life/journal'+(editing?'/'+editing.id:''),{method:editing?'PATCH':'POST',body:{day:entryDay,reflection,notes,gratitude:editing?.gratitude||''}});});edit(null);}
    catch(e){toast.error(errorMessage(e));}finally{setBusy(false);}
  }
  async function archive(r:Row){if(!confirm('Archive this note? Its history will be retained.'))return;
    try{await save(async()=>{await api('/api/life/journal/'+r.id,{method:'DELETE'});});if(editing?.id===r.id)edit(null);}
    catch(e){toast.error(errorMessage(e));}}
  return <><section className="life-panel journal-atmosphere"><span className="life-eyebrow">Private journal · {entryDay}</span>
    <h2>{editing?'Edit entry':'Daily reflection'}</h2><p className="life-muted">{journalStreak.current} day journal streak · best {journalStreak.best}</p>
    <p className="reflection-prompt">{reflectionPrompt(entryDay)}</p>
    <form className="life-form" onSubmit={persist}>
      <label>Date<input className={input} type="date" value={entryDay} required onChange={e=>setEntryDay(e.target.value)}/></label>
      <label>Reflection <span className="life-muted">Optional</span><textarea className={input} rows={4} value={reflection} onChange={e=>setReflection(e.target.value)} placeholder="Write a response if you feel like it…"/></label>
      <label>Personal note<textarea className={input} rows={5} value={notes} onChange={e=>setNotes(e.target.value)} placeholder="It was like this today... this happened... I felt this way... I learned something from it..."/></label>
      <div className="life-actions"><button className="life-button" type="submit" disabled={busy||(!reflection.trim()&&!notes.trim())}>Save entry</button>
        {editing&&<button type="button" className="life-button secondary" onClick={()=>edit(null)}>Cancel edit</button>}</div>
    </form></section>
    <section className="life-panel"><h2>Private entries</h2>{(data?.journal||[]).slice().sort((a,b)=>b.day.localeCompare(a.day)).map(r=><article className="journal-entry" key={r.id}>
      <div className="life-list-row"><strong>{r.day}</strong><div className="life-actions"><button className="life-icon" aria-label="Edit entry" onClick={()=>edit(r)}><Pencil size={15}/></button>
        <button className="life-icon" aria-label="Archive entry" onClick={()=>void archive(r)}><Trash2 size={15}/></button></div></div>
      <p className="journal-text">{[r.reflection,r.notes].filter(Boolean).join('\n\n')}</p>
      {r.gratitude&&<details><summary>Historical entry text</summary><p className="journal-text">{r.gratitude}</p></details>}
    </article>)}{!data?.journal?.length&&<p className="life-muted">Your saved entries will appear here.</p>}</section></>;
}

export function AnnualGoal(){
  const {data,save}=useLife(),toast=useToast(),today=data?.today||localDay(),year=today.slice(0,4);
  const [editing,setEditing]=useState<Row|null>(null),[target,setTarget]=useState(''),[currency,setCurrency]=useState('INR');
  const [start,setStart]=useState(year+'-01-01'),[deadline,setDeadline]=useState(year+'-12-31'),[open,setOpen]=useState(false),[busy,setBusy]=useState(false);
  function edit(g:Row|null){setEditing(g);setTarget(g?String(g.target):'');setCurrency(g?.currency||'INR');setStart(g?.start_date||year+'-01-01');setDeadline(g?.deadline||year+'-12-31');setOpen(true);}
  async function persist(e:React.FormEvent){
    e.preventDefault();setBusy(true);
    try{await save(async()=>{await api('/api/life/annual-goals'+(editing?'/'+editing.id:''),{method:editing?'PATCH':'POST',body:{target:Number(target),currency,start_date:start,deadline}});});setOpen(false);}
    catch(e){toast.error(errorMessage(e));}finally{setBusy(false);}
  }
  async function archive(g:Row){if(!confirm('Archive this earning goal?'))return;
    try{await save(async()=>{await api('/api/life/annual-goals/'+g.id,{method:'DELETE'});});}catch(e){toast.error(errorMessage(e));}}
  return <section className="life-panel"><div className="life-section-head"><div><h2>Annual earning goal</h2><p>Calculated from recorded income in the goal currency.</p></div>
    <button className="life-button" onClick={()=>edit(null)}><Plus size={15}/> Add goal</button></div>
    {(data?.annualGoals||[]).map(g=>{
      const income=moneyRows(data!).map(r=>({kind:String(r.kind),amount:Number(r.amount),currency:String(r.currency),day:String(r.day)}));
      const p=annualProgress({target:Number(g.target),start_date:g.start_date,deadline:g.deadline,currency:g.currency},income,today),fmt=(n:number|null)=>n===null?'Deadline passed':moneyText(n,g.currency);
      return <article className="journal-entry" key={g.id}><div className="life-list-row"><strong>{moneyText(p.earned,g.currency)} / {moneyText(Number(g.target),g.currency)}</strong>
        <div className="life-actions"><button className="life-icon" aria-label="Edit earning goal" onClick={()=>edit(g)}><Pencil size={15}/></button>
        <button className="life-icon" aria-label="Archive earning goal" onClick={()=>void archive(g)}><Trash2 size={15}/></button></div></div>
        <Progress value={p.percent}/><p>{p.percent.toFixed(1)}% · {moneyText(p.remaining,g.currency)} remaining</p>
        <div className="life-list-row"><span>Deadline</span><strong>{g.deadline}</strong></div>
        <div className="life-list-row"><span>Time remaining</span><strong>{p.months.toFixed(1)} months · {p.days} days</strong></div>
        {([['Monthly average',p.monthly],['Weekly average',p.weekly],['Daily average',p.daily]] as const).map(([label,n])=><div className="life-list-row" key={label}><span>{label}</span><strong>{fmt(n)}</strong></div>)}
        <div className="earning-bars" aria-label="Recorded income over time">{Array.from({length:12},(_,i)=>{
          const m=g.start_date.slice(0,4)+'-'+String(i+1).padStart(2,'0');
          const n=moneyRows(data!).filter(r=>r.kind==='income'&&r.currency===g.currency&&r.day.startsWith(m)&&r.day>=g.start_date&&r.day<=g.deadline&&r.day<=today).reduce((a,r)=>a+Number(r.amount),0);
          return <span key={m} title={m+' · '+moneyText(n,g.currency)} style={{height:Math.min(100,n/Number(g.target)*100)+'%'}}/>;
        })}</div>
      </article>;
    })}
    {!data?.annualGoals?.length&&<p className="life-muted">Set a target to track earnings through the year. Add past income in transaction history to include it.</p>}
    {open&&<Modal open onClose={()=>setOpen(false)} title={editing?'Edit earning goal':'Annual earning goal'}><form className="life-form" onSubmit={persist}>
      <label>Target amount<input className={input} type="number" min=".01" step=".01" required value={target} onChange={e=>setTarget(e.target.value)}/></label>
      <label>Currency<select className={input} value={currency} onChange={e=>setCurrency(e.target.value)}><option>INR</option><option>USD</option></select></label>
      <label>Start date<input className={input} type="date" required value={start} onChange={e=>setStart(e.target.value)}/></label>
      <label>Deadline<input className={input} type="date" required min={start} value={deadline} onChange={e=>setDeadline(e.target.value)}/></label>
      <p className="life-muted">Already earned is taken from your income entries. <Link to="/app/money" className="life-link">Record income</Link></p>
      <button className="life-button" disabled={busy}>Save goal</button>
    </form></Modal>}
  </section>;
}

export function RestorePanel(){
  const {data,save}=useLife(),toast=useToast(),today=data?.today||localDay();
  const [day,setDay]=useState(''),[tracker,setTracker]=useState('habit'),[habit,setHabit]=useState(''),[busy,setBusy]=useState(false);
  const used=(data?.restores||[]).filter(r=>String(r.allowance_month).slice(0,7)===today.slice(0,7)).length;
  async function submit(e:React.FormEvent){e.preventDefault();setBusy(true);
    try{await save(async()=>{await api('/api/life/restores',{body:{day,tracker,trackerId:tracker==='habit'?habit:null}});});setDay('');}
    catch(e){toast.error(errorMessage(e));}finally{setBusy(false);}}
  return <section className="life-panel"><h2>Streak restores</h2><p>{Math.max(0,3-used)} of 3 restores remaining this month.</p>
    <p className="life-muted">Restores preserve a streak without recording a completed activity or awarding XP.</p>
    <form className="life-form" onSubmit={submit}>
      <label>Tracker<select className={input} value={tracker} onChange={e=>setTracker(e.target.value)}><option value="habit">Daily habit</option><option value="journal">Journal</option></select></label>
      {tracker==='habit'&&<label>Habit<select className={input} required value={habit} onChange={e=>setHabit(e.target.value)}><option value="">Choose a daily habit</option>
        {(data?.habits||[]).filter(h=>h.target_period==='daily').map(h=><option key={h.id} value={h.id}>{h.name}</option>)}</select></label>}
      <label>Missed day<input className={input} type="date" min={today.slice(0,7)+'-01'} max={today} required value={day} onChange={e=>setDay(e.target.value)}/></label>
      <button className="life-button" disabled={busy||used>=3}>Restore day</button>
    </form>
    {(data?.restores||[]).map(r=><div className="life-list-row" key={r.id}><span>{String(r.day).slice(0,10)} · {r.tracker}</span><strong>Restored</strong></div>)}
  </section>;
}

const foods=[
  ['Idli','2 medium',120,4,''],['Dosa','1 medium',170,4,''],['Cooked rice','1 cup',205,4,''],
  ['Sambar','1 cup',140,7,''],['Rasam','1 cup',50,2,''],['Curd','1 cup',150,8,'milk'],
  ['Eggs','2 cooked',145,13,'egg'],['Milk','250 ml',150,8,'milk'],['Dal','1 cup cooked',200,14,''],
  ['Chickpeas','1 cup cooked',270,15,''],['Peanuts','30 g',170,7,'peanut'],['Paneer','100 g',265,18,'milk'],
  ['Chicken','100 g cooked',165,31,'meat'],['Fish','100 g cooked',140,23,'fish'],['Vegetables','1 cup cooked',80,3,''],
  ['Fruit','1 medium',90,1,''],['Oats','40 g dry',150,5,'']
] as const;
export function BodyPlanner(){
  const {data,save}=useLife(),toast=useToast(),d=data?.profileDetails?.details||{};
  const [food,setFood]=useState(''),[customFood,setCustomFood]=useState(''),[servings,setServings]=useState('1'),[cal,setCal]=useState(''),[protein,setProtein]=useState('');
  const [prices,setPrices]=useState<Record<string,string>>({}),[qty,setQty]=useState<Record<string,string>>({});
  const today=data?.today||localDay(),cautious=!!d.medicalCaution||Number(d.age||0)<18&&!!d.age;
  const restricted=String(d.allergies||'').toLowerCase(),vegetarian=/^(vegetarian|vegan)$/i.test(String(d.diet||''));
  const choices=foods.filter(f=>!(vegetarian&&['meat','fish','egg'].includes(f[4]))&&!(String(d.diet||'').toLowerCase()==='vegan'&&f[4]==='milk')&&!(f[4]&&restricted.includes(f[4])));
  const selected=choices.find(f=>f[0]===food);
  function select(v:string){setFood(v);const f=choices.find(x=>x[0]===v);if(f){setCal(String(f[2]));setProtein(String(f[3]));}}
  async function log(e:React.FormEvent){e.preventDefault();
    try{await save(async()=>{await api('/api/life/meals',{body:{day:today,food:food==='custom'?customFood:food,servings:Number(servings),calories:Number(cal),protein:Number(protein)}});});setFood('');setCustomFood('');}
    catch(e){toast.error(errorMessage(e));}}
  const meals=(data?.meals||[]).filter(m=>m.day===today);
  const cost=Object.keys(qty).reduce((n,k)=>n+(Number(qty[k])||0)*(Number(prices[k])||0),0);
  return <><section className="life-panel"><h2>Body goals</h2><p className="life-muted">Goal horizon · December 31, 2027. Choose a goal and update your private preferences in your profile.</p>
    <BodyGoalPicker value={d.bodyGoal||''} onChange={v=>{void save(async()=>{await api('/api/life/profile-details',{method:'PUT',body:{details:{bodyGoal:v}}});}).catch(e=>toast.error(errorMessage(e)));}}/>
    <Link className="life-link" to="/app/profile">Edit body and dietary information</Link></section>
    <section className="life-panel"><h2>South Indian meal ideas</h2>
      <p>{cautious?'For personalized nutrition or supplement advice, speak with a qualified clinician or dietitian.':'Adapt portions to your needs. Include a variety of vegetables, pulses and other foods you enjoy.'}</p>
      <div className="life-grid">{['Idli with sambar and vegetables','Dosa with sambar and curd','Rice with dal, rasam and vegetables','Oats with fruit and milk or a suitable alternative'].filter(x=>!(/vegan/i.test(d.diet||'')&&/curd|milk/.test(x))).map(x=><div className="life-list-row" key={x}>{x}</div>)}</div>
      <p className="life-muted">Check ingredients for allergies and restrictions. Estimates vary with recipes and preparation. <a className="life-link" href="https://www.nin.res.in/dietaryguidelines/" target="_blank" rel="noreferrer">ICMR-NIN dietary guidance</a></p>
      <p className="life-muted">Supplements are optional. Seek professional advice before using them, particularly with medical conditions, pregnancy or medication.</p>
    </section>
    <section className="life-panel"><h2>Meal log</h2><form className="life-form" onSubmit={log}>
      <label>Food and serving<select className={input} required value={food} onChange={e=>{select(e.target.value);if(e.target.value==='custom'){setCal('');setProtein('');}}}><option value="">Choose a food</option>
        {choices.map(f=><option key={f[0]} value={f[0]}>{f[0]} · {f[1]}</option>)}<option value="custom">Other food or optional supplement</option></select></label>
      {food==='custom'&&<label>Item and serving size<input className={input} required maxLength={120} value={customFood} onChange={e=>setCustomFood(e.target.value)}/></label>}
      {(selected||food==='custom')&&<><p className="life-muted">Approximate values per serving. Adjust to your recipe or food label. Choose meal timing and frequency that fit your needs. For supplements, follow the label and seek professional advice when appropriate.</p>
        {[['Servings',servings,setServings],['kcal per serving',cal,setCal],['Protein grams per serving',protein,setProtein]].map(([label,v,set]:any)=><label key={label}>{label}
          <input className={input} type="number" min={label==='Servings'?'.01':'0'} step="any" required value={v} onChange={e=>set(e.target.value)}/></label>)}</>}
      <button className="life-button" disabled={!selected&&!(food==='custom'&&customFood.trim())}>Log meal today</button></form>
      {meals.map(m=><div className="life-list-row" key={m.id}><span>{m.food} · {m.servings} servings</span><strong>{Math.round(m.calories*m.servings)} kcal · {Math.round(m.protein*m.servings)} g protein</strong></div>)}
    </section>
    <section className="life-panel"><h2>Optional shopping list</h2><p>Enter local prices and quantities to plan an additional ₹1,000–₹2,000 monthly budget. Prices vary by location.</p>
      {['Oats','Peanuts','Eggs','Milk','Dal','Chickpeas'].map(f=><div className="life-list-row" key={f}><strong>{f}</strong>
        <input className={input+' compact'} type="number" min="0" placeholder="₹ / unit" aria-label={f+' price per unit'} value={prices[f]||''} onChange={e=>setPrices(v=>({...v,[f]:e.target.value}))}/>
        <input className={input+' compact'} type="number" min="0" placeholder="Units" aria-label={f+' quantity'} value={qty[f]||''} onChange={e=>setQty(v=>({...v,[f]:e.target.value}))}/></div>)}
      <p>Estimated total: {moneyText(cost,'INR')}</p>
    </section></>;
}
