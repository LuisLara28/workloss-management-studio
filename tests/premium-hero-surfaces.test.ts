import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { STYLES } from '@/features/appearance/appearance';
describe('premium hero surfaces', () => {
  it('assigns every registered style its own local motif', () => {
    const css=readFileSync(resolve('src/features/overview/premium-overview.css'),'utf8');
    const assets=STYLES.map(style=>style==='frosted'?'frosted-weave.svg':`hero-surfaces/${style}.svg`);
    expect(new Set(assets).size).toBe(STYLES.length);
    for (const [i,style] of STYLES.entries()) {
      const asset=assets[i]!;
      expect(css).toContain(`html[data-style='${style}'] .premium-hero`);
      expect(css).toContain(`url('/${asset}')`);
      expect(existsSync(resolve('public',asset))).toBe(true);
    }
    const content=assets.map(asset=>readFileSync(resolve('public',asset),'utf8'));
    expect(new Set(content).size).toBe(STYLES.length);
  });
});
