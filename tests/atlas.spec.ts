import { test, expect, open, button, field, fit, snap, details } from './browser'
import { catalog } from '../src/lessons'
import index from '../src/atlas/topics.json' with { type: 'json' }
import { readFile, stat } from 'node:fs/promises'

const route = (n: number) => 'kv-' + String(n).padStart(2, '0')
test('126 bookmarks open an event in the same renderer and allow interaction', async ({ page }) => {
  test.setTimeout(100000)
  await open(page, 'lab?case=3')
  const canvas = await page.locator('canvas').elementHandle()
  const links = [
    ...catalog.map((c) => c.id),
    ...index.entries.map((t) => route(t.id)),
    'boundary',
    'critical',
    'rollback',
  ]
  expect(links).toHaveLength(126)
  const panel = page.locator('.study-panel')
  for (const id of links) {
    await test.step(id, async () => {
      await page.evaluate((x) => (location.hash = x), id)
      if (['follow', 'slot'].includes(id)) {
        await expect(page.locator('main')).toHaveClass(/in-run/)
        await details(page)
        await expect(page.locator('.request-inspector')).toBeVisible()
      } else {
        await expect(panel).toHaveAttribute('data-study', id)
        await expect(panel.locator('h2').first()).toBeVisible()
        await expect(panel.locator('a').first()).toHaveAttribute(
          'href',
          /github\.com\/.*\/blob\/[0-9a-f]{40}\//,
        )
        if (!id.startsWith('kv-')) {
          const inputs = panel
            .locator('select:enabled,input:not([type=file]):enabled')
            .filter({ visible: true })
          if (await inputs.count()) await inputs.first().press('ArrowRight')
          else await panel.locator('.exp-compare > summary').click()
        }
      }
      await fit(page)
      await expect(page.locator('canvas')).toHaveCount(1)
      expect(await canvas!.evaluate((el) => el === document.querySelector('canvas'))).toBe(true)
    })
  }
  await button(page, '原理索引').click()
  const search = page.getByRole('searchbox')
  await search.fill('extract_block_addrs')
  await expect(page.locator('[data-topic=kv-21]')).toBeVisible()
  await search.fill('xyz-no-matching-topic')
  await expect(page.getByRole('dialog')).toContainText('没有找到')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

test('data topics keep a verifiable condition and observable result in the request context', async ({
  page,
}) => {
  test.setTimeout(90000)
  await open(page, 'lab?case=3')
  const article = page.locator('.study-panel .study-view')
  for (const t of index.entries) {
    await test.step(t.name, async () => {
      const id = route(t.id)
      await page.evaluate((v) => (location.hash = v), id)
      await expect(page.locator('.study-panel')).toHaveAttribute('data-study', id)
      await expect(article.locator('.study-notes a')).toHaveCount(t.refs.length)
      const output = article.locator(
        '.kv-explain,.kv-eq,.kv-values,.kv-table,.kv-flow,.kv-counters,.kv-buckets,.kv-memory,.kv-layer-map',
      )
      const before = await output.allTextContents()
      const click = (name: string) => button(article, name).first().click()
      const set = (name: string, value: string) => field(article, name).first().selectOption(value)
      const adjust = (name: string) => field(article, name).first().press('ArrowRight')
      switch (t.id) {
        case 1:
          await click('TP 16')
          await expect(article).toContainText('2 份副本')
          break
        case 2:
          await click('V3.2 · DSA')
          break
        case 3:
          await article.getByRole('switch', { name: '本层有独立索引' }).click()
          break
        case 4:
          await click('尾窗重放')
          break
        case 5:
          await set('状态精度', '2')
          break
        case 6:
          await adjust('SWA 层数')
          break
        case 7:
          await click('MLA')
          break
        case 8:
          await set('P7 所有者', '2')
          break
        case 9:
          await click('Layer-outer')
          break
        case 10:
          await click('补齐全部状态')
          break
        case 11:
          await article.getByRole('switch').click()
          break
        case 12:
          await click('载入交错反例')
          await expect(article).toContainText('1,835,008')
          break
        case 13:
          await click('HND')
          await expect(article).toContainText('88,576')
          break
        case 14:
          await article.getByRole('switch').click()
          break
        case 15:
          await set('PP', '4')
          break
        case 16:
          await click('R1')
          break
        case 17:
          await click('K')
          break
        case 18:
          await adjust('单层有效载荷')
          break
        case 19:
          await article.getByRole('switch', { name: '本层有独立索引' }).click()
          break
        case 20:
          await click('512 KiB · 宽指数')
          break
        case 21:
          await click('Layerwise')
          break
        case 22:
          await click('读取 · Scatter')
          break
        case 23:
          await click('独立缓冲域')
          break
        case 24:
          await set('首个冷分片', 'short')
          break
        case 25:
          await adjust('不同块数')
          break
        case 26:
          await click('下一个回调')
          break
        case 27:
          await click('成功')
          break
        case 28:
          await click('传输策略')
          break
        case 29:
          await set('首个冷分片', 'timeout')
          await article.getByRole('switch').click()
          break
        case 30:
          await click('全冷重算')
          break
      }
      await expect.poll(() => output.allTextContents()).not.toEqual(before)
    })
  }
})

test('file inspector reads 128 bytes locally, checks sidecars, rejects wrong lengths and padding', async ({
  page,
}, t) => {
  await open(page, 'kv-17')
  const word = page.locator('.kv-word')
  const location = field(page, '文件偏移')
  const raw = field(page, '选择本地裸 KV 文件')
  const meta = field(page, '选择布局清单')
  await expect(location).toHaveValue('0x00842b80')
  await page.locator('.kv-hex-split').evaluate((e) => e.scrollIntoView({ block: 'center' }))
  await snap(page, 'hex')
  async function download(label: string) {
    const waiting = page.waitForEvent('download')
    await button(page, label).click()
    const file = await waiting
    const name = t.outputPath(file.suggestedFilename())
    await file.saveAs(name)
    return name
  }
  const name = await download('导出 16 MiB 样本')
  const json = await download('导出布局清单')
  expect((await stat(name)).size).toBe(16777216)
  expect((await readFile(name)).readUInt16LE(8661888)).toBe(0xbe7e)
  const manifest = JSON.parse(await readFile(json, 'utf8'))
  expect(manifest.offset).toBe(8661888)
  await raw.setInputFiles(name)
  await expect(word).toContainText('7e be')
  await button(page, 'HND').click()
  await expect(page.locator('.study-panel')).toContainText('长度相同不能证明布局兼容')
  await expect(word).not.toContainText('7e be')
  await expect(page.locator('.request-world')).not.toHaveAttribute('aria-label', /0xbe7e/)
  await meta.setInputFiles(json)
  await expect(page.locator('.study-panel')).toContainText('本地文件在此处吻合')
  await expect(word).toContainText('-0.2480469')
  await expect(page.locator('.request-world')).toHaveAttribute('aria-label', /本地文件.*0xbe7e/)
  await meta.setInputFiles({
    name: 'broken.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ ...manifest, endianness: 'big' })),
  })
  await expect(page.getByRole('alert')).toContainText('endianness')
  await meta.setInputFiles(json)
  await button(page, '字节 0x00842b81').click()
  await expect(location).toHaveValue('0x00842b81')
  await expect(word).toContainText('7e be')
  await location.fill('16777215')
  await button(page, '反查坐标').click()
  await expect(field(page, '层号 L')).toHaveValue('31')
  await expect(field(page, '页内位置 s')).toHaveValue('127')
  await location.fill('0x1000000')
  await button(page, '反查坐标').click()
  await expect(page.getByRole('alert')).toContainText('16,777,215')
  await raw.setInputFiles({
    name: 'short.bin',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from('abc'),
  })
  await expect(word).toHaveCount(0)
  await expect(page.locator('.study-panel')).toContainText('已停止解释')
  await button(page, '返回示例').click()
  await field(page, '模型').selectOption('narrow')
  await field(page, '每块 token').selectOption('16')
  await button(page, 'Layerwise').click()
  await button(page, '检查对齐区').click()
  await expect(page.getByRole('alert')).toContainText('补齐区')
  await button(page, '复位').click()
  await expect(page.getByRole('alert')).toHaveCount(0)
})
test('engineering cases, V4 scale segments, grouped I/O CSV and local counters remain accessible', async ({
  page,
}) => {
  await open(page, 'boundary')
  const row = page.locator('.kv-table tr.is-selected td')
  await expect(row.nth(3)).toHaveText('127')
  await button(page, '追加 1 个 token').click()
  await expect(row.nth(3)).toHaveText('0')
  await open(page, 'rollback')
  await button(page, '等待中').click()
  await expect(page.locator('.kv-cursor').nth(1)).toContainText('尚未放行')
  await button(page, '注入失败').click()
  await field(page, '失败策略').selectOption('fail')
  await expect(page.locator('.kv-cursor').nth(1)).toContainText('请求终止')
  await open(page, 'critical')
  await button(page, '短窗口').click()
  await expect(page.locator('.study-panel')).toContainText('Direct 占优')
  await button(page, 'C = S').click()
  await expect(page.locator('.study-panel')).toContainText('两种策略持平')
  await open(page, 'kv-04')
  await expect(page.locator('.kv-packed').first()).toContainText('scale [37,120, 37,376)')
  await field(page, '格式').selectOption('2')
  await expect(page.locator('.study-panel')).toContainText('[8192, 1024, 4096, 512]')
  await open(page, 'kv-21')
  await button(page, 'Layerwise').click()
  await button(page, '选择设备段 L7 · V').click()
  const pending = page.waitForEvent('download')
  await button(page, '导出读取计划 CSV').click()
  const csv = await pending
  const rows = (await readFile((await csv.path())!, 'utf8')).trim().split('\n').slice(1)
  expect(rows).toHaveLength(64)
  expect(rows.filter((line) => line.endsWith(',0'))).toHaveLength(32)
  await open(page, 'kv-30')
  const local = field(page, 'UCM 计数器 JSON')
  await expect(page.locator('.kv-probe dd')).toHaveText(['8', '32', '8'])
  await local.fill(
    JSON.stringify({
      counters_by_rank: {
        0: { cache_load_shards_total: 8 },
        2: { cache_load_shards_total: 7, cache_load_wait_shards_total: 3 },
      },
    }),
  )
  await field(page, '快照 Rank').selectOption('2')
  await expect(page.locator('.kv-probe dd')).toHaveText(['4', '—', '—'])
  await local.fill('{"cache_load_shards_total":-1}')
  await expect(page.getByRole('alert')).toContainText('非负')
})

test('in-place navigation preserves the draft, while a fresh bookmark starts with its own profile', async ({
  page,
}) => {
  await open(page, 'kv-06')
  await field(page, 'SWA 层数').press('ArrowRight')
  await page.getByText('用这组层数计算池宽度').click()
  await expect(field(page, 'SWA 层')).toHaveValue('4')
  await expect(page).toHaveURL(/study=kv-08/)
  await open(page, 'kv-08')
  await expect(field(page, 'SWA 层')).toHaveValue('3')
  await open(page, 'kv-18')
  await page.getByText(/用 18 KiB 算例在文件中/).click()
  await expect(field(page, '每块 token')).toHaveValue('16')
  await button(page, '检查对齐区').click()
  await expect(page.getByRole('alert')).toContainText('补齐区')
})

test('rapid slot changes in both tensor and raw file views leave the last word and position in sync', async ({
  page,
}) => {
  for (const id of ['kv-13', 'kv-17']) {
    await open(page, id)
    const slider = page.locator('.kv-bench input[aria-label="页内位置 s"]')
    await slider.evaluate(async (el: HTMLInputElement) => {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
      for (let i = 1; i <= 149; i++) {
        set.call(el, String(i % 128))
        el.dispatchEvent(new Event('input', { bubbles: true }))
        await new Promise(requestAnimationFrame)
      }
    })
    await expect(slider).toHaveValue('21')
    await expect(page).toHaveURL(/token=149&/)
    if (id === 'kv-17') {
      const text = await page.locator('.kv-word .kv-eq').innerText()
      const word = text.match(/0x[\da-f]{4}/i)![0]
      await expect(page.locator('.request-world')).toHaveAttribute('aria-label', new RegExp(word + '$'))
    }
  }
})
