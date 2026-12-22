# 任务卡片

## T03 后台 AI 评审草稿扫描、导入与删除清理

- **目标**：单书草稿审核页自动识别 AI 评审草稿并可手动只读扫描；只有「导入待审核」经现有导入校验入队；删除书目清理该书 AI 评审工作区。
- **改动范围**：`apps/admin/src/server/app.ts`、`apps/admin/src/server/book-delete.ts`、`apps/admin/src/web/components/annotate/DraftQueuePane.tsx`、`apps/admin/src/web/pages/DraftsPage.tsx`、`apps/admin/src/web/api.ts`、`apps/admin/src/server/app.test.ts`；不改事实源结构。
- **依赖**：无
- **验收**：
  1. `pnpm --filter ./apps/admin test` 全绿；`GET /api/novels/{id}/ai-review` 覆盖缺失（available=false）、可解析（available=true）、无法解析（unreadable=true）、id 非法（1001）且不泄露路径；`POST /api/novels/{id}/ai-review/import` 复用导入校验，成功入 pending 且不写事实源，书目/草稿缺失 1002、无法读取/解析/校验失败 1004、语料缺失/变化 1003。
  2. 草稿审核页进入自动检查，扫描按钮始终可见且只读，导入按钮才写队列；卡片与错误文案为业务语言且不含路径/程序术语；删除书目清理 `.data/ai-review/{id}/` 且不影响其他书目。
  3. `pnpm typecheck`、`pnpm lint` 通过。
- **回滚**：`git revert <sha>`；无数据迁移（仅新增只读/清理路径）。
- **参考**：`docs/design/40-skill.md#6-后台接入`、`docs/api/10-api-admin.md#get-novelsidai-review`、`docs/api/10-api-admin.md#post-novelsidai-reviewimport`、`docs/design/30-admin.md#草稿审核`。

## T05 文档状态、命令入口与变更记录收尾

- **目标**：实现完成后同步文档状态、命令清单、仓库规则与变更记录，消除残留固定维度数量表述。
- **改动范围**：`docs/api/00-api-index.md`、`docs/design/30-admin.md`、`docs/design/test.md`、`docs/design/build.md`（如需）、`README.md`、`AGENTS.md`、`CHANGELOG.md`；不改代码与事实源结构。
- **依赖**：T03
- **验收**：
  1. API 清单新增接口与设计文档状态改为已实现，页面状态括号内「待实现」标注移除；全仓 grep 不再有「x/18」「0–18」「十八个维度」「18 列」等失效固定数量表述（测试夹具/历史 CHANGELOG 除外）。
  2. README 与 AGENTS 自测清单含 `pnpm skill:test`；AGENTS 删除书目清理范围含 `.data/ai-review/{id}/`，并记录维度/评审指引单一事实源与动态维度数量；CHANGELOG `[Unreleased]` 补面向用户条目，无任务卡编号、不 bump 版本号。
  3. `pnpm data:check --ci`、`pnpm gate:md`、`pnpm lint` 通过。
- **回滚**：`git revert <sha>`；纯文档改动，无数据迁移。
- **参考**：`docs/design/40-skill.md`、`docs/design/test.md`、`docs/design/build.md`、`docs/design/30-admin.md`。
