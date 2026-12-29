import { emptyFinanceLedger } from '../src/domain/finance-ledger.js';

export const restricted = role => role === 'sales' || role === 'coordinator';
export function restrictedRoute(role, method, path) {
  if (!restricted(role)) return true;
  if (role === 'coordinator' && path === '/api/workspace/brand-tasks') return method === 'GET' || method === 'PUT';
  if (method === 'GET') return ['/api/session','/api/state','/api/projects'].includes(path)
    || (role === 'sales' && path === '/api/leads');
  return method === 'PUT' && path === '/api/state';
}

export function restrictedView(state, role) {
  const {id,code,name,status} = state.project;
  const result = {
    version:1, schemaVersion:state.schemaVersion, project:{id,code,name,status,model:'',address:'',area:0,clientNames:'',contractValue:0,targetCost:0},
    settings:{ users:(state.settings?.users ?? []).filter(u=>u.status==='active' && u.role!=='client')
      .map(({id,name,role,status})=>({id,name,role,status,email:''})),dashboardWidgets:[],notifications:{channels:{},events:{}}},
    budgetMeta:{version:'',source:''}, stages:[],budgetLines:[],financeEntries:[],procurement:[],counterparties:[],supplierQuotes:[],
    leads:[],tasks:[],fieldReports:[],checkpoints:[],documents:[],decisions:[],activity:[]
  };
  if (role === 'sales') result.leads = state.leads ?? [];
  else if (role === 'coordinator') {
    for (const key of ['tasks','budgetMeta','budgetLines','financeEntries','treasury','financeLedger','stages','procurement','checkpoints'])
      if (state[key] !== undefined) result[key]=state[key];
    result.project={...state.project};
    delete result.project.workLog;
    delete result.project.lifecycle;
  }
  return structuredClone(result);
}

const stable = value => JSON.stringify(value,(_,v)=>v && typeof v==='object' && !Array.isArray(v)
  ? Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])) : v);
const equal = (a,b)=>stable(a)===stable(b);
const retained = (a,b)=>Array.isArray(b) && b.every(row=>row && typeof row.id==='string' && row.id.trim())
  && new Set(b.map(row=>row.id)).size===b.length && (a??[]).every(row=>b.some(next=>next.id===row.id));

export function restrictedMerge(old, input, role) {
  if (!old || !input || old.project.id!==input.project?.id) return null;
  if (role==='sales') {
    if (!retained(old.leads,input.leads)) return null;
    const byId=new Map((old.leads??[]).map(row=>[row.id,row]));
    if (input.leads.some(row=>!equal(row.projectId,byId.get(row.id)?.projectId))) return null;
    return {...structuredClone(old), leads:input.leads};
  }
  if (role!=='coordinator' || !retained(old.tasks,input.tasks)) return null;
  const result={...structuredClone(old),tasks:input.tasks};
  for (const key of ['financeEntries','budgetLines','treasury','budgetMeta']) {
    if (!equal(input[key],old[key])) return null;
  }
  if (equal(old.financeLedger,input.financeLedger)) return result;
  const base=old.financeLedger??emptyFinanceLedger(), ledger=input.financeLedger;
  if (!ledger || !retained(base.operations,ledger.operations)) return null;
  const newRows=ledger.operations.filter(row=>!base.operations.some(prior=>prior.id===row.id));
  const fields=['id','kind','accountId','date','amountCents','description','counterparty','confirmation','allocations','source'];
  if (!newRows.length || newRows.some(row=>!['receipt','payment'].includes(row.kind)
    || row.confirmation!=='confirmed' || !equal(row.allocations,[]) || !Number.isSafeInteger(row.amountCents) || row.amountCents<=0
    || row.accountId===old.project.funding?.escrowAccountId || !old.treasury?.accounts?.some(a=>a.id===row.accountId)
    || Object.keys(row).some(key=>!fields.includes(key)))) return null;
  const candidate={...base,operations:ledger.operations,changeReason:ledger.changeReason};
  if (!equal(candidate,ledger) || !equal(ledger.operations.filter(row=>!newRows.includes(row)),base.operations)) return null;
  return {...result,financeLedger:candidate};
}
