import type { ConstructionSnapshot } from '../contexts';
import type { UserRole } from '../../entities/index';
export function inspectionCategory(stage: ConstructionSnapshot['stages'][number] | undefined, point: ConstructionSnapshot['checkpoints'][number]): 'visual' | 'required';
export function canWaivePhoto(stage: ConstructionSnapshot['stages'][number], point: ConstructionSnapshot['checkpoints'][number]): boolean;
export function validateStageControl(previous: ConstructionSnapshot | null, next: ConstructionSnapshot, identity: { role: UserRole; id?: string; name?: string }, now?: string, checkStart?: (previous: ConstructionSnapshot, candidate: ConstructionSnapshot, id: string, today: string) => string | null): string | null;

export function hasSavedObservation(stage: ConstructionSnapshot['stages'][number], today?: string): boolean;

type Stage = ConstructionSnapshot['stages'][number];
type Point = ConstructionSnapshot['checkpoints'][number];
export function qualityShotTemplate(stage?: Partial<Stage>): string[];
export function plannedShots(stage: Stage | undefined, point: Point): string[];
export function pendingAfterAcceptance(stage: Stage | undefined, point: Point): boolean;
export function inspectionHint(stage: Stage, point: Point, mode?: 'waive'|'evidence', reason?: string): string;
