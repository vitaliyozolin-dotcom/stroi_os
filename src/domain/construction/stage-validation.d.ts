import type { ConstructionSnapshot } from '../contexts';
import type { UserRole } from '../../entities/index';
export function validateStageControl(previous: ConstructionSnapshot | null, next: ConstructionSnapshot, identity: { role: UserRole; id?: string; name?: string }, now?: string): string | null;

export function hasSavedObservation(stage: ConstructionSnapshot['stages'][number], today?: string): boolean;
