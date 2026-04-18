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

const DEJAVU_PATH = path.join(__dirname, 'fonts', 'DejaVuSans.ttf')

async function generatePDF(gridWidth, gridHeight, indexMap, symbolResult, chartTitle) {
  const doc = await PDFDocument.create()
  doc.registerFontkit(fontkit)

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

  const page = doc.addPage([LANDSCAPE.w, LANDSCAPE.h])
  page.drawText('StitchGen — scaffolding', { x: 50, y: LANDSCAPE.h - 50, size: 14, font: helv })

  const bytes = await doc.save()
  return Buffer.from(bytes)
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
  },
}
