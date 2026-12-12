import { beforeAll, describe, expect, it } from 'vitest';
import type { NodeAdapter } from './helpers/node-adapter';
import { createAction } from '@/repositories/actions.repo';
import { clearAiLog, listAiRequests, logAiRequest, monthSpend } from '@/repositories/ai-log.repo';
import { createInvestigation } from '@/repositories/investigations.repo';
import { createCause, getCauseCategories, getTbp, getTbpHeader, listCauses, listWork, updateCause } from '@/repositories/tbp.repo';
import { AiSettingsSchema, budgetCheck, buildUserMessage, costOf, endpointHost, endpointProblem, isLocalEndpoint, makeRedactor, type AiProvider, type ShareItem } from '@/services/coach/ai';
import { investigationItems } from '@/services/coach/ai-items';
import { sendReviewed } from '@/services/coach/ai-client';
import { freshDb } from './helpers/setup';

let db: NodeAdapter;
beforeAll(async () => { db = await freshDb(); });

const local: AiProvider = { id: 'ollama', name: 'Ollama', kind: 'openai', endpoint: 'http://localhost:11434/v1', model: 'llama', priceIn: 0, priceOut: 0 };
const paid: AiProvider = { id: 'claude', name: 'Claude', kind: 'anthropic', endpoint: 'https://api.anthropic.com', model: 'm', priceIn: 3, priceOut: 15 };

describe('AI settings and addresses', () => {
  it('is off by default, with external providers off and redaction on', () => {
    const s = AiSettingsSchema.parse({});
    expect(s.enabled).toBe(false);
    expect(s.allowExternal).toBe(false);
    expect(s.redact).toBe(true);
  });
  it('treats only localhost, 127.0.0.1 and ::1 as this computer (same cases as the Rust side)', () => {
    expect(isLocalEndpoint('http://localhost:11434/v1')).toBe(true);
    expect(isLocalEndpoint('http://127.0.0.1:1234')).toBe(true);
    expect(isLocalEndpoint('http://[::1]:8080')).toBe(true);
    expect(isLocalEndpoint('http://localhost.evil.com/v1')).toBe(false);
    expect(isLocalEndpoint('https://user@localhost.evil.com')).toBe(false);
    expect(endpointHost('https://API.Anthropic.com/v1')).toBe('api.anthropic.com');
    expect(endpointProblem('http://api.example.com')).toContain('https');
    expect(endpointProblem('ftp://x')).not.toBeNull();
    expect(endpointProblem('https://api.example.com/v1')).toBeNull();
  });
});

describe('what is shared', () => {
  it('replaces programs, people, plant and order numbers with aliases and restores them', () => {
    const r = makeRedactor([
      { kind: 'PROGRAM', value: 'HM23' }, { kind: 'PROGRAM', value: 'HM23-PACKAGE-TRAY' }, { kind: 'PERSON', value: 'Ana López' }, { kind: 'PLANT', value: 'Silao plant 12' },
    ]);
    const out = r.apply('HM23-PACKAGE-TRAY and HM23 on order 10234567 at Silao plant 12, owner Ana López. Rate 2.70% of $12,345.67; HM230 stays.');
    expect(out).not.toMatch(/HM23-PACKAGE|Ana|Silao|10234567/);
    expect(out).toContain('$12,345.67');
    expect(out).toContain('HM230');
    expect(out).toMatch(/PROGRAM-1 and PROGRAM-2 on order ORDER-1 at PLANT-1, owner PERSON-1/);
    expect(r.restore('Check PROGRAM-1 first; ask PERSON-1. PROGRAM-9 is unknown.')).toBe('Check HM23-PACKAGE-TRAY first; ask Ana López. PROGRAM-9 is unknown.');
    expect(r.count).toBe(5);
  });

  it('builds the message from the selected items, grouped, with the task first', () => {
    const items: ShareItem[] = [
      { id: 'a', group: 'Findings', label: 'A', basis: 'calculated', text: '[Calculated] finding A', preset: true },
      { id: 'b', group: 'Scope', label: 'B', basis: 'observed', text: 'Period X', preset: true },
    ];
    const m = buildUserMessage('explain', items, '  why now? ');
    expect(m.startsWith('Task: Explain')).toBe(true);
    expect(m).toContain('## Findings');
    expect(m).toContain('Additional question from the user: why now?');
    expect(buildUserMessage('explain', [], '')).toContain('(nothing selected)');
  });

  it('labels only causes the team verified as verified, and shares no owners', async () => {
    const inv = (await createInvestigation(db, { title: 'Bubbles', problemDescription: null, programId: null, machineId: null, defectId: null, subprogramId: null, orderIds: [], financialImpact: 0, recurrence: 'unknown', detectionDate: '2026-11-20', dueDate: null, ownerName: 'Ana López', priority: 'medium', sourceType: 'manual' })).id;
    const a = await createCause(db, inv, { category: 'machine', text: 'Heater drift' });
    await createCause(db, inv, { category: 'material', text: 'Wet foam lot' });
    await updateCause(db, a, { category: 'machine', text: 'Heater drift', status: 'verified', testResult: 'Thermocouple read 12 °C low', verifiedDate: '2026-11-25', isRoot: true });
    await createAction(db, { title: 'Replace thermocouple', investigationId: inv, kind: 'countermeasure', tbpStep: 5, causeId: a, ownerName: 'Ana López' });
    const items = investigationItems({ header: (await getTbpHeader(db, inv))!, data: await getTbp(db, inv), causes: await listCauses(db, inv), work: await listWork(db, inv), evidence: [], categories: await getCauseCategories(db), baseline: null, today: '2026-11-30' });
    const causes = items.filter((i) => i.group === 'Causes');
    expect(causes.find((c) => c.text.includes('Heater'))!.basis).toBe('verified');
    expect(causes.find((c) => c.text.includes('Wet foam'))!.basis).toBe('observed');
    expect(causes.find((c) => c.text.includes('Wet foam'))!.text).toContain('not verified');
    expect(items.map((i) => i.text).join('\n')).not.toContain('Ana López');
  });
});

describe('cost limit and log', () => {
  it('computes cost from the entered prices and blocks a request that could pass the monthly limit', () => {
    expect(costOf(paid, 1_000_000, 0)).toBe(3);
    expect(costOf(local, 5_000, 5_000)).toBe(0);
    expect(budgetCheck({ monthlyBudget: 1 }, paid, 0.99, 1000, 1000).ok).toBe(false);
    expect(budgetCheck({ monthlyBudget: 1 }, paid, 0.5, 1000, 1000).ok).toBe(true);
    expect(budgetCheck({ monthlyBudget: 0 }, local, 10, 1e6, 1e6).ok).toBe(true);
  });

  it('logs sent, failed and blocked requests; spending counts only answered ones', async () => {
    await clearAiLog(db);
    const base = { providerId: 'claude', providerName: 'Claude', endpointHost: 'api.anthropic.com', external: true, model: 'm', purpose: 'p', context: 'c', items: 1, redacted: true, prompt: 'x', promptSha256: 'h', response: null, inputTokens: null, outputTokens: null, estimated: true, error: null };
    await logAiRequest(db, { ...base, cost: 0.25, status: 'ok' });
    await logAiRequest(db, { ...base, cost: 0, status: 'error', error: 'boom' });
    expect(await monthSpend(db, new Date().toISOString().slice(0, 7))).toBeCloseTo(0.25, 10);
    expect((await listAiRequests(db)).map((r) => r.status)).toEqual(['error', 'ok']);
  });
});

describe('sending', () => {
  const settings = AiSettingsSchema.parse({ enabled: true, providers: [local, paid], activeId: 'ollama', monthlyBudget: 1 });
  const month = new Date().toISOString().slice(0, 7);
  const input = { purpose: 'explain', context: 'plant', items: 2, redacted: false, message: 'Task: explain' };

  it('sends nothing when the assistant is off or external providers are not allowed, and logs why', async () => {
    await clearAiLog(db);
    let calls = 0;
    const call = async () => { calls++; return { text: 'x' }; };
    const off = await sendReviewed({ ...input, settings: { ...settings, enabled: false }, provider: local }, { db, call, month });
    const ext = await sendReviewed({ ...input, settings, provider: paid }, { db, call, month });
    expect(off.ok || ext.ok).toBe(false);
    expect(calls).toBe(0);
    expect((await listAiRequests(db)).every((r) => r.status === 'blocked')).toBe(true);
  });

  it('blocks an external request that could pass the monthly limit before calling the provider', async () => {
    await clearAiLog(db);
    let calls = 0;
    const r = await sendReviewed({ ...input, message: 'x'.repeat(400_000), settings: { ...settings, allowExternal: true, maxOutputTokens: 8000, monthlyBudget: 0.1 }, provider: paid }, { db, call: async () => { calls++; return { text: 'x' }; }, month });
    expect(r.ok).toBe(false);
    expect(calls).toBe(0);
    expect(r.ok ? '' : r.error).toContain('monthly limit');
  });

  it('sends the reviewed text with the fixed rules, records tokens and cost, and logs the exact prompt', async () => {
    await clearAiLog(db);
    let seen: Record<string, unknown> | null = null;
    const r = await sendReviewed({ ...input, settings: { ...settings, allowExternal: true }, provider: paid }, { db, month, call: async (req) => { seen = req as Record<string, unknown>; return { text: '[Hypothesis] check the heater', inputTokens: 1000, outputTokens: 200 }; } });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.cost).toBeCloseTo((1000 * 3 + 200 * 15) / 1e6, 12);
    expect(String((seen as unknown as { system: string }).system)).toContain('Never state that a root cause is verified');
    const [row] = await listAiRequests(db);
    expect(row!.status).toBe('ok');
    expect(row!.prompt).toContain('Task: explain');
    expect(row!.promptSha256).toMatch(/^[0-9a-f]{64}$/);
    expect(row!.estimated).toBe(false);
  });

  it('logs provider errors without cost', async () => {
    await clearAiLog(db);
    const r = await sendReviewed({ ...input, settings, provider: local }, { db, month, call: async () => { throw new Error('connection refused'); } });
    expect(r.ok).toBe(false);
    const [row] = await listAiRequests(db);
    expect(row!.status).toBe('error');
    expect(row!.cost).toBe(0);
  });
});
