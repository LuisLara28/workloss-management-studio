# Motion design system (1.6.0)

Presentation only. No calculation, filter, query, table, report or export reads these settings, and a background or
effect never changes a number. The defaults (Static background, no glass) leave every theme exactly as it was.

## Where it applies

- **Every page** (1.7.0; *Show on › Overview only* keeps the 1.6.0 behaviour): background layer and glass cards.
- **Overview**: hover and selection light, KPI drill-down, number and chart transitions, full-screen widget animation,
  sparklines.
- **Settings › Appearance › Background and motion** (Appearance Studio): every setting with live previews.
- Every page: the page transition (fade and a 6 px rise, 200 ms).
- Chart and number transitions run inside `<MotionScope>`; wrap another dashboard's content in it to give it the same
  transitions. `MOTION_ROUTES` lists the pages kept when the background is limited to the Overview.

## Files

| File | Role |
| --- | --- |
| `src/features/motion/prefs.tsx` | Settings schema (Zod), per-theme or shared sets, low-performance mode, provider, `MOTION_ROUTES` |
| `src/features/motion/AnimatedBackground.tsx` | Reusable background component: canvas, CSS (Liquid Glass) or custom media |
| `src/features/motion/renderers.ts` | Aurora Flow, Industrial Topography, Material Flow, Data Network (Canvas 2D) |
| `src/features/motion/clock.ts` | One shared animation loop; stops when the window is hidden, pauses when it loses focus |
| `src/features/motion/palette.ts` | Reads the live theme colors (style, light/dark, accent) from CSS variables |
| `src/features/motion/contrast.ts` | Worst-case text contrast estimate and the *Improve contrast* adjustment |
| `src/features/motion/media-store.ts` | Custom background files in the webview's IndexedDB (no upload, no Rust command) |
| `src/features/motion/scope.tsx` | `MotionScope` and `useChartMotion` (Recharts transitions only inside a scope) |
| `src/features/motion/AnimatedNumber.tsx` | Number tween on value change; screen readers get the final value |
| `src/components/charts/sparkline.tsx` | Sparkline with target reference and gaps kept as gaps |
| `src/features/settings/MotionStudio.tsx` | Appearance Studio panel |
| `src/styles/motion.css` | Layer, Liquid Glass, glass cards, hover, selected KPI border, low-performance, print |

## Settings

Stored like the appearance: SQLite setting `ui.motion` (JSON), mirrored to localStorage `wms.motion` for the first
frame. Database writes are debounced (350 ms) while a slider moves and flushed when the window closes. No migration:
the settings table already holds any key, and a missing key means the defaults.

| Setting | Range | Default |
| --- | --- | --- |
| Background | Aurora Flow, Industrial Topography, Material Flow, Data Network, Liquid Glass, Static, Custom media | Static |
| Animate background | on / still frame | on |
| Speed | 0.25–2× | 1× |
| Intensity | 0–100 % | 55 % |
| Background opacity | 0–100 % | 85 % |
| Background blur | 0–40 px (off in low-performance mode) | 0 |
| Glass cards | on / off (needs a background other than Static) | off |
| Card opacity | 55–100 % | 86 % |
| Border glow | 0–100 % | 35 % |
| Applies to | this theme / all themes | this theme |
| Show on | all pages / Overview only | all pages |
| Low-performance mode | Auto (4 cores or fewer, or 4 GB or less), On, Off | Auto |

Reset this theme, Reset all motion settings and *Use suggested* (one background suggested per theme, never applied
without a choice) are in the studio. Custom media: MP4, WebM, PNG, JPEG or WebP up to 300 MB, kept on this computer;
replacing or removing a file deletes it unless another theme still uses it. Videos play muted, looped, at the chosen
speed.

## Performance

- The background is painted behind the page, outside its scroll container, in its own layer (`contain: strict`).
  Scrolling, filtering and data never repaint it; it never re-renders with React.
- Canvas backgrounds draw at reduced resolution (Aurora at a quarter) and low frame rates (8–24 fps). Measured draw
  cost per frame in Chrome on a 1500 × 820 area: 1.4–1.9 ms (0.6–0.9 ms in low-performance mode). A background that
  takes more than 7 ms per frame lowers its own resolution.
- Liquid Glass and the dashboard effects animate only `transform` and `opacity`.
- The loop stops completely while the window is minimized or hidden and pauses while it is not in focus; videos pause
  with it.
- Low-performance mode: half the frame rate, lower resolution (fewer points for Data Network), no background blur, no backdrop blur on glass cards,
  no chart transitions, no skeleton shimmer.

## Accessibility and readability

- Appearance › Animations off, or Windows *reduce motion*, shows a still frame of the background and turns off number
  and chart transitions, the selected-card sweep and the sparkline draw-in.
- Cards stay opaque unless glass is on. The studio estimates the worst-case contrast of text on the background, text
  on cards and secondary text on cards against WCAG AA, and *Improve contrast* lowers the background color and raises
  card opacity until body text reaches 4.5:1. Custom media gets a fixed veil of the theme canvas.
- The selected KPI card has a visible border and a button with `aria-expanded`; Escape closes the details.
- Chart transitions are armed one frame after the chart first appears, so a page visit never replays an animation;
  only later changes (filters, period) animate, 450 ms.

## Reports and printing

PDF reports are drawn by the report engine from data and the print theme; they never include the background, glass
or effects. Printing the window hides the motion layer and makes glass cards opaque (`@media print`).

## Verification (1.6.0)

- `tests/motion.test.ts`: defaults leave every theme unchanged, per-theme and shared sets, range validation,
  suggestions, contrast estimate (static unchanged, monotonic, Improve contrast reaches 4.5:1), every renderer at any
  time and size in dark/light and low-performance.
- Browser checks on the production build (Playwright, Chrome): background animating, layer fixed while the page
  scrolls, scroll frame timing equal to the Static baseline, paused on blur and when hidden and resumed after, still
  frame with reduced motion and with Animations off, hidden in print, KPI details open and close (Escape), number
  tween settles on the exact formatted value, chart bars transition after a period change, full-screen widget opens
  and closes, background only on the Overview, custom video and image import, replace, reject and remove, settings
  restored from the database after a reload.
