import { describe, expect, it } from 'vitest';
import { planRotation, rotationStatements, nextRotationStart, appendRotation } from '@/repositories/personnel-rotation';
import { listSchedule, type StoredScheduleRow } from '@/repositories/personnel-changes';
import { freshDb } from './helpers/setup';
const roster: StoredScheduleRow[]=[
  {id:1,start:'2026-12-01',end:'2027-01-31',shift:'Day',machine:'SLF01',crew:'Crew A',supervisor:'Pepe',leader:'Juleysis'},
  {id:2,start:'2026-12-01',end:'2027-01-31',shift:'Day',machine:'SLF02',crew:'Crew A',supervisor:'Pepe',leader:'Filiberto'},
  {id:3,start:'2026-12-01',end:'2027-01-31',shift:'Night',machine:'SLF01',crew:'Crew B',supervisor:'Carlos',leader:'Juan'},
  {id:4,start:'2026-12-01',end:'2027-01-31',shift:'Night',machine:'SLF02',crew:'Crew B',supervisor:'Carlos',leader:'Erik'},
];
const request={firstStart:'2027-02-01',periods:3};
describe('planned two-month crew rotations',()=>{
  it('alternates all four assignments with inclusive calendar dates',()=>{
    const p=planRotation(roster,request);
    expect(p.map(x=>[x.start,x.end,x.rows[0]?.supervisor])).toEqual([
      ['2027-02-01','2027-03-31','Carlos'],['2027-04-01','2027-05-31','Pepe'],['2027-06-01','2027-07-31','Carlos']]);
    expect(p[0]?.rows.map(r=>r.leader)).toEqual(['Juan','Erik','Juleysis','Filiberto']);
    expect(nextRotationStart(p)).toBe('2027-08-01');
  });
  it('inherits the most recent recorded leader replacement',()=>{
    const changed=roster.map(r=>r.id===1?{...r,end:'2027-01-14'}:r);
    changed.push({...roster[0]!,id:5,start:'2027-01-15',leader:'New leader'});
    expect(planRotation(changed,request)[0]?.rows.find(r=>r.shift==='Night'&&r.machine==='SLF01')?.leader).toBe('New leader');
  });
  it('rejects overlapping future exceptions and open assignments',()=>{
    expect(()=>planRotation([...roster,{...roster[0]!,id:6,start:'2027-04-01',end:'2027-04-10'}],request)).toThrow('overlaps');
    expect(()=>planRotation(roster.map(r=>r.id===1?{...r,end:null}:r),request)).toThrow('overlaps');
  });
  it('rejects missing/conflicting rosters and invalid dates',()=>{
    expect(()=>planRotation(roster.slice(0,3),request)).toThrow('expected one assignment');
    expect(()=>planRotation([...roster,{...roster[0]!,id:5,leader:'Other'}],request)).toThrow('expected one assignment');
    expect(()=>planRotation(roster,{...request,firstStart:'2027-02-02'})).toThrow();
    expect(()=>planRotation(roster,{...request,periods:0})).toThrow();
  });
  it('appends without altering historical rows and rejects repeat saves',async()=>{
    const db=await freshDb();
    await db.transaction(rotationStatements([{start:'2026-12-01',end:'2027-01-31',rows:roster}]));
    const before=await listSchedule(db);
    const plan=planRotation(before,request);
    await appendRotation(db,request,plan);
    const after=await listSchedule(db);
    expect(after).toHaveLength(16);
    expect(after.filter(r=>r.start==='2026-12-01')).toEqual(before);
    await expect(appendRotation(db,request,plan)).rejects.toThrow('overlaps');
  });
});
