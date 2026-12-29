import type { AppState, Lead, ProjectLifecycle, Stage, UserRole } from '../entities/index';
export interface LifecycleDefinition {key: string; number: string; title: string; result: string; role: string; group: 'preparation'|'handover'; locked?: boolean; documents?: boolean; escrow?: boolean}
export const lifecycleDefinitions: LifecycleDefinition[];
export const lifecyclePhaseLabels: Record<ProjectLifecycle['phase'], string>;
export function createLifecycle(now: string, source?: Partial<ProjectLifecycle>): ProjectLifecycle;
export function lifecycleDefinitionApplies(lifecycle: ProjectLifecycle, def: LifecycleDefinition): boolean;
export function lifecycleItemBlockers(state: AppState, key: string): string[];
export function lifecycleGroupProgress(state: AppState, group?: 'preparation'|'handover'): {total:number;completed:number;pending:string[]};
export function currentConstructionStage(stages: Stage[], today?: string): Stage | undefined;
export function hasConstructionFact(state: Pick<AppState, 'stages'>, today?: string): boolean;
export function projectLifecyclePosition(state: Pick<AppState, 'project'|'stages'>, today?: string): {phase?: ProjectLifecycle['phase'];started:boolean;admissionReview:boolean;pending:number};
export function constructionLaunchBlockers(state: AppState, enteringConstruction?: boolean): string[];
export function automaticStartIssue(previous: import('./contexts').ConstructionSnapshot, candidate: import('./contexts').ConstructionSnapshot, id: string, today: string): string | null;
export function validateLifecycleChanges(previous: AppState|null, next: AppState, identity: {role: UserRole; name:string}, now?:string): string;
export function leadProjectIdentity(leadId:string): Promise<{id:string;code:string}>;
export function leadHandoffBlockers(lead:Lead):string[];
export function createLeadProjectState(base:AppState,lead:Lead,identity:{id:string;code:string},actor:string,now:string):AppState;

export function migrateLifecycle(route: ProjectLifecycle | undefined): ProjectLifecycle | undefined;
export function projectLead(state: AppState): Lead | undefined;
export function stepOwner(state: AppState, key: string): string;
export const milestoneKeys: Partial<Record<import('../entities/lead').LeadStage, string>>;
export function completedSalesStage(state: AppState): import('../entities/lead').LeadStage;
