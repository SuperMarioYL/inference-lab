import { test, expect, button, field, open, fit, details, depth, snap } from './browser'

// The same view is shared by the in-app browser and local file bookmarks.
const r17 =
  'run?case=3&step=19&view=forward&token=133&query=513&layer=16&group=0&rank=0&head=3&part=1&dim=64'
test('Q514 leads to the same contribution, V bytes and row after a round trip', async ({ page }) => {
  await page.setViewportSize({ width: 601, height: 854 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await open(page, r17)
  await button(page, '切换主题').click()
  const time = await field(page, '执行时刻').inputValue()
  const notes = page.locator('.annotations')
  await expect(page.locator('.right-column')).toHaveCount(0)
  await expect(notes.getByRole('button')).toHaveCount(4)
  await expect(page.locator('.figure-caption')).toContainText('384')
  await expect(page.locator('.figure-caption')).toContainText('128')
  await expect(notes).toContainText('P7')
  await expect(notes).toContainText('−∞')
  await expect(notes).toContainText('-0.0001139')
  const tick = (name: string) =>
    page.locator('.diagram-labels text').filter({ hasText: new RegExp('^' + name + '$') })
  await expect(tick('134')).toBeVisible()
  await snap(page, 'annotated-prefill')
  const col = (await tick('134').boundingBox())!
  for (const [q, expected] of [
    ['Q514', '0.0004594'],
    ['Q513', '0.0014179'],
  ]) {
    const row = (await tick(q).boundingBox())!
    await page.mouse.move(col.x + col.width / 2, row.y + row.height / 2)
    await expect(page.locator('.world-tip')).toContainText(expected)
  }
  await button(page, '图注').click()
  await expect(notes).toHaveCount(0)
  await button(page, '图注').click()
  await notes.getByRole('button', { name: /因果掩码/ }).click()
  await expect(page.locator('h1')).toContainText('Q513')
  await expect(notes).toContainText('α = 0.0000000')
  await expect(button(page, '追踪选中位置')).toContainText('#514')
  await button(page, '返回上一级').click()
  await expect(button(page, '追踪选中位置')).toContainText('#134')
  await expect(notes).toContainText('查询 Q514')
  await notes.getByRole('button', { name: /历史键/ }).click()
  await expect(page.locator('.figure-caption')).toContainText('K[5, 3, 64]')
  await button(page, '返回上一级').click()
  await notes.getByRole('button', { name: /权重 α/ }).click()
  await expect(page.locator('.request-world')).toHaveAttribute('data-view', 'attention')
  await expect(notes).toContainText('0.0004594')
  await notes.getByRole('button', { name: /单列贡献/ }).click()
  await expect(page.locator('.figure-caption')).toContainText('V[5, 3, 64]')
  await expect(notes).toContainText('0xbe7e')
  await expect(notes).toContainText('1 + 126/128 = 1.984375')
  await button(page, '返回上一级').click()
  await button(page, '返回上一级').click()
  await expect(page.locator('.request-world')).toHaveAttribute('data-view', 'forward')
  await expect(field(page, '执行时刻')).toHaveValue(time)
  await expect(button(page, '追踪选中位置')).toContainText('B1[5] → P7')
  await expect(page.locator('.figure-scale')).toContainText('2 / 128')
  await page.locator('.figure-scale button').click()
  await expect(button(page, '追踪选中位置')).toContainText('#514')
  await expect(page.locator('.figure-caption')).toContainText('P11')
  await button(page, '返回上一级').click()
  await expect(button(page, '追踪选中位置')).toContainText('#134')
  await details(page, '原理')
  await expect(page.locator('.linked-topics .explain-link').first()).toBeVisible()
  await details(page, '源码')
  await expect(page.locator('.event-source a').first()).toHaveAttribute('href', /github\.com\//)
  await page.keyboard.press('Escape')
  await expect(page.locator('.right-column')).toHaveCount(0)
  await expect(field(page, '执行时刻')).toHaveValue(time)
})

test('an I/O callout follows the correct leg and returns to the original B1 and time', async ({ page }) => {
  await page.setViewportSize({ width: 601, height: 854 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await open(page, 'run?case=3&step=6')
  const time = await field(page, '执行时刻').inputValue()
  const notes = page.locator('.annotations')
  await expect(notes).toContainText('B1 主机命中')
  await notes.getByRole('button', { name: /B2 后端读取/ }).click()
  await expect(page.locator('main')).toHaveAttribute('data-event', 'wait')
  await expect(button(page, '追踪选中位置')).toContainText('#262')
  await expect(notes).toContainText('Posix → DRAM · 50%')
  await expect(notes).toContainText('DRAM → HBM · 已完成')
  await expect(page.locator('.figure-caption')).toContainText('128')
  await depth(page, 'L3 · 块表')
  await expect(notes).toContainText('P2 尚不可读')
  // P2 sits above two other pages. Its callout must pass between
  // columns, leaving the P10 and P18 identifiers readable.
  const path = page.locator('.leaders g[data-action="look:tensor"] path')
  await expect(path).toHaveAttribute('d', /^M/)
  const crossings = await path.evaluate((line: SVGPathElement) => {
    const { x, y } = line.ownerSVGElement!.getBoundingClientRect()
    const pages = Array.from(document.querySelectorAll('.diagram-labels text')).filter((t) =>
      ['P10', 'P18'].includes(t.textContent ?? ''),
    )
    return pages.map((t) => {
      const box = t.getBoundingClientRect()
      for (let px = 0; px < line.getTotalLength(); px++) {
        const a = line.getPointAtLength(px)
        if (a.x + x > box.left && a.x + x < box.right && a.y + y > box.top && a.y + y < box.bottom)
          return true
      }
      return false
    })
  })
  expect(crossings).toEqual([false, false])
  await button(page, '返回上一级').click()
  await expect(button(page, '追踪选中位置')).toContainText('#262')
  await button(page, '返回上一级').click()
  await expect(button(page, '追踪选中位置')).toContainText('#134')
  await expect(field(page, '执行时刻')).toHaveValue(time)
  await depth(page, 'L4 · 张量')
  await expect(notes).toContainText('布局试算')
  await expect(page.locator('.figure-caption')).toContainText('尚不可读')
})

test('leaders and their labels stay inside the drawing in both reading directions', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await open(page, r17)
  for (const [width, height] of [
    [390, 844],
    [601, 854],
    [1280, 720],
    [1920, 1080],
  ]) {
    await page.setViewportSize({ width, height })
    await expect(page.locator('.annotations')).toHaveAttribute('data-mode', width < 840 ? 'ends' : 'sides')
    await fit(page)
    await expect
      .poll(() =>
        page.locator('.annotations').evaluate((el) => {
          const box = el.getBoundingClientRect()
          const labels = Array.from(el.querySelectorAll('button'), (n) => n.getBoundingClientRect())
          const dots = Array.from(el.querySelectorAll('circle'), (n) => n.getBoundingClientRect())
          const inside = (r: DOMRect) =>
            r.left >= box.left && r.top >= box.top && r.right <= box.right && r.bottom <= box.bottom
          const overlaps = (a: DOMRect, b: DOMRect) =>
            a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
          return (
            dots.length === 4 &&
            labels.length === 4 &&
            [...labels, ...dots].every(inside) &&
            labels.every((a, i) => ![...dots, ...labels.slice(i + 1)].some((b) => overlaps(a, b)))
          )
        }),
      )
      .toBe(true)
    await details(page)
    await expect(page.locator('canvas')).toBeVisible()
    await expect(page.locator('.annotation').first()).toBeInViewport()
    await button(page, '关闭详情').click()
    await expect(page.locator('canvas')).toBeVisible()
  }
})

test('HND numbering and byte stride agree in the annotation, inspector and attention drill', async ({
  page,
}) => {
  await open(page, r17.replace('view=forward', 'view=tensor&order=HND'))
  await expect(page.locator('.figure-caption')).toContainText('V[3, 5, 64]')
  await expect(page.locator('.annotations')).toContainText('128 × 2 B')
  await details(page)
  await expect(page.locator('.request-inspector')).toContainText('V[3, 5, 64]')
  await depth(page, 'L5 · Attention')
  await page.getByText(/沿 V\[3, 5, 64\] 反查 BF16 字节/).click()
  await expect(page.locator('.figure-caption')).toContainText('V[3, 5, 64]')
  await expect(page.locator('.annotations')).toContainText('0xbe7e')
})
