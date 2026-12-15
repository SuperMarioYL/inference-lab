import { test, expect, open, button, field, fit, preset, snap } from './browser'
import type { Page } from '@playwright/test'

const stage = (page: Page) => page.locator('.request-world')
const seek = (page: Page) => field(page, '跳转讲解')
async function watch(page: Page) {
  await button(page, '播放完整讲解').click()
  await expect(button(page, '暂停讲解')).toBeVisible()
  await button(page, '暂停讲解').click()
}
async function jump(page: Page, label: string) {
  const select = seek(page)
  const opt = select.locator('option').filter({ hasText: label }).first()
  const value = await opt.getAttribute('value')
  if (value === null) throw Error('Missing chapter ' + label)
  await select.selectOption(value)
}
async function landing(page: Page) {
  await open(page, 'lab?case=3')
  await expect(page).toHaveTitle('vLLM × UCM · 推理实验室')
  await expect(page.locator('vite-error-overlay')).toHaveCount(0)
  await expect(stage(page)).toHaveAttribute('data-world', 'ready', { timeout: 16000 })
  await expect(button(page, '播放完整讲解')).toBeInViewport()
}
test('the legacy four-layer lab leads to the P7 wait and its actual Q514 reader', async ({ page }) => {
  test.setTimeout(105000)
  await landing(page)
  const canvas = await page.locator('canvas').elementHandle()
  await expect(page.locator('.cover-title')).toContainText('384')
  await snap(page, 'four-home')
  await watch(page)
  await button(page, '直达等待现场').click()
  const clock = await stage(page).getAttribute('data-clock')
  expect(Number(clock)).toBeCloseTo(0.53414, 4)
  await expect(stage(page)).toHaveAttribute('data-track', 'M/DP0/R0/KV/P7@1')
  await expect(page.locator('.story-heading')).toContainText('有效前缀只有 128')
  await expect(page.locator('.spatial-notes')).toContainText('B2 读取')
  await snap(page, 'four-wait')
  await button(page, '追踪坐标').click()
  await field(page, '物理页').selectOption('M/DP0/R0/KV/P2@1')
  await expect(button(page, '追踪坐标')).toContainText('#262')
  await field(page, '物理页').selectOption('M/DP0/R0/KV/P7@1')
  await expect(button(page, '追踪坐标')).toContainText('#134')
  await button(page, '关闭坐标').click()
  for (const perspective of ['全景', '侧视', '模型', '执行', '数据', '硬件', '俯视']) {
    await button(page, perspective).click()
    await expect(stage(page)).toHaveAttribute('data-clock', clock!)
    await expect(stage(page)).toHaveAttribute('data-track', 'M/DP0/R0/KV/P7@1')
    await expect(button(page, perspective)).toHaveAttribute('aria-pressed', 'true')
  }
  await button(page, '空间设置').click()
  await field(page, '层间距').press('ArrowRight')
  await button(page, '拆解硬件').click()
  await button(page, '关闭视图设置').click()
  await snap(page, 'four-hardware')
  await button(page, '空间设置').click()
  await button(page, '收拢硬件').click()
  await button(page, '关闭视图设置').click()
  await button(page, '数据').click()
  await button(page, '展开张量').click()
  await expect(stage(page)).toHaveAttribute('data-lens', 'tensor')
  await expect(page.locator('.spatial-notes')).toContainText('V[5,3,64]')
  await expect(stage(page)).toHaveAttribute('data-clock', clock!)
  await snap(page, 'four-slot')
  await button(page, '追到 Q514').click()
  await expect(page.locator('.travel-tags')).toContainText('0.0004594')
  await expect(page.locator('.story-heading')).toContainText('0.000459358')
  await expect(page.locator('main')).toHaveAttribute('data-event', 'prefill')
  await expect(stage(page)).toHaveAttribute('data-page', 'M/DP0/R0/KV/P7@1')
  await snap(page, 'four-reader')
  const forward = await stage(page).getAttribute('data-clock')
  await button(page, '追踪坐标').click()
  await page.locator('.coordinate-form').getByLabel('查询位置').selectOption('512')
  await expect(page.locator('.travel-tags')).toContainText('0.0014179')
  await expect(page.locator('.travel-tags')).toContainText('D64 = -0.248047')
  await page.locator('.coordinate-form').getByLabel('查询位置').selectOption('513')
  await button(page, '关闭坐标').click()
  await button(page, '下一幕').click()
  await expect(page.locator('.story-heading')).toContainText('-0.000113942')
  await expect(stage(page)).toHaveAttribute('data-clock', forward!)
  await button(page, '精读此步').click()
  await expect(page.locator('#inspector')).toBeVisible()
  await button(page, '返回上一级').click()
  await expect(stage(page)).toHaveAttribute('data-clock', forward!)
  await expect(page.locator('footer')).toHaveAttribute('data-cue', 'sum')
  expect(await canvas!.evaluate((el) => el === document.querySelector('canvas'))).toBe(true)
})

test('a user orbit is independent of replay, selection and scrubbing', async ({ page }) => {
  test.setTimeout(80000)
  await landing(page)
  await watch(page)
  await jump(page, '检查就绪条件')
  await button(page, '硬件').click()
  await page.waitForTimeout(1100)
  const anchor = page.locator('.spatial-notes svg g circle').last()
  const point = await anchor.boundingBox()
  const c = (await page.locator('canvas').boundingBox())!
  const center = { x: c.x + c.width * 0.5, y: c.y + c.height * 0.55 }
  await button(page, '继续播放').click()
  await page.mouse.move(center.x, center.y)
  await page.mouse.down()
  await page.mouse.move(center.x + c.width * 0.09, center.y - 15, { steps: 14 })
  await page.mouse.up()
  await expect(button(page, '继续播放')).toBeVisible()
  await expect(stage(page)).toHaveAttribute('data-camera', 'held')
  const frozen = await stage(page).getAttribute('data-clock')
  await page.waitForTimeout(200)
  await expect(stage(page)).toHaveAttribute('data-clock', frozen!)
  const end = await anchor.boundingBox()
  expect(Math.hypot(end!.x - point!.x, end!.y - point!.y)).toBeGreaterThan(3)
  await button(page, '继续播放').click()
  await field(page, '讲解倍速').selectOption('4')
  await expect.poll(() => stage(page).getAttribute('data-clock'), { timeout: 9500 }).not.toEqual(frozen)
  await button(page, '暂停讲解').click()
  await jump(page, '首个 token 返回')
  await expect(stage(page)).toHaveAttribute('data-lens', 'hardware')
  await page.waitForTimeout(900)
  const after = await anchor.boundingBox()
  expect(Math.hypot(after!.x - end!.x, after!.y - end!.y)).toBeLessThan(3)
  await button(page, '跟随讲解').click()
  await expect(stage(page)).toHaveAttribute('data-camera', 'auto')
  await expect(stage(page)).toHaveAttribute('data-lens', 'side')
})

test('the short preview is one visible click, plays and returns home', async ({ page }) => {
  await page.setViewportSize({ width: 601, height: 854 })
  await landing(page)
  await button(page, '32 秒跟踪 #134').click()
  await expect(button(page, '暂停跟拍')).toBeVisible()
  await expect.poll(async () => Number(await field(page, '跟拍位置').inputValue())).toBeGreaterThan(0.05)
  await button(page, '暂停跟拍').click()
  await button(page, '返回首页').click()
  await expect(button(page, '播放完整讲解')).toBeInViewport()
  await expect(page).toHaveURL(/#lab\?case=3/)
  await page.reload()
  await expect(button(page, '32 秒跟踪 #134')).toBeInViewport()
})

test('each case launches and can be retraced with a single suggested action', async ({ page }) => {
  test.setTimeout(180000)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await landing(page)
  const cases = [
    '计算位置 1',
    '重放',
    '检查就绪条件',
    '抢占队尾',
    '展开 Layout Group',
    '跟踪 EP',
    '向 Decode 实例交接',
    '对齐读取与计算',
    '回滚到有效前缀',
    '验证候选',
  ]
  for (const [index, label] of cases.entries()) {
    await preset(page, index + 1)
    await watch(page)
    const optionText = (await seek(page).locator('option').allTextContents()).join('|')
    if (index === 1) expect(optionText).toContain('513–514')
    else expect(optionText).toContain(label)
    if (index === 0) expect(optionText).not.toContain('拷贝')
    if (index === 8) {
      await jump(page, '回滚到有效前缀')
      await expect(page.locator('.story-heading')).toContainText('386')
    }
    if (index === 4 || index === 7) {
      await jump(page, label)
      await button(field(page, '切换运行'), 'B').click()
      await expect(page.locator('main')).toHaveAttribute('data-arm', 'B')
      await expect(button(page, '追踪坐标')).toContainText('#134')
      await button(field(page, '切换运行'), 'A').click()
    }
    await field(page, '讲解进度').press('End')
    await expect(page.locator('main')).toHaveAttribute('data-event', 'release')
    await button(page, '自己走一遍').click()
    await expect(page.locator('main')).toHaveAttribute('data-event', 'entry')
    const action = page.locator('footer button.blue-action')
    const text = await action.innerText()
    const target = page.locator('[data-object=advance]')
    await expect(target).toContainText(text)
    await target.click()
    await expect(page.locator('main')).toHaveAttribute('data-step', '2')
    await button(page, '场景配置').click()
  }
})

test('space controls and caption targets remain reachable on narrow and landscape screens', async ({
  page,
}) => {
  test.setTimeout(90000)
  for (const [width, height] of [
    [390, 844],
    [601, 854],
    [844, 390],
    [1440, 900],
  ]) {
    await page.setViewportSize({ width, height })
    await landing(page)
    await fit(page)
    await expect(button(page, '32 秒跟踪 #134')).toBeInViewport()
    if (width === 390) await snap(page, 'four-phone')
    await watch(page)
    await jump(page, '检查就绪条件')
    await fit(page)
    await expect(button(page, '模型')).toBeInViewport()
    await expect(button(page, '继续播放')).toBeInViewport()
    const board = page.locator('.request-world')
    const box = (await board.boundingBox())!
    expect(box.height).toBeGreaterThan(119)
    if (width === 601) await snap(page, 'four-narrow')
    await button(page, '侧视').click()
    await button(page, '下一幕').click()
    await expect(page.locator('main')).toHaveAttribute('data-event', 'receive')
    await expect(stage(page)).toHaveAttribute('data-lens', 'side')
  }
})

test('changing the model keeps the request while exposing group membership and window exclusion', async ({
  page,
}) => {
  await landing(page)
  await preset(page, 5)
  await watch(page)
  await button(page, '对比分组').click()
  const snapshot = stage(page)
  await expect(snapshot).toHaveAttribute('data-lens', 'groups')
  await expect(page.locator('.story-heading')).toContainText('1 张块表')
  await button(field(page, '切换运行'), 'B').click()
  await expect(snapshot).toHaveAttribute('data-lens', 'groups')
  await expect(page.locator('.story-heading')).toContainText('W0 与 W2')
  await expect(page.locator('.spatial-notes')).toContainText('W2 · L4')
  await snap(page, 'four-groups')
  await jump(page, '查看注意力权重')
  await expect(page.locator('.story-heading')).toContainText('259–514')
  await expect(button(page, '追踪坐标')).toContainText('#134')
  await button(field(page, '切换运行'), 'A').click()
  await expect(page.locator('.story-heading')).toContainText('Q514 如何使用第 134')
  await expect(page.locator('main')).toHaveAttribute('data-arm', 'A')
  await expect(button(page, '追踪坐标')).toContainText('#134')
})

test('invalid or absent transfers cannot acquire a shortcut to unrelated data', async ({ page }) => {
  await landing(page)
  await watch(page)
  await button(page, '直达等待现场').click()
  await button(page, '对照运行').click()
  await button(page, '加载失败').click()
  await button(page, '生成对照 B').click()
  await expect(page.locator('main')).toHaveAttribute('data-arm', 'B')
  await expect(button(page, '追踪坐标')).toContainText('#134')
  await button(page, '数据').click()
  await button(page, '展开张量').click()
  await expect(button(page, '追到 Q514')).toHaveCount(0)
  await jump(page, '回滚到有效前缀')
  await expect(page.locator('.story-heading')).toContainText('386')
  await button(field(page, '切换运行'), 'A').click()
  await expect(page.locator('.story-heading')).toContainText('130')
  await button(page, '对照运行').click()
  await button(page, '仅用 HBM').click()
  await button(page, '更新运行 B').click()
  await expect(seek(page).locator('option').filter({ hasText: '拷贝' })).toHaveCount(0)
})
