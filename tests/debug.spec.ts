import { test, expect, field, open, button, snap, url } from './browser'
import type { Page } from '@playwright/test'

async function locate(page: Page, contains: string) {
  const select = field(page, '定位讲解步骤')
  const option = select.locator('option').filter({ hasText: contains }).first()
  await select.selectOption((await option.getAttribute('value'))!)
}
test('the guide opens the paused debugger on #390 and reaches the same V at #514', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(url)
  await page.getByRole('link', { name: '本步详情' }).click()
  await expect(button(page, '播放讲解')).toBeVisible()
  await expect(page.locator('h1')).toContainText('514')
  await expect(button(page, '选择任意词元')).toContainText('#390')
  await expect(page.locator('.dbg-wordline [aria-pressed=true]')).toContainText('驶回')
  await expect(page.locator('.dbg-map button')).toHaveCount(5)
  await snap(page, 'debug-request')
  await button(page, '选择块 B1').click()
  await page.locator('.dbg-token-grid button').filter({ hasText: '#134' }).click()
  await expect(button(page, '选择任意词元')).toContainText('#134')
  await button(page, '#390').click()
  await locate(page, '#390 · 找到写入位置')
  const formula = page.locator('.dbg-eq')
  await expect(formula).toContainText('6 × 128 + 5 = 773')
  const frozen = await page.locator('.dbg-progress time').innerText()
  await button(page, '定位到槽').click()
  await expect(page.locator('.dbg-code [data-var=slot_ids]')).toHaveAttribute('aria-pressed', 'true')
  await page.locator('.dbg-code [data-var=block_numbers]').first().click()
  await expect(button(page, '从块表取页号')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.dbg-bound')).toContainText('物理页 = 6')
  await snap(page, 'debug-slot')
  await button(page, '计算').click()
  await locate(page, '#390 · 产生查询与缓存')
  await button(page, 'V · 内容').click()
  await button(page, '权重 第 1 行 第 3 列').click()
  await expect(page.locator('.dbg-formula')).toContainText('第 1 行 · 第 3 列')
  await expect(page.locator('.dbg-progress time')).toHaveText(frozen)
  await field(page, '观察第几项').fill('65')
  await field(page, '观察第几项').press('Enter')
  await expect(page.locator('.dbg-formula')).toContainText('第 65 行 · 第 3 列')
  await snap(page, 'debug-matrix')
  await button(page, '直接看 V 写入缓存').click()
  await expect(page.locator('.dbg-slice canvas')).toBeVisible()
  await expect(page.locator('.dbg-legend')).toContainText('等待整轮确认')
  await expect(page.locator('.dbg-out')).toContainText('P6')
  await button(page, '下一次使用').click()
  await expect(page.locator('h1')).toContainText('#391')
  await button(page, '返回').click()
  await expect(page.locator('h1')).toContainText('写入 P6')
  await locate(page, '#514 · 加权求和')
  await expect(page.locator('.dbg-dependency')).toContainText('#390')
  await expect(page.locator('.dbg-dependency')).toContainText('P6')
  await expect(page.locator('.dbg-summary')).toContainText('0.12158203')
  await snap(page, 'debug-reader')
  await button(page, '#390 写入 P6').click()
  await expect(page.locator('h1')).toContainText('#390')
  await expect(page.locator('.dbg-eq')).toContainText('0.12158203')
  await button(page, '返回').click()
  await button(page, '#134').click()
  await expect(page.locator('.dbg-dependency')).toContainText('P7')
  await button(page, '#134 恢复到 P7').click()
  await expect(page.locator('main')).toHaveAttribute('data-event', 'receive')
  await button(page, '返回').click()
  await expect(page.locator('main')).toHaveAttribute('data-op', 'sum')
  await button(page, '工程视图').click()
  await expect(page.locator('.request-world')).toHaveAttribute('data-view', 'attention')
  await button(page, '返回上一级').click()
  await expect(page.locator('.dbg-dependency')).toContainText('#134')
  await locate(page, '归还显存引用')
  await expect(page.locator('.dbg-output-table button')).toHaveCount(4)
  await expect(page.locator('.dbg-output-table button').last()).toContainText('不产生新缓存')
  await snap(page, 'debug-release')
  await button(page, '用已完成的前缀重放').click()
  await expect(page.locator('main')).toHaveAttribute('data-arm', 'B')
  await expect(page.locator('.dbg-out')).toContainText('计算 2 个')
})
test('all ten cases have a reversible calculation and an offline code view', async ({ page }) => {
  test.setTimeout(110000)
  await open(page, 'debug?case=3')
  for (let i = 1; i <= 10; i++) {
    await button(page, '选择案例').click()
    await page
      .locator('.req-presets button')
      .nth(i - 1)
      .click()
    await button(page, '暂停讲解').click()
    await locate(page, '产生查询与缓存')
    await expect(page.locator('.dbg-matrix')).toBeVisible()
    await button(page, '下一步').click()
    await expect(page.locator('main')).toHaveAttribute('data-op', 'rope')
    await button(page, '上一步').click()
    await expect(page.locator('main')).toHaveAttribute('data-op', 'qkv')
    await button(page, '看代码').click()
    await expect(page.locator('.dbg-code [data-var]').first()).toBeVisible()
    await page.locator('.dbg-code [data-var]').first().click()
    await expect(page.locator('.dbg-bound')).toBeVisible()
    if (i === 6 || i === 10) await expect(page.locator('.dbg-tabs')).toContainText('压缩表示')
    await locate(page, '归还显存引用')
    await expect(page.locator('.dbg-output-table')).toContainText('不产生新缓存')
  }
})
test('no WebGL, the layer remains fully inspectable and selectable on a phone', async ({ browser }) => {
  const context = await browser.newContext({
    offline: true,
    viewport: { width: 390, height: 844 },
    reducedMotion: 'reduce',
  })
  await context.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (
      this: HTMLCanvasElement,
      id: string,
      ...args: unknown[]
    ) {
      if (id.startsWith('webgl')) return null
      return Reflect.apply(original, this, [id, ...args])
    } as typeof original
  })
  const page = await context.newPage()
  const errors: string[] = []
  page.on('pageerror', (err) => errors.push(err.message))
  try {
    await open(page, 'debug?case=3')
    await expect(button(page, '播放讲解')).toBeVisible()
    for (const label of [
      '#390 · 找到写入位置',
      '#390 · 写入本层缓存',
      '#514 · 加权求和',
      '计算候选分数',
      '归还显存引用',
    ]) {
      await locate(page, label)
      if (label.includes('写入位置')) {
        await expect(page.locator('.dbg-flat-page button')).toHaveCount(128)
        await snap(page, 'debug-phone')
      }
      const overflow = await page.evaluate(() =>
        [
          document.documentElement,
          ...document.querySelectorAll('.dbg-main,.dbg-inside,.dbg-footer,.dbg-top'),
        ].map((e) => e.scrollWidth - e.clientWidth),
      )
      expect(Math.max(...overflow), label).toBeLessThanOrEqual(1)
      await expect(page.locator('h1')).not.toBeEmpty()
    }
    expect(errors).toEqual([])
  } finally {
    await context.close()
  }
})

test('the excerpt identifies its owner, follows V in both directions, and preserves the paused transfer', async ({
  page,
}) => {
  await open(page, 'debug?case=3')
  await button(page, '看代码').click()
  await expect(page.locator('.dbg-code')).toContainText('await self._add_request(')
  await expect(page.locator('.dbg-source-file')).toContainText('L543–550')
  await page.locator('.dbg-code button[data-var=prompt_text]').click()
  await expect(button(page, '输入片段')).toHaveAttribute('aria-pressed', 'true')
  await locate(page, '#390 · 产生查询与缓存')
  await page.locator('.dbg-code button[data-var=v]').first().click()
  await expect(button(page, 'V · 内容')).toHaveAttribute('aria-pressed', 'true')
  await button(page, 'K · 键').click()
  await expect(page.locator('.dbg-code [data-var=k]').first()).toHaveAttribute('aria-pressed', 'true')
  await button(page, '计算').click()
  await locate(page, 'B1 · 复制到显存')
  await button(page, '播放讲解').click()
  await expect(page.locator('.dbg-transfer')).toContainText(/B1 · [1-8]\d%/)
  await button(page, '暂停讲解').click()
  const amount = await page.locator('.dbg-transfer').innerText()
  await button(page, '工程视图').click()
  await button(page, '返回上一级').click()
  await expect(page.locator('.dbg-transfer')).toHaveText(amount, { useInnerText: true })
  await open(page, 'run?case=3&step=19&token=133&query=513&follow=8')
  await button(page, '继续看生成').click()
  await button(page, '暂停讲解').click()
  await expect(page.locator('main')).toHaveAttribute('data-op', 'project')
  await expect(button(page, '选择任意词元')).toContainText('#134')
})
