import type { Stage, ProjectTask } from '../entities/index';
export function displayCode(project:{id?:string;code?:string}):string;
export type Coverage = Pick<Stage,'id'|'name'|'status'> & {end:string; missing:boolean;current:number;pending:number};
export function stageCoverage(stages:Stage[], tasks:ProjectTask[]):Coverage[];
