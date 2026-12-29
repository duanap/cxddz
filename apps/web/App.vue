<script setup lang="ts">
import { ref, computed, watch, onMounted, nextTick } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useDesk, type Review } from './store.ts'
import {
  rank,
  suit,
  group,
  points,
  type Trump,
} from '../../packages/cards/index.ts'
import { arrange, place, suitOrder } from './arrange.ts'
import rules from '../../docs/game-rules/大地主.md?raw'
const chapters = rules
  .split(/^## /m)
  .slice(1)
  .map((block) => {
    const [heading, ...body] = block.trim().split('\n')
    return {
      heading,
      body: body
        .filter((l) => l && !l.startsWith('| ---'))
        .map((l) =>
          l
            .replaceAll('**', '')
            .replace(/^### /, '')
            .replace(/^\| | \|$/g, '')
            .replaceAll('|', ' · '),
        ),
    }
  })
const route = useRoute(),
  router = useRouter(),
  desk = useDesk(),
  send = desk.send
const name = ref(localStorage.cxName || '游客'),
  code = ref(''),
  n = ref(4),
  base = ref(1),
  now = ref(Date.now()),
  records = ref<Review[]>([]),
  detail = ref<Review>(),
  last = ref(false)
const s = computed(() => desk.state),
  v = computed(() => s.value?.view),
  host = computed(() => s.value?.owner === s.value?.self)
const pick = ref<number[]>([]),
  pair = ref(false),
  hand = computed(() => arrange(v.value?.hand ?? [], v.value?.trump ?? null))
const choice = ref<Trump | undefined>()
watch(
  () => v.value?.phase,
  () => {
    choice.value = undefined
  },
)
const seats = computed(
  () =>
    s.value?.players.map((player, i) => {
      const table = s.value!,
        game = v.value,
        log = table.log.filter((e) => e.seat === i)
      return {
        player,
        i,
        position: place(i, table.self, table.players.length),
        cards: game?.trick.find((e) => e.seat === i)?.cards ?? [],
        count:
          (game?.n === 4 ? 12 : 10) -
          log.reduce((a, e) => a + e.cards.length, 0) +
          (game?.phase === 'bury' && game.dealer === i
            ? game.n === 4
              ? 4
              : 2
            : 0),
        bid: game?.phase === 'bid' ? log.at(-1)?.action : '',
      }
    }) ?? [],
)
const glyph = (c: number) => (c >= 48 ? '★' : '♠♥♣♦'['SHCD'.indexOf(suit(c))])
const label = (c: number) =>
  c >= 48 ? (c >= 50 ? '大' : '小') : ['10', 'J', 'Q', 'K', 'A', '2'][rank(c)]
const show = (ids: readonly number[]) =>
  ids.map((c) => glyph(c) + label(c)).join(' ')
const trumps: Trump[] = [...suitOrder, null]
const symbol = (t: Trump) => (t ? '♠♥♣♦'['SHCD'.indexOf(t)] : '无主')
const prices = computed(() =>
  Array.from({ length: 11 }, (_, i) => 60 + i * 10).filter(
    (x) => x > (v.value?.price || 0) && x >= (v.value?.n === 4 ? 80 : 60),
  ),
)
const previous = computed(() => {
  const log = s.value?.log ?? [],
    i = log.findLastIndex((l) => l.won !== undefined)
  return i < 0 ? [] : log.slice(i + 1 - s.value!.players.length, i + 1)
})
const active = computed(
  () =>
    s.value &&
    v.value &&
    v.value.turn === s.value.self &&
    !s.value.players[s.value.self]?.auto &&
    s.value.hold === null &&
    desk.live,
)
const seconds = computed(() =>
  Math.ceil(
    Math.max(
      0,
      s.value?.hold ?? (s.value?.deadline ?? 0) - now.value - desk.skew,
    ) / 1000,
  ),
)
const join = async (create = false) => {
  try {
    localStorage.cxName = name.value
    const res = await fetch('/enter', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        name: name.value,
        n: n.value,
        base: base.value,
        code: create ? undefined : code.value,
      }),
    })
    const data = await res.json()
    if (!res.ok) {
      desk.notice = data.error
      return
    }
    desk.connect(data.room)
    router.replace('/room/' + data.room)
  } catch {
    desk.notice = '无法连接房间服务'
  }
}
onMounted(async () => {
  await router.isReady()
  if (route.params.code) {
    code.value = String(route.params.code)
    join()
  }
  setInterval(() => (now.value = Date.now()), 250)
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) now.value = Date.now()
  })
})
watch(
  () => route.path,
  async (p) => {
    detail.value = undefined
    last.value = false
    if (p === '/history') records.value = await (await fetch('/records')).json()
  },
  { immediate: true },
)
watch(
  () => hand.value.join(),
  () => {
    pick.value = []
  },
)
watch(
  () => v.value?.version,
  async () => {
    await nextTick()
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
    document.querySelector('.center')?.animate(
      [
        { opacity: 0.6, transform: 'translateY(-4px)' },
        { opacity: 1, transform: 'none' },
      ],
      { duration: 160 },
    )
  },
)
let start = -1,
  before: number[] = []
function slide(i: number) {
  if (start < 0) return
  const selection = hand.value.slice(Math.min(i, start), Math.max(i, start) + 1)
  const range = pair.value
    ? hand.value.filter(
        (c) => selection.includes(c) || selection.includes(c ^ 1),
      )
    : selection
  pick.value = before.includes(hand.value[start])
    ? before.filter((c) => !range.includes(c))
    : [...new Set([...before, ...range])]
}
function drag(e: PointerEvent) {
  if (!e.buttons || start < 0) return
  const el = document
    .elementFromPoint(e.clientX, e.clientY)
    ?.closest<HTMLElement>('[data-i]')
  if (el && e.buttons) slide(Number(el.dataset.i))
}
function begin(i: number) {
  start = i
  before = pick.value.slice()
  slide(i)
}
async function invite() {
  try {
    await navigator.clipboard.writeText(location.href)
    desk.notice = '邀请链接已复制'
  } catch {
    desk.notice = location.href
  }
}
</script>
<template>
  <main>
    <header>
      <strong>♠ 楚雄大地主</strong
      ><span v-if="s">房号 {{ s.code }} · 底分 {{ s.base }}</span>
      <nav>
        <RouterLink
          v-if="!route.path.startsWith('/room')"
          :to="s ? '/room/' + s.code : '/'"
          >{{ s ? '返回牌桌' : '首页' }}</RouterLink
        >
        <RouterLink to="/rules">规则</RouterLink
        ><RouterLink to="/history">战绩</RouterLink>
      </nav>
    </header>
    <aside v-if="desk.notice" @click="desk.notice = ''">
      {{ desk.notice }}
    </aside>
    <section v-if="route.path === '/rules'" class="scroll">
      <h2>大地主规则</h2>
      <details v-for="part in chapters">
        <summary>{{ part.heading }}</summary>
        <p v-for="text in part.body">{{ text }}</p>
      </details>
    </section>
    <section v-else-if="route.path === '/history'" class="scroll">
      <h2>最近战绩</h2>
      <p v-if="!records.length">完成首局后可在这里复盘</p>
      <button v-for="r in records" @click="detail = r">
        {{ r.code }} · 第 {{ r.round }} 局 · {{ r.result.reason }} ·
        {{ r.mine > 0 ? '+' : '' }}{{ r.mine }}
      </button>
      <article class="review" v-if="detail">
        <h3>逐手复盘 · {{ detail.code }} / {{ detail.round }}</h3>
        <p v-for="(l, i) in detail.steps" :class="{ warn: l.delta }">
          <small>{{ i + 1 }}</small>
          <strong>{{ detail.names[l.seat] }}</strong> · {{ l.action }}
          {{ show(l.cards) }} <b v-if="l.delta">罚小 {{ l.delta }}</b>
          <b v-if="l.won != null">
            · {{ detail.names[l.won] }} 赢墩 · 庄家 {{ l.eaten }} 分</b
          >
        </p>
      </article>
    </section>
    <section v-else-if="!s || !route.path.startsWith('/room')" class="home">
      <div>
        <small>楚 雄　·　熟 人 牌 局</small>
        <h1>大地主</h1>
        <p>双副精简牌　/　52 张　/　160 分</p>
        <div class="fan">
          <i>♠<br />A</i><i>♥<br />K</i><i>♣<br />Q</i>
        </div>
      </div>
      <article v-if="!s">
        <strong class="formTitle">开一桌</strong>
        <label>昵称 <input v-model.trim="name" maxlength="12" /></label>
        <div>
          <button
            v-for="k in [4, 5]"
            :class="{ primary: n === k }"
            @click="n = k"
          >
            {{ k }} 人桌
          </button>
          底分 <input type="number" v-model.number="base" min="1" max="100" />
        </div>
        <button class="primary wide" @click="join(true)">创建房间</button>
        <div>
          <input placeholder="六位房号" v-model="code" maxlength="6" /><button
            @click="join()"
          >
            加入
          </button>
        </div>
      </article>
      <RouterLink v-else :to="'/room/' + s.code">回到房间</RouterLink>
    </section>
    <section v-else-if="!v" class="lobby">
      <h2>等候入座　<button @click="invite">复制邀请</button></h2>
      <div class="waiting">
        <div
          class="seat"
          v-for="{ player: m, i, position } in seats"
          :key="i"
          :class="[position, { vacant: !m, ready: m?.ready }]"
        >
          <i class="disc">{{ m?.name.slice(0, 1) || '＋' }}</i>
          <b
            >{{ i + 1 }}　{{ m?.name || '空位' }}
            {{ i === s.owner ? '· 房主' : '' }}
            {{ i === s.self ? '· 我' : '' }}</b
          >
          <span v-if="m"
            >{{ m.bot ? 'AI' : m.online ? '在线' : '离线' }}
            {{ m.ready ? '已准备' : '未准备' }}</span
          >
          <div v-if="host && m && i !== s.self">
            <button
              v-if="!m.bot"
              @click="send({ type: 'transfer', target: i })"
            >
              移交</button
            ><button @click="send({ type: 'remove', target: i })">移出</button>
          </div>
        </div>
        <strong class="middle"
          >{{ s.players.length }} 人桌 · 已准备
          {{ s.players.filter((p) => p?.ready).length }} /
          {{ s.players.length }}</strong
        >
      </div>
      <footer>
        <button class="primary" @click="send({ type: 'ready' })">
          {{ s.players[s.self]?.ready ? '取消准备' : '准备' }}
        </button>
        <template v-if="host"
          ><button @click="send({ type: 'fill' })">AI 补位</button
          ><button
            :class="{ primary: s.players.every((m) => m?.ready) }"
            @click="send({ type: 'begin' })"
          >
            开始对局</button
          ><button @click="send({ type: 'close' })">解散</button></template
        ><button v-else @click="send({ type: 'leave' })">离开</button>
      </footer>
    </section>
    <section v-else-if="s.result" class="scroll ledger">
      <div>
        <strong class="balance"
          >本局积分 {{ s.result.changes[s.self] > 0 ? '+' : ''
          }}{{ s.result.changes[s.self] }}</strong
        >
        <h2>{{ s.result.reason }} · 庄家 {{ s.result.total }} 分</h2>
        <p class="breakdown">
          <span>叫分 {{ v.price }}</span
          ><span>小关 {{ v.price / 2 }}</span>
          <span>实收 {{ v.score.captured }}</span
          ><span>罚小 {{ v.score.adjustments }}</span>
          <span>拉闸底牌分 {{ s.result.bottomPoints }}</span>
          <span
            >倍率 ×{{
              Math.abs(s.result.changes[v.dealer === 0 ? 1 : 0]) / s.base
            }}</span
          >
        </p>
      </div>
      <div>
        <div
          class="seat"
          :class="{ mine: i === s.self }"
          v-for="(m, i) in s.players"
        >
          <span>{{ m?.name }} {{ i === v.dealer ? '庄家' : '' }}</span>
          <b :class="{ loss: s.result.changes[i] < 0 }"
            >{{ s.result.changes[i] > 0 ? '+' : ''
            }}{{ s.result.changes[i] }}</b
          >
        </div>
      </div>
      <footer>
        <button class="primary" v-if="host" @click="send({ type: 'next' })">
          下一局</button
        ><span v-else>等待房主再开局</span>
        <RouterLink to="/history">查看复盘</RouterLink>
      </footer>
    </section>
    <section v-else class="board">
      <div class="tools">
        <span
          >叫分 <b>{{ v.price || '—' }}</b></span
        >
        <span
          >主
          <b
            :class="{
              red:
                !['bid', 'trump'].includes(v.phase) &&
                ['H', 'D'].includes(v.trump ?? ''),
            }"
            >{{
              ['bid', 'trump'].includes(v.phase) ? '待定' : symbol(v.trump)
            }}</b
          ></span
        >
        <span
          >庄家 <b>{{ v.score.captured + v.score.adjustments }}</b
          ><small v-if="v.score.adjustments"
            >（罚 {{ v.score.adjustments }}）</small
          ></span
        >
        <span
          >本墩 <b>{{ points(v.trick.flatMap((t) => t.cards)) }}</b></span
        >
        <b class="clock" :class="{ warn: seconds <= 10 }">{{
          s.hold !== null ? '暂停' : seconds + 's'
        }}</b>
        <button @click="last = true">上一墩</button
        ><button @click="send({ type: 'auto' })">
          {{ s.players[s.self]?.auto ? '取消托管' : '托管' }}</button
        ><button v-if="host" @click="send({ type: 'pause' })">
          {{ s.hold !== null ? '继续' : '暂停' }}
        </button>
      </div>
      <div class="felt">
        <div
          v-for="{ player: m, i, position, count, bid, cards } in seats"
          :key="i"
          :class="['station', position, { turn: i === v.turn }]"
        >
          <div
            class="identity"
            :class="{ dealer: i === v.dealer && v.phase !== 'bid' }"
            :aria-current="i === v.turn ? 'step' : undefined"
          >
            <i class="disc">{{ m?.name.slice(0, 1) }}</i
            ><b>{{ i === s.self ? '我' : m?.name }}</b>
            <small
              ><strong v-if="i === v.dealer && v.phase !== 'bid'">庄</strong>
              {{ i === s.self ? hand.length : count }}张
              {{
                m?.auto ? '托管' : m?.bot ? 'AI' : m?.online ? '' : '离线'
              }}</small
            >
          </div>
          <div
            class="pile"
            v-if="cards.length"
            :style="{ '--cards': cards.length }"
          >
            <span
              v-for="c in cards"
              :class="{ red: '♥♦'.includes(glyph(c)) || c >= 50 }"
              >{{ label(c) }}<br />{{ glyph(c) }}</span
            >
          </div>
          <b v-if="bid" class="bid">{{ bid }}</b>
        </div>
        <div class="center">
          <div v-if="active && v.phase === 'bury'" class="slots">
            <button
              v-for="k in v.n === 4 ? 4 : 2"
              :disabled="pick[k - 1] == null"
              @click="pick.splice(k - 1, 1)"
            >
              {{ pick[k - 1] != null ? show([pick[k - 1]]) : '·' }}
            </button>
          </div>
          <span v-else-if="!v.trick.length"
            >{{ s.players[v.turn]?.name }} ·
            {{
              {
                bid: '叫分',
                trump: '选主',
                pick: '决定扣底',
                bury: '埋回底牌',
                challenge: '挑战拉闸',
                play: '领出',
                ready: '准备',
                over: '结束',
              }[v.phase]
            }}</span
          >
        </div>
      </div>
      <div class="controls" v-if="active" :class="v.phase">
        <template v-if="v.phase === 'bid'"
          ><button @click="send({ type: 'bid', value: null })">不叫</button
          ><button
            v-for="value in prices"
            @click="send({ type: 'bid', value })"
          >
            {{ value }}
          </button></template
        >
        <template v-if="v.phase === 'trump'"
          ><button
            v-for="suit in trumps"
            @click="choice = suit"
            :class="{ primary: choice === suit }"
          >
            {{ symbol(suit) }}</button
          ><button
            :disabled="choice === undefined"
            @click="
              choice !== undefined && send({ type: 'trump', suit: choice })
            "
          >
            确认选主
          </button></template
        >
        <template v-if="v.phase === 'pick' || v.phase === 'challenge'"
          ><button
            v-for="yes in [true, false]"
            @click="
              send({ type: v.phase === 'pick' ? 'pick' : 'challenge', yes })
            "
          >
            {{
              v.phase === 'pick'
                ? yes
                  ? '扣底'
                  : '不扣底'
                : yes
                  ? '挑战'
                  : '放弃'
            }}
          </button></template
        >
        <template v-if="v.phase === 'play' || v.phase === 'bury'"
          ><button @click="pair = !pair" :class="{ primary: pair }">选对</button
          ><button @click="pick = hand.filter((c) => !pick.includes(c))">
            反选</button
          ><button @click="pick = []">清空</button
          ><button
            class="primary"
            :disabled="
              v.phase === 'bury'
                ? pick.length !== (v.n === 4 ? 4 : 2)
                : !pick.length
            "
            @click="
              send({ type: v.phase === 'play' ? 'play' : 'bury', cards: pick })
            "
          >
            {{ v.phase === 'play' ? '出牌' : '埋回' }} {{ pick.length
            }}{{ v.phase === 'bury' ? (v.n === 4 ? '/4' : '/2') : '' }}
          </button></template
        >
      </div>
      <div v-else class="controls">
        {{
          s.hold !== null
            ? '房主已暂停'
            : s.players[s.self]?.auto
              ? '托管中'
              : '等待对方操作'
        }}
      </div>
      <div
        :style="{ '--num': hand.length }"
        class="hand"
        :class="{ dense: hand.length > 12 }"
        @pointermove="drag"
        @pointerup="start = -1"
        @pointercancel="start = -1"
      >
        <button
          v-for="(c, i) in hand"
          v-memo="[c, i, v.trump, hand.length, pick.includes(c)]"
          :key="c"
          :data-i="i"
          :aria-pressed="pick.includes(c)"
          :data-main="group(c, v.trump) === '主'"
          :data-card="c"
          :class="{
            red: ['♥', '♦'].includes(glyph(c)) || c >= 50,
            up: pick.includes(c),
            joker: c >= 48,
          }"
          :style="{
            left:
              'calc(' +
              i / Math.max(1, hand.length - 1) +
              ' * (100% - var(--w)))',
          }"
          @pointerdown.prevent="begin(i)"
          @keydown.enter.prevent="begin(i)"
          @keydown.space.prevent="begin(i)"
        >
          <b>{{ label(c) }}</b
          ><em>{{ glyph(c) }}</em
          ><span aria-hidden="true">{{ c >= 48 ? '王' : glyph(c) }}</span>
        </button>
      </div>
      <article class="modal" v-if="last">
        <button @click="last = false">关闭</button>
        <h3>上一墩</h3>
        <p v-if="!previous.length">尚未完成一墩</p>
        <p v-for="p in previous">
          {{ s.players[p.seat]?.name }}　{{ show(p.cards) }}
          {{
            p.won !== undefined
              ? '· ' + s.players[p.won]?.name + ' 赢得 ' + p.pot + ' 分牌'
              : ''
          }}
          {{ p.delta ? '罚小 ' + p.delta : '' }}
        </p>
      </article>
    </section>
  </main>
</template>
