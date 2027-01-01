import { shiftDay } from './life';
const prompts=[
  'What did you do today that made you proud?', 'What challenged you today?',
  'What would you do differently tomorrow?', 'What did you learn about yourself?',
  'What distracted you from your priorities?', 'What small improvement can you make tomorrow?',
  'When did you feel most present today?', 'What deserves more of your attention this week?'
];
export function reflectionPrompt(day:string){
  const n=Math.floor(Date.parse(day+'T12:00:00Z')/86400000);
  return prompts[((n%prompts.length)+prompts.length)%prompts.length];
}
export function annualProgress(goal:{target:number;start_date:string;deadline:string;currency:string},income:Array<{kind:string;amount:number;currency:string;day:string}>,today:string){
  const earned=income.filter(r=>r.kind==='income'&&r.currency===goal.currency&&r.day>=goal.start_date&&r.day<=goal.deadline&&r.day<=today)
    .reduce((n,r)=>n+Number(r.amount),0);
  const remaining=Math.max(0,Number(goal.target)-earned),first=today>goal.start_date?today:goal.start_date;
  const days=first>goal.deadline?0:Math.round((Date.parse(goal.deadline+'T12:00:00Z')-Date.parse(first+'T12:00:00Z'))/86400000)+1;
  let months=0;
  for(let d=first;d<=goal.deadline&&months<1200;){
    const date=new Date(d+'T12:00:00Z'),year=date.getUTCFullYear(),month=date.getUTCMonth();
    const total=new Date(Date.UTC(year,month+1,0)).getUTCDate(),end=d.slice(0,7)+'-'+String(total).padStart(2,'0');
    const last=end<goal.deadline?end:goal.deadline;
    months+=(Math.round((Date.parse(last+'T12:00:00Z')-Date.parse(d+'T12:00:00Z'))/86400000)+1)/total;
    d=shiftDay(last,1);
  }
  return {earned,remaining,days,months,percent:Number(goal.target)>0?Math.min(100,earned/Number(goal.target)*100):0,
    monthly:months?remaining/months:null,weekly:days?remaining/(days/7):null,daily:days?remaining/days:null};
}
