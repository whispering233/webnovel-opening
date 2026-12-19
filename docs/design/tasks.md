# 任务卡片

### T02 后台番茄总榜采集接入与文案
- **目标**：后台榜单采集支持番茄四榜：`collectible` 由 `isCollectibleBoard` 唯一判定（移除 `collectRankPeriod` 对 `sourceUrlTemplate` 的前置拒绝）；仅在命中 DaoSearch API 适配器时按需解析 `DAO_SEARCH_*` 配置并注入 `httpGet`/缓存目录（`root/.data/daosearch`）与 `now`；DaoSearch 错误统一映射（429 读取响应头 `retry-after`，无则 60，返回 1008；缺 key/响应异常/其他返回 1007）；起点采集在无 DaoSearch key 时保持正常；前端采集文案改为「最多 top100（榜单不足取全部）」并移除「采集约 40–55 秒」。
- **改动范围**：`apps/admin/src/server/rank-service.ts`、`apps/admin/src/server/app.ts`、`apps/admin/src/server/source-service.ts`（仅共享错误映射如需）、`apps/admin/src/server/app.test.ts`、`apps/admin/src/web/components/ranks/CollectPanel.tsx`、`apps/admin/src/web/pages/RanksPage.tsx`；不改 `scripts/collect/**`、不改 `apps/admin/src/web` 其余文件
- **依赖**：无
- **验收**：
  1. `pnpm --filter ./apps/admin test` 全绿，新增用例覆盖：番茄四榜 `collectible=true`、gifts/recommend 不再出现在 `boards`；注入假 `httpGet` 的番茄 `POST /ranks/collect` 成功写出、同轮重采零 diff、收缩拒绝 1006、缺 key/响应异常 1007、429 `retryAfter` 透传 1008、滚动榜传 `period` 返回 1001；无 DaoSearch key 时起点采集回归通过；`/ranks` 与 `/books/from-rank` 既有用例不回归
  2. `pnpm --filter ./apps/admin build`、`pnpm typecheck` 全绿；`CollectPanel.tsx` 含「最多 top100」且不含「固定采集 top100」「40–55 秒」，`RanksPage.tsx` 不含「单期 top100」
- **回滚**：`git revert <sha>`；不改数据库结构，无数据迁移
- **参考**：`docs/api/10-api-admin.md#post-rankscollect`、`docs/design/30-admin.md#排行榜`

### T03 书目草稿作者待补、滚动榜字段与 CLI 稳定键
- **目标**：从榜单生成书目草稿时：缺少平台作者 ID 且作者名未命中已有作者（含 `platformAuthorName` 为空）→ 生成 `authors: []` 并在 `notes` 标注「作者待补」（不发起外部请求），名称命中已有作者正常绑定，`book.sourceKind` 取快照记录 `sourceKind`（api/crawl/manual）；滚动/无周期榜的 created/linked 结果返回 `periodKey: null` 与 `snapshotDate`（周期榜 `periodKey` 非空、`snapshotDate: null`）；CLI `data:books` 新增 `--platform-id <id>` + `--platform-book-id <平台书号>` 稳定键定位（与 `--from-rank <书名>` 二选一，缺一/同时提供/空值报错），并按 `bookFileSchema` 校验。
- **改动范围**：`scripts/collect/book-draft.ts`、`scripts/collect/books.ts`、`scripts/collect/self-test.ts`、`apps/admin/src/server/rank-service.ts`、`apps/admin/src/server/app.test.ts`；不改采集核心与前端
- **依赖**：T02
- **验收**：
  1. `pnpm data:collect:test`、`pnpm --filter ./apps/admin test` 全绿，新增用例覆盖：缺平台作者 ID 且名称未命中/作者名为空 → created `authors: []` + `notes` 含「作者待补」+ `authorId=null`；名称命中已有作者正常绑定；`sourceKind` 取记录来源；滚动榜 created/linked 返回 `periodKey=null` + `snapshotDate`，周期榜返回 `periodKey` + `snapshotDate=null`；CLI 参数解析（平台键定位成功、`--from-rank` 与平台键互斥、缺 `--slug`、缺平台键之一报错）
  2. `pnpm typecheck` 全绿
- **回滚**：`git revert <sha>`；不改数据库结构，无数据迁移
- **参考**：`docs/design/10-pipeline.md#83-由榜单快照生成书目草稿`、`docs/api/10-api-admin.md#post-booksfrom-rank`
