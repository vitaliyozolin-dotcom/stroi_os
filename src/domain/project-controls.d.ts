import type { AppState, Stage } from '../entities/index';
export function startCommitments(state:AppState,events:import('./treasury').TreasuryProjectionEvent[],today:string,stageId?:string):{need:number;reserved:number};
export function stageFunding(state:AppState,id:string,today:string):string|null;
export function unplannedWorks(state:AppState):Stage[];
export function settlementIssues(state:AppState):string[];
export function coverageCandidates(state:AppState):{planId:string;entryId:string;amountCents:number;plan:string;invoice:string;party?:string}[];
export function openDefects(project:AppState['project']):NonNullable<AppState['project']['workLog']>;
