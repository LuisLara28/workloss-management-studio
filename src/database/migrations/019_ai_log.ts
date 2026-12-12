import type { Migration } from '../migrator';

const NOW = "(strftime('%Y-%m-%dT%H:%M:%fZ','now'))";

/**
 * Version 19: AI Coach request log (specification section 27), additive.
 *
 * One row per request the user sent (or that was blocked before sending): which provider and model, what was shared
 * (the exact text as sent, after redaction), the answer, token counts and estimated cost. It stays on this computer;
 * it is how the user audits what left the app and what it cost. No API keys are ever stored here.
 */
export const migration019: Migration = {
  version: 19,
  name: 'ai_log',
  up: `
CREATE TABLE ai_requests (
  id INTEGER PRIMARY KEY,
  at TEXT NOT NULL DEFAULT ${NOW},
  provider_id TEXT NOT NULL,
  provider_name TEXT NOT NULL,
  endpoint_host TEXT NOT NULL,
  external INTEGER NOT NULL CHECK (external IN (0, 1)),
  model TEXT NOT NULL,
  purpose TEXT NOT NULL,
  context TEXT NOT NULL,
  items INTEGER NOT NULL DEFAULT 0,
  redacted INTEGER NOT NULL DEFAULT 0 CHECK (redacted IN (0, 1)),
  prompt TEXT NOT NULL,
  prompt_sha256 TEXT NOT NULL,
  response TEXT,
  input_tokens INTEGER,
  output_tokens INTEGER,
  estimated INTEGER NOT NULL DEFAULT 1 CHECK (estimated IN (0, 1)),
  cost REAL NOT NULL DEFAULT 0 CHECK (cost >= 0),
  status TEXT NOT NULL CHECK (status IN ('ok', 'error', 'blocked')),
  error TEXT
);
CREATE INDEX ai_requests_at ON ai_requests(at);
`,
};
