import crypto from 'node:crypto';
import { growthRouter } from './growth';
import { rankings, publicGrowthProfile } from '../lib/lifeGrowth';
import { csvCell, textPdf } from '../lib/lifeExport';
import { Router } from 'express';
import { z } from 'zod';
import { all, get, run, tx } from '../db';
import { requireAuth } from '../lib/auth';
import { asyncRoute, HttpError, parseBody } from '../lib/http';
import { habitKinds, widgetNames, isScheduled, streaks, shiftDay, measuredStreaks, weekStart } from '../../src/shared/life';

export const lifeRouter = Router();
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(v => {
  const d = new Date(v + 'T12:00:00Z'); return !Number.isNaN(d.getTime()) && d.toISOString().slice(0,10) === v;
}, 'Invalid date');
const short = z.string().trim().min(1).max(120);
const number = z.number().finite().positive().max(1e12);
const currency = z.enum(['INR','USD']);
// Financial fields accept text only. Reject common embedded image encodings as well.
const moneyText = z.string().refine(v => !/data\s*:\s*image\//i.test(v) &&
  !/(?:^|\s)(?:iVBORw0KGgo|\/9j\/|R0lGOD|UklGR)[A-Za-z0-9+/]{12,}/.test(v),
  'Image attachments are not supported.');
const habit = z.object({
  name: short, category: short.default('Personal development'), description: z.string().max(1000).default(''), kind: z.enum(habitKinds),
  unit: short, target: number, period: z.enum(['daily','weekly']),
  days: z.array(z.number().int().min(0).max(6)).min(1).max(7),
  start: day, end: day.nullable().default(null), visual: z.enum(['auto','minimal','illustrated']).default('auto'),
  reminder: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable().default(null),
}).refine(v => !v.end || v.end >= v.start, 'End must follow start');
const resources = {
  journal: { table: 'life_journal', schema: z.object({ day, reflection: z.string().max(20000).default(''), gratitude: z.string().max(10000).default(''), notes: z.string().max(20000).default('') }), columns: ['day','reflection','gratitude','notes'] },
  focus: { table: 'life_focus', schema: z.object({ day, minutes: z.number().int().min(1).max(1440), label: z.string().max(120).default('') }), columns: ['day','minutes','label'] },
  goals: { table: 'life_goals', schema: z.object({ title: short, period: z.enum(['weekly','monthly']), target: number, progress: z.number().finite().min(0).max(1e12), habit_id: z.string().nullable().default(null), start_date: day }), columns: ['title','period','target','progress','habit_id','start_date'] },
  money: { table: 'life_money', schema: z.object({ kind: z.enum(['income','expense']), amount: number.max(1e10), currency, category: moneyText.pipe(short), day, description: moneyText.pipe(z.string().max(1000)).default(''), payment_method: moneyText.pipe(z.string().max(120)).default('') }).strict(), columns: ['kind','amount','currency','category','day','description','payment_method'] },
  savings: { table: 'life_savings', schema: z.object({ title: short, target: number.max(1e10), saved: z.number().finite().min(0).max(1e10), currency, due_date: day.nullable().default(null) }), columns: ['title','target','saved','currency','due_date'] },
  budgets: { table: 'budgets', schema: z.object({ category: short, monthly_limit: number.max(1e10), currency }), columns: ['category','monthly_limit','currency'] },
} as const;
type Resource = keyof typeof resources;
const tables = ['habit_measurements','life_journal','life_focus','life_goals','life_money','life_savings','budgets'] as const;
function todayFor(tz: string) {
  try {
    const p = new Intl.DateTimeFormat('en-GB', {timeZone:tz, year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());
    const part = (k: string) => p.find(x=>x.type===k)?.value || '';
    return part('year')+'-'+part('month')+'-'+part('day');
  } catch { return new Date().toISOString().slice(0,10); }
}
function owned(table: string, id: string, member: string) {
  const row = get<Record<string, unknown>>('SELECT * FROM '+table+' WHERE id = ? AND member_id = ?', id, member);
  if (!row) throw new HttpError(404, 'Record not found.', 'NOT_FOUND');
  return row;
}
function checkHabit(id: string, member: string) { return owned('habits', id, member); }
function syncGoals(member:string,habitId:string){
  run(`UPDATE life_goals g SET progress=(SELECT count(*) FROM habit_checkins c
    WHERE c.member_id=g.member_id AND c.habit_id=g.habit_id AND c.archived_at IS NULL AND c.checkin_date::date>=g.start_date
    AND c.checkin_date::date < g.start_date + CASE WHEN g.period='weekly' THEN interval '7 days' ELSE interval '1 month' END),
    updated_at=now() WHERE g.member_id=? AND g.habit_id=? AND g.archived_at IS NULL`,member,habitId);
}
function linkedProgress(member:string,habit:string,start:string,period:string){
  return get<{n:number}>(`SELECT count(*)::int n FROM habit_checkins WHERE member_id=? AND habit_id=?
    AND archived_at IS NULL AND checkin_date::date>=?::date
    AND checkin_date::date < ?::date + CASE WHEN ?='weekly' THEN interval '7 days' ELSE interval '1 month' END`,
    member,habit,start,start,period)?.n||0;
}
// Financial activity earns a fixed 5 XP per distinct recorded day, regardless of
// amount, currency, category or number of transactions. Only the total is public.
const scoreExpression = `(
  (SELECT count(*) FROM habit_checkins c WHERE c.member_id=p.id AND c.archived_at IS NULL
    AND c.checkin_date>=b.start::text AND c.checkin_date<=b.finish::text) * 10 +
  (SELECT count(*) FROM life_focus f WHERE f.member_id=p.id AND f.day BETWEEN b.start AND b.finish) * 5 +
  (SELECT count(*) FROM life_goals g WHERE g.member_id=p.id AND g.archived_at IS NULL
    AND g.progress>=g.target AND g.updated_at>=b.start AND g.updated_at<b.finish + interval '1 day') * 20 +
  (SELECT count(*) FROM (
    SELECT m.day::text AS day FROM life_money m WHERE m.member_id=p.id AND m.archived_at IS NULL
      AND m.day BETWEEN b.start AND b.finish
    UNION
    SELECT t.original_date AS day FROM transactions t WHERE t.member_id=p.id
      AND t.type IN ('income','expense') AND t.status='Verified'
      AND t.original_date BETWEEN b.start::text AND b.finish::text
  ) financial_days) * 5
)::int`;
function snapshot(member: string, today: string) {
  const restores=all<{id:string;tracker:string;tracker_id:string|null;day:string;allowance_month:string}>('SELECT * FROM life_streak_restores WHERE member_id=? ORDER BY day DESC',member);
  const habits = all<Record<string, any>>('SELECT * FROM habits WHERE member_id = ? AND archived_at IS NULL ORDER BY created_at', member);
  const logs = all<Record<string, any>>('SELECT * FROM habit_measurements WHERE member_id = ? AND archived_at IS NULL ORDER BY day, created_at', member);
  const checks = all<{habit_id:string;checkin_date:string}>('SELECT habit_id, checkin_date FROM habit_checkins WHERE member_id = ? AND archived_at IS NULL', member);
  const result = habits.map(h => {
    const amounts: Record<string,number> = {};
    for (const l of logs.filter(l=>l.habit_id===h.id)) amounts[l.day] = (amounts[l.day] || 0) + Number(l.amount);
    for (const c of checks.filter(c=>c.habit_id===h.id)) if (amounts[c.checkin_date] === undefined) amounts[c.checkin_date] = Number(h.target_amount || 1);
    const completed = Object.keys(amounts).filter(d=>amounts[d]>=Number(h.target_amount));
    const weekly=h.target_period==='weekly';
    const restored=restores.filter(r=>r.tracker==='habit'&&r.tracker_id===h.id).map(r=>r.day);
    const streak=weekly?measuredStreaks(amounts,Number(h.target_amount),true,today):
      streaks([...completed,...restored],today);
    return {...h, amounts, streak, restored, scheduled: isScheduled(today,(h.schedule_days as number[] | undefined) || [0,1,2,3,4,5,6],h.start_date,h.end_date)};
  });
  const score=get<{xp:number}>('SELECT coalesce(sum(xp),0)::int xp FROM life_xp_events WHERE member_id=? AND active',member);
  const records: Record<string, unknown> = { habits: result, measurements: logs, today, stats:{xp:score?.xp||0} };
  for (const [key, spec] of Object.entries(resources)) {
    const archive = ['journal','goals','money','savings'].includes(key) ? ' AND archived_at IS NULL' : '';
    records[key] = all('SELECT * FROM '+spec.table+' WHERE member_id = ?'+(key==='budgets'?' AND archived_at IS NULL':archive), member);
  }
  records.savingsEvents=all('SELECT * FROM life_savings_events WHERE member_id=? ORDER BY recorded_at',member);
  records.profileDetails=get('SELECT * FROM life_profile_details WHERE member_id=?',member)||null;
  records.badges=all('SELECT b.code,c.title,c.showcase_allowed,b.earned_at,b.showcase_position FROM life_earned_badges b JOIN life_badge_catalog c ON c.code=b.code WHERE b.member_id=? ORDER BY b.earned_at DESC,c.title',member);
  records.restores=restores;
  records.annualGoals=all('SELECT * FROM life_annual_goals WHERE member_id=? AND archived_at IS NULL',member);
  records.meals=all('SELECT * FROM life_meals WHERE member_id=? ORDER BY day DESC',member);
  records.preferences = get('SELECT * FROM life_preferences WHERE member_id = ?',member) || null;
  records.legacyMoney = all("SELECT id, type AS kind, original_amount AS amount, original_currency AS currency, COALESCE(category,source,'Other') AS category, original_date AS day, description, payment_method, status FROM transactions WHERE member_id = ? AND type IN ('income','expense') ORDER BY original_date DESC", member);
  return records;
}
lifeRouter.get('/public',asyncRoute(async(req,res)=>{
  const period=z.enum(['weekly','monthly','all']).catch('weekly').parse(req.query.period);
  res.json({period,leaderboard:rankings(period)});
}));
lifeRouter.get('/profile/:username',asyncRoute(async(req,res)=>{
  const p=publicGrowthProfile(req.params.username);
  if(!p)throw new HttpError(404,'Profile not found.');
  res.json(p);
}));
lifeRouter.use(requireAuth);
lifeRouter.use(growthRouter);
lifeRouter.get('/snapshot', asyncRoute(async (req,res) => res.json({...snapshot(req.member!.id,todayFor(req.member!.timezone)),timezone:req.member!.timezone})));
lifeRouter.put('/timezone',asyncRoute(async(req,res)=>{
  const {timezone}=parseBody(z.object({timezone:z.string().min(1).max(100)}),req.body);
  try{new Intl.DateTimeFormat('en',{timeZone:timezone}).format();}catch{throw new HttpError(422,'Choose a valid IANA timezone.');}
  run('UPDATE profiles SET timezone=?,updated_at=now() WHERE id=?',timezone,req.member!.id);
  res.json({ok:true});
}));
lifeRouter.get('/export/:format', asyncRoute(async (req,res)=>{
  const format=z.enum(['csv','pdf','json']).parse(req.params.format);
  const data=snapshot(req.member!.id,todayFor(req.member!.timezone));
  // Preferences are included in the JSON backup, but connection credentials never are.
  const rows:Array<Record<string,unknown>>=[];
  for(const [section,items] of Object.entries(data)){
    if(Array.isArray(items))for(const item of items)rows.push({section,...item});
  }
  const filename='thrive-personal-'+todayFor(req.member!.timezone)+'.'+format;
  res.setHeader('Content-Disposition','attachment; filename="'+filename+'"');
  if(format==='json'){
    const member=req.member!.id;
    const archive:Record<string,unknown>={version:1,exported_at:new Date().toISOString()};
    for(const table of ['habits','habit_measurements','habit_checkins','life_journal','life_focus','life_goals','life_money','life_savings','life_savings_events','budgets','transactions'])
      archive[table]=all('SELECT * FROM '+table+' WHERE member_id=?',member);
    archive.preferences=data.preferences;
    res.type('application/json').send(JSON.stringify(archive,null,2));return;
  }
  if(format==='csv'){
    const keys=[...new Set(rows.flatMap(r=>Object.keys(r)))];
    const cell=(v:unknown)=>csvCell(typeof v==='object'&&v!==null?JSON.stringify(v):v);
    res.type('text/csv').send([keys.map(csvCell).join(','),...rows.map(r=>keys.map(k=>cell(r[k])).join(','))].join('\r\n'));return;
  }
  const lines=['THRIVE personal report',todayFor(req.member!.timezone),''];
  for(const r of rows){
    lines.push(String(r.section).toUpperCase());
    for(const [k,v] of Object.entries(r))if(k!=='section'&&v!==null&&typeof v!=='object')lines.push(k+': '+String(v));
    lines.push('');
  }
  res.type('application/pdf').send(await textPdf(lines));
}));
lifeRouter.post('/habits', asyncRoute(async (req,res) => {
  const b = parseBody(habit,req.body), member = req.member!.id, id=crypto.randomUUID(), now=new Date().toISOString();
  if ((get<{c:number}>('SELECT count(*) AS c FROM habits WHERE member_id=? AND archived_at IS NULL',member)?.c || 0)>=40) throw new HttpError(422,'Maximum 40 active habits.');
  run('INSERT INTO habits (id,member_id,name,description,color,target_per_week,created_at,updated_at,kind,measurement_unit,target_amount,schedule_days,target_period,start_date,end_date,visual_style,reminder_time,category) VALUES (?,?,?,?,?,7,?,?,?,?,?,?::integer[],?,?,?,?,?,?)',
    id,member,b.name,b.description,'#a1a1aa',now,now,b.kind,b.unit,b.target,'{'+b.days.join(',')+'}',b.period,b.start,b.end,b.visual,b.reminder,b.category);
  res.status(201).json({id});
}));
lifeRouter.patch('/habits/:id', asyncRoute(async (req,res) => {
  const member=req.member!.id; checkHabit(req.params.id,member);
  const b=parseBody(habit,req.body);
  run('UPDATE habits SET name=?,description=?,kind=?,measurement_unit=?,target_amount=?,schedule_days=?::integer[],target_period=?,start_date=?,end_date=?,visual_style=?,reminder_time=?,category=?,updated_at=now() WHERE id=? AND member_id=?',
    b.name,b.description,b.kind,b.unit,b.target,'{'+b.days.join(',')+'}',b.period,b.start,b.end,b.visual,b.reminder,b.category,req.params.id,member);
  res.json({ok:true});
}));
lifeRouter.delete('/habits/:id', asyncRoute(async (req,res) => {
  checkHabit(req.params.id,req.member!.id);
  run('UPDATE habits SET archived_at=now(),updated_at=now() WHERE id=? AND member_id=?',req.params.id,req.member!.id);
  res.json({ok:true});
}));
lifeRouter.post('/habits/:id/log', asyncRoute(async (req,res) => {
  const member=req.member!, h=checkHabit(req.params.id,member.id);
  if (h.archived_at) throw new HttpError(404,'Habit is archived.');
  const b=parseBody(z.object({day,amount:number,detail:z.string().max(500).default(''),requestId:z.string().uuid().nullable().default(null)}),req.body);
  if (b.day>todayFor(member.timezone) || (h.start_date && b.day<String(h.start_date).slice(0,10)) || (h.end_date && b.day>String(h.end_date).slice(0,10))) throw new HttpError(422,'Date is outside the habit schedule.');
  if (!isScheduled(b.day,(h.schedule_days as number[] | undefined) || [0,1,2,3,4,5,6])) throw new HttpError(422,'Habit is not scheduled for this day.');
  tx(()=>{
    run(`INSERT INTO habit_measurements (id,member_id,habit_id,day,amount,detail,client_request_id) VALUES (?,?,?,?,?,?,?)
      ON CONFLICT(member_id,client_request_id) WHERE client_request_id IS NOT NULL DO NOTHING`,
      crypto.randomUUID(),member.id,req.params.id,b.day,b.amount,b.detail,b.requestId);
    const start=h.target_period==='weekly'?weekStart(b.day):b.day;
    const end=h.target_period==='weekly'?shiftDay(start,7):shiftDay(start,1);
    const sum=get<{total:number}>('SELECT COALESCE(sum(amount),0) AS total FROM habit_measurements WHERE member_id=? AND habit_id=? AND day>=? AND day<? AND archived_at IS NULL',member.id,req.params.id,start,end)?.total || 0;
    const exists=get('SELECT id FROM habit_checkins WHERE member_id=? AND habit_id=? AND archived_at IS NULL AND checkin_date>=? AND checkin_date<?',member.id,req.params.id,start,end);
    if (sum>=Number(h.target_amount)&&!exists) run('INSERT INTO habit_checkins (id,habit_id,member_id,checkin_date,created_at) VALUES (?,?,?,?,now()) ON CONFLICT(habit_id,checkin_date) DO UPDATE SET archived_at=NULL',crypto.randomUUID(),req.params.id,member.id,b.day);
    syncGoals(member.id,req.params.id);
  });
  res.status(201).json({ok:true});
}));
lifeRouter.post('/habits/:id/uncheck',asyncRoute(async (req,res)=>{
  const member=req.member!, h=checkHabit(req.params.id,member.id);
  const b=parseBody(z.object({day}),req.body);
  if(b.day!==todayFor(member.timezone))throw new HttpError(422,'Only today can be unchecked here.');
  tx(()=>{
    const start=h.target_period==='weekly'?weekStart(b.day):b.day,end=h.target_period==='weekly'?shiftDay(start,7):shiftDay(start,1);
    run('UPDATE habit_measurements SET archived_at=now() WHERE member_id=? AND habit_id=? AND day>=? AND day<? AND archived_at IS NULL',member.id,req.params.id,start,end);
    run('UPDATE habit_checkins SET archived_at=now() WHERE member_id=? AND habit_id=? AND checkin_date>=? AND checkin_date<? AND archived_at IS NULL',member.id,req.params.id,start,end);
    syncGoals(member.id,req.params.id);
  });
  res.json({ok:true});
}));
lifeRouter.delete('/measurements/:id', asyncRoute(async (req,res) => {
  const member=req.member!.id, l=owned('habit_measurements',req.params.id,member), h=checkHabit(String(l.habit_id),member);
  tx(()=>{
    run('UPDATE habit_measurements SET archived_at=now() WHERE id=? AND member_id=?',req.params.id,member);
    const day=String(l.day).slice(0,10),start=h.target_period==='weekly'?weekStart(day):day;
    const end=h.target_period==='weekly'?shiftDay(start,7):shiftDay(start,1);
    const sum=get<{total:number}>('SELECT COALESCE(sum(amount),0) AS total FROM habit_measurements WHERE member_id=? AND habit_id=? AND day>=? AND day<? AND archived_at IS NULL',member,String(l.habit_id),start,end)?.total || 0;
    if (sum<Number(h.target_amount)) run('UPDATE habit_checkins SET archived_at=now() WHERE member_id=? AND habit_id=? AND checkin_date>=? AND checkin_date<? AND archived_at IS NULL',member,String(l.habit_id),start,end);
    syncGoals(member,String(l.habit_id));
  });
  res.json({ok:true});
}));
lifeRouter.put('/preferences', asyncRoute(async (req,res) => {
  const b=parseBody(z.object({widgets:z.array(z.enum(widgetNames)).max(10),focus_minutes:z.number().int().min(1).max(180),break_minutes:z.number().int().min(1).max(60),reminders_enabled:z.boolean(),routine_time:z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable(),leaderboard_opt_in:z.boolean(),artwork:z.enum(['city','plain'])}),req.body);
  run('INSERT INTO life_preferences (member_id,widgets,focus_minutes,break_minutes,reminders_enabled,routine_time,leaderboard_opt_in,artwork) VALUES (?,?::text[],?,?,?,?,?,?) ON CONFLICT(member_id) DO UPDATE SET widgets=excluded.widgets,focus_minutes=excluded.focus_minutes,break_minutes=excluded.break_minutes,reminders_enabled=excluded.reminders_enabled,routine_time=excluded.routine_time,leaderboard_opt_in=excluded.leaderboard_opt_in,artwork=excluded.artwork,updated_at=now()',
    req.member!.id,'{'+b.widgets.join(',')+'}',b.focus_minutes,b.break_minutes,b.reminders_enabled,b.routine_time,b.leaderboard_opt_in,b.artwork);
  res.json({ok:true});
}));
// No multipart or binary financial uploads are accepted.
lifeRouter.use('/money', (req,res,next) => {
  if (['POST','PATCH'].includes(req.method) && !req.is('application/json')) {
    res.status(415).json({error:'Transactions must be submitted as JSON. Attachments are not supported.'});
    return;
  }
  next();
});
for (const [name,spec] of Object.entries(resources)) {
  const validateRelation = (body: Record<string,unknown>, member:string) => { if (body.habit_id) checkHabit(String(body.habit_id),member); };
  lifeRouter.post('/'+name, asyncRoute(async (req,res) => {
    const b=parseBody<Record<string,unknown>>(spec.schema,req.body), member=req.member!.id, id=crypto.randomUUID();
    if(name==='goals'&&b.habit_id)b.progress=linkedProgress(member,String(b.habit_id),String(b.start_date),String(b.period));
    if(name==='goals'&&!b.habit_id&&Number(b.progress)>=Number(b.target))throw new HttpError(422,'Start a goal below its target, then record progress.');
    if(name==='journal'&&String(b.day)>todayFor(req.member!.timezone))throw new HttpError(422,'Journal dates cannot be in the future.');
    validateRelation(b,member);
    const cols=[...spec.columns];
    if (name==='budgets') {
      run('INSERT INTO budgets (id,member_id,category,monthly_limit,currency,created_at,updated_at) VALUES (?,?,?,?,?,now(),now()) ON CONFLICT(member_id,category) DO UPDATE SET monthly_limit=excluded.monthly_limit,currency=excluded.currency,archived_at=NULL,updated_at=now()',id,member,String(b.category),Number(b.monthly_limit),String(b.currency));
    } else if(name==='savings'){
      tx(()=>{
        run('INSERT INTO life_savings (id,member_id,title,target,saved,currency,due_date) VALUES (?,?,?,?,?,?,?)',id,member,String(b.title),Number(b.target),Number(b.saved),String(b.currency),b.due_date as string|null);
        run('INSERT INTO life_savings_events (id,member_id,savings_id,saved,currency) VALUES (?,?,?,?,?)',crypto.randomUUID(),member,id,Number(b.saved),String(b.currency));
      });
    } else run('INSERT INTO '+spec.table+' (id,member_id,'+cols.join(',')+') VALUES (?,?,'+cols.map(()=>'?').join(',')+')',id,member,...cols.map(c=>b[c] as string | number | null));
    if(name==='goals'&&b.habit_id)syncGoals(member,String(b.habit_id));
    res.status(201).json({id});
  }));
  lifeRouter.patch('/'+name+'/:id', asyncRoute(async (req,res) => {
    const member=req.member!.id; owned(spec.table,req.params.id,member);
    const b=parseBody<Record<string,unknown>>(spec.schema,req.body); validateRelation(b,member);
    if(name==='journal'&&String(b.day)>todayFor(req.member!.timezone))throw new HttpError(422,'Journal dates cannot be in the future.');
    if(name==='goals'&&b.habit_id)b.progress=linkedProgress(member,String(b.habit_id),String(b.start_date),String(b.period));
    const cols=[...spec.columns];
    const previous=name==='savings'?owned(spec.table,req.params.id,member):null;
    const update=()=>run('UPDATE '+spec.table+' SET '+cols.map(c=>c+'=?').join(',')+(name==='focus'?'':',updated_at=now()')+' WHERE id=? AND member_id=?',...cols.map(c=>b[c] as string | number | null),req.params.id,member);
    if(name==='savings'){
      tx(()=>{
        update();
        if(Number(previous?.saved)!==Number(b.saved)||previous?.currency!==b.currency)
          run('INSERT INTO life_savings_events (id,member_id,savings_id,saved,currency) VALUES (?,?,?,?,?)',crypto.randomUUID(),member,req.params.id,Number(b.saved),String(b.currency));
      });
    }else update();
    if(name==='goals'&&b.habit_id)syncGoals(member,String(b.habit_id));
    res.json({ok:true});
  }));
  lifeRouter.delete('/'+name+'/:id', asyncRoute(async (req,res) => {
    const member=req.member!.id; owned(spec.table,req.params.id,member);
    if (['journal','goals','money','savings'].includes(name)) run('UPDATE '+spec.table+' SET archived_at=now() WHERE id=? AND member_id=?',req.params.id,member);
    else if (name==='budgets') run('UPDATE budgets SET archived_at=now() WHERE id=? AND member_id=?',req.params.id,member);
    else throw new HttpError(405,'Focus history is retained.');
    res.json({ok:true});
  }));
}
