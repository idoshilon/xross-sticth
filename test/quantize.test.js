const { test } = require('node:test')
const assert = require('node:assert')
const { quantize } = require('../lib/quantize')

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
  for (let i = 0; i < 100; i++) {
    pixels.push({ r: (i * 13) % 256, g: (i * 37) % 256, b: (i * 71) % 256 })
  }
  const { palette, indexMap } = quantize(buf(pixels), 8)
  for (const idx of indexMap) {
    assert.ok(idx >= 0 && idx < palette.length, `bad index ${idx}`)
  }
})
