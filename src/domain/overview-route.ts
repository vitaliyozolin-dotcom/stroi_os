import type { AppState } from '../entities/index';
import { lifecycleDefinitions, lifecycleGroupProgress, lifecyclePhaseLabels, currentConstructionStage, projectLifecyclePosition } from './project-lifecycle.js';
import { stageTiming } from './stage-timing.ts';

const milestoneArt: Record<string, [string, string]> = {
  brief: ['Заявка', 'consultation'], site: ['Участок', 'prebuild'], handoff: ['В расчёт', 'planning'],
  estimate: ['Смета', 'estimate'], commercial: ['КП', 'agreement'], contract: ['Договор', 'agreement'],
  escrow: ['Эскроу', 'escrow-house'], ppr: ['ППР', 'planning'], customer_acceptance: ['Приёмка', 'commissioning'],
  handover_docs: ['Документы', 'agreement'], registration: ['Регистрация', 'agreement'],
  bank_release: ['Раскрытие эскроу', 'escrow-house'], settlement: ['Расчёты', 'estimate'],
};

export interface OverviewStep {
  id: string;
  kind: 'milestone' | 'work';
  code?: string;
  label: string;
  title: string;
  image?: string;
  status: string;
  done: boolean;
  date?: string;
  timing: ReturnType<typeof stageTiming>;
}
export function overviewRoute(state: AppState, today: string): {
  steps: OverviewStep[]; current?: OverviewStep; next?: OverviewStep; message?: string;
  phase?: ReturnType<typeof projectLifecyclePosition>['phase']; admissionReview?: boolean; admissionPending?: number;
} {
  const life = state.project.lifecycle;
  const position = projectLifecyclePosition(state, today);
  if (state.project.status === 'archived') return { steps: [], message: 'Проект в архиве' };
  if (life?.phase === 'warranty' || life?.phase === 'closed') return { steps: [], message: lifecyclePhaseLabels[life.phase] };
  if (state.project.status === 'completed') return { steps: [], message: 'Проект завершён' };
  if (life && (position.phase === 'handover' || position.phase === 'preparation' && !life.legacyReview)) {
    const group = position.phase === 'handover' ? 'handover' : 'preparation';
    const currentKey = lifecycleGroupProgress(state, group).pending[0];
    const steps: OverviewStep[] = [];
    for (const def of lifecycleDefinitions.filter(d => d.group === group)) {
      const item = life.items.find(i => i.key === def.key);
      if (!item || item.required === false || item.status === 'not_applicable' || def.escrow && life.usesEscrow === 'no') continue;
      const done = item.status === 'done';
      const [label, image] = milestoneArt[def.key] || [def.title, 'planning'];
      steps.push({ kind: 'milestone', id: def.key, code: def.number, label, title: done ? def.result : def.title,
        image, date: item.planEnd, done, status: done ? 'Подтверждено' : 'Ожидает подтверждения',
        timing: stageTiming(item.planEnd, done, item.completedOn, currentKey === def.key, today) });
    }
    const current = steps.find(s => s.id === currentKey);
    return { steps, current, phase: position.phase, message: current ? undefined : currentKey ? 'Уточните статус в маршруте проекта' :
      group === 'preparation' ? 'Ожидает допуска к строительству' : 'Ожидает закрытия проекта' };
  }
  const stages = state.stages.filter(s => s.schedule?.kind !== 'summary').slice().sort((a,b) => a.order - b.order);
  const started = (s: typeof stages[number]) => ['in_progress','blocked','rework','awaiting_inspection'].includes(s.status);
  const currentStage = currentConstructionStage(stages,today);
  const steps: OverviewStep[] = stages
    .filter(s => s.id !== 'prebuild' || started(s) || s.status === 'accepted')
    .map(s => ({
      kind: 'work', id: s.id, label: s.id === 'prebuild' ? s.name : s.shortName || s.name, title: s.name,
      status: s.status, date: s.planEnd, done: s.status === 'accepted',
      timing: stageTiming(s.planEnd, s.status === 'accepted', s.completedOn || s.actualEnd, started(s), today),
    }));
  const current = steps.find(s => s.id === currentStage?.id);
  const next = current ? undefined : steps.find(s => !s.done);
  return { steps, current, next, phase: position.phase, admissionReview: position.admissionReview, admissionPending: position.pending,
    message: current || next ? undefined : steps.length ? 'Работы по графику приняты' : 'Текущий этап не указан' };
}
