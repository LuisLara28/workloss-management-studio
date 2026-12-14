import { BAR_STYLES, LINE_STYLES, STYLES, useAppearance, type Appearance } from '@/features/appearance/appearance';
import { Segmented } from '@/components/ui/segmented';
import { printIdentity } from '@/services/reports/presentation/identity';

const BAR_LABELS: Record<(typeof BAR_STYLES)[number], string> = { solid: 'Solid', gradient: 'Gradient', glass: 'Frosted glass', striped: 'Striped', segmented: 'Segmented', dots: 'Dot matrix', lollipop: 'Lollipop', track: 'Track' };
const TREND_LABELS = { theme: 'Theme default', bars: 'Bars', area: 'Area', points: 'Points', lollipop: 'Lollipop' } as const;

const select = 'mt-1 block w-full rounded-lg border border-line bg-surface p-1.5 text-xs text-ink';

/**
 * PDF and print preview preferences. They are stored with the Appearance settings, apply to every report and
 * change presentation only: the same figures are printed with any option.
 */
export function PrintOptionsPanel({ compact = false }: { compact?: boolean }) {
  const { appearance: a, update } = useAppearance();
  const set = <K extends keyof Appearance>(k: K, v: Appearance[K]) => update({ [k]: v } as Partial<Appearance>);
  // The folded options say when one of them is in use, so nothing changes the PDF out of sight.
  const moreInUse = a.pdfMaterial !== 'theme' || a.pdfCharts !== 'current' || a.pdfLabels !== 'smart' || a.pdfDensity !== 'comfortable';
  return (
    <div className={compact ? 'space-y-3' : 'grid w-full max-w-3xl gap-3 sm:grid-cols-2'}>
      <div className={compact ? '' : 'sm:col-span-2'}>
        <p className="mb-1 text-2xs text-ink-3">Content profile</p>
        <Segmented label="Content profile" value={a.pdfProfile} onChange={(v: Appearance['pdfProfile']) => set('pdfProfile', v)} options={[{ value: 'executive', label: 'Executive' }, { value: 'detailed', label: 'Detailed' }]} />
        <p className="mt-1 text-2xs text-ink-3">{a.pdfProfile === 'executive' ? 'Summary, loss drivers and priority programs.' : 'Adds every selected table, all figures and the definitions.'}</p>
      </div>
      <label className="block text-2xs text-ink-3">Print theme
        <select className={select} value={a.pdfStyle} onChange={(e) => set('pdfStyle', e.target.value as Appearance['pdfStyle'])}>
          <option value="active">Follow active theme ({printIdentity(a.style).name})</option>
          {STYLES.map((s) => <option key={s} value={s}>{printIdentity(s).name}</option>)}
        </select>
      </label>
      <label className="block text-2xs text-ink-3">Report color mode
        <select className={select} value={a.pdfMode} onChange={(e) => set('pdfMode', e.target.value as Appearance['pdfMode'])}>
          <option value="light">Light · print friendly</option><option value="dark">Dark · presentation</option><option value="active">Follow workspace</option>
        </select>
      </label>
      <details className={compact ? 'rounded-lg border border-line p-2' : 'rounded-lg border border-line p-2 sm:col-span-2'} open={moreInUse}>
        <summary className="cursor-pointer text-2xs font-medium text-ink-2">More print options <span className="font-normal text-ink-3">{moreInUse ? '· some are changed' : '· material, charts, labels and density at their defaults'}</span></summary>
        <div className={compact ? 'mt-2 space-y-3' : 'mt-2 grid gap-3 sm:grid-cols-2'}>
      <label className="block text-2xs text-ink-3">Report material
        <select className={select} value={a.pdfMaterial} onChange={(e) => set('pdfMaterial', e.target.value as Appearance['pdfMaterial'])}>
          <option value="theme">Theme default</option><option value="flat">Flat editorial</option><option value="glass">Glassmorphism · vector</option><option value="neumorphism">Neumorphism · vector</option><option value="soft-matte">Soft matte · vector</option><option value="brushed-metal">Brushed metal · vector</option>
        </select>
      </label>
      <label className="block text-2xs text-ink-3">Charts
        <select className={select} value={a.pdfCharts} onChange={(e) => set('pdfCharts', e.target.value as Appearance['pdfCharts'])}>
          <option value="current">Use Chart Studio settings</option>
          <option value="theme">Use print theme defaults</option>
          <option value="custom">Customize for print</option>
        </select>
      </label>
      {a.pdfCharts === 'custom' ? (
        <div className={compact ? 'grid grid-cols-1 gap-2' : 'grid gap-2 sm:col-span-2 sm:grid-cols-3'}>
          <label className="block text-2xs text-ink-3">Bars
            <select className={select} value={a.pdfBarStyle} onChange={(e) => set('pdfBarStyle', e.target.value as Appearance['pdfBarStyle'])}>
              <option value="theme">Theme default</option>
              {BAR_STYLES.map((b) => <option key={b} value={b}>{BAR_LABELS[b]}</option>)}
            </select>
          </label>
          <label className="block text-2xs text-ink-3">Lines
            <select className={select} value={a.pdfLineStyle} onChange={(e) => set('pdfLineStyle', e.target.value as Appearance['pdfLineStyle'])}>
              <option value="theme">Theme default</option>
              {LINE_STYLES.map((l) => <option key={l} value={l}>{l === 'smooth' ? 'Smooth' : l === 'step' ? 'Step' : 'Straight'}</option>)}
            </select>
          </label>
          <label className="block text-2xs text-ink-3">Daily trend
            <select className={select} value={a.pdfTrend} onChange={(e) => set('pdfTrend', e.target.value as Appearance['pdfTrend'])}>
              {(Object.keys(TREND_LABELS) as (keyof typeof TREND_LABELS)[]).map((t) => <option key={t} value={t}>{TREND_LABELS[t]}</option>)}
            </select>
          </label>
        </div>
      ) : null}
      <div>
        <p className="mb-1 text-2xs text-ink-3">Value labels</p>
        <Segmented label="Value labels" value={a.pdfLabels} onChange={(v: Appearance['pdfLabels']) => set('pdfLabels', v)} options={[{ value: 'smart', label: 'Key values' }, { value: 'all', label: 'All' }, { value: 'none', label: 'None' }]} />
      </div>
      <div>
        <p className="mb-1 text-2xs text-ink-3">Density</p>
        <Segmented label="Print density" value={a.pdfDensity} onChange={(v: Appearance['pdfDensity']) => set('pdfDensity', v)} options={[{ value: 'compact', label: 'Compact' }, { value: 'comfortable', label: 'Comfortable' }, { value: 'spacious', label: 'Spacious' }]} />
      </div>
        </div>
      </details>
    </div>
  );
}
