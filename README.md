# 资源拆包站

登记模块拆包记录，核对分片前后的加载体积与下载耗时变化。

界面使用 Vue 3 + Vite + TypeScript。业务数据由
`frontend/src/data/` 下的本地数据层提供：首次打开用示例数据播种，之后的登记、筛选与状态流转
结果都持久化在浏览器 `localStorage` 里，刷新或重开浏览器都还在。dev server 已关掉自动打开页面，
启动后按终端打印的地址手工打开。

## 目录结构

```text
.
├── frontend/                 Vue 3 + Vite + TypeScript 前端（唯一运行单元）
│   ├── src/views/WorkbenchView.vue|tsx  全部模块共享工作台
│   ├── src/domain/           每个模块独立数据计算与状态逻辑
│   ├── src/api/local-service.ts   本地数据服务：列表、筛选、动作流转、导出
│   ├── src/data/             模块元数据 / 示例数据 / localStorage 持久化
│   └── vite.config.ts        dev server 配置（open: false，无 /api 代理）
├── .gitignore
└── docker-compose.yml
```

## 启动

```bash
cd frontend
npm ci
npm run dev
```

前端默认监听 `http://127.0.0.1:5173/`，dev server 不会自动打开浏览器，需要自己访问。

生产构建：

```bash
cd frontend
npm run build
```

## 业务模块

| 模块 | 目录 | 业务对象 | 主要字段 |
| --- | --- | --- | --- |
| 模块登记 | `module` | 模块登记 | 模块路径、导出符号、依赖数量 |
| 拆分策略 | `split` | 拆分策略 | 策略名称、分割依据、产出数量 |
| 导入图谱 | `imports` | 导入图谱 | 源模块、目标模块、导入方式 |
| 公共抽离 | `shared` | 公共抽离 | 抽离模块、复用次数、抽离体积 |
| 供应商库 | `vendor` | 供应商库 | 库名、版号、按需状态 |
| 入口清单 | `entry` | 入口清单 | 入口路径、挂载路由、首次加载 |
| 动态导入 | `dynamic` | 动态导入 | 目标模块、导入条件、触发方式 |
| 体积统计 | `size` | 体积统计 | 分片编号、压缩前、压缩后 |
| 死码检测 | `dead` | 死码检测 | 文件路径、函数名、引用链 |
| 循环依赖 | `cycled` | 循环依赖 | 起始模块、循环路径、依赖长度 |
| CSS抽离 | `extract` | CSS抽离 | 样式文件、提取规则、生成路径 |
| 文件名哈希 | `hashes` | 文件名哈希 | 原始路径、哈希算法、指纹字符 |
| 运行时块 | `runtime` | 运行时块 | 块标识、包含清单、更新标记 |
| 异步分块 | `async_chunk` | 异步分块 | 分块名称、触发路由、预加载标记 |
| 源码映射 | `sourcemap` | 源码映射 | 源映射文件、映射类型、覆盖模块 |
| 拆包报告 | `report2` | 拆包报告 | 报告标题、分析版本、改善建议 |
| 版本对比 | `compare2` | 版本对比 | 基准版本、对比版本、体积差异 |
| 压缩实验 | `brotli` | 压缩实验 | 算法名称、原体积、压缩体积 |

## 约定

- 所有模块共享 `frontend/src/views/WorkbenchView.vue|tsx`，读写统一走
  `frontend/src/api/local-service.ts`。
- 字段、状态、动作与流转目标集中在 `frontend/src/data/modules.ts`；示例数据在
  `frontend/src/data/seed.ts`。
- 状态流转由 `local-service.ts` 统一落盘，模块级字段校验和动作规则在
  `frontend/src/domain/<模块>.ts`，共享页面不写业务判断。
- 想回到初始数据：清掉浏览器里 `chunk-station:entries` 这一项，或调用 `resetModule(模块)`。

## 生产入口实际加载阈值核对（入口清单 × 拆包报告）

入口清单只登记「首次加载类型」。`/report2` 拆包报告页内的
**生产入口 · 实际加载阈值核对**面板（也可直接访问 `/load-check`，入口清单页有桥接卡）
把两个真实生产入口、三个浏览器阶段分开取证，拆包报告必须取得真实证据才能办结一次首次访问核查：

| 入口 | 页面 | 阶段 | 脚本口径 |
| --- | --- | --- | --- |
| 工作台 | `/`（Vue 站，`index.html`） | `workbench.first-open` | 首开静态模块图全部脚本的 `PerformanceResourceTiming.transferSize` 合计（dev 含 Vite 转换模块，prod 为 `assets/app-*.js` 等哈希包） |
| 图册 | `/desk.html`（现场路线图册） | `atlas.first-open` | 首开入口脚本 `desk.js`（prod：`assets/desk-*.js`） |
| 图册 | `/desk.html` | `atlas.along` | 点击「查看沿线剖面」才动态 `import()` 的 `profile.js`（dev：`/profile.js`，prod：`assets/profile-*.js`） |

关键规则：

- **真实证据**：字节取自浏览器 Resource Timing 的 `transferSize`（线路传输字节，含响应头与压缩），
  同时保留 `encodedBodySize` / `decodedBodySize`、URL、耗时、采集时间与页面会话。
- **等待不是 0 B**：沿线点击已发出但脚本未完成时，阶段为 `in-flight`、读数为 `null`，
  界面与回执显示「等待中（null，未记 0 B）」；提交核查会追加一条不可变的
  「提交 · 等待回执」，不会办结，也不能用工作台或其他核查单的读数替代。
- **阈值签收与更正**：阈值标准含三个阶段的字节上限、签收人与**签收时间**，签收后不可变；
  值班人「更正标准」会生成新的已签收阈值并把旧阈值标记为「已更正」（保留签收事实），
  还可「发布为新版本标准」。每份核查单在发起时**冻结**当时阈值快照（含签收时间），
  之后标准被更正/发布都不影响旧单判定。
- **办结与回执链**：三阶段读数齐备后「提交核查」才按本单冻结阈值判定达标/未达标并办结，
  回执链依次保留 `发起回执 → 等待回执（可多次）→ 办结回执`；办结单封存，迟到取证不改写结论。
- **跨标签取证**：核查单生成单号 `CHK-####`（同时是证据令牌）。面板的
  「打开工作台/图册核查页（带单号）」会以 `?lc=<单号>` 打开入口页；入口页取证总线
  （`frontend/load-check-bus.js`，由 `desk.html` 与 `desk.js` 接入；Vue 侧为
  `src/load-check/entry-bus.ts`）把读数写入同一个 localStorage 键
  `chunk-station:load-check:v1`，报告页轮询 + `storage` 事件实时刷新。
  无令牌时回落到最近活动核查单（`chunk-station:load-check:active`）。
- **正常线速复核**：已办结单可「正常线速再核对」生成 `normal-rerun` 复核单，
  在不挂起、不节流的正常线速下重新采集首开与点击读数。
- **编程接口**：Vue 页面控制台可用 `window.ChunkStationLoadCheck`
  （`createThreshold / correctThreshold / publishThreshold / createOrder / submitOrder /
  listOrders / getOrder / collectWorkbenchNow / resetAll`）；图册原生页暴露
  `window.__LC_BUS__`（`collectStage / clickBegin / clickComplete`）。
  注意图册脚本传输受 dev/prod 与压缩影响：dev 下 Vite 追加内联 sourcemap，
  prod 下 `vite preview` 对资产启用 gzip，阈值按实际 `transferSize` 口径设定。

典型核查走查：签收旧阈值 → 选择已签收阈值的拆包报告发起核查（自动采集本页工作台首开读数）
→ 打开图册核查页并点击沿线（可在自动化中用网络闸门暂缓 `profile.js`）→
提交时得到保留的等待回执 → 放行脚本、旧图册自动回传实测 → 重开报告再次提交即按原阈值办结；
随后用更正阈值另开核查、让新图册同一脚本地址先完成，同一字节数会在两份阈值下得出不同达标结论；
最后用「正常线速再核对」复核首开与点击，并分别复核已结束的旧报告与新发布阈值。
