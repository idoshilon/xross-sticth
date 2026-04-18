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
