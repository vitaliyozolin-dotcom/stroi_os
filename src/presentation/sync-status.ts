import { ProjectCacheError } from '../application/ports.ts';

export type SyncPhase = 'loading' | 'saved' | 'saving' | 'offline' | 'conflict';

export interface SyncView {
  phase: SyncPhase;
  revision: number;
  updatedAt?: string;
  message?: string;
}

export interface LocalCacheView {
  phase: 'idle' | 'saving' | 'saved' | 'failed';
  message?: string;
}

export const syncErrorMessage = (error: unknown, cachePhase: LocalCacheView['phase']) => {
  if (error instanceof Error && error.message === 'no_assigned_projects') return 'У этой учётной записи нет назначенных проектов.';
  if (error instanceof Error && error.message === 'project_not_found') return 'Проект больше недоступен. Обновите список проектов.';
  if (error instanceof Error && error.message.startsWith('invalid_stage_transition')) return `Сервер не сохранил изменение этапа. ${error.message.split(': ').slice(1).join(': ')} Исправьте запись или вернитесь к сохранённой версии.`;
  if (error instanceof Error && error.message.startsWith('invalid_baseline_transition')) return `Сервер не сохранил изменение плана. ${error.message.split(': ').slice(1).join(': ')} Исправьте запись или вернитесь к сохранённой версии.`;
  if (error instanceof Error && error.message.startsWith('invalid_finance_transition')) return `Сервер не сохранил финансовую операцию. ${error.message.split(': ').slice(1).join(': ') || 'Проверьте утверждение, основание приёмки и суммы.'} Исправьте запись перед повторной синхронизацией.`;
  if (error instanceof Error && /^(invalid_order_relations|invalid_order_references|invalid_shared_payment|financial_transaction_unavailable):/.test(error.message)) return `Сервер не сохранил изменение. ${error.message.split(': ').slice(1).join(': ')} Исправьте запись или загрузите сохранённую версию.`;
  if (error instanceof Error && error.message === 'payload_too_large') return 'Данные слишком велики для сохранения. Проверьте вложения.';
  if (cachePhase === 'failed') return 'Сервер недоступен, локальная копия тоже не сохранена. Не закрывайте вкладку.';
  if (cachePhase === 'saving') return 'Нет связи с сервером. Локальная копия ещё сохраняется на этом устройстве.';
  return 'Нет связи с сервером. Изменения сохранены на этом устройстве и ждут синхронизации.';
};

export const cacheErrorMessage = (error?: ProjectCacheError) => error?.code === 'quota_exceeded'
  ? 'Локальная копия не сохранена: в хранилище браузера закончилось место.'
  : error?.code === 'corrupt'
    ? 'Локальная копия повреждена и не была загружена.'
    : 'Локальная копия недоступна в этом браузере.';
