import { z } from 'zod';
import { BASIS_INFO, type Basis, type Insight } from './model';

/**
 * AI Coach configuration and the text that would be sent (spec 27). Off by default. Nothing here touches the network:
 * the Rust command `ai_complete` sends a request only after the user reviewed this text and pressed Send. API keys are
 * not part of these settings; they live in the operating system's credential store.
 */
export const AI_SETTING_KEY = 'ai.settings';

export const AiProviderSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]{1,40}$/),
  name: z.string().trim().min(1).max(60),
  kind: z.enum(['openai', 'anthropic']),
  endpoint: z.string().trim().max(300),
  model: z.string().trim().max(120).default(''),
  /** USD per million tokens, entered by the user from the provider's price list; 0 for local models. */
  priceIn: z.number().min(0).max(1000).default(0),
  priceOut: z.number().min(0).max(1000).default(0),
});
export type AiProvider = z.infer<typeof AiProviderSchema>;

export const AiSettingsSchema = z.object({
  enabled: z.boolean().default(false),
  providers: z.array(AiProviderSchema).max(12).default([]),
  activeId: z.string().nullable().default(null),
  /** Providers outside this computer are refused until this is on. */
  allowExternal: z.boolean().default(false),
  /** Spending limit per calendar month (USD), checked before every request with the worst-case cost. */
  monthlyBudget: z.number().min(0).max(10000).default(5),
  maxOutputTokens: z.number().int().min(100).max(8000).default(1200),
  /** Replace program codes, people and order numbers with aliases before sending to an external provider. */
  redact: z.boolean().default(true),
});
export type AiSettings = z.infer<typeof AiSettingsSchema>;
export const DEFAULT_AI: AiSettings = AiSettingsSchema.parse({});

/** Starting points; the user checks the address, model and prices. */
export const PROVIDER_TEMPLATES: { label: string; provider: Omit<AiProvider, 'id'> }[] = [
  { label: 'Ollama (this computer)', provider: { name: 'Ollama', kind: 'openai', endpoint: 'http://localhost:11434/v1', model: '', priceIn: 0, priceOut: 0 } },
  { label: 'LM Studio (this computer)', provider: { name: 'LM Studio', kind: 'openai', endpoint: 'http://localhost:1234/v1', model: '', priceIn: 0, priceOut: 0 } },
  { label: 'Anthropic Claude', provider: { name: 'Claude', kind: 'anthropic', endpoint: 'https://api.anthropic.com', model: '', priceIn: 0, priceOut: 0 } },
  { label: 'OpenAI-compatible service', provider: { name: 'OpenAI-compatible', kind: 'openai', endpoint: 'https://', model: '', priceIn: 0, priceOut: 0 } },
];

export function endpointHost(url: string): string {
  const m = /^https?:\/\/(?:[^@/?#]*@)?(\[[^\]]+\]|[^:/?#]+)/i.exec(url.trim());
  return m ? m[1]!.replace(/^\[|\]$/g, '').toLowerCase() : '';
}
/** Same rule as the Rust side: only localhost, 127.0.0.1 and ::1 count as this computer. */
export function isLocalEndpoint(url: string): boolean {
  return ['localhost', '127.0.0.1', '::1'].includes(endpointHost(url));
}
export function endpointProblem(url: string): string | null {
  const host = endpointHost(url);
  if (!host) return 'Start with https:// (or http:// for a model on this computer).';
  if (/^http:\/\//i.test(url.trim()) && !isLocalEndpoint(url)) return 'Use https:// for providers outside this computer.';
  return null;
}

/** Rough token count (about four characters per token); used for the budget check and shown as an estimate. */
export const estimateTokens = (text: string) => Math.ceil(text.length / 4);
export function costOf(p: Pick<AiProvider, 'priceIn' | 'priceOut'>, inputTokens: number, outputTokens: number): number {
  return (inputTokens * p.priceIn + outputTokens * p.priceOut) / 1_000_000;
}

// What is shared ---------------------------------------------------------------------------------------------------

export interface ShareItem {
  id: string;
  group: string;
  label: string;
  basis: Basis;
  text: string;
  /** Selected when the dialog opens. */
  preset: boolean;
}

/** One finding as plain text, with the kind of each statement in brackets. */
export function insightText(i: Insight): string {
  const tag = (b: Basis) => `[${BASIS_INFO[b].short}]`;
  return [
    `${tag(i.basis)} ${i.title}`,
    i.summary,
    ...i.facts.map((f) => `- ${f.label}: ${f.value} ${tag(f.basis)}`),
    ...(i.questions ?? []).map((q) => `- Open question: ${q}`),
  ].join('\n');
}

export function insightItems(insights: readonly Insight[]): ShareItem[] {
  return insights.filter((i) => !i.draft).map((i) => ({ id: `insight:${i.id}`, group: 'Findings', label: i.title, basis: i.basis, text: insightText(i), preset: true }));
}

export const PURPOSES = {
  explain: { label: 'Explain these findings', scope: 'plant', ask: 'Explain what these findings mean together, which ones are worth acting on first and why, and what data would confirm or reject each explanation.' },
  opportunities: { label: 'Suggest investigation opportunities', scope: 'plant', ask: 'Suggest up to five investigation opportunities from these findings, each with the scope (program, machine, defect), why it matters, and the first data to check.' },
  executive: { label: 'Draft an executive summary', scope: 'plant', ask: 'Draft a short executive summary (at most 150 words) of the period from these findings, for plant management.' },
  review: { label: 'Review completeness', scope: 'investigation', ask: 'Review this investigation against Toyota Business Practices. List what is missing or weak, step by step, and the next three things the team should do.' },
  hypotheses: { label: 'Root-cause hypotheses and checks', scope: 'investigation', ask: 'Propose root-cause hypotheses consistent with the data, grouped by 6M category. For each, give the check or experiment that would confirm or reject it. Do not present any as confirmed.' },
  whys: { label: 'Help with the 5 Whys', scope: 'investigation', ask: 'For each why-chain, propose the next "why" questions and what evidence would answer them. Point out chains that jump to conclusions.' },
  ishikawa: { label: 'Help with the Ishikawa', scope: 'investigation', ask: 'Suggest candidate causes for an Ishikawa diagram (Man, Machine, Material, Method, Measurement, Environment) that fit the scope and the data, marking each as a hypothesis to test.' },
  statement: { label: 'Draft the problem statement', scope: 'investigation', ask: 'Draft a problem statement (what, where, when, how much, against which standard) in two or three sentences. Do not mention causes.' },
  countermeasures: { label: 'Draft countermeasures', scope: 'investigation', ask: 'For each verified root cause, draft a countermeasure with an expected result and how to verify it. For causes that are not verified, say what must be verified first.' },
  effectiveness: { label: 'Review effectiveness', scope: 'investigation', ask: 'Review whether the before/after comparison shows the countermeasures worked: matching scope, enough time, other explanations (mix, volume, season), side effects.' },
  a3: { label: 'Draft the A3 narrative', scope: 'investigation', ask: 'Draft the A3 narrative in short sections: background, current condition, goal, analysis, countermeasures, plan, follow-up. Keep verified and unverified items clearly apart.' },
} as const;
export type Purpose = keyof typeof PURPOSES;

/** Rules for the model; they make the answer keep the same distinctions as the app. */
export const SYSTEM_PROMPT = [
  'You are a manufacturing problem-solving coach for an automotive interior materials plant (lamination, flame bonding, cutting), working in the Toyota Business Practices / A3 method.',
  'Use only the data in the message. If something needed is missing, say what is missing instead of guessing numbers.',
  'Mark every statement with one of: [Observed] for data given as observed, [Calculated] for numbers given as calculated, [Association] for patterns, [Hypothesis] for anything you infer or suggest.',
  'Never state that a root cause is verified, never recommend closing or approving anything, and never invent figures. A cause is verified only when the data says the team verified it with a test result and a date.',
  'Identifiers such as PROGRAM-1, PERSON-2 or ORDER-3 are aliases; keep them exactly as written.',
  'Be concise and practical. Use short headings and bullet points. Answer in English.',
].join('\n');

export function buildUserMessage(purpose: Purpose, items: readonly ShareItem[], question: string): string {
  const groups = new Map<string, ShareItem[]>();
  for (const it of items) groups.set(it.group, [...(groups.get(it.group) ?? []), it]);
  const body = [...groups].map(([g, list]) => `## ${g}\n\n${list.map((i) => i.text).join('\n\n')}`).join('\n\n');
  const extra = question.trim() ? `\n\nAdditional question from the user: ${question.trim()}` : '';
  return `Task: ${PURPOSES[purpose].ask}${extra}\n\n# Shared data\n\n${body || '(nothing selected)'}`;
}

// Redaction --------------------------------------------------------------------------------------------------------

export interface RedactionTerm {
  kind: 'PROGRAM' | 'PERSON' | 'PLANT';
  value: string;
}

/**
 * Replaces identifiers with stable aliases (PROGRAM-1, PERSON-1, ORDER-1…) and puts them back in the answer.
 * Longest terms first, so "HM23-PACKAGE-TRAY" is not cut by "HM23". Order numbers (7+ digits) are found by pattern.
 */
export function makeRedactor(terms: readonly RedactionTerm[]) {
  const forward = new Map<string, string>();
  const counters: Record<string, number> = {};
  const alias = (kind: string, value: string) => {
    const key = `${kind}\u0000${value}`;
    let a = forward.get(key);
    if (!a) {
      counters[kind] = (counters[kind] ?? 0) + 1;
      a = `${kind}-${counters[kind]}`;
      forward.set(key, a);
    }
    return a;
  };
  const list = [...new Map(terms.filter((t) => t.value.trim().length >= 3).map((t) => [t.value.trim(), t])).values()].sort((a, b) => b.value.length - a.value.length);
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const back = new Map<string, string>();
  return {
    apply(text: string): string {
      let out = text;
      for (const t of list) {
        const re = new RegExp(`(?<![A-Za-z0-9])${esc(t.value.trim())}(?![A-Za-z0-9])`, 'g');
        out = out.replace(re, () => {
          const a = alias(t.kind, t.value.trim());
          back.set(a, t.value.trim());
          return a;
        });
      }
      return out.replace(/(?<![\d.,])\d{7,}(?![\d.,])/g, (m) => {
        const a = alias('ORDER', m);
        back.set(a, m);
        return a;
      });
    },
    restore(text: string): string {
      return text.replace(/\b(PROGRAM|PERSON|PLANT|ORDER)-(\d+)\b/g, (m) => back.get(m) ?? m);
    },
    get count() {
      return back.size;
    },
    aliases(): [string, string][] {
      return [...back];
    },
  };
}
export type Redactor = ReturnType<typeof makeRedactor>;

/** Worst-case check before sending: month spending so far plus this request at the full output limit. */
export function budgetCheck(s: Pick<AiSettings, 'monthlyBudget'>, p: Pick<AiProvider, 'priceIn' | 'priceOut'>, spent: number, promptTokens: number, maxOut: number): { ok: boolean; worst: number; message: string | null } {
  const worst = costOf(p, promptTokens, maxOut);
  if (worst === 0) return { ok: true, worst, message: null };
  if (spent + worst > s.monthlyBudget) {
    return { ok: false, worst, message: `This request could cost up to $${worst.toFixed(4)}; with $${spent.toFixed(4)} spent this month it would pass the $${s.monthlyBudget.toFixed(2)} monthly limit (Settings › AI Coach). Nothing was sent.` };
  }
  return { ok: true, worst, message: null };
}
