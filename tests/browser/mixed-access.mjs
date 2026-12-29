import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { seedState } from '../../src/seed.ts';
import { stateForRole } from '../../sites/access-control.js';
const require=createRequire(process.env.PLAYWRIGHT_RUNTIME || import.meta.url);
const {chromium}=require('playwright');
const root=new URL(process.env.QA_BASE_URL || 'http://127.0.0.1:41876').origin;
if (!/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(root)) throw Error('Loopback QA only');
const roles=['management','coordinator','sales','foreman','client'];
const grants=roles.map(role=>({projectId:'qa-'+role,userId:'qa-user-'+role,role}));
const names={management:'Управление',coordinator:'Задачи и ввод финансов',sales:'Воронка и клиенты',foreman:'Прораб',client:'Клиент'};
const pages={management:'overview',coordinator:'tasks',sales:'marketing',foreman:'overview',client:'client'};
const now='2026-12-21T09:00:00Z';
const makeState=grant=>{
 const state=structuredClone(seedState);
 Object.assign(state.project,{id:grant.projectId,code:grant.projectId,name:'QA '+grant.role,status:'active'});
 state.settings.users=[{id:grant.userId,name:'QA Mixed',email:'qa-mixed@example.invalid',role:grant.role,status:'active'}];
 return stateForRole(state,{id:grant.userId,role:grant.role,isOwner:false});
};
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
const results=[];
try {
 for(const width of [1440,390]) {
  const context=await browser.newContext({viewport:{width,height:900},isMobile:width<768,hasTouch:width<768,serviceWorkers:'block'});
  let active=grants.slice();
  const errors=[];
  await context.route('**/*',async r=>{
   const url=new URL(r.request().url());
   if(url.origin!==root) return r.abort();
   if(!url.pathname.startsWith('/api/')) return r.continue();
   let data={},status=200;
   switch(url.pathname) {
    case '/api/session': data={user:{id:grants[0].userId,role:grants[0].role,name:'QA Mixed',email:'qa-mixed@example.invalid',isOwner:false,projectAccess:active}};break;
    case '/api/projects': data={projects:active.map(g=>({id:g.projectId,code:g.projectId,name:'QA '+g.role,model:'QA',role:g.role,userId:g.userId,revision:1,area:100,address:'QA',targetDate:'2027-01-01'}))};break;
    case '/api/state': {
     const grant=active.find(g=>g.projectId===url.searchParams.get('projectId'));
     if(!grant){status=403;data={error:'project_access_denied'};break;}
     data={snapshot:{projectId:grant.projectId,revision:1,state:makeState(grant),updatedAt:now,updatedBy:'QA',updatedRole:grant.role}};break;
    }
    case '/api/leads':data={leads:[],links:[]};break;
    case '/api/access/users':data={users:[]};break;
    case '/api/finance/portfolio':status=403;data={error:'project_access_denied'};break;
    default:status=404;data={error:'qa_unmocked'};
   }
   await r.fulfill({status,contentType:'application/json',body:JSON.stringify(data)});
  });
  const page=await context.newPage();page.on('pageerror',e=>errors.push(String(e)));
  const settle=async role=>{
   await page.waitForFunction(role=>document.querySelector('.project-switcher')?.textContent?.includes('qa-'+role),role,{timeout:20000});
   assert.equal(await page.locator('.topbar .session-role').count(),0);
   await page.locator('[data-tour="profile-menu"]').click();
   const menu=page.getByRole('menu');
   await menu.getByText('Роль в проекте — '+names[role],{exact:true}).waitFor({timeout:5000});
   assert.equal(await menu.getByRole('menuitem',{name:'Настройки',exact:true}).count(),role==='management'?1:0);
   assert.equal(await menu.getByRole('menuitem',{name:'Выйти из аккаунта',exact:true}).count(),1);
   await page.keyboard.press('Escape');
   await menu.waitFor({state:'hidden',timeout:5000});
   assert.equal(await page.locator('.sidebar__nav a[href$="/finance"]').count(),['management','coordinator'].includes(role)?1:0);
   assert.equal(await page.locator('.sidebar__footer a').count(),role==='management'?1:0);
  };
  await page.goto(root+'/projects/qa-management/overview');
  await settle('management');
  // Same tab, each role -- navigation and identity must follow the chosen project.
  for(const role of ['coordinator','sales','foreman','client','management']) {
   if(width<768&&!await page.locator('.sidebar--open').count()) await page.locator('.mobile-menu-button').click();
   await page.locator('.project-switcher').click();
   await page.locator('.project-picker__list button').filter({hasText:'qa-'+role}).click();
   await settle(role);
   await page.waitForURL(new RegExp('/projects/qa-'+role+'/'));
   if(role==='sales') assert.ok(page.url().endsWith('/marketing'));
   if(role==='client') assert.ok(page.url().endsWith('/client'));
   results.push({width,role,scenario:'switch'});
  }
  await page.goto(root+'/projects/qa-coordinator/settings');
  await settle('coordinator');
  await page.waitForURL('**/projects/qa-coordinator/tasks');
  results.push({width,role:'coordinator',scenario:'restricted direct link'});
  active=active.filter(g=>g.role!=='coordinator');
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  await page.waitForFunction(()=>{const label=document.querySelector('.project-switcher')?.textContent;return !!label&&!label.includes('qa-coordinator');});
  assert.equal(errors.length,0,errors.join('\n'));
  results.push({width,scenario:'revocation'});
  await context.close();
 }
 console.log(JSON.stringify(results));
} finally { await browser.close(); }

