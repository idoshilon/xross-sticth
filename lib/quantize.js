function quantize(pixels, colorCount) {
  const totalPixels = pixels.length / 3
  if (totalPixels === 0) return { palette: [], indexMap: new Uint8Array(0) }

  const all = new Array(totalPixels)
  for (let i = 0; i < totalPixels; i++) all[i] = i
  const buckets = [makeBucket(pixels, all)]

  while (buckets.length < colorCount) {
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
    if (targetIdx === -1) break

    const target = buckets[targetIdx]
    target.indices.sort((a, b) => channelValue(pixels, a, bestChannel) - channelValue(pixels, b, bestChannel))
    const mid = Math.floor(target.indices.length / 2)
    const left = target.indices.slice(0, mid)
    const right = target.indices.slice(mid)
    if (left.length === 0 || right.length === 0) break

    buckets.splice(targetIdx, 1, makeBucket(pixels, left), makeBucket(pixels, right))
  }

  const palette = buckets.map((b) => averageColor(pixels, b.indices))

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
