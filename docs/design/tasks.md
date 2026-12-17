# 任务卡片

任务卡片只由主会话修改；规则见根目录 [`AGENTS.md`](../../AGENTS.md)。修改 `packages/schema` 的 commit 必须同时包含 `docs/db/` 对应改动。

### T06 全量验证与收尾
- **目标**：确认全部测试、构建、门禁与手工验收通过，API 索引状态与实现一致，设计文档与实际行为无残留冲突。
- **改动范围**：无代码改动；仅在验证发现不一致时修正 `docs/api/00-api-index.md` 状态列
- **依赖**：无
- **验收**：
  1. `pnpm typecheck`、`pnpm lint`、`pnpm --filter ./apps/admin test`、`pnpm --filter ./apps/web test`、`pnpm --filter ./apps/web build`、`pnpm --filter ./apps/admin build`、`pnpm data:check --ci`、`pnpm gate:source`、`pnpm gate:md`、`pnpm gate:dist` 全绿
  2. 按 [`test.md`](test.md#手工验收清单) 完成后台标注台、正文获取与元数据相关检查并记录结果；确认 `docs/api/00-api-index.md` 评述接口状态与实现一致
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：[test.md](test.md#手工验收清单)、[10-api-admin.md](../api/10-api-admin.md#get-booksidcommentary)
