# 任务卡片

## T05 文档状态、命令入口与变更记录收尾

- **目标**：实现完成后同步文档状态、命令清单、仓库规则与变更记录，消除残留固定维度数量表述。
- **改动范围**：`docs/api/00-api-index.md`、`docs/design/30-admin.md`、`docs/design/test.md`、`docs/design/build.md`（如需）、`README.md`、`AGENTS.md`、`CHANGELOG.md`；不改代码与事实源结构。
- **依赖**：无
- **验收**：
  1. API 清单新增接口与设计文档状态改为已实现，页面状态括号内「待实现」标注移除；全仓 grep 不再有「x/18」「0–18」「十八个维度」「18 列」等失效固定数量表述（测试夹具/历史 CHANGELOG 除外）。
  2. README 与 AGENTS 自测清单含 `pnpm skill:test`；AGENTS 删除书目清理范围含 `.data/ai-review/{id}/`，并记录维度/评审指引单一事实源与动态维度数量；CHANGELOG `[Unreleased]` 补面向用户条目，无任务卡编号、不 bump 版本号。
  3. `pnpm data:check --ci`、`pnpm gate:md`、`pnpm lint` 通过。
- **回滚**：`git revert <sha>`；纯文档改动，无数据迁移。
- **参考**：`docs/design/40-skill.md`、`docs/design/test.md`、`docs/design/build.md`、`docs/design/30-admin.md`。
