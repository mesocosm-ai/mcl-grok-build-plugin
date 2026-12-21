/**
 * Pure text helpers shared by the cloud source tools.
 *
 * The Mesocosm client edits a Space with a file tree and a code editor; an
 * Agent has no filesystem for a hosted Space, so the same job is done with a
 * numbered read, an anchored edit and a search. Everything here is pure so the
 * behaviour (numbering, matching, previews, globs) is testable without a Host
 * or a cloud.
 */

/** Read at most this many lines when a caller does not pass `limit`. */
export const DEFAULT_READ_LINES = 2000
/** Hard ceiling for one numbered read. */
export const MAX_READ_LINES = 5000
/** Preview lines kept per edit; beyond this the preview is truncated. */
const MAX_PREVIEW_LINES = 48

/** A tool-level text failure: a stable code plus structured details. */
export class SourceTextError extends Error {
  constructor(code, message, details) {
    super(message)
    this.name = 'SourceTextError'
    this.code = code
    this.details = details
  }
}

/** Split text into lines without their terminators. A final newline adds no line. */
export function splitLines(text) {
  const source = String(text ?? '')
  if (source === '') return []
  const lines = source.split(/\r?\n/)
  if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop()
  return lines
}

/** The dominant line terminator of a document; edits preserve the text as-is. */
export function detectEol(text) {
  return String(text ?? '').includes('\r\n') ? '\r\n' : '\n'
}

function pad(value, width) {
  const text = String(value)
  return text.length >= width ? text : ' '.repeat(width - text.length) + text
}

/**
 * Render lines with a `N→` prefix, the same shape the DSH `read` tool uses.
 * The prefix is display only; callers are told so in the tool result.
 */
export function numberLines(lines, startLine = 1) {
  const width = Math.max(4, String(startLine + lines.length - 1).length)
  return lines.map((line, index) => `${pad(startLine + index, width)}→${line}`).join('\n')
}

const NUMBER_PREFIX = /^\s*\d+(?:→|\t)/

/**
 * Remove `N→` (or `N<TAB>`) prefixes a caller pasted from a numbered read.
 * Only strips when *every* non-empty line carries one, so ordinary source that
 * happens to start with a number is left alone.
 */
export function stripLineNumbers(value) {
  const lines = String(value ?? '').split('\n')
  const meaningful = lines.filter(line => line.trim() !== '')
  if (meaningful.length === 0) return String(value ?? '')
  if (!meaningful.every(line => NUMBER_PREFIX.test(line))) return String(value ?? '')
  return lines.map(line => (line.trim() === '' ? '' : line.replace(NUMBER_PREFIX, ''))).join('\n')
}

/** Line numbers (1-based) where `needle` starts, plus the total count. */
export function findOccurrences(haystack, needle) {
  const text = String(haystack ?? '')
  const target = String(needle ?? '')
  if (target === '') return { count: 0, indexes: [], lines: [] }
  const indexes = []
  let from = 0
  while (indexes.length <= 1000) {
    const at = text.indexOf(target, from)
    if (at === -1) break
    indexes.push(at)
    from = at + target.length
  }
  const lines = indexes.map(at => text.slice(0, at).split('\n').length)
  return { count: indexes.length, indexes, lines }
}

function lineStartAt(text, index) {
  const at = text.lastIndexOf('\n', Math.max(0, index - 1))
  return at === -1 ? 0 : at + 1
}

function lineEndAt(text, index) {
  const at = text.indexOf('\n', index)
  return at === -1 ? text.length : at
}

/**
 * Hints for an anchor that no longer matches: report lines whose text contains
 * the first meaningful line of the anchor, so the caller can re-read the right
 * place instead of guessing.
 */
export function nearMissHints(text, needle, limit = 5) {
  const first = splitLines(needle).find(line => line.trim() !== '')
  if (!first) return []
  const probe = first.trim()
  if (probe.length < 3) return []
  const lines = splitLines(text)
  const hits = []
  for (let index = 0; index < lines.length && hits.length < limit; index += 1) {
    if (lines[index].includes(probe)) hits.push({ line: index + 1, text: lines[index].slice(0, 200) })
  }
  return hits
}

function previewFor(before, first, needle, replacement) {
  const segmentStart = lineStartAt(before, first)
  const segmentEnd = lineEndAt(before, first + needle.length)
  const removedText = before.slice(segmentStart, segmentEnd)
  const addedText = `${before.slice(segmentStart, first)}${replacement}${before.slice(first + needle.length, segmentEnd)}`
  const removed = splitLines(removedText)
  const added = splitLines(addedText)

  let head = 0
  while (head < removed.length && head < added.length && removed[head] === added[head]) head += 1
  let tail = 0
  while (
    tail < removed.length - head
    && tail < added.length - head
    && removed[removed.length - 1 - tail] === added[added.length - 1 - tail]
  ) tail += 1

  const shownRemoved = removed.slice(head, removed.length - tail)
  const shownAdded = added.slice(head, added.length - tail)
  const contextBefore = removed.slice(Math.max(0, head - 2), head)
  const contextAfter = removed.slice(removed.length - tail, Math.min(removed.length, removed.length - tail + 2))
  const baseLine = splitLines(before.slice(0, segmentStart)).length + 1 + head - contextBefore.length

  const rows = []
  const clip = text => text.slice(0, 240)
  contextBefore.forEach((line, index) => rows.push({ type: ' ', line: baseLine + index, text: clip(line) }))
  shownRemoved.forEach((line, index) => rows.push({ type: '-', line: baseLine + contextBefore.length + index, text: clip(line) }))
  shownAdded.forEach((line, index) => rows.push({ type: '+', line: baseLine + contextBefore.length + index, text: clip(line) }))
  contextAfter.forEach((line, index) => rows.push({
    type: ' ',
    line: baseLine + contextBefore.length + Math.max(shownRemoved.length, shownAdded.length) + index,
    text: clip(line),
  }))

  return {
    rows: rows.slice(0, MAX_PREVIEW_LINES),
    truncated: rows.length > MAX_PREVIEW_LINES,
    removedLines: removed.length,
    addedLines: added.length,
  }
}

/**
 * Apply anchored edits sequentially to one in-memory copy of a file.
 *
 * Each edit must match exactly once unless `replaceAll` is set; a match of zero
 * raises `EDIT_NOT_FOUND` (with near-miss hints) and a multi-match raises
 * `EDIT_AMBIGUOUS`. Nothing is written by this function, so a failing later
 * edit leaves the cloud copy untouched.
 */
export function applyEdits(source, edits) {
  let text = String(source ?? '')
  const original = text
  const applied = []
  edits.forEach((edit, index) => {
    const oldString = typeof edit?.oldString === 'string' ? edit.oldString : ''
    const newString = typeof edit?.newString === 'string' ? edit.newString : ''
    if (oldString === '') {
      throw new SourceTextError('EDIT_OLD_STRING_REQUIRED', `Edit ${index + 1} needs a non-empty oldString.`, { index })
    }
    if (oldString === newString) {
      applied.push({ index, occurrences: 0, matchMode: 'noop', startLine: 0, removedLines: 0, addedLines: 0, preview: null })
      return
    }
    let needle = oldString
    let matchMode = 'exact'
    let found = findOccurrences(text, needle)
    if (found.count === 0) {
      const stripped = stripLineNumbers(oldString)
      if (stripped !== oldString && stripped !== '') {
        const strippedFound = findOccurrences(text, stripped)
        if (strippedFound.count > 0) {
          needle = stripped
          found = strippedFound
          matchMode = 'line-numbers-stripped'
        }
      }
    }
    if (found.count === 0) {
      throw new SourceTextError(
        'EDIT_NOT_FOUND',
        `Edit ${index + 1} does not match the current file. Re-read the file and copy the anchor verbatim.`,
        { index, hints: nearMissHints(text, oldString), totalLines: splitLines(text).length },
      )
    }
    const replaceAll = edit?.replaceAll === true
    if (found.count > 1 && !replaceAll) {
      throw new SourceTextError(
        'EDIT_AMBIGUOUS',
        `Edit ${index + 1} matches ${found.count} places. Add surrounding lines to make it unique or pass replaceAll: true.`,
        { index, occurrences: found.count, lines: found.lines },
      )
    }
    const first = found.indexes[0]
    const preview = previewFor(text, first, needle, newString)
    text = replaceAll
      ? text.split(needle).join(newString)
      : `${text.slice(0, first)}${newString}${text.slice(first + needle.length)}`
    applied.push({
      index,
      occurrences: found.count,
      matchMode,
      startLine: found.lines[0],
      removedLines: preview.removedLines,
      addedLines: preview.addedLines,
      preview,
    })
  })
  return {
    text,
    applied,
    changed: text !== original,
    linesBefore: splitLines(original).length,
    linesAfter: splitLines(text).length,
  }
}

/** Escape one glob fragment for use inside a RegExp. */
function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/**
 * Compile a small glob (`*`, `**`, `?`) for path filters. A pattern without a
 * slash matches the basename, so `*.mcl` covers `sub_pages/kb.mcl`.
 */
export function globToRegExp(pattern) {
  const raw = String(pattern ?? '').trim()
  if (raw === '') return null
  const body = raw.split('/').map(segment => {
    if (segment === '**') return '.*'
    return segment
      .split('')
      .map(char => {
        if (char === '*') return '[^/]*'
        if (char === '?') return '[^/]'
        return escapeRegExp(char)
      })
      .join('')
  }).join('/')
  const anchored = raw.includes('/') ? `^${body}$` : `(^|/)${body}$`
  return new RegExp(anchored)
}

/** Text extensions a Space accepts, mirroring the cloud file rules. */
export const TEXT_EXTENSIONS = Object.freeze([
  '.mcl', '.mcs', '.md', '.txt', '.json', '.jsonl', '.csv', '.tsv', '.yml', '.yaml',
  '.toml', '.ini', '.cfg', '.html', '.css', '.js', '.mjs', '.py', '.sql', '.xml',
])

export function isTextPath(path) {
  const lower = String(path ?? '').toLowerCase()
  return TEXT_EXTENSIONS.some(extension => lower.endsWith(extension))
}

/** `.mcl` → `MCL`, `.mcs` → `MCS`, anything else → '' (not compilable source). */
export function compileLanguageForPath(path) {
  const lower = String(path ?? '').toLowerCase()
  if (lower.endsWith('.mcl')) return 'MCL'
  if (lower.endsWith('.mcs')) return 'MCS'
  return ''
}

/** `server` diagnostics are failures when severity is error/fatal or it is an MCS flow error. */
export function diagnosticsFailed(diagnostics) {
  return (Array.isArray(diagnostics) ? diagnostics : []).some(item => {
    const severity = String(item?.severity || '').toLowerCase()
    const code = String(item?.code || '')
    return severity === 'error' || severity === 'fatal' || code.startsWith('MCS-FLOW-')
  })
}
