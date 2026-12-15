import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
describe('refined premium hero motifs', () => {
  it.each(['obsidian','aurora'])('%s is a layered, local and lightweight vector mask', style => {
    const svg = read(`public/hero-surfaces/${style}.svg`);
    expect(svg).toContain('viewBox="0 0 1000 500"');
    expect(svg).toContain('mask="url(#field-mask)"');
    expect((svg.match(/<path /g) ?? []).length).toBeGreaterThan(40);
    expect(svg.length).toBeLessThan(45000);
    expect(svg).not.toMatch(/<(script|image|foreignObject|animate|filter)\b|\bhref\s*=|url\(https?:/i);
  });
  it('uses theme-aware motif lighting and preserves the original Frosted path', () => {
    const css = read('src/features/overview/premium-overview.css');
    expect(css).toContain("html[data-style='obsidian'] .premium-hero::before");
    expect(css).toContain("html[data-style='aurora'] .premium-hero::before");
    expect(css).toContain("background:url('/frosted-weave.svg') center / cover no-repeat");
    expect(css).toContain("html[data-style='frosted'][data-theme='light'] .premium-hero::before{opacity:.38}");
  });
});
