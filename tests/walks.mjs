// Full-speed UI verification, using only the shipped playback controls and
// event clock. Keep this separate from short, interactive Playwright checks.
import { chromium } from '@playwright/test'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import assert from 'node:assert/strict'

const file = resolve('dist/inference-lab.html')
const url = pathToFileURL(file).href
const browser = await chromium.launch({ args: ['--gl=angle', '--enable-gpu'] })
const checksum = () => createHash('sha256').update(readFileSync(file)).digest('hex')
const result = {
  htmlSHA256: checksum(),
  browser: browser.version(),
  viewport: [1440, 900],
  offline: true,
  speed: 4,
  runs: [],
}
const feature = [
  'store',
  'lookup',
  'read',
  'preempt',
  'score',
  'router',
  'handoff',
  'overlap',
  'resume',
  'draft',
]
async function check(id) {
  const page = await browser.newPage({ offline: true, viewport: { width: 1440, height: 900 } })
  const errors = []
  page.on('request', (r) => {
    if (/^https?:/.test(r.url())) errors.push(r.url())
  })
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (e) => {
    if (e.type() === 'error') errors.push(e.text().slice(0, 220))
  })
  try {
    await page.goto(url + '#debug?case=' + id)
    await page.getByLabel('讲解倍速').selectOption('4')
    const button = (name) => page.getByRole('button', { name, exact: true })
    await button('播放讲解').click()
    const report = await page.evaluate(async () => {
      const t0 = performance.now()
      const main = document.querySelector('main')
      const seen = [],
        ops = [],
        clocks = [],
        issue = []
      let previous = ''
      while (true) {
        const step = main.dataset.step,
          op = main.dataset.op,
          key = step + ':' + op
        if (previous !== key) {
          previous = key
          if (seen.at(-1) !== step) seen.push(step)
          ops.push(op.split('-')[0])
          const title = main.querySelector('h1')?.innerText
          if (!title || !main.querySelector('.dbg-out')?.textContent) issue.push('missing lesson at ' + key)
          if (/undefined|NaN|\bnull\b/.test(main.innerText)) issue.push('invalid value at ' + key)
          for (const el of main.querySelectorAll('.dbg-stage,.dbg-inside,.dbg-footer,.dbg-top'))
            if (el.scrollWidth > el.clientWidth + 1) issue.push('overflow ' + el.className + ' at ' + key)
          if (op === 'slot' || op === 'sum') clocks.push(main.querySelector('.dbg-progress time').innerText)
          if (op === 'release') break
        }
        if (performance.now() - t0 > 150000) throw Error('stalled on ' + key)
        await new Promise(requestAnimationFrame)
      }
      return {
        events: seen.length,
        frames: ops.length,
        operations: [...new Set(ops)],
        clocks,
        issues: issue,
        seconds: Math.round((performance.now() - t0) / 100) / 10,
      }
    })
    assert.deepEqual(report.issues, [])
    assert.deepEqual(errors, [])
    for (const key of [
      'entry',
      'lookup',
      'slot',
      'embed',
      'qkv',
      'rope',
      'store',
      'score',
      'weight',
      'sum',
      'project',
      'hidden',
      'sample',
      'choose',
      'first',
      'decode',
      'output',
      'release',
      feature[id - 1],
    ])
      assert(report.operations.includes(key), 'Missing ' + key + ' in ' + id)
    for (let k = 0; k < report.clocks.length; k += 2) assert.equal(report.clocks[k], report.clocks[k + 1])
    assert.equal(await page.locator('.dbg-output-table button').count(), 4)
    console.log('Passed', id, report.frames, 'stops', report.seconds, 'seconds')
    return { id, ...report }
  } finally {
    await page.close()
  }
}
try {
  for (let id = 1; id <= 10; id += 2) {
    const runs = await Promise.all([check(id), check(id + 1)])
    result.runs.push(...runs)
  }
  assert.equal(checksum(), result.htmlSHA256, 'Offline artifact changed during verification')
  mkdirSync('evidence', { recursive: true })
  writeFileSync('evidence/walks.json', JSON.stringify(result, null, 2) + '\n')
} finally {
  await browser.close()
}
