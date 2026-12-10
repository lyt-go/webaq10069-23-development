import { type ScriptReading, type StageKey, type LineSpeed } from './types'

// 从浏览器 Resource Timing 读取真实脚本传输字节。
// 全部为同源脚本，transferSize 含响应头与响应体；缓存命中时可能为 0，
// 因此调用方只在条目确实存在时落账，等待中的阶段保持 null，绝不伪造 0 B。

export interface RawTiming {
  name: string
  transferSize: number
  encodedBodySize: number
  decodedBodySize: number
  duration: number
  startTime: number
}

/**
 * 阶段脚本选择口径（与根目录 load-check-bus.js 的 matchesStage 保持同义）：
 * - atlas.along：profile 分片（dev /profile.js，prod /assets/profile-[hash].js）；
 * - atlas.first-open：图册入口 desk.js（dev /desk.js，prod /assets/desk-[hash].js）；
 * - workbench.first-open：工作台文档首屏整张静态模块图，排除图册脚本与取证总线。
 */
export function stageMatches(stage: StageKey, name: string): boolean {
  if (stage === 'atlas.along') {
    return /\/(?:profile\.js|assets\/profile-[A-Za-z0-9_-]+\.js)(?:\?|$)/.test(name)
  }
  if (stage === 'atlas.first-open') {
    return /\/(?:desk\.js|assets\/desk-[A-Za-z0-9_-]+\.js)(?:\?|$)/.test(name)
  }
  if (/load-check-bus/.test(name)) return false
  if (/\/(?:desk|profile)(?:-[A-Za-z0-9_-]+)?\.js(?:\?|$)/.test(name)) return false
  let pathname = name
  try {
    pathname = new URL(name, window.location.href).pathname
  } catch {
    /* keep raw */
  }
  return (
    /\/(?:src\/|@vite\/|node_modules\/\.vite\/deps\/|assets\/)/.test(pathname) ||
    /\/(?:main|index|app)[-_A-Za-z0-9]*\.js$/.test(pathname)
  )
}

export function listScriptTimings(): RawTiming[] {
  if (typeof performance === 'undefined' || typeof performance.getEntriesByType !== 'function') {
    return []
  }
  return performance
    .getEntriesByType('resource')
    .filter((entry) => {
      const r = entry as PerformanceResourceTiming
      return r.initiatorType === 'script' || r.name.endsWith('.js') || r.name.includes('.js?')
    })
    .map((entry) => {
      const r = entry as PerformanceResourceTiming
      return {
        name: r.name,
        transferSize: Number.isFinite(r.transferSize) ? r.transferSize : 0,
        encodedBodySize: Number.isFinite(r.encodedBodySize) ? r.encodedBodySize : 0,
        decodedBodySize: Number.isFinite(r.decodedBodySize) ? r.decodedBodySize : 0,
        duration: r.duration,
        startTime: r.startTime,
      }
    })
}

function currentPageSessionId(): string {
  try {
    let id = sessionStorage.getItem('chunk-station:page-session')
    if (!id) {
      id = `ps-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
      sessionStorage.setItem('chunk-station:page-session', id)
    }
    return id
  } catch {
    return `ps-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
  }
}

export function detectLineSpeed(): LineSpeed {
  // Playwright/CDP 节流不会直接暴露给页面；URL 或全局标记可显式声明线速场景。
  try {
    const params = new URLSearchParams(location.search)
    const speed = params.get('speed')
    if (speed === 'normal' || speed === 'throttled' || speed === 'held') return speed
    const flagged = (window as unknown as { __LC_LINE_SPEED__?: LineSpeed }).__LC_LINE_SPEED__
    if (flagged) return flagged
  } catch {
    /* ignore */
  }
  return 'normal'
}

/**
 * 采集某个阶段的脚本读数。
 * - along 阶段：精确匹配 profile 分片，取最后一条（本次点击对应的请求）。
 * - first-open 阶段：聚合匹配该入口首开图的全部脚本条目，bytes 为 transferSize 之和。
 * 没有任何已完成的 Resource Timing 条目时返回 null（请求仍在飞 / 尚未加载）。
 */
export function measureStage(stage: StageKey, pageSessionId: string = currentPageSessionId()): ScriptReading | null {
  const matched = listScriptTimings().filter((t) => stageMatches(stage, t.name))
  if (!matched.length) return null

  if (stage === 'atlas.along') {
    // 同地址可能因重复点击/重试验证出现多条；取最近完成的一条作为本次点击读数。
    const last = matched.sort((a, b) => a.startTime - b.startTime).slice(-1)[0]
    return {
      url: last.name,
      bytes: Math.max(0, last.transferSize),
      encodedBodySize: last.encodedBodySize || null,
      decodedBodySize: last.decodedBodySize || null,
      duration: Math.round(last.duration),
      urls: [last.name],
      resourceCount: 1,
      measuredAt: new Date().toISOString(),
      pageSessionId,
      lineSpeed: detectLineSpeed(),
      source: 'performance-timing',
    }
  }

  const bytes = matched.reduce((sum, t) => sum + Math.max(0, t.transferSize), 0)
  const encoded = matched.reduce((sum, t) => sum + (t.encodedBodySize || 0), 0)
  const decoded = matched.reduce((sum, t) => sum + (t.decodedBodySize || 0), 0)
  const duration = Math.round(Math.max(...matched.map((t) => t.duration)))
  return {
    url: matched[0]?.name ?? '',
    bytes,
    encodedBodySize: encoded || null,
    decodedBodySize: decoded || null,
    duration,
    urls: matched.map((t) => t.name),
    resourceCount: matched.length,
    measuredAt: new Date().toISOString(),
    pageSessionId,
    lineSpeed: detectLineSpeed(),
    source: 'performance-timing',
  }
}

/** 等待一小段时间让 Resource Timing 落账后再采集（动态 import resolve 后通常立即可用）。 */
export async function measureStageAfterTick(stage: StageKey, waitMs = 60): Promise<ScriptReading | null> {
  await new Promise((resolve) => setTimeout(resolve, waitMs))
  return measureStage(stage)
}
