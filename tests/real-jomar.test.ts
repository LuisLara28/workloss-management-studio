/**
 * Optional check with two consecutive real Jomar exports (not in the repository):
 *   WMS_JOMAR_A=".../Jomar_Defect_Details_2026-12-01.csv" WMS_JOMAR_B=".../Jomar_Defect_Details_2026-12-02.csv" npm test
 * Reproduces what 1.0.0 stored (changed rows added next to the old ones) and checks that importing the newer export
 * with the snapshot logic leaves exactly the rows of the newer export for the days it fully covers.
 */
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { describe, expect, it } from 'vitest';
import { executeImport, type DefectPlan } from '@/repositories/import.repo';
import { buildPlan, readTable, stageFile } from '@/services/import/pipeline';
import { autoMap, DEFAULT_OPTIONS } from '@/services/import/profiles';
import { freshDb } from './helpers/setup';
import type { NodeAdapter } from './helpers/node-adapter';

const A = process.env.WMS_JOMAR_A;
const B = process.env.WMS_JOMAR_B;

async function plan(db: NodeAdapter, path: string) {
  const file = await stageFile(basename(path).replace(/^[0-9a-f]{8}-/, ''), new Uint8Array(readFileSync(path)));
  const table = readTable(file, null);
  return { table, plan: (await buildPlan(db, { file, table, kind: 'defect_detail', mapping: autoMap('defect_detail', table.headers), options: DEFAULT_OPTIONS, dataSourceId: null })) as DefectPlan };
}

describe.skipIf(!A || !B)('real Jomar exports', () => {
  it('cleans the duplicates 1.0.0 stored and matches the newer export', { timeout: 300_000 }, async () => {
    const db = await freshDb();
    // Orders for every order number in both exports, so every defect row can be linked.
    const first = await plan(db, A!);
    const second = await plan(db, B!);
    const orders = new Set([...first.table.rows, ...second.table.rows].map((r) => String(r.OrderNum ?? '').trim()).filter(Boolean));
    await db.executeBatch("INSERT INTO machines (id, code, name, in_analysis) VALUES (1, 'SLF01', 'Flame 1', 1); INSERT INTO programs (id, code) VALUES (1, 'PRG');");
    const list = [...orders];
    for (let i = 0; i < list.length; i += 400) {
      const part = list.slice(i, i + 400);
      await db.execute(
        `INSERT INTO production_orders (order_number, program_id, machine_id, production_date) VALUES ${part.map(() => "(?, 1, 1, '2026-11-15')").join(', ')}`,
        part,
      );
    }

    const count = async () => Number((await db.select<{ n: number }>('SELECT COUNT(*) AS n FROM defect_records'))[0]!.n);
    const t0 = performance.now();
    await executeImport(db, (await plan(db, A!)).plan);
    const msA = performance.now() - t0;
    const afterA = await count();

    // 1.0.0 behaviour: B's rows with new content were added next to the stored ones; nothing was removed.
    const legacy = (await plan(db, B!)).plan;
    await executeImport(db, { ...legacy, removeIds: [], replaceDays: [], stats: { ...legacy.stats, removedRows: 0, replacedDays: 0 } });
    await db.execute('DELETE FROM defect_snapshot_days');
    const legacyRows = await count();

    // 1.0.1 on that state: B again, as a snapshot.
    const t1 = performance.now();
    const fix = (await plan(db, B!)).plan;
    await executeImport(db, fix);
    const msB = performance.now() - t1;
    const fixedRows = await count();

    // Every replaced day holds exactly B's rows of that day.
    const perDayB = new Map<string, number>();
    for (const r of second.table.rows) {
      if (Number(String(r.DefectCode ?? '').trim()) === 3) continue; // defect code 3 is skipped by the source rules
      const d = String(r.DefectDate ?? '').slice(0, 10);
      perDayB.set(d, (perDayB.get(d) ?? 0) + 1);
    }
    const stored = new Map(
      (await db.select<{ d: string; n: number }>('SELECT defect_date AS d, COUNT(*) AS n FROM defect_records GROUP BY defect_date')).map((r) => [r.d, Number(r.n)]),
    );
    const mismatched = fix.replaceDays.map((d) => d.date).filter((d) => (stored.get(d) ?? 0) !== (perDayB.get(d) ?? 0));
    expect(mismatched).toEqual([]);
    const again = (await plan(db, B!)).plan;
    expect(again.stats).toMatchObject({ newRows: 0, removedRows: 0 });

    console.log(
      JSON.stringify(
        {
          rowsA: first.table.rows.length,
          rowsB: second.table.rows.length,
          storedAfterA: afterA,
          storedLike100: legacyRows,
          storedAfterSnapshot: fixedRows,
          removedByB: fix.stats.removedRows,
          addedByB: fix.stats.newRows,
          replacedDays: fix.stats.replacedDays,
          keptDays: fix.stats.keptDays,
          importMsA: Math.round(msA),
          importMsB: Math.round(msB),
        },
        null,
        2,
      ),
    );
  });
});
