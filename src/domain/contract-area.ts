import type { HouseProject } from '../entities/project';
export function costArea(project: HouseProject) {
  const a = project.contractAreas;
  return a && typeof a.source === 'string' && a.source.trim() && Number.isFinite(a.footprint) && a.footprint > 0 ? a.footprint : 0;
}
