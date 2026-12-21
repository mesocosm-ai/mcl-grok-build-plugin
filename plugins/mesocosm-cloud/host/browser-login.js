/**
 * Browser-based account sign-in for the Grok Build plugin.
 *
 * The MCP server is a background process and cannot show a login form, so the
 * account signs in through the Mesocosm website the same way a desktop app does:
 *
 *   1. the plugin listens on an ephemeral loopback port and prints a URL
 *   2. the user opens that URL, signs in on the website if needed, and approves
 *   3. the website redirects back to `http://127.0.0.1:<port>/callback?code=…&state=…`
 *   4. the plugin exchanges the one-time code at `/auth/plugin-code/exchange`
 *      and writes the session through the normal credential store
 *
 * The listener only ever answers a single request, binds `127.0.0.1`, verifies
 * the `state` it generated, and shuts down on success, on timeout and after one
 * failed attempt. No token is echoed into the response body, a log line or the
 * process output.
 */

import { createServer } from 'node:http'
import { randomBytes } from 'node:crypto'

const CALLBACK_TIMEOUT_MS = 10 * 60 * 1000
const SUCCESS_HTML = `<!doctype html><meta charset="utf-8"><title>Mesocosm</title>
<style>body{font:15px/1.6 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;margin:0;display:grid;place-items:center;min-height:100vh;color:#111;background:#fafafa}
main{max-width:30rem;padding:2rem;text-align:center}h1{font-size:1.1rem;margin:0 0 .5rem}p{color:#555;margin:0}</style>
<main><h1>已登录 Mesocosm</h1><p>可以关闭这个页面，回到 Grok Build 继续。</p></main>`

const FAILURE_HTML = `<!doctype html><meta charset="utf-8"><title>Mesocosm</title>
<style>body{font:15px/1.6 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;margin:0;display:grid;place-items:center;min-height:100vh;color:#111;background:#fafafa}
main{max-width:30rem;padding:2rem;text-align:center}h1{font-size:1.1rem;margin:0 0 .5rem}p{color:#555;margin:0}</style>
<main><h1>登录没有完成</h1><p>请回到 Grok Build 重新发起登录。</p></main>`

function html(response, status, body) {
  response.writeHead(status, {
    'content-type': 'text/html; charset=utf-8',
    'cache-control': 'no-store',
    // The page is a dead end: nothing may load it in a frame or leak the URL.
    'referrer-policy': 'no-referrer',
    'x-frame-options': 'DENY',
  })
  response.end(body)
}

/**
 * Listen on a loopback port for one authorization callback.
 *
 * @param {{ webOrigin: string, timeoutMs?: number, onCode: (code: string) => Promise<void> }} options
 * @returns {Promise<{ url: string, completed: Promise<void>, close: () => Promise<void> }>}
 */
export async function beginBrowserLogin({ webOrigin, timeoutMs = CALLBACK_TIMEOUT_MS, onCode }) {
  const state = randomBytes(16).toString('base64url')
  let settle
  let fail
  const completed = new Promise((resolve, reject) => {
    settle = resolve
    fail = reject
  })
  // A caller that never awaits `completed` must not surface an unhandled rejection.
  completed.catch(() => undefined)

  let finished = false
  const finish = (error, value) => {
    if (finished) return
    finished = true
    clearTimeout(timer)
    server.close(() => undefined)
    if (error) fail(error)
    else settle(value)
  }

  const server = createServer((request, response) => {
    const address = server.address()
    const port = address && typeof address === 'object' ? address.port : 0
    let incoming
    try {
      incoming = new URL(request.url || '/', `http://127.0.0.1:${port}`)
    } catch {
      html(response, 400, FAILURE_HTML)
      return
    }
    if (incoming.pathname !== '/callback') {
      html(response, 404, FAILURE_HTML)
      return
    }
    // Only the page that carries our own state may complete the flow.
    if (incoming.searchParams.get('state') !== state) {
      html(response, 400, FAILURE_HTML)
      finish(new Error('The sign-in callback carried an unexpected state.'))
      return
    }
    const code = (incoming.searchParams.get('code') || '').trim()
    if (!code) {
      html(response, 400, FAILURE_HTML)
      finish(new Error('The sign-in callback carried no authorization code.'))
      return
    }
    Promise.resolve()
      .then(() => onCode(code))
      .then(() => {
        html(response, 200, SUCCESS_HTML)
        finish(null, undefined)
      })
      .catch(error => {
        html(response, 500, FAILURE_HTML)
        finish(error instanceof Error ? error : new Error(String(error)))
      })
  })

  const timer = setTimeout(() => {
    finish(new Error('Signing in through the browser timed out. Start it again from the plugin card.'))
  }, timeoutMs)
  timer.unref?.()

  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      server.off('error', reject)
      // Never keep a headless CLI or a test process alive just because a sign-in
      // link is pending: the stdio session itself is what owns this process.
      server.unref?.()
      resolve()
    })
  })

  const address = server.address()
  const port = address && typeof address === 'object' ? address.port : 0
  const origin = String(webOrigin || 'https://www.mesocosm.im').replace(/\/+$/, '')
  const url = `${origin}/integrations/grok-build/authorize?state=${encodeURIComponent(state)}&port=${port}`

  return {
    url,
    completed,
    close: async () => {
      finish(new Error('Sign-in was cancelled.'))
    },
  }
}