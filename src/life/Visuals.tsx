import { useId } from 'react';
import { BookOpen, Footprints, Moon, Activity, Flower2, CircleCheck, SlidersHorizontal } from 'lucide-react';
import { clampProgress, type HabitKind } from '../shared/life';

export function CityArtwork(){
  return <svg className="city-art" viewBox="0 0 650 270" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
    <defs>
      <pattern id="city-hatch" width="5" height="5" patternUnits="userSpaceOnUse"><path d="M0 5L5 0" stroke="#aaa" strokeWidth=".55" opacity=".45"/></pattern>
      <pattern id="city-windows" width="9" height="11" patternUnits="userSpaceOnUse"><path d="M2 2h3v5H2z" fill="#858585" opacity=".52"/></pattern>
    </defs>
    <circle cx="456" cy="75" r="49" fill="#b9b9b9" opacity=".25"/>
    <g stroke="#858585" strokeWidth="1" fill="#161616">
      <path d="M0 220L40 188 74 200 103 171 145 190 185 151 233 175 265 145 304 163 352 122 395 153 434 131 469 152 512 113 558 145 600 128 650 148V270H0Z"/>
      <path d="M0 240h55v-45h22v-24h18v69h18v-56h31v-35h13v-15h7v16h12v90h15v-71h22v-13h22v84h15v-62h24v-39h21v-29h8v29h17v101h16v-81h27v-48h28v-24h10v24h21v129h16v-65h18v-43h27v-33h8v33h25v108h17v-93h31v-36h12v-23h6v23h20v129h14v-76h22v-30h28v106h25v-56h35v106H0Z" fill="url(#city-windows)"/>
      <path d="M0 250h34v-38h36v-13h12v51h22v-32h23v-40h21v-18h9v18h18v72h18v-43h26v-29h31v72h21v-57h21v-44h22v-25h9v25h24v101h20v-47h27v-56h25v-21h16v21h25v103h21v-72h28v-54h17v-19h9v19h21v126h28v-60h27v-31h27v91h30v40H0Z" fill="#111"/>
      <path d="M0 260L650 227V270H0Z" fill="url(#city-hatch)"/>
    </g>
    <g stroke="#c0c0c0" opacity=".32" fill="none"><path d="M322 270L650 239M397 270l253-23M490 270l160-14M541 270l109-9"/><path d="M345 205v-47m8 42v-40m7 37v-35m105 39v-39m9 37v-42m9 36v-36"/></g>
  </svg>;
}
export function WaterBottle({amount,target}:{amount:number;target:number}){
  const id=useId().replace(/:/g,''), pct=clampProgress(amount,target);
  const y=166-(pct/100)*138;
  return <div className="bottle-wrap" aria-label={pct+' percent of water target'}>
    <svg viewBox="0 0 110 180" className="bottle-svg" aria-hidden="true">
      <defs><clipPath id={id}><path d="M38 28h34v13c0 8 15 12 15 27v76c0 10-6 15-17 15H40c-11 0-17-5-17-15V68c0-15 15-19 15-27Z"/></clipPath></defs>
      <path d="M38 28h34v13c0 8 15 12 15 27v76c0 10-6 15-17 15H40c-11 0-17-5-17-15V68c0-15 15-19 15-27Z" fill="#191919" stroke="#a3a3a3" strokeWidth="1.5"/>
      <g clipPath={'url(#'+id+')'}>
        <g className="water-rise" style={{transform:'translateY('+y+'px)'}}>
          <path d="M10 0 Q26 -6 43 0 T76 0 T110 0 V180 H10Z" fill="#a3a3a3" opacity=".68"/>
          <path d="M10 4 Q30 10 48 4 T84 4 T118 4" fill="none" stroke="#eee" opacity=".5"/>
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
