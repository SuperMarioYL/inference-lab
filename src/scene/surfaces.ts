import * as T from 'three'

export type Surface = 'board' | 'die' | 'brushed'

// Artwork for physical surfaces only. Tensor and flow diagrams are produced by
// the simulator and never encoded in these patterns.
export function surface(kind: Surface) {
  const canvas = document.createElement('canvas')
  const w = (canvas.width = kind === 'board' ? 1536 : kind === 'die' ? 512 : 256)
  const h = (canvas.height = 512)
  const g = canvas.getContext('2d', { willReadFrequently: true })!
  let seed = 7382
  function next(n: number) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return Math.floor((n * seed) / 4294967296)
  }
  if (kind === 'brushed') {
    g.fillStyle = '#bbbbbb'
    g.fillRect(0, 0, w, h)
    for (let i = 0; i < 3100; i++) {
      const r = next(200) + 40
      g.fillStyle = 'rgba(' + r + ',' + r + ',' + r + ',0.12)'
      g.fillRect(next(w) - 60, next(h), 20 + next(w), 1)
    }
  } else if (kind === 'die') {
    g.fillStyle = '#101923'
    g.fillRect(0, 0, w, h)
    for (let x = 6; x < 500; x += 50)
      for (let y = 6; y < 510; y += 25) {
        const tone = ['#4e6374', '#394b62', '#6c6251', '#374654', '#465665', '#53544c'][next(6)]
        g.fillStyle = tone
        g.fillRect(x, y, 49, 23)
        g.fillStyle = '#0c162580'
        for (let col = 0; col < 23; col++) g.fillRect(x + col * 2, y, 1, 15)
        g.fillStyle = '#e6f7ff56'
        for (let j = 2; j < 14; j += 3) g.fillRect(x, y + j, 46, 1)
        if (next(3) === 0) {
          g.fillStyle = '#b58848b3'
          g.fillRect(x + 1, y + 18, 46, 3)
        }
      }
    for (let x = 0; x < 512; x += 128) {
      g.fillStyle = '#111d21'
      g.fillRect(x + 60, 0, 8, h)
      g.fillRect(0, x + 61, w, 6)
      g.fillStyle = '#c2a571'
      for (let j = 0; j < 4; j++) g.fillRect(x + 60 + 2 * j, 0, 1, h)
    }
  } else {
    g.fillStyle = '#152e32'
    g.fillRect(0, 0, w, h)
    for (let i = 0; i < 94; i++) {
      const x = next(w),
        y = next(h),
        width = 50 + next(210),
        sign = next(2) ? 1 : -1
      for (let track = 0; track < 7 + next(3); track++) {
        const d = track * 3
        const end = x + width + 50 + d
        g.strokeStyle = i % 8 === 0 ? '#98846985' : '#619e8f70'
        g.lineWidth = 0.85
        g.beginPath()
        g.moveTo(x, y + d)
        g.lineTo(x + width / 2 + d * 0.42, y + d)
        g.lineTo(x + width / 2 + 30 + d * 0.42, y + 30 * sign + d)
        g.lineTo(end, y + 30 * sign + d)
        g.stroke()
        g.fillStyle = '#c7ac73'
        g.fillRect(end - 1, y + 30 * sign + d - 1, 2, 2)
      }
    }
    for (let i = 0; i < 140; i++) {
      const x = next(w),
        y = next(h)
      g.fillStyle = '#081c20'
      g.fillRect(x, y, 14, 11)
      g.fillStyle = '#9b967b'
      for (let j = 1; j < 14; j += 4) {
        g.fillRect(x + j, y, 2, 3)
        g.fillRect(x + j, y + 8, 2, 3)
      }
      g.fillStyle = '#d2c599'
      g.fillRect(x + 1, y - 2, 8, 1)
    }
  }
  // These surfaces are immutable. Upload an owned pixel buffer so a fast
  // document reload cannot leave a GL upload referring to a 2D GPU surface.
  const rgba = g.getImageData(0, 0, w, h).data
  const t = new T.DataTexture(new Uint8Array(rgba.buffer), w, h)
  t.flipY = true
  t.magFilter = T.LinearFilter
  t.minFilter = T.LinearMipmapLinearFilter
  t.generateMipmaps = true
  t.needsUpdate = true
  t.anisotropy = 6
  if (kind === 'brushed') {
    t.wrapS = t.wrapT = T.RepeatWrapping
    t.repeat.set(2, 2)
  } else t.colorSpace = T.SRGBColorSpace
  return t
}
