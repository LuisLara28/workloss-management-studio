# Omikora — Operational Intelligence

Owner-approved direction: Omikora is the product name; Ensō is the open-circle visual concept, not a separate product name. Mori remains the assistant. Tagline: Transform insight into improvement.

## Identity

Corporate colors (not theme/series defaults): Obsidian #101C23, Jade #65BDB5, Titanium #C0C9CF, Porcelain #F1F3F1, Gold #B99A65. Light standalone mark: #187F79. Fixed dark icon tile for contrast at small sizes. The vector geometry is local and original to this project, based on the approved concept. No external fonts or media were added.

- `src/app/brand.ts`: shared visible labels, color values and symbol path.
- `src/components/brand/BrandMark.tsx`: shared inline icon.
- `public/brand/`: browser icon, standalone variants and first-paint startup styles.
- `design/omikora-app-icon.svg`: 1024×1024 source for native icons after owner-approved release preparation.
- The existing Geist typography remains active; Sora/Inter were a proposed direction, not installed or licensed here.

## Compatibility boundary

This first slice changes the browser title/favicon, Studio and Field navigation, immersive header, About and native window title. The initial HTML loading screen has no artificial delay. Keep existing route paths, saved preferences, package name, Tauri productName, bundle publisher, identifier com.workloss.studio, native installer icon files, signing and update manifest format. Do not replace technical names with visible branding by a global search/replace. The native Windows icon, printed report identity, installer rename and product version are separate release tasks. Before any installer rename, validate upgrading from the existing signed release without losing the install identity, shortcut, historical database or user settings. Regenerate native icon binaries from the approved source only after review. No merge, version bump, signing or release in this slice.

## Product evolution

Workloss remains a specialized quality/loss analysis module. Future executive overview should combine verified performance, quality, productivity, downtime and improvement indicators with explicit periods and availability. Do not invent data or migrate business rules in a branding change.

## Validation

Review compact/expanded, Field and immersive navigation on light and dark themes, plus minimum window width. Verify first paint, About, browser tab and native title. Verify SVG at 16, 24, 32 and 64px. Automated tests protect asset geometry and existing installer compatibility identifiers; they do not establish visual acceptance. Trademark clearance and native packaging remain pending.
