# 任务卡片

任务卡片只由主会话修改；规则见根目录 [`AGENTS.md`](../../AGENTS.md)。修改 `packages/schema` 的 commit 必须同时包含 `docs/db/` 对应改动。

### T05 全量验证与收尾
- **目标**：确认 B 组测试、构建、门禁与真实站点受控验证通过，接口状态与设计文档一致，任务卡片清空。
- **改动范围**：无代码改动；仅在验证发现不一致时修正 `docs/api/00-api-index.md` 状态列
- **依赖**：无
- **验收**：
  1. `pnpm typecheck`、`pnpm lint`、`pnpm data:download:test`、`pnpm data:collect:test`、`pnpm --filter ./apps/admin test`、`pnpm --filter ./apps/web test`、`pnpm --filter ./apps/web build`、`pnpm --filter ./apps/admin build`、`pnpm data:check --ci`、`pnpm gate:source`、`pnpm gate:md`、`pnpm gate:dist` 全绿
  2. 浏览器实测 `/novels/qidian-1041637443` 真实搜索一次（遵守 30 秒限速，最多 1 次请求）：展示候选且无新增写入 `data/library/`、`data/raw-novel/`；取消确认框不触发下载；手动 URL 折叠区与上传卡片可用；确认 `docs/api/00-api-index.md` 搜索接口状态与实现一致，并清空已完成任务卡
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：[test.md](test.md#手工验收清单)、[10-api-admin.md](../api/10-api-admin.md#post-novelsiddownloadsearch)
