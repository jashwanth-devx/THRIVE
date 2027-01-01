import { useState } from 'react';
import { Button, Input, Modal, Select, Textarea } from '../components/ui';
import { useLife, type Row } from '../context/LifeContext';
import { api, errorMessage } from '../lib/api';
import { defaultUnits, habitKinds, sleepHours, templates, type HabitKind } from '../shared/life';
import { localDay } from './types';

const suggestions:Record<string,string[]>={
  Wellness:['Drink water','Wake up early','Sleep on time','Meditate','Stretch','Eat healthy'],
  Fitness:['Exercise','Walk','Strength training'],
  Study:['Read a book','Study','Practice coding'],
  Productivity:['Plan tomorrow','Avoid unnecessary scrolling','Deep work'],
  'Personal development':['Journal','Learn a skill'],
};

type Field={key:string;label:string;type?:'text'|'number'|'date'|'time'|'textarea'|'select';options?:{value:string;label:string}[];optional?:boolean;step?:string};
const choices=(v:string[])=>v.map(x=>({value:x,label:x.charAt(0).toUpperCase()+x.slice(1)}));
const f=(key:string,label:string,type:Field['type']='text',options?:Field['options'],optional=false):Field=>({key,label,type,options,optional});
export type FormKind='habits'|'log'|'journal'|'focus'|'goals'|'money'|'savings'|'budgets';
export interface FormRequest {kind:FormKind;row?:Row;habit?:Row}
export function LifeForm({request,onClose}:{request:FormRequest;onClose:()=>void}){
  const {save,data}=useLife(), {kind,row,habit}=request;
  const day=data?.today||localDay();
  const defaults:Record<string,string>={
    name:'',category:'Personal development',description:'',kind:'check',unit:'times',target:'1',period:'daily',
    days:'0,1,2,3,4,5,6',start:day,end:'',visual:'auto',reminder:'',day,amount:'',detail:'',
    reflection:'',gratitude:'',notes:'',minutes:'25',label:'',title:'',progress:'0',habit_id:'',
    currency:'INR',payment_method:'',saved:'0',due_date:'',monthly_limit:'',sleepStart:'23:00',sleepEnd:'07:00'
  };
  defaults.start_date=day;
  if(kind==='habits'&&!row&&habit?.kind==='water')Object.assign(defaults,{name:'Drink water',kind:'water',unit:'ml',target:'2000',category:'Wellness'});
  if(kind==='money')defaults.kind='income';
  if(kind==='goals')defaults.period='weekly';
  if(row){
    const mapped:Row=kind==='habits'?{...row,unit:row.measurement_unit,target:row.target_amount,period:row.target_period,days:(row.schedule_days||[]).join(','),start:row.start_date?.slice(0,10),end:row.end_date?.slice(0,10),visual:row.visual_style,reminder:row.reminder_time?.slice(0,5)}:row;
    for(const [k,v] of Object.entries(mapped)) if(v!==null&&v!==undefined) defaults[k]=String(v).slice(0, k==='reminder'?5:undefined);
  }
  const [values,setValues]=useState(defaults),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const [template,setTemplate]=useState('');
  const set=(key:string,value:string)=>setValues(v=>({...v,[key]:value}));
  const moneyKind=kind==='money';
  const fields:Field[]=kind==='habits' ? [
    f('name','What habit do you want to build?'),f('kind','Measurement type','select',choices([...habitKinds])),f('category','Category'),
    f('description','Description','textarea',undefined,true),f('target','Target','number'),f('unit','Measurement unit'),
    f('period','Target period','select',choices(['daily','weekly'])),f('start','Start date','date'),
    f('end','End date','date',undefined,true),f('reminder','Reminder time','time',undefined,true),
    f('visual','Visual style','select',choices(['auto','minimal','illustrated']))
  ] : kind==='log' ? [
    f('day','Date','date'),...(habit?.kind==='sleep'?[f('sleepStart','Sleep time','time'),f('sleepEnd','Wake time','time')]:[f('amount','Amount ('+(habit?.measurement_unit||'units')+')','number')]),
    f('detail',habit?.kind==='exercise'?'Workout type / notes':'Notes','text',undefined,true)
  ] : kind==='journal' ? [f('day','Date','date'),f('reflection','Daily reflection','textarea',undefined,true),f('notes','Personal notes','textarea',undefined,true)]
  : kind==='focus' ? [f('day','Date','date'),f('minutes','Minutes','number'),f('label','Session label','text',undefined,true)]
  : kind==='goals' ? [f('title','Goal name'),f('period','Period','select',choices(['weekly','monthly'])),f('target','Target','number'),f('progress','Progress','number'),f('start_date','Start date','date'),f('habit_id','Linked habit','select',[{value:'',label:'No linked habit'},...(data?.habits||[]).map(h=>({value:h.id,label:h.name}))],true)]
  : moneyKind ? [f('kind','Type','select',choices(['income','expense'])),f('amount','Amount','number'),f('currency','Currency','select',choices(['INR','USD'])),f('category','Category'),f('day','Date','date'),f('payment_method','Payment method','text',undefined,true),f('description','Description','textarea',undefined,true)]
  : kind==='savings' ? [f('title','Savings goal'),f('target','Target amount','number'),f('saved','Saved amount','number'),f('currency','Currency','select',choices(['INR','USD'])),f('due_date','Target date','date',undefined,true)]
  : [f('category','Category'),f('monthly_limit','Monthly limit','number'),f('currency','Currency','select',choices(['INR','USD']))];
  async function submit(e:React.FormEvent){
    e.preventDefault();setError('');setBusy(true);
    try{
      const body:Row={};
      for(const field of fields){
        const v=values[field.key]||'';
        body[field.key]=field.type==='number'?Number(v):field.optional&&!v&&['end','reminder','due_date','habit_id'].includes(field.key)?null:v;
      }
      if(kind==='habits')body.days=(values.days||'').split(',').filter(Boolean).map(Number);
      if(kind==='log'){
        if(habit?.kind==='sleep')body.amount=sleepHours(values.sleepStart,values.sleepEnd);
        body.detail=[values.detail,habit?.kind==='sleep'?values.sleepStart+'–'+values.sleepEnd:''].filter(Boolean).join(' · ');
        delete body.sleepStart;delete body.sleepEnd;
      }
      if(kind==='goals'&&!body.start_date)body.start_date=day;
      const path=kind==='log'?'/api/life/habits/'+habit!.id+'/log':'/api/life/'+kind+(row?'/'+row.id:'');
      await save(async()=>{await api(path,{method:row?'PATCH':'POST',body});});
      onClose();
    }catch(err){setError(errorMessage(err));}finally{setBusy(false);}
  }
  function change(key:string,value:string){
    if(kind==='habits'&&key==='kind'){
      const k=value as HabitKind;
      setValues(v=>({...v,kind:k,unit:defaultUnits[k],target:k==='water'?'2000':k==='sleep'?'8':k==='walking'?'6000':k==='check'?'1':'20'}));
    }else set(key,value);
  }
  return <Modal open onClose={onClose} title={kind==='log'?'Log '+(habit?.name||'habit'): (row?'Edit ':'Add ')+({habits:'habit',journal:'journal entry',focus:'focus session',goals:'goal',money:'transaction',savings:'savings goal',budgets:'budget',log:'entry'}[kind])} size="lg">
    <form onSubmit={submit} className="life-form">
      <div className="life-form-grid">{fields.map(field=><label key={field.key} className={field.type==='textarea'?'full':''}>{field.label}
        {field.type==='select'?<Select value={values[field.key]||''} onChange={e=>change(field.key,e.target.value)}>{field.options?.map(o=><option key={o.value} value={o.value}>{o.label}</option>)}</Select>
        :field.type==='textarea'?<Textarea value={values[field.key]||''} onChange={e=>change(field.key,e.target.value)} required={!field.optional}/>
        :<Input type={field.type||'text'} value={values[field.key]||''} onChange={e=>change(field.key,e.target.value)} required={!field.optional}
          list={kind==='habits'&&field.key==='name'?'habit-suggestions':undefined}
          min={field.type==='number'?(['progress','saved'].includes(field.key)?0:0.01):undefined} step={field.type==='number'?'any':undefined}/>}
      </label>)}</div>
      {kind==='habits'&&!row&&<label>Suggested habit<Select value={template} onChange={e=>{
        const value=e.target.value;setTemplate(value);const t=templates.find(x=>x.name===value);
        if(t)setValues(v=>({...v,name:t.name,kind:t.kind,target:String(t.target),unit:t.unit,category:t.category}));
        else if(value.startsWith('suggest:')){
          const name=value.slice(8),category=Object.entries(suggestions).find(([,ns])=>ns.includes(name))?.[0]||'Personal development';
          setValues(v=>({...v,name,category,kind:'check',unit:'times',target:'1'}));
        }
      }}><option value="">Choose a template</option>
        {Object.entries(suggestions).map(([category,names])=><optgroup label={category} key={category}>
          {templates.filter(t=>t.category===category).map(t=><option key={t.name}>{t.name}</option>)}
          {names.filter(n=>!templates.some(t=>t.name===n)).map(n=><option key={n} value={'suggest:'+n}>{n}</option>)}
        </optgroup>)}
        {templates.filter(t=>!Object.keys(suggestions).includes(t.category)).map(t=><option key={t.name}>{t.name}</option>)}
      </Select></label>}
      {kind==='habits'&&<datalist id="habit-suggestions">{Object.values(suggestions).flat().map(n=><option key={n} value={n}/>)}</datalist>}
      {kind==='habits'&&<fieldset className="life-days"><legend>Scheduled weekdays</legend>{['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map((d,i)=>{
        const selected=values.days.split(',').includes(String(i));
        return <button type="button" key={d} aria-pressed={selected} onClick={()=>{
          const setDays=new Set(values.days.split(',').filter(Boolean));selected?setDays.delete(String(i)):setDays.add(String(i));set('days',[...setDays].sort().join(','));
        }}>{d}</button>;
      })}</fieldset>}
      {error&&<p role="alert" className="life-muted">{error}</p>}
      <div className="life-actions"><Button variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" loading={busy}>Save</Button></div>
    </form>
  </Modal>;
}
