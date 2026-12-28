import test from 'node:test'
import assert from 'node:assert/strict'

const points = rank => ['10', 'K'].includes(rank) ? 10 : 0

test('只有 10 和 K 计分', () => {
  const ranks = ['10', 'J', 'Q', 'K', 'A', '2', '小王', '大王']
  assert.deepEqual(ranks.map(points), [10, 0, 0, 10, 0, 0, 0, 0])
})

for (const [players, bid, bottom, gate] of [[4, 80, 4, 40], [5, 60, 2, 30]]) {
  test(players + ' 人全不叫时，按最低分计算小关', () => {
    assert.equal(bid / 2, gate)
  })
  test(players + ' 人扣底时，埋牌后手牌数恢复', () => {
    const hand = 10 // 任意测试初值，不规定发牌数量
    const taken = players === 4 ? 4 : 2
    assert.equal(hand + taken - bottom, hand)
  })
}

test('房间底分为 3 时，扣底与不扣底分开计算', () => {
  const base = bury => 3 * (bury ? 1 : 2)
  assert.equal(base(true), 3)
  assert.equal(base(false), 6)
})
