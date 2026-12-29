import { seats } from './seats.ts'
import { chromium, type Page } from 'playwright'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { strict as assert } from 'node:assert'
import { setTimeout as delay } from 'node:timers/promises'
const folder = mkdtempSync(tmpdir() + '/cx-'),
  url = 'http://127.0.0.1:43811'
function launch() {
  return spawn(process.execPath, ['apps/server/main.ts'], {
    env: {
      ...process.env,
      PORT: '43811',
      DB: folder + '/test.db',
      BOT_MS: '80',
      TURN_MS: '120000',
    },
    stdio: ['ignore', 'pipe', 'inherit'],
  })
}
let server = launch()
const browser = await chromium.launch({ executablePath: process.env.CHROME })
const sizes = [
  [568, 320],
  [667, 375],
  [740, 360],
  [844, 390],
  [920, 419],
  [1280, 720],
  [1366, 768],
  [1920, 1080],
]
const taps: number[] = []
const errors: string[] = []
const button = (p: Page, name: string) =>
  p.getByRole('button', { name, exact: true })
async function checkHand(p: Page, n: number) {
  const cards = p.locator('[data-card]')
  await p.waitForFunction(
    (n) => document.querySelectorAll('[data-card]').length === n,
    n,
  )
  for (const [width, height] of sizes) {
    await p.setViewportSize({ width, height })
    await p.evaluate(() => new Promise((r) => requestAnimationFrame(r)))
    const spots = await cards.evaluateAll((els) =>
      els.map((el) => {
        const b = el.getBoundingClientRect(),
          x = b.left + 7,
          y = b.top + 25
        return { x, y, ok: el.contains(document.elementFromPoint(x, y)) }
      }),
    )
    assert(
      spots.every((s) => s.ok),
      JSON.stringify({ width, n, spots }),
    )
    const a = spots[0],
      b = spots.at(-1)!
    await p.mouse.move(a.x, a.y)
    await p.mouse.down()
    await p.mouse.move(b.x, b.y, { steps: 5 })
    await p.mouse.up()
    assert.equal(await p.locator('.up').count(), n)
    await button(p, '反选').click()
    assert.equal(await p.locator('.up').count(), 0)
    const t = performance.now()
    await p.touchscreen.tap(a.x, a.y)
    assert.equal(await p.locator('.up').count(), 1)
    taps.push(performance.now() - t)
    if (taps.at(-1)! >= 85)
      console.log('触控采样', width, height, n, taps.at(-1))
    await button(p, '清空').click()
  }
  console.log('单排通过', n)
}
try {
  if (!server.stdout.readableLength) await once(server.stdout, 'data')
  await seats(url, 4)
  await seats(url, 5)
  for (const seats of [4, 5]) {
    const ctx = await browser.newContext({
      hasTouch: true,
      viewport: { width: 920, height: 419 },
    })
    const p = await ctx.newPage()
    p.setDefaultTimeout(10000)
    p.on('pageerror', (e) => errors.push(e.message))
    await p.goto(url)
    await button(p, seats + ' 人桌').click()
    await button(p, '创建房间').click()
    await button(p, '复制邀请').waitFor()
    const q = await browser.newPage()
    await q.goto(p.url())
    await button(q, '准备').click()
    await p.getByText('在线 已准备', { exact: true }).waitFor()
    await button(p, 'AI 补位').click()
    await p.getByText('AI 已准备').first().waitFor()
    await button(p, '准备').click()
    await button(p, '取消准备').waitFor()
    await button(p, '开始对局').click()
    await button(q, '托管').click()
    await button(p, '160').click()
    assert.ok(await button(p, '确认选主').isDisabled())
    assert.deepEqual(
      (await p.locator('.controls.trump button').allTextContents()).map((t) =>
        t.trim(),
      ),
      ['♠', '♥', '♣', '♦', '无主', '确认选主'],
    )
    await button(p, '♠').click()
    await button(p, '确认选主').click()
    await button(p, '扣底').click()
    await checkHand(p, seats === 4 ? 16 : 12)
    const k = seats === 4 ? 4 : 2
    for (let i = 0; i < k; i++)
      await p
        .locator('[data-card]')
        .nth(i)
        .click({ position: { x: 6, y: 35 } })
    await button(p, '埋回 ' + k + '/' + k).click()
    await checkHand(p, seats === 4 ? 12 : 10)
    await p.setViewportSize({ width: 568, height: 320 })
    await p
      .locator('[data-card]')
      .first()
      .click({ position: { x: 5, y: 24 } })
    assert.equal(
      await p.locator('.identity.dealer[aria-current="step"]').count(),
      1,
    )
    assert.match(await p.locator('.tools').innerText(), /本墩\s*0/)
    await button(p, '出牌 1').click()
    await p.locator('.me .pile').waitFor()
    assert.ok(
      await p.locator('.station.me').evaluate((el) => {
        const box = el.getBoundingClientRect(),
          table = el.parentElement!.getBoundingClientRect()
        return box.bottom <= table.bottom && box.top >= table.top
      }),
    )
    await p.setViewportSize({ width: 920, height: 419 })
    // 等待托管玩家跟完，避开房间版本变化时提交暂停请求。
    await p.locator('.station.me.turn').waitFor()
    await button(p, '暂停').click()
    await button(p, '继续').waitFor()
    if (seats === 4) {
      server.kill()
      await once(server, 'exit')
      server = launch()
      await delay(2100)
      const start = performance.now()
      await p.reload()
      await button(p, '继续').waitFor()
      const elapsed = performance.now() - start
      console.log('刷新恢复毫秒', elapsed)
      assert(elapsed < 3000)
      const tab = await p.context().newPage()
      await tab.goto(p.url())
      await button(tab, '继续').waitFor()
      await p.getByText('已接管').waitFor()
      await tab.close()
      await p.goto(q.url())
      await p.reload()
      await button(p, '继续').waitFor()
    }
    await button(p, '继续').click()
    await button(p, '暂停').waitFor()
    await button(p, '托管').click()
    await button(p, '下一局').waitFor({ timeout: 30000 })
    const scores = await p.locator('.ledger .seat b').allTextContents()
    assert.equal(scores.length, seats)
    assert.equal(
      scores.reduce((sum, v) => sum + Number(v), 0),
      0,
    )
    assert.match(await p.locator('.balance').innerText(), /本局积分/)
    await p.getByText('查看复盘').click()
    await p.locator('.scroll button').first().click()
    await p.getByText(/逐手复盘/).waitFor()
    await p.getByText('返回牌桌').click()
    await button(p, '下一局').click()
    await button(p, '准备').waitFor()
    await button(q, '准备').waitFor()
    await p.close()
    await q.close()
    console.log(seats, '人局邀请至下一局通过')
  }
  console.log('触控反馈毫秒', taps.length, Math.max(...taps))
  assert(Math.max(...taps) < 100)
  assert.deepEqual(errors, [])
} finally {
  server.kill()
  await browser.close()
  rmSync(folder, { recursive: true, force: true })
}
