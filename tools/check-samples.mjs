// Re-use the real UI exporter. It owns the sidecar schema and the BF16 decoder.
import { chromium, expect } from '@playwright/test'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { readFile } from 'node:fs/promises'

const dir = process.argv[2]
const browser = await chromium.launch()
try {
  const page = await browser.newPage({ offline: true })
  page.on('pageerror', (e) => {
    throw e
  })
  page.on('request', (r) => expect(r.url()).not.toMatch(/^https?:/))
  const html = pathToFileURL(resolve('dist/inference-lab.html')).href
  const dirFile = (name) => resolve(dir, name)
  for (const [route, prefix, nhd, hnd, rows] of [
    ['#run?case=3&step=6&view=bits&study=kv-17', 'R17-', 4331392, 4425088, 32],
    ['#kv-17', '', 8661888, 8750464, 8],
  ]) {
    await page.goto('about:blank')
    await page.goto(html + route)
    for (const order of ['NHD', 'HND']) {
      const button = (name) => page.getByRole('button', { name, exact: true })
      await button('复位').click()
      await button(order).click()
      await page.getByLabel('选择本地裸 KV 文件').setInputFiles(dirFile(prefix + order + '.bin'))
      const word = page.locator('.kv-word .kv-eq')
      await expect(word).toContainText('0x3fc0')
      const download = page.waitForEvent('download')
      await button('导出布局清单').click()
      const json = dirFile(prefix + order + '.json')
      await (await download).saveAs(json)
      const meta = JSON.parse(await readFile(json, 'utf8'))
      expect(meta.offset).toBe(order === 'NHD' ? nhd : hnd)
      expect(meta.deviceRows).toBe(rows)
      expect(meta.origin).toBe('local-file')
      await button(order === 'NHD' ? 'HND' : 'NHD').click()
      await expect(word).toContainText('0x0000')
      await expect(page.locator('.request-world')).toHaveAttribute('aria-label', /本地文件.*0x0000/)
      await page.getByLabel('选择布局清单').setInputFiles(json)
      await expect(word).toContainText('0x3fc0')
      await expect(page.locator('.study-panel')).toContainText('本地文件在此处吻合')
      await expect(page.locator('.request-world')).toHaveAttribute('aria-label', /本地文件.*0x3fc0/)
      console.log(
        prefix + order,
        meta.bytes,
        meta.offset,
        'BF16',
        meta.value,
        'misread 0, restored',
        meta.value,
      )
    }
  }
} finally {
  await browser.close()
}
