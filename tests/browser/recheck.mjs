import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { seedState } from '../../src/seed.ts';
import { createLifecycle } from '../../src/domain/project-lifecycle.js';
const require=createRequire(process.env.PLAYWRIGHT_RUNTIME || import.meta.url);
const { chromium }=require('playwright');
const root=new URL(process.env.QA_BASE_URL || 'http://127.0.0.1:41873').origin;
if (!/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(root)) throw Error('Only a loopback QA server is allowed');
const out=resolve(process.env.QA_EVIDENCE_DIR || '.qa-evidence');
const proj='qa-ikioma', now='2026-12-08T00:00:00Z';
const owner={id:'qa-owner',name:'Тест Управление',email:'qa-owner@example.invalid',role:'management',isOwner:true};
const foreman={id:'qa-foreman',name:'Тест Прораб',email:'qa-foreman@example.invalid',role:'foreman',isOwner:false};
const twin={...foreman,id:'qa-other',email:'qa-other@example.invalid'};
const client={id:'qa-client',name:'Тест Клиент',email:'qa-client@example.invalid',role:'client',isOwner:false};
const fixture=()=>{const s=structuredClone(seedState); Object.assign(s.project,{id:proj,code:'QA-143',name:'Тестовый дом с длинным названием для проверки мобильного экрана',model:'ВЕЛА',area:115,status:'active',contractValue:7000000,targetCost:5000000});
s.settings.users=[owner,foreman,twin,client].map(u=>({...u,status:'active'}));
s.project.lifecycle=createLifecycle(now,{usesEscrow:'yes'});
s.project.lifecycle.items.forEach(i=>{if(i.key!=='escrow')i.status='done'});
const t=(id,title,assignee, dueDate,status='todo')=>({id,title,status,priority:'normal',assigneeId:assignee.id,assigneeName:assignee.name,dueDate,originalDueDate:dueDate,createdAt:now,updatedAt:now,createdBy:owner.name,rescheduleCount:0,history:[]});
s.tasks=[t('qa-own','Тестовая задача прораба',foreman,'2026-12-07'),t('qa-twin','Чужая задача однофамильца',twin,'2026-12-08'),t('qa-later','Проверить длинное название задачи для мобильного экрана',foreman,'2026-12-20'),t('qa-closed','Закрытая задача',owner,'2026-12-01','done'),t('qa-empty','Без срока',owner,'')];return s;};
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH || undefined,headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
const result={pages:[],actions:[]};
const check=async(name,fn)=>{try{let details=await fn();result.actions.push({name,pass:true,details})}catch(e){result.actions.push({name,pass:false,error:String(e).split('\n').slice(0,4).join('\n')})}};
mkdirSync(out,{recursive:true});
async function make(user,width){let s=fixture(),rev=1;const context=await browser.newContext({viewport:{width,height:width<768?844:900},isMobile:width<768,hasTouch:width<768,serviceWorkers:'block'});const errors=[],unknown=new Set();await context.route('**/*',async r=>{const u=new URL(r.request().url());if(u.origin!==root)return r.abort();if(!u.pathname.startsWith('/api/'))return r.continue();let body,status=200;const snapshot=()=>({projectId:proj,revision:rev,state:s,updatedAt:now,updatedBy:owner.name,updatedRole:'management'});switch(u.pathname){case '/api/leads':body={leads:[],links:[]};break;case '/api/access/users':body={users:[user]};break;case '/api/order-directory':body={orders:[]};break;case '/api/session':body={user};break;case '/api/projects':body={projects:[{...s.project,revision:rev}]};break;case '/api/state':if(r.request().method()==='PUT'){s=r.request().postDataJSON().state;rev++}body={snapshot:snapshot()};break;case '/api/workspace/tasks':body={projects:[{id:proj,name:s.project.name,code:s.project.code,canCreate:user.role==='management',tasks:s.tasks}]};break;case '/api/workspace/land':body={plots:[]};break;default:unknown.add(u.pathname);status=404;body={error:'qa_unmocked'};}return r.fulfill({status,contentType:'application/json',body:JSON.stringify(body)});});const page=await context.newPage();page.on('pageerror',e=>errors.push(String(e)));return {context,page,errors,unknown};}
async function go(p,section,entity=''){await p.goto(root+'/projects/'+proj+'/'+section+entity,{waitUntil:'domcontentloaded'});await p.locator(section==='schedule'?'#workspace-page button':'#workspace-page h1, #workspace-page h2').first().waitFor({timeout:15000});await p.waitForTimeout(300);}
async function scan(width){const {context,page,errors,unknown}=await make(owner,width);for(const section of ['overview','project','tasks','all-tasks','land','marketing','customers','counterparties','finance','schedule','procurement','quality','settings']){const start=errors.length;unknown.clear();try{await go(page,section);const data=await page.evaluate(()=>{const main=document.querySelector('#workspace-page');const r=document.documentElement;const token=getComputedStyle(r);const panel=main.querySelector('.panel,.home-stage,.section-directory,.home-directory,.metric-card,.cash-list,.cash-escrow,.cash-totals>div');const p=panel&&getComputedStyle(panel);const overflow=[...main.querySelectorAll('*')].filter(e=>{const b=e.getBoundingClientRect();return b.width>0&&b.right>innerWidth+2&&getComputedStyle(e).position!=='fixed'&&!e.closest('.task-kanban,.stage-rail,[class*=timeline],[class*=table]')}).slice(0,4).map(e=>[e.tagName,e.className?.toString().slice(0,100),Math.round(e.getBoundingClientRect().right)]);return {title:main.querySelector('h1,h2')?.textContent,viewport:innerWidth,scrollWidth:r.scrollWidth,background:getComputedStyle(document.body).backgroundColor,token:token.getPropertyValue('--radius-surface').trim(),panel:panel?{class:panel.className,radius:p.borderRadius,bg:p.backgroundColor}:null,overflow};});result.pages.push({width,section,...data,errors:errors.slice(start),unmocked:[...unknown]});if(width===390&&['overview','project','tasks','finance','schedule'].includes(section))await page.screenshot({path:join(out,section+'-'+width+'.png')});}catch(e){result.pages.push({width,section,error:String(e).slice(0,350),errors:errors.slice(start),unmocked:[...unknown]});}}await context.close();}
if (!process.env.QA_ACTIONS_ONLY) for (const width of [320,390,768,1440]) await scan(width);
const {context,page}=await make(foreman,390);
await check('Главная — чужая задача с совпадающим именем скрыта',async()=>{await go(page,'overview');let count=await page.getByText('Чужая задача однофамильца',{exact:true}).count();if(count)throw Error('Чужая задача показана');return count;});
await check('Главная → задача → закрыть',async()=>{await go(page,'overview');await page.getByRole('button',{name:/Тестовая задача прораба/}).click();await page.getByRole('dialog',{name:'Тестовая задача прораба'}).waitFor({timeout:5000});await page.getByRole('button',{name:'Закрыть',exact:true}).click();await page.waitForTimeout(350);if(await page.locator('dialog[open]').count())throw Error('Карточка снова открыта');if(new URL(page.url()).searchParams.has('entity'))throw Error('В URL осталась открытая задача');return page.url();});
await check('Прямая ссылка → Escape',async()=>{await go(page,'tasks','?entity=qa-own');await page.getByRole('dialog',{name:'Тестовая задача прораба'}).waitFor({timeout:5000});await page.keyboard.press('Escape');await page.waitForTimeout(350);if(await page.locator('dialog[open]').count())throw Error('Карточка снова открыта');});
await check('Чужая задача по прямой ссылке скрыта',async()=>{await go(page,'tasks','?entity=qa-twin');await page.waitForTimeout(350);if(await page.getByRole('dialog',{name:'Чужая задача однофамильца'}).count())throw Error('Открылась чужая карточка');});
await check('Прораб — комментарий сохраняется в истории и после загрузки',async()=>{
  await go(page,'tasks','?entity=qa-own');
  const dialog=page.getByRole('dialog',{name:'Тестовая задача прораба'});
  await dialog.waitFor({timeout:5000});
  await dialog.getByPlaceholder('Факт, препятствие, договорённость или следующий шаг').fill('QA: проверка комментария');
  const saved=page.waitForResponse(r=>r.request().method()==='PUT' && new URL(r.url()).pathname==='/api/state',{timeout:10000});
  await dialog.getByRole('button',{name:'Добавить комментарий'}).click();
  if(!(await saved).ok())throw Error('Не сохранено');
  await go(page,'tasks','?entity=qa-own');
  await page.getByRole('dialog').getByText('QA: проверка комментария',{exact:true}).waitFor({timeout:5000});
});
await check('Прораб — начать и завершить свою задачу, результат сохраняется',async()=>{
  await go(page,'tasks','?entity=qa-own');
  const dialog=page.getByRole('dialog',{name:'Тестовая задача прораба'});
  await dialog.waitFor({timeout:5000});
  const saveStart=page.waitForResponse(r=>r.request().method()==='PUT' && new URL(r.url()).pathname==='/api/state',{timeout:10000});
  await dialog.getByRole('button',{name:'Начать',exact:true}).click();
  if(!(await saveStart).ok())throw Error('Не сохранено начало');
  await dialog.getByText('В работе',{exact:true}).waitFor({timeout:5000});
  await dialog.locator('input[maxlength="3000"]').fill('QA: задача выполнена');
  const saveDone=page.waitForResponse(r=>r.request().method()==='PUT' && new URL(r.url()).pathname==='/api/state',{timeout:10000});
  await dialog.getByRole('button',{name:'Готово',exact:true}).click();
  if(!(await saveDone).ok())throw Error('Не сохранено выполнение');
  await go(page,'tasks','?entity=qa-own');
  await page.getByRole('dialog').getByText('Выполнена',{exact:true}).waitFor({timeout:5000});
  await page.getByRole('dialog').getByText('QA: задача выполнена',{exact:true}).waitFor({timeout:5000});
});
await check('Прораб не получает раздел финансов',async()=>{await page.goto(root+'/projects/'+proj+'/finance');await page.waitForURL('**/overview',{timeout:5000});});
await context.close();
const m=await make(owner,390);
await check('Эскроу — открыть карточку, один primary, не полноэкранная',async()=>{await go(m.page,'overview');await m.page.getByRole('button',{name:/Открыть чек-лист/}).click();const d=m.page.getByRole('dialog');await d.waitFor({timeout:5000});const info=await d.evaluate(e=>{let p=e.querySelector('.modal');return {primary:e.querySelectorAll('.button--primary').length,height:Math.round(p.getBoundingClientRect().height),viewport:innerHeight,title:e.getAttribute('aria-label'),scrollWidth:p.scrollWidth,clientWidth:p.clientWidth}});await m.page.screenshot({path:join(out,'escrow-390.png')});if(info.primary!==1||info.height>=info.viewport)throw Error(JSON.stringify(info));return info;});
await check('Эскроу — перейти к финансированию',async()=>{await m.page.getByRole('link',{name:/Указать поступление на эскроу/}).click();await m.page.waitForURL('**/finance?entity=escrow-funding',{timeout:5000});return m.page.url();});
await check('Паспорт — якорь документов раскрывает группу',async()=>{await go(m.page,'project','#project-documents');const open=await m.page.locator('#project-documents').evaluate(e=>e.closest('details')?.open);if(!open)throw Error('Группа документов закрыта');return open;});
await check('Карточка задачи управление — открыть, редактировать, закрыть',async()=>{await go(m.page,'tasks','?entity=qa-own');await m.page.getByRole('dialog',{name:'Тестовая задача прораба'}).waitFor({timeout:5000});await m.page.getByRole('button',{name:'Редактировать',exact:true}).click();await m.page.getByRole('dialog',{name:'Редактировать задачу'}).waitFor({timeout:5000});await m.page.getByRole('button',{name:'Отмена',exact:true}).click();await m.page.waitForTimeout(300);if(await m.page.locator('dialog[open]').count())throw Error('Карточка осталась открыта');});
await check('Управление — редактирование названия задачи сохраняется',async()=>{
  await go(m.page,'tasks','?entity=qa-own');
  await m.page.getByRole('dialog',{name:'Тестовая задача прораба'}).waitFor({timeout:5000});
  await m.page.getByRole('button',{name:'Редактировать',exact:true}).click();
  await m.page.getByPlaceholder('Что должно быть сделано и проверено').fill('QA: изменённая задача');
  const saved=m.page.waitForResponse(r=>r.request().method()==='PUT' && new URL(r.url()).pathname==='/api/state',{timeout:10000});
  await m.page.getByRole('button',{name:'Сохранить изменения',exact:true}).click();
  if(!(await saved).ok())throw Error('Изменения не сохранены');
  await go(m.page,'tasks','?entity=qa-own');
  await m.page.getByRole('dialog',{name:'QA: изменённая задача'}).waitFor({timeout:5000});
});
await check('Мобильная навигация — меню, переход, активный раздел и Back',async()=>{
  await go(m.page,'overview');
  await m.page.getByRole('button',{name:'Открыть меню',exact:true}).click();
  await m.page.locator('.sidebar--open [data-tour="nav-tasks"]').click();
  await m.page.waitForURL('**/tasks');
  await m.page.locator('.sidebar--open').waitFor({state:'detached',timeout:5000});
  const current=m.page.locator('.mobile-bottom-nav [aria-current="page"]');
  if(!(await current.getAttribute('href'))?.endsWith('/tasks'))throw Error('Неверный активный раздел');
  await m.page.goBack();
  await m.page.waitForURL('**/overview');
});
await check('Обучение не перекрывает рабочие экраны',async()=>{
  await go(m.page,'overview');
  const banner=m.page.locator('#workspace-page > .help-welcome');
  if(await banner.count()!==1 || await banner.evaluate(e=>getComputedStyle(e).position)==='fixed')throw Error('Обучение не встроено в страницу');
  await go(m.page,'tasks');
  if(await m.page.locator('.help-welcome').count())throw Error('Обучение перекрывает рабочий раздел');
});
await check('Название объекта едино в главной, паспорте и финансах',async()=>{
  for(const [section,selector] of [['overview','.oa-name'],['project','h1'],['finance','header small']]){
    await go(m.page,section);
    const name=await m.page.locator('#workspace-page').locator(selector).first().textContent();
    if(name?.trim()!=='Место уточняется')throw Error(section+': '+name);
  }
});
await m.context.close();
const c=await make(client,390);
await check('Клиент — недоступна внутренняя страница задач',async()=>{await c.page.goto(root+'/projects/'+proj+'/tasks?entity=qa-own');await c.page.waitForURL('**/client',{timeout:5000});return c.page.url();});
await c.context.close();
/* No production requests: all scenarios use fixtures. */

await browser.close();
writeFileSync(join(out,'results.json'),JSON.stringify(result,null,2));
console.log(JSON.stringify(result,null,2));
if (result.actions.some(x=>!x.pass) || result.pages.some(x=>x.error || x.errors?.length || x.scrollWidth>x.viewport+2 || x.token!=='21px' || (x.panel && x.panel.radius!=='21px'))) process.exitCode=1;

