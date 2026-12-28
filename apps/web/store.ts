import { defineStore } from 'pinia'
import { ref, shallowRef } from 'vue'
import type { tables, publicSteps } from '../server/table.ts'
import type { Packet } from '../../packages/protocol/index.ts'
type State = NonNullable<ReturnType<ReturnType<typeof tables>['project']>>
export type Review = {
  code: string
  round: number
  mine: number
  names: string[]
  steps: ReturnType<typeof publicSteps>
  result: NonNullable<State['result']>
}
export const useDesk = defineStore('desk', () => {
  const state = shallowRef<State>(),
    notice = ref(''),
    live = ref(false),
    skew = ref(0)
  let socket: WebSocket | undefined
  function connect(code: string) {
    const w = new WebSocket('/table/' + code)
    socket = w
    w.onmessage = (e) => {
      if (w !== socket) return
      const msg = JSON.parse(e.data)
      if (msg.state) {
        state.value = msg.state
        live.value = true
        skew.value = msg.state.now - Date.now()
        notice.value = ''
      }
      if (msg.error) notice.value = msg.error
    }
    w.onclose = (e) => {
      if (w !== socket) return
      live.value = false
      if (e.code === 4001 || e.code === 4004) {
        notice.value = e.reason || '已离开'
        state.value = undefined
        socket = undefined
        location.hash = '/'
        return
      }
      notice.value = '正在恢复连接'
      setTimeout(() => {
        if (socket === w) connect(code)
      }, 800)
    }
  }
  function send(action: Packet['action']) {
    const s = state.value
    if (!s || !live.value || socket?.readyState !== 1) return
    notice.value = ''
    socket.send(
      JSON.stringify({
        protocol: 1,
        op: crypto.randomUUID(),
        room: s.code,
        round: s.round,
        rev: s.rev,
        action,
      }),
    )
  }
  return { state, notice, live, connect, send, skew }
})
