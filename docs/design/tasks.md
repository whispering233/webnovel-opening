# 任务卡片

### T05 书目删除能力
- **目标**：`/books` 提供危险删除图标 + Popconfirm；`DELETE /books/{id}` 按约定清理事实源与本机产物、保留榜单历史并解绑 `bookId`、引用阻断 1005 不删任何文件
- **改动范围**：新增 `apps/admin/src/server/book-delete.ts`、`apps/admin/src/server/app.ts`、`apps/admin/src/server/app.test.ts`、`apps/admin/src/web/api.ts`、`apps/admin/src/web/pages/BooksPage.tsx`、`docs/api/00-api-index.md`（DELETE 状态改为已实现）；不改 schema 与其他页面
- **依赖**：无
- **验收**：
  1. `pnpm --filter ./apps/admin test` 全绿，覆盖删除书目/评述/本机语料/切章目录/规则暂存/该书草稿、榜单记录保留且仅 `bookId` 置空、`authors.json` 保留、缺书 1002、Markdown 引用 `{{book:id}}` 或所属观测 `{{obs:...}}` 时 1005 且所有文件不变
  2. `pnpm typecheck` 通过；浏览器 `/books` 可见危险色删除图标与 Popconfirm 删除范围说明，取消不修改文件，确认后列表刷新且该书消失
- **回滚**：`git revert <sha>`；无 schema 迁移，被删事实源文件随 revert 恢复
- **参考**：`docs/api/10-api-admin.md#delete-booksid`、`docs/design/30-admin.md#书目列表`、`docs/design/test.md#手工验收清单`
