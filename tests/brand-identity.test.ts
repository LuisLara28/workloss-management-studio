import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BRAND, ENSO_PATH } from '@/app/brand';

const read = (path: string) => readFileSync(path, 'utf8');
describe('Omikora visible identity', () => {
  it('uses one Ensō geometry across the local vector assets', () => {
    for (const path of ['public/brand/omikora-app-icon.svg', 'public/brand/enso-dark.svg', 'public/brand/enso-light.svg', 'design/omikora-app-icon.svg']) {
      expect(read(path)).toContain(ENSO_PATH);
    }
    expect(read('public/brand/omikora-app-icon.svg')).toBe(read('design/omikora-app-icon.svg'));
  });
  it('uses the new identity for the browser first paint', () => {
    const html = read('index.html');
    expect(html).toContain(`<title>${BRAND.name} — ${BRAND.descriptor}</title>`);
    expect(html).toContain('/brand/omikora-app-icon.svg');
    expect(html).toContain('id="omikora-startup"');
  });
  it('retains the existing native install and data identity', () => {
    const config = JSON.parse(read('src-tauri/tauri.conf.json'));
    expect(config.identifier).toBe('com.workloss.studio');
    expect(config.productName).toBe('Workloss Management Studio');
    expect(config.app.windows[0].title).toBe(`${BRAND.name} — ${BRAND.descriptor}`);
    expect(JSON.parse(read('package.json')).name).toBe('workloss-management-studio');
  });
});
