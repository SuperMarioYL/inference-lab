import { test, expect } from '@playwright/test'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
test.use({ offline: true, launchOptions: { args: ['--disable-webgl'] } })
test('a browser without WebGL can inspect the same trace, tensor and binary payload', async ({ page }) => {
  page.on('pageerror', (e) => {
    throw e
  })
  page.on('request', (r) => expect(r.url()).not.toMatch(/^https?:/))
  await page.goto(pathToFileURL(resolve('dist/inference-lab.html')).href+'#lab?case=3')
  await expect(page.locator('.plain-scene')).toContainText('二维部件目录')
  await page.getByText('发起请求 R17').click()
  await page.getByLabel('执行轨道').click()
  await page.getByText('数据准备', { exact: true }).click()
  await page.getByLabel('切换视角').click()
  await page.getByTitle('L3 · 块表').click()
  await page.getByText('G0 B1 → P7').click()
  await expect(page.locator('.request-inspector')).toContainText('4,331,392 B')
  await page.getByText(/在文件中检查/).click()
  await expect(page.locator('.kv-word')).toContainText('-0.2480469')
  await page.getByText('返回请求现场').click()
  await expect(page.locator('main')).toHaveAttribute('data-event', 'wait')
})
