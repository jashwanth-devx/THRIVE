import { useEffect, useRef, useState } from 'react';
import { useMotionValue, useMotionValueEvent, useReducedMotion, useSpring } from 'framer-motion';
import { Volume2, VolumeX } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export function ZenScene(){
  return <svg className="zen-scene" viewBox="0 0 760 320" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <defs>
      <pattern id="zen-hatch" width="5" height="5" patternUnits="userSpaceOnUse"><path d="M0 5L5 0" stroke="#8a8a8a" strokeWidth=".65"/></pattern>
      <pattern id="zen-lines" width="12" height="6" patternUnits="userSpaceOnUse"><path d="M0 3h8" stroke="#a0a0a0" strokeWidth=".6"/></pattern>
      <pattern id="zen-screen" width="4" height="4" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r=".7" fill="#aaa"/></pattern>
      <g id="zen-pine" stroke="#777" strokeWidth=".8" fill="#111">
        <path d="M0 0l-5 12 3-2-9 12 5-2-13 14 8-3-15 15 14-5-17 16 23-8 3 12h5l2-12 23 8-17-16 14 5-15-15 8 3-13-14 5 2-9-12 3 2z"/>
        <path d="M0 10v48m0-34l-8 9m8 0l10 10m-10-4l-14 12" fill="none" opacity=".5"/>
      </g>
      <linearGradient id="zen-sky" x2="0" y2="1"><stop stopColor="#111"/><stop offset="1" stopColor="#484848"/></linearGradient>
      <linearGradient id="zen-fade"><stop stopColor="#101010"/><stop offset=".38" stopColor="#101010" stopOpacity=".72"/><stop offset=".75" stopColor="#101010" stopOpacity="0"/></linearGradient>
    </defs>
    <path d="M0 0h760v320H0z" fill="url(#zen-sky)"/>
    <circle cx="565" cy="72" r="42" fill="#d5d5d5" opacity=".8"/>
    <circle cx="565" cy="72" r="47" fill="none" stroke="#bcbcbc" opacity=".25"/>
    <g className="zen-cloud" fill="none" stroke="#aaa" opacity=".38">
      <path d="M245 49q34-13 70-5t62-4m-150 18q41-12 84-4m113 25q23-9 47-3t45-4m85-28q41-8 87 0t81-5"/>
      <path d="M272 67h52m64-38h34m217 39h70" strokeWidth="2"/>
    </g>
    <path d="M0 205l62-36 30 10 61-51 46 37 61-55 34 30 62-72 43 49 37-35 48 60 43-38 31 32 50-52 53 53 44-26 65 44 50-33 40 30v133H0z" fill="#464646" stroke="#777"/>
    <path d="M260 110l34 30 62-72 43 49-27-13-16-25-16 36-19 8-16 27-21-12z" fill="#aaa" opacity=".65"/>
    <g fill="none" stroke="#aaa" strokeWidth=".8" opacity=".55">
      <path d="M355 74l-9 28-16 14-18 29m46-63 8 27 25 20m-36-38-5 31-14 18m-134 22 17 15 25 11m-33-29 9 15 13 7m350-91-12 27-17 17"/>
    </g>
    <path d="M556 136l50-52 53 53-28-14-25-27-16 32z" fill="#bcbcbc" opacity=".58"/>
    <path d="M0 230l94-32 41 12 71-52 51 34 64-42 57 37 58-41 41 29 49-29 63 40 44-33 57 32 70-40v175H0z" fill="#292929" stroke="#777"/>
    <path d="M0 238l94-40 41 12 71-52 51 34 64-42 57 37 58-41 41 29 49-29 63 40 44-33 57 32 70-40v34L0 280z" fill="url(#zen-hatch)" opacity=".48"/>
    <path d="M0 229l94-31 41 12 71-52 51 34 64-42 57 37 58-41 41 29 49-29 63 40 44-33 57 32 70-40v24L0 260z" fill="url(#zen-screen)" opacity=".2"/>
    <g className="zen-mist" fill="none" stroke="#ccc" opacity=".27" strokeLinecap="round">
      <path d="M201 204q83-11 150-3t132-8m-68 18q86-13 169-5t156-9" strokeWidth="4"/>
      <path d="M270 219q84-9 161-3m101-22q68-7 126-2" strokeWidth="2"/>
    </g>
    <path d="M0 258l84-20 57 11 63-22 61 18 58-15 44 9 73-14 67 12 62-18 64 12 65-18 62 8v99H0z" fill="#191919"/>
    <path d="M259 320l124-66 71-15 41 5-72 25-46 51z" fill="#5c5c5c"/>
    <path d="M259 320l124-66 71-15 41 5-72 25-46 51z" fill="url(#zen-lines)" opacity=".6"/>
    <g fill="#111" stroke="#777" strokeWidth="1">
      <path d="M563 224v-33h52v33z M557 191q15-4 20-15h24q5 11 20 15z M570 176q13-3 18-13h4q6 10 18 13z"/>
      <path d="M570 223v-28m10 28v-28m18 28v-28m10 28v-28m-21 27v-25h8v25" fill="none"/>
      <path d="M544 231l40-8 46 2 19 8z"/>
    </g>
    <g fill="#0a0a0a" stroke="#777" strokeWidth="1">
      <path d="M0 305q102-36 198-27l66 11 55 31H0z"/>
      <path d="M760 255l-65 12-55 22-45 31h165z"/>
      <path d="M493 277q-7-15-4-27 3-9 10-10 7 1 10 10l-3 10 7 17-5 3-3-13-1 15 5 20-7 2-6-18-5 17-7-2 5-24z"/>
      <path d="M489 251q-2-16 10-17 13 2 12 16l-6-5-7 2-5 8z"/>
      <path d="M484 273q11 5 24 0l7 12-18-5-17 4z" fill="#303030"/>
      <path d="M493 247q6-6 13 0m-10 19 5 4 5-4m-15 18 9 6 8-5m-10 6-3 12" fill="none" stroke="#999" strokeWidth=".8"/>
    </g>
    {[ [691,222,.9],[721,210,1.2],[752,217,1.1],[657,245,.6],[31,259,.8],[4,244,1.2] ].map(([x,y,s],i)=>
      <use key={i} href="#zen-pine" transform={`translate(${x} ${y}) scale(${s})`}/>)}
    <g stroke="#aaa" opacity=".25" className="zen-rain">
      {Array.from({length:34},(_,i)=><path key={i} d={`M${270+(i*73)%485} ${(i*47)%290}l-5 13`}/>)}
    </g>
    <path d="M0 0h760v320H0z" fill="url(#zen-fade)"/>
  </svg>;
}

export function BloomFlower({progress}:{progress:number}){
  const p=Math.max(0,Math.min(100,progress))/100,reduced=useReducedMotion();
  const raw=useMotionValue(p),spring=useSpring(raw,{stiffness:95,damping:23});
  const [bloom,setBloom]=useState(p);
  useMotionValueEvent(spring,'change',setBloom);
  useEffect(()=>{raw.set(p);if(reduced){spring.jump(p);setBloom(p);}},[p,raw,spring,reduced]);
  return <svg className="bloom-flower" viewBox="0 0 200 200" role="img" aria-label={Math.round(p*100)+' percent habit completion, flower bloom'}>
    <defs>
      <linearGradient id="petal-shade" x1="0" x2="0" y1="0" y2="1"><stop stopColor="#f5f5f5"/><stop offset=".45" stopColor="#a9a9a9"/><stop offset="1" stopColor="#373737"/></linearGradient>
      <radialGradient id="flower-core"><stop stopColor="#eee"/><stop offset="1" stopColor="#666"/></radialGradient>
    </defs>
    <path d="M101 104q-7 43 0 84m-1-34q-24-32-47-24 11 24 47 30m0 13q26-36 48-31-13 24-47 35" fill="#393939" stroke="#999" strokeWidth="1.2"/>
    <g transform="translate(100 91)">
      {[{n:12,r:1,o:15},{n:9,r:.73,o:0},{n:7,r:.48,o:22}].map((layer,j)=>
        Array.from({length:layer.n},(_,i)=>{
          const a=i*360/layer.n+layer.o,angle=a>180?a-360:a;
          const v=Math.max(0,Math.min(1,bloom));
          return <g key={j+'-'+i} transform={`rotate(${angle*v}) scale(${layer.r*(.46+.54*v)} ${layer.r*(.75+.25*v)})`}>
            <path d="M0 4C-24-12-28-39 0-68 28-39 24-12 0 4Z" fill="url(#petal-shade)" stroke="#ddd" strokeWidth=".8"/>
            <path d="M0 1Q-8-24 0-60m-1 51Q-16-30-5-48m6 40Q14-28 6-49" fill="none" stroke="#555" strokeWidth=".8" opacity=".7"/>
          </g>;
        })
      )}
      <circle r={8+5*p} fill="url(#flower-core)" stroke="#ddd"/>
      {Array.from({length:10},(_,i)=><circle key={i} cx={Math.cos(i*.628)*6} cy={Math.sin(i*.628)*6} r="1.1" fill="#555"/>)}
    </g>
    <g className="flower-particles" fill="#ddd" opacity={.15+.5*p}>
      {[ [29,65],[163,42],[177,98],[39,103],[75,25],[137,22] ].map(([x,y],i)=><circle key={i} cx={x} cy={y} r={i%2?1.3:2}/>)}
    </g>
  </svg>;
}

export function FocusScene(){
  return <svg className="focus-scene" viewBox="0 0 620 140" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <circle cx="310" cy="48" r="25" fill="#aaa" opacity=".75"/>
    <g fill="#252525" stroke="#777" strokeWidth="1">
      <path d="M0 91l47-17 35 12 58-41 50 32 44-17 45 28 44-17 47 19 47-35 40 25 47-42 61 44 65-18v76H0z"/>
      <path d="M0 106l63-19 53 19 58-20 51 16 50-10 47 15 51-12 56 13 53-20 58 15 80-19v56H0z" fill="#151515"/>
    </g>
    <g className="zen-mist" fill="none" stroke="#aaa" opacity=".35">
      {[112,119,127,135].map((y,i)=><path key={y} d={`M${210-i*25} ${y}q100-5 200 0`}/>)}
    </g>
  </svg>;
}

export function AmbientToggle(){
  const {user}=useAuth(),storageKey='thrive-zen-sound:'+(user?.id||'guest');
  const audio=useRef<AudioContext|null>(null),gain=useRef<GainNode|null>(null);
  const [on,setOn]=useState(false),[available,setAvailable]=useState(true);
  async function start(){
    try{
      const ctx=audio.current||new AudioContext();audio.current=ctx;
      if(!gain.current){
        const master=ctx.createGain();master.gain.value=0;master.connect(ctx.destination);gain.current=master;
        // Original, locally synthesized wind and soft sustained tones.
        const buffer=ctx.createBuffer(1,ctx.sampleRate*4,ctx.sampleRate),d=buffer.getChannelData(0);
        let last=0;for(let i=0;i<d.length;i++){last=(last+.02*(Math.random()*2-1))/1.02;d[i]=last*3;}
        const noise=ctx.createBufferSource();noise.buffer=buffer;noise.loop=true;
        const filter=ctx.createBiquadFilter();filter.type='lowpass';filter.frequency.value=650;
        const wind=ctx.createGain();wind.gain.value=.16;noise.connect(filter).connect(wind).connect(master);noise.start();
        [110,164.81,220].forEach((f,i)=>{const osc=ctx.createOscillator(),g=ctx.createGain();osc.type='sine';osc.frequency.value=f;g.gain.value=.025/(i+1);osc.connect(g).connect(master);osc.start();});
      }
      await ctx.resume();gain.current.gain.setTargetAtTime(.38,ctx.currentTime,.35);
      setOn(true);setAvailable(true);try{localStorage.setItem(storageKey,'on');}catch{}
    }catch{setAvailable(false);setOn(false);}
  }
  function stop(){
    if(audio.current&&gain.current)gain.current.gain.setTargetAtTime(0,audio.current.currentTime,.15);
    setOn(false);try{localStorage.setItem(storageKey,'off');}catch{}
  }
  useEffect(()=>{
    // A saved preference still requires a user gesture on browsers that block autoplay.
    setOn(false);setAvailable(true);
    let preferred=false;try{preferred=localStorage.getItem(storageKey)==='on';}catch{}
    const resume=()=>{if(preferred){preferred=false;void start();}};
    window.addEventListener('pointerdown',resume,{once:true});window.addEventListener('keydown',resume,{once:true});
    return ()=>{window.removeEventListener('pointerdown',resume);window.removeEventListener('keydown',resume);void audio.current?.close();audio.current=null;gain.current=null;};
  },[storageKey]);
  return <button className="life-button secondary" aria-pressed={on} onClick={()=>on?stop():void start()}>
    {on?<Volume2 size={16}/>:<VolumeX size={16}/>} {available?(on?'Sound on':'Sound off'):'Audio unavailable'}
  </button>;
}
