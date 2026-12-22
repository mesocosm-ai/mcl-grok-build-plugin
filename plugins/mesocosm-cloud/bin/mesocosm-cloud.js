#!/usr/bin/env node
/**
 * Mesocosm Cloud Space — local account CLI for the Grok Build plugin.
 *
 * Grok Build starts the MCP server non-interactively, so the one-time account
 * sign-in happens here. Both this CLI and `host/server.js` use the same
 * credential store (macOS Keychain by default, otherwise a 0600 file), so a
 * `login` in a terminal is immediately visible to the tools in Grok Build.
 *
 *   mesocosm-cloud login                 email + password (hidden input)
 *   mesocosm-cloud login --token         paste an access token
 *   mesocosm-cloud register              email code + password
 *   mesocosm-cloud reset                 password reset code
 *   mesocosm-cloud status                account, store backend, Space count
 *   mesocosm-cloud logout                revoke the local session
 *   mesocosm-cloud doctor                configuration + tools/list smoke check
 *   mesocosm-cloud serve                 run the stdio MCP server (manual mcp.json)
 *
 * No command prints a token, a refresh token or a password.
 */

import { createInterface } from 'node:readline'

import { loadConfig } from '../host/config.js'
import { createCredentialStore } from '../host/credentials.js'
import { CloudClient } from '../host/vendor/cloud-client.js'
import { TokenStore } from '../host/vendor/token-store.js'
import { createCloudTools } from '../host/vendor/tools.js'
import { createServer } from '../host/server.js'
import { PANEL_TOOL_NAME } from '../host/panel-tool.js'
import { PANEL_STATE_URI, REFERENCES_URI } from '../host/host-surface.js'
import { UI_APP_URI, buildDocument } from '../host/ui-assets.js'

function out(line = '') {
  process.stdout.write(line + '\n')
}

function fail(line) {
  process.stderr.write(line + '\n')
}

function prompt(question) {
  return new Promise(resolve => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true })
    rl.question(question, answer => {
      rl.close()
      resolve(answer)
    })
  })
}

function hiddenPrompt(question) {
  if (!process.stdin.isTTY) {
    return Promise.reject(new Error(
      'No interactive terminal for a hidden prompt. Pass the value inline (--password <value>) or read it from stdin (--password -).',
    ))
  }
  return new Promise(resolve => {
    const stdin = process.stdin
    const stdout = process.stdout
    stdout.write(question)
    stdin.setRawMode?.(true)
    stdin.resume()
    let buffer = ''
    const cleanup = () => {
      stdin.removeListener('data', onData)
      stdin.setRawMode?.(false)
      stdin.pause()
      stdout.write('\n')
    }
    const onData = chunk => {
      const text = chunk.toString('utf8')
      for (const char of text) {
        if (char === '\r' || char === '\n') {
          cleanup()
          resolve(buffer)
          return
        }
        if (char === '\u0003') {
          cleanup()
          process.exit(130)
        }
        if (char === '\u007f' || char === '\b') {
          if (buffer.length > 0) {
            buffer = buffer.slice(0, -1)
            stdout.write('\b \b')
          }
          continue
        }
        buffer += char
        stdout.write('*')
      }
    }
    stdin.on('data', onData)
  })
}

function readSecret(flags, flagName, promptText) {
  const value = flags[flagName]
  if (typeof value === 'string' && value !== '-') return Promise.resolve(value)
  if (value === '-') {
    return new Promise(resolve => {
      let data = ''
      process.stdin.setEncoding('utf8')
      process.stdin.on('data', chunk => { data += chunk })
      process.stdin.on('end', () => resolve(data.split('\n')[0].trim()))
    })
  }
  return hiddenPrompt(promptText)
}

function parseFlags(argv) {
  const flags = {}
  const rest = []
  for (let index = 0; index < argv.length; index += 1) {
    const item = argv[index]
    if (item.startsWith('--')) {
      const name = item.slice(2)
      const next = argv[index + 1]
      if (next === undefined || next.startsWith('--')) {
        flags[name] = true
      } else {
        flags[name] = next
        index += 1
      }
    } else {
      rest.push(item)
    }
  }
  return { flags, rest }
}

function printError(error) {
  const code = typeof error?.code === 'string' ? error.code : 'ERROR'
  const message = String(error?.message || error || 'Unknown failure.')
  fail(`${code}: ${message}`)
  if (code === 'AUTH_REQUIRED') {
    fail('Sign in again with: mesocosm-cloud login')
  }
  if (code === 'QUOTA_EXHAUSTED') {
    const details = error?.details && typeof error.details === 'object' ? error.details : {}
    fail(`Spaces in use: ${details.used ?? '?'}/${details.limit ?? '?'} (tier ${details.tier ?? 'unknown'}).`)
  }
}

function service() {
  const config = loadConfig()
  const credentials = createCredentialStore({ store: config.credentialStore, homeDir: config.homeDir })
  const tokens = new TokenStore({ credentials, apiBase: config.apiBase })
  const client = new CloudClient({
    apiBase: config.apiBase,
    clientVersion: config.clientVersion,
    timeoutMs: config.timeoutMs,
    tokens,
  })
  return { config, credentials, tokens, client }
}

async function commandLogin(argv) {
  const { flags } = parseFlags(argv)
  const { config, credentials, tokens, client } = service()
  out(`Mesocosm · ${config.apiBase}`)
  out(`Credential store: ${credentials.describe()}`)
  if (flags.token !== undefined) {
    const token = await readSecret(flags, 'token', 'Access token: ')
    if (!token) throw new Error('No access token was provided.')
    const session = await client.loginWithToken(token.trim())
    out(`Signed in as ${session.user?.email || session.user?.displayName || 'account'} (token pasted).`)
    return
  }
  const email = typeof flags.email === 'string'
    ? flags.email
    : (await prompt('Email: ')).trim()
  if (!email) throw new Error('An email address is required.')
  const password = await readSecret(flags, 'password', 'Password (hidden): ')
  if (!password) throw new Error('A password is required.')
  const session = await client.login(email, password)
  out(`Signed in as ${session.user?.email || session.user?.displayName || email}.`)
  out(`Session expires: ${session.expiresAt || 'unknown'}`)
  // A quick authenticated probe so a broken session fails here, not in Grok Build.
  const list = await client.listSpaces()
  const count = Array.isArray(list?.spaces) ? list.spaces.length : 0
  out(`Visible Cloud Spaces: ${count}`)
  await tokens.accessToken()
}

async function commandRegister(argv) {
  const { flags } = parseFlags(argv)
  const { client } = service()
  const email = typeof flags.email === 'string' ? flags.email : (await prompt('Email: ')).trim()
  if (!email) throw new Error('An email address is required.')
  const sent = await client.sendCode(email, 'register', 'en')
  if (sent && sent.sent === false) out('The server did not confirm the code was sent.')
  out(`Verification code sent to ${email}.`)
  const code = typeof flags.code === 'string' ? flags.code : (await prompt('Code: ')).trim()
  const password = await readSecret(flags, 'password', 'Password (hidden): ')
  const session = await client.register(email, code, password)
  out(`Account created and signed in as ${session.user?.email || email}.`)
}

async function commandReset(argv) {
  const { flags } = parseFlags(argv)
  const { client } = service()
  const email = typeof flags.email === 'string' ? flags.email : (await prompt('Email: ')).trim()
  if (!email) throw new Error('An email address is required.')
  await client.sendCode(email, 'reset_password', 'en')
  out(`Reset code sent to ${email}.`)
  const code = typeof flags.code === 'string' ? flags.code : (await prompt('Code: ')).trim()
  const password = await readSecret(flags, 'password', 'New password (hidden): ')
  await client.resetPassword(email, code, password)
  out('Password updated. Run `mesocosm-cloud login` to sign in.')
}

async function commandStatus(argv) {
  const { flags } = parseFlags(argv)
  const { config, credentials, client } = service()
  const status = await client.status()
  out(`API:         ${config.apiBase}`)
  out(`Website:     ${config.webOrigin}`)
  out(`Store:       ${credentials.describe()}`)
  if (!status.authenticated) {
    out('Account:     signed out')
    if (status.refreshError) out(`Refresh:     ${status.refreshError}`)
    return
  }
  out(`Account:     ${status.user?.email || status.user?.displayName || 'signed in'}`)
  out(`Expires:     ${status.expiresAt || 'unknown'}`)
  if (flags.spaces === true) {
    const list = await client.listSpaces()
    const spaces = Array.isArray(list?.spaces) ? list.spaces : []
    out(`Spaces:      ${spaces.length}`)
    for (const space of spaces) {
      out(`  ${space.id}  ${space.slug || '-'}  ${space.name}`)
    }
    if (list?.limits) out(`Limits:      ${JSON.stringify(list.limits)}`)
  }
}

async function commandLogout() {
  const { credentials, client } = service()
  const result = await client.logout()
  out(`Signed out (cloud ${result.cloudLogout}). Local store: ${credentials.describe()}`)
}

async function commandDoctor() {
  const { config, credentials, tokens, client } = service()
  const tools = createCloudTools({ client })
  out('Mesocosm Cloud Space · Grok Build plugin')
  out(`  api base       ${config.apiBase}`)
  out(`  web origin     ${config.webOrigin}`)
  out(`  client         ${config.clientVersion}`)
  out(`  timeout        ${config.timeoutMs} ms`)
  out(`  store          ${credentials.describe()}`)
  out(`  tools          ${tools.map(tool => tool.name).join(', ')}, ${PANEL_TOOL_NAME}`)
  out(`  ui resource    ${UI_APP_URI}`)
  out(`  panel state    ${PANEL_STATE_URI}`)
  out(`  references     ${REFERENCES_URI}`)
  const document = buildDocument({ webOrigin: config.webOrigin })
  out(`  ui document    ${Buffer.byteLength(document, 'utf8')} bytes`)
  let session = null
  try {
    session = await tokens.read()
  } catch (error) {
    out(`  session        unreadable (${error?.message || error})`)
  }
  const leaks = []
  if (/Bearer\s+[A-Za-z0-9._-]{10,}/.test(document)) leaks.push('bearer header')
  if (session && document.includes(session.accessToken)) leaks.push('access token')
  if (session && session.refreshToken && document.includes(session.refreshToken)) leaks.push('refresh token')
  out(`  ui leaks       ${leaks.length === 0 ? 'none' : leaks.join(', ') + ' (problem)'}`)
  out(`  account        ${session ? (session.user?.email || 'signed in') : 'signed out'}`)
  const server = createServer({ config })
  const listed = await server.dispatch('tools/list', {})
  out(`  tools/list     ${listed.tools.length} tools`)
  const initialized = await server.dispatch('initialize', { protocolVersion: '2025-11-25' })
  out(`  mcp protocol   ${initialized.protocolVersion}`)
  out(`  ui extension   ${initialized.capabilities.extensions?.['io.modelcontextprotocol/ui'] ? 'declared' : 'missing'}`)
}

async function commandServe() {
  const { runStdio } = await import('../host/server.js')
  await runStdio()
}

const COMMANDS = {
  login: commandLogin,
  register: commandRegister,
  reset: commandReset,
  status: commandStatus,
  logout: commandLogout,
  doctor: commandDoctor,
  serve: commandServe,
}

function usage() {
  out('Usage: mesocosm-cloud <command> [flags]')
  out('')
  for (const [name, summary] of Object.entries({
    login: 'sign in with email + password (or --token), stored locally',
    register: 'create an account with an emailed verification code',
    reset: 'reset the password with an emailed verification code',
    status: 'show the stored account, its expiry and (--spaces) the visible Spaces',
    logout: 'revoke the session locally and on the server',
    doctor: 'print configuration, UI document size and tools/list',
    serve: 'run the stdio MCP server directly',
  })) {
    out(`  ${name.padEnd(9)} ${summary}`)
  }
}

async function main(argv) {
  const [command, ...rest] = argv
  if (!command || command === 'help' || command === '--help' || command === '-h') {
    usage()
    return
  }
  const handler = COMMANDS[command]
  if (!handler) {
    fail(`Unknown command: ${command}`)
    usage()
    process.exitCode = 2
    return
  }
  try {
    await handler(rest)
  } catch (error) {
    printError(error)
    process.exitCode = 1
  }
}

await main(process.argv.slice(2))
