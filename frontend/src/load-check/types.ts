// 实际加载阈值核对：领域类型与常量。
// 该数据同时被 Vue 工作台（拆包报告页 / 专用核查页）与生产入口页的
// 原生取证总线（load-check-bus.js）读写，localStorage 键与状态结构必须保持一致。

export const LOAD_CHECK_STORAGE_KEY = 'chunk-station:load-check:v1'
export const LOAD_CHECK_ACTIVE_KEY = 'chunk-station:load-check:active'
export const LOAD_CHECK_SESSION_KEY = 'chunk-station:lc-order'
export const LOAD_CHECK_EVENT_NAME = 'chunk-station:lc-changed'
export const LOAD_CHECK_CHANNEL = 'chunk-station-load-check'

// 两个生产入口、三个必须分开核对的浏览器阶段。
export const ENTRIES = {
  workbench: { key: 'workbench', name: '工作台', path: '/', page: 'index.html' },
  atlas: { key: 'atlas', name: '图册', path: '/desk.html', page: 'desk.html' },
} as const

export type EntryKey = keyof typeof ENTRIES

export const STAGES = {
  'workbench.first-open': {
    key: 'workbench.first-open',
    entry: 'workbench' as EntryKey,
    name: '工作台首开脚本',
    kind: 'first-open' as const,
    // 选择口径见 measure.ts 的 stageMatches：工作台文档首屏静态模块图
    // （dev 下 /src、/@vite、/.vite/deps；prod 下 assets/app-*.js 等），
    // 排除图册 desk/profile 脚本与取证总线自身。
  },
  'atlas.first-open': {
    key: 'atlas.first-open',
    entry: 'atlas' as EntryKey,
    name: '图册首开脚本 desk.js',
    kind: 'first-open' as const,
    // dev 为 /desk.js，prod 为 /assets/desk-[hash].js（口径见 measure.ts）。
  },
  'atlas.along': {
    key: 'atlas.along',
    entry: 'atlas' as EntryKey,
    name: '沿线剖面分片 profile.js',
    kind: 'on-demand' as const,
    // 点击「查看沿线剖面」才动态 import 的分片；dev 为 /profile.js，prod 为 /assets/profile-[hash].js。
    // 选择口径见 measure.ts 的 stageMatches。
  },
} as const

export type StageKey = keyof typeof STAGES
export const STAGE_KEYS: StageKey[] = ['workbench.first-open', 'atlas.first-open', 'atlas.along']

export type StageStatus = 'waiting' | 'in-flight' | 'measured' | 'error'

export type LineSpeed = 'normal' | 'throttled' | 'held' | 'unknown'

export interface ScriptReading {
  /** 主脚本地址（沿线分片即 profile.js 的实际 URL）。 */
  url: string
  /** 脚本传输字节：PerformanceResourceTiming.transferSize（含响应头的实际线路字节）。 */
  bytes: number
  /** 响应体字节（Content-Length / encodedBodySize）。 */
  encodedBodySize: number | null
  /** 解压后字节 decodedBodySize。 */
  decodedBodySize: number | null
  /** 资源加载耗时 ms。 */
  duration: number | null
  /** 聚合阶段包含的全部脚本条目（首开阶段可能是整张模块图）。 */
  urls: string[]
  resourceCount: number
  measuredAt: string
  pageSessionId: string
  lineSpeed: LineSpeed
  source: 'performance-timing'
}

export interface StageEvidence {
  stage: StageKey
  status: StageStatus
  /** 点击「查看沿线剖面」的时刻（仅沿线阶段）。 */
  clickAt?: string
  /** 脚本请求已发出、Resource Timing 尚未落账的时刻。 */
  requestStartedAt?: string
  /** 真实实测读数；等待中一律为 null，严禁落成 0 B。 */
  reading: ScriptReading | null
  /** 过程事件（点击开始、请求完成、采集失败等），只追加。 */
  events: StageEvent[]
  updatedAt: string
}

export interface StageEvent {
  at: string
  type: 'click-started' | 'request-started' | 'resource-measured' | 'request-failed' | 'collected' | 'note'
  message: string
  detail?: Record<string, unknown>
}

export type ThresholdStatus = '已签收' | '已更正' | '已发布'

export type ThresholdLimits = Record<StageKey, number>

export interface Threshold {
  id: string
  /** 标准编号，如 STD-2026-01。 */
  code: string
  name: string
  limits: ThresholdLimits
  signedBy: string
  /** 签收时间（ISO），签收后不可变；更正只产生新标准，不改旧单。 */
  signedAt: string
  status: ThresholdStatus
  /** 被哪一份更正标准取代。 */
  supersededBy?: string
  /** 发布到哪个新版本（后来新发布使用的阈值）。 */
  releasedVersion?: string
  createdAt: string
  note?: string
}

export interface ThresholdSnapshot {
  id: string
  code: string
  name: string
  limits: ThresholdLimits
  signedBy: string
  signedAt: string
}

export type ReceiptKind = 'init' | 'submit-waiting' | 'submit-complete' | 'submit-failed' | 'system'

export interface Receipt {
  id: string
  orderId: string
  seq: number
  kind: ReceiptKind
  at: string
  message: string
  threshold?: ThresholdSnapshot
  stageStatuses: Record<StageKey, StageStatus>
  /** 提交瞬间各阶段读数快照；等待阶段 bytes 为 null（不是 0）。 */
  readings: Record<StageKey, { bytes: number | null; url: string | null; measuredAt: string | null }>
  result?: CheckResult
}

export type OrderStatus = '进行中' | '等待证据' | '已办结'

export interface StageVerdict {
  bytes: number | null
  limit: number
  status: StageStatus
  conclusion: '达标' | '未达标' | '等待中'
}

export interface CheckResult {
  pass: boolean
  overall: '达标' | '未达标'
  stageResults: Record<StageKey, StageVerdict>
  evaluatedAt: string
  /** 按核查单冻结的原签收阈值判定，不受后续更正影响。 */
  thresholdId: string
  thresholdSignedAt: string
}

export type CheckMode = 'first-visit' | 'normal-rerun'

export interface CheckOrder {
  id: string
  /** 证据绑定令牌，默认等于单号；入口页通过 ?lc=<id> 或活动绑定获得。 */
  token: string
  mode: CheckMode
  reportRowId: number | null
  reportTitle: string
  reportVersion: string
  thresholdId: string
  thresholdSnapshot: ThresholdSnapshot
  status: OrderStatus
  stages: Record<StageKey, StageEvidence>
  receipts: Receipt[]
  result: CheckResult | null
  createdAt: string
  createdBy: string
  completedAt: string | null
  /** 正常线速复核的来源单。 */
  rerunOf?: string
  note?: string
}

export interface PageSession {
  id: string
  entry: EntryKey
  orderId: string | null
  url: string
  userAgent?: string
  openedAt: string
  lastSeenAt: string
}

export interface EvidenceRecord {
  id: string
  orderId: string
  stage: StageKey
  pageSessionId: string
  at: string
  reading: ScriptReading
}

export interface LoadCheckState {
  version: 1
  thresholds: Threshold[]
  orders: CheckOrder[]
  evidence: EvidenceRecord[]
  pageSessions: PageSession[]
  /** 最近一次发起核查的绑定，供无 query 的入口页认领。 */
  active: { orderId: string; at: string } | null
  seq: number
  /** 按前缀独立递增的编号计数器（THR / CHK / EV …）。 */
  counters: Record<string, number>
}

export interface SubmitOutcome {
  ok: boolean
  completed: boolean
  order: CheckOrder
  receipt: Receipt
  message: string
}
