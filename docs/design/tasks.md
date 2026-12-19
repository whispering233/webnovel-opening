# 任务卡片

### T03 后台页面隐藏来源与候选来源标签
- **目标**：单书正文获取页不再展示来源下拉、来源名称、来源页面与站点示例；下载卡片、获取与样本状态、确认弹窗、下载进度、错误提示、手动 URL 区域均不出现站点名；搜索候选表新增「来源」标签列（`sourceLabel`，如「奇书网」），来源只在候选列表展示；候选使用服务端唯一 `key` 作为行标识、单选与预选依据；候选全部保留、跨源不合并；部分来源不可用时显示中性提示；冷却倒计时使用服务端返回的 `cooldownSeconds` / `retryAfterSeconds`；下载与手动 URL 走 `{ url }` 自动路由；前端类型与接口对齐 `/download-capabilities`、聚合搜索与无 `source` 的进度响应。
- **改动范围**：`apps/admin/src/web/**`；不改 `apps/admin/src/server/**`、`scripts/download/**`
- **依赖**：无
- **验收**：
  1. `pnpm --filter ./apps/admin test`、`pnpm --filter ./apps/admin build`、`pnpm typecheck` 全绿
  2. 源码断言：`apps/admin/src/web/pages/NovelPage.tsx` 与 `apps/admin/src/web/components/novels/DownloadSearchPanel.tsx` 中不出现 `SOURCE_LABELS`、`getDownloadSources`、`qishuxia.com`、`站内搜索有 30 秒间隔`；候选表列定义包含「来源」并使用 `sourceLabel` 与候选 `key`；`NovelPage.tsx` 状态区不渲染来源名称与来源页面
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/design/30-admin.md#单书正文获取与切章`、`docs/design/10-pipeline.md#102-来源适配器与人工兜底`
