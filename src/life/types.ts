import type { Row, LifeData } from '../context/LifeContext';
import { clampProgress, isScheduled, shiftDay, streaks, periodAmount, weekStart } from '../shared/life';
export function localDay(date=new Date()){
  return date.getFullYear()+'-'+String(date.getMonth()+1).padStart(2,'0')+'-'+String(date.getDate()).padStart(2,'0');
}
export function habitAmount(h:Row, day:string):number{return Number(h.amounts?.[day]||0);}
export function habitProgress(h:Row,day:string){return periodAmount(h.amounts||{},day,h.target_period==='weekly');}
export function habitComplete(h:Row,day:string){return habitProgress(h,day)>=Number(h.target_amount);}
export function scheduled(h:Row,day:string){return isScheduled(day,h.schedule_days||[0,1,2,3,4,5,6],h.start_date?.slice(0,10),h.end_date?.slice(0,10));}
export function habitCompletedOn(h:Row,day:string){
  if(!habitComplete(h,day))return false;
  if(h.target_period!=='weekly'||day===weekStart(day))return true;
  return habitProgress(h,shiftDay(day,-1))<Number(h.target_amount);
}
export function habitDueOn(h:Row,day:string){
  if(!scheduled(h,day))return false;
  if(h.target_period!=='weekly')return true;
  if(habitCompletedOn(h,day))return true;
  if(habitComplete(h,day))return false;
  const end=shiftDay(weekStart(day),6);
  for(let d=shiftDay(day,1);d<=end;d=shiftDay(d,1))if(scheduled(h,d))return false;
  return true;
}
export function habitSummary(data:LifeData,day:string){
  const due=data.habits.filter(h=>habitDueOn(h,day));
  const done=due.filter(h=>habitCompletedOn(h,day)).length;
  const days=Array.from({length:7},(_,i)=>shiftDay(day,i-6));
  const activity=Object.fromEntries(days.map(d=>[d,{due:data.habits.filter(h=>habitDueOn(h,d)).length,done:data.habits.filter(h=>habitDueOn(h,d)&&habitCompletedOn(h,d)).length}]));
  const allDays=new Set<string>();
  let completions=0;
  for(const h of data.habits){
    const keys=Object.keys(h.amounts||{}).sort(),target=Number(h.target_amount);
    if(h.target_period==='weekly'){
      const weeks=new Set<string>();
      for(const d of keys)if(habitComplete(h,d)&&!weeks.has(weekStart(d))){
        weeks.add(weekStart(d));allDays.add(d);completions++;
      }
    }else for(const d of keys)if(habitComplete(h,d)){allDays.add(d);completions++;}
  }
  const restored=(data.restores||[]).filter(r=>r.tracker==='habit').map(r=>String(r.day).slice(0,10));
  const streak=streaks([...allDays,...restored],day);
  const xp=data.stats?.xp??(completions*10+data.focus.length*5+data.goals.filter(g=>Number(g.progress)>=Number(g.target)).length*20);
  return {due,done,percent:clampProgress(done,due.length),days,activity,streak,xp,level:Math.floor(Math.sqrt(xp/100))+1};
}
export function moneyRows(data:LifeData):Row[]{
  const rows:Row[]=[...data.money.map(r=>({...r,legacy:false})),...data.legacyMoney.filter(r=>r.status==='Verified').map(r=>({...r,legacy:true}))];
  return rows.sort((a,b)=>String(b.day).localeCompare(String(a.day)));
}
export function moneyTotals(rows:Row[],currency:string){
  const income=rows.filter(r=>r.currency===currency&&r.kind==='income').reduce((n,r)=>n+Number(r.amount),0);
  const expense=rows.filter(r=>r.currency===currency&&r.kind==='expense').reduce((n,r)=>n+Number(r.amount),0);
  return {income,expense,balance:income-expense};
}
export function moneyText(value:number,currency='INR'){return new Intl.NumberFormat('en-IN',{style:'currency',currency,maximumFractionDigits:2}).format(value);}
export function greeting(){const h=new Date().getHours();return h<5?'Good night':h<12?'Good morning':h<17?'Good afternoon':h<22?'Good evening':'Good night';}
