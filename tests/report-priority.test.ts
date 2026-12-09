import { describe, expect, it } from 'vitest';
import { planPriority, normalizePriority, groupSmallDefects } from '@/services/reports/priority';

describe('report investigation focus',()=>{
  it('keeps the true signed total while selecting relevant positive losses',()=>{
    const p=planPriority([{id:1,net:1000,defect:200},{id:2,net:40,defect:3},{id:3,net:50,defect:150},{id:4,net:-300,defect:500}],790);
    expect(p.selected.map(r=>r.id)).toEqual([1,3]);
    expect(p.selectedNet).toBe(1050);
    expect(p.selectedShare).toBeCloseTo(1050/790);
    expect(p.positiveCoverage).toBeCloseTo(1050/1090);
    expect(p.otherPositive).toBe(40);
    expect(p.otherNet).toBe(-260);
    expect(p.credits).toBe(-300);
    expect(p.unassignedNet).toBe(0);
    expect(p.exceptions.map(r=>r.id)).toEqual([4]);
    expect(p.selectedNet+p.otherNet).toBe(p.officialNet);
  });
  it('caps detail at five, explicitly counts qualifying programs beyond the cap',()=>{
    const p=planPriority(Array.from({length:8},(_,i)=>({id:i+1,net:800-i*50,defect:200})),5000);
    expect(p.selected.length).toBe(5);
    expect(p.cappedCount).toBe(3);
    expect(p.otherCount).toBe(3);
    expect(p.unassignedNet).toBe(0);
  });
  it('does not fabricate net shares for zero/negative totals or missing programs',()=>{
    const p=planPriority([{id:1,net:200,defect:150},{id:2,net:-100,defect:0}],-10);
    expect(p.selectedShare).toBeNull();
    expect(p.selected[0]?.share).toBeNull();
    expect(p.unassignedNet).toBe(-110);
    expect(p.positiveCoverage).toBe(1);
    expect(planPriority([],0).positiveCoverage).toBeNull();
  });
  it('groups low-value and overflow defects without discarding positive costs or counting credits as losses',()=>{
    const rows=[{code:'A',cost:200,quantity:20},{code:'B',cost:49,quantity:9},{code:'C',cost:20,quantity:4},{code:'Credit',cost:-25,quantity:2}];
    expect(groupSmallDefects(rows,50)).toEqual([{code:'A',cost:200,quantity:20},{code:'Other included defects',cost:69,quantity:13}]);
    const many=Array.from({length:10},(_,i)=>({code:String(i),cost:100+i,quantity:1}));
    const g=groupSmallDefects(many,50);
    expect(g.length).toBe(8);
    expect(g.reduce((n,d)=>n+d.cost,0)).toBe(many.reduce((n,d)=>n+d.cost,0));
  });
  it('normalizes invalid and custom report-only thresholds',()=>{
    expect(normalizePriority({minNet:-1,minPositiveShare:2,minDefect:NaN,minIndividualDefect:0})).toEqual({minNet:100,minPositiveShare:1,minDefect:100,minIndividualDefect:0});
    const p=planPriority([{id:1,net:10,defect:1}],10,{minNet:1000,minDefect:1000});
    expect(p.selected).toEqual([]);
    expect(p.otherNet).toBe(10);
    expect(p.belowCount).toBe(1);
  });
});
