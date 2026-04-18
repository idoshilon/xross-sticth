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
