import type { AppState } from '../entities/index';
export type ConstructionMilestoneState = 'confirmed' | 'in_progress' | 'pending' | 'review' | 'not_applicable';
export type ConstructionMilestoneCode = '2.1' | '2.2' | '2.3' | '2.4' | '2.5' | '2.6' | '2.7';
export interface ConstructionMilestone { code: ConstructionMilestoneCode; title: string; status: ConstructionMilestoneState; reason: string; stageIds: string[] }
export const constructionMilestoneDefinitions: ReadonlyArray<Pick<ConstructionMilestone, 'code' | 'title'>>;
export function constructionMilestones(state: AppState, today?: string): { rows: ConstructionMilestone[]; current?: ConstructionMilestone; next?: ConstructionMilestone; earlierReview: ConstructionMilestone[]; unclassified: string[] };
