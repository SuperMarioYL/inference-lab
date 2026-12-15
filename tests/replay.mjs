// Long acceptance path: real controls at 4x, no clock overrides or deep
// links. Record first visits in presentation order from a fresh offline tab.
import { chromium } from '@playwright/test'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import { createHash } from 'node:crypto'
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'

const file = resolve('dist/inference-lab.html')
const browser = await chromium.launch({ args: ['--gl=angle', '--enable-gpu'] })
const results = {
  htmlSHA256: createHash('sha256').update(readFileSync(file)).digest('hex'),
  browser: browser.version(),
  speed: 4,
  offline: true,
  runs: [],
}
const errors = []
try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    offline: true,
    deviceScaleFactor: 1,
  })
  page.on('request', (r) => {
    if (/^https?:/.test(r.url())) errors.push('External request: ' + r.url())
  })
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(0, 350))
  })
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(pathToFileURL(file).href + "#lab?case=3")
  await page.locator('[data-world=ready]').waitFor()
  const button = (name) => page.getByRole('button', { name, exact: true })
  const expected = [
    'prefill',
    'lookup',
    'arrival',
    'preempt',
    'groups',
    'communication',
    'handoff',
    'overlap',
    'resume',
    'draft',
  ]
  for (let id = 1; id <= 10; id++) {
    await button('选择案例').click()
    await page
      .locator('.req-presets button')
      .nth(id - 1)
      .click()
    const name = await button('选择案例').innerText()
    await button('播放完整讲解').click()
    await page.getByLabel('讲解倍速').selectOption('4')
    const report = await page.evaluate(async () => {
      const t0 = performance.now()
      const main = document.querySelector('main')
      const canvas = document.querySelector('canvas')
      const chapters = document.querySelector('select[aria-label=跳转讲解]')
      const steps = [],
        cues = [],
        lenses = [],
        titles = []
      let last = -1
      while (true) {
        if (performance.now() - t0 > 145000) throw Error('Playback did not finish')
        if (canvas !== document.querySelector('canvas')) throw Error('Canvas replaced')
        const step = Number(main.dataset.step)
        const stage = document.querySelector('.request-world')
        const time = Number(stage.dataset.clock)
        if (time < last - 1e-7) throw Error('Trace reversed at ' + step)
        last = time
        if (step !== steps.at(-1)) steps.push(step)
        if (chapters.selectedIndex >= cues.length) {
          cues.push(document.querySelector('footer').dataset.cue)
          lenses.push(stage.dataset.lens)
          titles.push(document.querySelector('h1').innerText)
        }
        if (document.querySelector('footer .blue-action')?.textContent.includes('自己走一遍')) break
        await new Promise(requestAnimationFrame)
      }
      return {
        steps: steps.length,
        cues,
        chapters: chapters.options.length,
        landmarks: [...new Set(lenses)],
        first: titles[0],
        last: titles.at(-1),
        event: main.dataset.event,
        held: document.querySelector('.request-world').dataset.track,
        elapsedSeconds: Math.round((performance.now() - t0) / 100) / 10,
      }
    })
    assert.equal(report.held, 'unbound')
    assert.equal(report.event, 'release')
    assert.equal(report.cues.length, report.chapters)
    assert(report.cues.includes(expected[id - 1]))
    if (id === 1) assert(!report.cues.includes('copy'))
    if (id === 10) assert.equal(report.cues.filter((x) => x === 'handoff').length, 2)
    assert.equal(errors.length, 0, errors.slice(0, 4).join('\n'))
    await button('自己走一遍').click()
    assert.equal(await page.locator('main').getAttribute('data-event'), 'entry')
    await page.locator('footer .blue-action').click()
    assert.equal(await page.locator('main').getAttribute('data-step'), '2')
    results.runs.push({ id, name, ...report })
    console.log(id, name, report.chapters, 'chapters', report.steps, 'events', report.elapsedSeconds, 's')
    await button('场景配置').click()
  }
  mkdirSync('evidence', { recursive: true })
  writeFileSync('evidence/tours.json', JSON.stringify(results, null, 2) + '\n')
} finally {
  await browser.close()
}
