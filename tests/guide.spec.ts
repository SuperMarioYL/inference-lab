import { test, expect, button, open, url } from './browser'
import type { Page } from '@playwright/test'

const link = (page: Page, name: string) => page.getByRole('link', { name, exact: true })

test('a first-time visitor can follow one button from a question to reuse and change one word', async ({
  page,
}) => {
  test.setTimeout(48000)
  await page.setViewportSize({ width: 1280, height: 720 })
  await page.goto(url)
  await expect(page).toHaveTitle('vLLM × UCM · 推理实验室')
  await expect(page.locator('h1')).toContainText('驶回')
  await expect(page.locator('vite-error-overlay')).toHaveCount(0)
  await expect(page.locator('.dbg-footer')).toHaveCount(0)
  await button(page, '开始跟踪「驶回」').click()
  await expect(page.locator('.guide-cache')).toContainText('现在能复用 128')
  await button(page, '把缓存取回显存').click()
  await expect(page.locator('.guide-cache')).toContainText('取回后能复用 384', { timeout: 24000 })
  await expect(page.locator('.guide-cache-row').filter({ hasText: '硬盘' })).toContainText('硬盘主机内存显存')
  await expect(page.locator('h1')).toContainText('130')
  await button(page, '计算并保存这个词').click()
  await expect(page.locator('.guide-slots')).toContainText('P6')
  await expect(page.locator('.guide-value')).toContainText('已预留')
  await button(page, '写入显存').click()
  await expect(page.locator('.guide-value')).toContainText('0.12158203')
  await button(page, '看问号怎么用它').click()
  await expect(page.locator('.guide-math')).toContainText('0.12158203')
  await expect(page.locator('.guide-math')).toContainText('0.0001066')
  await expect(page.locator('footer')).toContainText('第 514 个位置读取')
  await button(page, '选出第一个结果').click()
  await button(page, '选出结果').click()
  await expect(page.locator('.guide-candidates p')).toContainText('ID 315')
  await button(page, '接着生成').click()
  await expect(page.locator('.guide-outputs b')).toHaveText(['ID 315', 'ID 301', 'ID 308', 'ID 311'])
  await button(page, '再问一次，比较计算量').click()
  const counts = page.locator('.guide-replay strong')
  await expect(counts).toHaveText(['新算 514', '新算 130', '新算 2'])
  await link(page, '本步详情').click()
  await expect(page.locator('.dbg-out')).toContainText('计算 2 个')
  await link(page, '返回导览').click()
  await button(page, '试试只改「驶回」').click()
  await expect(counts).toHaveText(['新算 130', '新算 2', '新算 130'])
  await expect(page).toHaveURL(/editWord=1/)
  await page.reload()
  await expect(page.locator('.guide-narration p')).toContainText('385–512')
  await link(page, '本步详情').click()
  await expect(page.locator('.dbg-out')).toContainText('计算 130 个')
  await link(page, '返回导览').click()
  await button(page, '恢复原文再比较').click()
  await expect(counts.last()).toHaveText('新算 2')
  await button(page, '从头再看').click()
  await expect(button(page, '开始跟踪「驶回」')).toBeVisible()
})

test('word, memory cell and reading stay together across navigation and spatial drill-down', async ({
  page,
}) => {
  await open(page)
  await button(page, '渔船 #389').click()
  await expect(button(page, '开始跟踪「渔船」')).toBeVisible()
  await button(page, '第4步，写入显存').click()
  await expect(page.locator('.guide-slots')).toContainText('第 5 格')
  await button(page, '放大这一格').click()
  await expect(page.locator('.guide-value')).toContainText('0.14550781')
  await page.keyboard.press('ArrowRight')
  await expect(page.locator('.guide-math')).toContainText('0.14550781')
  await expect(page).toHaveURL(/lesson=sum&word=389/)
  await link(page, '本步详情').click()
  await expect(page.locator('.dbg-dependency')).toContainText('#389')
  await expect(page.locator('.dbg-summary')).toContainText('0.14550781')
  await link(page, '返回导览').click()
  const world = page.locator('.request-world')
  await button(page, '分配权重').click()
  await world.locator('[data-at="weight"]').click()
  await expect(world).toHaveAttribute('data-anchor', 'weight')
  await link(page, '工程视图').click()
  await expect(world).toHaveAttribute('data-view', 'attention')
  await expect(world).toHaveAttribute('data-camera', 'auto')
  await expect(world).not.toHaveAttribute('data-anchor', 'weight')
  await expect(page.locator('h1')).toContainText('Q514')
  await expect(button(page, '追踪选中位置')).toContainText('#389')
  await link(page, '返回导览').click()
  await expect(button(page, '渔船 #389')).toHaveAttribute('aria-pressed', 'true')
  await button(page, '驶回 #390').click()
  await expect(page.locator('.guide-math')).toContainText('0.12158203')
  await button(page, '上一步').click()
  await expect(page.locator('.guide-slots')).toContainText('第 6 格')
  await page.keyboard.press('ArrowLeft')
  await expect(page.locator('main')).toHaveAttribute('data-op', 'resume')
})

test('desktop layouts keep the diagram, explanation and action together with WebGL disabled', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const getContext = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (
      this: HTMLCanvasElement,
      id: string,
      ...args: unknown[]
    ) {
      return id.startsWith('webgl') ? null : Reflect.apply(getContext, this, [id, ...args])
    } as typeof getContext
  })
  await open(page)
  await expect(link(page, '工程视图')).toHaveCount(0)
  await expect(page.locator('.guide-head')).toContainText('浏览器未启用 WebGL 2')
  for (const [width, height] of [
    [1280, 640],
    [1536, 864],
    [1920, 1080],
  ]) {
    await page.setViewportSize({ width, height })
    await button(page, '切换主题').click()
    for (let i = 0; i < 8; i++) {
      await expect(page.locator('.guide-progress [aria-current]')).toHaveAccessibleName(
        new RegExp('第' + (i + 1) + '步'),
      )
      const issue = await page.evaluate(() =>
        [
          ...document.querySelectorAll(
            'main,.guide-scroll,.guide-page,.guide-progress,.guide-figure,.guide-controls',
          ),
        ]
          .filter((e) => e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1)
          .map((e) => e.className),
      )
      expect(issue, `${width}x${height} / step ${i + 1}`).toEqual([])
      await page.locator('.guide-next').click()
    }
  }
})

test('one live 3D canvas follows the guide through orbit, storage, attention, generation and reuse', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await open(page)
  const world = page.locator('.guide-space .request-world')
  const pin = (at: string) => world.locator(`[data-at="${at}"]`)
  await expect(world).toHaveAttribute('data-world', 'ready')
  await expect(world).toHaveAttribute('data-lens', 'overview')
  await expect(pin('token')).toBeVisible()
  const canvas = world.locator('canvas')
  const original = await canvas.elementHandle()
  const box = (await canvas.boundingBox())!
  expect(box.width).toBeGreaterThan(640)
  const token = world.locator('svg g circle').nth(1)
  const x = await token.getAttribute('cx')
  await button(page, '渔船 #389').click()
  await expect(pin('token')).toContainText('渔船 #389')
  await expect(token).not.toHaveAttribute('cx', x!)
  await button(page, '驶回 #390').click()
  await expect(token).toHaveAttribute('cx', x!)
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2 + 80, box.y + box.height / 2 - 20, { steps: 6 })
  await page.mouse.up()
  await expect(world).toHaveAttribute('data-camera', 'held')
  await expect(token).not.toHaveAttribute('cx', x!)
  await button(page, '复位镜头').click()
  await expect(world).toHaveAttribute('data-camera', 'auto')
  await expect(token).toHaveAttribute('cx', x!)
  await pin('scheduler').click()
  await expect(world).toHaveAttribute('data-lens', 'execution')
  await button(page, '看全景').click()
  await expect(world).toHaveAttribute('data-lens', 'overview')
  await button(page, '开始跟踪「驶回」').click()
  await expect(world).toHaveAttribute('data-lens', 'overview')
  await pin('die').click()
  await expect(world).toHaveAttribute('data-lens', 'hardware')
  await pin('drive').click()
  await expect(world).toHaveAttribute('data-anchor', 'drive')
  await button(page, '把缓存取回显存').click()
  await expect(world).not.toHaveAttribute('data-anchor', 'drive')
  const status = page.locator('.guide-transfer')
  await expect(page.locator('.guide-cache')).toContainText('取回后能复用 384')
  await button(page, '重放搬运').click()
  // Sample at a fixed cadence so the assertion observes the shorter copy legs, too.
  for (const label of ['第 2 块 · 主机内存到显存', '第 3 块 · 硬盘到主机内存', '第 3 块 · 主机内存到显存']) {
    await expect.poll(() => status.textContent(), { intervals: [80], timeout: 9000 }).toBe(label)
    if (label.includes('硬盘到主机内存')) {
      await expect(page.locator('.guide-cache')).toContainText('现在能复用 128')
      await expect(page.locator('.guide-cache-row').filter({ hasText: '129–256' })).toContainText('待确认')
      await expect(page.locator('.guide-cache-row[data-status="active"]')).toContainText('读入中')
    }
  }
  await expect(page.locator('.guide-cache')).toContainText('取回后能复用 384')
  await expect(pin('scheduler')).toHaveAttribute('data-link', 'to')
  await expect(page.locator('main')).toHaveAttribute('data-op', 'resume')
  await button(page, '计算并保存这个词').click()
  await expect(world).toHaveAttribute('data-lens', 'tensor')
  await expect(pin('page')).toContainText('P6 · 第 6 格')
  await button(page, '看全景').click()
  await expect(pin('page')).toHaveAttribute('data-link', 'from')
  await expect(pin('tensor')).toHaveAttribute('data-link', 'to')
  await button(page, '看问号怎么用它').click()
  await expect(world).toHaveAttribute('data-lens', 'attention')
  await expect(pin('weight')).toContainText('驶回 #390')
  await button(page, '选出第一个结果').click()
  await expect(pin('winner')).toContainText('315')
  await button(page, '接着生成').click()
  await expect(pin('generated')).toContainText('315 · 301 · 308 · 311')
  await button(page, '再问一次，比较计算量').click()
  await expect(world).toHaveAttribute('data-lens', 'data')
  await expect(pin('tensor')).toContainText('已有的 K 和 V')
  await button(page, '试试只改「驶回」').click()
  await expect(pin('tensor')).toHaveCount(0)
  await expect(pin('block')).toContainText('已替换')
  await expect(pin('runner')).toHaveAttribute('data-link', 'to')
  expect(await original!.evaluate((c) => c === document.querySelector('.guide-space canvas'))).toBe(true)
})

test('the right-hand narration, scene anchors and moving value share one pausable clock', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await open(page)
  const world = page.locator('.request-world')
  const phase = page.locator('.flow-phases [aria-current=step]')
  const note = page.locator('.guide-narration p')
  const packet = page.locator('.flow-packet')
  const route = async (from: string, to: string) => {
    await expect(world.locator('button[data-link=from]')).toHaveAttribute('data-at', from)
    await expect(world.locator('button[data-link=to]')).toHaveAttribute('data-at', to)
    await expect(world.locator('button[data-link=to]')).toBeVisible()
  }
  await expect(world).toHaveAttribute('data-world', 'ready')
  await button(page, '送入队列').click()
  await route('token', 'queue')
  await expect(packet).toBeVisible()
  await button(page, '暂停演示').click()
  const progress = page.locator('.flow-phases')
  const stamp = await progress.getAttribute('style')
  const position = await packet.getAttribute('style')
  await page.waitForTimeout(320)
  expect(await progress.getAttribute('style')).toBe(stamp)
  expect(await packet.getAttribute('style')).toBe(position)
  await button(page, '继续演示').click()
  await expect(progress).not.toHaveAttribute('style', stamp!)
  await expect(phase).toHaveText('安排计算', { timeout: 10000 })
  await route('queue', 'scheduler')
  await button(page, '第2步，查缓存').click()
  await page.locator('.guide-cache-row').filter({ hasText: '硬盘' }).click()
  await route('connector', 'drive')
  await expect(phase).toHaveText('查硬盘')
  await button(page, '第4步，写入显存').click()
  await button(page, '写入显存').click()
  await route('layer', 'hbm')
  await expect(world.locator('button[data-link=via]')).toContainText('P6 · 第 6 格')
  await expect(packet).toBeVisible()
  const value = await packet.textContent()
  expect(value).toContain('0.12158203')
  await button(page, '第5步，回看前文').click()
  await page.locator('.guide-math button').first().click()
  await route('hbm', 'layer')
  await expect(packet).toHaveText(value!)
  await expect(note).toContainText('0.12158203')
  await button(page, '渔船 #389').click()
  await expect(phase).toHaveText('读取 K/V')
  await expect(packet).toHaveText('V · 0.14550781')
  await expect(world.locator('button[data-link=via]')).toContainText('第 5 格')
  await button(page, '第7步，接着写').click()
  await page.locator('.guide-outputs button').nth(1).click()
  await route('generated', 'runner')
  await expect(packet).toHaveText('ID 301')
  await expect(page.locator('.guide-outputs [aria-pressed=true]')).toContainText('ID 301')
})
