import { Model } from './model'
const oxide = '#171e24',
  solder = '#95856e',
  graphite = '#31383c',
  gold = '#cf9a55'

function bolt(m: Model, id: string, x: number, y: number, z: number) {
  m.box(id, [x, y, z], [0.144, 0.058, 0.144], oxide, 'metal', 0.024)
  m.box(id, [x, y + 0.035, z], [0.108, 0.025, 0.108], m.metal, 'metal', 0.012)
  m.box(id, [x, y + 0.049, z], [0.085, 0.006, 0.018], oxide)
}

function socket(m: Model, id: string, x: number, y: number, z: number, count: number) {
  m.box(id, [x, y, z], [count * 0.056 + 0.06, 0.07, 0.18], oxide, 'matte', 0.01)
  for (let i = 0; i < count; i++)
    m.box(id, [x + (i - (count - 1) / 2) * 0.056, y + 0.04, z], [0.021, 0.018, 0.154], solder)
}

export function tray(m: Model) {
  m.shadow([2, -0.66, 0], 17.4, 8.9, '#000000', m.light ? 0.23 : 0.93)
  m.box('', [1.97, -0.51, 0], [14.9, 0.245, 6.12], graphite, 'metal', 0.072)
  m.box('', [1.97, -0.36, 0], [14.6, 0.11, 5.93], oxide, 'matte', 0.035)
  m.surface('', [1.97, -0.301, 0], 14.48, 5.8, 'board')
  for (const side of [-1, 1]) {
    const z = side * 3.02
    m.box('', [1.97, -0.405, z], [14.83, 0.28, 0.084], m.metal, 'metal', 0.025)
    m.box('', [1.97, -0.26, z], [14.9, 0.026, 0.135], m.edge, 'metal', 0.012)
    m.box('', [1.97 + 7.39 * side, -0.24, 0], [0.12, 0.62, 6.1], m.metal, 'metal', 0.027)
    for (let i = 0; i < 17; i++) {
      const x = -5.12 + i * 0.89
      if (i % 4 === 0) bolt(m, '', x, -0.247, side * 2.8)
      else
        for (let k = 0; k < 7; k++)
          m.box('', [x + (k - 3) * 0.1, -0.38, z + side * 0.044], [0.07, 0.085, 0.016], oxide)
    }
  }
  // Repeated bus contacts and power stages share a few instance batches.
  for (let k = 0; k < 4; k++) socket(m, 'chip', -1.9 + k * 1.23, -0.22, 2.52, 18)
  for (let j = 0; j < 31; j++) {
    const x = -4.9 + j * 0.363
    m.box('', [x, -0.19, -2.49], [0.27, 0.17, 0.33], graphite, 'matte', 0.018)
    m.box('', [x, -0.094, -2.49], [0.18, 0.029, 0.18], solder)
    for (const s of [-1, 1]) m.box('', [x + s * 0.077, -0.235, -2.17], [0.047, 0.112, 0.095], m.metal)
  }
  for (let j = 0; j < 14; j++) {
    const z = -1.88 + j * 0.245
    m.box('transfer', [3.17, -0.206, z], [0.43, 0.128, 0.162], oxide, 'matte')
    for (const side of [-1, 1])
      m.box('transfer', [3.17 + side * 0.23, -0.219, z], [0.049, 0.086, 0.146], solder)
  }
}

export function processor(m: Model) {
  const x = -4.03
  m.shadow([x, -0.293, 0], 3.25, 4.41, '#000', 0.79)
  m.box('engine', [x, -0.177, 0], [2.34, 0.186, 3.69], m.wall, 'metal', 0.065)
  m.surface('engine', [x, -0.08, 0], 2.22, 3.55, 'board')
  m.box('engine', [x, 0.044, 0], [1.89, 0.2, 2.06], oxide, 'matte', 0.032)
  m.box('engine', [x, 0.173, 0], [1.76, 0.147, 1.91], solder, 'metal', 0.044)
  m.box('engine', [x, 0.276, 0], [1.66, 0.11, 1.85], m.edge, 'metal', 0.056)
  m.box('engine', [x, 0.345, 0], [1.46, 0.04, 1.63], m.metal, 'metal', 0.02)
  m.text('engine', [x, 0.37, 0.046], 1.11, 0.25, 'CPU', oxide, undefined, true)
  for (const side of [-1, 1]) {
    socket(m, 'engine', x, -0.027, side * 1.38, 33)
    for (let i = 0; i < 13; i++) {
      const z = -1 + i / 6
      m.box(
        'engine',
        [x + side * 1.022, 0.035, z],
        [0.114, 0.19, 0.106],
        i % 2 ? m.metal : graphite,
        'metal',
        0.01,
      )
    }
    for (const end of [-1, 1]) bolt(m, 'engine', x + side * 1.04, -0.033, end * 1.65)
  }
}

export function packageModel(m: Model, spread: number) {
  m.shadow([0, -0.288, 0], 6.15, 4.99, '#000000', m.light ? 0.34 : 0.92)
  m.box('chip', [0, -0.13, 0], [5.14, 0.27, 4.02], m.wall, 'metal', 0.062)
  m.box('chip', [0, 0.032, 0], [5.19, 0.116, 4.05], m.metal, 'metal', 0.055)
  m.box('chip', [0, 0.124, 0], [4.98, 0.066, 3.84], oxide, 'matte', 0.019)
  m.surface('chip', [0, 0.161, 0], 4.94, 3.78, 'board')
  for (const side of [-1, 1]) {
    m.box('chip', [side * 2.462, 0.23, 0], [0.23, 0.155, 3.97], m.metal, 'metal', 0.042)
    for (const z of [-1.76, 1.76]) bolt(m, 'chip', side * 2.46, 0.32, z)
    for (let k = 0; k < 31; k++) {
      m.box('chip', [side * 2.571, -0.121, -1.8 + 0.12 * k], [0.015, 0.116, 0.055], graphite)
      m.box(
        'chip',
        [(k - 15) * 0.154, -0.116, side * 2.014],
        [0.087, 0.123, 0.015],
        k % 4 ? graphite : gold,
      )
    }
    socket(m, 'chip', 0, 0.214, side * 1.707, 42)
  }
  const lift = spread * 0.42
  m.box('chip', [0, 0.222 + lift, 0], [4.46, 0.12, 3.18], solder, 'metal', 0.048)
  m.box('chip', [0, 0.293 + lift, 0], [4.37, 0.042, 3.087], graphite, 'matte', 0.02)
  for (const side of [-1, 1]) {
    for (let i = 0; i < 60; i++) {
      const z = -1.462 + i * 0.0496
      m.box('chip', [side * 1.31, 0.324 + lift, z], [0.4, 0.018, 0.022], i % 5 === 0 ? m.edge : gold)
      m.box(
        'chip',
        [-1.18 + i * 0.04, 0.326 + lift, side * 1.249],
        [0.017, 0.023, 0.49],
        i % 5 === 0 ? oxide : solder,
      )
    }
    for (let bank = 0; bank < 3; bank++) {
      const x = side * 1.836,
        z = (bank - 1) * 1.018
      m.box('hbm', [x, 0.362 + lift, z], [0.642, 0.1, 0.91], m.metal, 'metal', 0.021)
      for (let i = 0; i < 8; i++) {
        const y = 0.434 + lift + i * (0.044 + spread * 0.081)
        m.box('hbm', [x, y, z], [0.62, 0.041, 0.89], i === 7 ? graphite : oxide, 'matte', 0.009)
        m.box('hbm', [x, y - 0.018, z], [0.63, 0.007, 0.9], i % 4 === 0 ? gold : solder)
      }
      const top = 0.765 + lift + spread * 0.567
      m.surface('hbm', [x, top, z], 0.565, 0.817, 'die')
      m.text(
        'hbm',
        [x, top + 0.004, z + 0.335],
        0.348,
        0.086,
        'HBM ' + (bank + (side > 0 ? 3 : 0)),
        m.edge,
        undefined,
        true,
      )
    }
  }
  const y = 0.521 + spread * 1.36
  m.box('chip', [0, y - 0.064, 0], [2.48, 0.19, 2.31], solder, 'metal', 0.025)
  m.box('chip', [0, y + 0.059, 0], [2.43, 0.095, 2.265], m.metal, 'metal', 0.018)
  for (const side of [-1, 1]) {
    const x = side * 0.589
    m.box('chip', [x, y + 0.153, 0], [1.143, 0.1, 2.16], oxide, 'metal', 0.014)
    m.surface('chip', [x, y + 0.204, 0], 1.101, 2.107, 'die')
    for (let j = 0; j < 22; j++) {
      m.box(
        'chip',
        [side * 1.204, y + 0.03, j * 0.095 - 0.99],
        [0.068, 0.105, 0.043],
        j % 3 ? solder : m.edge,
      )
    }
  }
  if (spread > 0) {
    for (let col = 0; col < 25; col++)
      for (let row = 0; row < 17; row++)
        m.box('chip', [(col - 12) * 0.094, 0.373 + lift, (row - 8) * 0.122], [0.052, 0.076, 0.054], gold)
  }
}

export function dram(m: Model, spread: number) {
  m.shadow([0, -0.29, 0], 3.34, 4.53, '#000000', m.light ? 0.3 : 0.78)
  m.box('dram', [0, -0.16, 0], [2.52, 0.231, 3.83], oxide, 'metal', 0.036)
  m.surface('dram', [0, -0.041, 0], 2.4, 3.72, 'board')
  for (let i = 0; i < 6; i++) {
    const x = (i - 2.5) * 0.393
    const y = spread * 0.67 * (1 + (i % 2) * 0.34)
    m.box('dram', [x, 0.082, 0], [0.21, 0.22, 3.38], i % 2 ? graphite : oxide, 'matte', 0.024)
    m.box('dram', [x, 0.91 + y, 0], [0.057, 1.53, 3.25], '#134038', 'matte', 0.008)
    for (const side of [-1, 1]) {
      m.box('dram', [x, 0.187, side * 1.711], [0.158, 0.42, 0.091], m.edge, 'matte', 0.018)
      for (let k = 0; k < 8; k++) {
        const z = -1.361 + k * 0.39
        m.box('dram', [x + side * 0.069, 0.945 + y, z], [0.084, 1.043, 0.328], oxide, 'matte', 0.014)
        for (let t = 0; t < 3; t++) {
          m.box('dram', [x + side * 0.038, 0.34 + y, z + 0.095 * (t - 1)], [0.017, 0.052, 0.042], solder)
          m.box('dram', [x + side * 0.032, 0.223 + y, z + 0.096 * (t - 1)], [0.014, 0.144, 0.072], gold)
        }
        m.box('dram', [x + side * 0.043, 1.572 + y, z], [0.035, 0.047, 0.112], k % 3 ? solder : m.metal)
      }
    }
    m.box('dram', [x, 1.68 + y, 0], [0.058, 0.015, 3.25], i % 2 ? '#78a099' : m.metal, 'metal')
    m.box('dram', [x, 0.806 + y, 1.664], [0.083, 0.55, 0.047], solder)
  }
}

export function disks(m: Model, spread: number) {
  m.shadow([0, -0.29, 0], 3.56, 4.02, '#000', m.light ? 0.27 : 0.77)
  for (let j = 0; j < 3; j++) {
    const y = 0.018 + j * (0.486 + spread * 0.468)
    const z = spread * (j === 1 ? 0.941 : 0)
    m.box('ssd', [0, y, z], [2.37, 0.421, 3.16], graphite, 'metal', 0.045)
    m.box('ssd', [0, y + 0.203, z], [2.34, 0.074, 3.14], m.metal, 'metal', 0.027)
    m.box('ssd', [0, y + 0.244, z], [2.11, 0.044, 2.935], m.wall, 'metal', 0.017)
    for (const side of [-1, 1]) {
      m.box('ssd', [side * 1.134, y + 0.04, z], [0.112, 0.27, 3.22], m.metal, 'metal', 0.023)
      m.box('ssd', [side * 1.093, y + 0.025, z + 1.613], [0.118, 0.25, 0.04], m.edge, 'metal', 0.011)
      for (const end of [-1, 1]) bolt(m, 'ssd', side * 1.059, y + 0.252, z + end * 1.41)
    }
    for (let i = 0; i < 27; i++)
      m.box('ssd', [-0.963 + i * 0.074, y + 0.284, z], [0.031, 0.053, 2.76], m.metal)
    m.box('ssd', [0, y, z + 1.592], [2.351, 0.415, 0.089], oxide, 'matte', 0.022)
    for (let i = 0; i < 18; i++)
      for (let k = -1; k <= 1; k++) {
        m.box(
          'ssd',
          [0.021 + i * 0.057, y + 0.085 * k, z + 1.639],
          [0.034, 0.053, 0.009],
          '#040608',
          'matte',
        )
      }
    m.box('ssd', [-0.633, y, z + 1.655], [0.911, 0.26, 0.077], graphite, 'metal', 0.021)
    m.text('ssd', [-0.656, y, z + 1.699], 0.68, 0.112, 'NVMe  0' + j, '#d4d5c7')
    m.box('ssd', [-0.101, y, z + 1.658], [0.043, 0.152, 0.042], j === 1 ? m.active : '#555956', 'flat')
  }
}
