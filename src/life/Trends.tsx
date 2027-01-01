import { useEffect } from 'react';
import { useMotionValue, useSpring, useTransform, motion, useReducedMotion } from 'framer-motion';
import type { Row } from '../context/LifeContext';
import { moneyText } from './types';
import { shiftDay } from '../shared/life';

export function AnimatedMoney({value,currency}:{value:number;currency:string}){
  const raw=useMotionValue(value),spring=useSpring(raw,{stiffness:100,damping:26}),reduced=useReducedMotion();
  const text=useTransform(spring,n=>moneyText(n,currency));
  useEffect(()=>{raw.set(value);if(reduced)spring.jump(value);},[value,raw,spring,reduced]);
  return <motion.span>{text}</motion.span>;
}
export function TrendChart({values,label,currency,days}:{values:number[];label:string;currency:string;days:string[]}){
  const min=Math.min(0,...values),max=Math.max(1,...values),range=max-min;
  const points=values.map((v,i)=>[12+i*576/Math.max(1,values.length-1),130-(v-min)/range*112]);
  const line=points.map(p=>p.join(',')).join(' ');
  return <div className="life-trend"><div className="life-list-row"><strong>{label}</strong><span>{moneyText(values.at(-1)||0,currency)}</span></div>
    <svg viewBox="0 0 600 148" role="img" aria-label={label+' from '+days[0]+' to '+days.at(-1)}>
      {[18,55,92,130].map(y=><path key={y} d={'M12 '+y+'H588'} stroke="#ffffff18" strokeDasharray="3 5"/>)}
      <polyline points={line} stroke="#e4e4e7" strokeWidth="2.5" fill="none" strokeLinejoin="round"/>
      {points.length>0&&<circle cx={points.at(-1)![0]} cy={points.at(-1)![1]} r="4" fill="#fff"/>}
    </svg><div className="life-list-row life-small"><span>{days[0]}</span><span>{days.at(-1)}</span></div>
  </div>;
}
export function balanceSeries(rows:Row[],start:string,today:string,currency:string){
  const days:string[]=[];for(let d=start;d<=today&&days.length<32;d=shiftDay(d,1))days.push(d);
  const filtered=rows.filter(r=>r.currency===currency);
  const net=(r:Row)=>Number(r.amount)*(r.kind==='income'?1:-1);
  let balance=filtered.filter(r=>r.day<start).reduce((n,r)=>n+net(r),0);
  return {days,values:days.map(d=>{balance+=filtered.filter(r=>r.day===d).reduce((n,r)=>n+net(r),0);return balance;})};
}
export function savingsSeries(events:Row[],start:string,today:string,currency:string){
  const days:string[]=[];for(let d=start;d<=today&&days.length<32;d=shiftDay(d,1))days.push(d);
  const relevant=events.filter(r=>r.currency===currency).slice().sort((a,b)=>String(a.recorded_at).localeCompare(String(b.recorded_at)));
  const balances=new Map<string,number>();let index=0;
  const values=days.map(d=>{
    while(index<relevant.length&&String(relevant[index].recorded_at).slice(0,10)<=d){
      const e=relevant[index++];balances.set(e.savings_id,Number(e.saved));
    }
    return [...balances.values()].reduce((n,v)=>n+v,0);
  });
  return {days,values,hasData:relevant.length>0};
}
