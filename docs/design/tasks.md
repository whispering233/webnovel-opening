# 任务卡片

任务卡片只由主会话修改；规则见根目录 [`AGENTS.md`](../../AGENTS.md)。修改 `packages/schema` 的 commit 必须同时包含 `docs/db/` 对应改动。

### T03 全量验证与收尾
- **目标**：确认暗色模式测试、构建、门禁与手工验收通过，设计文档与实现一致，任务卡片清空。
- **改动范围**：无代码改动；仅在验证发现不一致时修正相关设计文档状态描述
- **依赖**：无
- **验收**：
  1. `pnpm typecheck`、`pnpm lint`、`pnpm --filter ./apps/admin test`、`pnpm --filter ./apps/web test`、`pnpm --filter ./apps/web build`、`pnpm --filter ./apps/admin build`、`pnpm data:check --ci`、`pnpm gate:source`、`pnpm gate:md`、`pnpm gate:dist` 全绿
  2. 按 [`test.md`](test.md#手工验收清单) 第 8 项完成后台暗色模式检查（含刷新无闪白、localStorage 持久化/非法值回退、全部弹层与新窗口静态站浅色验证），确认 `docs/design/tasks.md` 清空
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：[test.md](test.md#手工验收清单)、[DESIGN.md](../ui/DESIGN.md#暗色主题仅后台)
