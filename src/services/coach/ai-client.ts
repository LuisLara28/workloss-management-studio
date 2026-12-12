import { invoke, isTauri } from '@tauri-apps/api/core';
import { z } from 'zod';
import type { DbAdapter } from '@/database/adapter';
import { getDb } from '@/database/client';
import { logAiRequest, monthSpend } from '@/repositories/ai-log.repo';
import { getRawSetting, setSetting } from '@/repositories/settings.repo';
import { todayISO } from '@/utils/dates';
import { AI_SETTING_KEY, AiSettingsSchema, DEFAULT_AI, SYSTEM_PROMPT, budgetCheck, costOf, endpointHost, estimateTokens, isLocalEndpoint, type AiProvider, type AiSettings } from './ai';

/** Requests go out only from the desktop app (Rust); the browser preview cannot reach a provider. */
export const aiAvailable = () => isTauri();

export async function loadAiSettings(): Promise<AiSettings> {
  const parsed = AiSettingsSchema.safeParse((await getRawSetting(await getDb(), AI_SETTING_KEY)) ?? {});
  return parsed.success ? parsed.data : DEFAULT_AI;
}
export async function saveAiSettings(s: AiSettings): Promise<void> {
  await setSetting(await getDb(), AI_SETTING_KEY, AiSettingsSchema.parse(s));
}

export const setProviderKey = (providerId: string, key: string) => invoke<void>('ai_key_set', { providerId, key });
export const clearProviderKey = (providerId: string) => invoke<void>('ai_key_clear', { providerId });
export const providerKeyStored = (providerId: string) => invoke<boolean>('ai_key_status', { providerId });

const ResponseSchema = z.object({ text: z.string(), inputTokens: z.number().nullable().optional(), outputTokens: z.number().nullable().optional(), model: z.string().nullable().optional() });

async function sha256(text: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export interface SendInput {
  settings: AiSettings;
  provider: AiProvider;
  purpose: string;
  context: string;
  items: number;
  redacted: boolean;
  /** The exact user message as reviewed (already redacted when redaction is on). */
  message: string;
}
export type SendResult = { ok: true; text: string; inputTokens: number; outputTokens: number; estimated: boolean; cost: number } | { ok: false; error: string };

/**
 * Sends a reviewed request and logs it, whatever happens. Checks again here (enabled, external allowed, monthly limit)
 * so no path can skip them; the Rust side checks the endpoint and key once more.
 */
export async function sendReviewed(x: SendInput, deps: { db?: DbAdapter; call?: (request: unknown) => Promise<unknown>; month?: string } = {}): Promise<SendResult> {
  const db = deps.db ?? (await getDb());
  const call = deps.call ?? ((request: unknown) => invoke<unknown>('ai_complete', { request }));
  const external = !isLocalEndpoint(x.provider.endpoint);
  const prompt = `${SYSTEM_PROMPT}\n\n---\n\n${x.message}`;
  const base = {
    providerId: x.provider.id, providerName: x.provider.name, endpointHost: endpointHost(x.provider.endpoint), external, model: x.provider.model,
    purpose: x.purpose, context: x.context, items: x.items, redacted: x.redacted, prompt, promptSha256: await sha256(prompt),
  };
  const block = async (error: string): Promise<SendResult> => {
    await logAiRequest(db, { ...base, response: null, inputTokens: null, outputTokens: null, estimated: true, cost: 0, status: 'blocked', error });
    return { ok: false, error };
  };
  if (!x.settings.enabled) return block('The AI assistant is off (Settings › AI Coach). Nothing was sent.');
  if (external && !x.settings.allowExternal) return block('External AI providers are off (Settings › AI Coach). Nothing was sent.');
  const promptTokens = estimateTokens(prompt);
  const spent = await monthSpend(db, deps.month ?? todayISO().slice(0, 7));
  const budget = budgetCheck(x.settings, x.provider, spent, promptTokens, x.settings.maxOutputTokens);
  if (!budget.ok) return block(budget.message!);
  try {
    const raw = await call({ providerId: x.provider.id, kind: x.provider.kind, endpoint: x.provider.endpoint, model: x.provider.model, system: SYSTEM_PROMPT, messages: [{ role: 'user', content: x.message }], maxTokens: x.settings.maxOutputTokens, allowExternal: x.settings.allowExternal });
    const r = ResponseSchema.parse(raw);
    const estimated = r.inputTokens == null || r.outputTokens == null;
    const inputTokens = r.inputTokens ?? promptTokens;
    const outputTokens = r.outputTokens ?? estimateTokens(r.text);
    const cost = costOf(x.provider, inputTokens, outputTokens);
    await logAiRequest(db, { ...base, response: r.text, inputTokens, outputTokens, estimated, cost, status: 'ok', error: null });
    return { ok: true, text: r.text, inputTokens, outputTokens, estimated, cost };
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    await logAiRequest(db, { ...base, response: null, inputTokens: null, outputTokens: null, estimated: true, cost: 0, status: 'error', error });
    return { ok: false, error };
  }
}
