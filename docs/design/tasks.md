# 任务卡片

任务卡片规则见根目录 [`AGENTS.md`](../../AGENTS.md)。

### T05 三个列表页统一单行表格与图标操作
- **目标**：`/books`、`/novels`、`/annotate` 三个列表页统一采用单行表格规范：书名/编号拆列、长文本单行截断+Tooltip、`sampleStage` 六态徽标+业务化 Tooltip 原因（missing 中性、pending_split 警告、failed/split_failed/invalid 错误、qualified 成功）、图标操作按钮（Tooltip+`aria-label`，主操作高亮）、更新时间最后一列；`/books` 与 `/annotate` 去掉「结论 / 引文」列，`/annotate` 保留标注完成度。
- **改动范围**：`apps/admin/src/web/pages/BooksPage.tsx`、`apps/admin/src/web/pages/NovelListPage.tsx`、`apps/admin/src/web/pages/AnnotateListPage.tsx`、`apps/admin/src/web/components/StatusBadge.tsx`、`apps/admin/src/web/components/NavLink.tsx`、`apps/admin/src/web/api.ts`、`apps/admin/src/web/styles/global.css`；不改后端接口。
- **依赖**：无
- **验收**：
  1. 浏览器实测三页：表格行内单行渲染无副行堆叠（无 `.table-sub` 额外行）；编号为独立列；长书名单行截断且 Tooltip 可见全文；更新时间在最后一列；操作列仅图标按钮且每个带 `aria-label` 与 Tooltip。
  2. 三页状态使用 `sampleStage` 六态徽标与颜色映射，Tooltip 不出现路径/解析报错原文；`/books` 与 `/annotate` 无「结论 / 引文」列，`/annotate` 保留标注完成度；`/books` 主操作按 `sampleStage` 与观测数正确高亮。
  3. `pnpm typecheck`、`pnpm lint`、`pnpm --filter ./apps/admin test` 通过。
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/design/30-admin.md#列表页统一表格规范`、`docs/design/30-admin.md#书目列表`、`docs/design/30-admin.md#批注列表`、`docs/design/30-admin.md#正文获取`

### T06 全量验证与文档状态收尾
- **目标**：全量验证本批标注工作台与列表改造通过，`docs/design/30-admin.md` 页面清单中本批页面状态更新为「已实现」，文档与实现一致。
- **改动范围**：`docs/design/30-admin.md`（仅页面清单状态列）；不改代码。
- **依赖**：T05
- **验收**：
  1. `pnpm typecheck && pnpm lint && pnpm --filter ./apps/admin test` 全绿；`pnpm --filter ./apps/admin build` 成功。
  2. 浏览器实测关键路径：三列表页、单书五页、批注面板展开/收起/选中自动展开/字号持久化/评述离开确认/草稿导入均可完成且控制台无错误；页面无 CLI 操作指引、路径/SHA/mtime/内部字段等程序侧文案。
  3. `docs/design/30-admin.md` 页面清单中本批相关页面状态为「已实现」，与实现一致。
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/design/30-admin.md#页面清单`、`docs/design/test.md`
