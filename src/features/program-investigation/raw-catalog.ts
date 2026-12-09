import type { DbAdapter } from '@/database/adapter';
import { CATALOG_HEADERS, normalize, type Construction } from './catalog';

export interface RawConstructionRow {
  order_number: string; stock: string | null; nameplate: string | null; plm: string | null;
  description: string | null; setup: string | null; machine: string | null; date: string;
  raw_type: string | null; raw_item: string | null; raw_description: string | null;
}
export interface RawCatalog { rows: Construction[]; byOrder: Map<string, Construction[]>; sourceRows: number }
const clean = (v: unknown): string => String(v ?? '').trim();
const put = (s: Set<string>, v: unknown) => { const t = clean(v); if (t) s.add(t); };
const joined = (s: Set<string>) => [...s].sort((a,b)=>a.localeCompare(b)).join(' | ');
const materialTypes = ['VIN','FOA','FAB','NWVN','FLM'] as const;
interface Group { row: Construction; orders: Set<string>; descriptions: Set<string>; setups: Set<string>; machines: Set<string>; dates: Set<string>; materials: Set<string>[] }

/** Observed identities from retained source rows only; not a current BOM. */
export function buildRawCatalog(source: RawConstructionRow[]): RawCatalog {
  const groups = new Map<string, Group>();
  const orderGroups = new Map<string, Set<Group>>();
  for (const r of source) {
    const nameplate = clean(r.nameplate), plm = clean(r.plm), stock = clean(r.stock);
    if (!stock || (!nameplate && !plm)) continue;
    const key = JSON.stringify([normalize(nameplate),normalize(plm),normalize(stock)]);
    let g = groups.get(key);
    if (!g) {
      const row = Object.fromEntries(CATALOG_HEADERS.map(h=>[h,''])) as Construction;
      row[CATALOG_HEADERS[0]]=nameplate; row[CATALOG_HEADERS[1]]=plm; row['Stock Item']=stock;
      g={row,orders:new Set(),descriptions:new Set(),setups:new Set(),machines:new Set(),dates:new Set(),materials:Array.from({length:6},()=>new Set<string>())};
      groups.set(key,g);
    }
    put(g.orders,r.order_number); put(g.descriptions,r.description); put(g.setups,r.setup); put(g.machines,r.machine); put(g.dates,r.date);
    const type=normalize(r.raw_type), item=clean(r.raw_item), desc=clean(r.raw_description);
    const index=materialTypes.findIndex(t=>t===type);
    if(item || desc) put(g.materials[index<0?5:index]!,[index<0?type:'',item,desc].filter(Boolean).join(' · '));
    const order=clean(r.order_number);
    if(order){ const refs=orderGroups.get(order)??new Set<Group>(); refs.add(g); orderGroups.set(order,refs); }
  }
  for(const g of groups.values()){
    const dates=[...g.dates].sort();
    g.row['Product Description']=joined(g.descriptions); g.row['Flame Setups Observed']=joined(g.setups); g.row['Machines Observed']=joined(g.machines);
    g.row['First RunDate Observed']=dates[0]??''; g.row['Last RunDate Observed']=dates.at(-1)??''; g.row['Distinct Processing Orders']=String(g.orders.size);
    for(let i=0;i<6;i++) g.row[CATALOG_HEADERS[9+i]!]=joined(g.materials[i]!);
    g.row['Setup Data Status']=g.setups.size?'Observed':'Not recorded';
  }
  return {rows:[...groups.values()].map(g=>g.row),byOrder:new Map([...orderGroups].map(([order,refs])=>[order,[...refs].map(g=>g.row)])),sourceRows:source.length};
}

export async function loadRawCatalog(db: DbAdapter): Promise<RawCatalog> {
  // The original Cognos header names are distinct. Do not use po.program_id as a Nameplate.
  const source=await db.select<RawConstructionRow>(`SELECT po.order_number,
    COALESCE(NULLIF(TRIM(CAST(json_extract(wr.raw_data, '$."Stock Item"') AS TEXT)),''),po.stock_item) AS stock,
    CAST(json_extract(wr.raw_data, '$."Program"') AS TEXT) AS nameplate,
    CAST(json_extract(wr.raw_data, '$."PPS - Program"') AS TEXT) AS plm,
    CAST(json_extract(wr.raw_data, '$."Description"') AS TEXT) AS description,
    COALESCE(NULLIF(TRIM(CAST(json_extract(wr.raw_data, '$."FlameSetup"') AS TEXT)),''),po.flame_setup) AS setup,
    m.code AS machine, po.production_date AS date,
    CAST(json_extract(wr.raw_data, '$."Raw Type"') AS TEXT) AS raw_type,
    CAST(json_extract(wr.raw_data, '$."Raw Stock Item"') AS TEXT) AS raw_item,
    CAST(json_extract(wr.raw_data, '$."Raw Description"') AS TEXT) AS raw_description
    FROM workloss_records wr JOIN production_orders po ON po.id=wr.production_order_id
    JOIN machines m ON m.id=po.machine_id WHERE wr.raw_data IS NOT NULL AND json_valid(wr.raw_data)
    AND json_type(wr.raw_data, '$."Program"') IS NOT NULL AND json_type(wr.raw_data, '$."PPS - Program"') IS NOT NULL`);
  return buildRawCatalog(source);
}

/** A raw identity wins over imported metadata. Never allocate a PO to two different identities. */
export function rawOrderValues(byOrder: Map<string,Construction[]> | undefined, order: string, column: typeof CATALOG_HEADERS[0] | typeof CATALOG_HEADERS[1]): string[] | undefined {
  const rows=byOrder?.get(order);
  if(!rows?.length) return undefined;
  const values=[...new Map(rows.map(r=>[normalize(r[column]),r[column]])).values()];
  // Missing or contradictory observations are not filled from a different order.
  return values.length===1 && values[0] ? values : [];
}
