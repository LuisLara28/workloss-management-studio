import type { Migration } from '../migrator';

const NOW = "(strftime('%Y-%m-%dT%H:%M:%fZ','now'))";
const DEMO = 'is_demo INTEGER NOT NULL DEFAULT 0 CHECK (is_demo IN (0,1))';
const ACTIVE = 'is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1))';
const STAMPS = `created_at TEXT NOT NULL DEFAULT ${NOW},
  updated_at TEXT NOT NULL DEFAULT ${NOW}`;
const DATE_CHECK = (col: string) =>
  `CHECK (${col} IS NULL OR ${col} GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]')`;

const cleanupTrigger = (table: string, entity: string) => `
CREATE TRIGGER trg_${table}_cleanup AFTER DELETE ON ${table} BEGIN
  DELETE FROM comments WHERE entity_type = '${entity}' AND entity_id = OLD.id;
  DELETE FROM attachments WHERE entity_type = '${entity}' AND entity_id = OLD.id;
END;`;

/**
 * Version 1: the complete schema for every module. Later phases add features on top of it
 * without restructuring tables.
 */
export const migration001: Migration = {
  version: 1,
  name: 'initial_schema',
  up: `
CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT ${NOW}
);

CREATE TABLE id_counters (
  name TEXT PRIMARY KEY,
  value INTEGER NOT NULL DEFAULT 0 CHECK (value >= 0)
);

CREATE TABLE departments (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  ${ACTIVE},
  ${DEMO},
  ${STAMPS}
);

CREATE TABLE owners (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  email TEXT,
  department_id INTEGER REFERENCES departments(id) ON DELETE SET NULL,
  ${ACTIVE},
  ${DEMO},
  ${STAMPS}
);

CREATE TABLE priority_levels (
  code TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  rank INTEGER NOT NULL UNIQUE,
  ${ACTIVE}
);

CREATE TABLE machines (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL,
  process_type TEXT NOT NULL DEFAULT 'other' CHECK (process_type IN ('flame','bake','other')),
  display_order INTEGER NOT NULL DEFAULT 0,
  ${ACTIVE},
  ${DEMO},
  ${STAMPS}
);

CREATE TABLE workloss_classes (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT,
  description TEXT,
  ${DEMO},
  ${STAMPS}
);

CREATE TABLE programs (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT,
  customer TEXT,
  notes TEXT,
  ${ACTIVE},
  ${DEMO},
  ${STAMPS}
);

CREATE TABLE subprograms (
  id INTEGER PRIMARY KEY,
  program_id INTEGER NOT NULL REFERENCES programs(id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  name TEXT,
  ${DEMO},
  ${STAMPS},
  UNIQUE (program_id, code)
);

CREATE TABLE defects (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL,
  category TEXT,
  ranking_rule TEXT NOT NULL DEFAULT 'include' CHECK (ranking_rule IN ('include','exclude')),
  ${ACTIVE},
  ${DEMO},
  ${STAMPS}
);

CREATE TABLE data_sources (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  kind TEXT NOT NULL CHECK (kind IN ('workloss_detail','defect_detail','workbook_staging','generic')),
  file_pattern TEXT,
  column_mapping TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(column_mapping)),
  options TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(options)),
  ${ACTIVE},
  ${STAMPS}
);

CREATE TABLE import_batches (
  id INTEGER PRIMARY KEY,
  data_source_id INTEGER REFERENCES data_sources(id) ON DELETE SET NULL,
  kind TEXT NOT NULL,
  file_name TEXT NOT NULL,
  file_hash TEXT NOT NULL,
  file_size INTEGER,
  sheet_name TEXT,
  report_date TEXT ${DATE_CHECK('report_date')},
  status TEXT NOT NULL CHECK (status IN ('completed','failed','rolled_back')),
  rows_total INTEGER NOT NULL DEFAULT 0,
  rows_inserted INTEGER NOT NULL DEFAULT 0,
  rows_updated INTEGER NOT NULL DEFAULT 0,
  rows_skipped INTEGER NOT NULL DEFAULT 0,
  rows_failed INTEGER NOT NULL DEFAULT 0,
  column_mapping TEXT,
  notes TEXT,
  ${DEMO},
  imported_at TEXT NOT NULL DEFAULT ${NOW},
  rolled_back_at TEXT
);
CREATE INDEX idx_import_batches_hash ON import_batches(file_hash);

CREATE TABLE import_errors (
  id INTEGER PRIMARY KEY,
  import_batch_id INTEGER NOT NULL REFERENCES import_batches(id) ON DELETE CASCADE,
  row_number INTEGER,
  column_name TEXT,
  message TEXT NOT NULL,
  raw_value TEXT
);
CREATE INDEX idx_import_errors_batch ON import_errors(import_batch_id);

CREATE TABLE import_changes (
  id INTEGER PRIMARY KEY,
  import_batch_id INTEGER NOT NULL REFERENCES import_batches(id) ON DELETE CASCADE,
  table_name TEXT NOT NULL,
  record_id INTEGER NOT NULL,
  operation TEXT NOT NULL CHECK (operation IN ('insert','update')),
  previous_data TEXT CHECK (previous_data IS NULL OR json_valid(previous_data))
);
CREATE INDEX idx_import_changes_batch ON import_changes(import_batch_id);
CREATE INDEX idx_import_changes_record ON import_changes(table_name, record_id);

CREATE TABLE production_orders (
  id INTEGER PRIMARY KEY,
  order_number TEXT NOT NULL UNIQUE,
  stock_item TEXT,
  program_id INTEGER NOT NULL REFERENCES programs(id) ON DELETE RESTRICT,
  subprogram_id INTEGER REFERENCES subprograms(id) ON DELETE SET NULL,
  machine_id INTEGER NOT NULL REFERENCES machines(id) ON DELETE RESTRICT,
  class_id INTEGER REFERENCES workloss_classes(id) ON DELETE SET NULL,
  flame_setup TEXT,
  production_date TEXT NOT NULL ${DATE_CHECK('production_date')},
  run_datetime TEXT,
  shift TEXT,
  shift_date TEXT ${DATE_CHECK('shift_date')},
  produced_qty REAL NOT NULL DEFAULT 0,
  rejected_qty REAL NOT NULL DEFAULT 0,
  unit TEXT,
  process_step TEXT NOT NULL DEFAULT 'primary' CHECK (process_step IN ('primary','consecutive')),
  latest_report_date TEXT ${DATE_CHECK('latest_report_date')},
  import_batch_id INTEGER REFERENCES import_batches(id) ON DELETE SET NULL,
  ${DEMO},
  ${STAMPS}
);
CREATE INDEX idx_orders_date ON production_orders(production_date);
CREATE INDEX idx_orders_program_date ON production_orders(program_id, production_date);
CREATE INDEX idx_orders_machine_date ON production_orders(machine_id, production_date);
CREATE INDEX idx_orders_class ON production_orders(class_id);

CREATE TABLE order_links (
  id INTEGER PRIMARY KEY,
  upstream_order_id INTEGER NOT NULL REFERENCES production_orders(id) ON DELETE CASCADE,
  downstream_order_id INTEGER NOT NULL UNIQUE REFERENCES production_orders(id) ON DELETE CASCADE,
  link_type TEXT NOT NULL DEFAULT 'consecutive_process',
  source TEXT,
  ${DEMO},
  created_at TEXT NOT NULL DEFAULT ${NOW},
  CHECK (upstream_order_id <> downstream_order_id)
);
CREATE INDEX idx_order_links_upstream ON order_links(upstream_order_id);

CREATE TABLE workloss_records (
  id INTEGER PRIMARY KEY,
  production_order_id INTEGER NOT NULL REFERENCES production_orders(id) ON DELETE CASCADE,
  component TEXT NOT NULL DEFAULT '',
  report_date TEXT ${DATE_CHECK('report_date')},
  finished_goods_cost REAL NOT NULL DEFAULT 0,
  net_workloss REAL NOT NULL DEFAULT 0,
  pre_lam_alloc REAL NOT NULL DEFAULT 0,
  unexplained_cost REAL NOT NULL DEFAULT 0,
  unexplained_qty REAL NOT NULL DEFAULT 0,
  source_row_hash TEXT,
  source_row_number INTEGER,
  raw_data TEXT CHECK (raw_data IS NULL OR json_valid(raw_data)),
  import_batch_id INTEGER REFERENCES import_batches(id) ON DELETE SET NULL,
  ${DEMO},
  ${STAMPS},
  UNIQUE (production_order_id, component)
);
CREATE INDEX idx_workloss_records_batch ON workloss_records(import_batch_id);

CREATE TABLE defect_records (
  id INTEGER PRIMARY KEY,
  production_order_id INTEGER NOT NULL REFERENCES production_orders(id) ON DELETE CASCADE,
  defect_id INTEGER NOT NULL REFERENCES defects(id) ON DELETE RESTRICT,
  defect_date TEXT ${DATE_CHECK('defect_date')},
  quantity REAL NOT NULL DEFAULT 0,
  cost REAL NOT NULL DEFAULT 0,
  roll_id TEXT,
  source_row_hash TEXT UNIQUE,
  raw_data TEXT CHECK (raw_data IS NULL OR json_valid(raw_data)),
  import_batch_id INTEGER REFERENCES import_batches(id) ON DELETE SET NULL,
  ${DEMO},
  created_at TEXT NOT NULL DEFAULT ${NOW}
);
CREATE INDEX idx_defect_records_order ON defect_records(production_order_id);
CREATE INDEX idx_defect_records_defect ON defect_records(defect_id);
CREATE INDEX idx_defect_records_batch ON defect_records(import_batch_id);

CREATE TABLE workloss_targets (
  id INTEGER PRIMARY KEY,
  scope_type TEXT NOT NULL CHECK (scope_type IN ('global','machine','class','program')),
  scope_id INTEGER,
  period TEXT NOT NULL CHECK (period = 'default' OR period GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]'),
  target_rate REAL CHECK (target_rate IS NULL OR (target_rate >= 0 AND target_rate <= 1)),
  target_amount REAL CHECK (target_amount IS NULL OR target_amount >= 0),
  ${DEMO},
  ${STAMPS},
  CHECK ((scope_type = 'global') = (scope_id IS NULL)),
  CHECK (target_rate IS NOT NULL OR target_amount IS NOT NULL)
);
CREATE UNIQUE INDEX uq_workloss_targets_scope ON workloss_targets(scope_type, IFNULL(scope_id, 0), period);

CREATE TABLE investigations (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL CHECK (length(trim(title)) > 0),
  program_id INTEGER REFERENCES programs(id) ON DELETE SET NULL,
  subprogram_id INTEGER REFERENCES subprograms(id) ON DELETE SET NULL,
  machine_id INTEGER REFERENCES machines(id) ON DELETE SET NULL,
  defect_id INTEGER REFERENCES defects(id) ON DELETE SET NULL,
  problem_description TEXT,
  financial_impact REAL NOT NULL DEFAULT 0,
  recurrence TEXT NOT NULL DEFAULT 'unknown' CHECK (recurrence IN ('unknown','isolated','recurrent','chronic')),
  detection_date TEXT NOT NULL ${DATE_CHECK('detection_date')},
  owner_id INTEGER REFERENCES owners(id) ON DELETE SET NULL,
  priority TEXT NOT NULL DEFAULT 'medium' REFERENCES priority_levels(code) ON UPDATE CASCADE,
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','under_investigation','root_cause_identified','action_required','in_validation','closed','reopened')),
  root_cause TEXT,
  containment_action TEXT,
  corrective_action TEXT,
  preventive_action TEXT,
  validation_criteria TEXT,
  validation_results TEXT,
  due_date TEXT ${DATE_CHECK('due_date')},
  closure_date TEXT ${DATE_CHECK('closure_date')},
  analysis TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(analysis)),
  source_type TEXT NOT NULL DEFAULT 'manual' CHECK (source_type IN ('manual','program','defect','order')),
  ${DEMO},
  ${STAMPS},
  CHECK (status <> 'closed' OR closure_date IS NOT NULL)
);
CREATE INDEX idx_investigations_status ON investigations(status);
CREATE INDEX idx_investigations_program ON investigations(program_id);

CREATE TABLE investigation_orders (
  investigation_id INTEGER NOT NULL REFERENCES investigations(id) ON DELETE CASCADE,
  production_order_id INTEGER NOT NULL REFERENCES production_orders(id) ON DELETE CASCADE,
  PRIMARY KEY (investigation_id, production_order_id)
);

CREATE TABLE projects (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  description TEXT,
  objective TEXT,
  sponsor TEXT,
  owner_id INTEGER REFERENCES owners(id) ON DELETE SET NULL,
  team TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(team)),
  department_id INTEGER REFERENCES departments(id) ON DELETE SET NULL,
  priority TEXT NOT NULL DEFAULT 'medium' REFERENCES priority_levels(code) ON UPDATE CASCADE,
  status TEXT NOT NULL DEFAULT 'planned' CHECK (status IN ('idea','planned','in_progress','on_hold','completed','cancelled')),
  methodology TEXT NOT NULL DEFAULT 'pdca' CHECK (methodology IN ('pdca','dmaic','other')),
  phase TEXT,
  start_date TEXT ${DATE_CHECK('start_date')},
  target_date TEXT ${DATE_CHECK('target_date')},
  progress INTEGER NOT NULL DEFAULT 0 CHECK (progress BETWEEN 0 AND 100),
  baseline_value REAL,
  target_value REAL,
  actual_value REAL,
  metric_unit TEXT,
  risks TEXT,
  lessons_learned TEXT,
  ${DEMO},
  ${STAMPS},
  CHECK (start_date IS NULL OR target_date IS NULL OR target_date >= start_date)
);

CREATE TABLE project_investigations (
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  investigation_id INTEGER NOT NULL REFERENCES investigations(id) ON DELETE CASCADE,
  PRIMARY KEY (project_id, investigation_id)
);

CREATE TABLE milestones (
  id INTEGER PRIMARY KEY,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  due_date TEXT ${DATE_CHECK('due_date')},
  completed_date TEXT ${DATE_CHECK('completed_date')},
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','in_progress','done','missed')),
  sort_order INTEGER NOT NULL DEFAULT 0,
  ${DEMO},
  ${STAMPS},
  CHECK (status <> 'done' OR completed_date IS NOT NULL)
);
CREATE INDEX idx_milestones_project ON milestones(project_id);

CREATE TABLE savings_entries (
  id INTEGER PRIMARY KEY,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  period TEXT NOT NULL CHECK (period GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]'),
  kind TEXT NOT NULL CHECK (kind IN ('estimated','verified')),
  amount REAL NOT NULL CHECK (amount >= 0),
  basis TEXT,
  verified_by TEXT,
  verified_date TEXT ${DATE_CHECK('verified_date')},
  ${DEMO},
  ${STAMPS},
  UNIQUE (project_id, period, kind),
  CHECK (kind <> 'verified' OR verified_date IS NOT NULL)
);

CREATE TABLE actions (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL CHECK (length(trim(title)) > 0),
  description TEXT,
  investigation_id INTEGER REFERENCES investigations(id) ON DELETE SET NULL,
  project_id INTEGER REFERENCES projects(id) ON DELETE SET NULL,
  program_id INTEGER REFERENCES programs(id) ON DELETE SET NULL,
  machine_id INTEGER REFERENCES machines(id) ON DELETE SET NULL,
  department_id INTEGER REFERENCES departments(id) ON DELETE SET NULL,
  owner_id INTEGER REFERENCES owners(id) ON DELETE SET NULL,
  priority TEXT NOT NULL DEFAULT 'medium' REFERENCES priority_levels(code) ON UPDATE CASCADE,
  status TEXT NOT NULL DEFAULT 'backlog' CHECK (status IN ('backlog','pending','in_progress','blocked','in_validation','completed','cancelled')),
  created_date TEXT NOT NULL ${DATE_CHECK('created_date')},
  start_date TEXT ${DATE_CHECK('start_date')},
  due_date TEXT ${DATE_CHECK('due_date')},
  completion_date TEXT ${DATE_CHECK('completion_date')},
  progress INTEGER NOT NULL DEFAULT 0 CHECK (progress BETWEEN 0 AND 100),
  expected_result TEXT,
  verification_method TEXT,
  actual_result TEXT,
  evidence TEXT,
  requires_validation INTEGER NOT NULL DEFAULT 1 CHECK (requires_validation IN (0,1)),
  effectiveness TEXT NOT NULL DEFAULT 'pending' CHECK (effectiveness IN ('pending','effective','not_effective')),
  board_order REAL NOT NULL DEFAULT 0,
  reopened_count INTEGER NOT NULL DEFAULT 0 CHECK (reopened_count >= 0),
  ${DEMO},
  ${STAMPS},
  CHECK (status <> 'completed' OR completion_date IS NOT NULL),
  CHECK (status <> 'completed' OR requires_validation = 0
         OR (actual_result IS NOT NULL AND length(trim(actual_result)) > 0 AND effectiveness <> 'pending'))
);
CREATE INDEX idx_actions_status ON actions(status);
CREATE INDEX idx_actions_due ON actions(due_date);
CREATE INDEX idx_actions_investigation ON actions(investigation_id);
CREATE INDEX idx_actions_project ON actions(project_id);

CREATE TABLE action_subtasks (
  id INTEGER PRIMARY KEY,
  action_id INTEGER NOT NULL REFERENCES actions(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  is_done INTEGER NOT NULL DEFAULT 0 CHECK (is_done IN (0,1)),
  sort_order INTEGER NOT NULL DEFAULT 0,
  ${DEMO},
  created_at TEXT NOT NULL DEFAULT ${NOW}
);

CREATE TABLE action_dependencies (
  action_id INTEGER NOT NULL REFERENCES actions(id) ON DELETE CASCADE,
  depends_on_action_id INTEGER NOT NULL REFERENCES actions(id) ON DELETE CASCADE,
  PRIMARY KEY (action_id, depends_on_action_id),
  CHECK (action_id <> depends_on_action_id)
);

CREATE TABLE comments (
  id INTEGER PRIMARY KEY,
  entity_type TEXT NOT NULL CHECK (entity_type IN ('investigation','action','project','production_order')),
  entity_id INTEGER NOT NULL,
  author TEXT,
  body TEXT NOT NULL CHECK (length(trim(body)) > 0),
  ${DEMO},
  ${STAMPS}
);
CREATE INDEX idx_comments_entity ON comments(entity_type, entity_id);

CREATE TABLE attachments (
  id INTEGER PRIMARY KEY,
  entity_type TEXT NOT NULL CHECK (entity_type IN ('investigation','action','project','production_order')),
  entity_id INTEGER NOT NULL,
  file_name TEXT NOT NULL,
  stored_path TEXT NOT NULL UNIQUE,
  mime_type TEXT,
  size_bytes INTEGER NOT NULL DEFAULT 0,
  sha256 TEXT,
  ${DEMO},
  created_at TEXT NOT NULL DEFAULT ${NOW}
);
CREATE INDEX idx_attachments_entity ON attachments(entity_type, entity_id);

CREATE TABLE audit_logs (
  id INTEGER PRIMARY KEY,
  entity_type TEXT NOT NULL,
  entity_id INTEGER,
  operation TEXT NOT NULL CHECK (operation IN ('create','update','delete','status_change','reopen','import','rollback','backup','restore','demo')),
  summary TEXT,
  changes TEXT CHECK (changes IS NULL OR json_valid(changes)),
  actor TEXT,
  ${DEMO},
  created_at TEXT NOT NULL DEFAULT ${NOW}
);
CREATE INDEX idx_audit_entity ON audit_logs(entity_type, entity_id);

CREATE TABLE notification_reads (
  key TEXT PRIMARY KEY,
  read_at TEXT NOT NULL DEFAULT ${NOW}
);

${cleanupTrigger('investigations', 'investigation')}
${cleanupTrigger('actions', 'action')}
${cleanupTrigger('projects', 'project')}
${cleanupTrigger('production_orders', 'production_order')}

INSERT INTO priority_levels (code, label, rank) VALUES
  ('critical', 'Critical', 1),
  ('high', 'High', 2),
  ('medium', 'Medium', 3),
  ('low', 'Low', 4);

INSERT INTO id_counters (name, value) VALUES ('investigation', 0), ('action', 0), ('project', 0);
`,
};
