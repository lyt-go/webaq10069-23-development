// 供 Vue 组件与外部浏览器脚本（含核查脚本）统一调用的门面。
import {
  correctThreshold as coreCorrectThreshold,
  createOrder as coreCreateOrder,
  createThreshold as coreCreateThreshold,
  getOrder,
  listOrders,
  listThresholds,
  publishThreshold as corePublishThreshold,
  submitOrder as coreSubmitOrder,
  type CreateOrderInput,
  type CreateThresholdInput,
} from './core'
import { collectAndReport } from './entry-bus'
import { resetLoadCheckState, readState, subscribeState } from './store'
import type { CheckOrder, Threshold } from './types'

export const LoadCheckService = {
  // 状态
  getState: readState,
  subscribe: subscribeState,
  resetAll: resetLoadCheckState,

  // 阈值标准
  listThresholds,
  getThreshold: (id: string): Threshold | undefined => listThresholds().find((t) => t.id === id),
  createThreshold: (input: CreateThresholdInput) => coreCreateThreshold(input),
  correctThreshold: (oldId: string, input: CreateThresholdInput) => coreCorrectThreshold(oldId, input),
  publishThreshold: (id: string, version: string) => corePublishThreshold(id, version),

  // 核查单
  listOrders,
  getOrder,
  createOrder: (input: CreateOrderInput): CheckOrder => coreCreateOrder(input),
  submitOrder: coreSubmitOrder,

  // 当前工作台文档的真实读数采集
  collectWorkbenchNow: (orderId: string) => collectAndReport(orderId, 'workbench.first-open'),
}

// 暴露给页面控制台 / 外部核查脚本的稳定编程接口。
if (typeof window !== 'undefined') {
  ;(window as unknown as { ChunkStationLoadCheck?: typeof LoadCheckService }).ChunkStationLoadCheck = LoadCheckService
}

export type LoadCheckApi = typeof LoadCheckService
