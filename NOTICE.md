# Third-Party Notices and Upstream Attribution

CubeBase Linux is an independent, MIT-licensed Linux desktop application inspired by and acknowledging the following open-source project and community standards.

---

## 1. Kidd-ing / CubeBase (魔小库)

- **Repository:** https://github.com/Kidd-ing/CubeBase
- **Referenced Commit:** `00ea304`
- **License:** MIT License
- **Copyright:** Copyright (c) 2026 Kidd-ing

### How CubeBase Inspired and Contributed to This Project
1. **Product & Data Model Philosophy:** The four-level offline algorithm library hierarchy (`CubeMode -> Module -> StateSet -> Shared State -> Formulas`), remove-vs-delete semantics, mastery badge rules, formula notation validation rules, and visual move-to-image mapping concept are directly inspired by CubeBase.
2. **Bundled SVG Move Illustrations & Legend Templates:** The audited vector move icons under `src/assets/cube-moves/` (`2x2`, `3x3`, `4x4`, 228 SVG files) and blank legend templates under `src/assets/legend-templates/` (`2x2`, `4x4`, 4 SVG files) are derived from `Kidd-ing/CubeBase` under the MIT License.

### Upstream MIT License Text

```text
MIT License

Copyright (c) 2026 Kidd-ing

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

---

## 2. rdev / liquid-glass-react (and shuding / liquid-glass)

- **Repository:** https://github.com/rdev/liquid-glass-react
- **License:** MIT License
- **Copyright:** Copyright 2025 MAX ROVENSKY (shader math adapted from `https://github.com/shuding/liquid-glass`)

### How liquid-glass-react Inspired and Contributed to This Project
- The optical Apple Liquid Glass pipeline in `src/core/liquidGlassShader.ts`, `src/components/common/LiquidGlassDefs.vue`, and `src/styles/main.css` (SDF rounded-rect displacement map generation, RGB chromatic aberration SVG `<feDisplacementMap>` filter, and pointer-reactive `mask-composite: exclude` specular rim highlights) is adapted into Vue 3 / TypeScript under the MIT License.

### Upstream MIT License Text

```text
Copyright 2025 MAX ROVENSKY

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
```

---

## 3. Speedcubing Community Algorithm Notation

The preloaded 3x3 official Layer-by-Layer (21 cases) and CFOP algorithm pack (41 F2L, 57 OLL, and 21 PLL standard cases) uses standard WCA/Singmaster move notation and widely published community speedcubing algorithms compiled for offline study.

---

## 4. Open-Source Dependencies

This software is built with open-source libraries including Electron, Vue 3, Vite, TypeScript, Tailwind CSS, Pinia, Vue Router, Dexie.js, Lucide Icons, Vitest, and electron-builder, each governed by their respective open-source licenses in `node_modules`.
