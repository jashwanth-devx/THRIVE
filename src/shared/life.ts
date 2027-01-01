export const habitKinds = ['check', 'water', 'exercise', 'reading', 'sleep', 'meditation', 'walking', 'custom'] as const;
export type HabitKind = typeof habitKinds[number];
export const defaultUnits: Record<HabitKind, string> = {
  check: 'times', water: 'ml', exercise: 'minutes', reading: 'pages',
  sleep: 'hours', meditation: 'minutes', walking: 'steps', custom: 'units',
};
export const dashboardWidgets = ['habits', 'water', 'body', 'focus', 'money', 'goals', 'weekly', 'leaderboard'] as const;
export type DashboardWidget = typeof dashboardWidgets[number];
export const widgetNames = ['habits', 'water', 'body', 'reading', 'focus', 'money', 'goals', 'weekly', 'leaderboard', 'music'] as const;
export function clampProgress(amount: number, target: number): number {
  return target > 0 ? Math.max(0, Math.min(100, Math.round(amount / target * 100))) : 0;
}
export function shiftDay(day: string, count: number): string {
  const date = new Date(day + 'T12:00:00Z');
  date.setUTCDate(date.getUTCDate() + count);
  return date.toISOString().slice(0, 10);
}
export function streaks(days: string[], today: string) {
  const sorted = [...new Set(days)].filter(d => d <= today).sort();
  const set = new Set(sorted);
  let best = 0, run = 0, previous = '';
  for (const day of sorted) {
    run = previous && shiftDay(previous, 1) === day ? run + 1 : 1;
    best = Math.max(best, run);
    previous = day;
  }
  let cursor = set.has(today) ? today : shiftDay(today, -1), current = 0;
  while (set.has(cursor)) { current++; cursor = shiftDay(cursor, -1); }
  return { current, best };
}
export function isScheduled(day: string, weekdays: number[], start?: string | null, end?: string | null) {
  return (!start || day >= start) && (!end || day <= end) && weekdays.includes((new Date(day + 'T12:00:00Z').getUTCDay() + 6) % 7);
}
export function sleepHours(start: string, end: string): number {
  const parse = (s: string) => { const [h, m] = s.split(':').map(Number); return h * 60 + m; };
  return Math.round(((parse(end) - parse(start) + 1440) % 1440) / 60 * 100) / 100;
}
export const templates: { name: string; kind: HabitKind; target: number; unit: string; category: string }[] = [
  { name: 'Drink water', kind: 'water', target: 2000, unit: 'ml', category: 'Wellness' },
  { name: 'Daily movement', kind: 'exercise', target: 30, unit: 'minutes', category: 'Fitness' },
  { name: 'Read a book', kind: 'reading', target: 20, unit: 'pages', category: 'Study' },
  { name: 'Sleep routine', kind: 'sleep', target: 8, unit: 'hours', category: 'Wellness' },
  { name: 'Meditate', kind: 'meditation', target: 10, unit: 'minutes', category: 'Personal development' },
  { name: 'Walk', kind: 'walking', target: 6000, unit: 'steps', category: 'Fitness' },
  { name: 'Deep work', kind: 'custom', target: 60, unit: 'minutes', category: 'Productivity' },
  { name: 'Track spending', kind: 'check', target: 1, unit: 'times', category: 'Financial discipline' },
];
export function weekStart(day:string){
  return shiftDay(day,-((new Date(day+'T12:00:00Z').getUTCDay()+6)%7));
}
export function periodAmount(amounts:Record<string,number>,day:string,weekly:boolean){
  if(!weekly)return Number(amounts[day]||0);
  const start=weekStart(day);
  return Object.entries(amounts).filter(([d])=>d>=start&&d<=day).reduce((n,[,v])=>n+Number(v),0);
}
export function measuredStreaks(amounts:Record<string,number>,target:number,weekly:boolean,today:string){
  if(!weekly)return streaks(Object.keys(amounts).filter(d=>amounts[d]>=target),today);
  const totals:Record<string,number>={};
  for(const [day,amount] of Object.entries(amounts)){
    const start=weekStart(day);totals[start]=(totals[start]||0)+Number(amount);
  }
  const weeks=Object.keys(totals).filter(d=>totals[d]>=target&&d<=weekStart(today)).sort(),set=new Set(weeks);
  let best=0,run=0,prev='';
  for(const d of weeks){run=prev&&shiftDay(prev,7)===d?run+1:1;best=Math.max(best,run);prev=d;}
  let cursor=set.has(weekStart(today))?weekStart(today):shiftDay(weekStart(today),-7),current=0;
  while(set.has(cursor)){current++;cursor=shiftDay(cursor,-7);}
  return {current,best};
}
