import { describe,it,expect } from 'vitest';
import { freshDb } from './helpers/setup';
import { parseSchedule,replaceSchedule } from '@/repositories/personnel.repo';

describe('shift & personnel',()=>{
 it('uses workbook boundaries and independent supervisor and leader keys',async()=>{
  const db=await freshDb();
  await db.executeBatch(`INSERT INTO machines(id,code,name,process_type) VALUES(101,'SLF01','Flame 1','flame'),(102,'SLF02','Flame 2','flame'); INSERT INTO programs(id,code) VALUES(101,'PERSONNEL-TEST');
  INSERT INTO production_orders(order_number,program_id,machine_id,production_date,run_datetime) VALUES
  ('a',101,101,'2026-11-30','2026-11-30T08:00:00'),('b',101,102,'2026-11-30','2026-11-30T07:59:59'),('c',101,101,'2026-08-15','2026-08-15T09:00:00'),('d',101,101,'2026-11-30','2026-11-30T00:00:00');`);
  await replaceSchedule(db,parseSchedule('Start Date\tEnd Date\tShift\tMachine\tSupervisor\tLeader\n2026-08-01\t2026-12-01\tDay\tSLF01\tSupervisor A\tLeader A\n2026-08-01\t2026-12-01\tNight\tSLF02\tSupervisor B\tLeader B'));
  const r=await db.select<Record<string,unknown>>('SELECT po.order_number,p.* FROM order_personnel p JOIN production_orders po ON po.id=p.id ORDER BY po.order_number');
  expect(r.map(x=>[x.shift,x.shift_date,x.supervisor,x.leader])).toEqual([['Day','2026-11-30','Supervisor A','Leader A'],['Night','2026-11-29','Supervisor B','Leader B'],['Day','2026-08-15','Supervisor A','Leader A'],['Unknown',null,'Unknown Date','Unknown Date']]);
 });
 it('rejects malformed and impossible dates',()=>{expect(()=>parseSchedule('Start Date,End Date,Shift,Machine,Supervisor,Leader\n2026-02-31,,Day,SLF01,A,B')).toThrow();});
});

describe('shift schedule audit and executive leader', () => {
  it('writes an audit entry when the schedule is replaced', async () => {
    const db = await freshDb();
    await replaceSchedule(db, parseSchedule('Start Date\tEnd Date\tShift\tMachine\tSupervisor\tLeader\n2026-08-03\t2026-10-04\tDay\tSLF01\tPepe\tJuleysis'));
    await replaceSchedule(db, parseSchedule('Start Date\tEnd Date\tShift\tMachine\tSupervisor\tLeader\n2026-08-03\t2026-10-04\tDay\tSLF01\tPepe\tJuleysis\n2026-08-03\t2026-10-04\tNight\tSLF01\tCarlos\tJuan'));
    const log = await db.select<{ entity_type: string; operation: string; summary: string }>("SELECT entity_type, operation, summary FROM audit_logs WHERE entity_type = 'shift_schedule' ORDER BY id");
    expect(log.map((l) => l.summary)).toEqual(['Shift schedule replaced: 0 rows by 1', 'Shift schedule replaced: 1 rows by 2']);
  });

  it('shows the shift and leader of each order in the executive focus table', async () => {
    const db = await freshDb();
    await db.executeBatch(`INSERT INTO machines(id,code,name,process_type) VALUES(101,'SLF01','Flame 1','flame'); INSERT INTO programs(id,code) VALUES(101,'EXEC-TEST'); INSERT INTO defects(id,code,name) VALUES(101,'CREASES','CREASES');
      INSERT INTO production_orders(id,order_number,program_id,machine_id,production_date,run_datetime) VALUES (901,'1200058439',101,101,'2026-12-02','2026-12-02T03:01:20');
      INSERT INTO workloss_records(production_order_id,component,finished_goods_cost,net_workloss) VALUES (901,'A',1000,30);
      INSERT INTO defect_records(production_order_id,defect_id,cost,quantity) VALUES (901,101,12,1);`);
    await replaceSchedule(db, parseSchedule('Start Date\tEnd Date\tShift\tMachine\tSupervisor\tLeader\n2026-12-01\t\tNight\tSLF01\tCarlos\tJuan'));
    const { focusOrders } = await import('@/repositories/executive.repo');
    const { DEFAULT_CALC_CONFIG } = await import('@/validators/calc-config.schema');
    const rows = await focusOrders(db, { from: '2026-12-01', to: '2026-12-03', machineIds: [], programIds: [], classIds: [] }, DEFAULT_CALC_CONFIG, 101, ['2026-12-02'], 101);
    // Clinton 03:01:20 on Dec 2 (standard time) = León 02:01:20, before 07:00: Night shift of Dec 1.
    expect(rows.map((o) => [o.orderNumber, o.shift, o.leader, o.defectCost])).toEqual([['1200058439', 'Night', 'Juan', 12]]);
  });
});

describe('personnel filters', () => {
  it('narrows every figure by shift, supervisor and leader, and the shifts add up to the whole', async () => {
    const { listOrders } = await import('@/repositories/orders.repo');
    const { periodSums } = await import('@/repositories/workloss.repo');
    const { personnelOptions } = await import('@/repositories/personnel.repo');
    const { DEFAULT_CALC_CONFIG: cfg } = await import('@/validators/calc-config.schema');
    const db = await freshDb();
    await db.executeBatch(`INSERT INTO machines(id,code,name,process_type) VALUES(101,'SLF01','Flame 1','flame'),(102,'SLF02','Flame 2','flame'); INSERT INTO programs(id,code) VALUES(101,'FILTER-TEST');
      INSERT INTO production_orders(id,order_number,program_id,machine_id,production_date,run_datetime) VALUES
      (1,'p1',101,101,'2026-11-30','2026-11-30T10:00:00'),(2,'p2',101,102,'2026-11-30','2026-11-30T23:30:00'),(3,'p3',101,101,'2026-11-30','2026-11-30T00:00:00');
      INSERT INTO workloss_records(production_order_id,component,finished_goods_cost,net_workloss) VALUES(1,'a',1000,30),(2,'a',1000,50),(3,'a',1000,7);`);
    await replaceSchedule(db, parseSchedule('Start Date\tEnd Date\tShift\tMachine\tSupervisor\tLeader\n2026-08-01\t\tDay\tSLF01\tAna\tLuis\n2026-08-01\t\tNight\tSLF02\tBeto\tMara'));
    const f = { from: '2026-11-01', to: '2026-11-30', machineIds: [], programIds: [], classIds: [] };
    const net = async (extra: object) => (await periodSums(db, { ...f, ...extra }, cfg)).netWorkloss;
    expect(await net({})).toBe(87);
    expect(await net({ shifts: ['Day'] })).toBe(30);
    expect(await net({ shifts: ['Night'] })).toBe(50);
    expect(await net({ shifts: ['Unknown'] })).toBe(7);
    expect(await net({ shifts: ['Day', 'Night', 'Unknown'] })).toBe(87);
    expect(await net({ supervisors: ['Beto'] })).toBe(50);
    expect(await net({ shifts: ['Day'], leaders: ['Mara'] })).toBe(0);
    expect(await net({ leaders: ['Unknown Date'] })).toBe(7);
    expect((await listOrders(db, { ...f, supervisors: ['Ana'] }, cfg)).rows.map((o) => o.orderNumber)).toEqual(['p1']);
    const options = await personnelOptions(db);
    expect(options.shifts).toEqual(['Day', 'Night', 'Unknown']);
    expect(options.supervisors).toEqual(['Ana', 'Beto', 'Unknown Date']);
    expect(options.leaders).toEqual(['Luis', 'Mara', 'Unknown Date']);
  });
});
