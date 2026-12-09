import type { Migration } from '../migrator';

// Power Query rules from Mapa_PowerQuery.txt. Keep original RunDate and run_datetime intact.
export const migration009: Migration = {
  version: 9,
  name: 'personnel',
  up: `
CREATE TABLE shift_crew_schedule (
  id INTEGER PRIMARY KEY,
  start_date TEXT NOT NULL,
  end_date TEXT,
  shift TEXT NOT NULL CHECK (shift IN ('Day','Night')),
  machine TEXT NOT NULL,
  supervisor TEXT,
  leader TEXT,
  crew TEXT,
  CHECK (end_date IS NULL OR end_date >= start_date)
);
CREATE INDEX idx_schedule_shift_dates ON shift_crew_schedule(shift, start_date, end_date);
CREATE VIEW order_shift_context AS
WITH source AS (
 SELECT po.id, m.code AS original_machine, CASE
   WHEN po.run_datetime IS NOT NULL AND length(po.run_datetime) = 19
     AND substr(po.run_datetime,11,1)='T' AND substr(po.run_datetime,12,8) <> '00:00:00'
     AND strftime('%Y-%m-%dT%H:%M:%S',po.run_datetime,'+0 seconds')=po.run_datetime
   THEN po.run_datetime ELSE NULL END AS clinton
 FROM production_orders po JOIN machines m ON m.id=po.machine_id
), local AS (
 SELECT id, original_machine, clinton, CASE WHEN clinton IS NULL THEN NULL ELSE
  strftime('%Y-%m-%dT%H:%M:%S',clinton, CASE
    WHEN clinton >= strftime('%Y-%m-%dT02:00:00',substr(clinton,1,4)||'-03-01','weekday 0','+7 days')
     AND clinton < strftime('%Y-%m-%dT02:00:00',substr(clinton,1,4)||'-11-01','weekday 0')
    THEN '-2 hours' ELSE '-1 hour' END) END AS leon
 FROM source
)
SELECT id, original_machine, clinton, leon,
 CASE WHEN leon IS NULL THEN 'Unknown' WHEN time(leon)>='07:00:00' AND time(leon)<'19:00:00' THEN 'Day' ELSE 'Night' END AS shift,
 CASE WHEN time(leon)<'07:00:00' THEN date(leon,'-1 day') ELSE date(leon) END AS shift_date
FROM local;
CREATE VIEW order_personnel AS
WITH matches AS (
 SELECT x.id, x.clinton, x.leon, x.shift, x.shift_date, x.original_machine,
 (SELECT COUNT(DISTINCT upper(trim(s.supervisor))) FROM shift_crew_schedule s WHERE s.shift=x.shift AND x.shift_date BETWEEN s.start_date AND coalesce(s.end_date,date('now','+180 days')) AND upper(trim(s.supervisor)) NOT IN ('','UNKNOWN','UNASSIGNED')) AS supervisors,
 (SELECT MIN(trim(s.supervisor)) FROM shift_crew_schedule s WHERE s.shift=x.shift AND x.shift_date BETWEEN s.start_date AND coalesce(s.end_date,date('now','+180 days')) AND upper(trim(s.supervisor)) NOT IN ('','UNKNOWN','UNASSIGNED')) AS supervisor_name,
 (SELECT COUNT(DISTINCT upper(trim(s.leader))) FROM shift_crew_schedule s WHERE s.shift=x.shift AND x.shift_date BETWEEN s.start_date AND coalesce(s.end_date,date('now','+180 days')) AND upper(s.machine)=upper(x.original_machine) AND upper(trim(s.leader)) NOT IN ('','UNKNOWN','UNASSIGNED')) AS leaders,
 (SELECT MIN(trim(s.leader)) FROM shift_crew_schedule s WHERE s.shift=x.shift AND x.shift_date BETWEEN s.start_date AND coalesce(s.end_date,date('now','+180 days')) AND upper(s.machine)=upper(x.original_machine) AND upper(trim(s.leader)) NOT IN ('','UNKNOWN','UNASSIGNED')) AS leader_name
 FROM order_shift_context x
)
SELECT id, clinton, leon, shift, shift_date, original_machine,
 CASE WHEN shift_date IS NULL THEN 'Unknown Date' WHEN shift_date<'2026-08-01' THEN 'Not Tracked' WHEN supervisors=0 THEN 'Unassigned' WHEN supervisors>1 OR upper(supervisor_name) LIKE 'CONFLICT:%' THEN 'Conflict' ELSE supervisor_name END AS supervisor,
 CASE WHEN shift_date IS NULL THEN 'Unknown Date' WHEN shift_date<'2026-08-01' THEN 'Not Tracked' WHEN upper(original_machine) NOT IN ('SLF01','SLF02') THEN 'Not Applicable' WHEN leaders=0 THEN 'Unassigned' WHEN leaders>1 OR upper(leader_name) LIKE 'CONFLICT:%' THEN 'Conflict' ELSE leader_name END AS leader
FROM matches;
`,
};
