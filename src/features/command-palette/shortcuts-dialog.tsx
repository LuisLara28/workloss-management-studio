import { ROUTES } from '@/app/routes';
import { Dialog } from '@/components/ui/dialog';
import { Kbd } from '@/components/ui/kbd';
import { usePalette } from './palette-context';

const GENERAL: [string, string[]][] = [
  ['Open command palette', ['Ctrl', 'K']],
  ['Toggle sidebar', ['Ctrl', 'B']],
  ['Switch light / dark theme', ['Ctrl', 'Shift', 'L']],
  ['Date range: 7, 14, 28, 90 days, month to date, previous month', ['1', '–', '6']],
  ['Show this list', ['?']],
];

export function ShortcutsDialog() {
  const { shortcutsOpen, setShortcutsOpen } = usePalette();
  return (
    <Dialog open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} title="Keyboard shortcuts" className="w-[520px]">
      <div className="grid grid-cols-2 gap-x-8 gap-y-1">
        <div>
          <p className="mb-1.5 text-xs font-medium text-ink-3">General</p>
          {GENERAL.map(([label, keys]) => (
            <Row key={label} label={label} keys={keys} />
          ))}
        </div>
        <div>
          <p className="mb-1.5 text-xs font-medium text-ink-3">Navigation</p>
          {ROUTES.map((r) => (
            <Row key={r.id} label={r.label} keys={['G', r.key.toUpperCase()]} />
          ))}
        </div>
      </div>
    </Dialog>
  );
}

function Row({ label, keys }: { label: string; keys: string[] }) {
  return (
    <div className="flex items-center justify-between gap-3 py-1 text-xs">
      <span className="text-ink-2">{label}</span>
      <span className="flex shrink-0 gap-1">
        {keys.map((k, i) => (k === '–' ? <span key={i} className="text-ink-3">–</span> : <Kbd key={i}>{k}</Kbd>))}
      </span>
    </div>
  );
}
