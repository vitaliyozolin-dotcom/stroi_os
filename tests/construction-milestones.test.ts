import test from 'node:test';
import assert from 'node:assert/strict';
import { constructionMilestones } from '../src/domain/construction-milestones.js';
import { createLifecycle } from '../src/domain/project-lifecycle.js';
import { buildStages, seedState } from '../src/seed.ts';
import type { AppState, Stage, StageStatus } from '../src/entities/index';

const today = '2026-12-23';
const now = today + 'T09:00:00Z';
const makeStage = (id: string, name: string, status: StageStatus = 'not_ready'): Stage => ({
  id, name, shortName: name, order: 1, status, weight: 1, progress: status==='accepted'?100:0,
  planStart:'2026-12-01',planEnd:'2027-01-30',forecastEnd:'2027-01-30',responsible:''
});
const base = ():AppState => {
  const s = structuredClone(seedState);
  s.project.lifecycle=createLifecycle(now);
  s.project.status='active';
  s.project.funding=undefined;
  s.financeEntries=[]; s.stages=[]; s.documents=[]; s.treasury=undefined;
  return s;
};
const stateOf=(s:AppState,code:string)=>constructionMilestones(s,today).rows.find(r=>r.code===code)?.status;
const mark=(s:AppState,key:string)=>{s.project.lifecycle!.items.find(x=>x.key===key)!.status='done';};
const doc=(id:string)=>({id,name:'Подтверждение',type:'Прочее',status:'current',category:'other',fileKey:'project/'+id+'.pdf',documentDate:'2026-12-20'} as AppState['documents'][number]);

test('seven construction statuses use exact codes, empty projects never look complete',()=>{
 const s=base();const before=structuredClone(s);
 const result=constructionMilestones(s,today);
 assert.deepEqual(result.rows.map(r=>r.code),['2.1','2.2','2.3','2.4','2.5','2.6','2.7']);
 assert.equal(result.current,undefined);
 assert.ok(result.rows.every(r=>r.status!=='confirmed'));
 assert.deepEqual(s,before);
});

test('legacy Kelozi physical evidence determines 2.3 without inventing approval, fitout or escrow',()=>{
 const s=base();s.project.lifecycle!.usesEscrow='no';s.project.lifecycle!.projectKind='investment';
 const names=[
 '1.Оформление сделки/покупка З/у/подписание договоров долевого участия в проекте',
 '2.подготовка участка/выравнивание/вырубка деревьев/вывоз мусора',
 '2.2 Заключение основных договоров на ТМЦ/изготовление СИП/окна ПВХ/поставка ТМЦ и пр.',
 '3.Устройство фундамента ЖБ сваи',
 '3.1.Доставка основных пиломатериалов/крепежа+пены',
 '4. Устройство обвязки свайного поля',
 '5.Доставка СИП панелей .Сборка СИП перекрытия на отметке "0"',
 '6.Доставка СИП панелей. Сборка наружных стен и каркасных перегородок',
 '7.Доставка СИП панелей. Сборка перекрытия под кровлю',
 '7.1 Доставка профлиста(кровля+фасад)',
 '8. Монтаж окон ПВХ','9. Утепление перегородок внутри.',
 '10. Инженерные системы — электрика','10.1 Инженерные системы — водоснабжение и скважина',
 '10.2 Инженерные системы — канализация, сантехника и отопление',
 '11. Внутренняя отделка — стены, потолки, пол и санузел','11.1 Внутренняя отделка — межкомнатные двери',
 '12. Комплектация — мебель, техника и оборудование','13. Итоговая проверка и готовность к продаже'];
 s.stages=names.map((name,i)=>makeStage('legacy-'+i,name,i<12?'accepted':'not_ready'));
 const before=structuredClone(s), result=constructionMilestones(s,today);
 assert.equal(result.current?.code,'2.3');assert.equal(result.next?.code,'2.4');
 assert.equal(stateOf(s,'2.1'),'pending');assert.equal(stateOf(s,'2.2'),'confirmed');
 assert.equal(stateOf(s,'2.4'),'pending');assert.equal(stateOf(s,'2.5'),'pending');
 assert.equal(stateOf(s,'2.6'),'pending');assert.equal(stateOf(s,'2.7'),'not_applicable');
 assert.deepEqual(result.earlierReview.map(r=>r.code),['2.1']);assert.deepEqual(s,before);
});

test('standard Tsvelodubovo template: foundation acceptance is not lower binding acceptance',()=>{
 const s=base();s.project.lifecycle!.usesEscrow='yes';s.stages=buildStages('2026-12-01','2027-02-28','',false);
 mark(s,'ppr');s.financeEntries=[{id:'p',kind:'expense',amount:100,stageId:'floor',dueDate:'2026-12-11'} as AppState['financeEntries'][number]];
 s.stages[0].status='accepted';s.stages[1].status='accepted';s.stages[2].status='in_progress';
 let result=constructionMilestones(s,today);
 assert.equal(result.current?.code,'2.1');assert.equal(result.next?.code,'2.2');
 assert.equal(stateOf(s,'2.2'),'in_progress');assert.equal(stateOf(s,'2.3'),'pending');
 assert.equal(stateOf(s,'2.7'),'pending');assert.match(result.rows[0].reason,/Не все открытые работы/);
 s.stages[2].status='awaiting_inspection';assert.equal(stateOf(s,'2.2'),'in_progress');
 s.stages[2].status='accepted';assert.equal(stateOf(s,'2.2'),'confirmed');
 assert.equal(constructionMilestones(s,today).current?.code,'2.2');
 s.stages[2].status='rework';assert.equal(stateOf(s,'2.2'),'in_progress');
});

test('PPR and payments must both exist; planned dates or ppr checkbox alone are not enough',()=>{
 const s=base();s.stages=[makeStage('a','Обвязка фундамента')];
 mark(s,'ppr');assert.equal(stateOf(s,'2.1'),'review');
 s.financeEntries=[{id:'p',kind:'expense',amount:100,stageId:'a',dueDate:'2026-12-11'} as AppState['financeEntries'][number]];
 assert.equal(stateOf(s,'2.1'),'confirmed');
 s.stages[0].planEnd='';assert.equal(stateOf(s,'2.1'),'review');
});

test('deliveries and isolated works cannot certify the box, utilities or finishing',()=>{
 const s=base();
 s.stages=[makeStage('a','Доставка профлиста (кровля)', 'accepted'),makeStage('b','Стены', 'accepted'),
 makeStage('c','Электрика','accepted'),makeStage('d','Межкомнатные двери','accepted')];
 assert.equal(stateOf(s,'2.3'),'review');assert.equal(stateOf(s,'2.4'),'review');assert.equal(stateOf(s,'2.5'),'review');
 s.stages.push(makeStage('e','Кровля','accepted'),makeStage('f','Вода, канализация, ОВиК','accepted'),makeStage('g','Чистовая отделка','accepted'));
 assert.equal(stateOf(s,'2.3'),'confirmed');assert.equal(stateOf(s,'2.4'),'confirmed');assert.equal(stateOf(s,'2.5'),'confirmed');
 s.stages.push(makeStage('mystery','Неизвестный комплекс работ','not_ready'));
 assert.equal(stateOf(s,'2.3'),'review');assert.equal(stateOf(s,'2.4'),'review');assert.equal(stateOf(s,'2.5'),'review');
});

test('registration requires linked current original, not a checkbox or unrelated document',()=>{
 const s=base();mark(s,'registration');s.documents=[doc('reg')];
 assert.equal(stateOf(s,'2.6'),'review');
 s.project.lifecycle!.items.find(i=>i.key==='registration')!.documentIds=['reg'];
 assert.equal(stateOf(s,'2.6'),'confirmed');s.documents[0].status='draft';
 assert.equal(stateOf(s,'2.6'),'review');
});

test('escrow deposit, partial release, future release, absent original and conflicting route never confirm 2.7',()=>{
 const s=base();s.project.lifecycle!.usesEscrow='yes';
 s.documents=[doc('bank')];
 const evidence={amountCents:10000,date:'2026-12-20',source:'Банк',documentId:'bank'};
 s.project.funding={route:'escrow',changeReason:'Сверка',escrow:{deposited:evidence}};
 assert.equal(stateOf(s,'2.7'),'pending');
 s.project.funding.escrow!.released={...evidence,amountCents:1000};assert.equal(stateOf(s,'2.7'),'review');
 s.project.funding.escrow!.released={...evidence,date:'2026-12-30'};assert.equal(stateOf(s,'2.7'),'review');
 s.project.funding.escrow!.released={...evidence,documentId:undefined};assert.equal(stateOf(s,'2.7'),'review');
 s.project.funding.escrow!.released={...evidence};assert.equal(stateOf(s,'2.7'),'confirmed');
 s.project.lifecycle!.usesEscrow='no';assert.equal(stateOf(s,'2.7'),'review');
 delete s.project.funding;assert.equal(stateOf(s,'2.7'),'not_applicable');
});
