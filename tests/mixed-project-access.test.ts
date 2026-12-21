import test from 'node:test';
import assert from 'node:assert/strict';
import {projectIdentity, stateForRole, mergeStateForRole} from '../sites/access-control.js';
import {createSessionHandler} from '../sites/access/session.js';
import {createProjectReadHandlers} from '../sites/projects/routes.js';
import {pageForRole} from '../src/presentation/navigation.ts';
import {scopedProjectCacheFactory} from '../src/infrastructure/project-cache.ts';
import {seedState} from '../src/seed.ts';
import type {UserRole} from '../src/entities/index.ts';

const roles: UserRole[]=['management','coordinator','sales','foreman','client'];
const grants=roles.map(role=>({projectId:'p-'+role,userId:'u-'+role,role}));
const email='mixed@example.test';
const records=grants.map(grant=>{
 const state=structuredClone(seedState);
 state.project={...state.project,id:grant.projectId,status:'active',contractValue:10000};
 state.settings.users=[{id:grant.userId,email,name:'Mixed',role:grant.role,status:'active'}];
 return {project_id:grant.projectId,state_json:JSON.stringify(state),revision:1,updated_at:'2026-12-21'};
});
const headers=(memberships=grants)=>({
 'oai-authenticated-user-email':email,
 'oai-authenticated-user-access-mode':'local-membership',
 'oai-authenticated-user-id':'account',
 'oai-authenticated-user-memberships':encodeURIComponent(JSON.stringify(memberships))
});
const req=(path:string,method='GET',memberships=grants)=>new Request('https://os.example.test'+path,{method,headers:headers(memberships)});
const DB={prepare:()=>({bind:()=>({all:async()=>({results:records})})})};
const env={AUTH_ROSTER_MODE:'local_password',DB,OWNER_EMAIL:'owner@example.test'};
const snapshot=async (_db:unknown,id:string)=>{
 const row=records.find(item=>item.project_id===id);
 return row?{projectId:id,state:JSON.parse(row.state_json),revision:1}:null;
};
const handler=createProjectReadHandlers({ensureSchema:async()=>{},readSnapshot:snapshot});

test('one identity sees every granted project, with its own role and local user ID',async()=>{
 const session=await createSessionHandler({ensureSchema:async()=>{}})(req('/api/session'),env);
 assert.equal(session.status,200);
 assert.deepEqual((await session.json()).user.projectAccess,grants);
 const list=await handler.projects(req('/api/projects'),env);
 assert.equal(list.status,200);
 const items=(await list.json()).projects;
 assert.deepEqual(items.map(item=>({projectId:item.id,userId:item.userId,role:item.role})),grants);
 for(const grant of grants) {
   const result=await handler.getState(req('/api/state?projectId='+grant.projectId),env);
   assert.equal(result.status,200,grant.role);
   const scoped=(await result.json()).snapshot;
   assert.equal(scoped.updatedRole,grant.role);
   if(grant.role==='sales') {assert.equal(scoped.state.project.contractValue,0); assert.deepEqual(scoped.state.financeEntries,[]);}
 }
});
test('mixed roles do not cross project boundaries or expose restricted APIs',async()=>{
 for(const grant of grants) {
   const state=JSON.parse(records.find(row=>row.project_id===grant.projectId)!.state_json);
   assert.equal(projectIdentity(req('/api/state','PUT'),env,state)?.role,grant.role);
   assert.equal(projectIdentity(req('/api/state','GET',grants.filter(item=>item!==grant)),env,state),null);
   assert.equal(projectIdentity(req('/api/state','GET',grants.map(item=>item===grant?{...item,userId:'wrong'}:item)),env,state),null);
   const wrong=grant.role==='management'?'client':'management';
   assert.equal(projectIdentity(req('/api/state','GET',grants.map(item=>item===grant?{...item,role:wrong}:item)),env,state),null);
   if(['coordinator','sales'].includes(grant.role)) {
     for(const path of ['/api/audit','/api/finance/portfolio','/api/documents/file','/api/quality/upload','/api/workspace/tasks','/api/integrations/telegram/link']) {
       assert.equal(projectIdentity(req(path),env,state),null,path);
     }
     const view=stateForRole(state,{role:grant.role,id:grant.userId});
     view.tasks=[]; // financial/CRM changes still restricted by each role
     if(grant.role==='coordinator') {
       view.budgetLines=[{id:'forged'}];
       assert.equal(mergeStateForRole(state,view,{role:grant.role}),null);
     }
   }
 }
 assert.equal(pageForRole('coordinator','settings'),'tasks');
 assert.equal(pageForRole('sales','finance'),'marketing');
 assert.equal(pageForRole('management','finance'),'finance');
 assert.equal(pageForRole('client','tasks'),'client');
 assert.equal(pageForRole('foreman','finance'),'overview');
});
test('project cache preserves role-specific drafts and does not reopen a different role copy',async()=>{
 const calls:string[]=[];
 let allowed=new Map(grants.map(item=>[item.projectId,item.role]));
 const makeCached=(id:string)=>({state:{...structuredClone(seedState),project:{...seedState.project,id}},revision:1,dirty:true});
 const fake={create(scope:string){return {
   load:async(id?:string)=>{calls.push('load:'+scope+':'+id); return makeCached(id??'p-management');},
   schedule:(project)=>calls.push('save:'+scope+':'+project.state.project.id),
   flush:async()=>{calls.push('flush:'+scope);}
 };}};
 const cache=scopedProjectCacheFactory(id=>id?allowed.get(id):'management',fake).create(email,s=>s,()=>{});
 assert.equal((await cache.load('p-coordinator')).state.project.id,'p-coordinator');
 cache.schedule(makeCached('p-management')); cache.schedule(makeCached('p-coordinator'));
 assert.ok(calls.includes('save:'+email+'|management:p-management'));
 assert.ok(calls.includes('save:'+email+'|coordinator:p-coordinator'));
 allowed.delete('p-management');
 assert.equal((await cache.load()).revision,0); // stale management active pointer
 assert.equal((await cache.load('p-management')).revision,0);
 await cache.flush();
});
