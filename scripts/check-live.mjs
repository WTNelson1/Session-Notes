// Is what's live actually answering? Sends no tokens and reads nothing private.
//   node scripts/check-live.mjs app <address>     add --built to insist it's the build in dist/
//   node scripts/check-live.mjs connector         address comes from CONNECTOR_URL
// The connector's address is never printed: this repo is public, and so are its logs.
import { readFileSync } from 'node:fs'

const [what, address] = process.argv.slice(2)
const built = process.argv.includes('--built')
const entry = (html) => /assets\/index-[\w-]+\.js/.exec(html)?.[0]

async function app() {
  const res = await fetch(address, { cache: 'no-store' })
  if (!res.ok) throw new Error(`the app answered ${res.status}`)
  const live = entry(await res.text())
  if (!live) throw new Error("that page isn't Anchor")
  if (built && live !== entry(readFileSync('dist/index.html', 'utf8'))) throw new Error('still serving an older build')
  const js = await fetch(new URL(live, address))
  if (!js.ok) throw new Error(`the app's code answered ${js.status}`)
  return `app is up (${live})`
}

async function connector() {
  const base = process.env.CONNECTOR_URL?.trim()
  if (!base) throw new Error('CONNECTOR_URL is not set')
  const origin = process.env.APP_ORIGIN ?? 'https://wtnelson1.github.io'
  // Only our Worker answers this with the app's origin; a dead address gives a bare 404.
  const pre = await fetch(new URL('/share', base), { method: 'OPTIONS', headers: { Origin: origin } })
  if (pre.status !== 204 || pre.headers.get('access-control-allow-origin') !== origin)
    throw new Error(`the connector isn't answering Anchor (${pre.status})`)
  for (const path of ['/mcp', '/mcp/not-a-token', '/share/enable']) {
    const res = await fetch(new URL(path, base), { method: 'POST' })
    if (res.status !== 404) throw new Error(`${path} should refuse strangers with a 404, got ${res.status}`)
  }
  return 'connector is up, and refuses callers without a token'
}

const check = { app, connector }[what]
if (!check) throw new Error('say which: app or connector')
for (let tries = 12; ; tries--) {
  try {
    console.log(await check())
    process.exit(0) // an unread response would otherwise keep this running
  } catch (e) {
    if (tries <= 1) {
      console.error(e.cause ? "couldn't reach it" : e.message)
      process.exit(1)
    }
    await new Promise((r) => setTimeout(r, 10_000))
  }
}
