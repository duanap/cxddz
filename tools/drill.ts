import { spawn, execFileSync } from 'node:child_process'
import { once } from 'node:events'
import {
  mkdirSync,
  cpSync,
  mkdtempSync,
  symlinkSync,
  readFileSync,
  writeFileSync,
} from 'node:fs'
import { resolve } from 'node:path'
import { createHash } from 'node:crypto'
import { strict as assert } from 'node:assert'
import Sql from 'better-sqlite3'
import WebSocket from 'ws'
import { seats } from '../tests/browser/seats.ts'

mkdirSync('runtime', { recursive: true })
const root = mkdtempSync(resolve('runtime/drill-')),
  prior = root + '/before',
  candidate = root + '/candidate'
mkdirSync(prior)
mkdirSync(candidate)
const archive = execFileSync('git', [
  'archive',
  'e676b00222e58e4c8fd189ad1ef6ae1dfbdbf8f0',
  'apps',
  'packages',
  'docs',
  'package.json',
  'pnpm-lock.yaml',
])
execFileSync('tar', ['-xf', '-', '-C', prior], { input: archive })
for (const path of [
  'apps',
  'packages',
  'docs',
  'package.json',
  'pnpm-lock.yaml',
])
  cpSync(path, candidate + '/' + path, { recursive: true })
for (const cwd of [prior, candidate]) {
  symlinkSync(resolve('node_modules'), cwd + '/node_modules', 'dir')
  execFileSync(resolve('node_modules/.bin/vite'), ['build', 'apps/web'], {
    cwd,
  })
}
const digest = (path: string) =>
  createHash('sha256').update(readFileSync(path)).digest('hex')
const files = execFileSync('find', ['apps/web/dist', '-type', 'f'], {
  cwd: candidate,
  encoding: 'utf8',
})
  .trim()
  .split('\n')
  .sort()
for (const file of files)
  assert.equal(digest(file), digest(candidate + '/' + file))
writeFileSync(
  root + '/assets.json',
  JSON.stringify(files.map((file) => [file, digest(file)])),
)
const db = root + '/cxddz.sqlite',
  origin = 'http://127.0.0.1:46116'
let child: ReturnType<typeof spawn> | undefined
async function boot(cwd: string, source = db) {
  child = spawn(process.execPath, ['apps/server/main.ts'], {
    cwd,
    env: { ...process.env, DB: source, PORT: '46116' },
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  await once(child.stdout!, 'data', { signal: AbortSignal.timeout(12000) })
  const index = await fetch(origin)
  assert(index.ok)
  if (cwd === candidate) {
    assert.equal(index.headers.get('cache-control'), 'no-store')
    for (const path of files.filter(
      (x) => x.endsWith('.js') || x.endsWith('.css'),
    )) {
      const res = await fetch(
        origin + '/' + path.slice('apps/web/dist/'.length),
      )
      assert(res.ok && res.headers.get('cache-control')?.includes('immutable'))
    }
    assert.equal(
      (await fetch(origin + '/records')).headers.get('cache-control'),
      'no-store',
    )
    assert.equal((await fetch(origin + '/health')).status, 200)
  }
}
async function stop() {
  if (child && child.exitCode === null && !child.signalCode) {
    const ended = once(child, 'exit')
    child.kill()
    await ended
  }
}
function verify(file: string, version: number, rounds: number) {
  const sql = new Sql(file, { readonly: true })
  try {
    assert.equal(sql.pragma('integrity_check', { simple: true }), 'ok')
    assert.equal(
      (
        sql.prepare('select max(version) v from migrations').get() as {
          v: number
        }
      ).v,
      version,
    )
    assert.equal(
      (sql.prepare('select count(*) n from settlements').get() as { n: number })
        .n,
      rounds,
    )
    assert.deepEqual(
      sql
        .prepare(
          'select count(*) n from (select code,round from scores group by code,round having sum(amount)<>0 or count(*) not in (4,5))',
        )
        .get(),
      { n: 0 },
    )
  } finally {
    sql.close()
  }
}
const create = () =>
  fetch(origin + '/enter', {
    method: 'POST',
    headers: { origin, 'content-type': 'application/json' },
    body: JSON.stringify({ name: '隔离', base: 1, n: 4 }),
  })
try {
  await boot(prior)
  await seats(origin, 4)
  await stop()
  verify(db, 1, 1)
  const old = new Sql(db)
  await old.backup(root + '/v1.sqlite')
  old.close()
  cpSync(root + '/v1.sqlite', root + '/restore.sqlite')
  await boot(prior, root + '/restore.sqlite')
  verify(root + '/restore.sqlite', 1, 1)
  await stop()
  await boot(candidate)
  verify(db, 2, 1)
  const response = await create()
  const { room } = await response.json()
  const wire = new WebSocket('ws://127.0.0.1:46116/table/' + room, {
    origin,
    headers: { cookie: response.headers.getSetCookie()[0].split(';')[0] },
  })
  await once(wire, 'message')
  wire.send(JSON.stringify({ protocol: 0 }))
  assert.match(
    JSON.parse(String((await once(wire, 'message'))[0])).error,
    /刷新/,
  )
  wire.close()
  await seats(origin, 5, async () => {
    child!.kill('SIGUSR2')
    await new Promise((done) => setTimeout(done, 120))
    const status = await fetch(origin + '/health')
    assert.equal(status.status, 503)
    assert.equal((await status.json()).active, 1)
    assert.equal((await create()).status, 503)
  })
  assert.equal((await (await fetch(origin + '/health')).json()).active, 0)
  await stop()
  verify(db, 2, 2)
  const current = new Sql(db)
  await current.backup(root + '/after.sqlite')
  current.close()
  // 保留新局流水，回退兼容的程序。旧库恢复仅在副本上演练。
  await boot(prior)
  verify(db, 2, 2)
  await seats(origin, 4)
  await stop()
  verify(db, 2, 3)
  verify(root + '/after.sqlite', 2, 2)
  console.log(
    '隔离演练通过',
    root,
    files.map((file) => digest(file)),
    digest(root + '/v1.sqlite'),
    digest(root + '/after.sqlite'),
  )
} finally {
  await stop()
}
