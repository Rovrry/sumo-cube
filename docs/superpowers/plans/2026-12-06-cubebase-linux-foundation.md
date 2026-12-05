# CubeBase Linux Foundation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the clean, zero-PII, MIT-licensed open-source foundation of CubeBase Linux—an Electron + Vue 3 + TypeScript + Tailwind CSS desktop Rubik's Cube algorithm library preloaded with complete 3×3 CFOP (119 cases), safe SVG rendering/painting, local Dexie persistence, and a working Linux `amd64` `.deb` packaging pipeline.

**Architecture:** Strict layered desktop app: hardened Electron main/preload shell (`electron/`) with offline CSP and minimal file-dialog IPC; pure TypeScript domain core (`src/core/`, `src/config/`) for formula validation, SVG sanitization, and deterministic CFOP SVG generation; modular preset data pack (`src/data/presets/cfop3x3/`); Dexie IndexedDB + Pinia state layer (`src/db/`, `src/stores/`); and a 3-pane desktop workbench UI (`src/components/`, `src/views/`).

**Tech Stack:** Electron 33+, Vue 3, Vite 6, TypeScript 5, Tailwind CSS 3, Pinia 2, Vue Router 4, Dexie 4, Lucide Vue Next, Vitest + jsdom + fake-indexeddb, `electron-builder` (Linux `.deb`).

**Spec:** `docs/superpowers/specs/2026-12-06-cubebase-linux-foundation-design.md`

## Global Constraints

- **Zero PII / Zero Machine Leakage:** No `/home/<user>` paths, hostnames, personal emails, QQ/WeChat IDs, personal social links, or donation assets in any tracked file, `electron-builder.yml`, or git commit metadata. Local git repo author must be set to `CubeBase Linux Contributors <maintainers@cubebase-linux.invalid>`.
- **MIT Open-Source Attribution:** Project licensed under MIT (`LICENSE`); upstream `Kidd-ing/CubeBase` (commit `00ea304`, MIT) properly credited in `NOTICE.md`, `README.md`, and the in-app About view.
- **Offline-First & Hardened Electron:** `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, `webSecurity: true`, strict offline CSP, zero external font/CDN fetches, zero telemetry.
- **Safe SVG Only:** Never render untrusted SVG via raw `v-html`; all SVG strings pass through `sanitizeSvg()` before storage or DOM rendering.
- **Target Packaging:** Standard Linux `amd64` `.deb` built via `electron-builder` into `release/` (gitignored), validated with `dpkg-deb --info` and `dpkg-deb --contents`.

## Review Focus

1. **Malicious SVG injection in imported backup JSON** (`<script>`, `onload`, `<foreignObject>`, `javascript:` href, external `https://` href) → `sanitizeSvg()` strips dangerous nodes/attrs before DB persistence and rendering (pinned in Tasks 2 & 4).
2. **Ambiguous spaceless 4×4 notation & legacy/lowercase tokens** (`U2R`, `U23Fw`, `R'2`, `m' U2 m`) → `validateFormula()` hard-fails ambiguous strings with a space-separation hint and normalizes legacy/lowercase forms (pinned in Task 2).
3. **Shared state remove vs delete semantics** → Removing a state from a custom set keeps the state entity, formulas, and `"全部状态"` membership intact; deleting from `"全部状态"` removes the entity, all relations, and all formulas (pinned in Task 4).
4. **Mastery rollup with scramble formulas** → Marking an `isScramble: true` formula as `mastered` must NOT mark the state as mastered or increment module progress; only `!isScramble` formulas count (pinned in Task 4).
5. **PII / local-path leakage across repo and `.deb` metadata** → `scripts/check-privacy.mjs` fails fast if any absolute user home path, real email, QQ pattern, or donation asset enters tracked files (pinned in Tasks 1 & 7).

---

### Task 1: Repository Skeleton, Legal Attribution, Clean SVG Assets & Privacy Gate

**Files:**
- Create: `.gitignore`, `LICENSE`, `NOTICE.md`, `README.md`
- Create: `package.json`, `tsconfig.json`, `tsconfig.node.json`, `vite.config.ts`, `vitest.config.ts`, `tailwind.config.js`, `postcss.config.js`, `index.html`
- Create: `build/icons/icon.svg`, `build/icons/icon.png` (512×512 generated clean open-source geometric cube icon)
- Create: `src/types/domain.ts`
- Create: `src/assets/cube-moves/{2x2,3x3,4x4}/*.svg` (228 audited SVGs copied from MIT `Kidd-ing/CubeBase` commit `00ea304`)
- Create: `src/assets/legend-templates/{2x2,4x4}/*.svg` (4 audited template SVGs)
- Create: `scripts/check-privacy.mjs`
- Test: `tests/privacy.test.ts`

**Interfaces:**
- Consumes: Audited SVG files from local MIT `CubeBase` audit checkout.
- Produces:
  - `src/types/domain.ts`: `CubeMode` (`'2x2' | '3x3' | '4x4'`), `GripHand` (`'top' | 'middle' | 'bottom' | ''`), `ModuleRecord`, `SetRecord`, `StateRecord`, `StateSetRelRecord`, `FormulaRecord`, `LetterImageRecord`, `BackupRecord`, `SettingRecord`, `ExportPayloadV1`, `PresetStateSeed`, `PresetPackDefinition`, `CubebaseElectronAPI`.
  - `scripts/check-privacy.mjs`: exports `scanContentForPii(content: string, relativePath: string): string[]` and runs CLI check returning exit code `0` (clean) or `1` (violations).

- [ ] **Step 1: Initialize clean git repo with non-personal local author and create foundational config/legal files**
  Run `git init`, set local `user.name` = `CubeBase Linux Contributors` and `user.email` = `maintainers@cubebase-linux.invalid`. Create `.gitignore` (ignoring `node_modules/`, `dist/`, `dist-electron/`, `release/`, `*.deb`, `.DS_Store`), `LICENSE` (MIT), `NOTICE.md` (crediting `Kidd-ing/CubeBase` MIT license and bundled move SVGs), initial `README.md`, `package.json` (with scripts `dev`, `build`, `build:electron`, `build:deb`, `typecheck`, `test`, `check:privacy`, `validate:presets`), `tsconfig.json`, `tsconfig.node.json`, `vite.config.ts`, `vitest.config.ts`, `tailwind.config.js`, `postcss.config.js`, and offline `index.html`.
- [ ] **Step 2: Install npm dependencies with `pnpm install`**
  Run: `pnpm install`
  Expected: Lockfile generated, zero install errors, Vitest & Vite binaries available.
- [ ] **Step 3: Copy audited MIT move SVGs (228) and legend templates (4) into `src/assets/` and generate original open-source app icon `build/icons/icon.svg` + `icon.png`**
  Normalize directory names from `2×2`/`3×3`/`4×4` to ASCII `2x2`/`3x3`/`4x4` for cross-tool Linux `.deb` safety; verify no `<script>` or `on*=` attributes exist in copied SVGs.
- [ ] **Step 4: Define shared domain types in `src/types/domain.ts`**
  Define all interfaces listed in `Produces` above matching Spec §5.2 verbatim.
- [ ] **Step 5: Write failing privacy gate test in `tests/privacy.test.ts`**
  Test `scanContentForPii`: rejects synthetic Linux/Windows home paths, non-placeholder emails, donation asset references, and personal QQ group numbers; allows `maintainers@cubebase-linux.invalid`, `https://github.com/Kidd-ing/CubeBase`, and documentation regex examples.
- [ ] **Step 6: Run test to verify failure, implement `scripts/check-privacy.mjs`, then re-run**
  Run: `pnpm test tests/privacy.test.ts && pnpm run check:privacy`
  Expected: All privacy unit tests PASS and repo privacy scan exits 0.
- [ ] **Step 7: Commit**
  `git add` Task 1 files and `docs/superpowers/` and commit `chore: initialize CubeBase Linux skeleton, legal notices, assets, and privacy gate`.

---

### Task 2: Config-Driven Cube Modes, Formula Validator/Formatter & Safe SVG Sanitizer

**Files:**
- Create: `src/config/cubeModes.ts`
- Create: `src/core/formulaValidator.ts`
- Create: `src/core/svgSanitizer.ts`
- Create: `src/core/moveAssets.ts`
- Test: `tests/formulaValidator.test.ts`, `tests/svgSanitizer.test.ts`

**Interfaces:**
- Consumes: `CubeMode` from `src/types/domain.ts`; bundled SVG URLs in `src/assets/cube-moves/`.
- Produces:
  - `src/config/cubeModes.ts`: `ALL_MODES`, `MODE_LABELS`, `MODE_LETTERS`, `MODE_NORMALIZE_LETTERS`, `MODE_LETTER_ALIASES`, `KEYBOARD_COMMON_ROWS`, `MODE_KEYBOARD_ROWS`, `getModeLetters(mode)`, `getModeKeyboardRows(mode)`, `resolveCanonicalMove(token, mode)`.
  - `src/core/formulaValidator.ts`: `normalizeToken(token: string): string`, `validateFormula(input: string, mode?: CubeMode): { valid: boolean; error?: string; formatted?: string; tokens?: string[] }`, `formatFormula(input: string, mode?: CubeMode): string`, `tokenizeFormula(input: string, mode?: CubeMode): string[]`.
  - `src/core/svgSanitizer.ts`: `sanitizeSvg(rawSvg: string): string`, `svgToDataUri(rawSvg: string): string`.
  - `src/core/moveAssets.ts`: `getBundledMoveSvg(mode: CubeMode, token: string): string | null`.

- [ ] **Step 1: Write failing tests in `tests/formulaValidator.test.ts` and `tests/svgSanitizer.test.ts`**
  - `formulaValidator.test.ts`:
    - Formats standard 3×3 CFOP triggers: `"(R U R' U')"` → `"(R U R' U')"`, `"RUR'U'"` → `"R U R' U'"`, `"R'2 U2"` → `"R2' U2"`, `"m' U2 m"` → `"M' U2 M"`.
    - Rejects `M` and wide `r` in `'2x2'`; accepts `Rw`, `3Rw`, `MR`, and alias `2R` (preserving `'2R'`) in `'4x4'`.
    - Hard-fails spaceless digit-boundary ambiguity in `'4x4'`: `"U2R"`, `"U23Fw"`, `"R'2L"` return `{ valid: false, error: /空格/ }`.
    - Rejects unmatched parentheses and illegal symbols (`@`, `K`).
  - `svgSanitizer.test.ts`:
    - Preserves valid geometry (`svg`, `g`, `path`, `rect`, `polygon`, `line`, `circle`, `defs`, `marker`, `data-cell`, `fill`, `stroke`, `viewBox`).
    - Strips `<script>`, `<foreignObject>`, `onload`/`onclick` attributes, `javascript:` URLs, and external `https://` `href`/`xlink:href`.
    - Returns empty string for non-SVG input.
- [ ] **Step 2: Run tests to verify failure**
  Run: `pnpm test tests/formulaValidator.test.ts tests/svgSanitizer.test.ts`
  Expected: FAIL (modules not found).
- [ ] **Step 3: Implement `src/config/cubeModes.ts`, `src/core/formulaValidator.ts`, `src/core/svgSanitizer.ts`, and `src/core/moveAssets.ts`**
  Match upstream `CubeBase` grammar & ambiguity logic in clean typed TypeScript; implement DOMParser whitelist sanitization in `svgSanitizer.ts`; map `import.meta.glob` SVG assets in `moveAssets.ts` with `resolveCanonicalMove` fallback.
- [ ] **Step 4: Run tests to verify pass**
  Run: `pnpm test tests/formulaValidator.test.ts tests/svgSanitizer.test.ts`
  Expected: PASS.
- [ ] **Step 5: Commit**
  `git commit -m "feat(core): add cube mode config, formula validator, SVG sanitizer, and move assets"`

---

### Task 3: Deterministic CFOP SVG Generator & Complete 3×3 CFOP 119-Case Community Preset Pack

**Files:**
- Create: `src/core/cfopSvgGenerator.ts`
- Create: `src/data/presets/cfop3x3/f2l.ts` (41 standard F2L cases)
- Create: `src/data/presets/cfop3x3/oll.ts` (57 standard OLL cases)
- Create: `src/data/presets/cfop3x3/pll.ts` (21 standard PLL cases)
- Create: `src/data/presets/index.ts`
- Create: `scripts/validate-presets.mjs`
- Test: `tests/cfopPresets.test.ts`

**Interfaces:**
- Consumes: `validateFormula` (Task 2), `sanitizeSvg` (Task 2), `PresetPackDefinition`, `PresetStateSeed` (Task 1).
- Produces:
  - `src/core/cfopSvgGenerator.ts`: `generateOllSvg(topMask: string, sideMask: string): string`, `generatePllSvg(arrows: Array<[number, number, boolean?]>): string`, `generateF2lSvg(stickers: F2lStickerSpec): string`, `generateModuleIconSvg(moduleKey: 'F2L' | 'OLL' | 'PLL'): string`, `getBlankLegendTemplate(mode: CubeMode, variant: 'top' | 'global'): string`.
  - `src/data/presets/index.ts`: `CFOP_3X3_PRESET_VERSION: string`, `CFOP_3X3_PRESET: PresetPackDefinition`.

- [ ] **Step 1: Write failing preset integrity tests in `tests/cfopPresets.test.ts`**
  Assert:
  - Exact counts: `F2L = 41`, `OLL = 57`, `PLL = 21` (total `119`).
  - Every `presetKey` and `code` is unique within its module.
  - Every state belongs to at least one named subgroup set and has at least one non-scramble formula.
  - Every single preset formula across all 119 cases passes `validateFormula(f.content, '3x3').valid === true`.
  - Every generated SVG passes `sanitizeSvg(svg)` without losing `<svg` root and contains zero `<script` or `on*=` strings.
- [ ] **Step 2: Run test to verify failure**
  Run: `pnpm test tests/cfopPresets.test.ts`
  Expected: FAIL (modules not found).
- [ ] **Step 3: Implement `src/core/cfopSvgGenerator.ts`**
  Deterministic crisp SVG generators (120×120 viewBox, clean dark outlines, standard WCA yellow/white/red/orange/green/blue palette + neutral gray for ignored stickers, editable `data-cell` attributes on stickers, clean arrow markers for PLL permutations, and 3×3 top/isometric blank templates for `LegendPainterModal`).
- [ ] **Step 4: Populate complete community 3×3 CFOP 119-case dataset in `src/data/presets/cfop3x3/{f2l,oll,pll}.ts` and register in `src/data/presets/index.ts`**
  Include standard WCA/community numbering (F2L 1–41, OLL 1–57, PLL Ua..Gd), subgroup sets (e.g., F2L 基础入槽/顶层分离/连体拆分/槽内还原; OLL 点O/十字O/一字O/L形/小鱼/T形/C形/P形/W形/S形/田字等; PLL 棱换/角换/邻角换/对角换/G顺逆), mainstream speedcubing primary + popular alternative algorithms, and brief Chinese recognition tips.
- [ ] **Step 5: Add `scripts/validate-presets.mjs` and run tests**
  Run: `pnpm test tests/cfopPresets.test.ts && pnpm run validate:presets`
  Expected: 119/119 cases pass syntax, uniqueness, and SVG safety verification.
- [ ] **Step 6: Commit**
  `git commit -m "feat(presets): add deterministic CFOP SVG generator and complete 119-case 3x3 CFOP pack"`

---

### Task 4: Dexie Persistence, Seeding/Re-import, Pinia Stores & Safe JSON Backup/Restore

**Files:**
- Create: `src/db/index.ts`
- Create: `src/db/seed.ts`
- Create: `src/utils/backupCodec.ts`
- Create: `src/utils/imageHandler.ts`
- Create: `src/stores/cubeModeStore.ts`
- Create: `src/stores/libraryStore.ts`
- Create: `src/stores/settingStore.ts`
- Create: `src/stores/uiStore.ts`
- Test: `tests/dbAndBackup.test.ts`

**Interfaces:**
- Consumes: `CFOP_3X3_PRESET` (Task 3), `sanitizeSvg` & `validateFormula` (Task 2), domain types (Task 1).
- Produces:
  - `src/db/index.ts`: `db` (typed `Dexie` subclass with tables `modules`, `sets`, `states`, `stateSetRel`, `formulas`, `letterImages`, `backups`, `settings`).
  - `src/db/seed.ts`: `initSeedData(mode?: CubeMode): Promise<void>`, `restoreMissingPresets(): Promise<{ addedStates: number; addedSets: number }>`, `resetCubeModeData(mode: CubeMode): Promise<void>`.
  - `src/utils/backupCodec.ts`: `exportAllDataJson(): Promise<string>`, `importDataJsonWithSnapshot(rawJson: string): Promise<{ snapshotId: number; importedStates: number; legacyAdapted: boolean }>`.
  - `src/stores/libraryStore.ts`: Pinia store encapsulating module/set/state/formula CRUD, remove-vs-delete, batch add/remove/delete, drag-reorder persistence, search/filter, and mastery rollup (`isStateMastered(stateId)`, `getModuleProgress(moduleId)`).

- [ ] **Step 1: Write failing tests in `tests/dbAndBackup.test.ts` (using `fake-indexeddb`)**
  Test:
  1. `initSeedData('3x3')` seeds 3 built-in modules (`F2L`/`OLL`/`PLL`), `"全部状态"` sets, subgroup sets, and all 119 CFOP states idempotently.
  2. Remove vs delete: removing a shared state from a custom set keeps it in `"全部状态"` and keeps its formulas; deleting from `"全部状态"` removes state + all relations + all formulas.
  3. Mastery rollup: marking an `isScramble: true` formula as `mastered: true` keeps `isStateMastered(stateId) === false`; marking a `!isScramble` formula as `mastered: true` turns it `true` and increments `getModuleProgress`.
  4. `restoreMissingPresets()` restores a deleted preset state without overwriting edits made to other existing preset states.
  5. `importDataJsonWithSnapshot()` creates an automatic pre-import backup snapshot, sanitizes malicious `<script>` / `onload` SVGs inside imported states/modules/letterImages, and adapts legacy CubeBase JSON lacking `schemaVersion`.
- [ ] **Step 2: Run test to verify failure**
  Run: `pnpm test tests/dbAndBackup.test.ts`
  Expected: FAIL.
- [ ] **Step 3: Implement `src/db/index.ts`, `src/db/seed.ts`, `src/utils/backupCodec.ts`, `src/utils/imageHandler.ts`, and Pinia stores**
  Enforce same-level uniqueness validation, transactional Dexie writes, and mandatory `sanitizeSvg` on all SVG inputs.
- [ ] **Step 4: Run test to verify pass**
  Run: `pnpm test tests/dbAndBackup.test.ts`
  Expected: PASS.
- [ ] **Step 5: Commit**
  `git commit -m "feat(data): add Dexie database, CFOP seeding, Pinia stores, and safe backup codec"`

---

### Task 5: Hardened Electron Shell, Typed Preload Bridge & Linux `.deb` Packaging Config

**Files:**
- Create: `electron/ipcHandlers.ts`
- Create: `electron/main.ts`
- Create: `electron/preload.ts`
- Create: `src/utils/platformBridge.ts`
- Create: `electron-builder.yml`
- Test: `tests/platformBridge.test.ts`

**Interfaces:**
- Consumes: `CubebaseElectronAPI` from `src/types/domain.ts`.
- Produces:
  - `electron/ipcHandlers.ts`: `isAllowedExternalUrl(url: string): boolean`, `registerIpcHandlers(ipcMain, dialog, shell, app)`.
  - `src/utils/platformBridge.ts`: `platformBridge` (uniform async facade using `window.cubebaseAPI` in Electron and browser Blob/file-input fallback in dev preview).
  - `electron-builder.yml`: Linux `amd64` `.deb` build definition with zero personal info.

- [ ] **Step 1: Write failing tests in `tests/platformBridge.test.ts`**
  Test `isAllowedExternalUrl`: allows `https://github.com/Kidd-ing/CubeBase` and `https://opensource.org/licenses/MIT`; rejects `http://...`, `file:///etc/passwd`, `javascript:alert(1)`, arbitrary untrusted hosts. Test `platformBridge.getAppInfo()` returns fallback version outside Electron and delegates cleanly when `window.cubebaseAPI` is present.
- [ ] **Step 2: Run test to verify failure**
  Run: `pnpm test tests/platformBridge.test.ts`
  Expected: FAIL.
- [ ] **Step 3: Implement `electron/ipcHandlers.ts`, `electron/main.ts`, `electron/preload.ts`, `src/utils/platformBridge.ts`, and `electron-builder.yml`**
  Configure Electron `BrowserWindow` with `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, `webSecurity: true`, single-instance lock, offline CSP header injection, `will-navigate` / `setWindowOpenHandler` blocking, and `tsup`/`esbuild` Electron build script in `package.json`.
- [ ] **Step 4: Run unit tests and Electron TypeScript build check**
  Run: `pnpm test tests/platformBridge.test.ts && pnpm run build:electron`
  Expected: Tests PASS and `dist-electron/main.cjs` + `dist-electron/preload.cjs` compile cleanly.
- [ ] **Step 5: Commit**
  `git commit -m "feat(electron): add hardened desktop shell, preload IPC bridge, and .deb packaging config"`

---

### Task 6: Linux Desktop 3-Pane Workbench UI, Themes, Legend Painter & Formula Editor

**Files:**
- Create: `src/styles/tokens.css`, `src/styles/main.css`
- Create: `src/components/common/{ConfirmDialog,ToastContainer,SearchModal,EmptyState}.vue`
- Create: `src/components/legend/{SafeSvgViewer,LegendPainterModal}.vue`
- Create: `src/components/formula/{FormulaGraphic,FormulaCard,MoveKeyboard,FormulaEditorModal}.vue`
- Create: `src/components/layout/{DesktopSidebar,StateWorkspace,StateDetailPane}.vue`
- Create: `src/views/{WorkspaceView,SettingsView,AboutView}.vue`
- Create: `src/router/index.ts`, `src/App.vue`, `src/main.ts`
- Test: `tests/uiSmoke.test.ts`

**Interfaces:**
- Consumes: Pinia stores (Task 4), `formulaValidator`, `svgSanitizer`, `moveAssets` (Task 2), `cfopSvgGenerator` (Task 3), `platformBridge` (Task 5).
- Produces: Complete responsive Linux desktop application (≥1024×700 primary workbench, gracefully collapsing on narrower windows) with light/dark + accent themes, keyboard shortcuts (`Ctrl+K`, `Esc`), 3-pane browsing/CRUD/drag-sort/multi-select, safe SVG viewing & click-to-paint legend editor, formula keyboard + live validation/graphic preview, Settings (theme, move icons, preset restore, snapshots, JSON import/export), and About/MIT Attribution view.

- [ ] **Step 1: Write failing UI smoke tests in `tests/uiSmoke.test.ts` (using `@vue/test-utils` + Pinia)**
  Mount `SafeSvgViewer` (asserts `<script>` is stripped), `FormulaGraphic` (asserts `"(R U R' U')"` renders 4 move icons and ignores parentheses), and `FormulaEditorModal` (asserts invalid 4×4 ambiguous `"U2R"` shows validation error and disables save).
- [ ] **Step 2: Run test to verify failure**
  Run: `pnpm test tests/uiSmoke.test.ts`
  Expected: FAIL.
- [ ] **Step 3: Build CSS design tokens (`tokens.css`, `main.css`) and reusable components (`common/`, `legend/`, `formula/`)**
  Local Linux font stack only; refined Paper Light + Graphite Dark themes + 4 curated accents (Teal, Cobalt, Indigo, Amber); zero `v-html` without `sanitizeSvg`.
- [ ] **Step 4: Build desktop 3-pane workbench (`DesktopSidebar`, `StateWorkspace`, `StateDetailPane`) and views (`WorkspaceView`, `SettingsView`, `AboutView`) + wire `router`, `App.vue`, `main.ts`**
  Ensure drag-reorder (HTML5 drag-and-drop or `vuedraggable`), multi-select batch toolbar, `Ctrl+K` quick search modal, one-click formula copy, mastery badges/progress bars, and full upstream MIT acknowledgment in `AboutView.vue`.
- [ ] **Step 5: Run UI smoke tests, typecheck, and Vite production build**
  Run: `pnpm test tests/uiSmoke.test.ts && pnpm run typecheck && pnpm run build`
  Expected: All tests PASS, zero TS errors, `dist/` built cleanly.
- [ ] **Step 6: Commit**
  `git commit -m "feat(ui): implement Linux desktop 3-pane workbench, themes, legend painter, and formula editor"`

---

### Task 7: Final Architecture Docs, Full Verification Suite & `.deb` Package Build

**Files:**
- Create: `docs/ARCHITECTURE.md`
- Modify: `README.md` (verify commands, screenshots/feature overview, upstream MIT credits, and `.deb` install instructions match actual build)

**Interfaces:**
- Consumes: Complete codebase from Tasks 1–6.
- Produces: Verified `.deb` artifact in `release/`, passing full test/typecheck/preset/privacy gates, clean repository docs.

- [ ] **Step 1: Write `docs/ARCHITECTURE.md` and finalize `README.md`**
  Document directory structure, Electron security model, Dexie schema, preset authoring guide, and Linux `.deb` build/install instructions (zero personal info).
- [ ] **Step 2: Run complete verification gates**
  Run: `pnpm run check:privacy && pnpm run validate:presets && pnpm run typecheck && pnpm test && pnpm run build:deb`
  Expected: All gates PASS and `release/*.deb` is generated.
- [ ] **Step 3: Inspect generated `.deb` package metadata and payload**
  Run: `dpkg-deb --info release/*.deb && dpkg-deb --contents release/*.deb | head -n 40`
  Expected: Valid `amd64` Debian package, clean `Maintainer` with zero PII, `.desktop` file under `/usr/share/applications/`, icon under `/usr/share/icons/`, binary under `/opt/CubeBase Linux/`.
- [ ] **Step 4: Commit final docs and verify clean git status**
  `git commit -m "docs: finalize README and architecture documentation"`
  Run: `git status && git log --oneline`
  Expected: Clean working tree, `release/` ignored, zero PII in git log authors/messages.
