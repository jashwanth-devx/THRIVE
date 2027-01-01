import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';
const vite=await createServer({server:{host:'127.0.0.1',port:5188,strictPort:true}});
await vite.listen();
const browser=await chromium.launch({executablePath:process.env.BROWSER_PATH||'/usr/bin/brave',headless:true,args:['--no-sandbox']});
try{
  const page=await browser.newPage({viewport:{width:1440,height:900}});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  let signed=false,created=false;
  const today=new Date().toISOString().slice(0,10);
  const data={today,habits:[],measurements:[],journal:[],focus:[],goals:[],money:[],savings:[],savingsEvents:[],budgets:[],legacyMoney:[],preferences:null};
  const user={id:'test',displayName:'Test Person',role:'member',status:'active'};
  await page.route('**/api/**',async route=>{
    const req=route.request(),path=new URL(req.url()).pathname;
    const reply=(status,body)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(body)});
    if(path==='/api/auth/me')return reply(signed?200:401,signed?{user}:{error:'Sign in'});
    if(path==='/api/auth/login'){signed=true;return reply(200,{user});}
    if(path==='/api/life/snapshot')return reply(200,data);
    if(path==='/api/life/habits'&&req.method()==='POST'){
      created=true;const b=req.postDataJSON();
      data.habits.push({id:'habit-1',name:b.name,kind:b.kind,category:b.category,measurement_unit:b.unit,target_amount:b.target,target_period:b.period,schedule_days:b.days,start_date:b.start,amounts:{},streak:{current:0}});
      return reply(201,{id:'habit-1'});
    }
    if(req.method()==='POST'&&/^\/api\/life\/(journal|goals|money|savings|budgets|focus)$/.test(path)){
      const section=path.split('/').at(-1),body=req.postDataJSON();
      const row={...body,id:section+'-'+data[section].length,created_at:new Date().toISOString()};
      data[section].push(row);return reply(201,{id:row.id});
    }
    if(path==='/api/life/preferences'&&req.method()==='PUT'){data.preferences=req.postDataJSON();return reply(200,{ok:true});}
    return reply(200,{leaderboard:[],configured:false});
  });
  await page.goto('http://127.0.0.1:5188/');
  await page.getByRole('heading',{name:/Good (morning|afternoon|evening|night)/}).waitFor();
  await page.screenshot({path:'/tmp/thrive-desktop.png',fullPage:true});
  await page.getByRole('button',{name:'Add a habit'}).click();
  await page.getByLabel('Habit name').fill('Read daily');
  await page.getByRole('button',{name:'Save',exact:true}).click();
  await page.getByRole('heading',{name:'Your private workspace'}).waitFor();
  await page.getByLabel('Email').fill('test@example.test');
  await page.getByLabel('Password').fill('test-password');
  await page.getByRole('button',{name:'Sign in',exact:true}).last().click();
  await page.getByRole('heading',{name:'Your private workspace'}).waitFor({state:'hidden'});
  assert.ok(created,'pending habit was not saved after login');
  await page.getByRole('link',{name:'Habits',exact:true}).click();
  await page.getByRole('heading',{name:'Read daily'}).waitFor();
  await page.getByRole('link',{name:'Money',exact:true}).click();
  await page.getByRole('heading',{name:'Money overview'}).waitFor();
  await page.getByRole('button',{name:'Add transaction'}).first().click();
  await page.getByLabel('Amount',{exact:true}).fill('125');
  await page.getByLabel('Category',{exact:true}).fill('Food');
  await page.getByRole('button',{name:'Save',exact:true}).click();
  await page.getByText('Food',{exact:true}).first().waitFor();
  assert.equal(data.money.length,1);
  await page.getByRole('link',{name:'Journal',exact:true}).click();
  await page.getByRole('button',{name:'Write entry'}).click();
  await page.getByLabel('Daily reflection').fill('A private reflection');
  await page.getByRole('button',{name:'Save',exact:true}).click();
  await page.getByText('A private reflection').waitFor();
  for(const [path,title] of [['week','Week'],['goals','Goals'],['body','Body'],['reading','Reading'],['calendar','Calendar'],['analytics','Analytics'],['achievements','Achievements'],['leaderboard','Leaderboard'],['music','Music'],['settings','Settings']]){
    await page.goto('http://127.0.0.1:5188/app/'+path);
    await page.getByRole('heading',{name:title,exact:true,level:1}).waitFor();
  }
  await page.getByRole('button',{name:'Encrypted backup'}).click();
  await page.getByLabel('Password',{exact:true}).fill('a long test password');
  await page.getByLabel('Confirm password').fill('a long test password');
  const backupDownload=page.waitForEvent('download');
  await page.getByRole('button',{name:'Download backup'}).click();
  const encrypted=await backupDownload;await encrypted.saveAs('/tmp/thrive-browser-test.thrive');
  await page.getByRole('button',{name:'Open backup locally'}).click();
  await page.getByLabel('Backup file').setInputFiles('/tmp/thrive-browser-test.thrive');
  await page.getByLabel('Password',{exact:true}).fill('wrong password');
  await page.getByRole('button',{name:'Recover JSON'}).click();
  await page.getByRole('alert').filter({hasText:'incorrect'}).waitFor();
  await page.getByLabel('Password',{exact:true}).fill('a long test password');
  const recovered=page.waitForEvent('download');
  await page.getByRole('button',{name:'Recover JSON'}).click();
  assert.equal((await recovered).suggestedFilename(),'thrive-recovered.json');
  await page.goto('http://127.0.0.1:5188/app/focus');
  await page.getByRole('button',{name:'Start',exact:true}).click();
  await page.getByRole('link',{name:'Habits',exact:true}).click();
  await page.getByRole('link',{name:'Focus',exact:true}).click();
  await page.getByRole('button',{name:'Pause',exact:true}).waitFor();
  await page.getByRole('button',{name:'Pause',exact:true}).click();
  await page.getByRole('button',{name:'Reset',exact:true}).click();
  await page.setViewportSize({width:390,height:844});
  await page.getByRole('button',{name:'Toggle navigation'}).click();
  await page.getByRole('link',{name:'Focus',exact:true}).click();
  await page.getByRole('heading',{name:'Focus timer'}).waitFor();
  await page.screenshot({path:'/tmp/thrive-mobile.png',fullPage:true});
  assert.deepEqual(errors,[]);
  console.log('Desktop and mobile navigation, save-time authentication and continuation passed.');
}finally{await browser.close();await vite.close();}
