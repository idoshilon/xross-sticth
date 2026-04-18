# StitchGen — Design

**Date:** 2026-04-18
**Status:** Approved for implementation planning

A local-only full-stack web app that turns an uploaded image into a printable cross-stitch chart PDF (overview + tiled sections + color legend).

---

## 1. Stack

- **Runtime:** Node.js (local server, single user)
- **Backend:** Express 4.x
- **Frontend:** Single static HTML file, vanilla JS, no build step
- **Image processing:** `sharp` ^0.33
- **PDF generation:** `pdf-lib` ^1.17
- **Upload:** `multer` ^1.4 (memory storage, 10MB cap)
- **Port:** 3000 (or `PORT` env)

---

## 2. Project Structure

```
stitch-gen/
├── server.js              Express app + /api/generate route + pipeline orchestration
├── public/
│   └── index.html         Full frontend (HTML + CSS + JS inline)
├── lib/
│   ├── quantize.js        median-cut → { palette, indexMap }
│   ├── symbols.js         pixel-frequency → { entries, byPaletteIndex }
│   ├── pdf.js             all pdf-lib rendering
│   └── fonts/
│       └── DejaVuSans.ttf Bundled Unicode font for symbol rendering
├── test/
│   ├── quantize.test.js   node:test
│   └── symbols.test.js    node:test
├── package.json
└── .gitignore             node_modules/, *.log, .DS_Store, .env
```

### 2.1 package.json

```json
{
  "name": "stitch-gen",
  "version": "1.0.0",
  "type": "commonjs",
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

Run with `npm install && npm run dev`.

---

## 3. Architecture

Flat, linear pipeline. Each lib module is pure (no I/O, no globals) and takes data in / returns data out. `server.js` orchestrates the sequence.

### 3.1 Pipeline (POST /api/generate)

1. Parse multer upload + form fields.
2. Validate inputs (see §7 Error Handling).
3. **Resize** via sharp:
   `sharp(buffer).flatten({ background: { r: 128, g: 128, b: 128 } }).resize(reqW, reqH, { fit: 'inside' }).raw().toBuffer({ resolveWithObject: true })`
   where `reqW`, `reqH` are the parsed `width` / `height` form fields.
   - `flatten` onto mid-gray so transparent pixels become a neutral color, treated as normal cells (not blanked as "paper" on the symbol page).
   - `fit: 'inside'` preserves the image's aspect ratio. The actual output grid (`info.width`, `info.height`) may be **smaller than requested in one dimension** (e.g. reqW=80, reqH=80 on a 2:1 landscape image → 80×40 output).
   - All downstream steps use `actualW = info.width`, `actualH = info.height` — not `reqW` / `reqH`.
4. **Quantize** → `{ palette, indexMap }`.
5. **Assign symbols** → `{ entries, byPaletteIndex }`.
6. **Generate PDF** → `Buffer`.
7. `res.send(pdfBuffer)` with `Content-Type: application/pdf` and `Content-Disposition: attachment; filename="crossstitch-chart.pdf"`.

Each step is `console.time` / `console.timeEnd` bracketed.

### 3.2 Module Contracts

```js
// lib/quantize.js
function quantize(pixels /* Buffer, raw RGB, 3 bytes/pixel */, colorCount) {
  return { palette: Array<{r,g,b}>, indexMap: Uint8Array }
}

// lib/symbols.js
function assignSymbols(palette, indexMap, totalPixels) {
  return {
    entries: PaletteEntry[],         // sorted by pixelCount DESC
    byPaletteIndex: PaletteEntry[],  // indexed by original palette index (for lookup from indexMap)
  }
}
// PaletteEntry = { color:{r,g,b}, paletteIndex, symbol, hexCode, pixelCount, percentage }

// lib/pdf.js
async function generatePDF(gridWidth, gridHeight, indexMap, symbolResult, chartTitle) {
  return Buffer
}
```

---

## 4. Backend Details

### 4.1 server.js

- `express.static('public')` serves `index.html`.
- `multer({ storage: memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } })`.
- `chartTitle` derived from `req.file.originalname` with extension stripped (`path.parse(name).name`). Fallback `"Cross Stitch Chart"` if empty.
- One route: `app.post('/api/generate', upload.single('image'), handler)`.
- Single error-handler middleware maps:
  - `MulterError.code === 'LIMIT_FILE_SIZE'` → 400 `"File too large. Maximum 10MB."`
  - Thrown `{ status, message }` → that status with that message.
  - Anything else → 500 with generic message; stack logged to console.
- Validation order (fail-fast): file present → dimensions in `[20, 300]` → colors in `[2, 50]`.
- Listens on `process.env.PORT || 3000`.

### 4.2 lib/quantize.js — Median Cut

- Parse `pixels` (Buffer) as a flat RGB array accessed via index.
- Bucket representation: `{ indices: number[], ranges: {r, g, b}, dominantChannel: 'r'|'g'|'b' }`. `indices` holds pixel indices (not pixel-value copies) so splitting doesn't rewrite any RGB data.
- Split loop:
  - Pick the bucket with the largest `max - min` across any single channel.
  - Sort that bucket's `indices` by the dominant channel's value.
  - Split at `Math.floor(length / 2)`.
- Termination: stop when bucket count reaches `colorCount` **or** no remaining bucket has range > 0 (image has fewer unique colors than requested — legitimate and common for flat icons).
- Palette entry per bucket: integer-rounded mean R, G, B of member pixels.
- `indexMap: Uint8Array(totalPixels)`. Per pixel: linear scan palette for nearest color by **squared Euclidean distance**. Acceptable since `colorCount ≤ 50`.

### 4.3 lib/symbols.js

- Hardcoded 50-entry `SYMBOLS` array (per the spec in the original request).
- One pass over `indexMap` to compute `pixelCount` per palette index.
- Build entries, sort by `pixelCount` DESC, assign `SYMBOLS[rank]` to each (rank 0 = most frequent).
- Compute `hexCode` with two-character uppercase per channel (`'#' + r.toString(16).padStart(2, '0').toUpperCase() + …`).
- Return both the sorted list (`entries`) and a lookup array (`byPaletteIndex`) so PDF rendering can map `indexMap[i] → paletteEntry` in O(1).
- Minor deviation from the original spec's single-array return: returning the lookup alongside avoids rebuilding it on every PDF page.

### 4.4 Tests (node:test)

- **quantize.test.js**
  - 4-pixel fixture (two red, two blue), `colorCount = 2` → palette contains two entries, indexMap partitions correctly.
  - Gradient fixture, `colorCount = 3` → three distinct buckets produced.
- **symbols.test.js**
  - 3-palette fixture with frequencies `[10, 50, 5]` → entries ordered `[50, 10, 5]` with symbols `['■','●','▲']`.
  - Hex formatting: `{r:0,g:15,b:255}` → `"#000FFF"`.

PDF and HTTP layers stay manual-test-only.

---

## 5. PDF Rendering (lib/pdf.js)

### 5.1 Module Structure

Single public export `generatePDF`. Internal helpers:

- `drawFullChart(page, { mode, ... })` — overview pages.
- `drawTilePage(page, { mode, tile, tilesX, tilesY, pageNum, totalPages, ... })` — tile pages.
- `drawLegendPage(doc, paletteEntries, chartTitle, orientation)` — color key.
- `drawGridLines(page, originX, originY, cellSize, cols, rows, absColStart, absRowStart)` — thin + thick grid lines; emphasis at absolute multiples of 10 (so tile pages bold the correct absolute lines).
- `drawAxisLabels(page, originX, originY, cellSize, cols, rows, absColStart, absRowStart, font)` — labels at absolute multiples of 10.
- `drawCell(page, x, y, cellSize, paletteEntry, mode, font, isBackground)` — one cell.
- `cellRectY(originY, gridRows, row, cellSize)` = `originY + (gridRows - 1 - row) * cellSize` (PDF y=0 is bottom; grid row 0 is top).

### 5.2 Page Constants

```js
LANDSCAPE = { w: 841.89, h: 595.28 }   // A4 landscape
PORTRAIT  = { w: 595.28, h: 841.89 }   // A4 portrait (legend only)
MARGIN_LEFT = 50, MARGIN_TOP = 45, MARGIN_RIGHT = 20, MARGIN_BOTTOM = 30
TILE_SIZE = 80   // cells per tile side
```
Throughout this section, `pageW` / `pageH` refer to the current page's dimensions (landscape for overview / tile pages, portrait or landscape for the legend per §5.9).

Helvetica + Helvetica-Bold embedded once (for headers, axis labels, legend text). Bundled **DejaVuSans.ttf** also embedded — used for drawing symbols, which include glyphs (`⬟`, `⬢`, `✜`, `Ⅰ-Ⅹ`, etc.) not covered by Helvetica's Standard-14 encoding.

### 5.3 Page Sequence

```js
tilesX = Math.ceil(actualW / 80)
tilesY = Math.ceil(actualH / 80)
tileCount = tilesX * tilesY
singleTile = tileCount === 1
pagesTotal = 2 + (singleTile ? 0 : 2 * tileCount) + 1
```

- Page 1: full color overview (landscape).
- Page 2: full symbol overview (landscape).
- If `!singleTile`:
  - Pages 3 .. 2 + tileCount: color tiles.
  - Pages 3 + tileCount .. 2 + 2×tileCount: symbol tiles.
- Final page: legend.

Single-tile inputs (grid ≤ 80×80) emit only the two overview pages + legend = 3 pages. The tile pages would duplicate the overview and are skipped.

### 5.4 Cell-Size Pre-Validation

Before any pages are added (using the landscape overview's chart area):
```js
pageW = LANDSCAPE.w; pageH = LANDSCAPE.h
chartW = pageW - MARGIN_LEFT - MARGIN_RIGHT   // 771.89
chartH = pageH - MARGIN_TOP - MARGIN_BOTTOM   // 519.98
cellSize = Math.min(chartW / actualW, chartH / actualH)
if (cellSize < 2) throw { status: 400, message: 'Grid too large for page. Try reducing width or height.' }
```
Tile pages never hit this limit because each tile is ≤ 80×80 and has a larger per-cell budget.

### 5.5 Page 1 — Full Color Chart

- `originX = MARGIN_LEFT`, `originY = pageH - MARGIN_TOP - actualH * cellSize` (uses the `cellSize` from §5.4).
- Render cells (image row 0 = top of image, mapped to PDF y via `cellRectY`).
- Grid lines drawn AFTER cell fills:
  - All column + row lines: 0.2pt gray.
  - Lines where `col % 10 === 0` or `row % 10 === 0`: 0.5pt dark gray (#555).
- Outer 1pt dark-gray border around the grid.
- Axis labels at every 10 squares (X at top of chart, `y = pageH - MARGIN_TOP + 4`; Y at left, right-aligned, `x = MARGIN_LEFT - 4`).
- Header: `chartTitle` left (11pt bold Helvetica, `y = pageH - 20`); `"Full Color Chart"` right (11pt Helvetica, right-aligned).

### 5.6 Page 2 — Full Symbol Chart

Same layout as Page 1. Differences:

- White fill under every cell.
- **Background detection** (runs once before drawing any symbol page):
  ```js
  backgroundIndex = null
  for each entry in byPaletteIndex:
    if entry.color.r > 220 && g > 220 && b > 220:
      if backgroundIndex === null
         || entry.pixelCount > byPaletteIndex[backgroundIndex].pixelCount:
        backgroundIndex = entry.paletteIndex
  ```
  If no entry passes the threshold, `backgroundIndex` stays `null` — every cell gets a symbol. No heuristic fallback to "lightest color."
- Symbols drawn in the bundled DejaVu Sans font. `fontSize = Math.max(cellSize * 0.65, 4)`.
- Approximate-center placement per original spec:
  ```js
  const textX = x + cellSize / 2 - fontSize * 0.3
  const textY = y + cellSize / 2 - fontSize * 0.3
  page.drawText(symbol, { x: textX, y: textY, size: fontSize, color: rgb(0, 0, 0), font: dejavu })
  ```
- Header right: `"Full Symbol Chart"`.

### 5.7 Color Chart Tiles

Tile iteration (row-major):
```js
for (rowTile = 0; rowTile < tilesY; rowTile++)
  for (colTile = 0; colTile < tilesX; colTile++)
    xStart = colTile * 80; xEnd = min(xStart + 80, actualW)
    yStart = rowTile * 80; yEnd = min(yStart + 80, actualH)
    tileW = xEnd - xStart; tileH = yEnd - yStart
    sectionLabel = String.fromCharCode(65 + rowTile) + (colTile + 1)  // A1, A2, B1, …
```

**Header** (top 40pt):
- Left: `"Section " + sectionLabel` — 16pt bold Helvetica.
- Center: `chartTitle + " — Color Chart"` — 10pt.
- Right: `` `X: ${xStart}–${xEnd}  Y: ${yStart}–${yEnd}` `` — 9pt. **Half-open ranges** (the values `xEnd` and `yEnd` are the exclusive upper bounds, not grid coordinates that exist in the tile). Matches the literal example from the original spec.

**Mini overview map** (inside header, far right, 100×65pt):
- Outer 0.5pt gray box at `x = pageW - 115`, `y = pageH - 38`.
- Cells: `mapCellW = 100 / tilesX`, `mapCellH = 65 / tilesY`.
- Current tile: blue fill `rgb(0.23, 0.55, 0.83)`. Others: white fill + 0.3pt gray border.
- Current tile y-within-map: `yMapTop - (rowTile + 1) * mapCellH` (PDF y-origin is bottom).
- Below the box: `"Page ${pageNum} of ${pagesTotal}"` in 7pt, centered.

**Chart area** (below header):
```js
tileChartW = pageW - 50 - 130   // = 661.89
tileChartH = pageH - 40 - 30    // = 525.28
tileCellSize = Math.min(tileChartW / tileW, tileChartH / tileH)
```
- Render only cells `[xStart..xEnd) × [yStart..yEnd)`.
- Axis labels show **absolute** grid coordinates where `(absCol % 10 === 0)` or `(absRow % 10 === 0)`.
- Grid-line emphasis at absolute multiples of 10.
- 1pt outer border around the tile's grid.

**Footer:** `"Page ${pageNum}"` centered, 9pt, `y = 15`.

### 5.8 Symbol Chart Tiles

Identical to color tiles, except white cell fill + symbol drawing. Header center text: `chartTitle + " — Symbol Chart"`. Background detection honored (background cells drawn empty white).

### 5.9 Legend Page

Orientation: `paletteEntries.length <= 25 ? PORTRAIT : LANDSCAPE`.

- Title `"Color Key"` — 14pt bold, top-left.
- Subtitle `chartTitle` — 10pt, below title.
- Columns (widths in pt): Swatch 20 | Symbol 20 | Hex 55 | R 25 | G 25 | B 25 | Count 45 | % 35. Total 250pt; fits portrait's ~495pt usable width.
- Row height 18pt. Alternating row background: white / `rgb(0.96, 0.96, 0.96)`.
- Header row: bold, `rgb(0.2, 0.2, 0.2)` background, white text.
- Swatch: 12×12pt drawRectangle centered vertically in the row.
- Symbol: 12pt DejaVu Sans centered (Unicode coverage required).
- All body text: 9pt Helvetica.
- If the palette overflows one page (large palettes in portrait), add a continuation page with the same header row.

---

## 6. Frontend (public/index.html)

Single file with inline `<style>` and `<script>`. No dependencies.

### 6.1 State Model

```js
const state = {
  step: 1,               // 1 | 2 | 3
  file: null,            // File
  previewUrl: null,      // object URL for later revoke
  width: 80,
  height: 80,
  colors: 16,
  status: 'idle',        // 'idle' | 'processing' | 'success' | 'error'
  errorMessage: null,
}
```

One `render()` function reads `state` and updates the DOM. Events call `setState(patch)` which mutates + re-renders. Three `<section>` elements toggled by `state.step`.

### 6.2 Step 1 — Upload

- Large dashed drop zone with click-to-browse (hidden `<input type="file" accept="image/*">`).
- Client-side validation on file select:
  - MIME type starts with `image/` — else inline error.
  - Size ≤ 10MB — else `"File too large. Maximum 10MB."`.
- On valid file: `URL.createObjectURL` → preview `<img>`, show filename, reveal "Next".

### 6.3 Step 2 — Configure

- Grid Width: `<input type="number" min=20 max=300 value=80>`.
- Grid Height: same.
- Colors: `<input type="range" min=2 max=50 value=16>` with a live-updated `<span>`.
- Page-count estimate, updated on every `input` event:
  ```js
  tiles = Math.ceil(W / 80) * Math.ceil(H / 80)
  pages = 2 + (tiles === 1 ? 0 : 2 * tiles) + 1
  ```
  Rendered as `"Your PDF will have approximately N pages."` (The estimate uses user-input W/H, not the post-resize actual dimensions. Labeled "approximately" — minor over-estimation on non-square images is acceptable.)
- **"Back"** button returns to Step 1 while preserving the selected file.
- **"Generate PDF"** advances to Step 3 and triggers the fetch.

### 6.4 Step 3 — Processing / Result

- `status === 'processing'`:
  - Spinner + cycling status message driven by `setInterval(…, 1500)`.
  - Messages: `['Resizing image…', 'Quantizing colors…', 'Generating charts…', 'Building PDF…']`.
  - Interval **stops on the last message** and parks there (does not loop).
  - Interval cleared when the fetch resolves (success or error).
- `status === 'success'`: `"Done! Download started."` + **"Start Over"** button (resets state to initial, step 1).
- `status === 'error'`: red error message + **"Try Again"** button (returns to step 2 with controls preserved).

### 6.5 Submit Flow

```js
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
  a.click()
  URL.revokeObjectURL(url)
  setState({ status: 'success' })
} catch (e) {
  setState({ status: 'error', errorMessage: e.message })
}
```

### 6.6 Housekeeping

- Revoke the preview object URL when the user advances past Step 1 or hits Start Over (to avoid leaking memory on large images).
- `aria-live="polite"` on the Step 3 status region so screen readers announce progress transitions.
- Labels on every control.

---

## 7. Error Handling

All errors returned as JSON: `res.status(code).json({ message })`.

| Condition | Status | Message |
|---|---|---|
| No file uploaded | 400 | `"No image file provided."` |
| File > 10MB | 400 | `"File too large. Maximum 10MB."` |
| Width/height outside [20, 300] | 400 | `"Width and height must be between 20 and 300."` |
| Colors outside [2, 50] | 400 | `"Colors must be between 2 and 50."` |
| Cell size < 2pt after resize | 400 | `"Grid too large for page. Try reducing width or height."` |
| Sharp processing failure | 500 | `"Failed to process image."` |
| PDF generation failure | 500 | `"Failed to generate PDF."` |

Validation order in the handler: file present → dimensions → colors → (sharp) → (quantize) → (PDF). First failure short-circuits.

---

## 8. Decisions Log

Design choices made during brainstorming that deviate from a naive reading of the original request, or that resolved ambiguities:

1. **Single-tile case skips tile pages.** When `tilesX * tilesY === 1`, only the two overview pages + legend are emitted. Tile pages would duplicate the overview with minor header decoration.
2. **Tile coordinate labels use half-open ranges.** `"X: 80–160 Y: 0–80"` — the literal example in the original spec, not inclusive ranges.
3. **Background detection: no fallback.** If no palette entry passes `r>220 && g>220 && b>220`, every cell gets a symbol. No heuristic fallback to "lightest color."
4. **Transparency flattens to mid-gray.** Transparent pixels in PNGs become `rgb(128, 128, 128)` before resize — treated as a normal color, not blanked.
5. **Resize uses `fit: 'inside'`.** Preserves source aspect ratio. Output grid may be smaller than user-requested in one dimension. All downstream logic uses the actual post-resize dimensions.
6. **Frontend allows Back navigation.** Step 2 has a "Back" button that returns to Step 1 with the selected file preserved.
7. **Status-message cycling stops on last message.** Does not loop indefinitely — parks on "Building PDF…" if the fetch is still pending.
8. **Client-side validation.** File type (`image/*`) and size (≤10MB) validated before upload.
9. **Symbol font: bundled DejaVu Sans.** Helvetica's Standard-14 encoding cannot render many of the 50 spec symbols. A bundled TTF (`lib/fonts/DejaVuSans.ttf`) is embedded for symbol drawing.
10. **`assignSymbols` returns a lookup alongside the sorted list.** Signature `{ entries, byPaletteIndex }` rather than the original spec's single array, so the PDF renderer can map `indexMap[i] → paletteEntry` in O(1) without rebuilding a lookup per page.
11. **Tests: minimal `node:test` coverage.** Pure functions (`quantize`, `assignSymbols`) get unit tests. PDF and HTTP layers remain manual-test-only.

---

## 9. Build Order (for the implementation plan)

1. `npm init`, install dependencies, set up `package.json` scripts, add `.gitignore`.
2. Bundle `lib/fonts/DejaVuSans.ttf` (download from the DejaVu project or a CDN, commit locally).
3. `lib/quantize.js` + `test/quantize.test.js`.
4. `lib/symbols.js` + `test/symbols.test.js`.
5. `lib/pdf.js` — implement in four sub-steps, verifying output each time:
   1. Page 1 (full color chart) only.
   2. Page 2 (full symbol chart) with background detection.
   3. Color + symbol tile pages.
   4. Legend page.
6. `server.js` — wire pipeline, multer, validation, error handler.
7. `public/index.html` — upload / configure / processing-result UI.
8. End-to-end test with a real image. Manually verify: overview pages, tile pages (including `singleTile` skip for small grids), legend, downloaded file name, error paths (oversized file, bad dimensions, grid-too-large).
