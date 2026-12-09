import { describe,it,expect } from 'vitest';
import { freshDb } from './helpers/setup';
import { replaceSchedule } from '@/repositories/personnel.repo';
import { listSchedule, planReplacement, applyReplacement, type Replacement } from '@/repositories/personnel-changes';

const base = {start:'2026-08-01',end:null,shift:'Day' as const,supervisor:'Supervisor A',crew:'A'};
const request: Replacement = {role:'leader',shift:'Day',machine:'SLF01',effective:'2026-12-07',previous:'Leader A',next:'Leader C',includeFuture:false};
async function setup(){const db=await freshDb();await replaceSchedule(db,[{...base,machine:'SLF01',leader:'Leader A'},{...base,machine:'SLF02',leader:'Leader B'}]);return db;}
describe('effective-dated personnel changes',()=>{
 it('preserves history and does not alter another machine',async()=>{const db=await setup();const p=planReplacement(await listSchedule(db),request);await applyReplacement(db,request,p);const rows=await listSchedule(db);expect(rows.map(r=>[r.machine,r.start,r.end,r.leader])).toEqual([['SLF01','2026-12-07',null,'Leader C'],['SLF01','2026-08-01','2026-12-06','Leader A'],['SLF02','2026-08-01',null,'Leader B']]);});
 it('replaces supervisors on all machines while preserving leaders',async()=>{const db=await setup();const c:Replacement={...request,role:'supervisor',previous:'Supervisor A',next:'Supervisor B'};const p=planReplacement(await listSchedule(db),c);expect(p).toHaveLength(2);await applyReplacement(db,c,p);expect((await listSchedule(db)).filter(r=>r.start===c.effective).map(r=>[r.supervisor,r.leader])).toEqual([['Supervisor B','Leader A'],['Supervisor B','Leader B']]);});
 it('rejects conflicts and invalid dates',async()=>{const db=await setup();const rows=await listSchedule(db);expect(()=>planReplacement(rows,{...request,effective:'2026-02-31'})).toThrow();expect(()=>planReplacement([...rows,{...rows[0]!,id:999,machine:'SLF01',leader:'Other'}],request)).toThrow();});
 it('rejects an outdated preview',async()=>{const db=await setup();const p=planReplacement(await listSchedule(db),request);await db.execute("UPDATE shift_crew_schedule SET crew='B' WHERE machine='SLF01'");await expect(applyReplacement(db,request,p)).rejects.toThrow('schedule has changed');});
 it('respects an existing future successor and finite end dates',()=>{const rows=[{...base,id:1,machine:'SLF01',leader:'Leader A',end:'2026-12-31'},{...base,id:2,machine:'SLF01',leader:'Future Leader',start:'2027-01-01'}];const p=planReplacement(rows,{...request,includeFuture:true});expect(p).toHaveLength(1);expect(p[0]?.replacement.end).toBe('2026-12-31');});
});
