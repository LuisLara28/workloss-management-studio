import { describe, expect, it, vi } from 'vitest';
import { MIGRATIONS } from '@/database/migrations';
import { migrate } from '@/database/migrator';
import { defectCategoryTotals, listDefectClassification, saveDefectClassification } from '@/repositories/defect-classification.repo';
import { loadDemoData } from '@/repositories/demo.repo';
import { periodSums, topDefects } from '@/repositories/workloss.repo';
import { defectCategorySql, defectKeySql } from '@/repositories/workloss-sql';
import { DEFECT_CATEGORIES, defectKey, parseCategory } from '@/services/calc/defect-categories';
import { generateDemoDataset } from '@/services/demo/generator';
import { DEFAULT_CALC_CONFIG as cfg } from '@/validators/calc-config.schema';
import { freshDb } from './helpers/setup';
import { NodeAdapter } from './helpers/node-adapter';

const category = async (db: NodeAdapter, code: string) =>
  (await db.select<{ c: string }>(`SELECT ${defectCategorySql('d')} AS c FROM defects d WHERE d.code = ?`, [code]))[0]?.c;

describe('defect classification', () => {
  it('seeds the master workbook classification and the operational losses of the request', async () => {
    const db = await freshDb();
    try {
      const rules = new Map((await db.select<{ defect_key: string; category: string }>('SELECT defect_key, category FROM defect_classification')).map((r) => [r.defect_key, r.category]));
      for (const d of ['FOAM SEAM FLAG', 'PREV FLAG RUNNING FABRIC DEFEC', 'NOT PREV FLAGGED RUNNING DEFEC', 'SHAWMUT SPLICE FLAG', 'FABRIC SEAM/SPLICE', 'SEAM PLY3', 'GP12'])
        expect(rules.get(d)).toBe('non_process');
      for (const d of ['START-UP/STOP', 'SAMPLE AREAS', 'ROLL SIZE']) expect(rules.get(d)).toBe('operational');
      expect(rules.get('UNEXPLAINED')).toBe('unexplained');
      expect(rules.get('CREASES')).toBe('process');
      expect(rules.get('SPOT ALLOWANCE')).toBe('process');
      expect(rules.has('BOW BIAS')).toBe(false);
    } finally {
      db.close();
    }
  });

  it('carries the exclusions of earlier versions over as Non-process and removes the old list from the rules', async () => {
    const db = new NodeAdapter();
    try {
      await migrate(db, MIGRATIONS.filter((m) => m.version <= 9));
      await db.executeBatch(`
        INSERT INTO defects (code, name, ranking_rule) VALUES ('CUSTOM EXTERNAL', 'CUSTOM EXTERNAL', 'exclude'), ('SAMPLE AREAS', 'SAMPLE AREAS', 'exclude');
        INSERT INTO settings (key, value) VALUES ('calc.config', '{"version":1,"excludedDefects":["  my  omission ", "GP12"],"dataLagDays":3}');`);
      const before = vi.fn(async () => {});
      expect(await migrate(db, MIGRATIONS, { beforeUpdate: before })).toEqual(MIGRATIONS.map((m) => m.version).filter((v) => v >= 10));
      expect(before).toHaveBeenCalledTimes(1);
      const rules = new Map((await db.select<{ defect_key: string; category: string; source: string }>('SELECT * FROM defect_classification')).map((r) => [r.defect_key, r]));
      expect(rules.get('CUSTOM EXTERNAL')).toMatchObject({ category: 'non_process', source: 'previous_rules' });
      expect(rules.get('MY OMISSION')).toMatchObject({ category: 'non_process', source: 'previous_rules' });
      // The workbook seed decides first: SAMPLE AREAS is an operational loss even if the catalog excluded it.
      expect(rules.get('SAMPLE AREAS')).toMatchObject({ category: 'operational', source: 'workbook' });
      const stored = JSON.parse((await db.select<{ value: string }>("SELECT value FROM settings WHERE key = 'calc.config'"))[0]!.value) as Record<string, unknown>;
      expect(stored.excludedDefects).toBeUndefined();
      expect(stored.dataLagDays).toBe(3);
    } finally {
      db.close();
    }
  });

  it('does not ask for a backup when it creates a new database', async () => {
    const db = new NodeAdapter();
    try {
      const before = vi.fn(async () => {});
      await migrate(db, MIGRATIONS, { beforeUpdate: before });
      expect(before).not.toHaveBeenCalled();
      // A failed backup stops the update and leaves the database as it was.
      const old = new NodeAdapter();
      await migrate(old, MIGRATIONS.filter((m) => m.version <= 9));
      await expect(migrate(old, MIGRATIONS, { beforeUpdate: async () => Promise.reject(new Error('disk full')) })).rejects.toThrow('disk full');
      expect((await old.select<{ v: number }>('SELECT MAX(version) AS v FROM schema_migrations'))[0]!.v).toBe(9);
      old.close();
    } finally {
      db.close();
    }
  });

  it('resolves Settings first, then the imported catalog, then the initial classification, otherwise Unclassified', async () => {
    const db = await freshDb();
    try {
      await db.executeBatch(`INSERT INTO defects (code, name, category, ranking_rule) VALUES
        ('CREASES', 'CREASES', NULL, 'include'),
        ('ROLL SIZE', 'ROLL SIZE', 'Process-related', 'include'),
        ('NEW THING', 'NEW THING', NULL, 'include'),
        ('ODD  SPACING' || char(9), 'odd spacing', NULL, 'include'),
        ('FLAGGED BY CATALOG', 'FLAGGED BY CATALOG', NULL, 'exclude');`);
      expect(await category(db, 'CREASES')).toBe('process');
      expect(await category(db, 'ROLL SIZE')).toBe('process'); // catalog Classification over the seed
      expect(await category(db, 'NEW THING')).toBe('unclassified');
      expect(await category(db, 'FLAGGED BY CATALOG')).toBe('non_process');
      await saveDefectClassification(db, [{ key: 'odd spacing', category: 'operational' }, { key: 'roll size', category: 'operational' }], new Map());
      expect(await category(db, 'ODD  SPACING\t')).toBe('operational'); // same key, whatever the whitespace
      expect(await category(db, 'ROLL SIZE')).toBe('operational'); // Settings over the catalog
      const audit = await db.select<{ summary: string; changes: string }>("SELECT summary, changes FROM audit_logs WHERE entity_type = 'defect_classification'");
      expect(audit).toHaveLength(1);
      expect(audit[0]!.summary).toBe('Defect classification: 2 defects changed');
      // Saving the same categories again changes nothing and writes no audit entry.
      expect(await saveDefectClassification(db, [{ key: 'ROLL SIZE', category: 'operational' }], new Map([['ROLL SIZE', 'operational']]))).toBe(0);

      const list = await listDefectClassification(db);
      expect(list.find((d) => d.code === 'NEW THING')).toMatchObject({ category: 'unclassified', source: 'none' });
      expect(list.find((d) => d.code === 'ROLL SIZE')).toMatchObject({ category: 'operational', source: 'settings' });
      expect(list.find((d) => d.code === 'FLAGGED BY CATALOG')).toMatchObject({ source: 'catalog_rule' });
      // Rules whose defect has no records yet are listed too, so they can be changed before the first import.
      expect(list.find((d) => d.key === 'FOAM SEAM FLAG')).toMatchObject({ defectId: null, category: 'non_process', source: 'workbook' });
    } finally {
      db.close();
    }
  });

  it('narrows defect figures only: the categories add up to all defect cost plus the unexplained cost', async () => {
    const db = await freshDb();
    try {
      await loadDemoData(db, generateDemoDataset('2026-11-30'));
      const f = { from: '2026-09-02', to: '2026-11-30', machineIds: [], programIds: [], classIds: [] };
      const totals = await defectCategoryTotals(db, f, cfg);
      const all = await topDefects(db, f, { ...cfg, rankingCategories: [...DEFECT_CATEGORIES] }, 500);
      const process = await topDefects(db, f, cfg, 500);
      const sums = await periodSums(db, f, cfg);
      expect(totals.reduce((s, t) => s + t.cost, 0)).toBeCloseTo(all.reduce((s, d) => s + d.cost, 0) + sums.unexplainedCost, 4);
      expect(totals.find((t) => t.category === 'process')!.cost).toBeCloseTo(process.reduce((s, d) => s + d.cost, 0), 4);
      expect(totals.find((t) => t.category === 'operational')!.cost).toBeGreaterThan(0);
      // The official Workloss does not depend on the classification.
      await saveDefectClassification(db, [{ key: 'CREASES', category: 'non_process' }], new Map([['CREASES', 'process']]));
      expect((await periodSums(db, f, cfg)).netWorkloss).toBeCloseTo(sums.netWorkloss, 6);
    } finally {
      db.close();
    }
  });

  it('normalizes keys the same way in TypeScript and SQL, and reads catalog spellings', async () => {
    const db = await freshDb();
    try {
      for (const raw of ['  foam seam flag ', 'FOAM\tSEAM\n FLAG', 'Spot   Allowance', 'Señal  roja']) {
        const sql = (await db.select<{ k: string }>(`SELECT ${defectKeySql('?')} AS k`, [raw]))[0]!.k;
        expect(sql).toBe(defectKey(raw));
      }
      expect(parseCategory('NON-PROCESS / EXTERNAL')).toBe('non_process');
      expect(parseCategory('Operational losses')).toBe('operational');
      expect(parseCategory('process_related')).toBe('process');
      expect(parseCategory('Material')).toBeNull();
    } finally {
      db.close();
    }
  });
});
