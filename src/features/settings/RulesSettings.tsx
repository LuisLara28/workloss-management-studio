import { useQueryClient } from '@tanstack/react-query';
import { RotateCcw } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { useSettings } from '@/app/queries';
import { Button } from '@/components/ui/button';
import { Link } from 'react-router';
import { Select, TextInput } from '@/components/ui/form';
import { CATEGORY_LABEL, DEFECT_CATEGORIES, type DefectCategory } from '@/services/calc/defect-categories';
import { getDb } from '@/database/client';
import { useToast } from '@/features/notifications/toast';
import { saveSettings } from '@/repositories/settings.repo';
import { errorMessage } from '@/utils/errors';
import { CalcConfigSchema, DEFAULT_CALC_CONFIG, type CalcConfig } from '@/validators/calc-config.schema';
import { SETTING_KEYS } from '@/validators/settings.schema';
import { SettingsCard } from './GeneralSettings';

function Rule({ label, help, children }: { label: string; help: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-1 gap-2 border-b border-line py-3 last:border-b-0 md:grid-cols-[minmax(0,1fr)_16rem] md:gap-6">
      <div>
        <p className="text-[13px] font-medium">{label}</p>
        <p className="text-xs text-ink-3">{help}</p>
      </div>
      <div className="flex items-start gap-2">{children}</div>
    </div>
  );
}

/** Small captioned input used where one rule has several numbers. */
function Part({ caption, children }: { caption: string; children: ReactNode }) {
  return (
    <label className="flex min-w-0 flex-1 flex-col gap-1 text-2xs text-ink-3">
      {caption}
      {children}
    </label>
  );
}

const pctIn = (v: number) => String(+(v * 100).toFixed(4));
const pctOut = (s: string) => Math.round(Number(s.replace(',', '.')) * 1e6) / 1e8;

/** Editor for `calc.config`. Defaults reproduce the master workbook and the Cognos 28-day summary. */
export function RulesSettings() {
  const settings = useSettings();
  const qc = useQueryClient();
  const toast = useToast();
  const [c, setC] = useState<CalcConfig>(DEFAULT_CALC_CONFIG);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (settings.data) setC(settings.data.calcConfig);
  }, [settings.data]);

  const num = (s: string) => Number(s.replace(',', '.'));
  const save = async (next: CalcConfig) => {
    setSaving(true);
    try {
      await saveSettings(await getDb(), { [SETTING_KEYS.calcConfig]: CalcConfigSchema.parse(next) }, 'Calculation rules changed');
      await qc.invalidateQueries();
      toast.success('Calculation rules saved', 'Every view now uses the new rules.');
    } catch (e) {
      toast.error('Rules not saved', errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  const toggleCategory = (cat: DefectCategory, on: boolean) => {
    const next = on ? [...new Set([...c.rankingCategories, cat])] : c.rankingCategories.filter((x) => x !== cat);
    if (next.length) setC({ ...c, rankingCategories: DEFECT_CATEGORIES.filter((x) => next.includes(x)) });
  };

  return (
    <SettingsCard
      title="Calculation rules"
      description="Parameters of the calculation engine. Defaults reproduce the master workbook and the Cognos 28-day summary; changes apply to every view and report and are recorded in the audit log."
      footer={
        <>
          <Button size="sm" variant="ghost" onClick={() => void save(DEFAULT_CALC_CONFIG)} disabled={saving}>
            <RotateCcw size={12} /> Restore defaults
          </Button>
          <Button size="sm" variant="primary" onClick={() => void save(c)} disabled={saving}>
            {saving ? 'Saving…' : 'Save rules'}
          </Button>
        </>
      }
    >
      <Rule
        label="Data lag (days)"
        help="Production of the last days is still arriving (the export of a day is complete about two days later). Those days are not counted and periods end on the latest complete day."
      >
        <TextInput inputMode="numeric" value={c.dataLagDays} onChange={(e) => setC({ ...c, dataLagDays: num(e.target.value) })} />
      </Rule>
      <Rule label="Workloss % base" help="Denominator of Net Work Cost %. The Cognos report divides by Finished $ − PreLam $.">
        <Select value={c.rateBase} onChange={(e) => setC({ ...c, rateBase: e.target.value as CalcConfig['rateBase'] })}>
          <option value="fgc_minus_prelam">Finished − Pre-Lam</option>
          <option value="fgc">Finished goods cost only</option>
        </Select>
      </Rule>
      <Rule label="Pre-Lam adjustment" help="Row level: Pre-Lam − Net Workloss when Pre-Lam is not zero. Matches the report's PreLam $ to the dollar.">
        <Select value={c.preLamAdjustment} onChange={(e) => setC({ ...c, preLamAdjustment: e.target.value as CalcConfig['preLamAdjustment'] })}>
          <option value="subtract_net_workloss">Adjusted (report)</option>
          <option value="none">Raw Pre-Lam</option>
        </Select>
      </Rule>
      <Rule label="Minimum rate base ($)" help="When the base rounds below this value, the rate is left blank instead of dividing by almost zero.">
        <TextInput inputMode="decimal" value={c.minRateBase} onChange={(e) => setC({ ...c, minRateBase: num(e.target.value) })} />
      </Rule>
      <Rule label="Eligible program: minimum runs" help="Programs with fewer runs in the window are left out of program rankings (workbook: 10).">
        <TextInput inputMode="numeric" value={c.eligibility.minRuns} onChange={(e) => setC({ ...c, eligibility: { minRuns: num(e.target.value) } })} />
      </Rule>
      <Rule label="Recurrence" help="Recurrent when at least this share of orders lose; isolated event when one order holds at least this share of the loss; needs this many orders.">
        <Part caption="Recurrent %">
          <TextInput inputMode="decimal" value={pctIn(c.recurrence.recurrentRate)} onChange={(e) => setC({ ...c, recurrence: { ...c.recurrence, recurrentRate: pctOut(e.target.value) } })} />
        </Part>
        <Part caption="Isolated %">
          <TextInput inputMode="decimal" value={pctIn(c.recurrence.isolatedConcentration)} onChange={(e) => setC({ ...c, recurrence: { ...c.recurrence, isolatedConcentration: pctOut(e.target.value) } })} />
        </Part>
        <Part caption="Min. orders">
          <TextInput inputMode="numeric" value={c.recurrence.minOrders} onChange={(e) => setC({ ...c, recurrence: { ...c.recurrence, minOrders: num(e.target.value) } })} />
        </Part>
      </Rule>
      <Rule label="Critical program" help="Net Workloss at least this amount ($) and, when ticked, a rate above its target.">
        <Part caption="Min. Net $">
          <TextInput inputMode="decimal" value={c.criticalProgram.minNetWorkloss} onChange={(e) => setC({ ...c, criticalProgram: { ...c.criticalProgram, minNetWorkloss: num(e.target.value) } })} />
        </Part>
        <label className="mt-4 flex shrink-0 items-center gap-1.5 text-xs">
          <input type="checkbox" checked={c.criticalProgram.requireAboveTarget} onChange={(e) => setC({ ...c, criticalProgram: { ...c.criticalProgram, requireAboveTarget: e.target.checked } })} /> Above target
        </label>
      </Rule>
      <Rule
        label="Defect categories in rankings"
        help="Defect rankings, trends and defect charts count these categories unless a view's category filter says otherwise. Which defect is in which category is set in Defect classification. The official Workloss always counts every defect."
      >
        <div className="flex flex-col gap-1.5">
          {DEFECT_CATEGORIES.map((cat) => (
            <label key={cat} className="flex items-center gap-1.5 text-xs">
              <input type="checkbox" checked={c.rankingCategories.includes(cat)} disabled={c.rankingCategories.length === 1 && c.rankingCategories.includes(cat)} onChange={(e) => toggleCategory(cat, e.target.checked)} /> {CATEGORY_LABEL[cat]}
            </label>
          ))}
          <Link to="/settings?section=defects" className="text-2xs font-medium text-accent-strong underline">Open Defect classification</Link>
        </div>
      </Rule>
      <Rule label="Bake loss under its flame machine" help="When on, the loss of a Bake order is grouped under the flame machine of its linked upstream order. Amounts are never copied.">
        <label className="flex items-center gap-1.5 text-xs">
          <input type="checkbox" checked={c.attributeConsecutiveToUpstream} onChange={(e) => setC({ ...c, attributeConsecutiveToUpstream: e.target.checked })} /> Attribute to upstream
        </label>
      </Rule>
      <Rule label="Project schedule tolerance (points)" help="A project is at risk when its progress is more than this many points behind a linear plan from start to target date.">
        <TextInput inputMode="decimal" value={pctIn(c.schedule.tolerance)} onChange={(e) => setC({ ...c, schedule: { tolerance: pctOut(e.target.value) } })} />
      </Rule>
      <Rule label="Needs Attention" help="Upcoming = due within this many days. High Workloss day = at least this many percentage points above its target.">
        <Part caption="Days ahead">
          <TextInput inputMode="numeric" value={c.attention.dueSoonDays} onChange={(e) => setC({ ...c, attention: { ...c.attention, dueSoonDays: num(e.target.value) } })} />
        </Part>
        <Part caption="Gap (points)">
          <TextInput inputMode="decimal" value={c.attention.highGapPp} onChange={(e) => setC({ ...c, attention: { ...c.attention, highGapPp: num(e.target.value) } })} />
        </Part>
      </Rule>
      <Rule
        label="Executive Summary: recurrence"
        help="Recurrent program-defect combination: positive cost on at least this many production days of the 28. Fewer days with at least this cost: isolated event (appendix). Defaults from the Top3 Executive macro."
      >
        <Part caption="Min. days">
          <TextInput inputMode="numeric" value={c.executive.recurrentMinDays} onChange={(e) => setC({ ...c, executive: { ...c.executive, recurrentMinDays: num(e.target.value) } })} />
        </Part>
        <Part caption="Isolated min. $">
          <TextInput inputMode="decimal" value={c.executive.isolatedMinCost} onChange={(e) => setC({ ...c, executive: { ...c.executive, isolatedMinCost: num(e.target.value) } })} />
        </Part>
      </Rule>
      <Rule
        label="Executive Summary: verdicts"
        help="Periods: a change smaller than these points is no material change. Focus cards: defect rate of the latest 2 vs the previous 2 of the last N production days; within this % is no material change."
      >
        <Part caption="Period band (pp)">
          <TextInput inputMode="decimal" value={c.executive.materialChangePp} onChange={(e) => setC({ ...c, executive: { ...c.executive, materialChangePp: num(e.target.value) } })} />
        </Part>
        <Part caption="Trend band %">
          <TextInput inputMode="decimal" value={pctIn(c.executive.trendChange)} onChange={(e) => setC({ ...c, executive: { ...c.executive, trendChange: pctOut(e.target.value) } })} />
        </Part>
        <Part caption="Days (N)">
          <TextInput inputMode="numeric" value={c.executive.focusDays} onChange={(e) => setC({ ...c, executive: { ...c.executive, focusDays: num(e.target.value) } })} />
        </Part>
      </Rule>
      <Rule
        label="Executive Summary: programs per defect"
        help="Up to 3 programs for each top defect: cost at least the first amount, or at least the second amount and this share of the defect."
      >
        <Part caption="Min. $">
          <TextInput inputMode="decimal" value={c.executive.programMinCost} onChange={(e) => setC({ ...c, executive: { ...c.executive, programMinCost: num(e.target.value) } })} />
        </Part>
        <Part caption="Or min. $">
          <TextInput inputMode="decimal" value={c.executive.programMinShareCost} onChange={(e) => setC({ ...c, executive: { ...c.executive, programMinShareCost: num(e.target.value) } })} />
        </Part>
        <Part caption="With share %">
          <TextInput inputMode="decimal" value={pctIn(c.executive.programMinShare)} onChange={(e) => setC({ ...c, executive: { ...c.executive, programMinShare: pctOut(e.target.value) } })} />
        </Part>
      </Rule>
      <Rule label="Executive Summary: periods" help="Months and closed weeks in the charts, and closed months in the appendix.">
        <Part caption="Months">
          <TextInput inputMode="numeric" value={c.executive.monthsInChart} onChange={(e) => setC({ ...c, executive: { ...c.executive, monthsInChart: num(e.target.value) } })} />
        </Part>
        <Part caption="Closed weeks">
          <TextInput inputMode="numeric" value={c.executive.closedWeeksInChart} onChange={(e) => setC({ ...c, executive: { ...c.executive, closedWeeksInChart: num(e.target.value) } })} />
        </Part>
        <Part caption="Appendix months">
          <TextInput inputMode="numeric" value={c.executive.appendixMonths} onChange={(e) => setC({ ...c, executive: { ...c.executive, appendixMonths: num(e.target.value) } })} />
        </Part>
      </Rule>
    </SettingsCard>
  );
}
