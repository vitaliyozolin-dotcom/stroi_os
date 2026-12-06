import { commitStateChange, type StateChangeSink } from '../application/state-change';
import type { AppState, Stage } from '../entities/index';

export function setStageIllustration(state: AppState, stage: Stage, illustration: string, save: StateChangeSink) {
  commitStateChange({
    state: { ...state, stages: state.stages.map(row => row.id === stage.id ? { ...row, illustration } : row) },
    action: 'stage_illustration_updated', summary: 'Изображение этапа · ' + stage.name,
  }, save);
}

const scenes: Record<string, string> = {
  planning: 'planning', prebuild: 'prebuild', foundation: 'foundation', floor: 'floor', sip: 'sip',
  roof: 'roof', openings: 'openings', facade: 'facade', electric: 'engineering', engineering: 'engineering',
  rough: 'finish', finish: 'finish', commissioning: 'commissioning', handover: 'commissioning',
  'kelosi-ppr-1': 'planning', 'kelosi-ppr-2': 'prebuild', 'kelosi-ppr-2-2': 'planning',
  'kelosi-ppr-3': 'foundation', 'kelosi-ppr-4': 'floor', 'kelosi-ppr-5': 'floor',
  'kelosi-ppr-6': 'sip', 'kelosi-ppr-7': 'floor', 'kelosi-ppr-8': 'openings',
};
const labels: Record<string, string> = {
  planning:'До стройки', prebuild:'Подготовка площадки', foundation:'Фундамент', floor:'Обвязка и перекрытия',
  sip:'СИП-контур', roof:'Кровля', openings:'Окна и наружные двери', facade:'Фасад', engineering:'Инженерия',
  finish:'Отделка', commissioning:'Испытания и готовность к сдаче',
};
const defaultImageKey = (id: string, name: string) => Object.hasOwn(scenes,id) ? scenes[id] : Object.keys(labels).find(key => labels[key].toLowerCase() === name.trim().toLowerCase());
export const stageImageKey = (id: string, name: string, selected?: string) =>
  selected && Object.hasOwn(labels,selected) ? selected : defaultImageKey(id,name);
export function StageIllustration({ id, name, sceneId, onSelect }: { id: string; name: string; sceneId?: string; onSelect?: (value: string) => void }) {
  const defaultScene = defaultImageKey(id,name);
  const scene = stageImageKey(id,name,sceneId);
  return <>
    {scene && <img className="stage-illustration" loading="lazy" src={`/stage-art/${scene}.webp`} alt={`Иллюстрация · ${name}`} />}
    {!defaultScene && onSelect && <label>Иллюстрация этапа <select value={scene || ''} onChange={event => onSelect(event.target.value)}>
      <option value="">Выберите тип работ</option>{Object.entries(labels).map(([key,title]) => <option value={key} key={key}>{title}</option>)}
    </select></label>}
  </>;
}
