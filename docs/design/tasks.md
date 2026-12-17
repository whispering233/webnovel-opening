# 任务卡片

任务卡片规则见根目录 [`AGENTS.md`](../../AGENTS.md)。

### T06 全量验证与文档状态收尾
- **目标**：全量验证本批标注工作台与列表改造通过，`docs/design/30-admin.md` 页面清单中本批页面状态更新为「已实现」，文档与实现一致。
- **改动范围**：`docs/design/30-admin.md`（仅页面清单状态列）；不改代码。
- **依赖**：无
- **验收**：
  1. `pnpm typecheck && pnpm lint && pnpm --filter ./apps/admin test` 全绿；`pnpm --filter ./apps/admin build` 成功。
  2. 浏览器实测关键路径：三列表页、单书五页、批注面板展开/收起/选中自动展开/字号持久化/评述离开确认/草稿导入均可完成且控制台无错误；页面无 CLI 操作指引、路径/SHA/mtime/内部字段等程序侧文案。
  3. `docs/design/30-admin.md` 页面清单中本批相关页面状态为「已实现」，与实现一致。
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/design/30-admin.md#页面清单`、`docs/design/test.md`
