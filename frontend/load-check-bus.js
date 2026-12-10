// 生产入口页的原生取证总线（无框架依赖，供 desk.html / desk.js 使用）。
// 与 src/load-check/store.ts 共用 localStorage 状态键与 JSON 结构。
// 职责：
//  1. 解析本次页面属于哪张核查单（?lc= / sessionStorage / 活动绑定）；
//  2. 用 PerformanceResourceTiming 采集「首开脚本」与「沿线分片」的真实传输字节；
//  3. 点击沿线时先落「请求在途」信号（等待中，绝不是 0 B），请求完成后落实测读数。

const KEY = 'chunk-station:load-check:v1'
const ACTIVE_KEY = 'chunk-station:load-check:active'
const ORDER_SESSION_KEY = 'chunk-station:lc-order'
const PAGE_SESSION_KEY = 'chunk-station:page-session'
const CHANGED_EVENT = 'chunk-station:lc-changed'

const PAGE_SESSION_ID =
  (() => {
    try {
      let id = sessionStorage.getItem(PAGE_SESSION_KEY)
      if (!id) {
        id = `ps-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
        sessionStorage.setItem(PAGE_SESSION_KEY, id)
      }
      return id
    } catch {
      return `ps-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
    }
  })()

function readState() {
  try {
    const raw = localStorage.getItem(KEY)
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

function writeState(state) {
  try {
    localStorage.setItem(KEY, JSON.stringify(state))
    window.dispatchEvent(new CustomEvent(CHANGED_EVENT, { detail: { at: Date.now(), source: 'atlas-bus' } }))
  } catch {
    /* 存储不可用时静默：页面功能不受影响 */
  }
}

function mutate(mutator) {
  const state =
    readState() || { version: 1, thresholds: [], orders: [], evidence: [], pageSessions: [], active: null, seq: 0 }
  mutator(state)
  writeState(state)
  return state
}

function nowIso() {
  return new Date().toISOString()
}

export function resolveOrderId() {
  try {
    const params = new URLSearchParams(location.search)
    const q = params.get('lc') || params.get('check') || params.get('checkId') || params.get('order') || params.get('token')
    if (q) {
      sessionStorage.setItem(ORDER_SESSION_KEY, q)
      return q
    }
    const cached = sessionStorage.getItem(ORDER_SESSION_KEY)
    if (cached) return cached
    const activeRaw = localStorage.getItem(ACTIVE_KEY)
    if (activeRaw) {
      const active = JSON.parse(activeRaw)
      if (active?.orderId) {
        sessionStorage.setItem(ORDER_SESSION_KEY, active.orderId)
        return active.orderId
      }
    }
  } catch {
    /* ignore */
  }
  return null
}

function isAtlasPage() {
  return /(^|\/)desk\.html($|\?)/.test(location.pathname) || location.pathname === '/desk'
}

// ---- 阶段匹配（与 TS 侧 STAGES 保持同义）----
function matchesStage(stage, name) {
  if (stage === 'atlas.along') {
    return /\/(?:profile\.js|assets\/profile-[A-Za-z0-9_-]+\.js)(?:\?|$)/.test(name)
  }
  if (stage === 'atlas.first-open') {
    return /\/(?:desk\.js|assets\/desk-[A-Za-z0-9_-]+\.js)(?:\?|$)/.test(name)
  }
  // 工作台首开：Vue 站整张初始模块图；排除图册脚本与本取证总线自身。
  if (/load-check-bus/.test(name)) return false
  if (/\/(?:desk|profile)(?:-[A-Za-z0-9_-]+)?\.js(?:\?|$)/.test(name)) return false
  let pathname = name
  try {
    pathname = new URL(name, location.href).pathname
  } catch {
    /* keep */
  }
  return /\/(?:src\/|@vite\/|node_modules\/\.vite\/deps\/|assets\/)/.test(pathname) || /\/(?:main|index)[-_A-Za-z0-9]*\.js$/.test(pathname)
}

function scriptTimings() {
  if (typeof performance === 'undefined' || !performance.getEntriesByType) return []
  return performance
    .getEntriesByType('resource')
    .filter((e) => e.initiatorType === 'script' || /\.js(\?|$)/.test(e.name))
    .map((e) => ({
      name: e.name,
      transferSize: Number.isFinite(e.transferSize) ? e.transferSize : 0,
      encodedBodySize: Number.isFinite(e.encodedBodySize) ? e.encodedBodySize : 0,
      decodedBodySize: Number.isFinite(e.decodedBodySize) ? e.decodedBodySize : 0,
      duration: e.duration,
      startTime: e.startTime,
    }))
}

function lineSpeed() {
  try {
    const speed = new URLSearchParams(location.search).get('speed')
    if (speed === 'normal' || speed === 'throttled' || speed === 'held') return speed
    if (window.__LC_LINE_SPEED__) return window.__LC_LINE_SPEED__
  } catch {
    /* ignore */
  }
  return 'normal'
}

export function collectStage(stage) {
  const matched = scriptTimings().filter((t) => matchesStage(stage, t.name))
  if (!matched.length) return null
  const at = nowIso()
  if (stage === 'atlas.along') {
    const last = [...matched].sort((a, b) => a.startTime - b.startTime).slice(-1)[0]
    return {
      url: last.name,
      bytes: Math.max(0, last.transferSize),
      encodedBodySize: last.encodedBodySize || null,
      decodedBodySize: last.decodedBodySize || null,
      duration: Math.round(last.duration),
      urls: [last.name],
      resourceCount: 1,
      measuredAt: at,
      pageSessionId: PAGE_SESSION_ID,
      lineSpeed: lineSpeed(),
      source: 'performance-timing',
    }
  }
  const bytes = matched.reduce((sum, t) => sum + Math.max(0, t.transferSize), 0)
  const encoded = matched.reduce((sum, t) => sum + (t.encodedBodySize || 0), 0)
  const decoded = matched.reduce((sum, t) => sum + (t.decodedBodySize || 0), 0)
  return {
    url: matched[0]?.name ?? '',
    bytes,
    encodedBodySize: encoded || null,
    decodedBodySize: decoded || null,
    duration: Math.round(Math.max(...matched.map((t) => t.duration))),
    urls: matched.map((t) => t.name),
    resourceCount: matched.length,
    measuredAt: at,
    pageSessionId: PAGE_SESSION_ID,
    lineSpeed: lineSpeed(),
    source: 'performance-timing',
  }
}

function findOrder(state, orderId) {
  return state.orders.find((o) => o.id === orderId || o.token === orderId)
}

function pushStageEvent(stage, type, message, detail) {
  stage.events.push({ at: nowIso(), type, message, detail: detail || {} })
  stage.updatedAt = nowIso()
}

export function registerPageSession(orderId) {
  mutate((state) => {
    const existing = state.pageSessions.find((p) => p.id === PAGE_SESSION_ID)
    if (existing) {
      existing.lastSeenAt = nowIso()
      if (orderId) existing.orderId = orderId
      return
    }
    state.pageSessions.push({
      id: PAGE_SESSION_ID,
      entry: isAtlasPage() ? 'atlas' : 'workbench',
      orderId: orderId || null,
      url: location.href,
      openedAt: nowIso(),
      lastSeenAt: nowIso(),
    })
  })
}

export function reportClickStarted(orderId, stage = 'atlas.along', detail) {
  if (!orderId) return false
  let ok = false
  mutate((state) => {
    const order = findOrder(state, orderId)
    if (!order || order.status === '已办结') return
    const s = order.stages?.[stage]
    if (!s) return
    if (s.status === 'measured') {
      ok = true
      return
    }
    s.status = 'in-flight'
    s.clickAt = s.clickAt || nowIso()
    s.requestStartedAt = nowIso()
    pushStageEvent(s, 'click-started', '已点击「查看沿线剖面」，动态分片请求已发出，等待浏览器传输完成。', detail)
    pushStageEvent(s, 'request-started', 'Resource Timing 尚未落账，阶段按等待中处理（不计 0 B）。', detail)
    order.status = '等待证据'
    ok = true
  })
  return ok
}

export function reportReading(orderId, stage, reading) {
  if (!orderId || !reading) return false
  let ok = false
  mutate((state) => {
    const order = findOrder(state, orderId)
    if (!order) return
    // 办结单封存，迟到读数不再改写。
    if (order.status === '已办结') {
      ok = true
      return
    }
    const s = order.stages?.[stage]
    if (!s) return
    const sameReading =
      s.status === 'measured' &&
      s.reading &&
      s.reading.pageSessionId === reading.pageSessionId &&
      s.reading.bytes === reading.bytes &&
      s.reading.url === reading.url
    if (sameReading) {
      ok = true
      return
    }
    s.status = 'measured'
    s.reading = reading
    s.updatedAt = nowIso()
    pushStageEvent(s, 'resource-measured', `已采集真实脚本传输 ${reading.bytes} B（${reading.url}）。`, {
      transferSize: reading.bytes,
      resourceCount: reading.resourceCount,
    })
    state.evidence.push({
      id: `EV-BUS-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      orderId: order.id,
      stage,
      pageSessionId: reading.pageSessionId,
      at: reading.measuredAt,
      reading,
    })
    const session = state.pageSessions.find((p) => p.id === reading.pageSessionId)
    if (session) session.lastSeenAt = nowIso()
    const keys = ['workbench.first-open', 'atlas.first-open', 'atlas.along']
    order.status = keys.every((k) => order.stages[k]?.status === 'measured') ? '进行中' : '等待证据'
    ok = true
  })
  return ok
}

export function reportClickError(orderId, message) {
  if (!orderId) return
  mutate((state) => {
    const order = findOrder(state, orderId)
    const s = order?.stages?.['atlas.along']
    if (!s || s.status === 'measured') return
    s.status = 'error'
    pushStageEvent(s, 'request-failed', `沿线分片加载失败：${message}`)
  })
}

async function waitForReading(stage, timeoutMs = 1500, intervalMs = 80) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const reading = collectStage(stage)
    if (reading) return reading
    await new Promise((resolve) => setTimeout(resolve, intervalMs))
  }
  return collectStage(stage)
}

// desk.js 点击包装：先同步落「在途」，再等动态导入完成后采真实读数。
export function lcAtlasClickBegin() {
  const orderId = resolveOrderId()
  registerPageSession(orderId)
  reportClickStarted(orderId, 'atlas.along', { pageSessionId: PAGE_SESSION_ID })
  return { orderId, pageSessionId: PAGE_SESSION_ID, startedAt: nowIso() }
}

export async function lcAtlasClickComplete(ctx) {
  const reading = await waitForReading('atlas.along', 2000)
  if (ctx?.orderId && reading) reportReading(ctx.orderId, 'atlas.along', reading)
  return reading
}

export function lcAtlasClickError(ctx, error) {
  if (ctx?.orderId) reportClickError(ctx.orderId, error?.message || String(error))
}

// ---- 页面加载后的自动取证 ----
function autoCollectFirstOpen() {
  const orderId = resolveOrderId()
  registerPageSession(orderId)
  if (!orderId) return
  const stage = isAtlasPage() ? 'atlas.first-open' : 'workbench.first-open'
  const run = () => {
    const reading = collectStage(stage)
    if (reading) reportReading(orderId, stage, reading)
  }
  // 立即一次 + load 后一次 + 稍后补一次，覆盖模块图晚到的 Resource Timing。
  setTimeout(run, 120)
  window.addEventListener('load', () => setTimeout(run, 200))
  setTimeout(run, 900)

  // PerformanceObserver 兜底：沿线分片资源一落账就采集（不依赖点击包装时序）。
  try {
    const observer = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (matchesStage('atlas.along', entry.name)) {
          const reading = collectStage('atlas.along')
          if (reading) reportReading(orderId, 'atlas.along', reading)
        }
      }
    })
    observer.observe({ type: 'resource', buffered: true })
  } catch {
    /* older browser */
  }
}

if (typeof window !== 'undefined') {
  window.__LC_BUS__ = {
    version: 1,
    pageSessionId: PAGE_SESSION_ID,
    isAtlasPage: isAtlasPage(),
    resolveOrderId,
    collectStage,
    clickBegin: lcAtlasClickBegin,
    clickComplete: lcAtlasClickComplete,
    clickError: lcAtlasClickError,
    state: readState,
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', autoCollectFirstOpen, { once: true })
  } else {
    autoCollectFirstOpen()
  }
}
