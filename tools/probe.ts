import { monitorEventLoopDelay } from 'node:perf_hooks'
const loop = monitorEventLoopDelay({ resolution: 5 })
loop.enable()
const cpu = process.cpuUsage(),
  at = performance.now()
process.on('message', () => {
  const used = process.cpuUsage(cpu)
  process.send?.({
    elapsedMs: performance.now() - at,
    cpuPct: (used.system + used.user) / 10 / (performance.now() - at),
    peakMiB: process.resourceUsage().maxRSS / 1024,
    loopSamples: loop.count,
    loop95: loop.percentile(95) / 1e6,
    loop99: loop.percentile(99) / 1e6,
    loopMax: loop.max / 1e6,
  })
})
