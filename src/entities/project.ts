import type { ProjectFunding } from './project-funding';
import type { ProjectLifecycle } from './project-lifecycle';
import type { PlanBaseline, PlanChange } from './baseline';

export interface HouseProject {
  workLog?: { id:string; stageId:string; kind:'partial'|'inspect'|'defect'|'resolve'; ref?:string; note:string; at?:string; by?:string }[];
  funding?: ProjectFunding;
  lifecycle?: ProjectLifecycle;
  siteProgressHistory?: { id: string; asOf: string; completed: string[]; observedStageIds?: string[]; remaining: string[]; source: string; recordedAt?: string; recordedBy?: string }[];
  workForecastDate?: string;
  workForecastNote?: string;
  workForecastUpdatedAt?: string;
  workForecastUpdatedBy?: string;
  id: string;
  code: string;
  name: string;
  /** Previous display names retained for search and historical context. */
  nameAliases?: string[];
  address: string;
  model: string;
  area: number;
  contractAreas?: { basis?: "contract" | "own"; footprint:number; total?:number; heated?:number; source:string; updatedAt:string; updatedBy:string };
  clientNames: string;
  contractValue: number;
  targetCost: number;
  startDate: string;
  targetDate: string;
  forecastDate: string;
  baseline?: PlanBaseline;
  planHistory?: PlanChange[];
  planChangeReason?: string;
  leadOwner?: string;
  projectManager?: string;
  foreman: string;
  cameraStatus: 'online' | 'offline';
  cameraUrl?: string;
  createdAt?: string;
  /** Stable request identity makes a lost creation response safe to retry. */
  creationRequestId?: string;
  /** Legacy numeric slots remain zero while these draft values are unknown. */
  unknownFields?: Array<'area' | 'contractValue' | 'targetCost'>;
  source?: string;
  contractNumber?: string;
  status?: 'workspace' | 'draft' | 'active' | 'completed' | 'archived';
}
