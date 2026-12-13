export function costArea(project: { contractAreas?: { footprint:number; source:string } }) {
  const a = project.contractAreas;
  return a && typeof a.source === 'string' && a.source.trim() && Number.isFinite(a.footprint) && a.footprint > 0 ? a.footprint : 0;
}
