/**
 * Plain-text render preview for a cloud Space page.
 *
 * The sidebar renders MCL pages with `@mcl/browser-renderer` in a real browser.
 * An Agent needs the same *rendered* view without a browser: this module boots
 * the renderer under jsdom (a headless DOM), mounts the page artifact the cloud
 * runtime returns, runs the page `init`, and projects the rendered DOM into
 * plain text. Feed the SDK an empty stylesheet and strip every style-bearing
 * attribute while walking, so the result carries the rendered content — not
 * layout, colours, class names or markup.
 *
 * Charts are the one thing the DOM walk cannot read (the adapter paints them
 * on a canvas with ECharts, which has no canvas under jsdom), so their virtual
 * `chartSpec` is described as a few text lines instead.
 *
 * When the renderer or a DOM is unavailable the caller gets `available: false`
 * with a reason instead of an exception, so the read-only tool degrades to the
 * IR/source it already returns.
 */

/**
 * Lazily boot jsdom + the renderer. Both are optional: the sidebar and every
 * other tool never need them, and a checkout without them still loads.
 * Resolution mirrors scripts/build-client.mjs: `MCL_RENDERER_ENTRY`, the
 * bundle's node_modules, the sibling SDK checkout, then the Mesocosm web
 * workspace. `MCL_SDK_DIR` points at an `mcl_sdk` folder in tests.
 */
let runtimePromise = null
let runtimeKey = ''

function envPath(name) {
  const value = process.env[name]
  return typeof value === 'string' ? value.trim().replace(/\/+$/, '') : ''
}

function cleanSdkDir(value) {
  return typeof value === 'string' ? value.trim().replace(/\/+$/, '') : ''
}

async function importJsdom(sdkDir = '') {
  const specs = ['jsdom']
  if (sdkDir) specs.push(`${sdkDir}/browser/node_modules/jsdom/lib/api.js`)
  specs.push('../../browser/node_modules/jsdom/lib/api.js')
  specs.push('../../../browser/node_modules/jsdom/lib/api.js')
  specs.push('../../web/node_modules/jsdom/lib/api.js')
  specs.push('../../../web/node_modules/jsdom/lib/api.js')
  const failures = []
  for (const spec of specs) {
    try {
      const mod = await import(spec)
      const JSDOM = mod.JSDOM ?? mod.default?.JSDOM ?? mod.default
      if (typeof JSDOM === 'function') return { JSDOM }
      failures.push(`${spec}: no JSDOM export`)
    } catch (error) {
      failures.push(`${spec}: ${error?.code || error?.message || error}`)
    }
  }
  throw new Error(`DOM_LIBRARY_UNAVAILABLE (${failures.join('; ')})`)
}

async function importRenderer(sdkDir = '') {
  const specs = []
  if (envPath('MCL_RENDERER_ENTRY')) specs.push(envPath('MCL_RENDERER_ENTRY'))
  if (sdkDir) specs.push(`${sdkDir}/browser/dist/index.js`)
  specs.push('@mcl/browser-renderer')
  specs.push('../../browser/dist/index.js')
  specs.push('../../../browser/dist/index.js')
  specs.push('../../../../mesocosm/mcl_sdk/browser/dist/index.js')
  const failures = []
  for (const spec of specs) {
    try {
      const mod = await import(spec)
      const Renderer = mod.BrowserRenderSDK ?? mod.default?.BrowserRenderSDK ?? mod.default
      if (typeof Renderer === 'function') return { BrowserRenderSDK: Renderer }
      failures.push(`${spec}: no BrowserRenderSDK export`)
    } catch (error) {
      failures.push(`${spec}: ${error?.code || error?.message || error}`)
    }
  }
  throw new Error(`RENDERER_UNAVAILABLE (${failures.join('; ')})`)
}

function loadRuntime(sdkDir = '') {
  const key = cleanSdkDir(sdkDir)
  if (!runtimePromise || runtimeKey !== key) {
    runtimeKey = key
    runtimePromise = Promise.all([importJsdom(key), importRenderer(key)]).then(([dom, renderer]) => ({
      JSDOM: dom.JSDOM,
      BrowserRenderSDK: renderer.BrowserRenderSDK,
    }))
    runtimePromise.catch(() => {
      if (runtimeKey === key) runtimePromise = null
    })
  }
  return runtimePromise
}

const MAX_BLOCKS = 400
const MAX_LINES = 2000
const MAX_TEXT_CHARS = 120_000

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function asText(value) {
  return typeof value === 'string' ? value : ''
}

function collapse(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim()
}

function isDialogElement(element) {
  const tag = element.tagName.toLowerCase()
  const component = element.getAttribute('data-mcl-component') || ''
  // The built-in dialog renders a wrapper with `data-mcl-dialog`; its content
  // box carries role=dialog. Only treat the wrapper/content, not arbitrary
  // role=dialog nodes nested inside a dialog.
  return tag === 'dialog' || component === 'dialog' || element.getAttribute('data-mcl-dialog') === 'true'
      || (element.getAttribute('role') === 'dialog' && !element.hasAttribute('data-mcl-dialog-content'))
}

/**
 * Flatten the rendered DOM into blocks: the whole page is one `body` block and
 * dialogs become their own blocks. Headings keep an `hN` prefix, form controls
 * show their current value or placeholder, every other visible text run is a
 * plain line. Styling is ignored on purpose — no class, style, layout or
 * colour is ever read.
 */
function projectDom(root) {
  const blocks = [{ kind: 'body', title: '', lines: [] }]
  const body = blocks[0]
  const emit = (block, text) => {
    const value = collapse(text)
    if (!value || block.lines.length >= MAX_LINES) return
    block.lines.push(value)
  }
  const walk = (parent, block, insideDialog = false) => {
    for (const child of Array.from(parent.childNodes || [])) {
      if (child.nodeType === 3) {
        emit(block, child.nodeValue)
        continue
      }
      if (child.nodeType !== 1) continue
      const tag = child.tagName.toLowerCase()
      if (tag === 'script' || tag === 'style' || tag === 'template' || tag === 'head') continue
      if (child.hasAttribute('data-mcl-skeleton')) continue
      if (child.hasAttribute('hidden')) continue
      if (tag === 'button' && child.getAttribute('data-mcl-instance-key')?.endsWith(':close')) continue
      if (tag === 'input' || tag === 'textarea') {
        const value = child.value || child.getAttribute('value') || ''
        const placeholder = child.getAttribute('placeholder') || ''
        const label = child.getAttribute('aria-label') || child.getAttribute('title') || ''
        const kind = tag === 'textarea' ? 'textarea' : `input${child.getAttribute('type') ? `:${child.getAttribute('type')}` : ''}`
        const shown = [label, value || placeholder].filter(Boolean).join(': ')
        if (shown) emit(block, `[${kind}] ${shown}`)
        continue
      }
      if (tag === 'select') {
        const options = Array.from(child.options || [])
        const selected = options.find(option => option.selected) || options[0]
        if (selected) emit(block, `[select] ${collapse(selected.textContent)}`)
        continue
      }
      if (insideDialog) {
        // Nested role=dialog content is part of the surrounding dialog block.
        walk(child, block, true)
        continue
      }
      if (isDialogElement(child)) {
        if (blocks.length >= MAX_BLOCKS) continue
        const titled = child.querySelector?.('h1,h2,h3,h4,h5,h6')?.textContent || ''
        const dialog = { kind: 'dialog', title: collapse(titled || child.getAttribute('aria-label') || child.getAttribute('title') || ''), lines: [] }
        blocks.push(dialog)
        const content = child.getAttribute('data-mcl-dialog') === 'true'
          ? (child.querySelector?.('[data-mcl-dialog-content]') || child.querySelector?.('[role="dialog"]') || child)
          : child
        walk(content, dialog, true)
        continue
      }
      if (/^h[1-6]$/.test(tag)) {
        const nested = []
        const grab = node => {
          if (node.nodeType === 3) nested.push(collapse(node.nodeValue))
          for (const grand of Array.from(node.childNodes || [])) grab(grand)
        }
        grab(child)
        const text = collapse(nested.filter(Boolean).join(' '))
        if (text && block.lines.length < MAX_LINES) block.lines.push(`${tag} ${text}`)
        continue
      }
      // A chart container is painted on canvas by ECharts; its text projection
      // comes from the virtual tree (collectCharts), not from this empty div.
      if (child.getAttribute('data-mcl-chart') === 'true') continue
      walk(child, block)
    }
  }
  walk(root, body)
  return blocks
}

function chartScalar(value) {
  if (value === null || value === undefined) return ''
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  if (typeof value === 'string') return value
  return ''
}

/**
 * Describe one chart as plain text: title, type, labels and values. Handles
 * the contracts the renderer accepts: a bare numeric list, `[{name, value}]`
 * rows, a `{categories, series}` object and a native ECharts option with
 * `series[].data`. Returns `null` for a shape it cannot read so the caller
 * can say so instead of printing an empty chart.
 */
export function describeChart(spec) {
  const type = asText(spec?.type) || 'chart'
  const title = collapse(spec?.title || '')
  const lines = [`[${type} chart]${title ? ` ${title}` : ''}`]
  const data = spec?.data
  const pushRow = (label, values) => {
    const text = (Array.isArray(values) ? values : [values]).map(chartScalar).filter(Boolean).join(', ')
    if (text) lines.push(`  ${label ? `${label}: ` : ''}${text}`)
  }
  const pointValue = point => (point && typeof point === 'object' ? (point.value ?? point.y ?? point.count ?? point.amount) : point)
  if (Array.isArray(data)) {
    if (data.length === 0) return lines
    if (data.every(item => typeof item === 'number')) {
      lines.push(`  ${data.join(', ')}`)
      return lines
    }
    let readable = 0
    for (const item of data) {
      if (item && typeof item === 'object') {
        const label = collapse(item.name ?? item.label ?? item.x ?? item.category ?? '')
        const value = chartScalar(pointValue(item))
        if (label || value !== '') {
          lines.push(`  ${label}${label && value !== '' ? ': ' : ''}${value}`)
          readable += 1
        }
      } else if (typeof item === 'string' || typeof item === 'number') {
        lines.push(`  ${item}`)
        readable += 1
      }
    }
    return readable > 0 ? lines : null
  }
  if (data && typeof data === 'object') {
    // ECharts-native option: {xAxis: [{data: [...]}], series: [{name, data: [...]}]}.
    if (Array.isArray(data.series) && data.series.some(series => series && typeof series === 'object' && Array.isArray(series.data))) {
      const axis = Array.isArray(data.xAxis) && data.xAxis[0]?.data
      if (Array.isArray(axis)) lines.push(`  x: ${axis.map(chartScalar).join(', ')}`)
      for (const series of data.series) {
        const name = collapse(series?.name ?? '')
        const points = Array.isArray(series?.data) ? series.data : []
        pushRow(name, points.map(point => chartScalar(pointValue(point))).filter(value => value !== ''))
      }
      return lines.length > 1 ? lines : null
    }
    // Renderer contract: {labels: [...], series: number[]} or {labels, series: [{name, values}]}.
    const labels = Array.isArray(data.labels) ? data.labels.map(item => chartScalar(item)) : []
    const names = Array.isArray(data.labels) ? [] : (Array.isArray(data.categories) ? data.categories.map(item => chartScalar(pointValue(item))) : [])
    if (labels.length > 0) lines.push(`  labels: ${labels.join(', ')}`)
    if (names.length > 0) lines.push(`  categories: ${names.join(', ')}`)
    if (Array.isArray(data.series)) {
      if (data.series.every(item => typeof item === 'number')) {
        const axis = labels.length === data.series.length ? labels : names
        pushRow(axis.length === data.series.length ? 'values' : 'series', data.series)
      } else {
        for (const series of data.series) {
          if (series && typeof series === 'object') pushRow(collapse(series.name ?? ''), Array.isArray(series.values) ? series.values : [])
        }
      }
    }
    return lines.length > 1 ? lines : null
  }
  return null
}

function collectCharts(tree) {
  const charts = []
  const visit = node => {
    if (!node || typeof node !== 'object') return
    if (node.chartSpec) charts.push(node.chartSpec)
    if (Array.isArray(node.children)) node.children.forEach(visit)
  }
  visit(tree)
  return charts
}

/**
 * Mount the page artifact under jsdom and return a plain-text view. `dispatch`
 * sends one method invocation to the cloud runtime and resolves to the
 * sidebar-bridge shape: `{ isSuccess, returnData, statePatch, stateRemovedKeys }`;
 * its `state` argument is the current state shadow, which this function keeps
 * in sync with every response the page triggers (init and follow-ups).
 *
 * Never throws: a missing runtime, a renderer error or a failed `init` is
 * reported in the returned object.
 */
export async function renderPlainView({ spaceId, route, artifact, dispatch, diagnostics: layerDiagnostics = [], sdkDir = '' }) {
  let runtime
  try {
    // MCL_SDK_DIR remains the explicit process-level override used by tests
    // and CLI setups; the plugin config supplies the same path from DSH.
    runtime = await loadRuntime(envPath('MCL_SDK_DIR') || cleanSdkDir(sdkDir))
  } catch (error) {
    return { available: false, reason: String(error?.message || error).slice(0, 400) }
  }
  const { JSDOM, BrowserRenderSDK } = runtime
  let dom = null
  let sdk = null
  try {
    dom = new JSDOM('<!DOCTYPE html><html><body></body></html>', { url: 'http://localhost/' })
    const window = dom.window
    // Renderers (ECharts, component behaviours) expect a few window APIs jsdom
    // does not provide. Give the throwaway window inert stand-ins so they do
    // not throw; the plain view never paints, so no frame is ever requested.
    const windowStubs = {
      requestAnimationFrame: () => 0,
      cancelAnimationFrame: () => {},
      ResizeObserver: class { observe() {} unobserve() {} disconnect() {} },
      matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }),
    }
    for (const [key, value] of Object.entries(windowStubs)) {
      if (typeof window[key] !== 'function') {
        try { Object.defineProperty(window, key, { value, configurable: true, writable: true }) } catch {}
      }
    }
    // DOM code creates nodes with the jsdom document, then tests them with the
    // bare `Node` global; jsdom only exposes it on the window.
    if (typeof globalThis.Node === 'undefined') {
      try { Object.defineProperty(globalThis, 'Node', { value: window.Node, configurable: true, writable: true }) } catch {}
    }
    if (typeof globalThis.window === 'undefined') {
      try { Object.defineProperty(globalThis, 'window', { value: window, configurable: true, writable: true }) } catch {}
    }
    for (const key of ['HTMLElement', 'HTMLInputElement', 'HTMLSelectElement', 'HTMLTextAreaElement', 'Event', 'CustomEvent']) {
      if (typeof globalThis[key] === 'undefined') {
        try { Object.defineProperty(globalThis, key, { value: window[key], configurable: true, writable: true }) } catch {}
      }
    }
    const container = window.document.createElement('div')
    window.document.body.appendChild(container)
    const settings = isObject(artifact?.runtime) ? artifact.runtime : {}
    const dataVersion = Number(artifact?.data_version ?? 0)
    const scriptMethods = new Set(
      Array.isArray(artifact?.script_methods)
        ? artifact.script_methods.filter(item => typeof item === 'string')
        : [],
    )
    let state = isObject(artifact?.initial_state) ? { ...artifact.initial_state } : {}
    const invocations = []
    let lastVirtualTree = null
    const call = async (request) => {
      const rawName = String(request?.methodName || '').trim()
      if (!rawName) {
        return {
          isSuccess: false,
          structuredError: { code: 'METHOD_NOT_FOUND', message: 'No method name was supplied.' },
          fallbackActionList: [],
        }
      }
      const stripped = rawName.replace(/^(?:self|mcs)\./, '')
      const isPageMethod = scriptMethods.has(stripped) || stripped === 'init'
      const method = isPageMethod ? `self.${stripped}` : rawName
      const args = isObject(request?.inputParameters) ? request.inputParameters : {}
      const response = await dispatch({ method, args, route, state: { ...state } })
      invocations.push({ method, args })
      if (!response?.isSuccess) return response
      const patch = isObject(response.statePatch) ? response.statePatch : {}
      const removed = Array.isArray(response.stateRemovedKeys) ? response.stateRemovedKeys : []
      state = { ...state, ...patch }
      for (const key of removed) delete state[key]
      return response
    }
    sdk = new BrowserRenderSDK({
      spaceId,
      contractVersion: settings.contract_version || artifact?.contract_version || '2.0.0',
      compatibilityProfileName: 'mesocosm-web',
      eventDispatch: settings.event_dispatch === 'nearest' ? 'nearest' : 'bubble',
      enableLocalExpressionEvaluation: true,
      enableFallbackSnapshot: true,
      viewIdentityKeys: ['view_mode'],
      enableStatePatches: true,
      autoSkeleton: false,
      initialDataVersion: dataVersion,
      initialRoutePath: route,
      initialRouteQuery: {},
      renderAdapterType: 'dom',
      serviceBridgeAdapter: { call },
    })
    const loaded = await sdk.loadSource({
      mclSourceText: JSON.stringify(artifact?.ir ?? {}),
      initialStateData: state,
      pageNamespace: artifact?.page_namespace,
      // Plain view: no compiled page stylesheet reaches the DOM at all.
      styleText: '',
      pollManifests: [],
      serverDataKeys: [],
      initialDataVersion: dataVersion,
      flowIrVersion: artifact?.flow_ir_version,
      localMethods: artifact?.local_methods,
      stateOwnership: artifact?.state_ownership,
    })
    const loadDiagnostics = Array.isArray(loaded?.diagnostics) ? loaded.diagnostics : []
    if (loaded?._status === 'Error') {
      return {
        available: false,
        reason: 'the renderer could not build a view from the page artifact',
        diagnostics: loadDiagnostics,
      }
    }
    await sdk.mountToContainer(container)
    let initError
    try {
      const result = await sdk.triggerAction({ componentId: '__page_init__', eventName: 'init' })
      if (result && result._error) {
        initError = { code: String(result._error.code || 'RUNTIME_ERROR'), message: String(result._error.message || '') }
      }
    } catch (error) {
      initError = { code: 'RUNTIME_ERROR', message: String(error?.message || error) }
    }
    if (initError?.code === 'METHOD_NOT_FOUND') initError = undefined
    try { sdk.flushRenderNow() } catch {}
    lastVirtualTree = sdk.currentVirtualTree || null
    const blocks = projectDom(container)
    const charts = collectCharts(lastVirtualTree)
    if (charts.length > 0) {
      const body = blocks[0]
      for (const chart of charts) {
        const described = describeChart(chart)
        if (described) body.lines.push(...described)
        else body.lines.push(`[${asText(chart?.type) || 'chart'} chart]${chart?.title ? ` ${collapse(chart.title)}` : ''} (data shape not readable as text)`)
      }
    }
    const visibleBlocks = blocks.filter(block => block.lines.length > 0)
    let totalChars = 0
    const clipped = []
    for (const block of visibleBlocks) {
      const lines = []
      for (const line of block.lines) {
        if (totalChars >= MAX_TEXT_CHARS) break
        totalChars += line.length
        lines.push(line)
      }
      if (lines.length > 0) clipped.push({ ...block, lines })
    }
    const text = clipped
      .map(block => (block.kind === 'body' ? '' : `## ${block.title || block.kind}\n`) + block.lines.join('\n'))
      .join('\n\n')
    const diagnostics = typeof sdk.getRendererDiagnostics === 'function' ? sdk.getRendererDiagnostics() : []
    return {
      available: true,
      plain: true,
      route,
      title: asText(artifact?.title),
      source_path: asText(artifact?.source_path),
      blockCount: clipped.length,
      lineCount: clipped.reduce((total, block) => total + block.lines.length, 0),
      truncated: totalChars >= MAX_TEXT_CHARS,
      blocks: clipped,
      text,
      invoked: invocations.map(item => item.method),
      initError: initError || undefined,
      diagnostics: [
        ...(Array.isArray(layerDiagnostics) ? layerDiagnostics : []),
        ...(Array.isArray(diagnostics) ? diagnostics : []),
      ].slice(0, 50),
      hint: 'Rendered from the page artifact with the MCL renderer and page init, then reduced to text: layout, styles, classes and colours are omitted by design. This is a snapshot, not a live page.',
    }
  } catch (error) {
    return { available: false, reason: `plain rendering failed: ${String(error?.message || error).slice(0, 400)}` }
  } finally {
    try { sdk?.destroy?.() } catch {}
    try { dom?.window?.close?.() } catch {}
  }
}
