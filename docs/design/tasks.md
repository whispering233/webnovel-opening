# 任务卡片

### T03 书目草稿作者待补、滚动榜字段与 CLI 稳定键
- **目标**：从榜单生成书目草稿时：缺少平台作者 ID 且作者名未命中已有作者（含 `platformAuthorName` 为空）→ 生成 `authors: []` 并在 `notes` 标注「作者待补」（不发起外部请求），名称命中已有作者正常绑定，`book.sourceKind` 取快照记录 `sourceKind`（api/crawl/manual）；滚动/无周期榜的 created/linked 结果返回 `periodKey: null` 与 `snapshotDate`（周期榜 `periodKey` 非空、`snapshotDate: null`）；CLI `data:books` 新增 `--platform-id <id>` + `--platform-book-id <平台书号>` 稳定键定位（与 `--from-rank <书名>` 二选一，缺一/同时提供/空值报错），并按 `bookFileSchema` 校验。
- **改动范围**：`scripts/collect/book-draft.ts`、`scripts/collect/books.ts`、`scripts/collect/self-test.ts`、`apps/admin/src/server/rank-service.ts`、`apps/admin/src/server/app.test.ts`；不改采集核心与前端
- **依赖**：无
- **验收**：
  1. `pnpm data:collect:test`、`pnpm --filter ./apps/admin test` 全绿，新增用例覆盖：缺平台作者 ID 且名称未命中/作者名为空 → created `authors: []` + `notes` 含「作者待补」+ `authorId=null`；名称命中已有作者正常绑定；`sourceKind` 取记录来源；滚动榜 created/linked 返回 `periodKey=null` + `snapshotDate`，周期榜返回 `periodKey` + `snapshotDate=null`；CLI 参数解析（平台键定位成功、`--from-rank` 与平台键互斥、缺 `--slug`、缺平台键之一报错）
  2. `pnpm typecheck` 全绿
- **回滚**：`git revert <sha>`；不改数据库结构，无数据迁移
- **参考**：`docs/design/10-pipeline.md#83-由榜单快照生成书目草稿`、`docs/api/10-api-admin.md#post-booksfrom-rank`
