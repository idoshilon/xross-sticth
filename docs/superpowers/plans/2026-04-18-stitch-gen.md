# StitchGen Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build StitchGen — a local Node.js web app that turns an uploaded image into a printable cross-stitch chart PDF (overview + tiled sections + color legend).

**Architecture:** Flat linear pipeline: Express + multer → sharp (resize) → median-cut quantize → symbol assignment → pdf-lib rendering → PDF Buffer response. Pure CommonJS lib modules, single-file vanilla-JS frontend, no build step. `node:test` for pure-function unit tests; PDF/HTTP layers are manually verified.

**Tech Stack:** Node.js (CommonJS), Express 4.x, multer 1.4, sharp 0.33, pdf-lib 1.17, vanilla JS, `node:test`.

**Working directory:** `/Users/ido/Documents/projects/oshrat/` — currently empty (not a git repo yet). All paths below are absolute from that directory.

**Reference:** The design spec lives at `docs/superpowers/specs/2026-04-18-stitch-gen-design.md`. Re-read it before starting if any task is unclear.

---

## Task 1: Initialize project skeleton + git repo

**Files:**
- Create: `/Users/ido/Documents/projects/oshrat/.gitignore`
- Create: `/Users/ido/Documents/projects/oshrat/package.json`
- Create: `/Users/ido/Documents/projects/oshrat/README.md`

- [ ] **Step 1: Initialize git repository**

Run:
```bash
cd /Users/ido/Documents/projects/oshrat && git init
```
Expected: `Initialized empty Git repository in /Users/ido/Documents/projects/oshrat/.git/`

- [ ] **Step 2: Write `.gitignore`**

Create `/Users/ido/Documents/projects/oshrat/.gitignore` with:
```
node_modules/
*.log
.DS_Store
.env
```

- [ ] **Step 3: Write `package.json`**

Create `/Users/ido/Documents/projects/oshrat/package.json` with:
```json
{
  "name": "stitch-gen",
  "version": "1.0.0",
  "type": "commonjs",
  "description": "Cross-stitch chart generator",
  "scripts": {
    "start": "node server.js",
    "dev": "node --watch server.js",
    "test": "node --test test/"
  },
  "dependencies": {
    "express": "^4.18",
    "multer": "^1.4",
    "sharp": "^0.33",
    "pdf-lib": "^1.17"
  }
}
```

- [ ] **Step 4: Install dependencies**

Run:
```bash
cd /Users/ido/Documents/projects/oshrat && npm install
```
Expected: `added N packages`. A `package-lock.json` is created and `node_modules/` is populated. `node_modules/` is gitignored; `package-lock.json` will be committed.

- [ ] **Step 5: Write a minimal `README.md`**

Create `/Users/ido/Documents/projects/oshrat/README.md` with:
```markdown
# StitchGen

Local Node.js app that turns an image into a printable cross-stitch chart PDF.

## Run

    npm install
    npm run dev

Then open http://localhost:3000.

## Test

    npm test

See `docs/superpowers/specs/2026-04-18-stitch-gen-design.md` for the design.
```

- [ ] **Step 6: Commit skeleton**

Run:
```bash
cd /Users/ido/Documents/projects/oshrat && git add .gitignore package.json package-lock.json README.md docs/ && git commit -m "chore: initialize project skeleton with express, sharp, pdf-lib"
```
Expected: one commit created containing gitignore, package files, README, and the pre-existing spec doc.

---

## Task 2: Bundle the DejaVu Sans font

**Files:**
- Create: `/Users/ido/Documents/projects/oshrat/lib/fonts/DejaVuSans.ttf`

The PDF renderer draws cross-stitch symbols (`⬟`, `⬢`, `✜`, `Ⅰ-Ⅹ`, etc.) that Helvetica's Standard-14 encoding cannot render. We bundle a Unicode-capable TTF to avoid silent symbol drops.

- [ ] **Step 1: Create the fonts directory**

Run:
```bash
mkdir -p /Users/ido/Documents/projects/oshrat/lib/fonts
```

- [ ] **Step 2: Download DejaVuSans.ttf**

Run:
```bash
curl -L -o /Users/ido/Documents/projects/oshrat/lib/fonts/DejaVuSans.ttf \
  https://github.com/dejavu-fonts/dejavu-fonts/raw/version_2_37/ttf/DejaVuSans.ttf
```
Expected: file downloaded, ~700KB.

- [ ] **Step 3: Verify the font file**

Run:
```bash
file /Users/ido/Documents/projects/oshrat/lib/fonts/DejaVuSans.ttf
```
Expected output includes `TrueType Font data` (or similar — the important thing is that it's recognized as a TrueType font and is >100KB).

- [ ] **Step 4: Commit the font**

Run:
```bash
cd /Users/ido/Documents/projects/oshrat && git add lib/fonts/DejaVuSans.ttf && git commit -m "chore: bundle DejaVu Sans font for symbol rendering"
```

---

## Task 3: `lib/quantize.js` — median-cut (tests first)

**Files:**
- Create: `/Users/ido/Documents/projects/oshrat/test/quantize.test.js`
- Create: `/Users/ido/Documents/projects/oshrat/lib/quantize.js`

- [ ] **Step 1: Write the failing tests**

Create `/Users/ido/Documents/projects/oshrat/test/quantize.test.js`:
```javascript
const { test } = require('node:test')
const assert = require('node:assert')
const { quantize } = require('../lib/quantize')

// Helper: build a raw RGB Buffer from an array of {r,g,b}
function buf(pixels) {
  const b = Buffer.alloc(pixels.length * 3)
  for (let i = 0; i < pixels.length; i++) {
    b[i * 3 + 0] = pixels[i].r
    b[i * 3 + 1] = pixels[i].g
    b[i * 3 + 2] = pixels[i].b
  }
  return b
}

test('splits a two-color image into exactly two palette entries', () => {
  const pixels = [
    { r: 255, g: 0,   b: 0 },
    { r: 255, g: 0,   b: 0 },
    { r: 0,   g: 0,   b: 255 },
    { r: 0,   g: 0,   b: 255 },
  ]
  const { palette, indexMap } = quantize(buf(pixels), 2)
  assert.strictEqual(palette.length, 2)
  assert.strictEqual(indexMap.length, 4)
  // Red pixels share one index; blue pixels share the other
  assert.strictEqual(indexMap[0], indexMap[1])
  assert.strictEqual(indexMap[2], indexMap[3])
  assert.notStrictEqual(indexMap[0], indexMap[2])
})

test('produces 3 distinct buckets from a 3-level gradient', () => {
  const pixels = []
  for (let i = 0; i < 30; i++) pixels.push({ r: 10,  g: 10,  b: 10 })
  for (let i = 0; i < 30; i++) pixels.push({ r: 128, g: 128, b: 128 })
  for (let i = 0; i < 30; i++) pixels.push({ r: 245, g: 245, b: 245 })
  const { palette } = quantize(buf(pixels), 3)
  assert.strictEqual(palette.length, 3)
  // All three palette entries are distinct
  const seen = new Set(palette.map((p) => `${p.r},${p.g},${p.b}`))
  assert.strictEqual(seen.size, 3)
})

test('stops when no bucket has a nonzero range (image has fewer unique colors than requested)', () => {
  const pixels = [
    { r: 10, g: 10, b: 10 },
    { r: 10, g: 10, b: 10 },
    { r: 10, g: 10, b: 10 },
    { r: 10, g: 10, b: 10 },
  ]
  const { palette, indexMap } = quantize(buf(pixels), 8)
  assert.strictEqual(palette.length, 1)
  for (const v of indexMap) assert.strictEqual(v, 0)
})

test('every indexMap entry points to a valid palette index', () => {
  const pixels = []
  // Varied pixels so we actually split
  for (let i = 0; i < 100; i++) {
    pixels.push({ r: (i * 13) % 256, g: (i * 37) % 256, b: (i * 71) % 256 })
  }
  const { palette, indexMap } = quantize(buf(pixels), 8)
  for (const idx of indexMap) {
    assert.ok(idx >= 0 && idx < palette.length, `bad index ${idx}`)
  }
})
```

- [ ] **Step 2: Run tests to confirm they fail**

Run:
```bash
cd /Users/ido/Documents/projects/oshrat && npm test
```
Expected: all tests fail with `Cannot find module '../lib/quantize'` (or similar).

- [ ] **Step 3: Implement `lib/quantize.js`**

Create `/Users/ido/Documents/projects/oshrat/lib/quantize.js`:
```javascript
// Median-cut color quantization.
// Input:  raw RGB Buffer (3 bytes per pixel).
// Output: { palette: {r,g,b}[], indexMap: Uint8Array }

function quantize(pixels, colorCount) {
  const totalPixels = pixels.length / 3
  if (totalPixels === 0) return { palette: [], indexMap: new Uint8Array(0) }

  // Bucket: { indices: number[] } — pixel indices, not copies of RGB
  const all = new Array(totalPixels)
  for (let i = 0; i < totalPixels; i++) all[i] = i
  const buckets = [makeBucket(pixels, all)]

  while (buckets.length < colorCount) {
    // Pick the bucket with the largest single-channel range
    let targetIdx = -1
    let bestRange = 0
    let bestChannel = 'r'
    for (let i = 0; i < buckets.length; i++) {
      const b = buckets[i]
      for (const ch of ['r', 'g', 'b']) {
        if (b.range[ch] > bestRange) {
          bestRange = b.range[ch]
          bestChannel = ch
          targetIdx = i
        }
      }
    }
    if (targetIdx === -1) break // all buckets have zero range

    const target = buckets[targetIdx]
    target.indices.sort((a, b) => channelValue(pixels, a, bestChannel) - channelValue(pixels, b, bestChannel))
    const mid = Math.floor(target.indices.length / 2)
    const left = target.indices.slice(0, mid)
    const right = target.indices.slice(mid)
    if (left.length === 0 || right.length === 0) break

    buckets.splice(targetIdx, 1, makeBucket(pixels, left), makeBucket(pixels, right))
  }

  const palette = buckets.map((b) => averageColor(pixels, b.indices))

  // Build indexMap: for each pixel, nearest palette color by squared Euclidean distance
  const indexMap = new Uint8Array(totalPixels)
  for (let i = 0; i < totalPixels; i++) {
    const r = pixels[i * 3 + 0]
    const g = pixels[i * 3 + 1]
    const b = pixels[i * 3 + 2]
    let bestIdx = 0
    let bestDist = Infinity
    for (let p = 0; p < palette.length; p++) {
      const dr = r - palette[p].r
      const dg = g - palette[p].g
      const db = b - palette[p].b
      const d = dr * dr + dg * dg + db * db
      if (d < bestDist) {
        bestDist = d
        bestIdx = p
      }
    }
    indexMap[i] = bestIdx
  }

  return { palette, indexMap }
}

function makeBucket(pixels, indices) {
  let minR = 255, maxR = 0, minG = 255, maxG = 0, minB = 255, maxB = 0
  for (const i of indices) {
    const r = pixels[i * 3 + 0]
    const g = pixels[i * 3 + 1]
    const b = pixels[i * 3 + 2]
    if (r < minR) minR = r
    if (r > maxR) maxR = r
    if (g < minG) minG = g
    if (g > maxG) maxG = g
    if (b < minB) minB = b
    if (b > maxB) maxB = b
  }
  return { indices, range: { r: maxR - minR, g: maxG - minG, b: maxB - minB } }
}

function channelValue(pixels, i, ch) {
  if (ch === 'r') return pixels[i * 3 + 0]
  if (ch === 'g') return pixels[i * 3 + 1]
  return pixels[i * 3 + 2]
}

function averageColor(pixels, indices) {
  let sr = 0, sg = 0, sb = 0
  for (const i of indices) {
    sr += pixels[i * 3 + 0]
    sg += pixels[i * 3 + 1]
    sb += pixels[i * 3 + 2]
  }
  const n = indices.length
  return { r: Math.round(sr / n), g: Math.round(sg / n), b: Math.round(sb / n) }
}

module.exports = { quantize }
```

- [ ] **Step 4: Run tests to confirm they pass**

Run:
```bash
cd /Users/ido/Documents/projects/oshrat && npm test
```
Expected: all 4 quantize tests pass.

- [ ] **Step 5: Commit**

Run:
```bash
cd /Users/ido/Documents/projects/oshrat && git add lib/quantize.js test/quantize.test.js && git commit -m "feat: implement median-cut color quantization"
```

---

## Task 4: `lib/symbols.js` — symbol assignment (tests first)

**Files:**
- Create: `/Users/ido/Documents/projects/oshrat/test/symbols.test.js`
- Create: `/Users/ido/Documents/projects/oshrat/lib/symbols.js`

- [ ] **Step 1: Write the failing tests**

Create `/Users/ido/Documents/projects/oshrat/test/symbols.test.js`:
```javascript
const { test } = require('node:test')
const assert = require('node:assert')
const { assignSymbols, SYMBOLS } = require('../lib/symbols')

test('SYMBOLS has exactly 50 entries', () => {
  assert.strictEqual(SYMBOLS.length, 50)
})

test('entries sorted by pixelCount descending; symbols assigned in that order', () => {
  const palette = [
    { r: 10,  g: 10,  b: 10 },  // palette index 0, frequency 10
    { r: 128, g: 128, b: 128 }, // palette index 1, frequency 50
    { r: 255, g: 255, b: 255 }, // palette index 2, frequency 5
  ]
  // indexMap with those frequencies (order inside indexMap irrelevant for the sort)
  const indexMap = new Uint8Array(65)
  let pos = 0
  for (let i = 0; i < 10; i++) indexMap[pos++] = 0
  for (let i = 0; i < 50; i++) indexMap[pos++] = 1
  for (let i = 0; i < 5; i++)  indexMap[pos++] = 2

  const { entries, byPaletteIndex } = assignSymbols(palette, indexMap, 65)

  assert.strictEqual(entries.length, 3)
  assert.strictEqual(entries[0].pixelCount, 50)
  assert.strictEqual(entries[1].pixelCount, 10)
  assert.strictEqual(entries[2].pixelCount, 5)
  assert.strictEqual(entries[0].symbol, SYMBOLS[0])
  assert.strictEqual(entries[1].symbol, SYMBOLS[1])
  assert.strictEqual(entries[2].symbol, SYMBOLS[2])

  // paletteIndex retained
  assert.strictEqual(entries[0].paletteIndex, 1)
  assert.strictEqual(entries[1].paletteIndex, 0)
  assert.strictEqual(entries[2].paletteIndex, 2)

  // byPaletteIndex lookup works
  assert.strictEqual(byPaletteIndex[0].symbol, SYMBOLS[1])
  assert.strictEqual(byPaletteIndex[1].symbol, SYMBOLS[0])
  assert.strictEqual(byPaletteIndex[2].symbol, SYMBOLS[2])
})

test('hex code is uppercase, two-char-per-channel', () => {
  const palette = [{ r: 0, g: 15, b: 255 }]
  const indexMap = new Uint8Array([0, 0])
  const { entries } = assignSymbols(palette, indexMap, 2)
  assert.strictEqual(entries[0].hexCode, '#000FFF')
})

test('percentage is pixelCount / totalPixels * 100', () => {
  const palette = [
    { r: 0, g: 0, b: 0 },
    { r: 255, g: 255, b: 255 },
  ]
  const indexMap = new Uint8Array([0, 0, 0, 1]) // 3 + 1 = 4 pixels
  const { entries } = assignSymbols(palette, indexMap, 4)
  assert.strictEqual(entries[0].pixelCount, 3)
  assert.strictEqual(entries[0].percentage, 75)
  assert.strictEqual(entries[1].percentage, 25)
})

test('ties in pixelCount are still handled (no crash, all entries present)', () => {
  const palette = [
    { r: 0, g: 0, b: 0 },
    { r: 255, g: 255, b: 255 },
  ]
  const indexMap = new Uint8Array([0, 1]) // 1 each
  const { entries, byPaletteIndex } = assignSymbols(palette, indexMap, 2)
  assert.strictEqual(entries.length, 2)
  assert.strictEqual(byPaletteIndex.length, 2)
})
```

- [ ] **Step 2: Run tests to confirm they fail**

Run:
```bash
cd /Users/ido/Documents/projects/oshrat && npm test
```
Expected: symbols tests fail with `Cannot find module '../lib/symbols'`.

- [ ] **Step 3: Implement `lib/symbols.js`**

Create `/Users/ido/Documents/projects/oshrat/lib/symbols.js`:
```javascript
const SYMBOLS = [
  '■','●','▲','★','♦','✚','○','□','△','☆',
  '◆','✿','✖','⊕','⊗','◇','▼','♥','✦','➤',
  '❋','⬟','⬡','⬢','⬣','✜','✢','✣','✤','✥',
  '✧','✩','✪','✫','✬','✭','✮','✯','✰','Ⅰ',
  'Ⅱ','Ⅲ','Ⅳ','Ⅴ','Ⅵ','Ⅶ','Ⅷ','Ⅸ','Ⅹ','◐',
]

function assignSymbols(palette, indexMap, totalPixels) {
  const counts = new Array(palette.length).fill(0)
  for (let i = 0; i < indexMap.length; i++) counts[indexMap[i]] += 1

  const withIndex = palette.map((color, paletteIndex) => ({
    color,
    paletteIndex,
    pixelCount: counts[paletteIndex],
  }))

  // Filter out palette entries that ended up with zero pixels (edge case:
  // quantize may produce a palette entry that nothing maps to). Drop them.
  const nonEmpty = withIndex.filter((e) => e.pixelCount > 0)
  nonEmpty.sort((a, b) => b.pixelCount - a.pixelCount)

  const entries = nonEmpty.map((e, rank) => ({
    color: e.color,
    paletteIndex: e.paletteIndex,
    symbol: SYMBOLS[rank],
    hexCode: toHex(e.color),
    pixelCount: e.pixelCount,
    percentage: (e.pixelCount / totalPixels) * 100,
  }))

  const byPaletteIndex = new Array(palette.length)
  for (const entry of entries) byPaletteIndex[entry.paletteIndex] = entry

  return { entries, byPaletteIndex }
}

function toHex({ r, g, b }) {
  return '#'
    + r.toString(16).padStart(2, '0').toUpperCase()
    + g.toString(16).padStart(2, '0').toUpperCase()
    + b.toString(16).padStart(2, '0').toUpperCase()
}

module.exports = { assignSymbols, SYMBOLS }
```

Note: the design spec's `SYMBOLS` list had 49 entries; we pad the 50th slot with `◐` to match the declared array length of 50 (the maximum palette size).

- [ ] **Step 4: Run tests to confirm they pass**

Run:
```bash
cd /Users/ido/Documents/projects/oshrat && npm test
```
Expected: all quantize + symbols tests pass.

- [ ] **Step 5: Commit**

Run:
```bash
cd /Users/ido/Documents/projects/oshrat && git add lib/symbols.js test/symbols.test.js && git commit -m "feat: implement palette-to-symbol assignment"
```

---

## Task 5: `lib/pdf.js` — scaffold + shared helpers

**Files:**
- Create: `/Users/ido/Documents/projects/oshrat/lib/pdf.js`

In this task we create the module with constants, font loading, the main entry point that returns a one-page "hello world" PDF, and shared helpers. We'll add each real page in later tasks.

- [ ] **Step 1: Create `lib/pdf.js` with constants, font setup, and a stub generator**

Create `/Users/ido/Documents/projects/oshrat/lib/pdf.js`:
```javascript
const fs = require('node:fs')
const path = require('node:path')
const { PDFDocument, rgb, StandardFonts } = require('pdf-lib')
let fontkit
try { fontkit = require('@pdf-lib/fontkit') } catch (_) { /* loaded lazily in embed */ }

const LANDSCAPE = { w: 841.89, h: 595.28 }
const PORTRAIT  = { w: 595.28, h: 841.89 }

const MARGIN_LEFT = 50
const MARGIN_TOP = 45
const MARGIN_RIGHT = 20
const MARGIN_BOTTOM = 30
const TILE_SIZE = 80

const DEJAVU_PATH = path.join(__dirname, 'fonts', 'DejaVuSans.ttf')

async function generatePDF(gridWidth, gridHeight, indexMap, symbolResult, chartTitle) {
  const doc = await PDFDocument.create()
  // fontkit required for embedding arbitrary TTFs
  doc.registerFontkit(require('@pdf-lib/fontkit'))

  const helv = await doc.embedFont(StandardFonts.Helvetica)
  const helvBold = await doc.embedFont(StandardFonts.HelveticaBold)
  const dejavu = await doc.embedFont(fs.readFileSync(DEJAVU_PATH))

  const ctx = {
    doc,
    fonts: { helv, helvBold, dejavu },
    gridWidth,
    gridHeight,
    indexMap,
    symbolResult,
    chartTitle,
  }

  // Placeholder single-page output; real pages added in later tasks.
  const page = doc.addPage([LANDSCAPE.w, LANDSCAPE.h])
  page.drawText('StitchGen — scaffolding', { x: 50, y: LANDSCAPE.h - 50, size: 14, font: helv })

  const bytes = await doc.save()
  return Buffer.from(bytes)
}

// ---------- shared helpers (used by later tasks) ----------

// Convert a grid row to its PDF y-coordinate.
// Grid row 0 is the top of the image; PDF y increases upward.
function cellRectY(originY, gridRows, row, cellSize) {
  return originY + (gridRows - 1 - row) * cellSize
}

module.exports = {
  generatePDF,
  // exported so tests or later tasks can reuse
  _internals: {
    LANDSCAPE, PORTRAIT,
    MARGIN_LEFT, MARGIN_TOP, MARGIN_RIGHT, MARGIN_BOTTOM,
    TILE_SIZE,
    cellRectY,
  },
}
```

- [ ] **Step 2: Install `@pdf-lib/fontkit`**

pdf-lib requires the `@pdf-lib/fontkit` add-on to embed arbitrary TTFs.

Run:
```bash
cd /Users/ido/Documents/projects/oshrat && npm install @pdf-lib/fontkit
```
Expected: package installed; `package.json` and `package-lock.json` updated.

- [ ] **Step 3: Smoke-test the scaffold with a tiny driver**

Create `/Users/ido/Documents/projects/oshrat/tmp-pdf-smoke.js`:
```javascript
const fs = require('node:fs')
const { generatePDF } = require('./lib/pdf')

const gridWidth = 4, gridHeight = 4
const indexMap = new Uint8Array(gridWidth * gridHeight)
const symbolResult = { entries: [], byPaletteIndex: [] }

generatePDF(gridWidth, gridHeight, indexMap, symbolResult, 'smoke-test').then((buf) => {
  fs.writeFileSync('/tmp/stitch-smoke.pdf', buf)
  console.log('wrote /tmp/stitch-smoke.pdf', buf.length, 'bytes')
})
```

Run:
```bash
cd /Users/ido/Documents/projects/oshrat && node tmp-pdf-smoke.js && rm tmp-pdf-smoke.js
```
Expected: logs `wrote /tmp/stitch-smoke.pdf <N>` where N is a few thousand bytes. Open the PDF in Preview (macOS) or your PDF viewer and confirm you see one page with the placeholder text. Then delete `tmp-pdf-smoke.js`.

- [ ] **Step 4: Commit**

Run:
```bash
cd /Users/ido/Documents/projects/oshrat && git add lib/pdf.js package.json package-lock.json && git commit -m "feat: scaffold PDF module with font embedding"
```

---

## Task 6: PDF — Page 1 full color chart + shared chart helpers

**Files:**
- Modify: `/Users/ido/Documents/projects/oshrat/lib/pdf.js`

We add helpers `drawGridLines`, `drawAxisLabels`, and `drawFullChart`, then wire them into `generatePDF`.

- [ ] **Step 1: Add the shared chart helpers and page-1 renderer**

Replace the entire contents of `/Users/ido/Documents/projects/oshrat/lib/pdf.js` with:
```javascript
const fs = require('node:fs')
const path = require('node:path')
const { PDFDocument, rgb, StandardFonts } = require('pdf-lib')
const fontkit = require('@pdf-lib/fontkit')

const LANDSCAPE = { w: 841.89, h: 595.28 }
const PORTRAIT  = { w: 595.28, h: 841.89 }

const MARGIN_LEFT = 50
const MARGIN_TOP = 45
const MARGIN_RIGHT = 20
const MARGIN_BOTTOM = 30
const TILE_SIZE = 80

const GRID_THIN = { width: 0.2, color: rgb(0.6, 0.6, 0.6) }
const GRID_THICK = { width: 0.5, color: rgb(0.33, 0.33, 0.33) } // ~#555
const BORDER = { width: 1, color: rgb(0.33, 0.33, 0.33) }

const DEJAVU_PATH = path.join(__dirname, 'fonts', 'DejaVuSans.ttf')

async function generatePDF(gridWidth, gridHeight, indexMap, symbolResult, chartTitle) {
  const doc = await PDFDocument.create()
  doc.registerFontkit(fontkit)

  const helv = await doc.embedFont(StandardFonts.Helvetica)
  const helvBold = await doc.embedFont(StandardFonts.HelveticaBold)
  const dejavu = await doc.embedFont(fs.readFileSync(DEJAVU_PATH))

  // Pre-validate cell size for the full-overview page (tiles are always safe).
  const chartW = LANDSCAPE.w - MARGIN_LEFT - MARGIN_RIGHT
  const chartH = LANDSCAPE.h - MARGIN_TOP - MARGIN_BOTTOM
  const cellSize = Math.min(chartW / gridWidth, chartH / gridHeight)
  if (cellSize < 2) {
    throw { status: 400, message: 'Grid too large for page. Try reducing width or height.' }
  }

  const ctx = {
    doc,
    fonts: { helv, helvBold, dejavu },
    gridWidth,
    gridHeight,
    indexMap,
    symbolResult,
    chartTitle,
  }

  // Page 1: full color chart
  const page1 = doc.addPage([LANDSCAPE.w, LANDSCAPE.h])
  drawFullChart(page1, ctx, 'color')

  const bytes = await doc.save()
  return Buffer.from(bytes)
}

function drawFullChart(page, ctx, mode) {
  const { gridWidth, gridHeight, indexMap, symbolResult, chartTitle, fonts } = ctx
  const pageW = LANDSCAPE.w
  const pageH = LANDSCAPE.h

  const chartW = pageW - MARGIN_LEFT - MARGIN_RIGHT
  const chartH = pageH - MARGIN_TOP - MARGIN_BOTTOM
  const cellSize = Math.min(chartW / gridWidth, chartH / gridHeight)

  const originX = MARGIN_LEFT
  const originY = pageH - MARGIN_TOP - gridHeight * cellSize

  // Cell fills first
  for (let row = 0; row < gridHeight; row++) {
    for (let col = 0; col < gridWidth; col++) {
      const paletteIdx = indexMap[row * gridWidth + col]
      const entry = symbolResult.byPaletteIndex[paletteIdx]
      const x = originX + col * cellSize
      const y = cellRectY(originY, gridHeight, row, cellSize)
      if (mode === 'color') {
        const { r, g, b } = entry.color
        page.drawRectangle({ x, y, width: cellSize, height: cellSize, color: rgb(r / 255, g / 255, b / 255), borderWidth: 0 })
      } else {
        // symbol mode: white fill (symbol drawing happens in a later task)
        page.drawRectangle({ x, y, width: cellSize, height: cellSize, color: rgb(1, 1, 1), borderWidth: 0 })
      }
    }
  }

  // Grid lines
  drawGridLines(page, originX, originY, cellSize, gridWidth, gridHeight, 0, 0)

  // Outer border
  page.drawRectangle({ x: originX, y: originY, width: gridWidth * cellSize, height: gridHeight * cellSize, borderColor: BORDER.color, borderWidth: BORDER.width, color: undefined })

  // Axis labels (every 10 squares)
  drawAxisLabels(page, originX, originY, cellSize, gridWidth, gridHeight, 0, 0, fonts.helv, pageH)

  // Header
  page.drawText(chartTitle, { x: MARGIN_LEFT, y: pageH - 20, size: 11, font: fonts.helvBold })
  const rightText = mode === 'color' ? 'Full Color Chart' : 'Full Symbol Chart'
  const rightWidth = fonts.helv.widthOfTextAtSize(rightText, 11)
  page.drawText(rightText, { x: pageW - MARGIN_RIGHT - rightWidth, y: pageH - 20, size: 11, font: fonts.helv })
}

function drawGridLines(page, originX, originY, cellSize, cols, rows, absColStart, absRowStart) {
  const totalW = cols * cellSize
  const totalH = rows * cellSize

  // Vertical lines (at each column boundary, plus the rightmost edge)
  for (let c = 0; c <= cols; c++) {
    const absCol = absColStart + c
    const isThick = absCol % 10 === 0
    const style = isThick ? GRID_THICK : GRID_THIN
    const x = originX + c * cellSize
    page.drawLine({ start: { x, y: originY }, end: { x, y: originY + totalH }, thickness: style.width, color: style.color })
  }
  // Horizontal lines
  for (let r = 0; r <= rows; r++) {
    const absRow = absRowStart + r
    const isThick = absRow % 10 === 0
    const style = isThick ? GRID_THICK : GRID_THIN
    const y = originY + r * cellSize
    page.drawLine({ start: { x: originX, y }, end: { x: originX + totalW, y }, thickness: style.width, color: style.color })
  }
}

function drawAxisLabels(page, originX, originY, cellSize, cols, rows, absColStart, absRowStart, font, pageH) {
  const size = 8
  // X labels along the top (row 0 is the top of the grid)
  for (let c = 0; c <= cols; c++) {
    const absCol = absColStart + c
    if (absCol % 10 !== 0) continue
    const label = String(absCol)
    const w = font.widthOfTextAtSize(label, size)
    const x = originX + c * cellSize - w / 2
    const y = originY + rows * cellSize + 4
    page.drawText(label, { x, y, size, font })
  }
  // Y labels along the left (image row 0 at the top)
  for (let r = 0; r <= rows; r++) {
    const absRow = absRowStart + r
    if (absRow % 10 !== 0) continue
    const label = String(absRow)
    const w = font.widthOfTextAtSize(label, size)
    const x = originX - 4 - w
    // Image row r sits at PDF y = originY + (rows - r) * cellSize (top edge of row r-1 / bottom edge of row r)
    const y = originY + (rows - r) * cellSize - size / 2
    page.drawText(label, { x, y, size, font })
  }
}

function cellRectY(originY, gridRows, row, cellSize) {
  return originY + (gridRows - 1 - row) * cellSize
}

module.exports = {
  generatePDF,
  _internals: {
    LANDSCAPE, PORTRAIT,
    MARGIN_LEFT, MARGIN_TOP, MARGIN_RIGHT, MARGIN_BOTTOM,
    TILE_SIZE,
    cellRectY,
    drawFullChart, drawGridLines, drawAxisLabels,
  },
}
```

- [ ] **Step 2: Smoke-test Page 1 rendering**

Create `/Users/ido/Documents/projects/oshrat/tmp-pdf-smoke.js`:
```javascript
const fs = require('node:fs')
const { quantize } = require('./lib/quantize')
const { assignSymbols } = require('./lib/symbols')
const { generatePDF } = require('./lib/pdf')

// 40x30 synthetic image: 4 quadrant colors
const W = 40, H = 30
const buf = Buffer.alloc(W * H * 3)
for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 3
    if (x < W / 2 && y < H / 2)       { buf[i] = 230; buf[i+1] = 50;  buf[i+2] = 50 }
    else if (x >= W / 2 && y < H / 2) { buf[i] = 50;  buf[i+1] = 180; buf[i+2] = 50 }
    else if (x < W / 2)               { buf[i] = 50;  buf[i+1] = 50;  buf[i+2] = 220 }
    else                              { buf[i] = 240; buf[i+1] = 240; buf[i+2] = 240 }
  }
}
const { palette, indexMap } = quantize(buf, 4)
const symbolResult = assignSymbols(palette, indexMap, W * H)
generatePDF(W, H, indexMap, symbolResult, 'smoke').then((pdf) => {
  fs.writeFileSync('/tmp/stitch-smoke.pdf', pdf)
  console.log('wrote /tmp/stitch-smoke.pdf', pdf.length)
})
```

Run:
```bash
cd /Users/ido/Documents/projects/oshrat && node tmp-pdf-smoke.js
```
Expected: logs a byte count. Open `/tmp/stitch-smoke.pdf` manually. Confirm: one landscape A4 page with a 40×30 colored grid, thin grid lines, thicker lines every 10 cells, outer border, axis labels `0, 10, 20, 30, 40` on top and `0, 10, 20, 30` on the left, header "smoke" top-left and "Full Color Chart" top-right.

Do NOT delete `tmp-pdf-smoke.js` yet — later tasks re-use it.

- [ ] **Step 3: Commit**

Run:
```bash
cd /Users/ido/Documents/projects/oshrat && git add lib/pdf.js && git commit -m "feat: render full color overview page"
```

---

## Task 7: PDF — Page 2 full symbol chart

**Files:**
- Modify: `/Users/ido/Documents/projects/oshrat/lib/pdf.js`

- [ ] **Step 1: Add symbol-drawing + background detection to `drawFullChart`, and add Page 2 in `generatePDF`**

In `/Users/ido/Documents/projects/oshrat/lib/pdf.js`:

a) At the top of `generatePDF`, after `ctx` is built and before "Page 1" is drawn, add a background-index computation:
```javascript
  ctx.backgroundIndex = detectBackground(symbolResult.byPaletteIndex)
```

b) Wire Page 2 right after Page 1:
```javascript
  // Page 2: full symbol chart
  const page2 = doc.addPage([LANDSCAPE.w, LANDSCAPE.h])
  drawFullChart(page2, ctx, 'symbol')
```

c) Replace the symbol-mode branch inside `drawFullChart` (currently just draws a white rectangle) with white fill + symbol text:

Find this block in `drawFullChart`:
```javascript
      } else {
        // symbol mode: white fill (symbol drawing happens in a later task)
        page.drawRectangle({ x, y, width: cellSize, height: cellSize, color: rgb(1, 1, 1), borderWidth: 0 })
      }
```

Replace with:
```javascript
      } else {
        page.drawRectangle({ x, y, width: cellSize, height: cellSize, color: rgb(1, 1, 1), borderWidth: 0 })
        if (ctx.backgroundIndex !== paletteIdx) {
          drawSymbol(page, x, y, cellSize, entry.symbol, fonts.dejavu)
        }
      }
```

d) Add `detectBackground` and `drawSymbol` helpers at module scope (near `cellRectY`):
```javascript
function detectBackground(byPaletteIndex) {
  let bgIdx = null
  for (const entry of byPaletteIndex) {
    if (!entry) continue
    const { r, g, b } = entry.color
    if (r > 220 && g > 220 && b > 220) {
      if (bgIdx === null || entry.pixelCount > byPaletteIndex[bgIdx].pixelCount) {
        bgIdx = entry.paletteIndex
      }
    }
  }
  return bgIdx
}

function drawSymbol(page, x, y, cellSize, symbol, font) {
  if (!symbol) return
  const fontSize = Math.max(cellSize * 0.65, 4)
  const textX = x + cellSize / 2 - fontSize * 0.3
  const textY = y + cellSize / 2 - fontSize * 0.3
  page.drawText(symbol, { x: textX, y: textY, size: fontSize, font, color: rgb(0, 0, 0) })
}
```

e) Export `detectBackground` and `drawSymbol` in `_internals`:
```javascript
  _internals: {
    LANDSCAPE, PORTRAIT,
    MARGIN_LEFT, MARGIN_TOP, MARGIN_RIGHT, MARGIN_BOTTOM,
    TILE_SIZE,
    cellRectY,
    drawFullChart, drawGridLines, drawAxisLabels,
    detectBackground, drawSymbol,
  },
```

- [ ] **Step 2: Smoke-test Page 2 rendering**

Run (reuses `tmp-pdf-smoke.js` from Task 6):
```bash
cd /Users/ido/Documents/projects/oshrat && node tmp-pdf-smoke.js
```
Open `/tmp/stitch-smoke.pdf`. Confirm:
- Page 1 unchanged (full color).
- Page 2 shows the same grid in symbols. The bottom-right quadrant (rgb 240,240,240) should be blank white cells — it exceeds the r>220/g>220/b>220 threshold and is the "background."
- Other three quadrants carry symbols.

- [ ] **Step 3: Commit**

Run:
```bash
cd /Users/ido/Documents/projects/oshrat && git add lib/pdf.js && git commit -m "feat: render full symbol overview page with background detection"
```

---

## Task 8: PDF — color & symbol tile pages

**Files:**
- Modify: `/Users/ido/Documents/projects/oshrat/lib/pdf.js`

Implements `drawTilePage` for both modes, plus the outer loop that emits tile pages. Single-tile inputs (grid ≤ 80×80) skip tile pages per the design spec (§5.3).

- [ ] **Step 1: Add `drawTilePage` and wire the tile loop**

In `/Users/ido/Documents/projects/oshrat/lib/pdf.js`:

a) Add this helper at module scope (near `drawFullChart`):
```javascript
function drawTilePage(page, ctx, opts) {
  const { mode, rowTile, colTile, tilesX, tilesY, pageNum, pagesTotal } = opts
  const { gridWidth, gridHeight, indexMap, symbolResult, chartTitle, fonts, backgroundIndex } = ctx
  const pageW = LANDSCAPE.w
  const pageH = LANDSCAPE.h

  const xStart = colTile * TILE_SIZE
  const yStart = rowTile * TILE_SIZE
  const xEnd = Math.min(xStart + TILE_SIZE, gridWidth)
  const yEnd = Math.min(yStart + TILE_SIZE, gridHeight)
  const tileW = xEnd - xStart
  const tileH = yEnd - yStart
  const sectionLabel = String.fromCharCode(65 + rowTile) + (colTile + 1)

  // --- Header (top 40pt) ---
  page.drawText('Section ' + sectionLabel, { x: MARGIN_LEFT, y: pageH - 24, size: 16, font: fonts.helvBold })

  const centerText = chartTitle + (mode === 'color' ? ' — Color Chart' : ' — Symbol Chart')
  const centerW = fonts.helv.widthOfTextAtSize(centerText, 10)
  page.drawText(centerText, { x: (pageW - centerW) / 2, y: pageH - 22, size: 10, font: fonts.helv })

  // Mini overview map at far right
  const mapX = pageW - 115
  const mapYTop = pageH - 38 + 65 // top edge (PDF y increases upward)
  const mapW = 100, mapH = 65
  page.drawRectangle({ x: mapX, y: mapYTop - mapH, width: mapW, height: mapH, borderColor: rgb(0.6, 0.6, 0.6), borderWidth: 0.5, color: undefined })
  const mapCellW = mapW / tilesX
  const mapCellH = mapH / tilesY
  for (let r = 0; r < tilesY; r++) {
    for (let c = 0; c < tilesX; c++) {
      const cellX = mapX + c * mapCellW
      const cellY = mapYTop - (r + 1) * mapCellH
      const isCurrent = (r === rowTile && c === colTile)
      page.drawRectangle({
        x: cellX, y: cellY, width: mapCellW, height: mapCellH,
        color: isCurrent ? rgb(0.23, 0.55, 0.83) : rgb(1, 1, 1),
        borderColor: rgb(0.6, 0.6, 0.6),
        borderWidth: isCurrent ? 0 : 0.3,
      })
    }
  }
  // Coords label below/left of the map
  const coordsText = `X: ${xStart}\u2013${xEnd}  Y: ${yStart}\u2013${yEnd}`
  const coordsW = fonts.helv.widthOfTextAtSize(coordsText, 9)
  page.drawText(coordsText, { x: mapX - coordsW - 8, y: pageH - 22, size: 9, font: fonts.helv })
  // Page N of M below the map
  const pageLabel = `Page ${pageNum} of ${pagesTotal}`
  const pageLabelW = fonts.helv.widthOfTextAtSize(pageLabel, 7)
  page.drawText(pageLabel, { x: mapX + (mapW - pageLabelW) / 2, y: mapYTop - mapH - 9, size: 7, font: fonts.helv })

  // --- Chart area (below header) ---
  const HEADER_H = 40
  const tileChartW = pageW - MARGIN_LEFT - 130   // right margin widened to clear the mini-map (100) + 15pt gap
  const tileChartH = pageH - HEADER_H - MARGIN_BOTTOM
  const tileCellSize = Math.min(tileChartW / tileW, tileChartH / tileH)

  const originX = MARGIN_LEFT
  // Top edge of the tile grid sits just below the header at (pageH - HEADER_H).
  // originY is the bottom edge (PDF y-origin is bottom):
  const originY = pageH - HEADER_H - tileH * tileCellSize

  for (let r = 0; r < tileH; r++) {
    for (let c = 0; c < tileW; c++) {
      const absRow = yStart + r
      const absCol = xStart + c
      const paletteIdx = indexMap[absRow * gridWidth + absCol]
      const entry = symbolResult.byPaletteIndex[paletteIdx]
      const x = originX + c * tileCellSize
      const y = cellRectY(originY, tileH, r, tileCellSize)
      if (mode === 'color') {
        const { r: cr, g: cg, b: cb } = entry.color
        page.drawRectangle({ x, y, width: tileCellSize, height: tileCellSize, color: rgb(cr / 255, cg / 255, cb / 255), borderWidth: 0 })
      } else {
        page.drawRectangle({ x, y, width: tileCellSize, height: tileCellSize, color: rgb(1, 1, 1), borderWidth: 0 })
        if (backgroundIndex !== paletteIdx) {
          drawSymbol(page, x, y, tileCellSize, entry.symbol, fonts.dejavu)
        }
      }
    }
  }

  drawGridLines(page, originX, originY, tileCellSize, tileW, tileH, xStart, yStart)

  page.drawRectangle({
    x: originX, y: originY, width: tileW * tileCellSize, height: tileH * tileCellSize,
    borderColor: BORDER.color, borderWidth: BORDER.width, color: undefined,
  })

  drawAxisLabels(page, originX, originY, tileCellSize, tileW, tileH, xStart, yStart, fonts.helv, pageH)

  // Footer
  const footer = `Page ${pageNum}`
  const footerW = fonts.helv.widthOfTextAtSize(footer, 9)
  page.drawText(footer, { x: (pageW - footerW) / 2, y: 15, size: 9, font: fonts.helv })
}
```

b) After adding Page 2 in `generatePDF`, add tile-page generation:
```javascript
  const tilesX = Math.ceil(gridWidth / TILE_SIZE)
  const tilesY = Math.ceil(gridHeight / TILE_SIZE)
  const tileCount = tilesX * tilesY
  const singleTile = tileCount === 1
  const pagesTotal = 2 + (singleTile ? 0 : 2 * tileCount) + 1

  if (!singleTile) {
    let pageNum = 3
    // Color tiles
    for (let rowTile = 0; rowTile < tilesY; rowTile++) {
      for (let colTile = 0; colTile < tilesX; colTile++) {
        const p = doc.addPage([LANDSCAPE.w, LANDSCAPE.h])
        drawTilePage(p, ctx, { mode: 'color', rowTile, colTile, tilesX, tilesY, pageNum, pagesTotal })
        pageNum++
      }
    }
    // Symbol tiles
    for (let rowTile = 0; rowTile < tilesY; rowTile++) {
      for (let colTile = 0; colTile < tilesX; colTile++) {
        const p = doc.addPage([LANDSCAPE.w, LANDSCAPE.h])
        drawTilePage(p, ctx, { mode: 'symbol', rowTile, colTile, tilesX, tilesY, pageNum, pagesTotal })
        pageNum++
      }
    }
  }
  // NOTE: legend page is added in Task 9.
```

c) Export `drawTilePage` in `_internals`:
```javascript
    drawFullChart, drawTilePage, drawGridLines, drawAxisLabels,
    detectBackground, drawSymbol,
```

- [ ] **Step 2: Smoke-test tile pages with a multi-tile grid**

Replace the contents of `/Users/ido/Documents/projects/oshrat/tmp-pdf-smoke.js` with:
```javascript
const fs = require('node:fs')
const { quantize } = require('./lib/quantize')
const { assignSymbols } = require('./lib/symbols')
const { generatePDF } = require('./lib/pdf')

// 180x100 — forces tilesX=3, tilesY=2 = 6 tiles (12 tile pages total)
const W = 180, H = 100
const buf = Buffer.alloc(W * H * 3)
for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 3
    buf[i]     = (x * 200 / W) | 0
    buf[i + 1] = ((x + y) * 150 / (W + H)) | 0
    buf[i + 2] = (y * 200 / H) | 0
  }
}
const { palette, indexMap } = quantize(buf, 12)
const symbolResult = assignSymbols(palette, indexMap, W * H)
generatePDF(W, H, indexMap, symbolResult, 'tiles-smoke').then((pdf) => {
  fs.writeFileSync('/tmp/stitch-smoke.pdf', pdf)
  console.log('wrote /tmp/stitch-smoke.pdf', pdf.length)
})
```

Run:
```bash
cd /Users/ido/Documents/projects/oshrat && node tmp-pdf-smoke.js
```
Open `/tmp/stitch-smoke.pdf`. Expect:
- Page 1: full color gradient
- Page 2: full symbol gradient
- Pages 3–8: color tiles labeled "Section A1, A2, A3, B1, B2, B3"
- Pages 9–14: symbol tiles (same labels)
- Each tile header shows absolute coordinates (`X: 0–80  Y: 0–80`, `X: 80–160  Y: 0–80`, etc.)
- Mini map in each header highlights the current tile in blue
- Axis labels on each tile use absolute coordinates (e.g. tile A2 shows `80, 90, 100, 110, …, 160` on the X axis)

- [ ] **Step 3: Smoke-test the single-tile case**

Edit `tmp-pdf-smoke.js` — change the top to `const W = 60, H = 60` and drop `colorCount` to 6. Run again. Expected: PDF has only 2 pages (full color + full symbol) — no tile pages. Legend is not yet implemented.

- [ ] **Step 4: Commit**

Run:
```bash
cd /Users/ido/Documents/projects/oshrat && git add lib/pdf.js && git commit -m "feat: render color and symbol tile pages"
```

---

## Task 9: PDF — legend page

**Files:**
- Modify: `/Users/ido/Documents/projects/oshrat/lib/pdf.js`

- [ ] **Step 1: Add `drawLegendPage` and wire it as the final page**

In `/Users/ido/Documents/projects/oshrat/lib/pdf.js`:

a) Add the helper at module scope:
```javascript
function drawLegendPage(doc, paletteEntries, chartTitle, fonts) {
  const orientation = paletteEntries.length <= 25 ? PORTRAIT : LANDSCAPE
  const pageW = orientation.w
  const pageH = orientation.h

  const COL_W = { swatch: 20, symbol: 20, hex: 55, r: 25, g: 25, b: 25, count: 45, pct: 35 }
  const ROW_HEIGHT = 18
  const BODY_SIZE = 9
  const TITLE_SIZE = 14
  const SUB_SIZE = 10

  const marginX = 40
  const tableX = marginX
  const colOrder = ['swatch', 'symbol', 'hex', 'r', 'g', 'b', 'count', 'pct']
  const colLabels = { swatch: '', symbol: 'Sym', hex: 'Hex', r: 'R', g: 'G', b: 'B', count: 'Count', pct: '%' }

  // Compute x-offset per column
  const colX = {}
  {
    let x = tableX
    for (const k of colOrder) { colX[k] = x; x += COL_W[k] }
  }

  function drawPageChrome(page, isFirst) {
    if (isFirst) {
      page.drawText('Color Key', { x: marginX, y: pageH - 40, size: TITLE_SIZE, font: fonts.helvBold })
      page.drawText(chartTitle, { x: marginX, y: pageH - 58, size: SUB_SIZE, font: fonts.helv })
    }
    // Header row
    const headerY = isFirst ? (pageH - 80) : (pageH - 40)
    page.drawRectangle({
      x: tableX, y: headerY - ROW_HEIGHT + 4,
      width: colOrder.reduce((s, k) => s + COL_W[k], 0),
      height: ROW_HEIGHT,
      color: rgb(0.2, 0.2, 0.2),
    })
    for (const k of colOrder) {
      const label = colLabels[k]
      if (!label) continue
      page.drawText(label, {
        x: colX[k] + 3, y: headerY - ROW_HEIGHT + 10,
        size: BODY_SIZE, font: fonts.helvBold, color: rgb(1, 1, 1),
      })
    }
    return headerY - ROW_HEIGHT // y where the first data row will be drawn
  }

  let page = doc.addPage([pageW, pageH])
  let nextRowY = drawPageChrome(page, true)  // top y for the next row to draw

  for (let i = 0; i < paletteEntries.length; i++) {
    // Paginate if this row wouldn't fit above the 30pt bottom margin
    if (nextRowY < 30) {
      page = doc.addPage([pageW, pageH])
      nextRowY = drawPageChrome(page, false)
    }
    drawRow(page, paletteEntries[i], colX, COL_W, ROW_HEIGHT, BODY_SIZE, fonts, i, nextRowY)
    nextRowY -= ROW_HEIGHT
  }
}

function drawRow(page, entry, colX, COL_W, ROW_HEIGHT, BODY_SIZE, fonts, rowIndex, topY) {
  const y = topY
  // Alternating background
  const bg = rowIndex % 2 === 0 ? rgb(1, 1, 1) : rgb(0.96, 0.96, 0.96)
  const totalW = Object.values(COL_W).reduce((s, v) => s + v, 0)
  page.drawRectangle({ x: colX.swatch, y: y - ROW_HEIGHT + 4, width: totalW, height: ROW_HEIGHT, color: bg, borderWidth: 0 })

  // Swatch
  const sw = 12
  const { r, g, b } = entry.color
  page.drawRectangle({
    x: colX.swatch + (COL_W.swatch - sw) / 2,
    y: y - ROW_HEIGHT + 4 + (ROW_HEIGHT - sw) / 2,
    width: sw, height: sw,
    color: rgb(r / 255, g / 255, b / 255),
    borderColor: rgb(0.6, 0.6, 0.6), borderWidth: 0.3,
  })
  // Symbol (DejaVu Sans at 12pt)
  const symW = fonts.dejavu.widthOfTextAtSize(entry.symbol, 12)
  page.drawText(entry.symbol, {
    x: colX.symbol + (COL_W.symbol - symW) / 2,
    y: y - ROW_HEIGHT + 8,
    size: 12, font: fonts.dejavu,
  })
  // Hex
  page.drawText(entry.hexCode, { x: colX.hex + 3, y: y - ROW_HEIGHT + 10, size: BODY_SIZE, font: fonts.helv })
  // R, G, B
  page.drawText(String(r), { x: colX.r + 3, y: y - ROW_HEIGHT + 10, size: BODY_SIZE, font: fonts.helv })
  page.drawText(String(g), { x: colX.g + 3, y: y - ROW_HEIGHT + 10, size: BODY_SIZE, font: fonts.helv })
  page.drawText(String(b), { x: colX.b + 3, y: y - ROW_HEIGHT + 10, size: BODY_SIZE, font: fonts.helv })
  // Count
  page.drawText(String(entry.pixelCount), { x: colX.count + 3, y: y - ROW_HEIGHT + 10, size: BODY_SIZE, font: fonts.helv })
  // Percentage
  page.drawText(entry.percentage.toFixed(1) + '%', { x: colX.pct + 3, y: y - ROW_HEIGHT + 10, size: BODY_SIZE, font: fonts.helv })
}
```

b) At the end of `generatePDF`, before `doc.save()`, add:
```javascript
  // Final page: legend
  drawLegendPage(doc, symbolResult.entries, chartTitle, { helv, helvBold, dejavu })
```

c) Export `drawLegendPage` in `_internals`:
```javascript
    drawFullChart, drawTilePage, drawLegendPage, drawGridLines, drawAxisLabels,
    detectBackground, drawSymbol,
```

- [ ] **Step 2: Smoke-test the legend**

Using the existing `tmp-pdf-smoke.js` (180×100 multi-tile case, 12 colors), run:
```bash
cd /Users/ido/Documents/projects/oshrat && node tmp-pdf-smoke.js
```

Open `/tmp/stitch-smoke.pdf`. Confirm the **last page** is a legend in **portrait orientation** (12 ≤ 25 threshold), with:
- Title "Color Key" top-left, subtitle "tiles-smoke" below it
- Dark header row with white text: Sym, Hex, R, G, B, Count, %
- 12 data rows with alternating white/gray backgrounds
- Each row has: colored swatch, symbol (DejaVu glyphs render correctly), hex, RGB, count, percentage
- Rows sum to 100%

- [ ] **Step 3: Smoke-test legend pagination (>25 colors → landscape)**

Temporarily edit `tmp-pdf-smoke.js` to use `quantize(buf, 30)` and 200×200 dimensions. Run. Confirm the legend page is **landscape** and, if needed, spills onto a second page with the header row repeated.

- [ ] **Step 4: Revert `tmp-pdf-smoke.js` to a small sanity-check version for the next task and delete it**

Run:
```bash
rm /Users/ido/Documents/projects/oshrat/tmp-pdf-smoke.js
```

- [ ] **Step 5: Commit**

Run:
```bash
cd /Users/ido/Documents/projects/oshrat && git add lib/pdf.js && git commit -m "feat: render color legend page"
```

---

## Task 10: `server.js` — Express pipeline

**Files:**
- Create: `/Users/ido/Documents/projects/oshrat/server.js`
- Create: `/Users/ido/Documents/projects/oshrat/public/.gitkeep` (placeholder; real `index.html` in Task 11)

- [ ] **Step 1: Create the `public/` directory and placeholder**

Run:
```bash
mkdir -p /Users/ido/Documents/projects/oshrat/public && touch /Users/ido/Documents/projects/oshrat/public/.gitkeep
```

- [ ] **Step 2: Write `server.js`**

Create `/Users/ido/Documents/projects/oshrat/server.js`:
```javascript
const path = require('node:path')
const express = require('express')
const multer = require('multer')
const sharp = require('sharp')
const { quantize } = require('./lib/quantize')
const { assignSymbols } = require('./lib/symbols')
const { generatePDF } = require('./lib/pdf')

const app = express()
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } })

app.use(express.static(path.join(__dirname, 'public')))

app.post('/api/generate', (req, res, next) => {
  upload.single('image')(req, res, (err) => {
    if (err) return next(err)
    handleGenerate(req, res).catch(next)
  })
})

async function handleGenerate(req, res) {
  // Validation: file present → dimensions → colors
  if (!req.file) throw { status: 400, message: 'No image file provided.' }

  const reqW = parseInt(req.body.width, 10)
  const reqH = parseInt(req.body.height, 10)
  if (!Number.isFinite(reqW) || !Number.isFinite(reqH) || reqW < 20 || reqW > 300 || reqH < 20 || reqH > 300) {
    throw { status: 400, message: 'Width and height must be between 20 and 300.' }
  }

  const colors = parseInt(req.body.colors, 10)
  if (!Number.isFinite(colors) || colors < 2 || colors > 50) {
    throw { status: 400, message: 'Colors must be between 2 and 50.' }
  }

  const chartTitle = titleFromFilename(req.file.originalname)

  console.time('sharp-resize')
  let rawPixels, actualW, actualH
  try {
    const { data, info } = await sharp(req.file.buffer)
      .flatten({ background: { r: 128, g: 128, b: 128 } })
      .resize(reqW, reqH, { fit: 'inside' })
      .raw()
      .toBuffer({ resolveWithObject: true })
    rawPixels = data
    actualW = info.width
    actualH = info.height
  } catch (_) {
    throw { status: 500, message: 'Failed to process image.' }
  }
  console.timeEnd('sharp-resize')

  console.time('quantize')
  const { palette, indexMap } = quantize(rawPixels, colors)
  console.timeEnd('quantize')

  console.time('assignSymbols')
  const symbolResult = assignSymbols(palette, indexMap, actualW * actualH)
  console.timeEnd('assignSymbols')

  console.time('generatePDF')
  let pdfBuffer
  try {
    pdfBuffer = await generatePDF(actualW, actualH, indexMap, symbolResult, chartTitle)
  } catch (err) {
    if (err && err.status) throw err
    throw { status: 500, message: 'Failed to generate PDF.' }
  }
  console.timeEnd('generatePDF')

  res.setHeader('Content-Type', 'application/pdf')
  res.setHeader('Content-Disposition', 'attachment; filename="crossstitch-chart.pdf"')
  res.send(pdfBuffer)
}

function titleFromFilename(name) {
  if (!name) return 'Cross Stitch Chart'
  const parsed = path.parse(name)
  return parsed.name || 'Cross Stitch Chart'
}

// Error-handling middleware — must have 4 args to be recognized as an error handler
app.use((err, req, res, next) => {
  if (err && err.code === 'LIMIT_FILE_SIZE') {
    return res.status(400).json({ message: 'File too large. Maximum 10MB.' })
  }
  if (err && typeof err.status === 'number' && typeof err.message === 'string') {
    return res.status(err.status).json({ message: err.message })
  }
  console.error('Unhandled error:', err)
  res.status(500).json({ message: 'Internal server error.' })
})

const PORT = process.env.PORT || 3000
app.listen(PORT, () => {
  console.log('StitchGen listening on http://localhost:' + PORT)
})
```

- [ ] **Step 3: Start the server in the background and verify it listens**

Run:
```bash
cd /Users/ido/Documents/projects/oshrat && (node server.js &) ; sleep 2 ; curl -s -o /tmp/stitch-index.html -w "HTTP %{http_code}\n" http://localhost:3000/
```
Expected: `HTTP 404` (no `index.html` yet) or `HTTP 200` with an empty `.gitkeep` response. The point is the server is up.

Now stop it:
```bash
pkill -f "node server.js"
```

- [ ] **Step 4: Manually test `/api/generate` with a sample image**

Download a small test image (or use any local PNG/JPG). From `/Users/ido/Documents/projects/oshrat`:
```bash
cd /Users/ido/Documents/projects/oshrat && (node server.js &) ; sleep 2

# Pick any small test image on disk. E.g., use sharp itself to make one:
node -e "const sharp=require('sharp'); sharp({create:{width:200,height:150,channels:3,background:{r:200,g:80,b:80}}}).png().toFile('/tmp/test.png').then(()=>console.log('made'))"

curl -sS -o /tmp/stitch-out.pdf -w "HTTP %{http_code}\n" \
  -F "image=@/tmp/test.png" \
  -F "width=60" -F "height=60" -F "colors=6" \
  http://localhost:3000/api/generate

pkill -f "node server.js"
file /tmp/stitch-out.pdf
```

Expected: `HTTP 200`, `file` reports `PDF document`. Open the PDF — it should have 2 overview pages + legend (60×60 resized `inside` a 200×150 image → 60×45 → 1 tile → tile pages skipped).

- [ ] **Step 5: Manually test validation errors**

With the server running, try each error case:
```bash
cd /Users/ido/Documents/projects/oshrat && (node server.js &) ; sleep 2

# No file
curl -sS -w "\nHTTP %{http_code}\n" -X POST http://localhost:3000/api/generate \
  -F "width=80" -F "height=80" -F "colors=16"

# Bad dimensions
curl -sS -w "\nHTTP %{http_code}\n" -F "image=@/tmp/test.png" -F "width=5" -F "height=80" -F "colors=16" \
  http://localhost:3000/api/generate

# Bad colors
curl -sS -w "\nHTTP %{http_code}\n" -F "image=@/tmp/test.png" -F "width=80" -F "height=80" -F "colors=1" \
  http://localhost:3000/api/generate

pkill -f "node server.js"
```

Expected: each returns HTTP 400 and a JSON body with the exact message from the error table in the design spec §7.

- [ ] **Step 6: Commit**

Run:
```bash
cd /Users/ido/Documents/projects/oshrat && git add server.js public/.gitkeep && git commit -m "feat: express pipeline wiring with validation and error handling"
```

---

## Task 11: `public/index.html` — frontend UI

**Files:**
- Create: `/Users/ido/Documents/projects/oshrat/public/index.html`
- Delete: `/Users/ido/Documents/projects/oshrat/public/.gitkeep`

- [ ] **Step 1: Write the frontend**

Create `/Users/ido/Documents/projects/oshrat/public/index.html`:
```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>StitchGen</title>
  <style>
    * { box-sizing: border-box; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: #f7f7f9; color: #222; margin: 0; padding: 32px 16px;
    }
    .container { max-width: 620px; margin: 0 auto; }
    h1 { margin-top: 0; font-size: 24px; }
    section { background: #fff; border: 1px solid #e2e2e8; border-radius: 8px; padding: 24px; margin-bottom: 16px; }
    .drop-zone {
      border: 2px dashed #bbb; border-radius: 8px; padding: 40px; text-align: center;
      cursor: pointer; transition: border-color 0.15s, background 0.15s;
    }
    .drop-zone.drag { border-color: #3a8dd9; background: #eaf3fb; }
    .drop-zone input[type=file] { display: none; }
    .preview img { max-width: 100%; max-height: 220px; border: 1px solid #ddd; margin-top: 12px; }
    .preview .filename { margin-top: 8px; font-size: 13px; color: #555; }
    .field { display: flex; align-items: center; gap: 12px; margin-bottom: 12px; }
    .field label { flex: 0 0 140px; font-size: 14px; }
    .field input[type=number], .field input[type=range] { flex: 1; }
    .field .value { min-width: 36px; text-align: right; font-variant-numeric: tabular-nums; }
    button {
      font: inherit; padding: 10px 16px; border-radius: 6px; border: 1px solid #3a8dd9;
      background: #3a8dd9; color: #fff; cursor: pointer; margin-right: 8px;
    }
    button.secondary { background: #fff; color: #3a8dd9; }
    button:disabled { opacity: 0.5; cursor: not-allowed; }
    .err { color: #b00020; margin-top: 12px; }
    .est { margin: 16px 0; font-size: 14px; color: #555; }
    .status { margin-top: 16px; font-size: 14px; color: #3a8dd9; }
    .spinner {
      width: 24px; height: 24px; border: 3px solid #e6e6ee; border-top-color: #3a8dd9;
      border-radius: 50%; animation: spin 0.8s linear infinite; display: inline-block; vertical-align: middle; margin-right: 8px;
    }
    @keyframes spin { to { transform: rotate(360deg); } }
    [hidden] { display: none !important; }
  </style>
</head>
<body>
  <div class="container">
    <h1>StitchGen</h1>

    <section id="step1">
      <h2>1. Upload an image</h2>
      <div class="drop-zone" id="dropZone">
        <p>Drag & drop an image here, or click to browse</p>
        <input type="file" id="fileInput" accept="image/*" />
      </div>
      <div class="preview" id="preview" hidden>
        <img id="previewImg" alt="preview" />
        <div class="filename" id="filename"></div>
      </div>
      <div class="err" id="uploadErr" hidden></div>
      <div style="margin-top: 16px;">
        <button id="toStep2" disabled>Next</button>
      </div>
    </section>

    <section id="step2" hidden>
      <h2>2. Configure</h2>
      <div class="field">
        <label for="widthInput">Grid Width</label>
        <input type="number" id="widthInput" min="20" max="300" value="80" />
      </div>
      <div class="field">
        <label for="heightInput">Grid Height</label>
        <input type="number" id="heightInput" min="20" max="300" value="80" />
      </div>
      <div class="field">
        <label for="colorsInput">Colors</label>
        <input type="range" id="colorsInput" min="2" max="50" value="16" />
        <span class="value" id="colorsValue">16</span>
      </div>
      <div class="est" id="estimate"></div>
      <button id="backTo1" class="secondary">Back</button>
      <button id="generate">Generate PDF</button>
    </section>

    <section id="step3" hidden>
      <h2>3. Result</h2>
      <div id="processing" aria-live="polite" hidden>
        <span class="spinner"></span>
        <span id="statusMsg">Resizing image…</span>
      </div>
      <div id="success" hidden>
        <p>Done! Download started.</p>
        <button id="startOverSuccess">Start Over</button>
      </div>
      <div id="failure" hidden>
        <p class="err" id="errMsg"></p>
        <button id="tryAgain">Try Again</button>
      </div>
    </section>
  </div>

  <script>
    const state = {
      step: 1,
      file: null,
      previewUrl: null,
      width: 80,
      height: 80,
      colors: 16,
      status: 'idle',
      errorMessage: null,
    }

    const $ = (id) => document.getElementById(id)
    const els = {
      step1: $('step1'), step2: $('step2'), step3: $('step3'),
      dropZone: $('dropZone'), fileInput: $('fileInput'),
      preview: $('preview'), previewImg: $('previewImg'), filename: $('filename'),
      uploadErr: $('uploadErr'),
      toStep2: $('toStep2'),
      widthInput: $('widthInput'), heightInput: $('heightInput'),
      colorsInput: $('colorsInput'), colorsValue: $('colorsValue'),
      estimate: $('estimate'),
      backTo1: $('backTo1'), generate: $('generate'),
      processing: $('processing'), statusMsg: $('statusMsg'),
      success: $('success'), startOverSuccess: $('startOverSuccess'),
      failure: $('failure'), errMsg: $('errMsg'), tryAgain: $('tryAgain'),
    }

    function setState(patch) { Object.assign(state, patch); render() }

    function render() {
      els.step1.hidden = state.step !== 1
      els.step2.hidden = state.step !== 2
      els.step3.hidden = state.step !== 3

      // Step 1
      if (state.file && state.previewUrl) {
        els.preview.hidden = false
        els.previewImg.src = state.previewUrl
        els.filename.textContent = state.file.name
      } else {
        els.preview.hidden = true
      }
      els.toStep2.disabled = !state.file

      // Step 2
      els.widthInput.value = state.width
      els.heightInput.value = state.height
      els.colorsInput.value = state.colors
      els.colorsValue.textContent = state.colors
      els.estimate.textContent = 'Your PDF will have approximately ' + estimatePages() + ' pages.'

      // Step 3
      els.processing.hidden = state.status !== 'processing'
      els.success.hidden = state.status !== 'success'
      els.failure.hidden = state.status !== 'error'
      if (state.errorMessage) els.errMsg.textContent = state.errorMessage
    }

    function estimatePages() {
      const tilesX = Math.ceil(state.width / 80)
      const tilesY = Math.ceil(state.height / 80)
      const tiles = tilesX * tilesY
      return 2 + (tiles === 1 ? 0 : 2 * tiles) + 1
    }

    // ---------- Step 1: upload ----------
    function handleFile(file) {
      els.uploadErr.hidden = true
      if (!file.type.startsWith('image/')) {
        els.uploadErr.textContent = 'Please select an image file.'
        els.uploadErr.hidden = false
        return
      }
      if (file.size > 10 * 1024 * 1024) {
        els.uploadErr.textContent = 'File too large. Maximum 10MB.'
        els.uploadErr.hidden = false
        return
      }
      if (state.previewUrl) URL.revokeObjectURL(state.previewUrl)
      setState({ file, previewUrl: URL.createObjectURL(file) })
    }

    els.dropZone.addEventListener('click', () => els.fileInput.click())
    els.fileInput.addEventListener('change', (e) => {
      if (e.target.files && e.target.files[0]) handleFile(e.target.files[0])
    })
    els.dropZone.addEventListener('dragover', (e) => { e.preventDefault(); els.dropZone.classList.add('drag') })
    els.dropZone.addEventListener('dragleave', () => els.dropZone.classList.remove('drag'))
    els.dropZone.addEventListener('drop', (e) => {
      e.preventDefault(); els.dropZone.classList.remove('drag')
      if (e.dataTransfer.files && e.dataTransfer.files[0]) handleFile(e.dataTransfer.files[0])
    })
    els.toStep2.addEventListener('click', () => setState({ step: 2 }))

    // ---------- Step 2: configure ----------
    els.widthInput.addEventListener('input', (e) => setState({ width: clampInt(e.target.value, 20, 300, 80) }))
    els.heightInput.addEventListener('input', (e) => setState({ height: clampInt(e.target.value, 20, 300, 80) }))
    els.colorsInput.addEventListener('input', (e) => setState({ colors: clampInt(e.target.value, 2, 50, 16) }))
    els.backTo1.addEventListener('click', () => setState({ step: 1 }))
    els.generate.addEventListener('click', submit)

    function clampInt(v, lo, hi, fallback) {
      const n = parseInt(v, 10)
      if (!Number.isFinite(n)) return fallback
      return Math.min(hi, Math.max(lo, n))
    }

    // ---------- Step 3: submit ----------
    let statusTimer = null
    async function submit() {
      setState({ step: 3, status: 'processing', errorMessage: null })

      const messages = ['Resizing image…', 'Quantizing colors…', 'Generating charts…', 'Building PDF…']
      let idx = 0
      els.statusMsg.textContent = messages[idx]
      statusTimer = setInterval(() => {
        if (idx < messages.length - 1) {
          idx++
          els.statusMsg.textContent = messages[idx]
        } else {
          clearInterval(statusTimer); statusTimer = null
        }
      }, 1500)

      const fd = new FormData()
      fd.append('image', state.file)
      fd.append('width', state.width)
      fd.append('height', state.height)
      fd.append('colors', state.colors)

      try {
        const res = await fetch('/api/generate', { method: 'POST', body: fd })
        if (!res.ok) {
          const err = await res.json().catch(() => ({ message: 'Unknown error' }))
          throw new Error(err.message)
        }
        const blob = await res.blob()
        const url = URL.createObjectURL(blob)
        const a = document.createElement('a')
        a.href = url
        a.download = 'crossstitch-chart.pdf'
        document.body.appendChild(a)
        a.click()
        a.remove()
        URL.revokeObjectURL(url)
        setState({ status: 'success' })
      } catch (e) {
        setState({ status: 'error', errorMessage: e.message || String(e) })
      } finally {
        if (statusTimer) { clearInterval(statusTimer); statusTimer = null }
      }
    }

    els.startOverSuccess.addEventListener('click', () => {
      if (state.previewUrl) URL.revokeObjectURL(state.previewUrl)
      Object.assign(state, { step: 1, file: null, previewUrl: null, width: 80, height: 80, colors: 16, status: 'idle', errorMessage: null })
      els.fileInput.value = ''
      render()
    })
    els.tryAgain.addEventListener('click', () => setState({ step: 2, status: 'idle', errorMessage: null }))

    render()
  </script>
</body>
</html>
```

- [ ] **Step 2: Remove the placeholder and start the server**

Run:
```bash
cd /Users/ido/Documents/projects/oshrat && git rm -f public/.gitkeep
(node server.js &) ; sleep 2
```

- [ ] **Step 3: Manually test the UI in a browser**

Open `http://localhost:3000/` in your browser. Walk through:

1. **Step 1 — Upload:**
   - Drag any image onto the drop zone. Preview appears, "Next" activates.
   - Click "Next" → Step 2 shows.
   - Try an oversized file (>10MB) — inline error "File too large. Maximum 10MB."
   - Try a text file (`.txt`) — inline error "Please select an image file."
2. **Step 2 — Configure:**
   - Adjust Width/Height/Colors. Page-count estimate updates live.
   - Example: 80×80, 16 colors → "approximately 3 pages" (single tile).
   - Example: 160×160, 16 colors → "approximately 11 pages" (2+2×4+1).
   - Click "Back" → returns to Step 1 with the file still loaded; click "Next" again to advance.
   - Click "Generate PDF" → Step 3.
3. **Step 3 — Processing/Result:**
   - Status messages cycle every 1.5s and park on "Building PDF…".
   - On success: browser downloads `crossstitch-chart.pdf`. Open it and verify it has the expected pages.
   - Click "Start Over" → returns to Step 1 with state reset.
   - Force an error: generate with `width=301` (bypass via DevTools, or modify the input's `max` attr temporarily). Verify error is shown red and "Try Again" returns to Step 2.

Stop the server:
```bash
pkill -f "node server.js"
```

- [ ] **Step 4: Commit**

Run:
```bash
cd /Users/ido/Documents/projects/oshrat && git add public/index.html && git commit -m "feat: upload/configure/result frontend UI"
```
(The `.gitkeep` removal was already staged by `git rm -f` in Step 2.)

---

## Task 12: End-to-end verification pass

**Files:** (none — verification only)

Walk through each end-to-end scenario and confirm expected behavior.

- [ ] **Step 1: Start the server and open the UI**

Run:
```bash
cd /Users/ido/Documents/projects/oshrat && (node server.js &) ; sleep 2
open http://localhost:3000/
```

- [ ] **Step 2: Scenario A — small square image, single tile**

Upload a small image (e.g., 200×200 px). Set Width=60, Height=60, Colors=8. Generate.
Expected PDF: 3 pages — full color, full symbol, legend. No tile pages.

- [ ] **Step 3: Scenario B — landscape image, aspect-preserving resize**

Upload a landscape image (wider than tall). Set Width=80, Height=80. The `fit: 'inside'` behavior should produce a grid smaller than 80 in the shorter dimension (e.g., 80×45 for a 16:9 image). Generate.
Expected PDF: 3 pages (still single tile); page 1 shows a non-square chart with axis labels matching the actual dimensions, not 80×80.

- [ ] **Step 4: Scenario C — large grid, multi-tile**

Upload any image. Set Width=200, Height=120, Colors=20. Generate.
Expected PDF: 2 overview + 2×(ceil(200/80)×ceil(120/80)) = 2 + 2×(3×2) = 14 tile pages + 1 legend = **17 pages**. Tile section labels: A1..A3, B1..B3. Legend has 20 rows (portrait orientation since 20 ≤ 25).

- [ ] **Step 5: Scenario D — grid-too-large error**

Set Width=300, Height=300, Colors=16. Generate.
Expected: error message in Step 3 — `"Grid too large for page. Try reducing width or height."` (cellSize for 300×300 on landscape A4 chart area = min(771.89/300, 519.98/300) ≈ 1.73, below the 2pt threshold).

- [ ] **Step 6: Scenario E — oversized file (server-side enforcement)**

Open DevTools → Network tab. Bypass client-side file-size check by calling `fetch('/api/generate', ...)` manually with a file ≥10MB, or use curl directly:
```bash
# Generate an oversized test file
dd if=/dev/urandom of=/tmp/big.bin bs=1M count=12 2>/dev/null
curl -sS -w "\nHTTP %{http_code}\n" -F "image=@/tmp/big.bin" -F "width=80" -F "height=80" -F "colors=16" http://localhost:3000/api/generate
```
Expected: HTTP 400 with `{"message":"File too large. Maximum 10MB."}`.

- [ ] **Step 7: Shut down and commit verification notes (optional)**

Run:
```bash
pkill -f "node server.js"
```

No code changes expected here. If you noticed layout issues in any of the scenarios, go back to the relevant task and fix inline; then re-run this task.

- [ ] **Step 8: Unit tests still pass**

Run:
```bash
cd /Users/ido/Documents/projects/oshrat && npm test
```
Expected: all quantize + symbols tests pass.

- [ ] **Step 9: Final tag (optional)**

If everything looks good, tag the release:
```bash
cd /Users/ido/Documents/projects/oshrat && git tag -a v1.0.0 -m "StitchGen v1.0.0 — initial release"
```

---

## Self-Review Checklist

Before finishing: reviewer verifies each spec requirement has a task.

- Stack / project structure / package.json → Task 1 ✓
- DejaVu Sans bundling → Task 2 ✓
- `lib/quantize.js` (median-cut) + tests → Task 3 ✓
- `lib/symbols.js` (`{entries, byPaletteIndex}`) + tests → Task 4 ✓
- `lib/pdf.js` scaffold + font embedding → Task 5 ✓
- Page 1 full color chart + grid + axis labels + header → Task 6 ✓
- Page 2 full symbol chart + background detection → Task 7 ✓
- Color + symbol tile pages (half-open range labels, mini-map, page N of M) + single-tile skip → Task 8 ✓
- Legend page (portrait/landscape based on count, pagination) → Task 9 ✓
- Express server + multer + validation + error handler + sharp pipeline with `fit: 'inside'` and mid-gray flatten → Task 10 ✓
- Frontend: 3-step UI, drag-drop, client validation, Back button, cycling status that stops on last msg, download, Start Over / Try Again → Task 11 ✓
- End-to-end manual verification → Task 12 ✓

Error table from spec §7: No file → Task 10 step 5; >10MB → Task 12 scenario E; bad dimensions / colors → Task 10 step 5; grid-too-large → Task 12 scenario D; sharp/pdf 500s → error-handler in Task 10.
