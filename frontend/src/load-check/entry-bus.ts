// Vue 工作台各页面（/、/report2、/load-check 等）的取证总线。
// 与根目录 load-check-bus.js（图册原生页）共用同一套状态与阶段口径。
// 只有带 ?lc=<单号>（或显式活动绑定）的工作台入口页才自动落读数；
// 报告页内的采集由核查单卡片上的按钮显式触发，避免串单。
import { applyStageReading, markStageClickStarted, registerPageSession } from './core'
import { measureStage } from './measure'
import { LOAD_CHECK_ACTIVE_KEY, LOAD_CHECK_SESSION_KEY } from './types'
import type { StageKey } from './types'

const PAGE_SESSION_KEY = 'chunk-station:page-session'

export function pageSessionId(): string {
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
}

export function resolveOrderId(): string | null {
  try {
    const params = new URLSearchParams(window.location.search)
    const q = params.get('lc') || params.get('check') || params.get('checkId') || params.get('order') || params.get('token')
    if (q) {
      sessionStorage.setItem(LOAD_CHECK_SESSION_KEY, q)
      return q
    }
    const cached = sessionStorage.getItem(LOAD_CHECK_SESSION_KEY)
    if (cached) return cached
    const raw = localStorage.getItem(LOAD_CHECK_ACTIVE_KEY)
    if (raw) {
      const active = JSON.parse(raw) as { orderId?: string }
      if (active?.orderId) {
        sessionStorage.setItem(LOAD_CHECK_SESSION_KEY, active.orderId)
        return active.orderId
      }
    }
  } catch {
    /* ignore */
  }
  return null
}

/** 在当前工作台文档采集指定阶段并写入核查单，返回读数（无条目时为 null）。 */
export function collectAndReport(orderId: string, stage: StageKey = 'workbench.first-open') {
  const reading = measureStage(stage, pageSessionId())
  if (reading) applyStageReading(orderId, stage, reading)
  return reading
}

export function installEntryBus(): void {
  if (typeof window === 'undefined') return
  const bus = {
    version: 1,
    pageSessionId: pageSessionId(),
    resolveOrderId,
    collectStage: (stage: StageKey) => measureStage(stage, pageSessionId()),
    collectAndReport,
    clickBegin: (stage: StageKey = 'atlas.along') => {
      const orderId = resolveOrderId()
      if (orderId) markStageClickStarted(orderId, stage, { source: 'vue-entry-bus' })
      return { orderId }
    },
  }
  ;(window as unknown as { __LC_BUS__?: typeof bus }).__LC_BUS__ = bus

  // 仅当本页是被核查链接显式打开的工作台入口时自动采集首开读数。
  const orderId = resolveOrderId()
  if (!orderId) return
  registerPageSession({ id: pageSessionId(), entry: 'workbench', orderId, url: window.location.href })
  const run = () => collectAndReport(orderId, 'workbench.first-open')
  window.setTimeout(run, 150)
  window.addEventListener('load', () => window.setTimeout(run, 250))
  window.setTimeout(run, 1000)
}
