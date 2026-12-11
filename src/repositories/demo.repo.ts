import type { DbAdapter, SqlValue, Statement } from '@/database/adapter';
import type { DemoDataset } from '@/services/demo/generator';
import { SETTING_KEYS } from '@/validators/settings.schema';

const CHUNK = 250;

function chunked<T>(items: T[], size = CHUNK): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** Multi-row INSERT where each row is a parenthesised tuple of SQL expressions with `?` params. */
function multiInsert<T>(head: string, tuple: string, rows: T[], params: (row: T) => SqlValue[]): Statement[] {
  return chunked(rows).map((chunk) => ({
    sql: `${head} VALUES ${chunk.map(() => tuple).join(',\n')}`,
    params: chunk.flatMap(params),
  }));
}

const ID = {
  program: '(SELECT id FROM programs WHERE code = ?)',
  machine: '(SELECT id FROM machines WHERE code = ?)',
  klass: '(SELECT id FROM workloss_classes WHERE code = ?)',
  defect: '(SELECT id FROM defects WHERE code = ?)',
  order: '(SELECT id FROM production_orders WHERE order_number = ?)',
  owner: '(SELECT id FROM owners WHERE name = ?)',
  department: '(SELECT id FROM departments WHERE name = ?)',
  subprogram: '(SELECT s.id FROM subprograms s JOIN programs p ON p.id = s.program_id WHERE p.code = ? AND s.code = ?)',
};

export async function hasDemoData(db: DbAdapter): Promise<boolean> {
  const rows = await db.select<{ n: number }>(
    `SELECT (SELECT COUNT(*) FROM production_orders WHERE is_demo = 1)
          + (SELECT COUNT(*) FROM investigations WHERE is_demo = 1)
          + (SELECT COUNT(*) FROM projects WHERE is_demo = 1) AS n`,
  );
  return Number(rows[0]?.n ?? 0) > 0;
}

/** Builds every statement needed to load the dataset; executed as one transaction. */
export function buildDemoStatements(ds: DemoDataset): Statement[] {
  const s: Statement[] = [];
  const push = (sql: string, params: SqlValue[] = []) => s.push({ sql, params }) - 1;

  // Master data: existing rows (for example real machines with the same code) are reused as they are.
  s.push(...multiInsert('INSERT OR IGNORE INTO departments (name, is_demo)', '(?, 1)', ds.departments, (d) => [d]));
  s.push(...multiInsert('INSERT OR IGNORE INTO owners (name, department_id, is_demo)', `(?, ${ID.department}, 1)`, ds.owners, (o) => [o.name, o.department]));
  s.push(...multiInsert('INSERT OR IGNORE INTO machines (code, name, process_type, display_order, is_demo)', '(?, ?, ?, ?, 1)', [...ds.machines], (m) => [m.code, m.name, m.processType, m.displayOrder]));
  s.push(...multiInsert('INSERT OR IGNORE INTO workloss_classes (code, name, is_demo)', '(?, ?, 1)', [...ds.classes], (c) => [c.code, c.name]));
  s.push(...multiInsert('INSERT OR IGNORE INTO defects (code, name, category, ranking_rule, is_demo)', '(?, ?, ?, ?, 1)', ds.defects, (d) => [d.code, d.code, d.category, d.exclude ? 'exclude' : 'include']));
  s.push(...multiInsert('INSERT OR IGNORE INTO programs (code, name, customer, is_demo)', '(?, ?, ?, 1)', ds.programs, (p) => [p.code, p.name, p.customer]));
  const subprograms = ds.programs.flatMap((p) => p.subprograms.map((code) => ({ program: p.code, code })));
  s.push(...multiInsert('INSERT OR IGNORE INTO subprograms (program_id, code, name, is_demo)', `(${ID.program}, ?, ?, 1)`, subprograms, (x) => [x.program, x.code, `Flame setup ${x.code}`]));

  // Production facts.
  s.push(
    ...multiInsert(
      `INSERT INTO production_orders (order_number, stock_item, program_id, subprogram_id, machine_id, class_id, flame_setup,
         production_date, shift, shift_date, produced_qty, rejected_qty, unit, process_step, latest_report_date, is_demo)`,
      `(?, ?, ${ID.program}, ${ID.subprogram}, ${ID.machine}, ${ID.klass}, ?, ?, ?, ?, ?, ?, 'yd', ?, ?, 1)`,
      ds.orders,
      (o) => [o.orderNumber, o.stockItem, o.program, o.program, o.subprogram, o.machine, o.cls, o.subprogram, o.date, o.shift, o.date, o.produced, Math.round(o.rejected * 1000) / 1000, o.processStep, ds.anchorDate],
    ),
  );
  const links = ds.orders.filter((o) => o.upstream);
  s.push(...multiInsert('INSERT INTO order_links (upstream_order_id, downstream_order_id, source, is_demo)', `(${ID.order}, ${ID.order}, 'demo', 1)`, links, (o) => [o.upstream, o.orderNumber]));
  s.push(
    ...multiInsert(
      `INSERT INTO workloss_records (production_order_id, component, report_date, finished_goods_cost, net_workloss,
         pre_lam_alloc, unexplained_cost, unexplained_qty, is_demo)`,
      `(${ID.order}, ?, ?, ?, ?, ?, ?, ?, 1)`,
      ds.workloss,
      (w) => [w.order, w.component, ds.anchorDate, w.fgc, w.net, w.preLam, w.unexplainedCost, w.unexplainedQty],
    ),
  );
  s.push(
    ...multiInsert(
      'INSERT INTO defect_records (production_order_id, defect_id, defect_date, quantity, cost, source_row_hash, is_demo)',
      `(${ID.order}, ${ID.defect}, ?, ?, ?, ?, 1)`,
      ds.defectRecords,
      (d) => [d.order, d.defect, d.date, d.quantity, d.cost, d.hash],
    ),
  );

  // Default target only when the user has not set one.
  push(
    `INSERT INTO workloss_targets (scope_type, scope_id, period, target_rate, target_amount, is_demo)
     SELECT 'global', NULL, 'default', ?, ?, 1
     WHERE NOT EXISTS (SELECT 1 FROM workloss_targets WHERE scope_type = 'global' AND period = 'default')`,
    [ds.target.rate, ds.target.amount],
  );

  // Investigations (codes from the shared counter so they never collide with real ones).
  const invIndex = new Map<string, number>();
  for (const inv of ds.investigations) {
    const i = push(
      `INSERT INTO investigations (code, title, program_id, machine_id, defect_id, problem_description, financial_impact,
         recurrence, detection_date, owner_id, priority, status, root_cause, containment_action, corrective_action,
         preventive_action, validation_criteria, validation_results, due_date, closure_date, analysis, source_type, is_demo)
       VALUES ((SELECT printf('INV-%04d', value + 1) FROM id_counters WHERE name = 'investigation'),
         ?, ${ID.program}, ${ID.machine}, ${ID.defect}, ?, ?, ?, ?, ${ID.owner}, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
      [inv.title, inv.program, inv.machine, inv.defect, inv.problem, inv.impact, inv.recurrence, inv.detection, inv.owner,
        inv.priority, inv.status, inv.rootCause, inv.containment, inv.corrective, inv.preventive, inv.validationCriteria,
        inv.validationResults, inv.due, inv.closure, JSON.stringify(inv.analysis), inv.program ? 'program' : 'manual'],
    );
    invIndex.set(inv.ref, i);
    // Same starting step as migration 017 gives existing investigations: the step their status shows.
    push(`UPDATE investigations SET tbp_step = CASE status WHEN 'root_cause_identified' THEN 5 WHEN 'action_required' THEN 6 WHEN 'in_validation' THEN 7
            WHEN 'closed' THEN 8 WHEN 'under_investigation' THEN 2 ELSE 1 END WHERE id = ?`, [{ $insertId: i }]);
    push("UPDATE id_counters SET value = value + 1 WHERE name = 'investigation'");
    for (const order of inv.orders) {
      push(`INSERT OR IGNORE INTO investigation_orders (investigation_id, production_order_id) VALUES (?, ${ID.order})`, [{ $insertId: i }, order]);
    }
  }

  const projIndex = new Map<string, number>();
  for (const p of ds.projects) {
    const i = push(
      `INSERT INTO projects (code, name, description, objective, sponsor, owner_id, team, department_id, priority, status,
         methodology, phase, start_date, target_date, progress, baseline_value, target_value, actual_value, metric_unit,
         risks, lessons_learned, is_demo)
       VALUES ((SELECT printf('PRJ-%03d', value + 1) FROM id_counters WHERE name = 'project'),
         ?, ?, ?, ?, ${ID.owner}, ?, ${ID.department}, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
      [p.name, p.description, p.objective, p.sponsor, p.owner, JSON.stringify(p.team), p.department, p.priority, p.status,
        p.methodology, p.phase, p.start, p.target, p.progress, p.baseline, p.targetValue, p.actual, p.unit, p.risks, p.lessons],
    );
    projIndex.set(p.ref, i);
    push("UPDATE id_counters SET value = value + 1 WHERE name = 'project'");
    p.milestones.forEach((m, k) =>
      push(
        'INSERT INTO milestones (project_id, title, due_date, completed_date, status, sort_order, is_demo) VALUES (?, ?, ?, ?, ?, ?, 1)',
        [{ $insertId: i }, m.title, m.due, m.completed, m.status, k],
      ),
    );
    for (const sv of p.savings) {
      push(
        'INSERT INTO savings_entries (project_id, period, kind, amount, basis, verified_by, verified_date, is_demo) VALUES (?, ?, ?, ?, ?, ?, ?, 1)',
        [{ $insertId: i }, sv.period, sv.kind, sv.amount, sv.basis, sv.kind === 'verified' ? p.owner : null, sv.verifiedDate],
      );
    }
    for (const ref of p.investigations) {
      const inv = invIndex.get(ref);
      if (inv !== undefined) push('INSERT INTO project_investigations (project_id, investigation_id) VALUES (?, ?)', [{ $insertId: i }, { $insertId: inv }]);
    }
  }

  const actIndex = new Map<string, number>();
  ds.actions.forEach((a, k) => {
    const inv = a.investigation ? invIndex.get(a.investigation) : undefined;
    const proj = a.project ? projIndex.get(a.project) : undefined;
    const i = push(
      `INSERT INTO actions (code, title, description, investigation_id, project_id, program_id, machine_id, department_id, owner_id,
         priority, status, created_date, start_date, due_date, completion_date, progress, expected_result, verification_method,
         actual_result, requires_validation, effectiveness, board_order, is_demo)
       VALUES ((SELECT printf('ACT-%04d', value + 1) FROM id_counters WHERE name = 'action'),
         ?, ?, ?, ?, ${ID.program}, ${ID.machine}, ${ID.department}, ${ID.owner}, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, 1)`,
      [a.title, a.description || null, inv === undefined ? null : { $insertId: inv }, proj === undefined ? null : { $insertId: proj },
        a.program, a.machine, a.department, a.owner, a.priority, a.status, a.created, a.start, a.due, a.completion, a.progress,
        a.expected, a.verification, a.actual, a.effectiveness, k],
    );
    actIndex.set(a.ref, i);
    push("UPDATE id_counters SET value = value + 1 WHERE name = 'action'");
    a.subtasks.forEach((t, n) =>
      push('INSERT INTO action_subtasks (action_id, title, is_done, sort_order, is_demo) VALUES (?, ?, ?, ?, 1)', [{ $insertId: i }, t.title, t.done ? 1 : 0, n]),
    );
  });
  for (const a of ds.actions) {
    for (const dep of a.dependsOn) {
      const from = actIndex.get(a.ref);
      const to = actIndex.get(dep);
      if (from !== undefined && to !== undefined) {
        push('INSERT INTO action_dependencies (action_id, depends_on_action_id) VALUES (?, ?)', [{ $insertId: from }, { $insertId: to }]);
      }
    }
  }

  for (const c of ds.comments) {
    const idx = c.entity === 'investigation' ? invIndex.get(c.ref) : actIndex.get(c.ref);
    if (idx === undefined) continue;
    push('INSERT INTO comments (entity_type, entity_id, author, body, is_demo, created_at, updated_at) VALUES (?, ?, ?, ?, 1, ?, ?)', [
      c.entity, { $insertId: idx }, c.author, c.body, `${c.date}T15:00:00.000Z`, `${c.date}T15:00:00.000Z`,
    ]);
  }

  push(
    `INSERT INTO settings (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    [SETTING_KEYS.demoMeta, JSON.stringify({ seed: ds.seed, anchorDate: ds.anchorDate, generatedAt: new Date().toISOString(), orders: ds.orders.length })],
  );
  push("INSERT INTO audit_logs (entity_type, operation, summary, is_demo) VALUES ('system', 'demo', ?, 1)", [
    `Demo data loaded: ${ds.orders.length} orders from ${ds.firstDate} to ${ds.anchorDate}`,
  ]);
  return s;
}

export async function loadDemoData(db: DbAdapter, ds: DemoDataset): Promise<void> {
  if (await hasDemoData(db)) throw new Error('Demo data is already loaded. Remove it before loading it again.');
  await db.transaction(buildDemoStatements(ds));
}

/**
 * Removes every demo row. Master records that real data depends on are promoted to real
 * (is_demo = 0) first, so removing the demo never breaks or deletes user data.
 */
export async function removeDemoData(db: DbAdapter): Promise<void> {
  const promote = (table: string, refs: string) =>
    `UPDATE ${table} SET is_demo = 0 WHERE is_demo = 1 AND id IN (${refs})`;
  const statements: Statement[] = [
    { sql: promote('programs', 'SELECT program_id FROM production_orders WHERE is_demo = 0 UNION SELECT program_id FROM investigations WHERE is_demo = 0 UNION SELECT program_id FROM actions WHERE is_demo = 0') },
    { sql: promote('subprograms', 'SELECT subprogram_id FROM production_orders WHERE is_demo = 0 UNION SELECT subprogram_id FROM investigations WHERE is_demo = 0') },
    { sql: "UPDATE programs SET is_demo = 0 WHERE is_demo = 1 AND id IN (SELECT program_id FROM subprograms WHERE is_demo = 0)" },
    { sql: promote('machines', 'SELECT machine_id FROM production_orders WHERE is_demo = 0 UNION SELECT machine_id FROM investigations WHERE is_demo = 0 UNION SELECT machine_id FROM actions WHERE is_demo = 0') },
    { sql: promote('workloss_classes', 'SELECT class_id FROM production_orders WHERE is_demo = 0') },
    { sql: promote('defects', 'SELECT defect_id FROM defect_records WHERE is_demo = 0 UNION SELECT defect_id FROM investigations WHERE is_demo = 0') },
    { sql: promote('owners', 'SELECT owner_id FROM investigations WHERE is_demo = 0 UNION SELECT owner_id FROM actions WHERE is_demo = 0 UNION SELECT owner_id FROM projects WHERE is_demo = 0') },
    { sql: promote('departments', 'SELECT department_id FROM owners WHERE is_demo = 0 UNION SELECT department_id FROM actions WHERE is_demo = 0 UNION SELECT department_id FROM projects WHERE is_demo = 0') },
    { sql: 'DELETE FROM comments WHERE is_demo = 1' },
    { sql: 'DELETE FROM attachments WHERE is_demo = 1' },
    { sql: 'DELETE FROM actions WHERE is_demo = 1' },
    { sql: 'DELETE FROM projects WHERE is_demo = 1' },
    { sql: 'DELETE FROM investigations WHERE is_demo = 1' },
    { sql: 'DELETE FROM production_orders WHERE is_demo = 1' },
    { sql: 'DELETE FROM workloss_targets WHERE is_demo = 1' },
    { sql: 'DELETE FROM subprograms WHERE is_demo = 1' },
    { sql: 'DELETE FROM programs WHERE is_demo = 1' },
    { sql: 'DELETE FROM defects WHERE is_demo = 1' },
    { sql: 'DELETE FROM workloss_classes WHERE is_demo = 1' },
    { sql: 'DELETE FROM machines WHERE is_demo = 1' },
    { sql: 'DELETE FROM owners WHERE is_demo = 1' },
    { sql: 'DELETE FROM departments WHERE is_demo = 1' },
    { sql: 'DELETE FROM import_batches WHERE is_demo = 1' },
    { sql: 'DELETE FROM audit_logs WHERE is_demo = 1' },
    { sql: 'DELETE FROM settings WHERE key = ?', params: [SETTING_KEYS.demoMeta] },
    { sql: "INSERT INTO audit_logs (entity_type, operation, summary) VALUES ('system', 'demo', 'Demo data removed')" },
  ];
  await db.transaction(statements);
}
