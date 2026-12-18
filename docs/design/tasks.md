# 任务卡片

当前待执行卡片见下。任务卡片规则见根目录 [`AGENTS.md`](../../AGENTS.md)。

### T04 按书历史榜单筛选、名次曲线与明细
- **目标**：按书历史支持按平台分组的榜单筛选（仅列出有快照的榜、全部榜单常驻）；匹配书在书内按榜单分节，每节渲染手写 SVG 名次折线图与默认收起的「数据明细」折叠表；图表按完整期号轴绘制、缺期与主记录 `rank=null` 断线、单点只画点、同期多来源按 `api > crawl > manual` 取主记录、悬浮仅显示主记录；修复书卡片与表格 rowKey 包含 `boardId`。
- **改动范围**：`apps/admin/src/web/components/ranks/HistoryView.tsx`、`apps/admin/src/web/components/ranks/RankHistoryChart.tsx`、`apps/admin/src/web/components/ranks/rank-history-chart.ts`、`apps/admin/src/web/components/ranks/rank-history-chart.test.ts`、`apps/admin/src/web/styles/global.css`、`apps/admin/package.json`、`docs/design/30-admin.md`（仅页面清单状态列恢复为「已实现」）；不改静态站。
- **依赖**：无
- **验收**：
  1. `pnpm --filter ./apps/admin test`（含新增 `rank-history-chart.test.ts`）、`pnpm typecheck`、`pnpm --filter ./apps/admin build` 全绿。
  2. 图表纯函数测试覆盖：按 `periods` 建完整期号轴与缺期断线、主记录 `rank=null` 断线、多来源优先级 `api > crawl > manual`、单点只画点、0 个数值点不渲染图表；书内榜单小节顺序与 `boards` 配置顺序一致。
  3. 按 `docs/design/test.md` 手工验收第 9 条按书历史部分实测通过：榜单筛选按平台分组且仅列有快照榜；书内按「平台 · 榜单」分节，默认折线图 + 默认收起数据明细表（期号/名次/来源/采集时间，含多来源与 `rank=null` 记录）；`docs/design/30-admin.md` 页面清单状态已恢复为「已实现」。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/design/30-admin.md`「排行榜 · 按书历史」、`docs/api/10-api-admin.md`「GET /ranks/history」、`docs/design/20-rendering.md`「图表」、`docs/design/test.md` 手工验收第 9 条
