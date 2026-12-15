import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { contrast } from '@/services/reports/presentation/scene';

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const cases = [
  ['frosted', 'dark', '#213242'], ['frosted', 'light', '#edf2f6'],
  ['obsidian', 'dark', '#212529'], ['obsidian', 'light', '#f8f8f9'],
  ['aurora', 'dark', '#24463e'], ['aurora', 'light', '#eff8f3'],
] as const;
describe('refined Omikora theme palettes', () => {
  it.each(cases)('%s %s has distinct series with at least 3:1 contrast on surface-2', (style, mode, surface) => {
    const css = read(style === 'obsidian' ? 'src/styles/signature-themes.css' : 'src/styles/palettes.css');
    const selector = `[data-style='${style}'][data-theme='${mode}'] {`;
    const block = css.split(selector)[1]?.split('}')[0] ?? '';
    const token = (name: string) => block.match(new RegExp(`--${name}:\\s*(#[0-9a-f]{6});`, 'i'))?.[1] ?? '';
    const colors = Array.from({ length: 5 }, (_, i) => token(`series-${i+1}`));
    expect(new Set(colors).size).toBe(5);
    colors.forEach((color, i) => {
      expect(color).toMatch(/^#[0-9a-f]{6}$/i);
      expect(contrast(color, surface)).toBeGreaterThanOrEqual(3);
      expect(token(`viz-cat-${i+1}`)).toBe(color);
      expect(color).not.toBe(token('chart-over'));
    });
    expect(token('chart-line')).toBe(colors[1]);
    expect(token('viz-rate')).toBe(colors[1]);
    expect(token('viz-workloss')).toBe(colors[0]);
    expect(token('seq-6')).toBe(colors[0]);
    expect(token('viz-alert')).toBe(token('chart-over'));
  });
});
