import type { AppState } from '../entities/index';
type ProcurementItem = AppState['procurement'][number];
export function supplyTiming(item: ProcurementItem, stage?: {planStart?:string;status:string}) {
  if (['issued','accepted','delivered'].includes(item.status)) return '';
  if (!stage) return 'Уточните связь с этапом';
  if (stage.status==='accepted') return 'Этап принят · сверьте поставку';
  if (item.expectedDeliveryDate && item.neededBy && item.expectedDeliveryDate>item.neededBy)
    return 'Поставка ожидается позже срока потребности';
  if (item.expectedDeliveryDate && stage.planStart && item.expectedDeliveryDate>stage.planStart && (!item.neededBy || item.neededBy<=stage.planStart))
    return 'Проверьте поставку к началу этапа';
  if (!item.neededBy) return 'Уточните срок поставки';
  return '';
}
