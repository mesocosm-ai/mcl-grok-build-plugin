/**
 * Credential storage for the Mesocosm account session.
 *
 * The account session never leaves this machine: the MCP server writes one
 * `grant` record through this store, the `CloudClient` attaches the bearer
 * token to outbound requests, and every tool result, log line and UI resource
 * is token-free.
 *
 * Two backends:
 *
 *   keychain  macOS Keychain through the `security(1)` CLI (default on macOS).
 *             The password is piped on stdin, never passed in argv, so it does
 *             not appear in `ps` output.
 *   file      `~/.mesocosm-cloud/records.json`, mode 0600, atomic replace and a
 *             directory lock for cross-process read-modify-write.
 *
 * Both implement the small interface the vendored `TokenStore` expects:
 * `readRecord`, `modifyRecord` and `deleteRecord`.
 */

import { execFile } from 'node:child_process'
import { chmod, mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'

const SERVICE = 'im.mesocosm.cloud'
/** Absolute on macOS: the host may replace PATH entirely. */
const SECURITY_BIN = '/usr/bin/security'
const LOCK_TIMEOUT_MS = 5_000
const LOCK_STALE_MS = 15_000

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/** Serialize read-modify-write across processes with a temporary directory. */
async function withDirectoryLock(lockPath, work) {
  const started = Date.now()
  for (;;) {
    try {
      await mkdir(lockPath, { mode: 0o700 })
      break
    } catch (error) {
      if (error?.code !== 'EEXIST') throw error
      try {
        const info = await stat(lockPath)
        if (Date.now() - info.mtimeMs > LOCK_STALE_MS) {
          await rm(lockPath, { recursive: true, force: true })
          continue
        }
      } catch {
        continue
      }
      if (Date.now() - started > LOCK_TIMEOUT_MS) {
        throw new Error('The Mesocosm credential store is busy; close other Grok Build windows and try again.')
      }
      await sleep(40)
    }
  }
  try {
    return await work()
  } finally {
    await rm(lockPath, { recursive: true, force: true }).catch(() => undefined)
  }
}

function runSecurity(args, input) {
  return new Promise((resolve, reject) => {
    // Grok Build replaces the child environment rather than extending it, so
    // `execFile('security')` would resolve through `PATH` and fail with ENOENT
    // when the manifest declares no PATH. `/usr/bin/security` is fixed on macOS.
    const child = execFile(SECURITY_BIN, args, { timeout: 15_000, maxBuffer: 1024 * 1024 }, (error, stdout, stderr) => {
      if (error) {
        error.stderr = String(stderr || '')
        reject(error)
        return
      }
      resolve(String(stdout || ''))
    })
    if (input !== undefined) {
      child.stdin?.end(input)
    } else {
      child.stdin?.end()
    }
  })
}

export class FileCredentialStore {
  /**
   * @param {{ homeDir?: string }} [options]
   */
  constructor({ homeDir = '' } = {}) {
    this.kind = 'file'
    this.root = homeDir || join(homedir(), '.mesocosm-cloud')
    this.file = join(this.root, 'records.json')
    this.lockPath = join(this.root, 'records.lock')
  }

  async readAll() {
    try {
      const raw = await readFile(this.file, 'utf8')
      const parsed = JSON.parse(raw)
      return isRecord(parsed) ? parsed : {}
    } catch (error) {
      if (error?.code === 'ENOENT' || error instanceof SyntaxError) return {}
      throw error
    }
  }

  async writeAll(records) {
    await mkdir(this.root, { recursive: true, mode: 0o700 })
    const tmp = join(this.root, `.records.${process.pid}.${randomUUID()}.tmp`)
    await writeFile(tmp, JSON.stringify(records, null, 2), { mode: 0o600 })
    await rename(tmp, this.file)
    await chmod(this.file, 0o600).catch(() => undefined)
  }

  async readRecord(key) {
    const records = await this.readAll()
    const value = records[key]
    return isRecord(value) ? value : null
  }

  async modifyRecord(key, change) {
    return withDirectoryLock(this.lockPath, async () => {
      const records = await this.readAll()
      const current = isRecord(records[key]) ? records[key] : null
      const next = await change(current)
      if (next === undefined) return current
      if (!isRecord(next)) throw new Error('Credential records must be objects.')
      records[key] = next
      await this.writeAll(records)
      return next
    })
  }

  async deleteRecord(key) {
    await withDirectoryLock(this.lockPath, async () => {
      const records = await this.readAll()
      if (!Object.hasOwn(records, key)) return
      delete records[key]
      await this.writeAll(records)
    })
  }

  describe() {
    return `file:${this.file}`
  }
}

export class KeychainCredentialStore {
  /**
   * @param {{ homeDir?: string, service?: string }} [options]
   */
  constructor({ homeDir = '', service = SERVICE } = {}) {
    this.kind = 'keychain'
    this.service = service
    this.root = homeDir || join(homedir(), '.mesocosm-cloud')
    this.lockPath = join(this.root, 'keychain.lock')
    this.queue = Promise.resolve()
  }

  async readRecord(key) {
    try {
      const raw = await runSecurity(['find-generic-password', '-s', this.service, '-a', key, '-w'])
      const parsed = JSON.parse(raw)
      return isRecord(parsed) ? parsed : null
    } catch (error) {
      const message = String(error?.stderr || error?.message || '')
      if (/could not be found|The specified item could not be found|SecKeychain/i.test(message)) return null
      throw new Error(`The macOS Keychain could not be read (${message.trim() || 'unknown error'}). Set MESOCOSM_CLOUD_STORE=file to use a 0600 file instead.`)
    }
  }

  async writeRecord(key, record) {
    const payload = JSON.stringify(record)
    try {
      await runSecurity([
        'add-generic-password', '-U', '-s', this.service, '-a', key, '-l', `Mesocosm Cloud (${key})`, '-w',
      ], payload + '\n')
    } catch (error) {
      const message = String(error?.stderr || error?.message || '')
      throw new Error(`The macOS Keychain could not be written (${message.trim() || 'unknown error'}). Set MESOCOSM_CLOUD_STORE=file to use a 0600 file instead.`)
    }
  }

  async modifyRecord(key, change) {
    const run = async () => withDirectoryLock(this.lockPath, async () => {
      const current = await this.readRecord(key)
      const next = await change(current)
      if (next === undefined) return current
      if (!isRecord(next)) throw new Error('Credential records must be objects.')
      await this.writeRecord(key, next)
      return next
    })
    const chained = this.queue.then(run, run)
    this.queue = chained.catch(() => undefined)
    return chained
  }

  async deleteRecord(key) {
    try {
      await runSecurity(['delete-generic-password', '-s', this.service, '-a', key])
    } catch (error) {
      const message = String(error?.stderr || error?.message || '')
      if (/could not be found|The specified item could not be found/i.test(message)) return
      throw error
    }
  }

  describe() {
    return `keychain:${this.service}`
  }
}

/**
 * Pick a backend. `auto` uses the Keychain on macOS and the file elsewhere;
 * an explicit value is honoured even when the platform could do otherwise so
 * tests and headless hosts stay deterministic.
 *
 * @param {{ store?: string, homeDir?: string }} options
 */
export function createCredentialStore({ store = 'auto', homeDir = '' } = {}) {
  if (store === 'file') return new FileCredentialStore({ homeDir })
  if (store === 'keychain') return new KeychainCredentialStore({ homeDir })
  if (process.platform === 'darwin') return new KeychainCredentialStore({ homeDir })
  return new FileCredentialStore({ homeDir })
}
