import { z } from 'zod';

export const SETTING_KEYS = {
  currency: 'app.currency',
  dateFormat: 'app.dateFormat',
  numberFormat: 'app.numberFormat',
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
  productivityAutoImport: 'productivity.autoImport',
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
/** Import new files of the Productivity Reports folder when the desktop app opens. */
export const AutoImportSchema = z.boolean();
export type EventClock = z.infer<typeof EventClockSchema>;

export const CurrencySchema = z.string().regex(/^[A-Z]{3}$/);

const Decimals = z.number().int().min(0).max(6).nullable();
/** Settings › Numbers & regional (utils/format.ts). Every field has a default, so older or partial values still load. */
export const NumberFormatSchema = z
  .object({
    locale: z.string().regex(/^[a-z]{2,3}(-[A-Z]{2})?$/).default('en-US'),
    decimalSeparator: z.enum(['locale', '.', ',']).default('locale'),
    groupSeparator: z.enum(['locale', ',', '.', ' ', "'", 'none']).default('locale'),
    currencyStyle: z.enum(['symbol', 'code-before', 'code-after']).default('symbol'),
    currencySymbol: z.string().max(6).default(''),
    negative: z.enum(['minus', 'parentheses']).default('minus'),
    compact: z.enum(['auto', 'never']).default('auto'),
    compactCase: z.enum(['upper', 'lower']).default('upper'),
    decimals: z
      .object({ currency: Decimals.default(null), percent: Decimals.default(null), quantity: Decimals.default(null), duration: Decimals.default(null) })
      .default({ currency: null, percent: null, quantity: null, duration: null }),
    timeFormat: z.enum(['24h', '12h']).default('24h'),
    weekStart: z.enum(['monday', 'sunday']).default('monday'),
    display: z
      .object({
        currency: CurrencySchemaNullable(),
        rate: z.number().positive().finite().nullable().default(null),
        rateDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().default(null),
        rateSource: z.string().max(120).default(''),
      })
      .default({ currency: null, rate: null, rateDate: null, rateSource: '' }),
  })
  .superRefine((v, ctx) => {
    // The two marks must differ, or 1.234 and 1,234 would read the same.
    if (v.decimalSeparator !== 'locale' && v.decimalSeparator === v.groupSeparator) ctx.addIssue({ code: 'custom', message: 'Decimal and thousands separators must differ', path: ['groupSeparator'] });
  });
function CurrencySchemaNullable() {
  return z.string().regex(/^[A-Z]{3}$/).nullable().default(null);
}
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
