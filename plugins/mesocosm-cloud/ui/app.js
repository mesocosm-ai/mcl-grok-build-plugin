/* Mesocosm Space MCP App.  No token, no network request: all data arrives from
 * the host through the official @modelcontextprotocol/ext-apps bridge, and all
 * actions go back through tools/call or ui/open-link.
 *
 * Two servers serve this document: the hosted gateway (`mcl_inspect_space` /
 * `mcl_invoke_space`) and the Grok Build plugin's bundled stdio server
 * (`cloud_space_inspect` / `cloud_space_invoke`). `TOOL` picks the names and
 * `requestFor()` maps one neutral request onto each server's arguments, so the
 * card code below stays server-agnostic.
 */
(function () {
  'use strict'

  var WEB_ORIGIN = __MESOCOSM_WEB_ORIGIN__
  var McpApps = window.McpApps || {}
  var AppClass = McpApps.App
  var PostMessageTransport = McpApps.PostMessageTransport

  var TOOL = {
    inspect: 'mcl_inspect_space',
    invoke: 'mcl_invoke_space',
  }

  function selectToolNames(projection) {
    if (projection && projection.tool === 'cloud_space_inspect') {
      TOOL.inspect = 'cloud_space_inspect'
      TOOL.invoke = 'cloud_space_invoke'
      return
    }
    if (projection && projection.tool === 'cloud_space_invoke') {
      TOOL.inspect = 'cloud_space_inspect'
      TOOL.invoke = 'cloud_space_invoke'
    }
  }

  function isPluginServer() {
    return TOOL.inspect === 'cloud_space_inspect'
  }

  /* One neutral request → the arguments of the server in use. */
  function inspectArguments(request) {
    if (isPluginServer()) {
      var args = { targets: request.targets, mode: request.mode || 'ACCESS' }
      if (request.space) args.space = request.space
      if (request.route) args.route = request.route
      if (request.dataOptions && request.dataOptions.query) args.dataQuery = request.dataOptions.query
      return args
    }
    var gatewayArgs = { targets: request.targets, mode: request.mode || 'ACCESS' }
    if (request.route) gatewayArgs.route = request.route
    if (request.dataOptions) gatewayArgs.dataOptions = request.dataOptions
    return gatewayArgs
  }

  function invokeArguments(request) {
    if (isPluginServer()) {
      var args = {
        method: request.methodOrEvent,
        args: request.args || {},
        kind: request.type === 'CALL_MCL_SCRIPT' ? 'page' : 'mcs',
      }
      if (request.space) args.space = request.space
      if (request.route) args.route = request.route
      if (request.idempotency_key) args.idempotencyKey = request.idempotency_key
      return args
    }
    return request
  }

  var TEXT = {
    zh: {
      appName: 'Mesocosm Space',
      cloudSpace: '云端 Space',
      open: '在 Mesocosm 打开',
      fullscreen: '全屏',
      exitFull: '退出全屏',
      connectFailed: '无法连接宿主界面',
      connectHint: '宿主未完成 MCP Apps 握手。可继续使用文本工具结果，或在 Mesocosm 中打开该 Space。',
      loading: '正在读取 Space…',
      waiting: '等待宿主发送工具结果…',
      overview: '概览',
      back: '返回',
      refresh: '刷新',
      retry: '重试',
      confirm: '确认',
      cancel: '取消',
      call: '调用',
      calling: '调用中…',
      headerSummary: '当前授权范围内的 Space 状态与可调用方法。',
      pages: '页面',
      methods: '可用方法',
      dataRoots: '数据根',
      collections: '集合',
      snapshot: '快照',
      authWritable: '可写',
      authReadonly: '只读',
      authFlow: '允许临时 flow',
      authExpires: '登录有效期至',
      authManage: 'Mesocosm 账号',
      account: '账号',
      role: '角色',
      signInAction: '登录 Mesocosm 账号',
      signInTitle: '在浏览器登录 Mesocosm',
      signInBody: '点击下面的按钮打开浏览器，用你的 Mesocosm 账号登录并授权；授权完成后回到这里点「刷新」。',
      signInBrowser: '打开浏览器登录',
      signInNote: '凭据只保存在本机（macOS 钥匙串或 0600 文件），不会写进插件、工具结果或这个卡片。',
      openAccount: '打开 Mesocosm 账号页',
      serviceMethods: 'MCS 服务方法',
      pageMethods: '页面脚本',
      noMethods: '当前授权没有可调用方法。',
      methodNeedsArgs: '此方法不需要参数。',
      methodAccess: '权限',
      methodRoute: '页面',
      writeWarning: '此操作会修改 Space 数据、文件或状态。确认后才会执行。',
      writeAck: '我已了解，确认执行写入',
      required: '必填',
      optional: '可选',
      invalidJson: '请输入合法的 JSON',
      invalidNumber: '请输入数字',
      missing: '请填写必填项',
      recentData: '最近数据',
      recentRecords: '最近记录',
      noData: '当前没有可预览的业务数据。',
      loadRecords: '加载最近 5 条',
      loadingRecords: '加载中…',
      viewRecords: '查看记录',
      recordsEmpty: '没有记录。',
      recordDetail: '记录详情',
      queryFailed: '读取数据失败',
      success: '调用成功',
      completed: '已完成',
      compileDone: '校验完成',
      diagnostics: '诊断结果',
      resultData: '返回数据',
      statePatch: '页面状态更新',
      dataPatch: '数据更新',
      diagnosticsCount: '诊断',
      copyLink: '复制链接',
      copied: '已复制',
      copyFailed: '复制失败，请手动选择链接',
      linkReady: '链接：',
      confirmTitle: '确认执行写入',
      confirmBody: '即将调用方法「{method}」。此操作会修改 Space，执行后不能自动撤销。',
      confirmArgs: '参数',
      confirmAction: '确认写入',
      grantRevoked: '授权已被撤销',
      grantRevokedAction: '重新连接 Space',
      authRequired: '需要重新授权',
      methodDenied: '当前授权不允许此操作',
      quota: '额度或订阅不足',
      quotaAction: '查看套餐',
      rate: '请求过于频繁，请稍后重试',
      queue: '执行队列繁忙，请稍后重试',
      timeout: '执行超时',
      timeoutWrite: '写操作可能已经生效，重试前请先确认结果。',
      frozen: 'Space 当前已冻结',
      conflict: '数据已更新，请刷新后重试',
      genericError: '操作失败',
      errorCode: '错误码',
      requestId: '请求 ID',
      errorDetail: '详情',
      retryAction: '重试',
      noRetryWrite: '写操作不会自动重试。',
      showDetail: '查看详情',
      hideDetail: '收起详情',
      idempotentReplay: '这次调用命中了幂等重放，结果与之前一致。',
      redacted: '结果包含敏感内容，展示已被隐藏。',
      footer: '账号、角色与额度由 Mesocosm 管理；卡片不持有 access token。',
      toolMissing: '宿主没有提供工具结果。',
      inspectForMethods: '查看 Space 概览',
      noUi: '宿主不支持 MCP Apps 界面时，同一批工具仍以文本结果工作。',
      queuedHint: '队列等待：{ms} 毫秒 · 队列档位：{tier}',
      openGrant: '打开授权页',
      openConnect: '打开接入页',
      openBilling: '打开套餐页',
      openSpace: '打开 Space 页面',
      genericRetry: '这是只读操作，可以重试。',
      fieldString: '文本',
      fieldNumber: '数字',
      fieldBoolean: '布尔值',
      fieldJson: 'JSON',
      fieldEnum: '枚举',
      noArgs: '（无参数）',
      noteExistingAuth: '账号状态来自本机的 Mesocosm 登录。',
      grantMethodCount: '已授权方法',
      methodName: '方法',
      invoked: '已调用 {method}',
      inspectAgain: '重新读取概览',
      diagnosticsOk: '没有诊断信息。',
      askInChat: '在对话中继续',
      askSent: '已发送到对话。',
      askFailed: '宿主没有接受这条消息。',
      askMessage: '请解释 Mesocosm Space 中刚才这个操作的结果，以及下一步可以做什么。',
      panelLoading: '正在读取 Cloud Space…',
      panelSignInTitle: '登录 Mesocosm',
      panelSignInNoUrl: '未取得浏览器授权链接。请重试，或在终端运行 mesocosm-cloud login。',
      panelSpacesTitle: 'Cloud Space',
      panelNoSpaces: '这个账号还没有可访问的 Cloud Space。',
      panelAllSpaces: '所有 Space',
      panelQuota: '配额',
      panelOpenSpace: '打开 Space',
      panelStateFailed: '读取 Cloud Space 状态失败',
      panelOpenFailed: '打开 Space 失败',
      panelSpace: 'Space',
    },
    en: {
      appName: 'Mesocosm Space',
      cloudSpace: 'Cloud Space',
      open: 'Open in Mesocosm',
      fullscreen: 'Full screen',
      exitFull: 'Exit full screen',
      connectFailed: 'Could not connect the host interface',
      connectHint: 'The host did not finish the MCP Apps handshake. Text tool results still work, and the Space can be opened in Mesocosm.',
      loading: 'Reading the Space…',
      waiting: 'Waiting for the host to deliver the tool result…',
      overview: 'Overview',
      back: 'Back',
      refresh: 'Refresh',
      retry: 'Retry',
      confirm: 'Confirm',
      cancel: 'Cancel',
      call: 'Call',
      calling: 'Calling…',
      headerSummary: 'Space status and callable methods within the current grant.',
      pages: 'Pages',
      methods: 'Methods',
      dataRoots: 'Data roots',
      collections: 'Collections',
      snapshot: 'Snapshot',
      authWritable: 'Writable',
      authReadonly: 'Read only',
      authFlow: 'Temporary flow allowed',
      authExpires: 'Signed in until',
      authManage: 'Mesocosm account',
      account: 'Account',
      role: 'Role',
      signInAction: 'Sign in to Mesocosm',
      signInTitle: 'Sign in to Mesocosm in your browser',
      signInBody: 'Open the browser with the button below, sign in with your Mesocosm account and approve; come back and press Refresh when it is done.',
      signInBrowser: 'Open the browser to sign in',
      signInNote: 'Credentials stay on this machine (macOS Keychain or a 0600 file) and are never written into the plugin, tool results or this card.',
      openAccount: 'Open the Mesocosm account page',
      serviceMethods: 'MCS service methods',
      pageMethods: 'Page scripts',
      noMethods: 'No methods are callable under this grant.',
      methodNeedsArgs: 'This method takes no arguments.',
      methodAccess: 'Access',
      methodRoute: 'Page',
      writeWarning: 'This action changes Space data, files, or state. It runs only after you confirm.',
      writeAck: 'I understand and confirm this write',
      required: 'required',
      optional: 'optional',
      invalidJson: 'Enter valid JSON',
      invalidNumber: 'Enter a number',
      missing: 'Fill in the required fields',
      recentData: 'Recent data',
      recentRecords: 'Recent records',
      noData: 'There is no business data to preview.',
      loadRecords: 'Load the latest 5',
      loadingRecords: 'Loading…',
      viewRecords: 'View records',
      recordsEmpty: 'No records.',
      recordDetail: 'Record detail',
      queryFailed: 'Could not read the data',
      success: 'Call succeeded',
      completed: 'Completed',
      compileDone: 'Validation finished',
      diagnostics: 'Diagnostics',
      resultData: 'Return data',
      statePatch: 'Page state update',
      dataPatch: 'Data update',
      diagnosticsCount: 'Diagnostics',
      copyLink: 'Copy link',
      copied: 'Copied',
      copyFailed: 'Copy failed; select the link manually',
      linkReady: 'Link: ',
      confirmTitle: 'Confirm write',
      confirmBody: 'About to call “{method}”. This changes the Space and cannot be undone automatically.',
      confirmArgs: 'Arguments',
      confirmAction: 'Confirm write',
      grantRevoked: 'The grant was revoked',
      grantRevokedAction: 'Reconnect the Space',
      authRequired: 'Authorization required again',
      methodDenied: 'This grant does not allow the action',
      quota: 'Quota or subscription is exhausted',
      quotaAction: 'View plans',
      rate: 'Too many requests; try again shortly',
      queue: 'The execution queue is busy; try again shortly',
      timeout: 'Execution timed out',
      timeoutWrite: 'The write may already have taken effect. Check the result before retrying.',
      frozen: 'The Space is frozen',
      conflict: 'Data changed; refresh and try again',
      genericError: 'The operation failed',
      errorCode: 'Error code',
      requestId: 'Request ID',
      errorDetail: 'Details',
      retryAction: 'Retry',
      noRetryWrite: 'Writes are never retried automatically.',
      showDetail: 'Show details',
      hideDetail: 'Hide details',
      idempotentReplay: 'This call matched an idempotent replay; the result is unchanged.',
      redacted: 'The result contains sensitive data and was withheld.',
      footer: 'Account, role and quota are managed by Mesocosm; this card holds no access token.',
      toolMissing: 'The host did not provide a tool result.',
      inspectForMethods: 'View the Space overview',
      noUi: 'When a host does not render MCP Apps, the same tools still work as text results.',
      queuedHint: 'Queue wait: {ms} ms · Queue tier: {tier}',
      openGrant: 'Open grants',
      openConnect: 'Open connection guide',
      openBilling: 'Open plans',
      openSpace: 'Open the Space page',
      genericRetry: 'This is a read-only action and can be retried.',
      fieldString: 'Text',
      fieldNumber: 'Number',
      fieldBoolean: 'Boolean',
      fieldJson: 'JSON',
      fieldEnum: 'Enum',
      noArgs: '(no arguments)',
      noteExistingAuth: 'The account state comes from the local Mesocosm sign-in.',
      grantMethodCount: 'Granted methods',
      methodName: 'Method',
      invoked: 'Called {method}',
      inspectAgain: 'Reload the overview',
      diagnosticsOk: 'No diagnostics.',
      askInChat: 'Continue in chat',
      askSent: 'Sent to the chat.',
      askFailed: 'The host did not accept the message.',
      askMessage: 'Explain the result of the last Mesocosm Space action and what I can do next.',
      panelLoading: 'Loading Cloud Spaces…',
      panelSignInTitle: 'Sign in to Mesocosm',
      panelSignInNoUrl: 'No browser sign-in link is available. Retry, or run mesocosm-cloud login in a terminal.',
      panelSpacesTitle: 'Cloud Space',
      panelNoSpaces: 'This account has no Cloud Spaces yet.',
      panelAllSpaces: 'All Spaces',
      panelQuota: 'Quota',
      panelOpenSpace: 'Open Space',
      panelStateFailed: 'Could not read the Cloud Space state.',
      panelOpenFailed: 'Could not open the Space.',
      panelSpace: 'Space',
    },
  }

  var ERROR_COPY = {
    GRANT_REVOKED: { key: 'grantRevoked', action: 'connect', tone: 'danger' },
    GRANT_REQUIRED: { key: 'grantRevoked', action: 'connect', tone: 'danger' },
    NOT_AUTHENTICATED: { key: 'authRequired', action: 'connect', tone: 'danger' },
    AUTH_REQUIRED: { key: 'authRequired', action: 'connect', tone: 'danger' },
    INVALID_TOKEN: { key: 'authRequired', action: 'connect', tone: 'danger' },
    '401': { key: 'authRequired', action: 'connect', tone: 'danger' },
    INSUFFICIENT_ROLE: { key: 'methodDenied', action: 'grants', tone: 'danger' },
    METHOD_NOT_ALLOWED: { key: 'methodDenied', action: 'grants', tone: 'danger' },
    FLOW_NOT_ALLOWED: { key: 'methodDenied', action: 'grants', tone: 'danger' },
    '403': { key: 'methodDenied', action: 'grants', tone: 'danger' },
    QUOTA_EXHAUSTED: { key: 'quota', action: 'billing', tone: 'warn' },
    PAYMENT_REQUIRED: { key: 'quota', action: 'billing', tone: 'warn' },
    '402': { key: 'quota', action: 'billing', tone: 'warn' },
    RATE_LIMITED: { key: 'rate', action: 'none', tone: 'warn' },
    '429': { key: 'rate', action: 'none', tone: 'warn' },
    QUEUE_FULL: { key: 'queue', action: 'none', tone: 'warn' },
    WORKER_TIMEOUT: { key: 'timeout', action: 'none', tone: 'warn' },
    WORKER_UNAVAILABLE: { key: 'timeout', action: 'none', tone: 'warn' },
    SPACE_FROZEN: { key: 'frozen', action: 'space', tone: 'danger' },
    SPACE_DELETED: { key: 'frozen', action: 'space', tone: 'danger' },
    CONFLICT: { key: 'conflict', action: 'none', tone: 'warn' },
    METHOD_NOT_FOUND: { key: 'genericError', action: 'none', tone: 'danger' },
    INVALID_REQUEST: { key: 'genericError', action: 'none', tone: 'danger' },
    COMPILE_FAILED: { key: 'genericError', action: 'none', tone: 'danger' },
  }

  var root = {
    main: document.getElementById('main'),
    live: document.getElementById('live'),
    spaceSub: document.getElementById('space-sub'),
    metaText: document.getElementById('meta-text'),
    authBadge: document.getElementById('auth-badge'),
    openBtn: document.getElementById('open-btn'),
    fullBtn: document.getElementById('fullscreen-btn'),
    footer: document.getElementById('footer-text'),
    modalRoot: document.getElementById('modal-root'),
  }

  var app = null
  var state = {
    connected: false,
    fatal: '',
    hostContext: {},
    hostCapabilities: {},
    toolName: '',
    toolArgs: {},
    result: null,
    envelope: null,
    error: null,
    view: 'loading',
    selectedMethod: null,
    selectedCollection: '',
    records: null,
    recordsError: null,
    recordsLoading: false,
    inflight: false,
    pendingKey: '',
    lastInvoke: null,
    nav: [],
    lang: 'en',
    theme: 'light',
    displayMode: 'inline',
    panel: {
      active: false,
      phase: 'idle',
      document: null,
      error: null,
      loading: false,
      selectedId: '',
    },
  }

  function t(key, vars) {
    var table = TEXT[state.lang] || TEXT.en
    var value = table[key] !== undefined ? table[key] : (TEXT.en[key] !== undefined ? TEXT.en[key] : key)
    if (vars) {
      Object.keys(vars).forEach(function (name) {
        value = value.replace('{' + name + '}', String(vars[name]))
      })
    }
    return value
  }

  function h(tag, attrs) {
    var node = document.createElement(tag)
    var options = attrs || {}
    Object.keys(options).forEach(function (key) {
      var value = options[key]
      if (value === undefined || value === null || value === false) return
      if (key === 'className') node.className = value
      else if (key === 'text') node.textContent = String(value)
      else if (key === 'dataset') {
        Object.keys(value).forEach(function (part) { node.dataset[part] = String(value[part]) })
      } else if (key === 'on') {
        Object.keys(value).forEach(function (event) { node.addEventListener(event, value[event]) })
      } else if (key === 'disabled') node.disabled = Boolean(value)
      else if (key === 'hidden') node.hidden = Boolean(value)
      else if (key === 'value') node.value = value
      else if (key === 'checked') node.checked = Boolean(value)
      else if (key === 'role' || key === 'tabIndex' || key === 'ariaLabel' || key === 'ariaLabelledby' || key === 'ariaModal' || key === 'title' || key === 'type' || key === 'name' || key === 'id' || key === 'for') {
        var attr = key === 'ariaLabel' ? 'aria-label'
          : key === 'ariaLabelledby' ? 'aria-labelledby'
            : key === 'ariaModal' ? 'aria-modal'
              : (key === 'tabIndex' ? 'tabindex' : key)
        node.setAttribute(attr, String(value))
      } else node.setAttribute(key, String(value))
    })
    for (var i = 2; i < arguments.length; i += 1) append(node, arguments[i])
    return node
  }

  function append(parent, child) {
    if (child === undefined || child === null || child === false) return
    if (Array.isArray(child)) {
      child.forEach(function (item) { append(parent, item) })
      return
    }
    if (child instanceof Node) parent.appendChild(child)
    else parent.appendChild(document.createTextNode(String(child)))
  }

  function clear(node) {
    while (node.firstChild) node.removeChild(node.firstChild)
  }

  function announce(message) {
    if (!root.live) return
    root.live.textContent = ''
    window.setTimeout(function () { root.live.textContent = String(message || '') }, 30)
  }

  function shortId(value) {
    var raw = String(value || '')
    if (raw.length <= 14) return raw
    return raw.slice(0, 8) + '…' + raw.slice(-4)
  }

  function truncate(value, limit) {
    var text = typeof value === 'string' ? value : JSON.stringify(value, null, 2)
    if (text === undefined) text = String(value)
    var max = limit || 4000
    return text.length > max ? text.slice(0, max) + '\n… (' + text.length + ' chars)' : text
  }

  function escapeHtmlFree(value) {
    if (value === null || value === undefined) return ''
    if (typeof value === 'string') return value
    return JSON.stringify(value, null, 2)
  }

  function jsString(value) {
    return JSON.stringify(value === undefined ? null : value, null, 2)
  }

  function makeTag(value, className) {
    return h('span', { className: className || 'pill', text: value })
  }

  function inferToolName(envelope) {
    if (state.toolName) return state.toolName
    if (envelope && envelope.tool) return envelope.tool
    if (isInspectEnvelope(envelope)) return 'mcl_inspect_space'
    if (envelope && envelope.diagnostics && (envelope.snapshotId || envelope.tasks)) return 'mcl_diagnostics'
    if (state.toolArgs && (state.toolArgs.language || state.toolArgs.path)) return 'mcl_compile'
    if (state.toolArgs && (state.toolArgs.method || state.toolArgs.methodOrEvent || state.toolArgs.methodName)) return TOOL.invoke
    return ''
  }

  function isInspectEnvelope(envelope) {
    var data = envelope && envelope.returnData
    return !!(data && Array.isArray(data.targets) && data.result && typeof data.result === 'object')
  }

  /* --- plugin payload adapter -------------------------------------------
   * Grok Build hands the view the parsed tool result; whether `_meta` survives
   * that hop depends on the host build. This adapter turns the plugin's own
   * `cloud_space_inspect` / `cloud_space_invoke` payload into the shape the
   * card renders, so the card works with or without `_meta.mesocosmUi`.
   */
  function nameMap(names) {
    var out = {}
    if (!Array.isArray(names)) return out
    for (var i = 0; i < names.length; i += 1) {
      var item = names[i]
      if (typeof item === 'string' && item) out[item] = {}
      else if (item && typeof item === 'object' && typeof item.name === 'string' && item.name) out[item.name] = item
    }
    return out
  }

  function adaptPluginPayload(payload) {
    if (!payload || typeof payload !== 'object') return null
    if (typeof payload.ok !== 'boolean') return null
    if (!payload.space || typeof payload.space !== 'object' || typeof payload.space.id !== 'string') return null
    var isInspect = Array.isArray(payload.targets) && payload.result && typeof payload.result === 'object'
    var isInvoke = typeof payload.method === 'string'
    if (!isInspect && !isInvoke) return null

    var envelope = {
      ok: payload.ok !== false,
      tool: isInspect ? 'cloud_space_inspect' : 'cloud_space_invoke',
      space_id: payload.space.id,
    }
    if (payload.ok === false) {
      envelope.error = payload.error
      envelope.hint = payload.hint
      return envelope
    }
    if (isInspect) {
      var source = payload.result
      var result = {}
      if (source.mcl && typeof source.mcl === 'object') {
        result.mcl = {
          entry: source.mcl.entry || '/',
          pages: Array.isArray(source.mcl.pages) ? source.mcl.pages : [],
          page_methods: Array.isArray(source.mcl.page_methods) ? source.mcl.page_methods : [],
          runtime_snapshot_id: source.mcl.runtime_snapshot_id || '',
        }
      }
      if (source.mcs && typeof source.mcs === 'object') {
        result.mcs = {
          methods: Array.isArray(source.mcs.methods) ? source.mcs.methods : [],
          runtime_snapshot_id: source.mcs.runtime_snapshot_id || '',
        }
      }
      if (source.data && typeof source.data === 'object') {
        result.data = {
          schema: {
            collections: nameMap(source.data.collections),
            roots: nameMap(source.data.roots),
          },
          data_version: Number(source.data.data_version) || 0,
        }
        if (source.data.query !== undefined) {
          var query = source.data.query
          result.data.values = query && Array.isArray(query.items) ? Object.assign({ rows: query.items }, query) : query
        }
      }
      envelope.returnData = { targets: payload.targets, space_id: payload.space.id, result: result }
      envelope.diagnostics = Array.isArray(payload.diagnostics) ? payload.diagnostics : []
      envelope.treeEtag = payload.treeEtag || ''
      return envelope
    }
    envelope.returnData = payload.returnData === undefined ? null : payload.returnData
    envelope.statePatch = payload.statePatch && typeof payload.statePatch === 'object' ? payload.statePatch : {}
    envelope.dataPatch = payload.dataPatch && typeof payload.dataPatch === 'object' ? payload.dataPatch : {}
    envelope.idempotentReplay = payload.idempotentReplay === true
    envelope.queue_wait_ms = payload.queueWaitMs
    envelope.queue_tier = payload.queueTier || ''
    envelope.diagnostics = []
    return envelope
  }

  function parseEnvelope(result) {
    if (!result || typeof result !== 'object') return null
    var meta = result._meta
    if (meta && typeof meta === 'object' && meta.mesocosmUi && typeof meta.mesocosmUi === 'object') {
      selectToolNames(meta.mesocosmUi)
      return meta.mesocosmUi
    }
    if (result.structuredContent && typeof result.structuredContent === 'object') {
      var structured = adaptPluginPayload(result.structuredContent) || result.structuredContent
      selectToolNames(structured)
      return structured
    }
    var content = Array.isArray(result.content) ? result.content : []
    var text = ''
    for (var i = 0; i < content.length; i += 1) {
      if (content[i] && content[i].type === 'text' && typeof content[i].text === 'string') {
        text = content[i].text
        break
      }
    }
    if (!text) return result.isError ? { error: { code: 'HOST_ERROR', message: t('genericError') } } : null
    try {
      var parsed = JSON.parse(text)
      if (parsed && typeof parsed === 'object') {
        var adapted = adaptPluginPayload(parsed) || parsed
        selectToolNames(adapted)
        return adapted
      }
      return { content: text }
    } catch (err) {
      return { ok: !result.isError, content: text, error: result.isError ? 'HOST_ERROR' : '' }
    }
  }

  function normalizeError(envelope, result) {
    if (!envelope && !result) return null
    if (envelope && envelope.error) {
      var raw = envelope.error
      if (raw && typeof raw === 'object') {
        return {
          code: String(raw.code || 'ERROR'),
          message: String(raw.message || raw.error || t('genericError')),
          retryable: raw.retryable === true,
          actions: Array.isArray(raw.actions) ? raw.actions.slice() : [],
          requestId: String(raw.request_id || ''),
          details: raw.details && typeof raw.details === 'object' ? raw.details : {},
          retryAfter: raw.retry_after,
        }
      }
      return {
        code: String(raw),
        message: String(envelope.content || raw),
        retryable: false,
        actions: [],
        requestId: '',
        details: {},
      }
    }
    if (envelope && envelope.ok === false) {
      return {
        code: String(envelope.error || 'ERROR'),
        message: String(envelope.content || envelope.error || t('genericError')),
        retryable: false,
        actions: [],
        requestId: '',
        details: {},
      }
    }
    if (result && result.isError) {
      return { code: 'HOST_ERROR', message: t('genericError'), retryable: false, actions: [], requestId: '', details: {} }
    }
    return null
  }

  function errorFromThrown(error) {
    var parts = []
    var seen = []
    function collect(value, depth) {
      if (value === undefined || value === null || depth > 3) return
      if (typeof value === 'string') { parts.push(value); return }
      if (typeof value !== 'object') return
      if (seen.indexOf(value) !== -1) return
      seen.push(value)
      parts.push(value.code, value.message, value.error, value.reason, value.error_description)
      try { if (value.data !== undefined) parts.push(JSON.stringify(value.data)) } catch (ignored) {}
      try { if (value.body !== undefined) parts.push(JSON.stringify(value.body)) } catch (ignored) {}
      try { parts.push(JSON.stringify(value)) } catch (ignored) {}
      collect(value.cause, depth + 1)
      collect(value.data, depth + 1)
      collect(value.body, depth + 1)
      collect(value.detail, depth + 1)
    }
    collect(error, 0)
    var text = parts.filter(function (part) { return part !== undefined && part !== null && part !== '' }).join(' ')
    var upper = text.toUpperCase()
    var known = [
      'GRANT_REVOKED', 'GRANT_REQUIRED', 'NOT_AUTHENTICATED', 'AUTH_REQUIRED',
      'INVALID_TOKEN', 'METHOD_NOT_ALLOWED', 'INSUFFICIENT_ROLE', 'QUOTA_EXHAUSTED',
      'PAYMENT_REQUIRED', 'RATE_LIMITED', 'QUEUE_FULL', 'WORKER_TIMEOUT',
      'WORKER_UNAVAILABLE', 'SPACE_FROZEN', 'SPACE_DELETED', 'CONFLICT',
    ]
    for (var i = 0; i < known.length; i += 1) {
      if (upper.indexOf(known[i]) !== -1) {
        return {
          code: known[i],
          message: text || t('genericError'),
          retryable: ['RATE_LIMITED', 'QUEUE_FULL', 'WORKER_TIMEOUT', 'WORKER_UNAVAILABLE', 'CONFLICT'].indexOf(known[i]) !== -1,
          actions: [],
          details: {},
        }
      }
    }
    if (/\b401\b/.test(text)) return { code: '401', message: text, retryable: false, actions: [], details: {} }
    if (/\b403\b/.test(text)) return { code: '403', message: text, retryable: false, actions: [], details: {} }
    if (/\b402\b/.test(text)) return { code: '402', message: text, retryable: false, actions: [], details: {} }
    if (/\b429\b/.test(text)) return { code: '429', message: text, retryable: true, actions: [], details: {} }
    return { code: 'HOST_ERROR', message: text || t('genericError'), retryable: false, actions: [], details: {} }
  }

  function errorCopy(error) {
    if (!error) return { title: t('genericError'), detail: '', action: 'none' }
    var def = ERROR_COPY[error.code] || {}
    if (!def.key && error.retryable) def = { key: 'genericError', action: 'none', tone: 'warn' }
    var title = t(def.key || 'genericError')
    var detail = error.message || ''
    if (error.code === 'WORKER_TIMEOUT' && state.lastInvoke && state.lastInvoke.isWrite) {
      detail = t('timeoutWrite') + (detail ? ' ' + detail : '')
    }
    return { title: title, detail: detail, action: def.action || 'none', tone: def.tone || 'danger' }
  }

  function grantInfo() {
    var envelope = state.envelope
    if (envelope && envelope.grant && typeof envelope.grant === 'object') return envelope.grant
    return null
  }

  function inspectData() {
    var data = state.envelope && state.envelope.returnData
    if (!data || !data.result) return null
    return data.result
  }

  function spaceId() {
    var data = state.envelope && state.envelope.returnData
    if (data && data.space_id) return String(data.space_id)
    if (data && data.result && data.result.result && data.result.result.space_id) return String(data.result.result.space_id)
    return ''
  }

  function spaceUrl() {
    var id = spaceId()
    return WEB_ORIGIN + (id ? '/spaces/' + encodeURIComponent(id) : '/spaces')
  }

  function grantsUrl() { return WEB_ORIGIN + (isPluginServer() ? '/account' : '/grants') }
  function connectUrl() { return WEB_ORIGIN + '/agent-connect' }
  function billingUrl() { return WEB_ORIGIN + '/pricing' }

  function methods() {
    var result = inspectData()
    if (!result) return []
    var rows = []
    var service = result.mcs && Array.isArray(result.mcs.methods) ? result.mcs.methods : []
    service.forEach(function (item) {
      if (!item || !item.name) return
      rows.push({
        namespace: 'service',
        kindLabel: 'MCS',
        name: String(item.name),
        access: String(item.access || 'read'),
        description: String(item.description || ''),
        route: '/',
        key: String(item.key || item.name),
        input: item.input && typeof item.input === 'object' ? item.input : {},
        inputSchema: item.input_schema && typeof item.input_schema === 'object' ? item.input_schema : null,
      })
    })
    var pages = result.mcl && Array.isArray(result.mcl.page_methods) ? result.mcl.page_methods : []
    pages.forEach(function (item) {
      if (!item || !item.name) return
      rows.push({
        namespace: 'page',
        kindLabel: 'Page',
        name: String(item.name),
        access: String(item.access || 'read'),
        description: String(item.description || ''),
        route: String(item.route || '/'),
        key: String(item.key || item.name),
        input: item.input && typeof item.input === 'object' ? item.input : {},
        inputSchema: item.input_schema && typeof item.input_schema === 'object' ? item.input_schema : null,
      })
    })
    return rows
  }

  function diagnosticsCount() {
    var env = state.envelope
    if (!env || !Array.isArray(env.diagnostics)) return 0
    return env.diagnostics.length
  }

  function dataSummary() {
    var result = inspectData()
    var data = result && result.data
    if (!data) return null
    if (data.values) return { values: data.values }
    var schema = data.schema || {}
    var collections = schema.collections && typeof schema.collections === 'object' ? schema.collections : {}
    var roots = schema.roots && typeof schema.roots === 'object' ? schema.roots : {}
    return {
      collections: collections,
      roots: roots,
      collectionCount: Object.keys(collections).length,
      rootCount: Object.keys(roots).length,
    }
  }

  function renderValueCell(value) {
    if (value === null || value === undefined) return '—'
    if (typeof value === 'string') return value.length > 180 ? value.slice(0, 179) + '…' : value
    if (typeof value === 'number' || typeof value === 'boolean') return String(value)
    var text = JSON.stringify(value)
    if (text === undefined) return String(value)
    return text.length > 180 ? text.slice(0, 179) + '…' : text
  }

  function recordTable(rows, options) {
    var list = Array.isArray(rows) ? rows : []
    if (list.length === 0) return h('div', { className: 'empty', text: t('recordsEmpty') })
    var first = list[0]
    if (!first || typeof first !== 'object' || Array.isArray(first)) {
      return h('div', { className: 'code', text: jsString(list) })
    }
    var keys = Object.keys(first).filter(function (key) {
      if (options && options.hidePrivate && key.charAt(0) === '_') return false
      return true
    }).slice(0, 8)
    if (keys.length === 0) return h('div', { className: 'empty', text: jsString(first) })
    var head = h('tr', null, keys.map(function (key) { return h('th', { text: key }) }))
    var body = list.map(function (row) {
      return h('tr', null, keys.map(function (key) {
        return h('td', { text: renderValueCell(row && typeof row === 'object' ? row[key] : row) })
      }))
    })
    var table = h('table', null, h('thead', null, head), h('tbody', null, body))
    return h('div', { className: 'table-wrap' }, table)
  }

  function resultValueView(value) {
    if (value === null || value === undefined) {
      return h('div', { className: 'empty', text: t('noData') })
    }
    if (Array.isArray(value) && value.length > 0 && value[0] && typeof value[0] === 'object') {
      return recordTable(value, { hidePrivate: false })
    }
    return h('pre', { text: truncate(value, 20000) })
  }

  function simpleButton(label, onClick, options) {
    var opts = options || {}
    return h('button', {
      type: 'button',
      className: 'btn' + (opts.primary ? ' primary' : '') + (opts.danger ? ' danger' : ''),
      text: label,
      disabled: opts.disabled === true,
      on: { click: onClick },
    })
  }

  function topBarState() {
    var g = grantInfo()
    if (root.authBadge) {
      if (!g) {
        root.authBadge.hidden = true
      } else {
        root.authBadge.hidden = false
        var write = g.writable === true || (Array.isArray(g.scopes) && g.scopes.indexOf('space:write') !== -1)
        root.authBadge.className = 'badge ' + (write ? 'write' : 'read')
        root.authBadge.textContent = write ? t('authWritable') : t('authReadonly')
      }
    }
    if (root.metaText) {
      var parts = []
      if (state.toolName) parts.push(state.toolName)
      if (g && g.email) parts.push(g.email)
      if (g && g.expires_at) parts.push(t('authExpires') + ' ' + String(g.expires_at).slice(0, 16).replace('T', ' '))
      root.metaText.textContent = parts.join(' · ')
    }
    if (root.spaceSub) root.spaceSub.textContent = t('cloudSpace') + (spaceId() ? ' · ' + shortId(spaceId()) : '')
    if (root.openBtn) {
      root.openBtn.textContent = t('open')
      root.openBtn.setAttribute('aria-label', t('open'))
      root.openBtn.disabled = state.fatal !== ''
      // In the resident panel every view carries its own "Open in Mesocosm"
      // action; the inline card keeps its top-bar button.
      root.openBtn.hidden = state.panel.active
    }
    if (root.fullBtn) {
      var modes = Array.isArray(state.hostContext.availableDisplayModes) ? state.hostContext.availableDisplayModes : []
      // A host that declares display-mode support must also list fullscreen;
      // a host that omits the capability entirely may still only support inline.
      var caps = state.hostCapabilities || {}
      var display = caps.displayMode && typeof caps.displayMode === 'object' ? caps.displayMode : null
      var canFull = modes.indexOf('fullscreen') !== -1 && (display === null || display.fullscreen !== false)
      root.fullBtn.hidden = !canFull
      root.fullBtn.textContent = state.displayMode === 'fullscreen' ? '⤡' : '⤢'
      root.fullBtn.setAttribute('aria-label', state.displayMode === 'fullscreen' ? t('exitFull') : t('fullscreen'))
      root.fullBtn.title = state.displayMode === 'fullscreen' ? t('exitFull') : t('fullscreen')
    }
    if (root.footer) root.footer.textContent = t('footer')
  }

  function render() {
    topBarState()
    clear(root.main)
    if (state.panel.active) {
      renderPanel()
      return
    }
    if (state.fatal) {
      renderConnectFailure()
      return
    }
    if (!state.connected) {
      root.main.appendChild(h('div', { className: 'loading' }, h('div', { className: 'spinner' }), h('span', { text: t('loading') })))
      return
    }
    if (!state.result) {
      root.main.appendChild(h('div', { className: 'loading' }, h('div', { className: 'spinner' }), h('span', { text: t('waiting') })))
      return
    }
    if (state.error) {
      renderError()
      return
    }
    if (state.view === 'overview') renderOverview()
    else if (state.view === 'method') renderMethod()
    else if (state.view === 'records') renderRecords()
    else if (state.view === 'result') renderResult()
    else if (state.view === 'inspectLoading') {
      root.main.appendChild(h('div', { className: 'loading' }, h('div', { className: 'spinner' }), h('span', { text: t('loading') })))
    } else renderOverview()
  }

  function renderConnectFailure() {
    var card = h('div', { className: 'notice danger' },
      h('strong', { text: t('connectFailed') }),
      h('span', { text: state.fatal || t('connectHint') })
    )
    root.main.appendChild(card)
    root.main.appendChild(h('div', { className: 'actions' },
      simpleButton(t('overview') === 'Overview' ? 'Open in Mesocosm' : t('open'), function () { openExternal(spaceUrl()) }, { primary: true }),
      simpleButton(t('openConnect'), function () { openExternal(connectUrl()) })
    ))
    root.main.appendChild(h('p', { className: 'muted', text: t('connectHint') }))
  }

  function renderHeader() {
    var result = inspectData()
    var g = grantInfo()
    var data = dataSummary()
    var summary = t('headerSummary')
    if (result && g) {
      summary = t('noteExistingAuth')
    }
    var hero = h('div', { className: 'hero' },
      h('h1', { text: t('appName') }),
      h('p', { text: summary })
    )
    root.main.appendChild(hero)
    var statNodes = []
    if (result) {
      var pageCount = result.mcl && Array.isArray(result.mcl.pages) ? result.mcl.pages.length : 0
      var methodCount = methods().length
      var collCount = data && typeof data.collectionCount === 'number' ? data.collectionCount : 0
      var rootCount = data && typeof data.rootCount === 'number' ? data.rootCount : 0
      statNodes.push(h('div', { className: 'stat' }, h('span', { text: t('pages') }), h('strong', { text: pageCount })))
      statNodes.push(h('div', { className: 'stat' }, h('span', { text: t('methods') }), h('strong', { text: methodCount })))
      statNodes.push(h('div', { className: 'stat' }, h('span', { text: t('collections') }), h('strong', { text: collCount })))
      statNodes.push(h('div', { className: 'stat' }, h('span', { text: t('dataRoots') }), h('strong', { text: rootCount })))
      if (g && Array.isArray(g.methods)) {
        statNodes.push(h('div', { className: 'stat' }, h('span', { text: t('grantMethodCount') }), h('strong', { text: g.methods.length })))
      }
      if (g && g.expires_at) {
        statNodes.push(h('div', { className: 'stat' }, h('span', { text: t('authExpires') }), h('strong', { text: String(g.expires_at).slice(0, 10) })))
      }
      if (g && g.email) {
        statNodes.push(h('div', { className: 'stat' }, h('span', { text: t('account') }), h('strong', { text: g.email })))
      }
    }
    if (statNodes.length > 0) {
      root.main.appendChild(h('div', { className: 'stats' }, statNodes))
    }
    if (g) {
      var desc = []
      if (g.email) desc.push(t('account') + ': ' + g.email)
      if (Array.isArray(g.roles) && g.roles.length > 0) desc.push(t('role') + ': ' + g.roles.join(', '))
      if (Array.isArray(g.scopes) && g.scopes.length > 0 && g.scopes.join(',') !== 'account') desc.push('scopes: ' + g.scopes.join(', '))
      if (g.flow_allowed) desc.push(t('authFlow'))
      root.main.appendChild(h('div', { className: 'actions' },
        simpleButton(t('authManage'), function () { openExternal(grantsUrl()) }),
        simpleButton(t('refresh'), function () { inspectAgain() })
      ))
      if (desc.length > 0) root.main.appendChild(h('p', { className: 'muted', text: desc.join(' · ') }))
    } else {
      root.main.appendChild(h('div', { className: 'actions' }, simpleButton(t('refresh'), function () { inspectAgain() })))
    }
  }

  function diagnosticsBlock() {
    var env = state.envelope
    if (!env) return null
    var diags = Array.isArray(env.diagnostics) ? env.diagnostics : []
    if (diags.length === 0) return null
    return h('details', null,
      h('summary', { text: t('diagnosticsCount') + ' (' + diags.length + ')' }),
      h('pre', { text: truncate(diags, 10000) })
    )
  }

  function renderOverview() {
    renderHeader()
    var result = inspectData()
    if (!result) {
      // The host delivered a non-inspect result (an invoke or compile call).
      renderResult(true)
      return
    }

    var all = methods()
    var service = all.filter(function (m) { return m.namespace === 'service' })
    var pages = all.filter(function (m) { return m.namespace === 'page' })
    var methodsCard = h('div', { className: 'card' })
    methodsCard.appendChild(h('div', { className: 'card-head' },
      h('div', null, h('h2', { text: t('methods') }), h('p', { text: t('headerSummary') }))
    ))
    if (all.length === 0) {
      methodsCard.appendChild(h('div', { className: 'empty', text: t('noMethods') }))
    } else {
      if (service.length > 0) {
        methodsCard.appendChild(h('div', { className: 'section-title', text: t('serviceMethods') + ' · ' + service.length }))
        methodsCard.appendChild(h('div', { className: 'list' }, service.map(methodRow)))
      }
      if (pages.length > 0) {
        methodsCard.appendChild(h('div', { className: 'section-title', text: t('pageMethods') + ' · ' + pages.length }))
        methodsCard.appendChild(h('div', { className: 'list' }, pages.map(methodRow)))
      }
    }
    root.main.appendChild(methodsCard)

    var data = dataSummary()
    var dataCard = h('div', { className: 'card' })
    dataCard.appendChild(h('div', { className: 'card-head' },
      h('div', null, h('h2', { text: t('recentData') }), h('p', { text: t('recentRecords') }))
    ))
    if (!data) {
      dataCard.appendChild(h('div', { className: 'empty', text: t('noData') }))
    } else if (data.values) {
      renderDataValues(dataCard, data.values)
    } else {
      var collections = data.collections || {}
      var names = Object.keys(collections)
      var roots = data.roots || {}
      var rootNames = Object.keys(roots)
      if (names.length === 0 && rootNames.length === 0) {
        dataCard.appendChild(h('div', { className: 'empty', text: t('noData') }))
      }
      if (names.length > 0) {
        dataCard.appendChild(h('div', { className: 'section-title', text: t('collections') + ' · ' + names.length }))
        dataCard.appendChild(h('div', { className: 'list' }, names.map(function (name) {
          var info = collections[name] && typeof collections[name] === 'object' ? collections[name] : {}
          return h('button', {
            type: 'button',
            className: 'row',
            on: { click: function () { loadRecords('collection', name) } },
          },
            h('span', { className: 'row-main' },
              h('span', { className: 'row-title', text: name }),
              h('span', { className: 'row-desc', text: String(info.count === undefined ? '' : info.count + ' ' + t('recentRecords')) })
            ),
            h('span', { className: 'row-meta', text: t('viewRecords') + ' →' })
          )
        })))
      }
      if (rootNames.length > 0) {
        dataCard.appendChild(h('div', { className: 'section-title', text: t('dataRoots') + ' · ' + rootNames.length }))
        dataCard.appendChild(h('div', { className: 'list' }, rootNames.map(function (name) {
          return h('button', {
            type: 'button',
            className: 'row',
            on: { click: function () { loadRecords('root', name) } },
          },
            h('span', { className: 'row-main' },
              h('span', { className: 'row-title', text: name })
            ),
            h('span', { className: 'row-meta', text: t('viewRecords') + ' →' })
          )
        })))
      }
    }
    root.main.appendChild(dataCard)

    var diag = diagnosticsBlock()
    if (diag) root.main.appendChild(diag)

    var bottom = h('div', { className: 'actions' },
      simpleButton(t('open'), function () { openExternal(spaceUrl()) }, { primary: true }),
      simpleButton(t('authManage'), function () { openExternal(grantsUrl()) })
    )
    root.main.appendChild(bottom)
  }

  function methodRow(method) {
    return h('button', {
      type: 'button',
      className: 'row',
      on: { click: function () { openMethod(method) } },
    },
      h('span', { className: 'row-main' },
        h('span', { className: 'row-title' },
          method.name,
          h('span', { className: 'pill ' + (method.access === 'write' ? 'write' : 'read'), text: method.access === 'write' ? t('authWritable') : t('authReadonly') }),
          method.namespace === 'page' ? h('span', { className: 'pill read', text: method.route }) : null
        ),
        method.description ? h('span', { className: 'row-desc', text: method.description }) : null
      ),
      h('span', { className: 'row-meta', text: '›' })
    )
  }

  function renderDataValues(container, values) {
    if (values && typeof values === 'object') {
      if (Array.isArray(values.rows)) {
        container.appendChild(recordTable(values.rows, { hidePrivate: true }))
        return
      }
      if (values.record !== undefined) {
        container.appendChild(resultValueView(values.record))
        return
      }
      if (values.value !== undefined) {
        container.appendChild(resultValueView(values.value))
        return
      }
      if (typeof values.collection === 'string' || typeof values.root === 'string') {
        container.appendChild(h('div', { className: 'empty', text: t('recordsEmpty') }))
        return
      }
    }
    container.appendChild(resultValueView(values))
  }

  function renderMethod() {
    var method = state.selectedMethod
    if (!method) { state.view = 'overview'; render(); return }
    var top = h('div', { className: 'actions' },
      simpleButton('← ' + t('back'), function () { goBack() })
    )
    root.main.appendChild(top)
    var card = h('div', { className: 'card' })
    card.appendChild(h('div', { className: 'card-head' },
      h('div', null,
        h('h2', { text: method.name }),
        h('p', { text: method.description || method.key })
      ),
      h('span', { className: 'pill ' + (method.access === 'write' ? 'write' : 'read'), text: method.access === 'write' ? t('authWritable') : t('authReadonly') })
    ))
    if (method.access === 'write') {
      card.appendChild(h('div', { className: 'notice warn', text: t('writeWarning') }))
    }
    var fields = methodFields(method)
    if (fields.length === 0) {
      card.appendChild(h('p', { className: 'muted', text: t('methodNeedsArgs') }))
    }
    var fieldNodes = []
    fields.forEach(function (field) { fieldNodes.push(renderField(field)) })
    var form = h('div', { className: 'fields' }, fieldNodes)
    card.appendChild(form)
    var errorNode = h('div', { className: 'notice danger', hidden: true })
    var ackWrap = null
    var ack = null
    if (method.access === 'write') {
      ack = h('input', { type: 'checkbox', id: 'write-ack' })
      ackWrap = h('div', { className: 'field check' },
        ack,
        h('label', { for: 'write-ack', text: t('writeAck') })
      )
      card.appendChild(ackWrap)
    }
    var submit = h('button', { type: 'button', className: 'btn primary', text: t('call'), on: { click: function () { submitMethod(method, errorNode) } } })
    card.appendChild(h('div', { className: 'actions' }, submit))
    card.appendChild(errorNode)
    root.main.appendChild(card)
    if (method.access === 'write' && ack) {
      ack.addEventListener('change', function () { submit.disabled = !ack.checked || state.inflight })
      submit.disabled = true
    }
    submit.addEventListener('click', function () { submit.disabled = state.inflight })
    setTimeout(function () {
      var focusable = card.querySelector('input, select, textarea, button')
      if (focusable) focusable.focus()
    }, 0)
  }

  function methodFields(method) {
    var schema = method.inputSchema
    var properties = schema && schema.properties && typeof schema.properties === 'object' ? schema.properties : null
    var requiredList = schema && Array.isArray(schema.required) ? schema.required : []
    var fields = []
    if (properties) {
      Object.keys(properties).forEach(function (name) {
        var prop = properties[name] && typeof properties[name] === 'object' ? properties[name] : {}
        fields.push({
          name: name,
          type: String(prop.type || 'string'),
          description: String(prop.description || ''),
          enumValues: Array.isArray(prop.enum) ? prop.enum : [],
          required: requiredList.indexOf(name) !== -1 || requiredList.length === 0,
        })
      })
    } else {
      Object.keys(method.input || {}).forEach(function (name) {
        var spec = method.input[name] && typeof method.input[name] === 'object' ? method.input[name] : {}
        fields.push({
          name: name,
          type: String(spec.type || 'string').toLowerCase(),
          description: String(spec.description || ''),
          enumValues: [],
          required: true,
        })
      })
    }
    return fields
  }

  function fieldControlId(name) {
    return 'field-' + String(name).replace(/[^a-zA-Z0-9_-]/g, '_')
  }

  function renderField(field) {
    var id = fieldControlId(field.name)
    var label = h('label', { for: id },
      field.name,
      h('span', { className: 'optional', text: ' · ' + (field.required ? t('required') : t('optional')) + (field.type !== 'string' ? ' · ' + field.type : '') })
    )
    var input
    var type = field.type
    if (Array.isArray(field.enumValues) && field.enumValues.length > 0) {
      input = h('select', { id: id, name: field.name })
      field.enumValues.forEach(function (value) {
        input.appendChild(h('option', { value: String(value), text: String(value) }))
      })
    } else if (type === 'boolean') {
      input = h('input', { type: 'checkbox', id: id, name: field.name })
    } else if (type === 'integer' || type === 'number') {
      input = h('input', { type: 'number', id: id, name: field.name, step: type === 'integer' ? '1' : 'any' })
    } else if (type === 'object' || type === 'array') {
      input = h('textarea', { id: id, name: field.name, placeholder: type === 'array' ? '[]' : '{}', spellcheck: 'false' })
    } else {
      input = h('input', { type: 'text', id: id, name: field.name })
    }
    input.dataset.fieldType = type
    input.dataset.required = field.required ? '1' : '0'
    input.dataset.fieldName = field.name
    var wrap = h('div', { className: 'field' }, label, input)
    if (field.description) wrap.appendChild(h('span', { className: 'hint', text: field.description }))
    return wrap
  }

  function collectArgs(method) {
    var fields = methodFields(method)
    var args = {}
    var fieldNodes = root.main.querySelectorAll('[data-field-name]')
    var missing = false
    var error = ''
    Array.prototype.forEach.call(fieldNodes, function (input) {
      var name = input.dataset.fieldName
      var type = input.dataset.fieldType
      var required = input.dataset.required === '1'
      var raw
      if (type === 'boolean') raw = input.checked
      else raw = input.value
      var isEmpty = type !== 'boolean' && (raw === '' || raw === undefined || raw === null)
      if (isEmpty) {
        if (required) missing = true
        return
      }
      if (type === 'boolean') {
        args[name] = raw
      } else if (type === 'integer' || type === 'number') {
        var number = Number(raw)
        if (!isFinite(number)) { error = t('invalidNumber'); return }
        args[name] = type === 'integer' ? Math.trunc(number) : number
      } else if (type === 'object' || type === 'array') {
        try { args[name] = JSON.parse(raw) } catch (err) { error = t('invalidJson') + ': ' + name }
      } else {
        args[name] = raw
      }
    })
    return { args: args, error: error || (missing ? t('missing') : '') }
  }

  function submitMethod(method, errorNode) {
    if (state.inflight) return
    var collected = collectArgs(method)
    if (collected.error) {
      errorNode.hidden = false
      errorNode.textContent = collected.error
      announce(collected.error)
      return
    }
    errorNode.hidden = true
    var execute = function (confirmed) {
      if (!confirmed) return
      var request = {
        type: method.namespace === 'page' ? 'CALL_MCL_SCRIPT' : 'CALL_MCS',
        methodOrEvent: method.name,
        args: collected.args,
      }
      if (method.namespace === 'page') request.route = method.route || '/'
      if (isPluginServer() && spaceId()) request.space = spaceId()
      if (method.access === 'write') {
        if (!state.pendingKey) state.pendingKey = newId()
        request.idempotency_key = state.pendingKey
      }
      state.lastInvoke = { isWrite: method.access === 'write', method: method.name, key: state.pendingKey || '' }
      invoke(TOOL.invoke, invokeArguments(request), method.access === 'write', method.name)
    }
    if (method.access === 'write') {
      openConfirm(method, collected.args, execute)
    } else {
      execute(true)
    }
  }

  function newId() {
    try {
      if (window.crypto && typeof window.crypto.randomUUID === 'function') return window.crypto.randomUUID()
    } catch (err) {}
    return 'mcp-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10)
  }

  function openConfirm(method, args, done) {
    clear(root.modalRoot)
    var previousFocus = document.activeElement
    var titleId = 'confirm-title'
    var cancelBtn = h('button', { type: 'button', className: 'btn', text: t('cancel'), on: { click: close } })
    var okBtn = h('button', { type: 'button', className: 'btn danger', text: t('confirmAction'), on: { click: function () { close(); done(true) } } })
    var modal = h('div', { className: 'modal', role: 'alertdialog', ariaModal: 'true', ariaLabelledby: titleId },
      h('h2', { id: titleId, text: t('confirmTitle') }),
      h('p', { text: t('confirmBody', { method: method.name }) }),
      h('div', { className: 'muted', text: t('confirmArgs') }),
      h('pre', { className: 'modal-args', text: truncate(args, 2000) }),
      h('div', { className: 'actions' }, cancelBtn, okBtn)
    )
    var backdrop = h('div', { className: 'modal-backdrop', on: {
      click: function (event) { if (event.target === backdrop) close() },
      keydown: function (event) {
        if (event.key === 'Escape') { event.preventDefault(); close() }
        if (event.key === 'Tab') {
          var focusable = modal.querySelectorAll('button, input, select, textarea, a[href]')
          if (focusable.length === 0) return
          var first = focusable[0]
          var last = focusable[focusable.length - 1]
          if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus() }
          else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus() }
        }
      },
    } }, modal)
    function close() {
      clear(root.modalRoot)
      document.removeEventListener('keydown', onKey)
      if (previousFocus && typeof previousFocus.focus === 'function') {
        try { previousFocus.focus() } catch (err) {}
      }
    }
    function onKey(event) { if (event.key === 'Escape') { event.preventDefault(); close() } }
    document.addEventListener('keydown', onKey)
    root.modalRoot.appendChild(backdrop)
    window.setTimeout(function () { cancelBtn.focus() }, 0)
  }

  function goBack() {
    if (state.view === 'method' || state.view === 'records' || state.view === 'result') {
      if (state.nav.length > 0) state.view = state.nav.pop()
      else state.view = 'overview'
      state.error = null
    } else state.view = 'overview'
    render()
  }

  function pushView(view) {
    if (state.view && state.view !== view) state.nav.push(state.view)
    state.view = view
  }

  function openMethod(method) {
    state.selectedMethod = method
    state.error = null
    state.pendingKey = ''
    pushView('method')
    render()
  }

  function loadRecords(kind, name) {
    state.selectedCollection = kind + ':' + name
    state.records = null
    state.recordsError = null
    state.recordsLoading = true
    pushView('records')
    render()
    var dataOptions = { query: { limit: 5 } }
    if (kind === 'collection') dataOptions.query.collection = name
    else dataOptions.query.root = name
    var request = { targets: ['data'], mode: 'ACCESS', dataOptions: dataOptions, space: spaceId() }
    app.callServerTool({ name: TOOL.inspect, arguments: inspectArguments(request) }).then(function (result) {
      var envelope = parseEnvelope(result)
      var error = normalizeError(envelope, result)
      state.recordsLoading = false
      if (error) state.recordsError = error
      else {
        var resultData = envelope && envelope.returnData && envelope.returnData.result
        var data = resultData && resultData.data
        state.records = data && data.values ? data.values : (data && data.query ? data.query : null)
      }
      render()
    }).catch(function (err) {
      state.recordsLoading = false
      state.recordsError = errorFromThrown(err)
      render()
    })
  }

  function renderRecords() {
    var top = h('div', { className: 'actions' }, simpleButton('← ' + t('back'), function () { goBack() }))
    root.main.appendChild(top)
    var card = h('div', { className: 'card' })
    var parts = String(state.selectedCollection || '').split(':')
    card.appendChild(h('div', { className: 'card-head' },
      h('div', null, h('h2', { text: parts[1] || t('recentRecords') }), h('p', { text: t('recentRecords') }))
    ))
    if (state.recordsLoading) {
      card.appendChild(h('div', { className: 'loading' }, h('div', { className: 'spinner' }), h('span', { text: t('loadingRecords') })))
    } else if (state.recordsError) {
      card.appendChild(errorNotice(state.recordsError, function () { loadRecords(parts[0], parts[1]) }))
    } else if (!state.records) {
      card.appendChild(h('div', { className: 'empty', text: t('noData') }))
    } else {
      renderDataValues(card, state.records)
    }
    root.main.appendChild(card)
  }

  function renderResult(fromOverview) {
    var env = state.envelope
    var result = env && env.returnData
    var isCompile = state.toolName === 'mcl_compile'
    var isDiagnostics = state.toolName === 'mcl_diagnostics'
    var title = t('success')
    if (isCompile) title = t('compileDone')
    else if (isDiagnostics) title = result && result.ok === false ? t('diagnostics') : t('completed')
    if (!fromOverview) {
      root.main.appendChild(h('div', { className: 'actions' }, simpleButton('← ' + t('back'), function () { goBack() })))
    }
    var card = h('div', { className: 'card' })
    card.appendChild(h('div', { className: 'card-head' },
      h('div', null, h('h2', { text: title }), h('p', { text: state.lastInvoke && state.lastInvoke.method ? t('invoked', { method: state.lastInvoke.method }) : (state.toolName || '') }))
    ))
    if (state.lastInvoke && state.lastInvoke.isWrite && env && env.idempotentReplay) {
      card.appendChild(h('div', { className: 'notice', text: t('idempotentReplay') }))
    }
    if (env && env.redacted) {
      card.appendChild(h('div', { className: 'notice warn', text: t('redacted') }))
    }
    if (result !== undefined && result !== null) {
      if (isCompile || isDiagnostics) {
        var diagnostics = Array.isArray(env && env.diagnostics) ? env.diagnostics : []
        if (diagnostics.length === 0) card.appendChild(h('div', { className: 'empty', text: t('diagnosticsOk') }))
        else card.appendChild(h('pre', { text: truncate(diagnostics, 20000) }))
      } else {
        card.appendChild(h('div', { className: 'section-title', text: t('resultData') }))
        card.appendChild(resultValueView(result))
      }
    } else if (env && env.content) {
      card.appendChild(h('p', { className: 'muted', text: String(env.content) }))
    }
    if (env && env.statePatch && Object.keys(env.statePatch).length > 0) {
      card.appendChild(h('details', null, h('summary', { text: t('statePatch') }), h('pre', { text: truncate(env.statePatch, 10000) })))
    }
    if (env && env.dataPatch && Object.keys(env.dataPatch).length > 0) {
      card.appendChild(h('details', null, h('summary', { text: t('dataPatch') }), h('pre', { text: truncate(env.dataPatch, 10000) })))
    }
    if (env && env.queue_wait_ms !== undefined) {
      card.appendChild(h('p', { className: 'muted', text: t('queuedHint', { ms: env.queue_wait_ms, tier: env.queue_tier || '' }) }))
    }
    var diagBlock = fromOverview ? null : diagnosticsBlock()
    if (diagBlock) card.appendChild(diagBlock)
    var resultActions = [
      simpleButton(t('inspectForMethods'), function () { inspectAgain() }),
    ]
    if (state.hostCapabilities && state.hostCapabilities.message) {
      resultActions.push(simpleButton(t('askInChat'), function () { sendToChat() }))
    }
    resultActions.push(simpleButton(t('open'), function () { openExternal(spaceUrl()) }, { primary: true }))
    card.appendChild(h('div', { className: 'actions' }, resultActions))
    root.main.appendChild(card)
  }

  function sendToChat() {
    var message = t('askMessage')
    if (state.lastInvoke && state.lastInvoke.method) message += ' (' + t('methodName') + ': ' + state.lastInvoke.method + ')'
    if (!state.hostCapabilities || !state.hostCapabilities.message) {
      announce(message)
      return
    }
    app.sendMessage({ role: 'user', content: [{ type: 'text', text: message }] }).then(function (result) {
      announce(result && result.isError ? t('askFailed') : t('askSent'))
    }).catch(function () { announce(t('askFailed')) })
  }

  function errorNotice(error, retry) {
    var copy = errorCopy(error)
    var notice = h('div', { className: 'notice ' + copy.tone },
      h('strong', { text: copy.title })
    )
    if (copy.detail) notice.appendChild(h('div', { text: copy.detail }))
    var actions = []
    // The plugin signs the account in through the browser: the server hands the
    // card a loopback URL on which it is already listening for the callback.
    // The gateway host keeps its OAuth reconnect link.
    if (copy.action === 'connect') {
      actions.push(simpleButton(
        isPluginServer() ? t('signInAction') : t('grantRevokedAction'),
        isPluginServer() ? function () { showSignIn() } : function () { openExternal(connectUrl()) },
        { primary: true },
      ))
    }
    if (copy.action === 'grants') actions.push(simpleButton(t('authManage'), function () { openExternal(grantsUrl()) }, { primary: true }))
    if (copy.action === 'billing') actions.push(simpleButton(t('openBilling'), function () { openExternal(billingUrl()) }, { primary: true }))
    if (copy.action === 'space') actions.push(simpleButton(t('openSpace'), function () { openExternal(spaceUrl()) }, { primary: true }))
    // A reconnect/quota/space/permission problem needs the action above, not
    // a blind retry.  Rate/queue/timeout/generic failures keep an explicit
    // manual retry; writes reuse their idempotency key only after the user
    // confirms again.
    if (retry && copy.action === 'none') {
      if (state.lastInvoke && state.lastInvoke.isWrite) actions.push(simpleButton(t('confirmAction'), retry))
      else actions.push(simpleButton(t('retry'), retry))
    }
    if (state.hostCapabilities && state.hostCapabilities.message) actions.push(simpleButton(t('askInChat'), function () { sendToChat() }))
    if (actions.length > 0) notice.appendChild(h('div', { className: 'actions' }, actions))
    if (state.lastInvoke && state.lastInvoke.isWrite) notice.appendChild(h('p', { className: 'muted', text: t('noRetryWrite') }))
    var detail = []
    if (error.code) detail.push(t('errorCode') + ': ' + error.code)
    if (error.requestId) detail.push(t('requestId') + ': ' + error.requestId)
    if (error.retryAfter !== undefined) detail.push('retry_after: ' + error.retryAfter)
    if (detail.length > 0) {
      notice.appendChild(h('details', null, h('summary', { text: t('errorDetail') }), h('pre', { text: detail.join('\n') })))
    }
    return notice
  }

  function renderError() {
    root.main.appendChild(h('div', { className: 'actions' }, simpleButton('← ' + t('back'), function () { state.error = null; state.view = 'overview'; render() })))
    root.main.appendChild(errorNotice(state.error, function () {
      if (state.lastInvoke && state.lastInvoke.method) {
        state.error = null
        state.view = 'method'
        render()
      } else inspectAgain()
    }))
  }

  function applyResult(result, fallbackToolName, fallbackArgs) {
    state.result = result
    state.envelope = parseEnvelope(result)
    state.error = normalizeError(state.envelope, result)
    if (fallbackToolName && !state.toolName) state.toolName = fallbackToolName
    if (fallbackArgs && Object.keys(state.toolArgs || {}).length === 0) state.toolArgs = fallbackArgs
    state.toolName = inferToolName(state.envelope) || state.toolName
    state.nav = []
    state.pendingKey = ''
    state.selectedMethod = null
    state.records = null
    state.recordsError = null
    if (state.error) {
      state.view = 'overview'
    } else if (state.toolName === 'mcl_inspect_space' || isInspectEnvelope(state.envelope)) {
      state.view = 'overview'
    } else {
      state.view = 'result'
    }
    render()
  }

  function invoke(toolName, args, isWrite, methodName) {
    if (state.inflight) return
    state.inflight = true
    state.error = null
    state.view = 'inspectLoading'
    render()
    app.callServerTool({ name: toolName, arguments: args }).then(function (result) {
      state.inflight = false
      var envelope = parseEnvelope(result)
      var error = normalizeError(envelope, result)
      if (error) {
        state.error = error
        state.view = 'result'
        render()
        return
      }
      state.envelope = envelope
      state.result = result
      state.toolName = toolName
      state.toolArgs = args
      selectToolNames(envelope)
      var invoked = methodName || args.method || args.methodOrEvent || args.methodName || ''
      if (isWrite) {
        state.pendingKey = ''
        state.lastInvoke = { isWrite: true, method: invoked, key: args.idempotencyKey || args.idempotency_key || '' }
      } else state.lastInvoke = { isWrite: false, method: invoked, key: '' }
      state.view = 'result'
      state.nav = ['method']
      render()
    }).catch(function (err) {
      state.inflight = false
      state.error = errorFromThrown(err)
      state.view = 'result'
      render()
    })
  }

  function inspectAgain() {
    if (state.inflight) return
    state.inflight = true
    state.view = 'inspectLoading'
    state.error = null
    render()
    var request = { targets: ['mcl', 'mcs', 'data'], mode: 'ACCESS', space: spaceId() }
    app.callServerTool({ name: TOOL.inspect, arguments: inspectArguments(request) }).then(function (result) {
      state.inflight = false
      var envelope = parseEnvelope(result)
      var error = normalizeError(envelope, result)
      if (error) {
        state.error = error
        state.view = 'result'
        render()
        return
      }
      state.envelope = envelope
      state.result = result
      state.toolName = TOOL.inspect
      state.toolArgs = {}
      state.lastInvoke = null
      state.nav = []
      state.view = 'overview'
      render()
    }).catch(function (err) {
      state.inflight = false
      state.error = errorFromThrown(err)
      state.view = 'result'
      render()
    })
  }

  function openExternal(url) {
    if (!url) return
    var caps = state.hostCapabilities || {}
    if (app && caps.openLinks) {
      app.openLink({ url: url }).then(function (result) {
        if (result && result.isError) showLink(url)
      }).catch(function () { showLink(url) })
      return
    }
    showLink(url)
  }

  function showLink(url) {
    clear(root.modalRoot)
    var input = h('input', { type: 'text', value: url, readOnly: true, 'aria-label': t('linkReady') })
    input.style.width = '100%'
    var status = h('span', { className: 'muted' })
    var copy = h('button', { type: 'button', className: 'btn primary', text: t('copyLink'), on: { click: function () {
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(url).then(function () { status.textContent = t('copied') }, function () { status.textContent = t('copyFailed') })
        } else { input.select(); document.execCommand('copy'); status.textContent = t('copied') }
      } catch (err) { status.textContent = t('copyFailed') }
    } } })
    var close = h('button', { type: 'button', className: 'btn', text: t('cancel'), on: { click: function () { clear(root.modalRoot) } } })
    var modal = h('div', { className: 'modal', role: 'dialog', ariaModal: 'true', 'aria-label': t('linkReady') },
      h('h2', { text: t('linkReady') }),
      h('p', { text: t('noUi') }),
      input,
      h('div', { className: 'actions' }, copy, close),
      status
    )
    var backdrop = h('div', { className: 'modal-backdrop', on: { click: function (event) { if (event.target === backdrop) clear(root.modalRoot) } } }, modal)
    root.modalRoot.appendChild(backdrop)
    window.setTimeout(function () { input.focus(); input.select() }, 0)
  }

  /* Sign-in: the MCP server is a background process, so the account signs in
   * through the browser. The server starts a loopback listener and passes its
   * URL in `grant.sign_in_url`; the modal opens it and never asks for a
   * password inside the card. */
  function showSignIn() {
    clear(root.modalRoot)
    var grant = grantInfo()
    var url = grant && typeof grant.sign_in_url === 'string' ? grant.sign_in_url : ''
    var close = h('button', { type: 'button', className: 'btn', text: t('cancel'), on: { click: function () { clear(root.modalRoot) } } })
    var account = h('button', { type: 'button', className: 'btn', text: t('openAccount'), on: { click: function () { openExternal(grantsUrl()) } } })
    var children = [h('h2', { text: t('signInTitle') }), h('p', { text: t('signInBody') })]
    if (url) {
      children.push(h('div', { className: 'actions' },
        simpleButton(t('signInBrowser'), function () { openExternal(url) }, { primary: true })
      ))
    }
    children.push(h('p', { className: 'muted', text: t('signInNote') }))
    children.push(h('div', { className: 'actions' }, account, close))
    var modal = h('div', { className: 'modal', role: 'dialog', ariaModal: 'true', 'aria-label': t('signInTitle') }, children)
    var backdrop = h('div', { className: 'modal-backdrop', on: { click: function (event) { if (event.target === backdrop) clear(root.modalRoot) } } }, modal)
    root.modalRoot.appendChild(backdrop)
  }


  /* ---------------------------------------------------------------------
   * Resident panel mode (Grok Build host contract, docs/host-contract.md).
   *
   * The host mounts this same document inside its right-sidebar "Cloud Space"
   * tab and identifies it with `hostContext.panel.id ===
   * "mesocosm-cloud-space"` (the bundled MCP Apps SDK only accepts the
   * display modes inline | fullscreen | pip, so `panel` is the signal). The
   * panel gets its first paint from the
   * `ui://mesocosm/space-app/state` resource — no tool call needed — and then
   * reuses the card's own overview / data / method / result renderers for the
   * Space it opens. Inline cards never enter this branch.
   * ------------------------------------------------------------------- */

  var PANEL_ID = 'mesocosm-cloud-space'
  var PANEL_STATE_URI = 'ui://mesocosm/space-app/state'

  function isPanelContext(context) {
    var ctx = context || {}
    if (ctx.panel && typeof ctx.panel === 'object' && ctx.panel.id === PANEL_ID) return true
    return ctx.displayMode === 'sidebar'
  }

  function panelPayload(result) {
    if (!result || typeof result !== 'object') return null
    if (result.structuredContent && typeof result.structuredContent === 'object') return result.structuredContent
    var content = Array.isArray(result.content) ? result.content : []
    for (var i = 0; i < content.length; i += 1) {
      if (content[i] && content[i].type === 'text' && typeof content[i].text === 'string') {
        try { return JSON.parse(content[i].text) } catch (ignored) { return null }
      }
    }
    return null
  }

  function readPanelStateFromTool() {
    return app.callServerTool({ name: 'cloud_space_panel', arguments: { action: 'state' } }).then(function (result) {
      var doc = panelPayload(result)
      if (!doc || typeof doc !== 'object') throw new Error(t('panelStateFailed'))
      return doc
    })
  }

  /* First paint: the contract host answers resources/read for the state
   * resource; a host bridge without resource reads (or a transient failure)
   * falls back to the same document through the panel tool. */
  function readPanelState() {
    if (app && typeof app.readServerResource === 'function') {
      return app.readServerResource({ uri: PANEL_STATE_URI }).then(function (result) {
        var doc = null
        if (result && result.structuredContent && typeof result.structuredContent === 'object') doc = result.structuredContent
        if (!doc && result && Array.isArray(result.contents) && result.contents[0] && typeof result.contents[0].text === 'string') {
          doc = JSON.parse(result.contents[0].text)
        }
        if (!doc || typeof doc !== 'object') throw new Error(t('panelStateFailed'))
        return doc
      }).catch(function () {
        return readPanelStateFromTool()
      })
    }
    return readPanelStateFromTool()
  }

  function panelErrorFromDocument(doc) {
    var source = doc && doc.error && typeof doc.error === 'object' ? doc.error : {}
    return {
      code: String(source.code || 'HOST_ERROR'),
      message: String(source.message || t('genericError')),
      retryable: source.retryable === true,
      actions: [],
      requestId: '',
      details: {},
    }
  }

  function loadPanelState(options) {
    var opts = options || {}
    state.panel.error = null
    state.panel.phase = 'loading'
    render()
    readPanelState().then(function (doc) {
      if (state.panel.phase !== 'loading') return
      state.panel.document = doc
      if (!doc || doc.ok === false) {
        state.panel.phase = 'error'
        state.panel.error = panelErrorFromDocument(doc)
        render()
        return
      }
      if (!doc.signedIn) {
        state.panel.phase = 'signedOut'
        state.panel.selectedId = ''
        render()
        return
      }
      var selected = doc.selected && typeof doc.selected === 'object' ? doc.selected : null
      if (selected && selected.id && opts.resume !== false) {
        openPanelSpace(String(selected.id), { fromResume: true })
        return
      }
      state.panel.phase = 'list'
      state.panel.selectedId = ''
      render()
    }).catch(function (err) {
      if (state.panel.phase !== 'loading') return
      state.panel.phase = 'error'
      state.panel.error = errorFromThrown(err)
      render()
    })
  }

  function panelSelectedSpace() {
    var doc = state.panel.document || {}
    var spaces = Array.isArray(doc.spaces) ? doc.spaces : []
    var id = state.panel.selectedId || (doc.selected && doc.selected.id) || ''
    for (var i = 0; i < spaces.length; i += 1) {
      if (spaces[i] && spaces[i].id === id) return spaces[i]
    }
    if (doc.selected && doc.selected.id === id) return doc.selected
    return { id: id, name: id || t('panelSpace') }
  }

  /* Open one Space: persist the selection, then reuse the ordinary inspect
   * result + renderers so overview / data / methods are the same UI as the
   * inline card. */
  function openPanelSpace(spaceId, options) {
    var opts = options || {}
    var id = String(spaceId || '')
    if (id === '') return
    state.panel.phase = 'home'
    state.panel.loading = true
    state.panel.error = null
    state.panel.selectedId = id
    state.result = null
    state.envelope = null
    state.error = null
    state.view = 'overview'
    state.nav = []
    state.selectedMethod = null
    state.records = null
    state.recordsError = null
    state.lastInvoke = null
    render()
    var selecting = opts.fromResume === true
      ? Promise.resolve(null)
      : app.callServerTool({ name: 'cloud_space_panel', arguments: { action: 'select', space: id } }).then(function (result) {
        var doc = panelPayload(result)
        if (!doc || doc.ok === false) {
          throw new Error((doc && doc.error && doc.error.message) || t('panelOpenFailed'))
        }
        if (doc.selected && state.panel.document) state.panel.document.selected = doc.selected
        return doc
      })
    selecting.then(function () {
      return app.callServerTool({ name: 'cloud_space_inspect', arguments: { space: id, targets: ['mcl', 'mcs'], mode: 'ACCESS' } })
    }).then(function (result) {
      if (state.panel.phase !== 'home' || state.panel.selectedId !== id) return
      state.panel.loading = false
      var envelope = parseEnvelope(result)
      var error = normalizeError(envelope, result)
      if (error) {
        state.error = error
        state.envelope = envelope
        state.result = result
        render()
        return
      }
      selectToolNames(envelope)
      state.envelope = envelope
      state.result = result
      state.toolName = 'cloud_space_inspect'
      state.toolArgs = { space: id }
      state.view = 'overview'
      render()
    }).catch(function (err) {
      if (state.panel.phase !== 'home' || state.panel.selectedId !== id) return
      state.panel.loading = false
      state.error = errorFromThrown(err)
      render()
    })
  }

  function backToPanelList() {
    state.panel.error = null
    state.panel.phase = 'loading'
    state.result = null
    state.envelope = null
    state.error = null
    state.panel.selectedId = ''
    render()
    var clearing = app && typeof app.callServerTool === 'function'
      ? app.callServerTool({ name: 'cloud_space_panel', arguments: { action: 'clear' } }).catch(function () {})
      : Promise.resolve()
    clearing.then(function () { loadPanelState({ resume: false }) })
  }

  function panelQuotaText(limits) {
    if (!limits || typeof limits !== 'object') return ''
    var spaces = limits.spaces
    if (!spaces || typeof spaces !== 'object' || spaces.limit === undefined) return ''
    var used = spaces.used !== undefined ? spaces.used : 0
    return t('panelQuota') + ' ' + used + ' / ' + spaces.limit + (spaces.tier ? ' · ' + spaces.tier : '')
  }

  function panelUpdatedLabel(value) {
    var text = typeof value === 'string' ? value : ''
    return text === '' ? '' : text.slice(0, 10)
  }

  function renderPanel() {
    if (state.fatal) { renderConnectFailure(); return }
    if (!state.connected || state.panel.phase === 'idle' || state.panel.phase === 'loading') {
      root.main.appendChild(h('div', { className: 'loading' }, h('div', { className: 'spinner' }), h('span', { text: t('panelLoading') })))
      return
    }
    if (state.panel.phase === 'error') {
      root.main.appendChild(h('div', { className: 'notice danger' },
        h('strong', { text: t('genericError') }),
        h('div', { text: (state.panel.error && state.panel.error.message) || '' })
      ))
      root.main.appendChild(h('div', { className: 'actions' },
        simpleButton(t('retry'), function () { loadPanelState() }, { primary: true })
      ))
      return
    }
    if (state.panel.phase === 'signedOut') { renderPanelSignedOut(); return }
    if (state.panel.phase === 'list') { renderPanelList(); return }
    renderPanelHome()
  }

  function renderPanelSignedOut() {
    var doc = state.panel.document || {}
    var url = typeof doc.signInUrl === 'string' ? doc.signInUrl : ''
    var children = [
      h('div', { className: 'brand' },
        h('svg', { className: 'brand-mark', viewBox: '0 0 256 256', role: 'img', 'aria-hidden': 'true' },
          h('path', { fill: 'currentColor', d: 'M128 24L189.6 85.6L159.9 115.3L128 83.4L83.4 128L98.3 142.9L68.6 172.6L24 128Z' }),
          h('path', { fill: 'var(--brand-accent)', d: 'M202.3 98.3L232 128L128 232L81.3 185.3L111 155.6L128 172.6Z' })
        ),
        h('div', { className: 'brand-copy' }, h('strong', { text: 'Mesocosm' }), h('span', { text: 'Cloud Space' }))
      ),
      h('h1', { text: t('panelSignInTitle') }),
      h('p', { className: 'muted', text: t('signInBody') }),
    ]
    if (url) {
      children.push(h('div', { className: 'actions' },
        simpleButton(t('signInBrowser'), function () { openExternal(url) }, { primary: true })
      ))
    } else {
      children.push(h('div', { className: 'notice warn', text: t('panelSignInNoUrl') }))
    }
    children.push(h('div', { className: 'actions' }, simpleButton(t('refresh'), function () { loadPanelState() })))
    children.push(h('p', { className: 'muted', text: t('signInNote') }))
    root.main.appendChild(h('div', { className: 'panel-signin' }, children))
  }

  function renderPanelList() {
    var doc = state.panel.document || {}
    var spaces = Array.isArray(doc.spaces) ? doc.spaces : []
    var account = doc.account && typeof doc.account === 'object' ? doc.account : {}
    var email = account.email || account.displayName || ''
    root.main.appendChild(h('div', { className: 'panel-account' },
      h('div', { className: 'panel-account-main' },
        h('span', { className: 'muted', text: t('account') }),
        h('strong', { text: email })
      ),
      simpleButton(t('refresh'), function () { loadPanelState({ resume: false }) })
    ))
    var quota = panelQuotaText(doc.limits)
    if (quota) root.main.appendChild(h('p', { className: 'muted panel-quota', text: quota }))
    root.main.appendChild(h('div', { className: 'panel-section-head' },
      h('h1', { text: t('panelSpacesTitle') }),
      h('span', { className: 'count', text: String(spaces.length) })
    ))
    if (spaces.length === 0) {
      root.main.appendChild(h('div', { className: 'empty', text: t('panelNoSpaces') }))
      return
    }
    var list = h('div', { className: 'list panel-space-list' })
    spaces.forEach(function (space) {
      if (!space || typeof space !== 'object' || !space.id) return
      var name = space.name || space.slug || space.id
      list.appendChild(h('button', {
        type: 'button',
        className: 'row panel-space-row',
        'aria-label': t('panelOpenSpace') + ': ' + name + (space.role ? ' (' + space.role + ')' : ''),
        on: { click: function () { openPanelSpace(space.id) } },
      },
        h('span', { className: 'row-main' },
          h('span', { className: 'row-title' },
            h('span', { text: name }),
            space.role ? h('span', { className: 'pill ' + (space.role === 'viewer' ? 'read' : 'write'), text: space.role }) : null
          ),
          space.description ? h('span', { className: 'row-desc', text: space.description }) : null
        ),
        h('span', { className: 'row-meta', text: panelUpdatedLabel(space.updated_at) })
      ))
    })
    root.main.appendChild(list)
  }

  function panelHomeBar(space) {
    var id = space && space.id ? String(space.id) : ''
    var actions = [simpleButton(t('refresh'), function () { openPanelSpace(state.panel.selectedId) })]
    if (id) actions.push(simpleButton(t('open'), function () { openExternal(WEB_ORIGIN + '/spaces/' + encodeURIComponent(id)) }))
    return h('div', { className: 'panel-home-head' },
      h('div', { className: 'panel-nav' },
        h('button', { type: 'button', className: 'btn panel-back', text: '← ' + t('panelAllSpaces'), on: { click: backToPanelList } }),
        h('span', { className: 'spacer' }),
        actions
      ),
      h('div', { className: 'panel-space-head' },
        h('h1', { text: space && space.name ? space.name : t('panelSpace') }),
        space && space.role ? h('span', { className: 'pill ' + (space.role === 'viewer' ? 'read' : 'write'), text: space.role }) : null
      )
    )
  }

  function renderPanelHome() {
    var space = panelSelectedSpace()
    root.main.appendChild(panelHomeBar(space))
    if (state.panel.loading) {
      root.main.appendChild(h('div', { className: 'loading' }, h('div', { className: 'spinner' }), h('span', { text: t('loading') })))
      return
    }
    if (state.error) {
      root.main.appendChild(errorNotice(state.error, function () { openPanelSpace(state.panel.selectedId) }))
      return
    }
    if (!state.result) {
      root.main.appendChild(h('div', { className: 'loading' }, h('div', { className: 'spinner' }), h('span', { text: t('loading') })))
      return
    }
    if (state.view === 'overview') renderOverview()
    else if (state.view === 'method') renderMethod()
    else if (state.view === 'records') renderRecords()
    else if (state.view === 'result') renderResult()
    else if (state.view === 'inspectLoading') {
      root.main.appendChild(h('div', { className: 'loading' }, h('div', { className: 'spinner' }), h('span', { text: t('loading') })))
    } else renderOverview()
  }

  function applyHostContext(context) {
    state.hostContext = context && typeof context === 'object' ? Object.assign({}, state.hostContext, context) : state.hostContext
    var locale = String(state.hostContext.locale || navigator.language || 'en').toLowerCase()
    state.lang = locale.indexOf('zh') === 0 ? 'zh' : 'en'
    document.documentElement.lang = state.lang === 'zh' ? 'zh-CN' : 'en'
    var theme = state.hostContext.theme
    if (theme !== 'dark' && theme !== 'light') {
      theme = (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) ? 'dark' : 'light'
    }
    state.theme = theme
    document.documentElement.dataset.theme = theme
    state.displayMode = state.hostContext.displayMode || state.displayMode || 'inline'
    if (root.openBtn) root.openBtn.textContent = t('open')
    if (root.fullBtn) {
      root.fullBtn.title = state.displayMode === 'fullscreen' ? t('exitFull') : t('fullscreen')
    }
    var panelNow = isPanelContext(state.hostContext)
    var wasPanel = state.panel.active
    state.panel.active = panelNow
    if (document.body && document.body.classList) document.body.classList.toggle('panel-mode', panelNow)
    if (panelNow && !wasPanel && state.connected && state.panel.phase === 'idle') loadPanelState()
  }

  function wireUi() {
    root.openBtn.addEventListener('click', function () { openExternal(spaceUrl()) })
    root.fullBtn.addEventListener('click', function () {
      if (!app) return
      var target = state.displayMode === 'fullscreen' ? 'inline' : 'fullscreen'
      app.requestDisplayMode({ mode: target }).then(function (result) {
        state.displayMode = result && result.mode ? result.mode : target
        render()
      }).catch(function () {})
    })
  }

  function fail(message) {
    state.fatal = message || t('connectHint')
    render()
  }

  function start() {
    state.lang = String(navigator.language || 'en').toLowerCase().indexOf('zh') === 0 ? 'zh' : 'en'
    applyHostContext({})
    wireUi()
    render()
    if (!AppClass || !PostMessageTransport) {
      fail(t('connectHint'))
      return
    }
    app = new AppClass(
      { name: 'mesocosm-space', version: '1.0.0' },
      { tools: { listChanged: false }, availableDisplayModes: ['inline', 'fullscreen'] },
      { autoResize: true, strict: false, webMcpBridge: false }
    )
    app.addEventListener('toolinput', function (params) {
      // A mounted panel drives its own calls and awaits them; a stray tool
      // call from the host must not replace the panel's view.
      if (state.panel.active) return
      state.toolArgs = params && params.arguments && typeof params.arguments === 'object' ? params.arguments : {}
      var streaming = params && params.arguments ? params.arguments : {}
      var streamingMethod = streaming.method || streaming.methodOrEvent || streaming.methodName
      if (streamingMethod) {
        state.lastInvoke = { isWrite: false, method: String(streamingMethod), key: '' }
      }
    })
    app.addEventListener('toolinputpartial', function (params) {
      if (state.panel.active) return
      if (params && params.arguments && typeof params.arguments === 'object' && Object.keys(state.toolArgs || {}).length === 0) {
        state.toolArgs = params.arguments
      }
    })
    app.addEventListener('toolresult', function (params) {
      if (state.panel.active) return
      var result = params && typeof params === 'object' ? params : state.result
      if (!result) return
      applyResult(result, '', {})
    })
    app.addEventListener('toolcancelled', function () {
      if (state.panel.active) return
      state.error = { code: 'CANCELLED', message: 'Tool call cancelled.', retryable: false, actions: [], details: {} }
      state.view = 'result'
      render()
    })
    app.addEventListener('hostcontextchanged', function (context) {
      applyHostContext(context || {})
      topBarState()
      render()
    })
    var transport = new PostMessageTransport(window.parent, window.parent)
    app.connect(transport).then(function () {
      state.connected = true
      state.hostCapabilities = app.getHostCapabilities() || {}
      var context = app.getHostContext() || {}
      applyHostContext(context)
      var info = context.toolInfo
      if (info && info.tool && info.tool.name) state.toolName = String(info.tool.name)
      topBarState()
      render()
    }).catch(function (err) {
      state.connected = false
      fail(err && err.message ? err.message : t('connectHint'))
    })
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start)
  else start()
})()
