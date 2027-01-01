import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { all, get, run, tx } from '../db';
import { asyncRoute, HttpError, parseBody } from '../lib/http';
import { rankings } from '../lib/lifeGrowth';
import { isScheduled } from '../../src/shared/life';

export const growthRouter=Router();
const id=()=>crypto.randomUUID();
const date=z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(s=>!Number.isNaN(Date.parse(s+'T12:00:00Z'))&&new Date(s+'T12:00:00Z').toISOString().slice(0,10)===s);
const amount=z.number().finite().positive().max(1e10);
function today(tz:string){
  try{return new Intl.DateTimeFormat('en-CA',{timeZone:tz,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());}
  catch{return new Date().toISOString().slice(0,10);}
}
function localDate(tz:string){
  try{const p=new Intl.DateTimeFormat('en-GB',{timeZone:tz,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());
    const v=(k:string)=>p.find(x=>x.type===k)?.value||'';return v('year')+'-'+v('month')+'-'+v('day');}
  catch{return new Date().toISOString().slice(0,10);}
}
growthRouter.get('/rank',asyncRoute(async(req,res)=>{
  const period=z.enum(['weekly','monthly','all']).catch('weekly').parse(req.query.period);
  res.json({rank:rankings(period,req.member!.id)[0]||null});
}));
growthRouter.put('/profile-details',asyncRoute(async(req,res)=>{
  const b=parseBody(z.object({
    displayName:z.string().trim().min(1).max(80).optional(),
    avatarUrl:z.string().max(1000).refine(v=>!v||/^https:\/\//i.test(v),'Use an HTTPS image URL.').optional(),
    details:z.object({
      age:z.number().int().min(13).max(120).nullable().optional(),height:z.number().min(50).max(260).nullable().optional(),
      weight:z.number().min(20).max(500).nullable().optional(),goals:z.string().max(2000).optional(),
      scrolling:z.string().max(120).optional(),distraction:z.string().max(300).optional(),
      phoneTime:z.string().max(120).optional(),bodyGoal:z.string().max(100).optional(),
      activity:z.string().max(100).optional(),diet:z.string().max(100).optional(),
      allergies:z.string().max(1000).optional(),equipment:z.string().max(500).optional(),
      earningGoal2027:z.number().finite().positive().max(1e10).nullable().optional(),
      earningCurrency2027:z.enum(['INR','USD']).optional(),
      gamingHours30d:z.number().finite().min(0).max(744).nullable().optional(),
      publicBio:z.string().max(280).optional(),
      publicMilestones:z.array(z.string().trim().min(1).max(100)).max(6).optional(),
      medicalCaution:z.boolean().optional(),onboardingStep:z.number().int().min(0).max(2).optional(),
    }).strict().optional(),onboardingComplete:z.boolean().optional(),showAvatar:z.boolean().optional(),
  }).strict(),req.body);
  const m=req.member!.id;
  tx(()=>{
    if(b.displayName)run('UPDATE profiles SET display_name=?,updated_at=now() WHERE id=?',b.displayName,m);
    if(b.avatarUrl!==undefined)run('UPDATE profiles SET avatar_url=?,updated_at=now() WHERE id=?',b.avatarUrl||null,m);
    run(`INSERT INTO life_profile_details(member_id,details,onboarding_complete,show_avatar) VALUES (?,?::jsonb,(?::int=1),(?::int=1))
      ON CONFLICT(member_id) DO UPDATE SET details=life_profile_details.details||excluded.details,
      onboarding_complete=coalesce(?::int=1,life_profile_details.onboarding_complete),
      show_avatar=coalesce(?::int=1,life_profile_details.show_avatar),updated_at=now()`,
      m,JSON.stringify(b.details||{}),Number(b.onboardingComplete??false),Number(b.showAvatar??false),
      b.onboardingComplete===undefined?null:Number(b.onboardingComplete),b.showAvatar===undefined?null:Number(b.showAvatar));
  });
  res.json({ok:true});
}));
growthRouter.put('/showcase',asyncRoute(async(req,res)=>{
  const {codes}=parseBody(z.object({codes:z.array(z.string().max(80)).max(6)}).refine(v=>new Set(v.codes).size===v.codes.length),req.body);
  const m=req.member!.id;
  tx(()=>{
    get('SELECT id FROM profiles WHERE id=? FOR UPDATE',m);
    for(const code of codes)if(!get(`SELECT 1 FROM life_earned_badges b join life_badge_catalog c on c.code=b.code
      WHERE b.member_id=? AND b.code=? AND c.showcase_allowed`,m,code))throw new HttpError(422,'Only eligible earned badges can be showcased.');
    run('UPDATE life_earned_badges SET showcase_position=NULL WHERE member_id=?',m);
    codes.forEach((code,i)=>run('UPDATE life_earned_badges SET showcase_position=? WHERE member_id=? AND code=?',i,m,code));
  });
  res.json({ok:true});
}));
growthRouter.post('/focus-session/start',asyncRoute(async(req,res)=>{
  const {minutes}=parseBody(z.object({minutes:z.number().int().min(1).max(180)}).strict(),req.body);
  const m=req.member!.id,s=id();
  tx(()=>{
    get('SELECT id FROM profiles WHERE id=? FOR UPDATE',m);
    run('UPDATE life_focus_sessions SET cancelled_at=now() WHERE member_id=? AND finished_at IS NULL AND cancelled_at IS NULL',m);
    run('INSERT INTO life_focus_sessions(id,member_id,minutes) VALUES (?,?,?)',s,m,minutes);
  });res.status(201).json({id:s});
}));
growthRouter.post('/focus-session/:id/finish',asyncRoute(async(req,res)=>{
  const m=req.member!.id;
  tx(()=>{
    const s=get<{minutes:number;finished_at:string|null;cancelled_at:string|null;ready:boolean}>(
      `SELECT minutes,finished_at,cancelled_at,paused_at IS NULL AND now()>=started_at+minutes*interval '1 minute' ready
       FROM life_focus_sessions WHERE id=? AND member_id=? FOR UPDATE`,req.params.id,m);
    if(!s)throw new HttpError(404,'Session not found.');
    if(s.finished_at)return;
    if(s.cancelled_at||!s.ready)throw new HttpError(409,'Focus session has not finished.');
    const f=id();
    run('INSERT INTO life_focus(id,member_id,day,minutes,label) VALUES (?,?,?,?,?)',f,m,localDate(req.member!.timezone),s.minutes,'Pomodoro');
    run('UPDATE life_focus_sessions SET finished_at=now(),focus_id=? WHERE id=? AND member_id=?',f,req.params.id,m);
  });res.json({ok:true});
}));
growthRouter.post('/focus-session/:id/:action',asyncRoute(async(req,res,next)=>{
  const action=req.params.action;
  if(action!=='pause'&&action!=='resume'){next();return;}
  const sql=action==='pause'
    ? 'UPDATE life_focus_sessions SET paused_at=now() WHERE id=? AND member_id=? AND finished_at IS NULL AND cancelled_at IS NULL AND paused_at IS NULL'
    : 'UPDATE life_focus_sessions SET started_at=started_at+(now()-paused_at),paused_at=NULL WHERE id=? AND member_id=? AND finished_at IS NULL AND cancelled_at IS NULL AND paused_at IS NOT NULL';
  if(!run(sql,req.params.id,req.member!.id).changes)throw new HttpError(409,'Session cannot be changed.');
  res.json({ok:true});
}));
growthRouter.post('/focus-session/:id/cancel',asyncRoute(async(req,res)=>{
  run('UPDATE life_focus_sessions SET cancelled_at=now() WHERE id=? AND member_id=? AND finished_at IS NULL AND cancelled_at IS NULL',req.params.id,req.member!.id);
  res.json({ok:true});
}));
growthRouter.post('/restores',asyncRoute(async(req,res)=>{
  const b=parseBody(z.object({tracker:z.enum(['habit','journal']),trackerId:z.string().nullable().default(null),day:date}).strict(),req.body);
  const m=req.member!.id,now=localDate(req.member!.timezone),month=now.slice(0,7)+'-01';
  if(b.day>=now||b.day<month)throw new HttpError(422,'Choose a past day in the current month.');
  tx(()=>{
    get('SELECT id FROM profiles WHERE id=? FOR UPDATE',m);
    const count=get<{n:number}>('SELECT count(*)::int n FROM life_streak_restores WHERE member_id=? AND allowance_month=?',m,month)!.n;
    if(count>=3)throw new HttpError(409,'Monthly restores exhausted.');
    if(get('SELECT id FROM life_streak_restores WHERE member_id=? AND day=?',m,b.day))throw new HttpError(409,'This day was already restored.');
    if(b.tracker==='habit'){
      const h=get<{schedule_days:number[];start_date:string|null;end_date:string|null;target_period:string}>(
        'SELECT schedule_days,start_date,end_date,target_period FROM habits WHERE id=? AND member_id=? AND archived_at IS NULL',b.trackerId,m);
      if(!h||h.target_period!=='daily'||!isScheduled(b.day,h.schedule_days,h.start_date,h.end_date))throw new HttpError(422,'Choose an eligible daily habit.');
      if(get('SELECT id FROM habit_checkins WHERE member_id=? AND habit_id=? AND checkin_date=? AND archived_at IS NULL',m,b.trackerId,b.day))throw new HttpError(409,'This habit was completed.');
    }else if(get('SELECT id FROM life_journal WHERE member_id=? AND day=? AND archived_at IS NULL AND (trim(reflection)<>\'\' OR trim(notes)<>\'\' OR trim(gratitude)<>\'\')',m,b.day))
      throw new HttpError(409,'A journal entry already exists for this day.');
    run('INSERT INTO life_streak_restores(id,member_id,tracker,tracker_id,day,allowance_month) VALUES (?,?,?,?,?,?)',id(),m,b.tracker,b.tracker==='habit'?b.trackerId:null,b.day,month);
  });res.status(201).json({ok:true});
}));
const annual=z.object({target:amount,currency:z.enum(['INR','USD']),start_date:date,deadline:date}).strict().refine(b=>b.deadline>=b.start_date,'Deadline must follow start date.');
growthRouter.post('/annual-goals',asyncRoute(async(req,res)=>{
  const b=parseBody(annual,req.body),key=id();
  run('INSERT INTO life_annual_goals(id,member_id,target,currency,start_date,deadline) VALUES (?,?,?,?,?,?)',key,req.member!.id,b.target,b.currency,b.start_date,b.deadline);
  res.status(201).json({id:key});
}));
growthRouter.patch('/annual-goals/:id',asyncRoute(async(req,res)=>{
  const b=parseBody(annual,req.body);
  if(!run('UPDATE life_annual_goals SET target=?,currency=?,start_date=?,deadline=?,updated_at=now() WHERE id=? AND member_id=? AND archived_at IS NULL',b.target,b.currency,b.start_date,b.deadline,req.params.id,req.member!.id).changes)throw new HttpError(404,'Goal not found.');
  res.json({ok:true});
}));
growthRouter.delete('/annual-goals/:id',asyncRoute(async(req,res)=>{
  if(!run('UPDATE life_annual_goals SET archived_at=now(),updated_at=now() WHERE id=? AND member_id=? AND archived_at IS NULL',req.params.id,req.member!.id).changes)throw new HttpError(404,'Goal not found.');
  res.json({ok:true});
}));
growthRouter.post('/meals',asyncRoute(async(req,res)=>{
  const b=parseBody(z.object({day:date,food:z.string().trim().min(1).max(120),servings:amount,calories:z.number().min(0).max(1e6),protein:z.number().min(0).max(1e5)}).strict(),req.body),key=id();
  run('INSERT INTO life_meals(id,member_id,day,food,servings,calories,protein) VALUES (?,?,?,?,?,?,?)',key,req.member!.id,b.day,b.food,b.servings,b.calories,b.protein);
  res.status(201).json({id:key});
}));
