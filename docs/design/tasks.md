# 任务卡片

### T03 榜单选择记忆
- **目标**：`/ranks` 恢复上次保存的榜单与期号；非法值/异常/未知榜单回退默认逻辑；切换榜单按新榜单默认期号重置并持久化
- **改动范围**：`apps/admin/src/web/components/ranks/SnapshotView.tsx`、新增 `apps/admin/src/web/components/ranks/rank-selection.ts` 与 `rank-selection.test.ts`、`apps/admin/package.json`（测试脚本纳入新测试）；不改后端与数据
- **依赖**：无
- **验收**：
  1. `pnpm --filter ./apps/admin test` 全绿，覆盖合法 `{boardId, period}` 恢复、缺失/非法/当前月/未来月/未知榜单/读取异常回退默认、切换榜单后保存新榜单默认期号
  2. 浏览器操作：`/ranks` 选择 `2026-10` → 切到 `/books` → 返回 `/ranks` 仍为 `2026-10`，刷新后仍保留
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/design/30-admin.md#排行榜`、`docs/design/test.md#手工验收清单`

### T04 榜单绑定回填与 from-rank 已绑定书目
- **目标**：7 期漏绑记录回填为 `qidian-1010868264`；`from-rank` 命中已有同平台书目时回填所有期/来源绑定并返回 `linked`，不覆盖书目；榜单页提供「已绑定已有书目」结果与打开书目入口；体检将「可绑定但未绑定」归入引用完整性
- **改动范围**：`data/library/ranks/qidian-monthly-ticket-2026-05.json` 至 `qidian-monthly-ticket-2026-11.json`、`scripts/collect/book-draft.ts`、`scripts/collect/books.ts`、`scripts/collect/self-test.ts`、`apps/admin/src/server/rank-service.ts`、`apps/admin/src/server/check-service.ts`、`apps/admin/src/server/app.test.ts`、`apps/admin/src/web/api.ts`、`apps/admin/src/web/components/ranks/SnapshotView.tsx`；不改 schema 与其他数据
- **依赖**：T03（共享 `SnapshotView.tsx`）
- **验收**：
  1. `pnpm data:collect:test` 与 `pnpm --filter ./apps/admin test` 全绿，覆盖 `linked` 回填所有期/来源、不写书目/作者、同 slug 冲突 `skipped`、`/api/check` 将漏绑 warning 归入 `references`
  2. `pnpm data:check --strict` 不再出现 `可绑定但未绑定`，7 期快照中 `platformBookId=1010868264` 的 `bookId` 均为 `qidian-1010868264`
  3. 浏览器 `/ranks` 2026-11 中《诡秘之主》书目状态列为打开书目图标链接；源码/接口结果不再出现「不覆盖人工录入的书目」文案
- **回滚**：`git revert <sha>`；数据仅回填 `bookId`，无 schema 迁移
- **参考**：`docs/design/30-admin.md#从榜单生成书目草稿`、`docs/api/10-api-admin.md#post-booksfrom-rank`、`docs/design/10-pipeline.md#83-由榜单快照生成书目草稿`

### T05 书目删除能力
- **目标**：`/books` 提供危险删除图标 + Popconfirm；`DELETE /books/{id}` 按约定清理事实源与本机产物、保留榜单历史并解绑 `bookId`、引用阻断 1005 不删任何文件
- **改动范围**：新增 `apps/admin/src/server/book-delete.ts`、`apps/admin/src/server/app.ts`、`apps/admin/src/server/app.test.ts`、`apps/admin/src/web/api.ts`、`apps/admin/src/web/pages/BooksPage.tsx`、`docs/api/00-api-index.md`（DELETE 状态改为已实现）；不改 schema 与其他页面
- **依赖**：T04（共享 `apps/admin/src/web/api.ts`、`app.test.ts`）
- **验收**：
  1. `pnpm --filter ./apps/admin test` 全绿，覆盖删除书目/评述/本机语料/切章目录/规则暂存/该书草稿、榜单记录保留且仅 `bookId` 置空、`authors.json` 保留、缺书 1002、Markdown 引用 `{{book:id}}` 或所属观测 `{{obs:...}}` 时 1005 且所有文件不变
  2. `pnpm typecheck` 通过；浏览器 `/books` 可见危险色删除图标与 Popconfirm 删除范围说明，取消不修改文件，确认后列表刷新且该书消失
- **回滚**：`git revert <sha>`；无 schema 迁移，被删事实源文件随 revert 恢复
- **参考**：`docs/api/10-api-admin.md#delete-booksid`、`docs/design/30-admin.md#书目列表`、`docs/design/test.md#手工验收清单`
