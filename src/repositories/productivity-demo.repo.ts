import type { DbAdapter, Statement, SqlValue } from '@/database/adapter';
import { createRng } from '@/services/demo/prng';
import { eachDay, shiftISO, monthStartISO } from '@/utils/dates';

type Run = { date:string; machine:string; order:string; item:string; program:string; R:number; D:number; B:number; Q:number; S:number; F:number; start:number; reason:string };
const programs=['DEMO-HEADLINER','DEMO-DOOR-INSERT','DEMO-ARMREST','DEMO-PACKAGE-TRAY'];
const reasons=['Changeover','Mechanical Failure','Material Shortage','Adjustment'];
const round=(n:number)=>Math.round(n*1000)/1000;
const time=(minutes:number)=>{const m=((minutes%1440)+1440)%1440;return `${String(Math.floor(m/60)).padStart(2,'0')}:${String(m%60).padStart(2,'0')}:00`;};

/** Deterministic fixture spanning 90 days, including incomplete current month. No production inputs. */
export function productivityDemoRuns(anchor:string):Run[] {
  const rng=createRng(20261215);
  return eachDay(shiftISO(anchor,-89),anchor).flatMap((date,day)=>['SLF01','SLF02'].flatMap((machine,mi)=>[0,1].map(shift=>{
    const p=(day+mi+shift)%programs.length;
    const breakMinutes=30;
    const stopMinutes=rng.int(mi===0?35:65,mi===0?90:150);
    // Keep each synthetic order within its 12-hour shift, with no overlap.
    const runMinutes=rng.int(mi===0?510:440,Math.min(600,720-breakMinutes-stopMinutes));
    const R=runMinutes/60,B=breakMinutes/60,D=(breakMinutes+stopMinutes)/60;
    const Q=Math.round(R*rng.range(150,260));
    const S=round(R*rng.range(mi===0?.87:.73,1.025));
    const F=Math.round(Q*rng.range(.94,.995));
    return {date,machine,order:`DEMO-OEE-${date.replaceAll('-','')}-${mi+1}-${shift+1}`,item:`DEMO-ITEM-${p+1}`,program:programs[p]!,R,D,B,Q,S,F,start:shift===0?8*60:20*60,reason:reasons[(day+mi+shift)%reasons.length]!};
  })));
}

/** Only invoked by the explicit transient DEV browser database; node adapter allowed for fixture tests.
 * Never called on desktop. Rejects any existing production or productivity data. */
export async function seedProductivityPreview(db:DbAdapter, anchor:string):Promise<void> {
  if(db.kind==='tauri') throw new Error('Productivity demo is not available in the installed application.');
  const existing=await db.select<{n:number}>('SELECT (SELECT COUNT(*) FROM prod_snapshots)+(SELECT COUNT(*) FROM production_orders) AS n');
  if(Number(existing[0]?.n??0)!==0) throw new Error('Productivity demo requires an empty isolated database.');
  const runs=productivityDemoRuns(anchor), periods=[...new Set(runs.map(r=>r.date.slice(0,7)))];
  const statements:Statement[]=[];
  const push=(sql:string,params:SqlValue[]=[])=>statements.push({sql,params})-1;
  for(const period of periods){
    const rows=runs.filter(r=>r.date.startsWith(period));
    const first=rows[0]!.date,last=rows[rows.length-1]!.date;
    for(const source of ['oee','events','rolls'] as const){
      const count=rows.length*(source==='events'?3:1);
      const si=push(`INSERT INTO prod_snapshots(source,report_name,folder,file_name,period_start,period_end,period_key,status,status_reason,parser_version,contract_version,physical_rows,detail_rows,excluded_rows,observed_date_min,observed_date_max)
        VALUES (?,?,?,?,?,?,?,'active','Synthetic preview only','demo',1,?,?,0,?,?)`,[source,`DEMO ${source}`,`demo://${source}/${period}`,`demo-${source}.json`,first,last,period,count,count,first,last]);
      const snapshot={$insertId:si};
      let rowNo=0;
      const raw=(fields:unknown)=>{
        rowNo++;
        const ri=push('INSERT INTO prod_raw_rows(snapshot_id,row_number,fields,is_detail) VALUES (?,?,?,1)',[snapshot,rowNo,JSON.stringify(fields)]);
        return [snapshot,{$insertId:ri},rowNo] as SqlValue[];
      };
      for(const r of rows){
        if(source==='oee'){
          const A=r.R/(r.R+r.D-r.B),P=r.S/r.R,Q=r.F/r.Q;
          push(`INSERT INTO prod_fact_oee(snapshot_id,raw_row_id,row_number,bus_unit,plant,machine,order_num,stock_item,run_date,run_hours,down_hours,break_hours,qty_run,std_hours,fq_run,src_availability,src_performance,src_quality,src_oee)
            VALUES (?,?,?,'001','12',?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,[...raw(r),r.machine,r.order,r.item,r.date,r.R,r.D,r.B,r.Q,r.S,r.F,A,P,Q,A*P*Q]);
        }else if(source==='events'){
          // Stops and break are recorded before the run. Durations reconcile with the OEE row.
          let start=r.start;
          for(const e of [{hours:r.D-r.B,status:'DownTime',reason:r.reason},{hours:r.B,status:'DownTime',reason:'Break'},{hours:r.R,status:'Running',reason:null}]){
            const end=start+Math.round(e.hours*60);
            push(`INSERT INTO prod_fact_events(snapshot_id,raw_row_id,row_number,plant,cc_group,start_date,start_time,stop_time,start_hms,stop_hms,machine,order_num,item,elapsed_hours,units,status,downtime_reason,crosses_midnight)
              VALUES (?,?,?,'12','FLM',?,?,?,?,?,?,?,?,?,?,?,?,?)`,[...raw({...r,...e,start,end}),r.date,time(start),time(end),time(start),time(end),r.machine,r.order,r.item,e.hours,'Hours',e.status,e.reason,end>=1440?1:0]);
            start=end;
          }
        }else{
          push(`INSERT INTO prod_fact_rolls(snapshot_id,raw_row_id,row_number,mfg_plant,cost_center,machine,mfg_date,order_num,program,stock_item,roll_id,gross_qty,net_qty,ship_qty,uom,conv_to_yards)
            VALUES (?,?,?,'12','FLM',?,?,?,?,?,?,?,?,?,'YD',1)`,[...raw(r),r.machine,r.date,r.order,r.program,r.item,`${r.order}-ROLL`,r.Q,r.F,r.F]);
        }
      }
    }
  }
  // Only the isolated fixture has these hypothetical targets; real settings are untouched.
  push(`INSERT INTO oee_settings(scope_type,scope_key,effective_from,oee_target,availability_target,performance_target,quality_target,note)
    VALUES ('process','FLM',?,.85*.95*.98,.85,.95,.98,'Synthetic preview targets — not plant standards')`,[monthStartISO(runs[0]!.date)]);
  await db.transaction(statements);
}
