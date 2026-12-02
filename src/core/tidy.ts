// Compare the two edges of short pen cross-sections with the same stroke on
// either side. Work from the original mask so repeated previews never accumulate.
export function tidyInk(mask: Uint8Array, width: number, level: number): Uint8Array {
  if (!level) return mask
  const changes = new Int8Array(mask.length)
  const reach = Math.round(2 + 3 * level)
  const limit = Math.ceil(level)
  const gain = 0.7 * Math.sqrt(Math.min(level, 1))
  const maxSpan = 48
  // Horizontal and vertical cross-sections cover both upright and slanted strokes.
  for (const vertical of [false, true]) {
    const along = vertical ? width : 1
    const across = vertical ? 1 : width
    for (let line = reach; line < width - reach; line++) {
      const origin = line * across
      let x = 1
      while (x < width - 1) {
        if (!mask[origin + x * along]) { x++; continue }
        const start = x
        while (x < width && mask[origin + x * along]) x++
        const end = x - 1
        const span = x - start
        if (span < 4 || span > maxSpan || start <= limit || end >= width - 1 - limit) continue
        const middle = (start + end) >> 1
        let leftSum = 0, rightSum = 0, samples = 0
        for (let offset = -reach; offset <= reach; offset++) {
          if (!offset) continue
          const row = origin + offset * across
          if (!mask[row + middle * along]) break
          let left = middle, right = middle
          while (left > 0 && middle - left < maxSpan && mask[row + (left - 1) * along]) left--
          while (right < width - 1 && right - middle < maxSpan && mask[row + (right + 1) * along]) right++
          const otherSpan = right - left + 1
          if (otherSpan < span * 0.55 || otherSpan > span * 1.8) break
          leftSum += left; rightSum += right; samples++
        }
        if (samples !== 2 * reach) continue // near a tip, sharp bend or junction
        const shift = (sum: number, edge: number) => Math.max(-limit, Math.min(limit, Math.round((sum / samples - edge) * gain)))
        const left = start + shift(leftSum, start), right = end + shift(rightSum, end)
        if (right - left + 1 < Math.max(3, span * 0.7)) continue
        for (let i = Math.min(start, left); i < Math.max(start, left); i++) changes[origin + i * along] = left < start ? 1 : -1
        for (let i = Math.min(end, right) + 1; i <= Math.max(end, right); i++) changes[origin + i * along] = right > end ? 1 : -1
      }
    }
  }
  const result = mask.slice()
  const ring = [-width, -width + 1, 1, width + 1, width, width - 1, -1, -width - 1]
  for (let i = 0; i < changes.length; i++) {
    if (!changes[i]) continue
    // Change simple boundary pixels only: keep islands, holes and gaps intact.
    let transitions = 0, touchesPaper = false
    for (let k = 0; k < 8; k++) {
      if (k % 2 === 0 && !result[i + ring[k]]) touchesPaper = true
      if (result[i + ring[k]] !== result[i + ring[(k + 1) % 8]]) transitions++
    }
    if (transitions === 2 && touchesPaper) result[i] = changes[i] > 0 ? 255 : 0
  }
  return result
}
