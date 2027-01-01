import { all, get } from '../db';

export function rankingBounds(period:string) {
  const now=new Date(),today=now.toISOString().slice(0,10);
  const d=new Date(today+'T12:00:00Z');
  if(period==='weekly')d.setUTCDate(d.getUTCDate()-(d.getUTCDay()+6)%7);
  return {start:period==='all'?'0001-01-01':period==='monthly'?today.slice(0,7)+'-01':d.toISOString().slice(0,10),end:today};
}
export function rankings(period:string,member?:string){
  const {start,end}=rankingBounds(period);
  return all<{id:string;name:string;username:string;avatar:string|null;xp:number;rank:number;badges:string[]}>(
    `with scores as (
      select p.id,p.display_name name,p.username,
        case when d.show_avatar then p.avatar_url end avatar,
        coalesce(sum(e.xp),0)::int xp
      from profiles p join life_preferences f on f.member_id=p.id
      left join life_profile_details d on d.member_id=p.id
      left join life_xp_events e on e.member_id=p.id and e.active and e.day between ?::date and ?::date
      where f.leaderboard_opt_in=true and p.status='active' and p.is_demo=0
      group by p.id,p.display_name,p.username,d.show_avatar,p.avatar_url
    ), ranked as (
      select *,row_number() over(order by xp desc,username)::int rank from scores
    )
    select r.*,coalesce((select array_agg(c.title order by b.showcase_position)
      from life_earned_badges b join life_badge_catalog c on c.code=b.code
      where b.member_id=r.id and b.showcase_position is not null and c.showcase_allowed),array[]::text[]) badges
    from ranked r ${member?'where r.id=?':'order by r.rank limit 100'}`,start,end,...(member?[member]:[]))
    .map(r=>({name:r.name,username:r.username,avatar:typeof r.avatar==='string'&&/^https:\/\//i.test(r.avatar)?r.avatar:null,
      xp:r.xp,rank:r.rank,badges:r.badges,level:Math.floor(Math.sqrt(r.xp/100))+1}));
}
export function publicGrowthProfile(username:string){
  const p=get<{id:string;display_name:string;username:string;avatar_url:string|null;show_avatar:boolean;details:Record<string,unknown>|null}>(
    `select p.id,p.display_name,p.username,p.avatar_url,d.show_avatar,d.details from profiles p
     join life_preferences f on f.member_id=p.id left join life_profile_details d on d.member_id=p.id
     where p.username=? and p.status='active' and p.is_demo=0 and f.leaderboard_opt_in=true`,username);
  if(!p)return null;
  const badges=all<{title:string}>(`select c.title from life_earned_badges b join life_badge_catalog c on c.code=b.code
    where b.member_id=? and b.showcase_position is not null and c.showcase_allowed order by b.showcase_position`,p.id);
  const rankRow=rankings('all',p.id)[0]||null;
  const details=p.details&&typeof p.details==='object'?p.details:{};
  const bio=typeof details.publicBio==='string'?details.publicBio.trim().slice(0,280):'';
  const milestones=Array.isArray(details.publicMilestones)?details.publicMilestones.filter((m):m is string=>typeof m==='string'&&m.trim().length>0).slice(0,6):[];
  return {
    name:p.display_name,
    username:p.username,
    avatar:p.show_avatar&&/^https:\/\//i.test(p.avatar_url||'')?p.avatar_url:null,
    badges:badges.map(b=>b.title),
    bio:bio||null,
    milestones,
    xp:rankRow?.xp??0,
    level:rankRow?.level??1,
    rank:rankRow?.rank??null,
  };
}
