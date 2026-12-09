import { describe,it,expect } from 'vitest';
import { compare, readExcel, readExcelInput, coverageWarnings, totals, type AuditRow } from '@/features/reconciliation/compare';
const header='ReportDate\tRunDate\tMachine\tProcessing Order\tFinished Goods Cost\tNet Workloss $\tPre-Lam Alloc $\tUnexplained Cost';
const row='12/4/2026\t12/2/2026\tSLF01\t0012\t1,000.00\t-25.50\t50\t(5.00)';
const parse=(s:string)=>readExcel(s,'2026-11-05','2026-12-02');
describe('financial reconciliation',()=>{
 it('preserves negative costs, adjusted Pre-Lam and leading zero PO',()=>{const [a]=parse(header+'\n'+row);expect(a).toMatchObject({order:'0012',fgc:1000,net:-25.5,preLam:50,unexplained:-5});});
 it('refuses duplicate rows and snapshots',()=>{expect(()=>parse([header,row,row].join('\n'))).toThrow(/repeated/);expect(()=>parse([header,row,row.replace('12/4/2026','12/3/2026')].join('\n'))).toThrow(/Multiple ReportDates/);});
 it('aggregates distinct rows without double adjusting Pre-Lam',()=>{const a=parse([header,row,row.replace('1,000.00','2,000.00')].join('\n'));expect(a).toHaveLength(1);expect(totals(a)).toEqual({fgc:3000,net:-51,preLam:100,unexplained:-10});});
 it('distinguishes matched, differing, missing and snapshot rows',()=>{const [e]=parse(header+'\n'+row) as [AuditRow];expect(compare([e],[{...e,net:-25.49}])[0]?.status).toBe('Match');expect(compare([e],[{...e,net:-25.48}])[0]?.status).toBe('Cost difference');expect(compare([e],[])[0]?.status).toBe('Excel only');expect(compare([],[e])[0]?.status).toBe('Studio only');expect(compare([e],[{...e,reportDates:['2026-12-03']}])[0]?.status).toBe('Snapshot review');});
 it('rejects blank amounts and invalid dates',()=>{expect(()=>parse(header+'\n'+row.replace('(5.00)',''))).toThrow(/amount/);expect(()=>parse(header+'\n'+row.replace('12/2/2026','11/31/2026'))).toThrow(/calendar date/);});
});

describe('coverage and direct file input',()=>{
 it('accepts quoted CSV and Markdown without losing signs or leading zeros',()=>{
  const csv=header.replace(/\t/g,',')+'\n'+row.split('\t').map(x=>'"'+x+'"').join(',');
  const md=[header.split('\t'),header.split('\t').map(()=> '---'),row.split('\t')].map(a=>'| '+a.join(' | ')+' |').join('\n');
  expect(parse(csv)).toEqual(parse(md));expect(parse(csv)).toEqual(parse(header+'\n'+row));
 });
 it('warns about 1000-row inputs, missing keys and expected count',()=>{
  const text=[header,...Array.from({length:1000},(_,i)=>row.replace('0012',String(i+10000)))].join('\n');
  const input=readExcelInput(text,'2026-11-05','2026-12-02');
  expect(input.sourceRows).toBe(1000);expect(coverageWarnings(input,compare(input.rows,[]),1100)).toHaveLength(3);
 });
});
