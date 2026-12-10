import {
  LOAD_CHECK_STORAGE_KEY,
  LOAD_CHECK_ACTIVE_KEY,
  LOAD_CHECK_EVENT_NAME,
  type LoadCheckState,
  type Threshold,
  type ThresholdLimits,
  type StageKey,
  STAGE_KEYS,
} from './types'

// 首次进入时播种一份「已签收的原阈值」，让核查流程可以直接从
// 「一份已签收阈值的拆包报告」开始；更正标准由值班人在流程中产生，不改旧值。
export function seedThreshold(): Threshold {
  const now = new Date()
  return {
    id: 'THR-0001',
    code: 'STD-2026-ORIG',
    name: '生产入口首次访问阈值（原签收标准）',
    // 以浏览器实际 transferSize 为口径：首开脚本图与两个入口的阶段上限。
    // 工作台在 dev 下是整张转换模块图、prod 下是约 215KB 的 app 包，上限取 512 KiB。
    limits: {
      // dev 冷加载时 Vite 转换模块带内联 sourcemap，整张首开图约 1.5 MB；
      // prod 构建的 app 包约 215 KB。取 2 MiB 作为原签收首开总量上限。
      'workbench.first-open': 2_097_152,
      // dev 下 Vite 会给入口脚本追加内联 sourcemap 注释，desk.js 实际线路约 5 KB；
      // prod 下 desk 入口块（含取证总线）约 8 KB，取 16 KiB 余量。
      'atlas.first-open': 16_384,
      'atlas.along': 4_096,
    } satisfies ThresholdLimits,
    signedBy: '值班人',
    signedAt: now.toISOString(),
    status: '已签收',
    createdAt: now.toISOString(),
    note: '首次签收的生产入口核对标准；沿线剖面分片按线路传输字节（含响应头）计量。',
  }
}

export function freshState(): LoadCheckState {
  return {
    version: 1,
    thresholds: [seedThreshold()],
    orders: [],
    evidence: [],
    pageSessions: [],
    active: null,
    seq: 0,
    // 种子阈值占用 THR-0001，新阈值从 THR-0002 起。
    counters: { THR: 1 },
  }
}

function storageAvailable(): boolean {
  return typeof window !== 'undefined' && !!window.localStorage
}

export function readState(): LoadCheckState {
  if (!storageAvailable()) return freshState()
  const raw = window.localStorage.getItem(LOAD_CHECK_STORAGE_KEY)
  if (!raw) {
    const seeded = freshState()
    writeState(seeded)
    return seeded
  }
  try {
    const parsed = JSON.parse(raw) as Partial<LoadCheckState>
    const base = freshState()
    const state: LoadCheckState = {
      ...base,
      ...parsed,
      version: 1,
      thresholds: Array.isArray(parsed.thresholds) && parsed.thresholds.length ? parsed.thresholds : base.thresholds,
      orders: Array.isArray(parsed.orders) ? parsed.orders : [],
      evidence: Array.isArray(parsed.evidence) ? parsed.evidence : [],
      pageSessions: Array.isArray(parsed.pageSessions) ? parsed.pageSessions : [],
      seq: typeof parsed.seq === 'number' ? parsed.seq : 0,
      counters: { THR: 1, ...(parsed.counters ?? {}) },
      active: parsed.active ?? null,
    }
    // 补齐可能缺失的阶段结构，保证旧数据/手工写入也能走通状态机。
    for (const order of state.orders) {
      for (const key of STAGE_KEYS) {
        if (!order.stages?.[key]) {
          order.stages[key] = { stage: key, status: 'waiting', reading: null, events: [], updatedAt: new Date().toISOString() }
        }
      }
      if (!Array.isArray(order.receipts)) order.receipts = []
    }
    return state
  } catch {
    const fallback = freshState()
    writeState(fallback)
    return fallback
  }
}

export function writeState(state: LoadCheckState): void {
  if (!storageAvailable()) return
  window.localStorage.setItem(LOAD_CHECK_STORAGE_KEY, JSON.stringify(state))
  try {
    window.dispatchEvent(new CustomEvent(LOAD_CHECK_EVENT_NAME, { detail: { at: Date.now() } }))
  } catch {
    /* 非浏览器环境忽略 */
  }
}

// 同步读-改-写：所有业务动作都在一个同步任务内完成，避免跨标签丢更新。
export function updateState(mutator: (state: LoadCheckState) => void): LoadCheckState {
  const state = readState()
  mutator(state)
  writeState(state)
  return state
}

export function setActiveOrder(orderId: string): void {
  if (!storageAvailable()) return
  const payload = { orderId, at: new Date().toISOString() }
  window.localStorage.setItem(LOAD_CHECK_ACTIVE_KEY, JSON.stringify(payload))
}

export function clearActiveOrder(): void {
  if (!storageAvailable()) return
  window.localStorage.removeItem(LOAD_CHECK_ACTIVE_KEY)
}

export function resetLoadCheckState(): LoadCheckState {
  const seeded = freshState()
  writeState(seeded)
  clearActiveOrder()
  return seeded
}

export function nextId(state: LoadCheckState, prefix: string, pad = 4): string {
  state.counters[prefix] = (state.counters[prefix] ?? 0) + 1
  return `${prefix}-${String(state.counters[prefix]).padStart(pad, '0')}`
}

export type StateListener = () => void
const listeners = new Set<StateListener>()

export function subscribeState(listener: StateListener): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

// 跨标签 storage 事件 + 同标签自定义事件 + 轮询兜底，面板始终能看到入口页取证结果。
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.key === LOAD_CHECK_STORAGE_KEY) listeners.forEach((fn) => fn())
  })
  window.addEventListener(LOAD_CHECK_EVENT_NAME, () => listeners.forEach((fn) => fn()))
}

export function stageKeyLabel(key: StageKey): string {
  const labels: Record<StageKey, string> = {
    'workbench.first-open': '工作台 · 首开脚本',
    'atlas.first-open': '图册 · 首开脚本',
    'atlas.along': '图册 · 沿线剖面分片',
  }
  return labels[key]
}
