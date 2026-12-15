import { chromium } from '@playwright/test'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { writeFileSync, mkdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { platform, cpus, release } from 'node:os'
const url = pathToFileURL(resolve('dist/inference-lab.html')).href
const browser = await chromium.launch({ args: ['--gl=angle', '--enable-gpu'] })
const viewport = { width: 1920, height: 1080 }
const page = await browser.newPage({ viewport, deviceScaleFactor: 1, offline: true })
page.on('pageerror', (e) => {
  throw e
})
const report = {
  platform: platform() + ' ' + release(),
  cpu: cpus()[0].model,
  browser: browser.version(),
  viewport,
  samples: [],
}
if (process.platform === 'darwin')
  report.macOS = execFileSync('sw_vers', ['-productVersion'], { encoding: 'utf8' }).trim()
await page.addInitScript(() => {
  window.draws = 0
  const p = WebGL2RenderingContext.prototype
  for (const method of ['drawElements', 'drawElementsInstanced', 'drawArrays', 'drawArraysInstanced']) {
    const draw = p[method]
    p[method] = function (...args) {
      window.draws++
      return draw.call(this, ...args)
    }
  }
})
const routes = {
  panorama: 'lab?case=3',
  fourSide: 'lab?case=3',
  fourExecution: 'lab?case=3',
  fourData: 'lab?case=3',
  fourModel: 'lab?case=3',
  fourEPD: 'lab?case=10',
  setup: 'setup?case=3',
  fleet: 'setup?case=10',
  chip: 'run?case=3&step=4&view=chip',
  engine: 'run?case=3&step=1',
  pool: 'run?case=3&step=4',
  transfer: 'run?case=3&step=6',
  layout: 'kv-06',
  tensor: 'run?case=3&step=6&view=tensor',
  forward: 'run?case=3&step=11',
  attention: 'run?case=3&step=11&view=attention',
  logits: 'run?case=3&step=21',
  decode: 'run?case=3&step=24',
  bits: 'kv-17',
  scrub: 'kv-13',
  followPage: 'run?case=3&step=19&follow=2.5',
  followLayers: 'run?case=3&step=19&follow=5',
  followAttention: 'run?case=3&step=19&follow=7',
}
for (const [id, route] of Object.entries(routes)) {
  // Open a fresh document per view. A same-document hash change would
  // inherit the previous canvas's draw counter and skew readiness timings.
  await page.goto('about:blank')
  const t0 = performance.now()
  await page.goto(url + '#' + route)
  await page.locator('.request-world[data-world=ready] canvas').waitFor()
  if (id.startsWith('four')) {
    await page.getByRole('button', { name: '播放完整讲解', exact: true }).click()
    await page.getByRole('button', { name: '暂停讲解', exact: true }).click()
    const chapter = page.getByLabel('跳转讲解')
    const option = chapter
      .locator('option')
      .filter({ hasText: id === 'fourEPD' ? '交付媒体表示' : '检查就绪条件' })
      .first()
    await chapter.selectOption(await option.getAttribute('value'))
    const control = {
      fourExecution: '执行',
      fourData: '数据',
      fourModel: '模型',
      fourSide: '侧视',
      fourEPD: '硬件',
    }[id]
    await page.getByRole('button', { name: control, exact: true }).click()
  }
  await page.waitForFunction(() => window.draws > 0)
  const readyMs = Math.round(performance.now() - t0)
  await page.waitForTimeout(1200)
  const beforeIdle = await page.evaluate(() => window.draws)
  await page.waitForTimeout(500)
  const idleDrawCalls = (await page.evaluate(() => window.draws)) - beforeIdle
  const rect = await page.locator('canvas').boundingBox()
  await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2)
  await page.mouse.down()
  const result = await page.evaluate(async function (id) {
    const canvas = document.querySelector('canvas')
    const gl = canvas.getContext('webgl2')
    const ext = gl.getExtension('WEBGL_debug_renderer_info')
    const gpu = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)
    const rect = canvas.getBoundingClientRect()
    const slot = document.querySelector('.kv-bench input[aria-label="页内位置 s"]')
    const updateSlot = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
    const tick = () => new Promise((r) => requestAnimationFrame(r))
    const start = await tick(),
      times = []
    let previous = window.draws,
      latest = start
    while (latest - start < 3600) {
      const t = (latest - start) / 1000
      // Rotate hardware or scrub the real range control that drives the per-head planes.
      // Count only RAF intervals containing actual WebGL draws.
      if (id === 'scrub') {
        updateSlot.call(slot, String((Number(slot.value) + 1) % 128))
        slot.dispatchEvent(new Event('input', { bubbles: true }))
      } else
        canvas.dispatchEvent(
          new PointerEvent('pointermove', {
            bubbles: true,
            buttons: 1,
            pointerId: 1,
            pointerType: 'mouse',
            clientX: rect.x + rect.width / 2 + Math.sin(4 * t) * 130,
            clientY: rect.y + rect.height / 2 + Math.cos(4 * t) * 45,
          }),
        )
      latest = await tick()
      if (previous !== window.draws && t > 0.5) times.push(latest)
      previous = window.draws
    }
    if (times.length < 2) throw Error('No interactive drawing recorded on ' + id)
    const intervals = times
      .slice(1)
      .map((t, i) => t - times[i])
      .sort((a, b) => a - b)
    const elapsed = times.at(-1) - times[0]
    return {
      gpu,
      canvas: [canvas.width, canvas.height],
      frames: times.length,
      elapsed: Math.round(elapsed),
      fps: Number(((1000 * (times.length - 1)) / elapsed).toFixed(1)),
      p95FrameMs: Number(intervals[Math.floor(intervals.length * 0.95)]?.toFixed(2)),
    }
  }, id)
  await page.mouse.up()
  report.samples.push({ id, route, readyMs, idleDrawCalls, ...result })
  console.log(id, result.fps, result.p95FrameMs, result.gpu)
}
// Include camera motion and the cost of updating each layer.
// Count frames that actually submitted work, not just visits to the RAF loop.
async function measurePlayback(previewMs, mode = 'request') {
  const following = mode === 'follow'
  const tour = mode === 'tour'
  await page.goto('about:blank')
  await page.goto(tour ? url + "#lab?case=3" : url + (following ? '#run?case=3&step=19&follow=0' : '#setup?case=3'))
  if (previewMs) {
    await page.waitForFunction(() => window.draws > 0)
    await page.waitForTimeout(previewMs)
  }
  if (tour) {
    await page.getByRole('button', { name: '播放完整讲解', exact: true }).click()
    await page.getByLabel('讲解倍速').selectOption('4')
  } else {
    if (!following) await page.getByRole('button', { name: '发起请求 R17' }).click()
    await page.getByLabel(following ? '跟拍速度' : '播放倍速').selectOption('2')
    await page.getByRole('button', { name: following ? '播放跟拍' : '播放', exact: true }).click()
  }
  return page.evaluate(
    async ({ previewMs, following, tour }) => {
      const node = document.querySelector('main')
      const canvas = document.querySelector('canvas')
      const rail = document.querySelector('[aria-label="跟拍位置"]')
      const scene = document.querySelector('.request-world')
      const steps = new Set(),
        gaps = []
      let started = 0,
        last = 0,
        frames = 0,
        draw = window.draws
      while (true) {
        const time = await new Promise(requestAnimationFrame)
        started ||= time
        if (time - started > 145000) throw Error('Playback did not finish')
        if (canvas !== document.querySelector('canvas')) throw Error('WebGL canvas replaced')
        steps.add(Number(following ? scene.dataset.followStep : node.dataset.step))
        if (draw !== window.draws) {
          if (last) gaps.push(time - last)
          draw = window.draws
          last = time
          frames++
        }
        if (
          tour
            ? !!document.querySelector('footer button.blue-action')?.textContent.includes('自己走一遍')
            : following
              ? rail.value === rail.max
              : node.dataset.event === 'release'
        )
          break
      }
      gaps.sort((a, b) => a - b)
      if (steps.size !== (following ? 9 : 37) || frames < 37) throw Error('Missed R17 steps or frames')
      const elapsed = last - started
      return {
        speed: tour ? 4 : 2,
        previewMs,
        steps: steps.size,
        frames,
        elapsed: Math.round(elapsed),
        fps: +((1000 * (frames - 1)) / elapsed).toFixed(1),
        p95FrameMs: +gaps[Math.floor(gaps.length * 0.95)].toFixed(2),
        longestFrameMs: +gaps.at(-1).toFixed(2),
      }
    },
    { previewMs, following, tour },
  )
}
report.tour = await measurePlayback(1100, 'tour')
console.log('R17 four layers', report.tour)
report.playback = await measurePlayback(0)
report.withPreview = await measurePlayback(1100)
report.follow = await measurePlayback(0, 'follow')
console.log('R17 continuous tracking', report.follow)
console.log('R17 immediate playback', report.playback, 'after preview', report.withPreview)
await browser.close()
mkdirSync('evidence', { recursive: true })
writeFileSync('evidence/performance.json', JSON.stringify(report, null, 2) + '\n')
