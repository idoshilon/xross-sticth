const { test } = require('node:test')
const assert = require('node:assert')
const { assignSymbols, SYMBOLS } = require('../lib/symbols')

test('SYMBOLS has exactly 50 entries', () => {
  assert.strictEqual(SYMBOLS.length, 50)
})

test('entries sorted by pixelCount descending; symbols assigned in that order', () => {
  const palette = [
    { r: 10,  g: 10,  b: 10 },
    { r: 128, g: 128, b: 128 },
    { r: 255, g: 255, b: 255 },
  ]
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

  assert.strictEqual(entries[0].paletteIndex, 1)
  assert.strictEqual(entries[1].paletteIndex, 0)
  assert.strictEqual(entries[2].paletteIndex, 2)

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
  const indexMap = new Uint8Array([0, 0, 0, 1])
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
  const indexMap = new Uint8Array([0, 1])
  const { entries, byPaletteIndex } = assignSymbols(palette, indexMap, 2)
  assert.strictEqual(entries.length, 2)
  assert.strictEqual(byPaletteIndex.length, 2)
})
