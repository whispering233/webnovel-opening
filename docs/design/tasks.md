# 任务卡片

任务卡片规则见根目录 [`AGENTS.md`](../../AGENTS.md)。以下为当前批次待执行卡片。

### T07 全量验证与文档状态收尾
- **目标**：同步实现状态到设计/接口文档（移除「未实现」「待实现」等实施期标记），跑通全量测试与构建矩阵，确认无残留任务卡片与文档矛盾后清理本卡。
- **改动范围**：`docs/api/00-api-index.md`、`docs/api/10-api-admin.md`、`docs/design/30-admin.md`、`docs/design/test.md`、`docs/design/tasks.md`、`README.md`、`AGENTS.md`（仅状态与文档同步，不改设计语义）；不改业务代码。
- **依赖**：无
- **验收**：
  1. `pnpm typecheck`、`pnpm lint`、`pnpm data:check --ci`、`pnpm data:check:test`、`pnpm data:split:test`、`pnpm data:collect:test`、`pnpm data:raw:test`、`pnpm data:download:test`、`pnpm data:annotate:test`、`pnpm --filter ./apps/web test`、`pnpm --filter ./apps/admin test`、`pnpm gate:test`、`pnpm --filter ./apps/web build`、`pnpm --filter ./apps/admin build` 全绿。
  2. 文档状态与实现一致：`PUT /ranks/manual` 标注已实现；30-admin 页面清单/实现范围无「待实现」残留；文档中周期、快照日期、自动绑定、导航 3 项与实现/测试一致。
  3. `docs/design/tasks.md` 中本卡完成并删除后无待执行卡片，工作区无本任务遗留临时文件。
- **回滚**：`git revert <sha>`；仅文档状态与任务清单变更，无数据迁移。
- **参考**：`docs/docs-map.md`、`docs/design/test.md`、`docs/api/00-api-index.md`
