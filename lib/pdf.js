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
const GRID_THICK = { width: 0.5, color: rgb(0.33, 0.33, 0.33) }
const BORDER = { width: 1, color: rgb(0.33, 0.33, 0.33) }

const DEJAVU_PATH = path.join(__dirname, 'fonts', 'DejaVuSans.ttf')

async function generatePDF(gridWidth, gridHeight, indexMap, symbolResult, chartTitle) {
  const doc = await PDFDocument.create()
  doc.registerFontkit(fontkit)

  const helv = await doc.embedFont(StandardFonts.Helvetica)
  const helvBold = await doc.embedFont(StandardFonts.HelveticaBold)
  const dejavu = await doc.embedFont(fs.readFileSync(DEJAVU_PATH))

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
    backgroundIndex: detectBackground(symbolResult.byPaletteIndex),
  }

  const page1 = doc.addPage([LANDSCAPE.w, LANDSCAPE.h])
  drawFullChart(page1, ctx, 'color')

  const page2 = doc.addPage([LANDSCAPE.w, LANDSCAPE.h])
  drawFullChart(page2, ctx, 'symbol')

  const tilesX = Math.ceil(gridWidth / TILE_SIZE)
  const tilesY = Math.ceil(gridHeight / TILE_SIZE)
  const tileCount = tilesX * tilesY
  const singleTile = tileCount === 1
  const pagesTotal = 2 + (singleTile ? 0 : 2 * tileCount) + 1

  if (!singleTile) {
    let pageNum = 3
    for (let rowTile = 0; rowTile < tilesY; rowTile++) {
      for (let colTile = 0; colTile < tilesX; colTile++) {
        const p = doc.addPage([LANDSCAPE.w, LANDSCAPE.h])
        drawTilePage(p, ctx, { mode: 'color', rowTile, colTile, tilesX, tilesY, pageNum, pagesTotal })
        pageNum++
      }
    }
    for (let rowTile = 0; rowTile < tilesY; rowTile++) {
      for (let colTile = 0; colTile < tilesX; colTile++) {
        const p = doc.addPage([LANDSCAPE.w, LANDSCAPE.h])
        drawTilePage(p, ctx, { mode: 'symbol', rowTile, colTile, tilesX, tilesY, pageNum, pagesTotal })
        pageNum++
      }
    }
  }

  drawLegendPage(doc, symbolResult.entries, chartTitle, { helv, helvBold, dejavu })

  const bytes = await doc.save()
  return Buffer.from(bytes)
}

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

  page.drawText('Section ' + sectionLabel, { x: MARGIN_LEFT, y: pageH - 24, size: 16, font: fonts.helvBold })

  const centerText = chartTitle + (mode === 'color' ? ' — Color Chart' : ' — Symbol Chart')
  const centerW = fonts.helv.widthOfTextAtSize(centerText, 10)
  page.drawText(centerText, { x: (pageW - centerW) / 2, y: pageH - 22, size: 10, font: fonts.helv })

  const mapX = pageW - 115
  const mapYTop = pageH - 38 + 65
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
  const coordsText = `X: ${xStart}\u2013${xEnd}  Y: ${yStart}\u2013${yEnd}`
  const coordsW = fonts.helv.widthOfTextAtSize(coordsText, 9)
  page.drawText(coordsText, { x: mapX - coordsW - 8, y: pageH - 22, size: 9, font: fonts.helv })
  const pageLabel = `Page ${pageNum} of ${pagesTotal}`
  const pageLabelW = fonts.helv.widthOfTextAtSize(pageLabel, 7)
  page.drawText(pageLabel, { x: mapX + (mapW - pageLabelW) / 2, y: mapYTop - mapH - 9, size: 7, font: fonts.helv })

  const HEADER_H = 40
  const tileChartW = pageW - MARGIN_LEFT - 130
  const tileChartH = pageH - HEADER_H - MARGIN_BOTTOM
  const tileCellSize = Math.min(tileChartW / tileW, tileChartH / tileH)

  const originX = MARGIN_LEFT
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

  const footer = `Page ${pageNum}`
  const footerW = fonts.helv.widthOfTextAtSize(footer, 9)
  page.drawText(footer, { x: (pageW - footerW) / 2, y: 15, size: 9, font: fonts.helv })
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
        page.drawRectangle({ x, y, width: cellSize, height: cellSize, color: rgb(1, 1, 1), borderWidth: 0 })
        if (ctx.backgroundIndex !== paletteIdx) {
          drawSymbol(page, x, y, cellSize, entry.symbol, fonts.dejavu)
        }
      }
    }
  }

  drawGridLines(page, originX, originY, cellSize, gridWidth, gridHeight, 0, 0)

  page.drawRectangle({ x: originX, y: originY, width: gridWidth * cellSize, height: gridHeight * cellSize, borderColor: BORDER.color, borderWidth: BORDER.width, color: undefined })

  drawAxisLabels(page, originX, originY, cellSize, gridWidth, gridHeight, 0, 0, fonts.helv, pageH)

  page.drawText(chartTitle, { x: MARGIN_LEFT, y: pageH - 20, size: 11, font: fonts.helvBold })
  const rightText = mode === 'color' ? 'Full Color Chart' : 'Full Symbol Chart'
  const rightWidth = fonts.helv.widthOfTextAtSize(rightText, 11)
  page.drawText(rightText, { x: pageW - MARGIN_RIGHT - rightWidth, y: pageH - 20, size: 11, font: fonts.helv })
}

function drawGridLines(page, originX, originY, cellSize, cols, rows, absColStart, absRowStart) {
  const totalW = cols * cellSize
  const totalH = rows * cellSize

  for (let c = 0; c <= cols; c++) {
    const absCol = absColStart + c
    const isThick = absCol % 10 === 0
    const style = isThick ? GRID_THICK : GRID_THIN
    const x = originX + c * cellSize
    page.drawLine({ start: { x, y: originY }, end: { x, y: originY + totalH }, thickness: style.width, color: style.color })
  }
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
  for (let c = 0; c <= cols; c++) {
    const absCol = absColStart + c
    if (absCol % 10 !== 0) continue
    const label = String(absCol)
    const w = font.widthOfTextAtSize(label, size)
    const x = originX + c * cellSize - w / 2
    const y = originY + rows * cellSize + 4
    page.drawText(label, { x, y, size, font })
  }
  for (let r = 0; r <= rows; r++) {
    const absRow = absRowStart + r
    if (absRow % 10 !== 0) continue
    const label = String(absRow)
    const w = font.widthOfTextAtSize(label, size)
    const x = originX - 4 - w
    const y = originY + (rows - r) * cellSize - size / 2
    page.drawText(label, { x, y, size, font })
  }
}

function cellRectY(originY, gridRows, row, cellSize) {
  return originY + (gridRows - 1 - row) * cellSize
}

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
    return headerY - ROW_HEIGHT
  }

  let page = doc.addPage([pageW, pageH])
  let nextRowY = drawPageChrome(page, true)

  for (let i = 0; i < paletteEntries.length; i++) {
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
  const bg = rowIndex % 2 === 0 ? rgb(1, 1, 1) : rgb(0.96, 0.96, 0.96)
  const totalW = Object.values(COL_W).reduce((s, v) => s + v, 0)
  page.drawRectangle({ x: colX.swatch, y: y - ROW_HEIGHT + 4, width: totalW, height: ROW_HEIGHT, color: bg, borderWidth: 0 })

  const sw = 12
  const { r, g, b } = entry.color
  page.drawRectangle({
    x: colX.swatch + (COL_W.swatch - sw) / 2,
    y: y - ROW_HEIGHT + 4 + (ROW_HEIGHT - sw) / 2,
    width: sw, height: sw,
    color: rgb(r / 255, g / 255, b / 255),
    borderColor: rgb(0.6, 0.6, 0.6), borderWidth: 0.3,
  })
  const symW = fonts.dejavu.widthOfTextAtSize(entry.symbol, 12)
  page.drawText(entry.symbol, {
    x: colX.symbol + (COL_W.symbol - symW) / 2,
    y: y - ROW_HEIGHT + 8,
    size: 12, font: fonts.dejavu,
  })
  page.drawText(entry.hexCode, { x: colX.hex + 3, y: y - ROW_HEIGHT + 10, size: BODY_SIZE, font: fonts.helv })
  page.drawText(String(r), { x: colX.r + 3, y: y - ROW_HEIGHT + 10, size: BODY_SIZE, font: fonts.helv })
  page.drawText(String(g), { x: colX.g + 3, y: y - ROW_HEIGHT + 10, size: BODY_SIZE, font: fonts.helv })
  page.drawText(String(b), { x: colX.b + 3, y: y - ROW_HEIGHT + 10, size: BODY_SIZE, font: fonts.helv })
  page.drawText(String(entry.pixelCount), { x: colX.count + 3, y: y - ROW_HEIGHT + 10, size: BODY_SIZE, font: fonts.helv })
  page.drawText(entry.percentage.toFixed(1) + '%', { x: colX.pct + 3, y: y - ROW_HEIGHT + 10, size: BODY_SIZE, font: fonts.helv })
}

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

module.exports = {
  generatePDF,
  _internals: {
    LANDSCAPE, PORTRAIT,
    MARGIN_LEFT, MARGIN_TOP, MARGIN_RIGHT, MARGIN_BOTTOM,
    TILE_SIZE,
    cellRectY,
    drawFullChart, drawTilePage, drawLegendPage, drawGridLines, drawAxisLabels,
    detectBackground, drawSymbol,
  },
}
