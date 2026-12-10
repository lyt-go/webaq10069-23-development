import {
  STAGE_KEYS,
  type CheckOrder,
  type CheckResult,
  type CheckMode,
  type Receipt,
  type ScriptReading,
  type StageEvidence,
  type StageKey,
  type Threshold,
  type ThresholdLimits,
  type ThresholdSnapshot,
  type SubmitOutcome,
  type LoadCheckState,
} from './types'
import { nextId, readState, setActiveOrder, updateState } from './store'

export function nowIso(): string {
  return new Date().toISOString()
}

function emptyStage(key: StageKey): StageEvidence {
  return { stage: key, status: 'waiting', reading: null, events: [], updatedAt: nowIso() }
}

export function snapshotThreshold(t: Threshold): ThresholdSnapshot {
  return { id: t.id, code: t.code, name: t.name, limits: { ...t.limits }, signedBy: t.signedBy, signedAt: t.signedAt }
}

export function getThreshold(state: LoadCheckState, id: string): Threshold | undefined {
  return state.thresholds.find((t) => t.id === id)
}

/** 当前可用于新开核查的签收阈值：优先最近签收且未被更正的标准。 */
export function latestSignedThreshold(state: LoadCheckState): Threshold | undefined {
  const signed = state.thresholds.filter((t) => t.status === '已签收' || t.status === '已发布')
  return [...signed].sort((a, b) => (a.signedAt < b.signedAt ? 1 : -1))[0]
}

export interface CreateThresholdInput {
  name: string
  code?: string
  signedBy: string
  limits: ThresholdLimits
  note?: string
}

function validateLimits(limits: Partial<ThresholdLimits>): ThresholdLimits {
  const result = {} as ThresholdLimits
  for (const key of STAGE_KEYS) {
    const value = Number(limits[key])
    if (!Number.isFinite(value) || value < 0) {
      throw new Error(`阶段「${key}」的阈值字节数必须是非负整数`)
    }
    result[key] = Math.floor(value)
  }
  return result
}

export function createThreshold(input: CreateThresholdInput): Threshold {
  let created!: Threshold
  updateState((state) => {
    const limits = validateLimits(input.limits)
    const id = nextId(state, 'THR')
    const code = input.code?.trim() || `STD-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${id.slice(-4)}`
    created = {
      id,
      code,
      name: input.name.trim(),
      limits,
      signedBy: input.signedBy.trim() || '值班人',
      signedAt: nowIso(),
      status: '已签收',
      createdAt: nowIso(),
      note: input.note?.trim() || undefined,
    }
    state.thresholds.push(created)
  })
  return created
}

/**
 * 值班人更正标准：旧阈值保持已签收事实（不可变、可复核签收时间），
 * 新阈值以「已签收」落账并取代旧标准；旧单仍冻结旧快照继续办结。
 */
export function correctThreshold(oldThresholdId: string, input: CreateThresholdInput): { old: Threshold; next: Threshold } {
  let oldRef!: Threshold
  let nextRef!: Threshold
  updateState((state) => {
    const old = getThreshold(state, oldThresholdId)
    if (!old) throw new Error(`找不到原阈值 ${oldThresholdId}`)
    const limits = validateLimits(input.limits)
    const id = nextId(state, 'THR')
    const next: Threshold = {
      id,
      code: input.code?.trim() || `${old.code}-R${state.seq}`,
      name: input.name.trim() || `更正标准（基于 ${old.code}）`,
      limits,
      signedBy: input.signedBy.trim() || old.signedBy,
      signedAt: nowIso(),
      status: '已签收',
      createdAt: nowIso(),
      note: input.note?.trim() || `更正自 ${old.id}（${old.code}，签收于 ${old.signedAt}）`,
    }
    old.status = '已更正'
    old.supersededBy = next.id
    state.thresholds.push(next)
    oldRef = old
    nextRef = next
  })
  return { old: oldRef, next: nextRef }
}

export function publishThreshold(thresholdId: string, releasedVersion: string): Threshold {
  let updated!: Threshold
  updateState((state) => {
    const t = getThreshold(state, thresholdId)
    if (!t) throw new Error(`找不到阈值 ${thresholdId}`)
    t.status = '已发布'
    t.releasedVersion = releasedVersion.trim()
    updated = t
  })
  return updated
}

export interface CreateOrderInput {
  reportRowId?: number | null
  reportTitle: string
  reportVersion: string
  thresholdId?: string
  mode?: CheckMode
  createdBy?: string
  note?: string
  rerunOf?: string
}

export function createOrder(input: CreateOrderInput): CheckOrder {
  let createdId = ''
  updateState((state) => {
    const threshold = (input.thresholdId ? getThreshold(state, input.thresholdId) : undefined) ?? latestSignedThreshold(state)
    if (!threshold) throw new Error('还没有已签收的阈值，无法发起首次访问核查')
    const id = nextId(state, 'CHK')
    createdId = id
    const order: CheckOrder = {
      id,
      token: id,
      mode: input.mode ?? 'first-visit',
      reportRowId: input.reportRowId ?? null,
      reportTitle: input.reportTitle,
      reportVersion: input.reportVersion,
      thresholdId: threshold.id,
      thresholdSnapshot: snapshotThreshold(threshold),
      status: '进行中',
      stages: {
        'workbench.first-open': emptyStage('workbench.first-open'),
        'atlas.first-open': emptyStage('atlas.first-open'),
        'atlas.along': emptyStage('atlas.along'),
      },
      receipts: [],
      result: null,
      createdAt: nowIso(),
      createdBy: input.createdBy?.trim() || '值班人',
      completedAt: null,
      rerunOf: input.rerunOf,
      note: input.note,
    }
    order.receipts.push({
      id: `RCPT-${id}-INIT`,
      orderId: id,
      seq: 0,
      kind: 'init',
      at: order.createdAt,
      message: `已按阈值 ${threshold.code}（签收时间 ${threshold.signedAt}）发起${order.mode === 'normal-rerun' ? '正常线速复核' : '首次访问核查'}，等待各入口阶段的真实浏览器读数。`,
      threshold: order.thresholdSnapshot,
      stageStatuses: snapshotStageStatuses(order),
      readings: snapshotReadings(order),
    })
    state.orders.push(order)
    state.active = { orderId: id, at: order.createdAt }
  })
  setActiveOrder(createdId)
  return getOrder(createdId)!
}

export function getOrder(orderId: string): CheckOrder | undefined {
  return readState().orders.find((o) => o.id === orderId)
}

export function listOrders(): CheckOrder[] {
  return [...readState().orders].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
}

export function listThresholds(): Threshold[] {
  return [...readState().thresholds].sort((a, b) => (a.signedAt < b.signedAt ? 1 : -1))
}

function snapshotStageStatuses(order: CheckOrder): Record<StageKey, StageEvidence['status']> {
  return Object.fromEntries(STAGE_KEYS.map((k) => [k, order.stages[k].status])) as Record<StageKey, StageEvidence['status']>
}

function snapshotReadings(order: CheckOrder): Receipt['readings'] {
  return Object.fromEntries(
    STAGE_KEYS.map((k) => [
      k,
      order.stages[k].reading
        ? { bytes: order.stages[k].reading!.bytes, url: order.stages[k].reading!.url, measuredAt: order.stages[k].reading!.measuredAt }
        : { bytes: null, url: null, measuredAt: null },
    ]),
  ) as Receipt['readings']
}

function appendStageEvent(stage: StageEvidence, type: StageEvidence['events'][number]['type'], message: string, detail?: Record<string, unknown>) {
  stage.events.push({ at: nowIso(), type, message, detail })
  stage.updatedAt = nowIso()
}

/** 入口页取证总线回报「沿线点击已发出」：这是请求在途的真实信号，不是 0 B。已办结单封存，不再回写。 */
export function markStageClickStarted(orderId: string, stage: StageKey, detail?: Record<string, unknown>): CheckOrder | undefined {
  let result: CheckOrder | undefined
  updateState((state) => {
    const order = state.orders.find((o) => o.id === orderId || o.token === orderId)
    if (!order || order.status === '已办结') return
    const s = order.stages[stage]
    if (s.status === 'measured') return // 已有实测，不被迟到的点击事件覆盖
    s.status = 'in-flight'
    s.clickAt = s.clickAt ?? nowIso()
    s.requestStartedAt = nowIso()
    appendStageEvent(s, 'click-started', '已点击「查看沿线剖面」，动态分片请求已发出，等待浏览器传输完成。', detail)
    appendStageEvent(s, 'request-started', 'Resource Timing 尚未落账，阶段按等待中处理。', detail)
    order.status = '等待证据'
    result = order
  })
  return result ? readState().orders.find((o) => o.id === result!.id) : undefined
}

/** 入口页回报真实 Resource Timing 读数。同一页面同一条读数的重复回报（观察器+点击回调、多次轮询）幂等忽略。 */
export function applyStageReading(orderId: string, stage: StageKey, reading: ScriptReading): CheckOrder | undefined {
  let found = false
  updateState((state) => {
    const order = state.orders.find((o) => o.id === orderId || o.token === orderId)
    if (!order) return
    found = true
    // 办结即封存：迟到/重复的后台取证不得改写已冻结的阶段读数与结论。
    if (order.status === '已办结') return
    const s = order.stages[stage]
    const sameReading =
      s.status === 'measured' &&
      s.reading &&
      s.reading.pageSessionId === reading.pageSessionId &&
      s.reading.bytes === reading.bytes &&
      s.reading.url === reading.url
    if (sameReading) return
    s.status = 'measured'
    s.reading = reading
    s.updatedAt = nowIso()
    appendStageEvent(s, 'resource-measured', `已采集真实脚本传输 ${reading.bytes} B（${reading.url}）。`, {
      transferSize: reading.bytes,
      resourceCount: reading.resourceCount,
    })
    state.evidence.push({
      id: nextId(state, 'EV'),
      orderId: order.id,
      stage,
      pageSessionId: reading.pageSessionId,
      at: reading.measuredAt,
      reading,
    })
    const session = state.pageSessions.find((p) => p.id === reading.pageSessionId)
    if (session) session.lastSeenAt = nowIso()
    // 所有阶段都齐了才回到进行中可办结；否则保持等待证据。
    if (STAGE_KEYS.every((k) => order.stages[k].status === 'measured')) {
      order.status = '进行中'
    } else {
      order.status = '等待证据'
    }
  })
  return found ? getOrder(orderId) : undefined
}

export function registerPageSession(input: { id: string; entry: 'workbench' | 'atlas'; orderId: string | null; url: string }): void {
  updateState((state) => {
    const existing = state.pageSessions.find((p) => p.id === input.id)
    if (existing) {
      existing.lastSeenAt = nowIso()
      if (input.orderId) existing.orderId = input.orderId
      return
    }
    state.pageSessions.push({
      id: input.id,
      entry: input.entry,
      orderId: input.orderId,
      url: input.url,
      openedAt: nowIso(),
      lastSeenAt: nowIso(),
    })
  })
}

function evaluate(order: CheckOrder): CheckResult {
  const stageResults = {} as CheckResult['stageResults']
  let pass = true
  for (const key of STAGE_KEYS) {
    const s = order.stages[key]
    const limit = order.thresholdSnapshot.limits[key]
    if (s.status !== 'measured' || !s.reading) {
      stageResults[key] = { bytes: null, limit, status: s.status, conclusion: '等待中' }
      pass = false
      continue
    }
    const bytes = s.reading.bytes
    const ok = bytes <= limit
    if (!ok) pass = false
    stageResults[key] = { bytes, limit, status: 'measured', conclusion: ok ? '达标' : '未达标' }
  }
  return {
    pass,
    overall: pass ? '达标' : '未达标',
    stageResults,
    evaluatedAt: nowIso(),
    thresholdId: order.thresholdSnapshot.id,
    thresholdSignedAt: order.thresholdSnapshot.signedAt,
  }
}

function waitingMessage(order: CheckOrder): string {
  const pending = STAGE_KEYS.filter((k) => order.stages[k].status !== 'measured')
  const parts = pending.map((k) => {
    const s = order.stages[k]
    if (s.status === 'in-flight') {
      const url = k === 'atlas.along' ? 'profile.js（沿线分片）' : '脚本'
      return `${k}：${url} 点击/请求仍在等待完成（已发出，尚无实测字节，不能记为 0 B）`
    }
    if (s.status === 'error') return `${k}：脚本采集失败`
    return `${k}：尚未取得该阶段的真实浏览器读数`
  })
  return `第 ${order.receipts.filter((r) => r.kind === 'submit-waiting').length + 1} 次提交未办结——${parts.join('；')}。本回执保留等待现场，不能用其他入口或其他核查单的读数替代。`
}

/**
 * 提交核查：
 * - 任一阶段缺真实读数 → 追加「等待回执」（不可变），单号保持未办结；
 * - 三阶段读数齐备 → 用本单冻结的原签收阈值判定，追加办结回执，订单办结。
 */
export function submitOrder(orderId: string): SubmitOutcome {
  let outcome!: SubmitOutcome
  updateState((state) => {
    const order = state.orders.find((o) => o.id === orderId)
    if (!order) throw new Error(`找不到核查单 ${orderId}`)

    if (order.status === '已办结' && order.result) {
      const receipt = order.receipts[order.receipts.length - 1]
      outcome = { ok: true, completed: true, order, receipt, message: `核查单 ${order.id} 已办结（${order.result.overall}），回执不可重复办结。` }
      return
    }

    const seq = order.receipts.length
    const allMeasured = STAGE_KEYS.every((k) => order.stages[k].status === 'measured' && order.stages[k].reading)

    if (!allMeasured) {
      const waitingCount = order.receipts.filter((r) => r.kind === 'submit-waiting').length + 1
      const receipt: Receipt = {
        id: `RCPT-${order.id}-W${waitingCount}`,
        orderId: order.id,
        seq,
        kind: 'submit-waiting',
        at: nowIso(),
        message: waitingMessage(order),
        threshold: order.thresholdSnapshot,
        stageStatuses: snapshotStageStatuses(order),
        readings: snapshotReadings(order),
      }
      order.receipts.push(receipt)
      order.status = '等待证据'
      outcome = {
        ok: true,
        completed: false,
        order,
        receipt,
        message: receipt.message,
      }
      return
    }

    const result = evaluate(order)
    order.result = result
    order.status = '已办结'
    order.completedAt = result.evaluatedAt
    const receipt: Receipt = {
      id: `RCPT-${order.id}-DONE`,
      orderId: order.id,
      seq,
      kind: 'submit-complete',
      at: result.evaluatedAt,
      message: `首次访问核查办结：三阶段均取得真实浏览器传输读数，按原签收阈值 ${order.thresholdSnapshot.code}（签收时间 ${order.thresholdSnapshot.signedAt}）判定为「${result.overall}」。首次等待回执已保留在本单回执链中。`,
      threshold: order.thresholdSnapshot,
      stageStatuses: snapshotStageStatuses(order),
      readings: snapshotReadings(order),
      result,
    }
    order.receipts.push(receipt)
    outcome = {
      ok: true,
      completed: true,
      order,
      receipt,
      message: `核查单 ${order.id} 已办结：${result.overall}`,
    }
  })
  const fresh = getOrder(orderId)!
  return { ...outcome, order: fresh }
}
