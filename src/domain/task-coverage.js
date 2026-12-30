// Display aliases only. Existing contracts, imports and links keep their original keys.
export function displayCode(project) {
  if (project.id === 'house-1786479699798-55974321b309b') return 'Н-000';
  if (project.id === 'house-1790592248072-cb10d992a77a58') return 'Н-001';
  return project.code || '';
}

// Never infer actual construction progress from a task, or change either record.
export function stageCoverage(stages = [], tasks = []) {
  const active = tasks.filter(t => !['done','canceled'].includes(t.status));
  return stages.filter(s => s.status !== 'accepted').map(s => {
    const linked = active.filter(t => t.stageId === s.id);
    return { id:s.id, name:s.name, status:s.status, end:s.forecastEnd || s.planEnd || '',
      missing: !linked.length, current:linked.filter(t=>t.status==='in_progress'||t.status==='waiting').length,
      pending:linked.filter(t=>t.status==='todo').length };
  }).sort((a,b)=>Number(b.status==='in_progress')-Number(a.status==='in_progress'));
}
