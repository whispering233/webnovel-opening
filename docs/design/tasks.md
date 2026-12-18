# 任务卡片

当前待执行卡片见下。任务卡片规则见根目录 [`AGENTS.md`](../../AGENTS.md)。

### T01 榜单配置扩展与周期类型
- **目标**：`data/library/platforms.json` 登记 11 个平台首批 43 个榜单（每平台 2–4 个，起点月票榜保持首位，新增榜仅读侧登记且 `sourceUrlTemplate` 为 `null`）；`platform_board.periodType` 支持 `week`；`data:check` 校验重复 `board.id` 与 `(platformId, boardKind, genderChannel, categoryScope)` 唯一键。
- **改动范围**：`packages/schema/src/dictionaries.ts`、`packages/schema/src/check.ts`、`scripts/data-check/self-test.ts`、`data/library/platforms.json`；不改榜单快照与前端。
- **依赖**：无
- **验收**：
  1. `pnpm data:check --ci` 与 `pnpm data:check:test` 全绿；`platforms.json` 共 43 个榜，覆盖 11 平台且每平台 2–4 个，`qidian-monthly-ticket` 在首位，`qidian-new-book` 的 `periodType=week`，其余新增榜 `sourceUrlTemplate` 为 `null`。
  2. `data:check:test` 新增用例覆盖：含 `week` 榜的配置通过；重复 `board.id` 与重复唯一键分别报错。
  3. `pnpm typecheck` 通过。
- **回滚**：`git revert <sha>`；仅回滚榜单配置与校验，无数据迁移。
- **参考**：`docs/db/10-db-library.md`「platform_board 榜单类型」、`docs/design/30-admin.md`「排行榜 · 榜单配置与能力」

### T02 榜单服务端能力与历史接口
- **目标**：服务端统一派生 `collectible`（当前仅 `qidian-monthly-ticket` 为真）并拒绝非 collectible 榜采集；`GET /ranks/history` 支持可选 `board` 筛选，返回含 `platformName`/`periods` 的 `boards` 元数据，先过滤后聚合/截断，记录按期号降序、名次升序、来源升序排列。
- **改动范围**：`scripts/collect/collect.ts`、`scripts/collect/self-test.ts`、`apps/admin/src/server/rank-service.ts`、`apps/admin/src/server/app.ts`、`apps/admin/src/server/app.test.ts`。
- **依赖**：T01（榜单配置与 `week` 枚举）
- **验收**：
  1. `pnpm --filter ./apps/admin test`、`pnpm data:collect:test`、`pnpm typecheck` 全绿。
  2. 新增/更新测试覆盖：`GET /ranks` 的 `boards[]` 含派生 `collectible`（仅起点月票榜为 `true`）；非 collectible 月度榜即使有模板，`POST /ranks/collect` 也返回 1001；`GET /ranks/history` 的未知 `board` 返回 1001，`board` 筛选生效且 `matchedBooks`/截断按筛选后计算，`boards[]` 的 `periods` 独立于 `q`/`board` 过滤且包含 `platformName`，多来源排序符合约定。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/design/30-admin.md`「排行榜」、`docs/api/10-api-admin.md`「GET /ranks / GET /ranks/history / POST /ranks/collect」

### T03 榜单页多榜选择与只读能力分层
- **目标**：按期快照页按平台分组选择榜单；可采集榜保留月份选择器、搜索与采集入口；非采集榜/非 `month` 榜不显示期号选择器与采集按钮，显示中性空态且无 CLI 文案；`wn-ranks-selection-v1` 支持非采集/非 `month` 榜 `period: null`，并按 `boards` 元数据规范化选择后保存。
- **改动范围**：`apps/admin/src/web/api.ts`、`apps/admin/src/web/pages/RanksPage.tsx`、`apps/admin/src/web/components/ranks/SnapshotView.tsx`、`apps/admin/src/web/components/ranks/CollectPanel.tsx`、`apps/admin/src/web/components/ranks/rank-display.ts`、`apps/admin/src/web/components/ranks/rank-selection.ts`、`apps/admin/src/web/components/ranks/rank-selection.test.ts`、`apps/admin/src/web/styles/global.css`。
- **依赖**：T02（`/ranks` 返回 `collectible`，`/ranks/history` 类型）
- **验收**：
  1. `pnpm typecheck`、`pnpm --filter ./apps/admin test`、`pnpm --filter ./apps/admin build` 全绿；`rank-selection` 新增用例覆盖可采集月度榜合法期号/默认回退、非采集或非 `month` 榜强制 `period: null`、旧存储值兼容读取；`rank-display` 覆盖 `week`/`rolling` 中文标签。
  2. 后台页面实测：榜单选择器按平台分组显示「平台 · 榜单名」；选择起点月票榜保留月份选择器、搜索与采集按钮；选择非采集榜（如签约新书榜或飞卢月票榜）不渲染期号选择器与采集按钮，显示「该榜暂不支持后台采集，尚无快照」且无 CLI 文案；页面顶部文案不再写死起点月票榜；刷新后选择偏好按榜单能力恢复。
- **回滚**：`git revert <sha>`；无数据迁移；旧版选择偏好读取到 `period: null` 时回退默认规则。
- **参考**：`docs/design/30-admin.md`「排行榜 · 榜单配置与能力 / 按期快照」、`docs/api/10-api-admin.md`「GET /ranks」、`AGENTS.md` 榜单选择规则

### T04 按书历史榜单筛选、名次曲线与明细
- **目标**：按书历史支持按平台分组的榜单筛选（仅列出有快照的榜、全部榜单常驻）；匹配书在书内按榜单分节，每节渲染手写 SVG 名次折线图与默认收起的「数据明细」折叠表；图表按完整期号轴绘制、缺期与主记录 `rank=null` 断线、单点只画点、同期多来源按 `api > crawl > manual` 取主记录、悬浮仅显示主记录；修复书卡片与表格 rowKey 包含 `boardId`。
- **改动范围**：`apps/admin/src/web/components/ranks/HistoryView.tsx`、`apps/admin/src/web/components/ranks/RankHistoryChart.tsx`、`apps/admin/src/web/components/ranks/rank-history-chart.ts`、`apps/admin/src/web/components/ranks/rank-history-chart.test.ts`、`apps/admin/src/web/styles/global.css`、`apps/admin/package.json`、`docs/design/30-admin.md`（仅页面清单状态列恢复为「已实现」）；不改静态站。
- **依赖**：T03（后端 API 类型与榜单页基础状态）
- **验收**：
  1. `pnpm --filter ./apps/admin test`（含新增 `rank-history-chart.test.ts`）、`pnpm typecheck`、`pnpm --filter ./apps/admin build` 全绿。
  2. 图表纯函数测试覆盖：按 `periods` 建完整期号轴与缺期断线、主记录 `rank=null` 断线、多来源优先级 `api > crawl > manual`、单点只画点、0 个数值点不渲染图表；书内榜单小节顺序与 `boards` 配置顺序一致。
  3. 按 `docs/design/test.md` 手工验收第 9 条按书历史部分实测通过：榜单筛选按平台分组且仅列有快照榜；书内按「平台 · 榜单」分节，默认折线图 + 默认收起数据明细表（期号/名次/来源/采集时间，含多来源与 `rank=null` 记录）；`docs/design/30-admin.md` 页面清单状态已恢复为「已实现」。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/design/30-admin.md`「排行榜 · 按书历史」、`docs/api/10-api-admin.md`「GET /ranks/history」、`docs/design/20-rendering.md`「图表」、`docs/design/test.md` 手工验收第 9 条
