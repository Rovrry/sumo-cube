# CubeBase Linux Architecture Guide

## 1. Layered Overview

CubeBase Linux is structured into five clean layers with strict security and offline boundaries:

```text
electron/             -> Hardened Desktop Shell (Sandbox, Offline CSP, File Dialog IPC)
src/config/ & core/   -> Pure TypeScript Domain Engine (Modes, Validator, Cube Simulator, SVG Sanitizer)
src/data/presets/     -> Community Algorithm Packs (3x3 CFOP 119 cases, mathematically verified)
src/db/ & stores/     -> Local Dexie IndexedDB + Pinia State & Backup Codec
src/components/views/ -> Linux Wide-Screen 3-Pane Workbench UI (Vue 3 + Tailwind CSS)
```

## 2. Security & Privacy Boundaries

1. **Electron Hardening (`electron/main.ts`, `electron/preload.ts`)**:
   - `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, `webSecurity: true`.
   - Strict offline Content Security Policy blocking remote scripts, fonts, and external fetches.
   - `will-navigate` and `setWindowOpenHandler` block arbitrary navigation; only approved HTTPS attribution links may open in the system browser (`electron/ipcHandlers.ts`).
2. **SVG Sanitization (`src/core/svgSanitizer.ts`)**:
   - All imported/user-edited SVGs pass through a `DOMParser('image/svg+xml')` element/attribute whitelist removing `<script>`, `<foreignObject>`, `on*` event attributes, `javascript:` URIs, and remote `href` references.
   - `SafeSvgViewer.vue` renders sanitized SVGs via `data:image/svg+xml` `<img />` elements rather than raw `v-html`.
3. **Zero-PII Gate (`scripts/check-privacy.mjs`)**:
   - Enforced before `.deb` builds (`pnpm run check:privacy`). Rejects absolute user home paths, personal emails, QQ/payment references, and private keys.

## 3. Data Model (`src/db/index.ts`)

Dexie database `CubeBaseLinuxDB` stores 8 tables locally inside the user's Electron profile directory (`$XDG_CONFIG_HOME/cubebase-linux`):

- `modules`: Cube-mode scoped modules (`F2L`/`OLL`/`PLL` built-in + custom).
- `sets`: Per-module sets (each module owns one non-deletable `全部状态` built-in set + custom sets).
- `states`: Globally unique state entities shared across sets via `stateSetRel` (many-to-many).
- `formulas`: Move strings, normalized formatted strings, grip hand, remark, `mastered`, and `isScramble`.
- `letterImages`: Optional per-move custom icon overrides (`<mode>_<letter>`).
- `backups`: Automatic pre-import/pre-reset and manual JSON snapshots.
- `settings`: Key-value metadata (including preset version tracking).

### Mastery Rollup Rule
A state is considered mastered if and only if at least one non-scramble (`!isScramble`) formula belonging to that state has `mastered === true`.

## 4. Extending Community Formula Packs

To add a new preset pack (e.g., 2×2 Ortega/CLL or 4×4 Parity):
1. Add a module file under `src/data/presets/` exporting `PresetStateSeed[]`.
2. Validate every algorithm against `validateFormula(content, mode)` in `tests/`.
3. Register the pack in `src/data/presets/index.ts` and hook into `src/db/seed.ts`.
4. Run `pnpm run validate:presets && pnpm test`.

## 5. Building & Installing the `.deb` Package

```bash
pnpm run build:deb
sudo apt install ./release/cubebase-linux_*_amd64.deb
```
