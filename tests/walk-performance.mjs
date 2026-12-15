// Measure the public controls in the offline build, including layout/paint.
// These durations include Playwright overhead and are not inference times.
import { chromium, expect } from '@playwright/test'
import { createHash } from 'node:crypto'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'

const file = resolve('dist/inference-lab.html')
const browser = await chromium.launch({ args: ['--gl=angle', '--enable-gpu'] })
const viewport = { width: 1440, height: 900 }
const page = await browser.newPage({ viewport, offline: true })
const errors = []
page.on('pageerror', (err) => errors.push(err.message))
page.on('console', (msg) => {
  if (msg.type() === 'error') errors.push(msg.text().slice(0, 256))
})
page.on('request', (req) => {
  if (/^https?:/.test(req.url())) errors.push(req.url())
})
const route =
  '#debug?case=8&deployment=cluster&tp=8&model=q235&n=4096&block=16&local=1&host=0&disk=255&rank=7&layer=50&token=21'
const samples = []
const button = (name) => page.getByRole('button', { name, exact: true })
async function measure(label, run) {
  const t = performance.now()
  await run()
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(null)))),
  )
  samples.push({ label, ms: Math.round(performance.now() - t) })
}
try {
  await measure('open', async () => {
    await page.goto(pathToFileURL(file).href + route)
    await expect(page.locator('.dbg-chosen')).toContainText('#22')
    await expect(page.getByLabel('观察层')).toHaveValue('50')
    await expect(page.getByLabel('观察设备')).toHaveValue('7')
  })
  const step = page.getByLabel('定位讲解步骤')
  const sum = await step.locator('option').filter({ hasText: '#4096 · 加权求和' }).getAttribute('value')
  await measure('full-row', async () => {
    await step.selectOption(sum)
    await expect(page.locator('.dbg-bars button')).toHaveCount(4096)
    await expect(page.locator('.dbg-dependency')).toContainText('P7')
  })
  mkdirSync('evidence', { recursive: true })
  await page.screenshot({ path: 'evidence/debug-4096.png' })
  for (const pos of [4096, 22, 4096, 22])
    await measure('select-' + pos, async () => {
      await button('#' + pos).click()
      await expect(page.locator('.dbg-chosen')).toContainText('#' + pos + ' ·')
      await expect(page.locator('.dbg-bars [aria-pressed=true]')).toHaveAttribute(
        'aria-label',
        '查看位置 ' + pos + ' 的权重',
      )
    })
  await measure('merge', async () => {
    await button('下一步').click()
    await expect(page.locator('main')).toHaveAttribute('data-op', 'project')
    await expect(page.locator('.dbg-matrix')).toBeVisible()
  })
  assert.deepEqual(errors, [])
  const result = {
    route,
    htmlSHA256: createHash('sha256').update(readFileSync(file)).digest('hex'),
    browser: browser.version(),
    viewport,
    samples,
  }
  writeFileSync('evidence/walk-performance.json', JSON.stringify(result, null, 2) + '\n')
  console.log(result)
} finally {
  await browser.close()
}
