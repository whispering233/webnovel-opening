# 任务卡片

### T01 下载源适配器契约与 URL 自动路由
- **目标**：下载来源适配器声明 `label`（候选来源标签）、`cleanProfileId`、`matchUrl`（与 URL 归一化为同一谓词）、可选 `search`（实现时必须声明 `searchCooldownMs`）与 `fetchDocument`；注册表支持按 URL 自动路由（多适配器命中取注册顺序首个）、按 id 强制指定、可搜索来源列表与能力查询；qishuxia 适配器使用 `label: 奇书网`、`searchCooldownMs: 30000`，错误区分限流/不可用且错误、进度、`meta.reason` 文案不含站点名；CLI `--source` 可选，省略时按 URL 自动匹配。
- **改动范围**：`scripts/download/**`（含 `self-test.ts`）；不改 `apps/admin/**`、不改数据库结构
- **依赖**：无
- **验收**：
  1. `pnpm data:download:test` 全绿，新增用例覆盖 `matchUrl`（带/不带 `www`、带/不带尾斜杠、域名匹配但路径不匹配、非匹配域名）、`label`/`searchCooldownMs`、结构化限流与不可用错误、URL 自动路由，以及错误/进度/`meta.reason` 不含 `奇书网|qishuxia` 的否定断言
  2. `pnpm typecheck` 全绿；`node scripts/download/index.ts --help` 输出通用下载用法（`--url` 自动匹配、`--source` 可选）且不含站点名
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/design/10-pipeline.md#102-来源适配器与人工兜底`、`docs/api/10-api-admin.md#post-novelsiddownload`

### T02 后台下载接口聚合搜索与 URL 路由
- **目标**：`GET /api/download-capabilities` 只返回 `{ searchable }`；`POST /api/novels/{id}/download/search` 只接收 `{ query }`，并行聚合所有可搜索且未冷却的适配器，按适配器独立维护进程内单飞与冷却，返回全部候选（唯一 `key`、`sourceLabel`、排序、`partial`、`cooldownSeconds`）并处理部分失败/全部 1008/1007/零可搜索适配器 1001；`POST /api/novels/{id}/download` 仅接收 JSON `{ url }` 并按 URL 自动路由适配器，无法匹配返回 1001 通用提示，移除 `source` 与 `manual` 分支；进度响应不含 `source`；服务端对 `GET /books` 的 `sampleReason`、`GET /novels/{id}/acquisition` 的 `reason` 与数据体检的 `meta.reason` 做历史数据兜底脱敏；`AdminAppDeps` 支持注入假适配器以测试多源行为。
- **改动范围**：`apps/admin/src/server/**`（含 `app.test.ts` 与新增服务端辅助模块）；不改 `apps/admin/src/web/**`、不改 `scripts/download/**`
- **依赖**：T01
- **验收**：
  1. `pnpm --filter ./apps/admin test` 全绿，新增/更新用例覆盖：能力查询不泄露来源列表；多适配器聚合不跨源合并、`key` 唯一、`sourceLabel`、匹配排序与同档顺序；部分跳过/失败返回 `partial` 且文案不含站点名；按适配器独立冷却与并发单飞；全部冷却 1008 的 `retryAfterSeconds` 取最小剩余秒数；全部失败 1007；零可搜索适配器 1001；搜索失败计入冷却；`/download` URL 自动路由与未知链接 1001（多余 `source` 忽略）；进度响应不含 `source`；历史含站点名的 `meta.reason` 在展示路径被兜底脱敏且新失败原因不含站点名
  2. `pnpm typecheck` 全绿
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/api/10-api-admin.md#get-download-capabilities`、`docs/api/10-api-admin.md#post-novelsiddownloadsearch`、`docs/design/30-admin.md#单书正文获取与切章`

### T03 后台页面隐藏来源与候选来源标签
- **目标**：单书正文获取页不再展示来源下拉、来源名称、来源页面与站点示例；下载卡片、获取与样本状态、确认弹窗、下载进度、错误提示、手动 URL 区域均不出现站点名；搜索候选表新增「来源」标签列（`sourceLabel`，如「奇书网」），来源只在候选列表展示；候选使用服务端唯一 `key` 作为行标识、单选与预选依据；候选全部保留、跨源不合并；部分来源不可用时显示中性提示；冷却倒计时使用服务端返回的 `cooldownSeconds` / `retryAfterSeconds`；下载与手动 URL 走 `{ url }` 自动路由；前端类型与接口对齐 `/download-capabilities`、聚合搜索与无 `source` 的进度响应。
- **改动范围**：`apps/admin/src/web/**`；不改 `apps/admin/src/server/**`、`scripts/download/**`
- **依赖**：T02
- **验收**：
  1. `pnpm --filter ./apps/admin test`、`pnpm --filter ./apps/admin build`、`pnpm typecheck` 全绿
  2. 源码断言：`apps/admin/src/web/pages/NovelPage.tsx` 与 `apps/admin/src/web/components/novels/DownloadSearchPanel.tsx` 中不出现 `SOURCE_LABELS`、`getDownloadSources`、`qishuxia.com`、`站内搜索有 30 秒间隔`；候选表列定义包含「来源」并使用 `sourceLabel` 与候选 `key`；`NovelPage.tsx` 状态区不渲染来源名称与来源页面
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/design/30-admin.md#单书正文获取与切章`、`docs/design/10-pipeline.md#102-来源适配器与人工兜底`
