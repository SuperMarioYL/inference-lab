import { test as base, expect, type Page, type Locator } from '@playwright/test'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'

export const url = pathToFileURL(resolve('dist/inference-lab.html')).href
export const button = (p: Page | Locator, name: string) => p.getByRole('button', { name, exact: true })
export const field = (p: Page | Locator, name: string) => p.getByLabel(name, { exact: true })
export { expect }
export const test = base.extend({
  page: async ({ page }, use) => {
    page.on('pageerror', (e) => {
      throw e
    })
    page.on('request', (r) => expect(r.url()).not.toMatch(/^https?:/))
    page.on('console', (m) => {
      if (m.type() === 'error') throw Error(m.text())
    })
    await use(page)
  },
})
export async function open(page: Page, route = '') {
  await page.goto(url + (route ? '#' + route : ''))
  await page.waitForSelector('main')
}
export async function snap(page: Page, name: string) {
  await page.mouse.move(2, 2)
  // Wait for the camera to settle, not for simulated inference time.
  await page.waitForTimeout(950)
  await page.screenshot({ path: 'evidence/' + name + '.png' })
}
export async function phase(page: Page, name: string) {
  const toggle = button(page, '执行轨道')
  const collapsed = (await toggle.getAttribute('aria-expanded')) === 'false'
  if (collapsed) await toggle.click()
  await button(page.locator('.phase-links'), name).click()
  if (collapsed) await toggle.click()
}
export async function details(page: Page, tab: '数据' | '原理' | '源码' | '对照' = '数据') {
  const toggle = button(page, '本步详情')
  if ((await toggle.getAttribute('aria-expanded')) === 'false') await toggle.click()
  const target = button(page.locator('.inspector-nav'), tab)
  if ((await target.getAttribute('aria-pressed')) !== 'true') await target.click()
  await expect(target).toHaveAttribute('aria-pressed', 'true')
}
export async function depth(page: Page, name: string) {
  await page.getByLabel('切换视角', { exact: true }).click()
  await page.getByTitle(name, { exact: true }).click()
}
export async function jump(page: Page, title: string) {
  const select = field(page, '跳转事件')
  const option = select.locator('option').filter({ hasText: title }).first()
  const value = await option.getAttribute('value')
  expect(value).not.toBeNull()
  await select.selectOption(value!)
}
export async function next(page: Page) {
  await button(page, '下一步').click()
}
export async function step(page: Page, kind: string) {
  await expect(page.locator('main')).toHaveAttribute('data-event', kind)
}
export async function preset(page: Page, id: number) {
  await button(page, '选择案例').click()
  await page
    .locator('.req-presets button')
    .nth(id - 1)
    .click()
}
export async function fit(p: Page) {
  const widths = await p.evaluate(() => {
    const q = [
      '.right-column',
      '.stage-column',
      '.req-timeline',
      '.journey-header',
      '.study-content',
      '.req-modal',
    ]
    return [document.documentElement, ...document.querySelectorAll(q.join(','))].map((e) => [
      e.nodeName,
      String(e.className),
      e.scrollWidth - e.clientWidth,
    ])
  })
  expect(widths.filter((a) => Number(a[2]) > 1)).toEqual([])
}
