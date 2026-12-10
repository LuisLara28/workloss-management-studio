import { ChartStudio } from './ChartStudio';
import { MotionStudio } from './MotionStudio';
import { ThemeGallery } from './ThemeGallery';
import { PrintOptionsPanel } from '@/features/reports/PrintOptionsPanel';
import { RotateCcw } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Segmented } from '@/components/ui/segmented';
import { ACCENTS, useAppearance, type Appearance } from '@/features/appearance/appearance';
import { DASHBOARD_PRESETS, PRESET_INFO, PRESET_LAYOUTS } from '@/features/dashboard/layout';
import { writeLayout } from '@/features/dashboard/store';
import { useToast } from '@/features/notifications/toast';
import { useTheme, type ThemePref } from '@/features/theme/theme';
import { cn } from '@/utils/cn';

const ACCENT_INFO: Record<Appearance['accent'], { label: string; swatch: string }> = {
  theme: { label: 'Theme', swatch: 'var(--theme-accent)' },
  blue: { label: 'Blue', swatch: '#4d72f0' },
  ink: { label: 'Ink', swatch: 'var(--ink)' },
  lime: { label: 'Lime', swatch: '#c7ed45' },
  violet: { label: 'Violet', swatch: '#6e56cf' },
  cyan: { label: 'Cyan', swatch: '#0b97b6' },
};

function Row({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-1 gap-3 border-b border-line py-4 last:border-b-0 md:grid-cols-[minmax(0,17rem)_1fr] md:gap-8">
      <div>
        <h3 className="text-[13px] font-medium">{title}</h3>
        <p className="mt-0.5 text-xs text-ink-3">{description}</p>
      </div>
      <div className="flex flex-wrap items-center gap-3">{children}</div>
    </div>
  );
}

export function AppearanceSettings() {
  const { appearance: a, update, reset } = useAppearance();
  const theme = useTheme();
  const toast = useToast();
  return (
    <div className="rounded-xl border border-line bg-surface px-5 shadow-card">
      <Row title="Style" description="Each theme has its own palette, typography, motif, card shape and chart identity, on screen and in printed reports. Data stays the same; light or dark is set below and never changes with the theme.">
        <ThemeGallery />
      </Row>
      <Row title="Theme" description="Light or dark for every style. System follows Windows.">
        <Segmented
          label="Theme"
          value={theme.pref}
          onChange={(v: ThemePref) => theme.setPref(v)}
          options={[
            { value: 'light', label: 'Light' },
            { value: 'dark', label: 'Dark' },
            { value: 'system', label: 'System' },
          ]}
        />
      </Row>
      <Row title="Accent color" description="Highlights: the active page, counts, selection and toggles. Theme uses the accent of the style's own palette. Charts and status colors never change with it.">
        <div role="radiogroup" aria-label="Accent color" className="flex gap-2">
          {ACCENTS.map((value) => {
            const selected = a.accent === value;
            return (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => update({ accent: value })}
                className={cn('flex h-8 items-center gap-2 rounded-md border px-2.5 text-xs', selected ? 'border-ink font-medium' : 'border-line text-ink-2 hover:border-line-strong')}
              >
                <span className="h-3.5 w-3.5 rounded-full border border-black/10 dark:border-white/15" style={{ background: ACCENT_INFO[value].swatch }} />
                {ACCENT_INFO[value].label}
              </button>
            );
          })}
        </div>
      </Row>
      <Row title="Background and motion" description="An animated background in the colors of the active theme, glass cards and edge light. Each theme can keep its own settings. Calculations, filters and reports never depend on them.">
        <MotionStudio />
      </Row>
      <Row title="Material Studio" description="Choose a surface independently of the color theme. Glass uses translucent cards; Neumorphism uses softly raised surfaces; Hybrid combines both.">
        <div className="w-full space-y-3">
          <div className="flex flex-wrap gap-2">
            {(['theme', 'flat', 'glass', 'neumorphism', 'hybrid'] as const).map((material) => (
              <button key={material} type="button" aria-pressed={a.material === material} onClick={() => update({ material })} className={cn('rounded-lg border px-3 py-2 text-xs capitalize', a.material === material ? 'border-ink font-medium' : 'border-line text-ink-2')}>{material === 'glass' ? 'Glassmorphism' : material}</button>
            ))}
          </div>
          {a.material !== 'theme' && a.material !== 'flat' && (
            <div className="grid gap-3 sm:grid-cols-3">
              {([
                ['materialOpacity', 'Glass opacity', 50, 100, '%'],
                ['materialBlur', 'Glass blur', 0, 24, ' px'],
                ['materialDepth', 'Relief depth', 0, 20, ' px'],
              ] as const).filter(([key]) => a.material === 'hybrid' || (a.material === 'neumorphism' ? key === 'materialDepth' : key !== 'materialDepth')).map(([key, label, min, max, unit]) => (
                <label key={key} className="block text-xs text-ink-2">
                  <span className="flex justify-between">{label}<span>{a[key]}{unit}</span></span>
                  <input type="range" min={min} max={max} value={a[key]} onChange={(e) => update({ [key]: Number(e.target.value) })} className="mt-2 w-full accent-current" />
                </label>
              ))}
            </div>
          )}
          <div className="wms-card rounded-xl border border-line p-4">
            <div className="text-xs text-ink-2">Material preview · sample data</div>
            <div className="mt-2 text-3xl font-medium tracking-tight">2.41%</div>
            <div className="mt-1 text-xs text-ink-3">Net Workloss · illustrative only</div>
            <div className="mt-3 flex h-9 items-end gap-1" aria-hidden="true">{[32,56,45,77,60,85,66,93,72].map((v,i) => <div key={i} className="flex-1 rounded-t-sm" style={{height: `${v}%`,background:'var(--viz-workloss)'}} />)}</div>
          </div>
        </div>
      </Row>
      <Row title="Global Chart Studio" description="Follow the selected identity or keep your own visualization settings. Sample data only."><ChartStudio /></Row>
      <Row title="PDF appearance" description="Choose a light or dark report, follow the workspace mode, and select an independent vector material. Follow the active theme or choose another one, use Chart Studio or the print theme's chart presets, and choose labels, density and the content profile. Report Center shows the exact pages.">
        <PrintOptionsPanel />
      </Row>
      <Row title="Workspace layout" description="Immersive adds a floating title bar, icon rail and module dock. Classic keeps the original navigation. Follow theme uses Immersive for Glass and Classic for other styles.">
        <Segmented label="Workspace layout" value={a.workspaceLayout} onChange={(v: Appearance['workspaceLayout']) => update({ workspaceLayout: v })} options={[{value:'theme',label:'Follow theme'},{value:'immersive',label:'Immersive'},{value:'classic',label:'Classic'}]} />
      </Row>
      <Row title="Density" description="Compact fits more on screen; Spacious adds room between cards and table rows.">
        <Segmented
          label="Density"
          value={a.density}
          onChange={(v: Appearance['density']) => update({ density: v })}
          options={[
            { value: 'comfortable', label: 'Comfortable' },
            { value: 'compact', label: 'Compact' },
            { value: 'spacious', label: 'Spacious' },
          ]}
        />
      </Row>
      <Row title="Sidebar width" description={a.style === 'field' ? 'Width of the context panel next to the icon rail.' : 'Width of the sidebar when it is expanded.'}>
        <input
          type="range"
          min={200}
          max={320}
          step={4}
          value={a.sidebarWidth}
          onChange={(e) => update({ sidebarWidth: Number(e.target.value) })}
          aria-label="Sidebar width"
          className="w-64 accent-[var(--ink)]"
        />
        <span className="w-14 text-xs tabular">{a.sidebarWidth} px</span>
      </Row>
      <Row title="Default dashboard layout" description="The Overview starts from this layout and returns to it with Reset layout. Your current arrangement is kept until you apply it.">
        <div className="w-full max-w-2xl space-y-2">
          <div role="radiogroup" aria-label="Default dashboard layout" className="grid grid-cols-2 gap-2 lg:grid-cols-4">
            {DASHBOARD_PRESETS.map((p) => {
              const selected = a.dashboardLayout === p;
              return (
                <button
                  key={p}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => update({ dashboardLayout: p })}
                  className={cn('rounded-lg border p-2.5 text-left', selected ? 'border-ink ring-1 ring-ink' : 'border-line hover:border-line-strong')}
                >
                  <span className="block text-xs font-medium">{PRESET_INFO[p].label}</span>
                  <span className="mt-0.5 block text-2xs text-ink-3">{PRESET_INFO[p].text}</span>
                </button>
              );
            })}
          </div>
          <Button
            size="sm"
            onClick={() => {
              writeLayout(PRESET_LAYOUTS[a.dashboardLayout]);
              toast.success('Overview layout applied', `${PRESET_INFO[a.dashboardLayout].label} layout`);
            }}
          >
            Apply to the Overview now
          </Button>
        </div>
      </Row>
      <Row title="Animations" description="Page transitions, panel slides, the theme reveal, chart and number transitions, and animated backgrounds (they hold a still frame). Off also stops skeleton shimmer.">
        <button
          type="button"
          role="switch"
          aria-checked={a.animations}
          onClick={() => update({ animations: !a.animations })}
          className={cn('relative h-5 w-9 rounded-full transition-colors', a.animations ? 'bg-accent' : 'bg-line-strong')}
        >
          <span className={cn('absolute top-0.5 h-4 w-4 rounded-full bg-surface shadow transition-[left]', a.animations ? 'left-[18px]' : 'left-0.5')} />
          <span className="sr-only">Animations</span>
        </button>
        <span className="text-xs text-ink-2">{a.animations ? 'On' : 'Off'}</span>
      </Row>
      <div className="flex justify-end py-3">
        <Button size="sm" variant="ghost" onClick={reset}>
          <RotateCcw size={12} /> Restore defaults
        </Button>
      </div>
    </div>
  );
}
