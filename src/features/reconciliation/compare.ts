// The Excel Program_PO_Workloss table already contains adjusted Pre-Lam.
// Reconciliation uses booked machine + RunDate + PO, not downstream attribution.
export const fields = ['fgc','net','preLam','unexplained'] as const;
export type Amounts = Record<typeof fields[number], number>;
export interface AuditRow extends Amounts {
  day: string; order: string; machine: string; reportDates: string[];
  rows: number; program: string; cls: string; included: boolean; listed: boolean; demo: boolean;
}
export type AuditStatus = 'Match' | 'Cost difference' | 'Excel only' | 'Studio only' | 'Snapshot review';
export interface Difference { key: string; excel?: AuditRow; studio?: AuditRow; delta: Amounts; status: AuditStatus }
export const empty = (): Amounts => ({fgc:0,net:0,preLam:0,unexplained:0});
export function totals(rows: readonly Amounts[]): Amounts {
  return rows.reduce((a,r)=>{for(const f of fields) a[f]+=r[f]; return a;},empty());
}
export const keyOf = (r: Pick<AuditRow,'day'|'order'|'machine'>) => JSON.stringify([r.day,r.order,r.machine]);
export function delta(a: Amounts|undefined,b: Amounts|undefined): Amounts {
  return {fgc:(a?.fgc??0)-(b?.fgc??0),net:(a?.net??0)-(b?.net??0),preLam:(a?.preLam??0)-(b?.preLam??0),unexplained:(a?.unexplained??0)-(b?.unexplained??0)};
}
export function isoDate(value:string):string {
  const v=value.trim(); const us=/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(v);
  const iso=us?`${us[3]}-${us[1]!.padStart(2,'0')}-${us[2]!.padStart(2,'0')}`:v;
  if(!/^\d{4}-\d{2}-\d{2}$/.test(iso)) throw new Error(`Invalid date '${v}'. Use MM/DD/YYYY or YYYY-MM-DD.`);
  const d=new Date(`${iso}T00:00:00Z`);
  if(!Number.isFinite(d.getTime())||d.toISOString().slice(0,10)!==iso) throw new Error(`Invalid calendar date '${v}'.`);
  return iso;
}
function amount(v:string):number {
  let x=v.trim(); if(/^\(.*\)$/.test(x)) x='-'+x.slice(1,-1); x=x.replace(/\$/g,'').trim();
  if(!/^[+-]?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(x)) throw new Error(`Invalid or blank amount '${v}'. Paste numeric US-format values (zero must be explicit).`);
  const n=Number(x.replace(/,/g,'')); if(!Number.isFinite(n)) throw new Error(`Invalid amount '${v}'.`); return n;
}
// Excel clipboard TSV with quoted cells and escaped quotes, including multiline descriptions.
export function parseTsv(text:string, delimiter = '\t'):string[][] {
  const result:string[][]=[]; let row:string[]=[]; let cell=''; let quoted=false;
  const s=text.replace(/^\uFEFF/,'').replace(/\r\n/g,'\n').replace(/\r/g,'\n');
  for(let i=0;i<s.length;i++){
    const c=s[i]!;
    if(c==='"'&&quoted){ if(s[i+1]==='"'){cell+='"'; i++;} else quoted=false; }
    else if(c==='"'&&!cell) quoted=true;
    else if(!quoted&&c===delimiter){row.push(cell);cell='';}
    else if(!quoted&&c==='\n'){row.push(cell);if(row.some(v=>v.trim()))result.push(row);row=[];cell='';}
    else cell+=c;
  }
  if(quoted)throw new Error('Unclosed quoted cell in Excel paste.');
  row.push(cell);if(row.some(v=>v.trim()))result.push(row);return result;
}
export function parseExcelInput(text:string):string[][] {
  const clean=text.replace(/^\uFEFF/,'').trimStart();
  if(clean.startsWith('|')) {
    const rows=clean.split(/\r?\n/).filter(x=>x.trim()).map((line,i)=>{
      if(!line.trim().startsWith('|')||!line.trim().endsWith('|'))throw new Error(`Invalid Markdown table line ${i+1}.`);
      return line.trim().slice(1,-1).split('|').map(v=>v.trim());
    });
    if(!rows[1]?.every(v=>/^:?-{3,}:?$/.test(v)))throw new Error('Invalid Markdown table separator.');
    return [rows[0]!,...rows.slice(2)];
  }
  const first=clean.split(/\r?\n/,1)[0]??'';
  return parseTsv(text,first.includes('\t')?'\t':first.includes(';')&&!first.includes(',')?';':',');
}
export interface ExcelInput { rows:AuditRow[]; sourceRows:number; inRangeRows:number; firstDay:string; lastDay:string }
export function readExcelInput(text:string,from:string,to:string):ExcelInput {
  const [header,...body]=parseExcelInput(text); if(!header||!body.length)throw new Error('Paste the Program_PO_Workloss header and data rows.');
  const h=header.map(x=>x.trim().toLowerCase());
  const col=(name:string)=>{const i=h.indexOf(name.toLowerCase());if(i<0)throw new Error(`Missing column: ${name}`);if(h.lastIndexOf(name.toLowerCase())!==i)throw new Error(`Duplicate column: ${name}`);return i;};
  const day=col('RunDate'),order=col('Processing Order'),machine=col('Machine'),report=col('ReportDate'),fgc=col('Finished Goods Cost'),net=col('Net Workloss $'),pre=col('Pre-Lam Alloc $'),un=col('Unexplained Cost');
  const program=h.indexOf('pps - program'),cls=h.indexOf('class');
  const map=new Map<string,AuditRow>(); const seen=new Set<string>();
  let inRangeRows=0; const days:string[]=[];
  body.forEach((r,i)=>{
    try {
      if(r.length!==h.length)throw new Error('Column count differs from header.');
      const d=isoDate(r[day]!); days.push(d); if(d<from||d>to)return; inRangeRows++;
      const po=r[order]!.trim(); if(!po||/e[+-]?\d+$/i.test(po))throw new Error('PO missing or in scientific notation; format the PO as text.');
      const reportDate=isoDate(r[report]!);
      const x:AuditRow={day:d,order:po,machine:r[machine]!.trim().toUpperCase()||'UNKNOWN',reportDates:[reportDate],rows:1,program:r[program]?.trim()??'',cls:r[cls]?.trim()??'',included:true,listed:true,demo:false,fgc:amount(r[fgc]!),net:amount(r[net]!),preLam:amount(r[pre]!),unexplained:amount(r[un]!)};
      const fingerprint=JSON.stringify(r); if(seen.has(fingerprint))throw new Error('Identical Excel row repeated. Remove duplicate rows before comparison.');seen.add(fingerprint);
      const k=keyOf(x); const old=map.get(k);
      if(old){if(old.reportDates[0]!==reportDate)throw new Error(`Multiple ReportDates for PO ${po}; use one latest snapshot, not cumulative snapshots.`);for(const f of fields)old[f]+=x[f];old.rows++;if(old.program!==x.program)old.program='Multiple';if(old.cls!==x.cls)old.cls='Multiple';}
      else map.set(k,x);
    }catch(e){throw new Error(`Excel row ${i+2}: ${e instanceof Error?e.message:String(e)}`);}
  });
  if(!map.size)throw new Error('No Excel rows in selected RunDate range.'); days.sort(); return {rows:[...map.values()],sourceRows:body.length,inRangeRows,firstDay:days[0]!,lastDay:days[days.length-1]!};
}
export function readExcel(text:string,from:string,to:string):AuditRow[]{return readExcelInput(text,from,to).rows;}
export function coverageWarnings(input:ExcelInput, differences:Difference[], expected?:number):string[]{
  const warnings:string[]=[];
  if(input.sourceRows===1000)warnings.push('Exactly 1,000 source rows: possible copy/export limit. Confirm the full Excel row count.');
  if(expected!==undefined&&input.sourceRows!==expected)warnings.push(`Expected ${expected} source rows, received ${input.sourceRows}.`);
  if(input.inRangeRows!==input.sourceRows)warnings.push(`${input.sourceRows-input.inRangeRows} rows outside the selected RunDate range.`);
  const onlyExcel=differences.filter(d=>d.status==='Excel only').length,onlyStudio=differences.filter(d=>d.status==='Studio only').length;
  if(onlyExcel||onlyStudio)warnings.push(`Unmatched keys: ${onlyExcel} Excel only, ${onlyStudio} Studio only. Do not certify coverage.`);
  return warnings;
}
export function compare(excel:AuditRow[],studio:AuditRow[],tolerance=0.01):Difference[]{
  const e=new Map(excel.map(r=>[keyOf(r),r])),s=new Map(studio.map(r=>[keyOf(r),r]));
  return [...new Set([...e.keys(),...s.keys()])].map(key=>{
    const a=e.get(key),b=s.get(key),d=delta(b,a);
    const status:AuditStatus=!a?'Studio only':!b?'Excel only':fields.some(f=>Math.abs(d[f])>tolerance+1e-9)?'Cost difference':a.reportDates.join('|')!==b.reportDates.join('|')?'Snapshot review':'Match';
    return {key,excel:a,studio:b,delta:d,status};
  }).sort((a,b)=>Number(a.status==='Match')-Number(b.status==='Match')||Math.max(...fields.map(f=>Math.abs(b.delta[f])))-Math.max(...fields.map(f=>Math.abs(a.delta[f])))||a.key.localeCompare(b.key));
}
