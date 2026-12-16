# 任务卡片

> 本批卡片按设计文档（commit `fc07942`）拆分；`docs/db/` 与 `packages/schema` 的变更必须在同一 commit 完成。任务卡片只由主会话修改。

### T09 全量验证与设计文档状态收尾
- **目标**：全部改造完成后运行全量离线验证，并同步设计文档/README 中「改造设计稿/待实施」状态为已实现，确保文档与代码、schema 与 `docs/db` 一致。
- **改动范围**：`docs/design/30-admin.md`、`docs/design/10-pipeline.md`、`docs/design/architecture.md`、`docs/api/00-api-index.md`、`docs/api/10-api-admin.md`、`docs/design/test.md`、`README.md`；不改业务代码。
- **依赖**：无
- **验收**：
  1. 全量离线自测全绿：`pnpm typecheck`、`pnpm lint`、`pnpm data:check:test`、`pnpm data:split:test`、`pnpm data:collect:test`、`pnpm data:download:test`、`pnpm data:annotate:test`、`pnpm --filter ./apps/web test`、`pnpm --filter ./apps/admin test`、`pnpm gate:test`；`pnpm data:check` 通过。
  2. 文档状态与实现一致：设计/接口/README 中不再残留对应能力的「待实施/改造设计稿」标记；`docs/db/` 与 `packages/schema` 字段一致。
  3. 按 `docs/design/test.md` 手工验收清单逐项有记录，无未关闭阻塞项。
- **回滚**：`git revert <sha>`；纯文档状态同步。
- **参考**：`docs/design/tasks.md`、`docs/design/test.md`、`docs/docs-map.md`

## 并行与依赖说明

- T09 无未完成依赖。
- 任何情况下修改 `packages/schema` 的 commit 必须同步包含 `docs/db/` 对应改动。
