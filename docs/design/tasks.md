# 任务卡片

> 本批卡片按设计文档（commit `fc07942`）拆分；`docs/db/` 与 `packages/schema` 的变更必须在同一 commit 完成。任务卡片只由主会话修改。

### T08 其余后台页面文案清理与 AntD 控件收口
- **目标**：书目列表、书目编辑、正文列表、数据体检、榜单组件与共享组件清除程序侧技术字段（路径、SHA、mtime、内部字段名、规则版本、接口路径等）；表单控件统一为 Ant Design v6；保留数据体检页的可读文件/字段定位例外。
- **改动范围**：`apps/admin/src/web/pages/BooksPage.tsx`、`apps/admin/src/web/pages/BookEditPage.tsx`、`apps/admin/src/web/pages/NovelListPage.tsx`、`apps/admin/src/web/pages/CheckPage.tsx`、`apps/admin/src/web/components/ranks/**`、`apps/admin/src/web/components/ErrorNotice.tsx`、`apps/admin/src/web/components/StatusBadge.tsx`、`apps/admin/src/web/components/BookWorkspaceHeader.tsx`、`apps/admin/src/web/components/NavLink.tsx`、`apps/admin/src/web/styles/global.css`（仅必要样式收口）。
- **依赖**：无
- **验收**：
  1. `pnpm --filter ./apps/admin typecheck`、`pnpm --filter ./apps/admin build`、`pnpm --filter ./apps/admin test` 通过。
  2. 用 `ui-verifier` 抽查 `/books`、`/books/qidian-1041637443/edit`、`/novels`、`/ranks`、`/check`：技术字段（路径/SHA/mtime/内部字段名/规则版本/接口路径）不再展示；数据体检页保留可读文件与字段定位；表单/弹层/表格控件为 Ant Design v6 且视觉保持 tokens（8px 圆角、无阴影、语义色）。
  3. `apps/admin/src` 中检索 `NN.txt`、`observation`、`evidence`、`sourceRef`、`mtime：`、`raw SHA`、`novelSource` 等程序侧文案，除数据体检页可读定位与代码内部类型外不出现于页面文案。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/design/30-admin.md#页内闭环原则`、`docs/design/30-admin.md#书目列表`、`docs/design/30-admin.md#书目编辑`、`docs/design/test.md#手工验收清单`

### T09 全量验证与设计文档状态收尾
- **目标**：全部改造完成后运行全量离线验证，并同步设计文档/README 中「改造设计稿/待实施」状态为已实现，确保文档与代码、schema 与 `docs/db` 一致。
- **改动范围**：`docs/design/30-admin.md`、`docs/design/10-pipeline.md`、`docs/design/architecture.md`、`docs/api/00-api-index.md`、`docs/api/10-api-admin.md`、`docs/design/test.md`、`README.md`；不改业务代码。
- **依赖**：T08
- **验收**：
  1. 全量离线自测全绿：`pnpm typecheck`、`pnpm lint`、`pnpm data:check:test`、`pnpm data:split:test`、`pnpm data:collect:test`、`pnpm data:download:test`、`pnpm data:annotate:test`、`pnpm --filter ./apps/web test`、`pnpm --filter ./apps/admin test`、`pnpm gate:test`；`pnpm data:check` 通过。
  2. 文档状态与实现一致：设计/接口/README 中不再残留对应能力的「待实施/改造设计稿」标记；`docs/db/` 与 `packages/schema` 字段一致。
  3. 按 `docs/design/test.md` 手工验收清单逐项有记录，无未关闭阻塞项。
- **回滚**：`git revert <sha>`；纯文档状态同步。
- **参考**：`docs/design/tasks.md`、`docs/design/test.md`、`docs/docs-map.md`

## 并行与依赖说明

- T08 无未完成依赖；T09 依赖 T08。
- 任何情况下修改 `packages/schema` 的 commit 必须同步包含 `docs/db/` 对应改动。
