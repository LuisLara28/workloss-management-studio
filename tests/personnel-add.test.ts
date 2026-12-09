import { describe, expect, it } from 'vitest';
import { freshDb } from './helpers/setup';
import { addAssignment, listSchedule, activeNames, planNewAssignment, type NewAssignment } from '@/repositories/personnel-changes';
const start='2026-08-01';
const leader: NewAssignment={role:'leader',shift:'Day',machine:'SLF01',start,end:null,name:'Leader A',crew:'A'};

describe('new personnel assignments',()=>{
  it('adds missing positions and keeps supervisor scope independent',async()=>{
    const db=await freshDb();
    await addAssignment(db,leader);
    await addAssignment(db,{...leader,role:'supervisor',name:'Supervisor A'});
    await addAssignment(db,{...leader,machine:'SLF02',name:'Leader B'});
    const rows=await listSchedule(db);
    expect(rows).toHaveLength(3);
    expect(activeNames(rows,{role:'supervisor',shift:'Day',machine:'SLF02',effective:'2026-09-01'})).toEqual(['Supervisor A']);
    expect(activeNames(rows,{role:'leader',shift:'Day',machine:'SLF01',effective:'2026-09-01'})).toEqual(['Leader A']);
    expect(activeNames(rows,{role:'leader',shift:'Day',machine:'SLF02',effective:'2026-09-01'})).toEqual(['Leader B']);
    await expect(addAssignment(db,{...leader,name:'Leader C'})).rejects.toThrow('already covers');
    expect(await listSchedule(db)).toHaveLength(3);
  });
  it('rejects bad dates and future overlaps, allows separate dates',()=>{
    expect(()=>planNewAssignment([], {...leader,start:'2026-09-31'})).toThrow();
    const row={...planNewAssignment([], {...leader,start:'2026-10-01'}),id:1};
    expect(()=>planNewAssignment([row],leader)).toThrow('already covers');
    expect(planNewAssignment([row],{...leader,end:'2026-09-30'}).end).toBe('2026-09-30');
  });
});
