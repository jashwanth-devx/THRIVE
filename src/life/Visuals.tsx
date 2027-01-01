import { useId } from 'react';
import { BookOpen, Footprints, Moon, Activity, Flower2, CircleCheck, SlidersHorizontal } from 'lucide-react';
import { clampProgress, type HabitKind } from '../shared/life';

export function WaterBottle({amount,target}:{amount:number;target:number}){
  const id=useId().replace(/:/g,''), pct=clampProgress(amount,target);
  const y=166-(pct/100)*138;
  return <div className="bottle-wrap" aria-label={pct+' percent of water target'}>
    <svg viewBox="0 0 110 180" className="bottle-svg" aria-hidden="true">
      <defs><clipPath id={id}><path d="M38 28h34v13c0 8 15 12 15 27v76c0 10-6 15-17 15H40c-11 0-17-5-17-15V68c0-15 15-19 15-27Z"/></clipPath></defs>
      <path d="M38 28h34v13c0 8 15 12 15 27v76c0 10-6 15-17 15H40c-11 0-17-5-17-15V68c0-15 15-19 15-27Z" fill="#191919" stroke="#a3a3a3" strokeWidth="1.5"/>
      <g clipPath={'url(#'+id+')'}>
        <g className="water-rise" style={{transform:'translateY('+y+'px)'}}>
          <g className="water-wave">
            <path d="M-20 0 Q0 -7 20 0 T60 0 T100 0 T140 0 V180 H-20Z" fill="#a3a3a3" opacity=".72"/>
            <path d="M-20 5 Q5 11 30 5 T80 5 T130 5" fill="none" stroke="#fff" opacity=".55" strokeWidth="1.4"/>
          </g>
        </g>
        <path d="M31 70v65M35 60l-3 6" stroke="white" opacity=".3" strokeWidth="3" strokeLinecap="round"/>
        {[78,94,110,126].map(v=><path key={v} d={'M74 '+v+'h8'} stroke="#ddd" opacity=".45"/>)}
      </g>
      <rect x="36" y="17" width="38" height="13" rx="4" fill="#343434" stroke="#aaa"/>
      <path d="M40 21h30" stroke="#777"/>
    </svg>
    <strong>{pct}%</strong>
  </div>;
}
export function HabitVisual({kind,amount,target,style}:{kind:HabitKind;amount:number;target:number;style?:string}){
  const pct=clampProgress(amount,target);
  if(style==='minimal')return <div className="habit-visual"><strong className="dashboard-number">{pct}%</strong><Progress value={pct}/></div>;
  if(kind==='water')return <WaterBottle amount={amount} target={target}/>;
  return <div className="habit-visual" aria-label={kind+' progress '+pct+' percent'}>
    <svg viewBox="0 0 90 90" className="habit-illustration" aria-hidden="true" fill="none" stroke="#bdbdc2" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="45" cy="45" r="38" stroke="#414145"/>
      <circle cx="45" cy="45" r="38" stroke="#eee" strokeWidth="2.5" strokeDasharray={pct*2.388+' 239'} transform="rotate(-90 45 45)" className="illustration-progress"/>
      {kind==='reading'?<>
        <path d="M18 29q13-5 27 3 14-8 27-3v29q-13-3-27 5-14-8-27-5z M45 32v31" fill="#202024"/>
        {[36,42,48,54].map((y,i)=><g key={y}><path d={'M23 '+y+'q9 -2 17 3'} stroke={i*25<pct?'#fff':'#777'}/><path d={'M50 '+(y+3)+'q8 -5 17 -3'} stroke={i*25<pct?'#fff':'#777'}/></g>)}
      </>:kind==='exercise'?<>
        <path d="M17 48h14l6-17 9 29 8-23 5 11h14" stroke="#eee" strokeWidth="2.5"/>
        <path d="M24 25l4 4m34-4-4 4M24 65l4-4m34 4-4-4" stroke="#777"/>
      </>:kind==='sleep'?<>
        <path d="M54 21a24 24 0 1 0 14 36A22 22 0 0 1 54 21Z" fill={pct?'#777':'#242424'}/>
        <path d="M62 27v9m-4-4h8m-6 10v5m-3-2h6"/>
      </>:kind==='meditation'?<>
        {[10,17,24].map((r,i)=><circle key={r} cx="45" cy="45" r={r} stroke={pct>i*33?'#eee':'#555'} className="meditation-ring"/>)}
        <path d="M45 33q-10 12 0 24 10-12 0-24Z" fill="#777"/>
      </>:kind==='walking'?<>
        {[0,1,2,3].map((v)=><g key={v} transform={'translate('+(23+v*12)+' '+(v%2?34:44)+') rotate(22)'} fill={pct>v*25?'#ddd':'#555'} stroke="none"><ellipse rx="3.5" ry="7"/><ellipse cy="10" rx="3" ry="3.5"/></g>)}
      </>:<><path d="M31 45l10 10 20-23" stroke="#eee" strokeWidth="3"/></>}
    </svg><span>{pct}%</span>
  </div>;
}
export function Progress({value}:{value:number}){
  return <div className="life-progress" role="progressbar" aria-valuenow={Math.round(Math.max(0,Math.min(100,value)))} aria-valuemin={0} aria-valuemax={100}><span style={{width:Math.max(0,Math.min(100,value))+'%'}}/></div>;
}
