import { BRAND, ENSO_PATH } from '@/app/brand';

/** A fixed corporate tile keeps the mark legible on every customizable theme. */
export function BrandMark({ size = 28 }: { size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 100 100" aria-hidden="true" focusable="false" className="shrink-0">
    <rect x="2" y="2" width="96" height="96" rx="22" fill={BRAND.colors.obsidian} stroke="#427F81" strokeWidth="2" />
    <path d={ENSO_PATH} transform="translate(11 11) scale(.78)" fill={BRAND.colors.jade} />
  </svg>;
}
