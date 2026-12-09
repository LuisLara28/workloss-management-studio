import { z } from 'zod';

export const SETTING_KEYS = {
  currency: 'app.currency',
  dateFormat: 'app.dateFormat',
  fiscalYearStartMonth: 'app.fiscalYearStartMonth',
  calcConfig: 'calc.config',
  defaultPreset: 'filters.defaultPreset',
  demoMeta: 'demo.meta',
  plantName: 'report.plantName',
  reportAuthor: 'report.author',
  backupFolder: 'backup.folder',
  productivityRoot: 'productivity.sourceRoot',
  productivityKpis: 'productivity.kpiApprovals',
  productivityEventClock: 'productivity.eventClock',
} as const;

export const ShortTextSchema = z.string().trim().max(120);
/** Empty = the app's own backups folder. */
export const BackupFolderSchema = z.string().max(1000);
/** Folder with the Cognos productivity exports (oee, events, inspection, rolls, setup). Empty = not configured. */
export const ProductivityRootSchema = z.string().max(1000);
/** Productivity KPIs approved by the business: id → the day and the definition that was approved. Absent = preliminary. */
export const KpiApprovalsSchema = z.record(z.string(), z.object({ approvedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), definition: z.string().max(2000) }));
export type KpiApprovals = z.infer<typeof KpiApprovalsSchema>;
/**
 * Clock of the machine event times (Machine Run Details). The exports observe US daylight saving time: End Of Shift
 * starts at 08:50 / 20:50 until October 31, 2026 and at 07:50 / 19:50 from November 3 (US Central time). Used only to
 * assign events to plant shifts.
 */
export const EventClockSchema = z.enum(['us_central', 'plant_local']);
export type EventClock = z.infer<typeof EventClockSchema>;

export const CurrencySchema = z.string().regex(/^[A-Z]{3}$/);
export const DateFormatSchema = z.enum(['MM/dd/yyyy', 'dd/MM/yyyy', 'yyyy-MM-dd']);
export const FiscalStartSchema = z.number().int().min(1).max(12);
export const DatePresetSchema = z.enum(['7d', '14d', '28d', '90d', 'mtd', 'prev_month']);

export const DemoMetaSchema = z.object({
  seed: z.number().int(),
  anchorDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  generatedAt: z.string(),
  orders: z.number().int(),
});
export type DemoMeta = z.infer<typeof DemoMetaSchema>;

export const TargetInputSchema = z
  .object({
    period: z.union([z.literal('default'), z.string().regex(/^\d{4}-\d{2}$/)]),
    targetRate: z.number().min(0).max(1).nullable(),
    targetAmount: z.number().min(0).nullable(),
  })
  .refine((t) => t.targetRate !== null || t.targetAmount !== null, {
    message: 'Enter a target rate, a target amount, or both.',
  });
export type TargetInput = z.infer<typeof TargetInputSchema>;
