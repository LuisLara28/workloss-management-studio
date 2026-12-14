import { useQuery } from '@tanstack/react-query';
import { getDb } from '@/database/client';
import { dataBounds } from '@/repositories/workloss.repo';
import { listClasses, listMachines, listPrograms } from '@/repositories/masterdata.repo';
import { getRawSetting, getSetting } from '@/repositories/settings.repo';
import { listAlerts } from '@/repositories/notifications.repo';
import { hasDemoData } from '@/repositories/demo.repo';
import { loadOverview } from '@/services/overview.service';
import { parseCalcConfig } from '@/validators/calc-config.schema';
import {
  BackupFolderSchema,
  ProductivityRootSchema,
  KpiApprovalsSchema,
  EventClockSchema,
  AutoImportSchema,
  CurrencySchema,
  ShortTextSchema,
  DateFormatSchema,
  NumberFormatSchema,
  DatePresetSchema,
  DemoMetaSchema,
  FiscalStartSchema,
  SETTING_KEYS,
} from '@/validators/settings.schema';
import type { WorklossFilter } from '@/types/filters';
import { configureFormatting } from '@/utils/format';
import { todayISO } from '@/utils/dates';

export const qk = {
  db: ['db'] as const,
  settings: ['settings'] as const,
  master: ['master'] as const,
  bounds: ['bounds'] as const,
  demo: ['demo'] as const,
  alerts: ['alerts'] as const,
  overview: (f: WorklossFilter) => ['overview', f] as const,
};

export function useDbStatus() {
  return useQuery({ queryKey: qk.db, queryFn: async () => (await getDb()).kind, staleTime: Infinity, retry: false });
}

export async function loadSettings() {
  const db = await getDb();
  const [currency, dateFormat, numberFormat, fiscalYearStartMonth, defaultPreset, calcRaw, demoRaw, plantName, reportAuthor, backupFolder, productivityRoot, kpiApprovals, eventClock, autoImport] = await Promise.all([
    getSetting(db, SETTING_KEYS.currency, CurrencySchema),
    getSetting(db, SETTING_KEYS.dateFormat, DateFormatSchema),
    getSetting(db, SETTING_KEYS.numberFormat, NumberFormatSchema),
    getSetting(db, SETTING_KEYS.fiscalYearStartMonth, FiscalStartSchema),
    getSetting(db, SETTING_KEYS.defaultPreset, DatePresetSchema),
    getRawSetting(db, SETTING_KEYS.calcConfig),
    getRawSetting(db, SETTING_KEYS.demoMeta),
    getSetting(db, SETTING_KEYS.plantName, ShortTextSchema),
    getSetting(db, SETTING_KEYS.reportAuthor, ShortTextSchema),
    getSetting(db, SETTING_KEYS.backupFolder, BackupFolderSchema),
    getSetting(db, SETTING_KEYS.productivityRoot, ProductivityRootSchema),
    getSetting(db, SETTING_KEYS.productivityKpis, KpiApprovalsSchema),
    getSetting(db, SETTING_KEYS.productivityEventClock, EventClockSchema),
    getSetting(db, SETTING_KEYS.productivityAutoImport, AutoImportSchema),
  ]);
  configureFormatting({ currency, dateFormat, number: numberFormat });
  const demo = DemoMetaSchema.safeParse(demoRaw);
  return {
    currency,
    dateFormat,
    numberFormat,
    fiscalYearStartMonth,
    defaultPreset,
    calcConfig: parseCalcConfig(calcRaw),
    demoMeta: demo.success ? demo.data : null,
    plantName,
    reportAuthor,
    backupFolder,
    productivityRoot,
    kpiApprovals,
    eventClock,
    autoImport,
  };
}
export type AppSettings = Awaited<ReturnType<typeof loadSettings>>;

export function useSettings() {
  return useQuery({ queryKey: qk.settings, queryFn: loadSettings, staleTime: Infinity });
}

export function useMasterData() {
  return useQuery({
    queryKey: qk.master,
    queryFn: async () => {
      const db = await getDb();
      const [machines, programs, classes] = await Promise.all([listMachines(db), listPrograms(db), listClasses(db)]);
      return { machines, programs, classes };
    },
    staleTime: Infinity,
  });
}

export function useBounds() {
  const settings = useSettings();
  const lagDays = settings.data?.calcConfig.dataLagDays;
  const today = todayISO();
  return useQuery({
    queryKey: [...qk.bounds, lagDays, today],
    enabled: lagDays !== undefined,
    queryFn: async () => dataBounds(await getDb(), { today, lagDays: lagDays! }),
    staleTime: Infinity,
  });
}

export function useHasDemo() {
  return useQuery({ queryKey: qk.demo, queryFn: async () => hasDemoData(await getDb()), staleTime: Infinity });
}

export function useAlerts() {
  return useQuery({ queryKey: qk.alerts, queryFn: async () => listAlerts(await getDb(), todayISO()), staleTime: 60_000 });
}

export function useOverview(filter: WorklossFilter | null, settings: AppSettings | undefined) {
  return useQuery({
    queryKey: [...qk.overview(filter ?? ({} as WorklossFilter)), settings?.calcConfig, settings?.fiscalYearStartMonth],
    enabled: Boolean(filter && settings),
    placeholderData: (prev) => prev,
    queryFn: async () => {
      if (!filter || !settings) throw new Error('filters not ready');
      return loadOverview(await getDb(), filter, settings.calcConfig, {
        today: todayISO(),
        fiscalYearStartMonth: settings.fiscalYearStartMonth,
      });
    },
  });
}
