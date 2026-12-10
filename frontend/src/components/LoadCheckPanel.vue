<template>
  <section class="lc-panel" data-testid="load-check-panel">
    <header class="lc-head">
      <div class="lc-head-text">
        <h3 class="lc-title">生产入口 · 实际加载阈值核对</h3>
        <p class="lc-sub">
          证据来自浏览器 Resource Timing 的<strong>真实脚本传输字节</strong>。两个生产入口（工作台
          <code>/</code>、图册 <code>/desk.html</code>）与三个浏览器阶段分开核对：首开即用脚本 vs
          点击「查看沿线剖面」才请求的 <code>profile.js</code> 分片。请求在途的阶段显示「等待中」，
          <strong>不记 0 B</strong>，也不能拿工作台或其他核查单的读数替代办结。
        </p>
      </div>
      <div class="lc-tabs" role="tablist">
        <button
          v-for="t in tabs"
          :key="t.key"
          type="button"
          class="lc-tab"
          :class="{ active: tab === t.key }"
          :data-testid="`lc-tab-${t.key}`"
          role="tab"
          :aria-selected="tab === t.key"
          @click="tab = t.key"
        >
          {{ t.label }}<span class="lc-tab-count">{{ t.count }}</span>
        </button>
      </div>
    </header>

    <div class="lc-entry-strip" data-testid="lc-entry-strip">
      <a class="lc-entry-chip" href="/" target="_blank" rel="noopener" data-testid="lc-entry-workbench">
        <span class="lc-entry-name">工作台</span>
        <span class="lc-entry-path">/ （资源拆包站）</span>
        <span class="lc-entry-stage">阶段：首开脚本图</span>
      </a>
      <a class="lc-entry-chip" href="/desk.html" target="_blank" rel="noopener" data-testid="lc-entry-atlas">
        <span class="lc-entry-name">图册</span>
        <span class="lc-entry-path">/desk.html （现场路线图册）</span>
        <span class="lc-entry-stage">阶段：首开 desk.js ＋ 沿线 profile.js</span>
      </a>
    </div>

    <p v-if="actionMessage" class="lc-notice" data-testid="lc-action-message">{{ actionMessage }}</p>

    <!-- ============ 发起核查 ============ -->
    <form class="lc-create" data-testid="lc-order-create-form" @submit.prevent="createOrder">
      <div class="lc-create-title">发起首次访问核查（绑定一份已签收阈值的拆包报告）</div>
      <div class="lc-form-grid">
        <label class="lc-field">
          <span>拆包报告（report2）</span>
          <select v-model.number="orderForm.reportRowId" data-testid="lc-order-report">
            <option v-for="r in reportOptions" :key="r.id" :value="r.id">
              #{{ r.id }} {{ r.title }}（{{ r.version }} · {{ r.status }}）
            </option>
          </select>
        </label>
        <label class="lc-field">
          <span>采用阈值标准（签收快照）</span>
          <select v-model="orderForm.thresholdId" data-testid="lc-order-threshold">
            <option value="">最近签收标准（默认）</option>
            <option v-for="t in state.thresholds" :key="t.id" :value="t.id">
              {{ t.code }} {{ t.name }}（{{ t.status }} · {{ fmtTime(t.signedAt) }}）
            </option>
          </select>
        </label>
        <label class="lc-field">
          <span>核查类型</span>
          <select v-model="orderForm.mode" data-testid="lc-order-mode">
            <option value="first-visit">首次访问核查</option>
            <option value="normal-rerun">正常线速再核对</option>
          </select>
        </label>
        <label class="lc-field lc-field-narrow">
          <span>办理人</span>
          <input v-model="orderForm.createdBy" data-testid="lc-order-creator" placeholder="值班人" />
        </label>
      </div>
      <div class="lc-create-actions">
        <button class="btn primary lc-btn" type="submit" data-testid="lc-order-create">发起核查并采集本页工作台读数</button>
        <span class="lc-hint">发起后可通过每张单的「打开图册核查页」带上单号令牌，图册点击与读数会自动回本单。</span>
      </div>
    </form>

    <!-- ============ 核查单 ============ -->
    <div v-if="tab === 'orders'" class="lc-tab-pane">
      <div v-if="!state.orders.length" class="lc-empty" data-testid="lc-orders-empty">
        还没有核查单。请先在「阈值标准」签收阈值，再选择拆包报告发起核查。
      </div>

      <article
        v-for="o in state.orders"
        :key="o.id"
        class="lc-order"
        :data-testid="`lc-order-${o.id}`"
        :data-status="o.status"
        :data-result="o.result?.overall ?? ''"
      >
        <header class="lc-order-head">
          <div class="lc-order-title-line">
            <strong class="lc-order-id" data-testid="lc-order-id">{{ o.id }}</strong>
            <span class="lc-badge" :class="statusBadgeClass(o.status)" data-testid="lc-order-status">{{ o.status }}</span>
            <span class="lc-badge mode">{{ o.mode === 'normal-rerun' ? '正常线速复核' : '首次访问核查' }}</span>
            <span v-if="o.rerunOf" class="lc-badge">复核来源 {{ o.rerunOf }}</span>
            <span v-if="o.result" class="lc-badge" :class="o.result.pass ? 'pass' : 'fail'" data-testid="lc-order-result">
              结论：{{ o.result.overall }}
            </span>
          </div>
          <div class="lc-order-meta">
            <span>拆包报告：{{ o.reportTitle }} ｜ 分析版本 {{ o.reportVersion }}<template v-if="o.reportRowId"> ｜ 记录 #{{ o.reportRowId }}</template></span>
            <span>
              冻结阈值：
              <button type="button" class="lc-link" :data-testid="`lc-order-threshold-link-${o.id}`" @click="openThreshold(o.thresholdId)">
                {{ o.thresholdSnapshot.code }}
              </button>
              ｜ 签收人 {{ o.thresholdSnapshot.signedBy }} ｜ 签收时间 {{ fmtTime(o.thresholdSnapshot.signedAt) }}
            </span>
            <span>发起 {{ fmtTime(o.createdAt) }}<template v-if="o.completedAt"> ｜ 办结 {{ fmtTime(o.completedAt) }}</template></span>
          </div>
        </header>

        <div class="lc-table-wrap">
          <table class="lc-stage-table">
            <thead>
              <tr>
                <th>入口 / 阶段</th>
                <th>脚本地址</th>
                <th class="num">阈值上限</th>
                <th class="num">实测传输字节</th>
                <th>阶段状态 / 结论</th>
                <th>取证时间与页面会话</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="k in STAGE_KEYS" :key="k" :data-testid="`lc-stage-${o.id}-${k}`">
                <td>
                  <div class="lc-stage-name">{{ STAGES[k].name }}</div>
                  <div class="lc-stage-key">{{ k }}</div>
                </td>
                <td class="lc-url-cell">
                  <span v-if="o.stages[k].reading" :title="o.stages[k].reading!.urls.join('\n')">
                    {{ shortUrl(o.stages[k].reading!.url) }}
                    <em v-if="o.stages[k].reading!.resourceCount > 1">（{{ o.stages[k].reading!.resourceCount }} 个脚本合计）</em>
                  </span>
                  <span v-else class="lc-muted">—</span>
                </td>
                <td class="num" :data-testid="`lc-limit-${o.id}-${k}`">{{ o.thresholdSnapshot.limits[k] }} B</td>
                <td class="num" :data-testid="`lc-bytes-${o.id}-${k}`">
                  <template v-if="o.stages[k].reading">
                    <strong>{{ o.stages[k].reading!.bytes }}</strong> B
                    <span class="lc-sub-byte">（线体 {{ fmtBytes(o.stages[k].reading!.encodedBodySize ?? 0) }} / 解压 {{ fmtBytes(o.stages[k].reading!.decodedBodySize ?? 0) }}）</span>
                  </template>
                  <span v-else class="lc-wait-text" data-testid="`lc-waiting-${o.id}-${k}`">等待中（不计 0 B）</span>
                </td>
                <td>
                  <span class="lc-badge" :class="stageBadgeClass(o.stages[k].status)">{{ stageStatusLabel(o.stages[k].status) }}</span>
                  <span
                    v-if="o.result"
                    class="lc-verdict"
                    :class="o.result.stageResults[k].conclusion === '达标' ? 'pass-text' : 'fail-text'"
                  >
                    {{ o.result.stageResults[k].conclusion }}
                  </span>
                </td>
                <td class="lc-time-cell">
                  <template v-if="o.stages[k].reading">
                    {{ fmtTime(o.stages[k].reading!.measuredAt) }}<br />
                    <span class="lc-muted">{{ o.stages[k].reading!.pageSessionId }}</span>
                  </template>
                  <span v-else-if="o.stages[k].requestStartedAt" class="lc-muted">
                    点击/请求始于 {{ fmtTime(o.stages[k].requestStartedAt) }}
                  </span>
                  <span v-else class="lc-muted">尚未触发</span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <div class="lc-order-actions">
          <button type="button" class="btn lc-btn" :data-testid="`lc-collect-workbench-${o.id}`" @click="collectWorkbench(o)">
            采集本页工作台首开读数
          </button>
          <a class="btn lc-btn" :href="workbenchUrl(o)" target="_blank" rel="noopener" :data-testid="`lc-open-workbench-${o.id}`">
            打开工作台核查页
          </a>
          <a class="btn lc-btn" :href="atlasUrl(o)" target="_blank" rel="noopener" :data-testid="`lc-open-atlas-${o.id}`">
            打开图册核查页（带单号）
          </a>
          <button type="button" class="btn primary lc-btn" :data-testid="`lc-submit-${o.id}`" @click="submitOrder(o)">
            提交核查
          </button>
          <button type="button" class="btn ghost lc-btn" :data-testid="`lc-rerun-${o.id}`" @click="rerunNormal(o)">
            正常线速再核对
          </button>
          <button
            type="button"
            class="btn ghost lc-btn"
            :data-testid="`lc-detail-${o.id}`"
            @click="toggleDetail(o.id)"
          >
            {{ expandedId === o.id ? '收起回执链' : `复核回执（${o.receipts.length}）` }}
          </button>
        </div>
        <p v-if="messages[o.id]" class="lc-msg" :class="{ 'lc-msg-ok': lastSubmitOk[o.id] }" data-testid="lc-order-message">
          {{ messages[o.id] }}
        </p>

        <div v-if="expandedId === o.id" class="lc-detail" :data-testid="`lc-detail-body-${o.id}`">
          <div v-if="o.result" class="lc-final-result" :class="o.result.pass ? 'pass-box' : 'fail-box'" data-testid="lc-final-result">
            <strong>办结结论：{{ o.result.overall }}</strong>
            <span>按冻结阈值 {{ o.thresholdSnapshot.code }}（签收于 {{ fmtTime(o.thresholdSnapshot.signedAt) }}）判定；判定时间 {{ fmtTime(o.result.evaluatedAt) }}。</span>
          </div>

          <h4 class="lc-receipt-title">提交回执链（首次等待回执原样保留，只追加不改写）</h4>
          <ol class="lc-receipts">
            <li
              v-for="r in o.receipts"
              :key="r.id"
              class="lc-receipt"
              :class="`receipt-${r.kind}`"
              :data-testid="`lc-receipt-${r.id}`"
            >
              <div class="lc-receipt-head">
                <span class="lc-receipt-kind">{{ receiptKindLabel(r.kind) }}</span>
                <span class="lc-receipt-seq">回执 #{{ r.seq }} ｜ {{ fmtTime(r.at) }}</span>
                <span v-if="r.kind === 'submit-waiting'" class="lc-wait-flag" data-testid="lc-waiting-receipt-flag">
                  首次提交 · 仍在等待的回执（保留）
                </span>
                <span v-if="r.kind === 'submit-complete'" class="lc-done-flag">办结回执</span>
              </div>
              <p class="lc-receipt-message" data-testid="lc-receipt-message">{{ r.message }}</p>
              <div class="lc-receipt-stages">
                <div v-for="k in STAGE_KEYS" :key="k" class="lc-receipt-stage" :data-testid="`lc-receipt-stage-${r.id}-${k}`">
                  <span class="lc-receipt-stage-name">{{ STAGES[k].name }}</span>
                  <strong :class="r.readings[k].bytes === null ? 'lc-wait-text' : ''">
                    {{ r.readings[k].bytes === null ? '等待中（null，未记 0 B）' : `${r.readings[k].bytes} B` }}
                  </strong>
                  <em>{{ stageStatusLabel(r.stageStatuses[k]) }}</em>
                </div>
              </div>
              <div v-if="r.threshold" class="lc-receipt-threshold" data-testid="lc-receipt-threshold">
                核对阈值：{{ r.threshold.id }} / {{ r.threshold.code }}《{{ r.threshold.name }}》｜签收人：{{ r.threshold.signedBy }}
                ｜<strong>签收时间：{{ fmtTime(r.threshold.signedAt) }}</strong>
                ｜上限：工作台 {{ r.threshold.limits['workbench.first-open'] }} B、图册首开 {{ r.threshold.limits['atlas.first-open'] }} B、沿线 {{ r.threshold.limits['atlas.along'] }} B
              </div>
              <div v-if="r.result" class="lc-receipt-verdicts">
                <span v-for="k in STAGE_KEYS" :key="k" class="lc-verdict-chip" :class="r.result.stageResults[k].conclusion === '达标' ? 'pass-chip' : 'fail-chip'">
                  {{ STAGES[k].name }}：{{ r.result.stageResults[k].bytes === null ? '等待中' : `${r.result.stageResults[k].bytes}≤${r.result.stageResults[k].limit}` }} → {{ r.result.stageResults[k].conclusion }}
                </span>
              </div>
            </li>
          </ol>
        </div>
      </article>
    </div>

    <!-- ============ 阈值标准 ============ -->
    <div v-else-if="tab === 'thresholds'" class="lc-tab-pane">
      <form class="lc-threshold-form" data-testid="lc-threshold-form" @submit.prevent="signNewThreshold">
        <div class="lc-create-title">签收新的阈值标准（签收时间落账后不可变；更正请用卡片上的「更正标准」）</div>
        <div class="lc-form-grid">
          <label class="lc-field">
            <span>标准名称</span>
            <input v-model="thresholdForm.name" data-testid="lc-threshold-name" placeholder="如：生产入口首次访问阈值（更正标准）" />
          </label>
          <label class="lc-field lc-field-narrow">
            <span>标准编号（可选）</span>
            <input v-model="thresholdForm.code" data-testid="lc-threshold-code" placeholder="STD-2026-02" />
          </label>
          <label class="lc-field lc-field-narrow">
            <span>签收人 / 值班人</span>
            <input v-model="thresholdForm.signedBy" data-testid="lc-threshold-signer" />
          </label>
          <label class="lc-field lc-field-narrow">
            <span>工作台首开上限 (B)</span>
            <input v-model.number="thresholdForm.workbench" type="number" min="0" data-testid="lc-limit-workbench" />
          </label>
          <label class="lc-field lc-field-narrow">
            <span>图册首开 desk.js 上限 (B)</span>
            <input v-model.number="thresholdForm.atlasFirst" type="number" min="0" data-testid="lc-limit-atlas-first" />
          </label>
          <label class="lc-field lc-field-narrow">
            <span>沿线 profile.js 上限 (B)</span>
            <input v-model.number="thresholdForm.along" type="number" min="0" data-testid="lc-limit-along" />
          </label>
          <label class="lc-field lc-field-wide">
            <span>备注</span>
            <input v-model="thresholdForm.note" data-testid="lc-threshold-note" placeholder="更正原因、口径（transferSize 含响应头）等" />
          </label>
        </div>
        <div class="lc-create-actions">
          <button class="btn primary lc-btn" type="submit" data-testid="lc-threshold-sign">签收阈值</button>
          <span class="lc-hint">最近沿线实测参考：<strong data-testid="lc-last-along-bytes">{{ lastAlongBytes ?? '尚无' }}</strong>{{ lastAlongBytes ? ' B' : '' }}（两份阈值取同一读数即可得出不同达标结论）</span>
        </div>
      </form>

      <div v-for="t in state.thresholds" :key="t.id" class="lc-threshold-card" :id="`lc-threshold-card-${t.id}`"
        :data-testid="`lc-threshold-row-${t.id}`" :data-status="t.status">
        <header class="lc-order-head">
          <div class="lc-order-title-line">
            <strong>{{ t.id }} · {{ t.code }}</strong>
            <span class="lc-badge" :class="thresholdBadgeClass(t.status)" data-testid="lc-threshold-status">{{ t.status }}</span>
            <span v-if="t.supersededBy" class="lc-badge">已被 {{ t.supersededBy }} 更正取代</span>
            <span v-if="t.releasedVersion" class="lc-badge pass">已随版本 {{ t.releasedVersion }} 发布</span>
          </div>
          <div class="lc-order-meta">
            <span>{{ t.name }}</span>
            <span>签收人：{{ t.signedBy }} ｜ <strong data-testid="lc-threshold-signed-at">{{ fmtTime(t.signedAt) }}</strong></span>
            <span v-if="t.note" class="lc-muted">{{ t.note }}</span>
          </div>
        </header>
        <div class="lc-limit-row">
          <div class="lc-limit-item"><span>工作台首开</span><strong data-testid="lc-thr-limit-wb">{{ t.limits['workbench.first-open'] }} B</strong></div>
          <div class="lc-limit-item"><span>图册首开 desk.js</span><strong data-testid="lc-thr-limit-af">{{ t.limits['atlas.first-open'] }} B</strong></div>
          <div class="lc-limit-item"><span>沿线 profile.js</span><strong data-testid="lc-thr-limit-along">{{ t.limits['atlas.along'] }} B</strong></div>
        </div>
        <div class="lc-order-actions">
          <button type="button" class="btn lc-btn" :data-testid="`lc-threshold-correct-${t.id}`" @click="startCorrect(t)">更正标准（生成新签收阈值）</button>
          <template v-if="t.status !== '已发布'">
            <input
              v-model="publishVersion[t.id]"
              class="lc-publish-input"
              placeholder="发布版本，如 2.6.0"
              :data-testid="`lc-publish-version-${t.id}`"
            />
            <button type="button" class="btn ghost lc-btn" :data-testid="`lc-threshold-publish-${t.id}`" @click="publish(t)">发布为新版本标准</button>
          </template>
          <button type="button" class="btn ghost lc-btn" :data-testid="`lc-threshold-review-${t.id}`" @click="thrExpandedId = thrExpandedId === t.id ? null : t.id">
            {{ thrExpandedId === t.id ? '收起复核' : '复核签收信息' }}
          </button>
        </div>
        <div v-if="correction && correction.id === t.id" class="lc-correct-box" data-testid="lc-correct-form">
          <div class="lc-create-title">基于 {{ t.code }} 更正：旧阈值 {{ t.id }} 保留签收事实，新阈值立即签收</div>
          <div class="lc-form-grid">
            <label class="lc-field"><span>新标准名称</span><input v-model="correction.name" data-testid="lc-correct-name" /></label>
            <label class="lc-field lc-field-narrow"><span>编号</span><input v-model="correction.code" data-testid="lc-correct-code" /></label>
            <label class="lc-field lc-field-narrow"><span>签收人</span><input v-model="correction.signedBy" data-testid="lc-correct-signer" /></label>
            <label class="lc-field lc-field-narrow"><span>工作台上限 (B)</span><input v-model.number="correction.workbench" type="number" min="0" data-testid="lc-correct-wb" /></label>
            <label class="lc-field lc-field-narrow"><span>图册首开上限 (B)</span><input v-model.number="correction.atlasFirst" type="number" min="0" data-testid="lc-correct-af" /></label>
            <label class="lc-field lc-field-narrow"><span>沿线上限 (B)</span><input v-model.number="correction.along" type="number" min="0" data-testid="lc-correct-along" /></label>
          </div>
          <div class="lc-create-actions">
            <button type="button" class="btn primary lc-btn" data-testid="lc-correct-submit" @click="submitCorrection(t)">签收更正标准</button>
            <button type="button" class="btn ghost lc-btn" @click="correction = null">取消</button>
          </div>
        </div>
        <div v-if="thrExpandedId === t.id" class="lc-detail" :data-testid="`lc-threshold-detail-${t.id}`">
          <dl class="lc-review-dl">
            <dt>阈值编号</dt><dd>{{ t.id }} / {{ t.code }}</dd>
            <dt>标准名称</dt><dd>{{ t.name }}</dd>
            <dt>签收人</dt><dd>{{ t.signedBy }}</dd>
            <dt>签收时间（不可变）</dt><dd>{{ fmtTime(t.signedAt) }}（{{ t.signedAt }}）</dd>
            <dt>状态流转</dt><dd>{{ t.status }}<template v-if="t.supersededBy"> → 更正新标准 {{ t.supersededBy }}</template><template v-if="t.releasedVersion"> → 发布版本 {{ t.releasedVersion }}</template></dd>
            <dt>阶段上限快照</dt><dd v-for="k in STAGE_KEYS" :key="k">{{ STAGES[k].name }}：{{ t.limits[k] }} B</dd>
          </dl>
          <p class="lc-hint">被核查单冻结引用后，即使本标准被更正或发布，原单仍按此处签收的数值与时间办结与复核。</p>
        </div>
      </div>
    </div>

    <!-- ============ 证据流水 ============ -->
    <div v-else class="lc-tab-pane">
      <div v-if="!state.evidence.length" class="lc-empty" data-testid="lc-evidence-empty">暂无真实读数证据。打开入口页并完成首开/点击后，Resource Timing 读数会出现在这里。</div>
      <div class="table-scroll" v-else>
        <table class="data-table lc-evidence-table" data-testid="lc-evidence-table">
          <thead>
            <tr><th>证据</th><th>核查单</th><th>阶段</th><th class="num">传输字节</th><th>脚本地址</th><th>采集时间</th><th>页面会话</th></tr>
          </thead>
          <tbody>
            <tr v-for="e in [...state.evidence].reverse()" :key="e.id" :data-testid="`lc-evidence-${e.id}`">
              <td>{{ e.id }}</td>
              <td><button type="button" class="lc-link" @click="openOrder(e.orderId)">{{ e.orderId }}</button></td>
              <td>{{ STAGES[e.stage]?.name ?? e.stage }}</td>
              <td class="num"><strong>{{ e.reading.bytes }}</strong> B（{{ e.reading.resourceCount }} 个脚本）</td>
              <td class="lc-url-cell">{{ shortUrl(e.reading.url) }}</td>
              <td>{{ fmtTime(e.at) }}</td>
              <td class="lc-muted">{{ e.pageSessionId }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { listRows } from '@/data/local-store'
import { LoadCheckService } from '@/load-check/service'
import { readState, subscribeState } from '@/load-check/store'
import { STAGES, STAGE_KEYS, type CheckMode, type CheckOrder, type Threshold } from '@/load-check/types'

type TabKey = 'orders' | 'thresholds' | 'evidence'

const tab = ref<TabKey>('orders')
const state = ref(readState())
const expandedId = ref<string | null>(null)
const thrExpandedId = ref<string | null>(null)
const actionMessage = ref('')
const messages = ref<Record<string, string>>({})
const lastSubmitOk = ref<Record<string, boolean>>({})
const publishVersion = ref<Record<string, string>>({})

const reportOptions = computed(() => {
  // 依赖轮询刷新的 state 引用：在同一页通过「登记拆包报告」弹窗新建报告后，下拉也能及时出现。
  void state.value
  return listRows('report2').map((r) => ({
    id: Number(r.id),
    title: String(r['报告标题'] ?? ''),
    version: String(r['分析版本'] ?? ''),
    status: String(r.status ?? ''),
  }))
})

const orderForm = ref<{ reportRowId: number | null; thresholdId: string; mode: CheckMode; createdBy: string }>({
  reportRowId: null,
  thresholdId: '',
  mode: 'first-visit',
  createdBy: '值班人',
})

const thresholdForm = ref({ name: '', code: '', signedBy: '值班人', workbench: 2097152, atlasFirst: 16384, along: 4096, note: '' })
const correction = ref<{ id: string; name: string; code: string; signedBy: string; workbench: number; atlasFirst: number; along: number } | null>(null)

const lastAlongBytes = computed<number | null>(() => {
  let latest: number | null = null
  let latestAt = ''
  for (const o of state.value.orders) {
    const r = o.stages['atlas.along'].reading
    if (r && r.measuredAt > latestAt) {
      latestAt = r.measuredAt
      latest = r.bytes
    }
  }
  return latest
})

const tabs = computed(() => [
  { key: 'orders' as TabKey, label: '核查单', count: state.value.orders.length },
  { key: 'thresholds' as TabKey, label: '阈值标准', count: state.value.thresholds.length },
  { key: 'evidence' as TabKey, label: '证据流水', count: state.value.evidence.length },
])

let timer: number | undefined
let unsubscribe: (() => void) | undefined

function refresh() {
  state.value = readState()
}

onMounted(() => {
  const firstConfirmed = reportOptions.value.find((r) => r.status === '已确认') ?? reportOptions.value[0]
  if (firstConfirmed && orderForm.value.reportRowId === null) orderForm.value.reportRowId = firstConfirmed.id
  unsubscribe = subscribeState(refresh)
  timer = window.setInterval(refresh, 800)
  window.addEventListener('focus', refresh)
})

onUnmounted(() => {
  if (timer) window.clearInterval(timer)
  unsubscribe?.()
  window.removeEventListener('focus', refresh)
})

function fmtTime(iso: string): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })
}

function fmtBytes(n: number): string {
  if (n == null || Number.isNaN(n)) return '—'
  if (n < 1024) return String(n)
  return `${(n / 1024).toFixed(2)} KiB`
}

function shortUrl(url: string): string {
  try {
    const u = new URL(url, window.location.href)
    return u.pathname + (u.search || '')
  } catch {
    return url
  }
}

function stageStatusLabel(status: string): string {
  return ({ waiting: '等待中', 'in-flight': '请求在途', measured: '已实测', error: '采集失败' } as Record<string, string>)[status] ?? status
}

function stageBadgeClass(status: string): string {
  return `badge-${status}`
}

function statusBadgeClass(status: string): string {
  if (status === '已办结') return 'pass'
  if (status === '等待证据') return 'wait'
  return 'run'
}

function thresholdBadgeClass(status: Threshold['status']): string {
  if (status === '已发布') return 'pass'
  if (status === '已更正') return 'wait'
  return 'run'
}

function receiptKindLabel(kind: string): string {
  return ({ init: '发起回执', 'submit-waiting': '提交 · 等待回执', 'submit-complete': '提交 · 办结回执', 'submit-failed': '提交失败', system: '系统回执' } as Record<string, string>)[kind] ?? kind
}

function workbenchUrl(o: CheckOrder): string {
  return `/?lc=${encodeURIComponent(o.id)}&entry=workbench&speed=normal`
}

function atlasUrl(o: CheckOrder): string {
  return `/desk.html?lc=${encodeURIComponent(o.id)}&entry=atlas&speed=normal`
}

function setOrderMessage(id: string, text: string, ok = true) {
  messages.value = { ...messages.value, [id]: text }
  lastSubmitOk.value = { ...lastSubmitOk.value, [id]: ok }
}

function createOrder() {
  const report = reportOptions.value.find((r) => r.id === orderForm.value.reportRowId) ?? reportOptions.value[0]
  if (!report) {
    actionMessage.value = '报告2 中没有可选的拆包报告，请先在「拆包报告」模块登记一份报告。'
    return
  }
  try {
    const order = LoadCheckService.createOrder({
      reportRowId: report.id,
      reportTitle: report.title,
      reportVersion: report.version,
      thresholdId: orderForm.value.thresholdId || undefined,
      mode: orderForm.value.mode,
      createdBy: orderForm.value.createdBy || '值班人',
    })
    // 当前报告页本身就是工作台入口文档，立即读取其真实首开脚本图。
    const reading = LoadCheckService.collectWorkbenchNow(order.id)
    refresh()
    tab.value = 'orders'
    expandedId.value = order.id
    actionMessage.value = `核查单 ${order.id} 已按阈值 ${order.thresholdSnapshot.code} 发起${reading ? `，并采集到本页工作台首开脚本 ${reading.bytes} B（${reading.resourceCount} 个脚本）` : '，工作台读数待采集'}。下一步：打开图册核查页并点击「查看沿线剖面」。`
  } catch (error) {
    actionMessage.value = error instanceof Error ? error.message : '发起核查失败'
  }
}

function collectWorkbench(o: CheckOrder) {
  const reading = LoadCheckService.collectWorkbenchNow(o.id)
  refresh()
  setOrderMessage(
    o.id,
    reading ? `已从当前工作台文档采集真实首开脚本传输 ${reading.bytes} B（${reading.resourceCount} 个脚本合计，含响应头）。` : '当前文档还没有脚本 Resource Timing 条目，请确认页面已完整加载后重试。',
    !!reading,
  )
}

function submitOrder(o: CheckOrder) {
  try {
    const outcome = LoadCheckService.submitOrder(o.id)
    refresh()
    setOrderMessage(o.id, outcome.message, outcome.completed)
    if (outcome.completed) expandedId.value = o.id
  } catch (error) {
    setOrderMessage(o.id, error instanceof Error ? error.message : '提交核查失败', false)
  }
}

function rerunNormal(o: CheckOrder) {
  try {
    const next = LoadCheckService.createOrder({
      reportRowId: o.reportRowId,
      reportTitle: o.reportTitle,
      reportVersion: o.reportVersion,
      thresholdId: o.thresholdId,
      mode: 'normal-rerun',
      createdBy: o.createdBy,
      rerunOf: o.id,
      note: '正常线速再核对：不做暂缓/节流，重新采集首开与沿线点击读数。',
    })
    LoadCheckService.collectWorkbenchNow(next.id)
    refresh()
    tab.value = 'orders'
    expandedId.value = next.id
    setOrderMessage(next.id, `已创建正常线速复核单 ${next.id}（沿用 ${o.thresholdSnapshot.code}）。请用本单的「打开工作台/图册核查页」在正常线速下重新首开并点击沿线。`)
  } catch (error) {
    actionMessage.value = error instanceof Error ? error.message : '创建复核单失败'
  }
}

function signNewThreshold() {
  try {
    const t = LoadCheckService.createThreshold({
      name: thresholdForm.value.name || '生产入口首次访问阈值',
      code: thresholdForm.value.code,
      signedBy: thresholdForm.value.signedBy || '值班人',
      limits: {
        'workbench.first-open': Number(thresholdForm.value.workbench),
        'atlas.first-open': Number(thresholdForm.value.atlasFirst),
        'atlas.along': Number(thresholdForm.value.along),
      },
      note: thresholdForm.value.note,
    })
    refresh()
    thresholdForm.value = { name: '', code: '', signedBy: '值班人', workbench: 2097152, atlasFirst: 16384, along: 4096, note: '' }
    actionMessage.value = `阈值 ${t.code}（${t.id}）已签收，签收时间 ${fmtTime(t.signedAt)}。`
  } catch (error) {
    actionMessage.value = error instanceof Error ? error.message : '签收阈值失败'
  }
}

function startCorrect(t: Threshold) {
  correction.value = {
    id: t.id,
    name: `${t.name}（更正标准）`,
    code: '',
    signedBy: t.signedBy,
    workbench: t.limits['workbench.first-open'],
    atlasFirst: t.limits['atlas.first-open'],
    along: t.limits['atlas.along'],
  }
}

function submitCorrection(old: Threshold) {
  if (!correction.value) return
  try {
    const { next } = LoadCheckService.correctThreshold(old.id, {
      name: correction.value.name,
      code: correction.value.code,
      signedBy: correction.value.signedBy,
      limits: {
        'workbench.first-open': Number(correction.value.workbench),
        'atlas.first-open': Number(correction.value.atlasFirst),
        'atlas.along': Number(correction.value.along),
      },
      note: `值班人更正标准；原阈值 ${old.code} 已签收事实与签收时间保留。`,
    })
    refresh()
    correction.value = null
    actionMessage.value = `更正标准 ${next.code}（${next.id}）已签收；原阈值 ${old.code} 标记为「已更正」但保留其签收时间，旧核查单仍按原快照办结。`
  } catch (error) {
    actionMessage.value = error instanceof Error ? error.message : '更正标准失败'
  }
}

function publish(t: Threshold) {
  const version = (publishVersion.value[t.id] ?? '').trim()
  if (!version) {
    actionMessage.value = '请填写新发布版本号（如 2.6.0）后再发布阈值。'
    return
  }
  try {
    LoadCheckService.publishThreshold(t.id, version)
    refresh()
    actionMessage.value = `阈值 ${t.code} 已发布并随版本 ${version} 启用，可在新发布的核查中选择。`
  } catch (error) {
    actionMessage.value = error instanceof Error ? error.message : '发布阈值失败'
  }
}

function openThreshold(id: string) {
  tab.value = 'thresholds'
  thrExpandedId.value = id
  refresh()
  requestAnimationFrame(() => {
    document.getElementById(`lc-threshold-card-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  })
}

function openOrder(id: string) {
  tab.value = 'orders'
  expandedId.value = id
  refresh()
}

function toggleDetail(id: string) {
  expandedId.value = expandedId.value === id ? null : id
}
</script>

<style scoped>
.lc-panel { background: transparent; margin: 14px 0 22px; }
.lc-head { display: flex; justify-content: space-between; gap: 16px; align-items: flex-start; flex-wrap: wrap; }
.lc-title { font-size: 19px; margin: 0 0 6px; color: #163e32; }
.lc-sub { font-size: 13px; color: #50665e; line-height: 1.7; margin: 0; max-width: 900px; }
.lc-sub code, .lc-entry-path { font-family: 'IBM Plex Mono', monospace; background: #e6ede7; padding: 1px 5px; border-radius: 4px; font-size: 12px; }
.lc-tabs { display: flex; gap: 6px; flex-wrap: wrap; }
.lc-tab { border: 1px solid var(--border, #cfdbd5); background: #fff; border-radius: 999px; padding: 7px 14px; font-size: 13px; cursor: pointer; min-height: 0; }
.lc-tab.active { background: #173c32; border-color: #173c32; color: #fff; font-weight: 700; }
.lc-tab-count { display: inline-block; margin-left: 6px; background: rgba(0,0,0,.08); border-radius: 999px; padding: 0 7px; font-size: 12px; }
.lc-tab.active .lc-tab-count { background: rgba(255,255,255,.22); }
.lc-entry-strip { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 10px; margin: 14px 0; }
.lc-entry-chip { display: flex; flex-direction: column; gap: 3px; background: #fff; border: 1px solid var(--border, #cfdbd5); border-left: 4px solid #708c70; border-radius: 10px; padding: 10px 14px; text-decoration: none; color: inherit; }
.lc-entry-chip:hover { border-color: #175849; }
.lc-entry-name { font-weight: 700; font-size: 14px; color: #163e32; }
.lc-entry-path { font-size: 12px; }
.lc-entry-stage { font-size: 12px; color: #50665e; }
.lc-notice { background: #e7f3ec; border: 1px solid #b9dcc6; color: #163e32; border-radius: 8px; padding: 10px 14px; font-size: 13px; margin: 10px 0; }
.lc-create, .lc-threshold-form, .lc-correct-box { background: #fff; border: 1px solid var(--border, #cfdbd5); border-radius: 12px; padding: 14px 16px; margin: 12px 0; }
.lc-create-title { font-size: 14px; font-weight: 700; color: #344e40; margin-bottom: 10px; }
.lc-form-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 10px 12px; }
.lc-field { display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: #50665e; }
.lc-field input, .lc-field select { font: inherit; border: 1px solid #9eafa4; border-radius: 6px; padding: 8px; background: #fff; color: #192e27; }
.lc-field-wide { grid-column: 1 / -1; }
.lc-create-actions { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; margin-top: 12px; }
.lc-hint { font-size: 12px; color: #50665e; }
.lc-btn { min-height: 36px; font-size: 13px; text-decoration: none; display: inline-flex; align-items: center; }
.lc-empty { background: #fff; border: 1px dashed #9eafa4; border-radius: 10px; padding: 26px; text-align: center; color: #50665e; font-size: 13px; margin: 12px 0; }
.lc-order, .lc-threshold-card { background: #fff; border: 1px solid var(--border, #cfdbd5); border-radius: 12px; padding: 14px 16px; margin: 12px 0; }
.lc-order[data-status='等待证据'] { border-left: 4px solid #d99a2b; }
.lc-order[data-status='已办结'] { border-left: 4px solid #2f8f5b; }
.lc-order-head { display: flex; flex-direction: column; gap: 6px; margin-bottom: 10px; }
.lc-order-title-line { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.lc-order-id { font-family: 'IBM Plex Mono', monospace; font-size: 15px; }
.lc-order-meta { display: flex; flex-direction: column; gap: 2px; font-size: 12px; color: #50665e; }
.lc-link { border: none; background: none; color: #175849; text-decoration: underline; cursor: pointer; padding: 0; font: inherit; }
.lc-badge { display: inline-block; border-radius: 999px; padding: 2px 10px; font-size: 12px; background: #e6ede7; color: #344e40; white-space: nowrap; }
.lc-badge.run { background: #e3edf7; color: #1f5a8f; }
.lc-badge.wait, .badge-in-flight, .badge-waiting { background: #fdf0d9; color: #8a5a12; }
.lc-badge.pass, .badge-measured { background: #e2f3e8; color: #1d6b3e; }
.lc-badge.fail, .badge-error { background: #fbe4e0; color: #a02c1d; }
.lc-badge.mode { background: #eef2f7; color: #334155; }
.lc-table-wrap { overflow-x: auto; border: 1px solid var(--border, #cfdbd5); border-radius: 10px; }
.lc-stage-table { width: 100%; border-collapse: collapse; background: #fff; min-width: 760px; }
.lc-stage-table th, .lc-stage-table td { border-bottom: 1px solid #e4ebe6; padding: 9px 10px; font-size: 12.5px; text-align: left; vertical-align: top; }
.lc-stage-table th { background: #e6ede7; color: #344e40; white-space: nowrap; }
.lc-stage-table .num { text-align: right; white-space: nowrap; }
.lc-stage-name { font-weight: 700; color: #192e27; }
.lc-stage-key { font-family: monospace; font-size: 11px; color: #7a8a82; }
.lc-url-cell { max-width: 260px; word-break: break-all; }
.lc-sub-byte { display: block; color: #7a8a82; font-size: 11px; font-weight: 400; }
.lc-time-cell { font-size: 11.5px; white-space: nowrap; }
.lc-muted { color: #7a8a82; font-size: 11.5px; }
.lc-wait-text { color: #8a5a12; font-weight: 700; }
.pass-text { color: #1d6b3e; font-weight: 700; margin-left: 6px; }
.fail-text { color: #a02c1d; font-weight: 700; margin-left: 6px; }
.lc-order-actions { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 12px; }
.lc-msg { font-size: 12.5px; color: #8a5a12; background: #fdf0d9; border-radius: 8px; padding: 8px 12px; margin: 10px 0 0; }
.lc-msg-ok { color: #1d6b3e; background: #e2f3e8; }
.lc-detail { margin-top: 12px; border-top: 1px dashed var(--border, #cfdbd5); padding-top: 12px; }
.lc-final-result { display: flex; flex-direction: column; gap: 4px; border-radius: 10px; padding: 12px 14px; font-size: 13px; }
.pass-box { background: #e2f3e8; border: 1px solid #b9dcc6; color: #14532d; }
.fail-box { background: #fbe4e0; border: 1px solid #f0c4bb; color: #7f1d1d; }
.lc-receipt-title { font-size: 14px; margin: 14px 0 8px; color: #344e40; }
.lc-receipts { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 10px; }
.lc-receipt { border: 1px solid var(--border, #cfdbd5); border-radius: 10px; padding: 10px 12px; background: #fbfcfb; }
.lc-receipt.receipt-submit-waiting { border-color: #e3c27a; background: #fffaf0; }
.lc-receipt.receipt-submit-complete { border-color: #9cc9ae; background: #f4faf6; }
.lc-receipt-head { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; font-size: 12px; color: #50665e; }
.lc-receipt-kind { font-weight: 700; color: #163e32; }
.lc-wait-flag { background: #d99a2b; color: #fff; border-radius: 999px; padding: 2px 10px; font-size: 11.5px; font-weight: 700; }
.lc-done-flag { background: #2f8f5b; color: #fff; border-radius: 999px; padding: 2px 10px; font-size: 11.5px; font-weight: 700; }
.lc-receipt-message { font-size: 12.5px; line-height: 1.7; margin: 8px 0; }
.lc-receipt-stages { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 8px; }
.lc-receipt-stage { display: flex; flex-direction: column; gap: 2px; background: #fff; border: 1px solid #e4ebe6; border-radius: 8px; padding: 8px 10px; font-size: 12px; }
.lc-receipt-stage-name { color: #50665e; }
.lc-receipt-stage em { font-style: normal; color: #7a8a82; font-size: 11px; }
.lc-receipt-threshold { margin-top: 8px; font-size: 12px; color: #344e40; background: #e6ede7; border-radius: 8px; padding: 8px 10px; line-height: 1.7; }
.lc-receipt-verdicts { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 8px; }
.lc-verdict-chip { font-size: 11.5px; border-radius: 999px; padding: 3px 10px; }
.pass-chip { background: #e2f3e8; color: #1d6b3e; }
.fail-chip { background: #fbe4e0; color: #a02c1d; }
.lc-limit-row { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 8px; margin: 8px 0; }
.lc-limit-item { background: #f6f9f7; border: 1px solid #e4ebe6; border-radius: 8px; padding: 8px 12px; display: flex; justify-content: space-between; gap: 8px; font-size: 12.5px; color: #50665e; }
.lc-publish-input { border: 1px solid #9eafa4; border-radius: 6px; padding: 7px 10px; font: inherit; font-size: 13px; width: 150px; }
.lc-review-dl { display: grid; grid-template-columns: 150px 1fr; gap: 6px 12px; margin: 0; font-size: 13px; }
.lc-review-dl dt { color: #50665e; }
.lc-review-dl dd { margin: 0; }
.lc-evidence-table { font-size: 12.5px; }
@media (max-width: 720px) {
  .lc-review-dl { grid-template-columns: 1fr; }
  .lc-order-actions .btn { flex: 1 1 auto; }
}
</style>
