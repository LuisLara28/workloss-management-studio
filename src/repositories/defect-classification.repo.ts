import type { DbAdapter, Statement } from '@/database/adapter';
import { periodSums } from './workloss.repo';
import { CATEGORY_LABEL, DEFECT_CATEGORIES, defectKey, parseCategory, type DefectCategory } from '@/services/calc/defect-categories';
import type { WorklossFilter } from '@/types/filters';
import type { CalcConfig } from '@/validators/calc-config.schema';
import { defectCategorySql, defectKeySql, orderJoins, orderWhere } from './workloss-sql';

/** Where a defect's category comes from (see services/calc/defect-categories.ts). */
export type CategorySource = 'settings' | 'workbook' | 'previous_rules' | 'catalog' | 'catalog_rule' | 'none';

export const SOURCE_LABEL: Record<CategorySource, string> = {
  settings: 'Set in Settings',
  workbook: 'Master workbook',
  previous_rules: 'Earlier exclusion',
  catalog: 'Defect catalog',
  catalog_rule: 'Catalog rule EXCLUDE',
  none: 'Not classified',
};

export interface ClassifiedDefect {
  /** Normalized code: the key of the classification rule. */
  key: string;
  code: string;
  /** Null for a rule whose defect has no records yet. */
  defectId: number | null;
  category: DefectCategory;
  source: CategorySource;
  cost: number;
  records: number;
  orders: number;
  lastDate: string | null;
  isDemo: boolean;
}

/** Every defect with its category, cost and source, plus classification rules whose defect has no records yet. */
export async function listDefectClassification(db: DbAdapter): Promise<ClassifiedDefect[]> {
  const rows = await db.select<Record<string, unknown>>(
    `SELECT d.id, d.code, d.is_demo, ${defectCategorySql('d')} AS category,
            -- Settings first, then the rule for the code, then the one for the name. Written without ORDER BY: the SQLite
            -- bundled with the desktop app (3.50) rejects an outer column in the ORDER BY of a subquery of a grouped query.
            COALESCE(
              (SELECT 'settings' FROM defect_classification dc
                WHERE dc.source = 'settings' AND dc.defect_key IN (${defectKeySql('d.code')}, ${defectKeySql('d.name')}) LIMIT 1),
              (SELECT dc.source FROM defect_classification dc WHERE dc.defect_key = ${defectKeySql('d.code')}),
              (SELECT dc.source FROM defect_classification dc WHERE dc.defect_key = ${defectKeySql('d.name')})
            ) AS rule_source,
            d.category AS catalog_category, d.ranking_rule,
            COALESCE(SUM(dr.cost), 0) AS cost, COUNT(dr.id) AS records, COUNT(DISTINCT dr.production_order_id) AS orders,
            MAX(po.production_date) AS last_date
     FROM defects d
     LEFT JOIN defect_records dr ON dr.defect_id = d.id
     LEFT JOIN production_orders po ON po.id = dr.production_order_id
     GROUP BY d.id`,
  );
  const out: ClassifiedDefect[] = rows.map((r) => {
    const category = (r.category as DefectCategory) ?? 'unclassified';
    // Same order as defectCategorySql: Settings, imported catalog, initial classification.
    const source: CategorySource =
      r.rule_source === 'settings'
        ? 'settings'
        : parseCategory(r.catalog_category as string | null)
          ? 'catalog'
          : r.ranking_rule === 'exclude'
            ? 'catalog_rule'
            : r.rule_source
              ? (r.rule_source as CategorySource)
              : 'none';
    return {
      key: defectKey(String(r.code)),
      code: String(r.code),
      defectId: Number(r.id),
      category,
      source,
      cost: Number(r.cost ?? 0),
      records: Number(r.records ?? 0),
      orders: Number(r.orders ?? 0),
      lastDate: r.last_date ? String(r.last_date) : null,
      isDemo: Number(r.is_demo) === 1,
    };
  });
  const known = new Set(out.map((d) => d.key));
  const rules = await db.select<{ defect_key: string; category: DefectCategory; source: CategorySource }>(
    `SELECT dc.defect_key, dc.category, dc.source FROM defect_classification dc
     WHERE NOT EXISTS (SELECT 1 FROM defects d WHERE ${defectKeySql('d.name')} = dc.defect_key)
     ORDER BY dc.defect_key`,
  );
  for (const r of rules) {
    if (known.has(r.defect_key)) continue;
    out.push({ key: r.defect_key, code: r.defect_key, defectId: null, category: r.category, source: r.source, cost: 0, records: 0, orders: 0, lastDate: null, isDemo: false });
  }
  return out;
}

export interface ClassificationChange {
  key: string;
  category: DefectCategory;
}

/** Saves categories chosen in Settings (one rule per normalized code), with one audit entry listing every change. */
export function classificationStatements(changes: ClassificationChange[], previous: Map<string, DefectCategory>): Statement[] {
  const valid = changes.filter((c) => c.key && (DEFECT_CATEGORIES as readonly string[]).includes(c.category) && previous.get(c.key) !== c.category);
  if (!valid.length) return [];
  const s: Statement[] = valid.map((c) => ({
    sql: `INSERT INTO defect_classification (defect_key, category, source) VALUES (?, ?, 'settings')
          ON CONFLICT(defect_key) DO UPDATE SET category = excluded.category, source = 'settings',
            updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')`,
    params: [defectKey(c.key), c.category],
  }));
  const summary =
    valid.length === 1
      ? `Defect classification: ${valid[0]!.key} → ${CATEGORY_LABEL[valid[0]!.category]}`
      : `Defect classification: ${valid.length} defects changed`;
  s.push({
    sql: "INSERT INTO audit_logs (entity_type, entity_id, operation, summary, changes) VALUES ('defect_classification', NULL, 'update', ?, ?)",
    params: [summary, JSON.stringify(valid.map((c) => ({ defect: c.key, from: previous.get(c.key) ?? 'unclassified', to: c.category })))],
  });
  return s;
}

export async function saveDefectClassification(db: DbAdapter, changes: ClassificationChange[], previous: Map<string, DefectCategory>): Promise<number> {
  const s = classificationStatements(changes, previous);
  if (s.length) await db.transaction(s);
  return Math.max(0, s.length - 1);
}

export interface CategoryTotal {
  category: DefectCategory;
  /** Defect cost of the period (the unexplained cost of the Workloss records is added to Unexplained). */
  cost: number;
  defects: number;
}

/** Defect cost per category for the filters, so a category filter can show what each category holds. */
export async function defectCategoryTotals(db: DbAdapter, f: WorklossFilter, cfg: CalcConfig): Promise<CategoryTotal[]> {
  const w = orderWhere(f, cfg);
  const [rows, sums] = await Promise.all([
    db.select<{ category: DefectCategory; cost: number }>(
      `SELECT ${defectCategorySql('d')} AS category, SUM(dr.cost) AS cost
       FROM defect_records dr
       JOIN production_orders po ON po.id = dr.production_order_id
       ${orderJoins(cfg)}
       JOIN defects d ON d.id = dr.defect_id
       WHERE ${w.sql}
       GROUP BY d.id`,
      w.params,
    ),
    periodSums(db, f, cfg),
  ]);
  const totals = new Map<DefectCategory, CategoryTotal>(DEFECT_CATEGORIES.map((c) => [c, { category: c, cost: 0, defects: 0 }]));
  for (const r of rows) {
    const t = totals.get(r.category) ?? totals.get('unclassified')!;
    t.cost += Number(r.cost ?? 0);
    t.defects += 1;
  }
  totals.get('unexplained')!.cost += sums.unexplainedCost;
  return [...totals.values()];
}
