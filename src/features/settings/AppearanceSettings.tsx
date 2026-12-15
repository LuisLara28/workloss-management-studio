import { ChartStudio } from './ChartStudio';
import { MaterialStudio } from './MaterialStudio';
import { MotionStudio } from './MotionStudio';
import { ProfileTransfer } from './ProfileTransfer';
import { ThemeGallery } from './ThemeGallery';
import { PrintOptionsPanel } from '@/features/reports/PrintOptionsPanel';
import { RotateCcw } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { AppearancePreview } from './AppearancePreview';
import { ColorStudio } from './ColorStudio';
import { Button } from '@/components/ui/button';
import { Segmented } from '@/components/ui/segmented';
import { Tabs } from '@/components/ui/tabs';
import { ACCENTS, resetSection, useAppearance, type Appearance, type AppearanceSection } from '@/features/appearance/appearance';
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
  custom: { label: 'Custom', swatch: 'conic-gradient(from 90deg, #f0a16c, #c9f85b, #61d7ed, #b3a1ff, #f0a16c)' },
};

function Row({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-1 gap-3 border-b border-line py-4 last:border-b-0 2xl:grid-cols-[minmax(0,17rem)_1fr] 2xl:gap-8">
      <div>
        <h3 className="text-[13px] font-medium">{title}</h3>
        <p className="mt-0.5 text-xs text-ink-3">{description}</p>
      </div>
      <div className="flex flex-wrap items-center gap-3">{children}</div>
    </div>
  );
}

const SECTIONS: { value: AppearanceSection | 'backgrounds'; label: string }[] = [
  { value: 'themes', label: 'Themes' },
  { value: 'colors', label: 'Colors' },
  { value: 'materials', label: 'Materials' },
  { value: 'typography', label: 'Typography' },
  { value: 'charts', label: 'Charts' },
  { value: 'backgrounds', label: 'Backgrounds' },
  { value: 'layout', label: 'Layout' },
  { value: 'reports', label: 'Reports & PDF' },
];
const SECTION_KEY = 'wms.appearanceSection';
type SectionId = (typeof SECTIONS)[number]['value'];
const readSection = (): SectionId => {
  try { const v = localStorage.getItem(SECTION_KEY); return SECTIONS.some((x) => x.value === v) ? (v as SectionId) : 'themes'; } catch { return 'themes'; }
};

/**
 * Settings > Appearance as a studio: one section at a time (the choice is remembered), a live preview built from the
 * app's own components beside it, a reset per section and Reset all behind a confirmation.
 */
export function AppearanceSettings() {
  const { appearance: a, update, reset } = useAppearance();
  const theme = useTheme();
  const toast = useToast();
  const [section, setSectionState] = useState<SectionId>(readSection);
  const [confirmAll, setConfirmAll] = useState(false);
  const setSection = (v: SectionId) => { setSectionState(v); try { localStorage.setItem(SECTION_KEY, v); } catch { /* session only */ } };
  const label = SECTIONS.find((x) => x.value === section)!.label;
  return (
    <div className="space-y-3">
      <div className="sticky top-0 z-10 -mx-1 rounded-xl border border-line bg-surface/95 px-2 pt-1 shadow-card backdrop-blur">
        <Tabs value={section} onChange={setSection} items={SECTIONS} className="border-b-0" />
      </div>
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0 rounded-xl border border-line bg-surface px-5 shadow-card">
          {section === 'themes' ? (
            <>
          <Row title="Style" description="Each theme has its own palette, motif, card shape and chart identity. Typography and printed report choices are independently configurable. Data stays the same; light or dark is set below and never changes with the theme.">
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
            </>
          ) : null}
          {section === 'colors' ? (
            <>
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
              <Row title="Custom colors" description="Pick a brand accent and the data series by HEX or colour picker, check contrast, and save your own presets. Follow theme keeps your picks for later.">
                <ColorStudio />
              </Row>
            </>
          ) : null}
          {section === 'materials' ? (
            <Row title="Material Studio" description="Choose surfaces independently of the theme, set light and relief, and give navigation, header, inputs, filter panels, dialogs and tooltips their own material. Save your own presets, and keep a separate setup per theme if you like. Explicit materials take priority over Motion Studio glass; Follow theme keeps the theme's look.">
              <MaterialStudio />
            </Row>
          ) : null}
          {section === 'typography' ? (
            <>
              <Row title="Interface font" description="Geist is bundled with Omikora. System uses your operating system's own interface font. Both work offline.">
                <Segmented label="Interface font" value={a.typography.family} onChange={(family: Appearance['typography']['family']) => update({ typography: { ...a.typography, family } })} options={[{value:'geist',label:'Geist'},{value:'system',label:'System'}]} />
              </Row>
              <Row title="Reading scale" description="Increase regular interface text and supporting dashboard labels. Rem-based spacing also grows; fixed chart dimensions and some specialized labels stay unchanged.">
                <Segmented label="Reading scale" value={a.typography.scale} onChange={(scale: Appearance['typography']['scale']) => update({ typography: { ...a.typography, scale } })} options={[{value:'standard',label:'100%'},{value:'comfortable',label:'108%'},{value:'large',label:'115%'}]} />
              </Row>
              <Row title="Heading weight" description="Keep each theme's heading style or choose a shared weight for page and analytical card titles.">
                <Segmented label="Heading weight" value={a.typography.headings} onChange={(headings: Appearance['typography']['headings']) => update({ typography: { ...a.typography, headings } })} options={[{value:'theme',label:'Theme'},{value:'medium',label:'Medium'},{value:'semibold',label:'Semibold'},{value:'bold',label:'Bold'}]} />
              </Row>
              <Row title="Numeric typography" description="Aligned digits in the interface font, or the bundled Geist Mono for tabular values. This never changes numeric precision.">
                <Segmented label="Numeric typography" value={a.typography.numbers} onChange={(numbers: Appearance['typography']['numbers']) => update({ typography: { ...a.typography, numbers } })} options={[{value:'tabular',label:'Tabular'},{value:'mono',label:'Geist Mono'}]} />
              </Row>
              <Row title="Type specimen" description="Live sample. Screen typography is independent of the report's embedded fonts.">
                <div className="w-full min-w-0 space-y-2 rounded-xl border border-line bg-surface-2 p-4">
                  <div className="wms-card-header"><h2 className="text-lg font-semibold">Operational performance</h2></div>
                  <div className="text-3xl font-semibold tracking-tight tabular">82.45%</div>
                  <p className="text-xs text-ink-2">Availability · Performance · Quality</p>
                  <p className="label-meta">Observed dates · 28 days</p>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 border-t border-line pt-2 text-sm"><span className="tabular">$48,209.35</span><span className="tabular">1200056110</span><span className="tabular">1,204.8 h</span></div>
                </div>
              </Row>
            </>
          ) : null}
          {section === 'charts' ? <Row title="Global Chart Studio" description="Follow the selected identity or keep your own visualization settings. Sample data only."><ChartStudio /></Row> : null}
          {section === 'backgrounds' ? (
            <Row title="Background and motion" description="An animated background in the colors of the active theme, glass cards and edge light. Each theme can keep its own settings. Calculations, filters and reports never depend on them.">
              <MotionStudio />
            </Row>
          ) : null}
          {section === 'layout' ? (
            <>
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
            </>
          ) : null}
          {section === 'reports' ? (
            <Row title="PDF appearance" description="Choose a light or dark report, follow the workspace mode, and select an independent vector material. Follow the active theme or choose another one, use Chart Studio or the print theme's chart presets, and choose labels, density and the content profile. Report Center shows the exact pages.">
              <PrintOptionsPanel />
            </Row>
          ) : null}
          <div className="flex flex-wrap items-center justify-end gap-2 py-3">
            {section !== 'backgrounds' ? (
              <Button size="sm" variant="ghost" onClick={() => { update(resetSection(a, section)); toast.success(`${label} reset`, section === 'themes' ? 'The current theme is back to its own accent, density and width.' : 'Saved presets are kept.'); }}>
                <RotateCcw size={12} /> {section === 'themes' ? 'Reset current theme' : `Reset ${label.toLowerCase()}`}
              </Button>
            ) : null}
          </div>
        </div>
        <aside className="min-w-0 rounded-xl border border-line bg-surface-2 p-3 shadow-card xl:sticky xl:top-14">
          <AppearancePreview />
        </aside>
      </div>
      <div className="rounded-xl border border-line bg-surface px-5 shadow-card">
      <Row title="Appearance profile" description="Export every appearance preference (theme, materials and presets, charts, PDF appearance) to a file, or import one on another computer. Profiles hold no production data.">
        <ProfileTransfer />
      </Row>
        <div className="flex flex-wrap items-center justify-end gap-2 py-3">
          {confirmAll ? (
            <>
              <span className="text-xs text-ink-2">Every appearance preference returns to its default. Media and background settings are kept.</span>
              <Button size="sm" variant="ghost" onClick={() => setConfirmAll(false)}>Cancel</Button>
              <Button size="sm" variant="danger" onClick={() => { reset(); setConfirmAll(false); toast.success('Appearance reset', 'All appearance preferences are back to their defaults.'); }}>Reset all</Button>
            </>
          ) : (
            <Button size="sm" variant="ghost" onClick={() => setConfirmAll(true)}><RotateCcw size={12} /> Reset all appearance…</Button>
          )}
        </div>
      </div>
    </div>
  );
}
