# 任务卡片

任务卡片只由主会话修改；规则见根目录 [`AGENTS.md`](../../AGENTS.md)。修改 `packages/schema` 的 commit 必须同时包含 `docs/db/` 对应改动。

### T05 书目编辑紧凑表单与原始文件名展示
- **目标**：书目编辑基础信息表单改为紧凑网格：第 1 行书名 8 / 平台 4 / 平台书号 4 / 标识 ID 8（标识 ID 只读等宽显示 `book.id`）；第 2 行 4 列状态字段；第 3 行字数/分类/标签；第 4 行别名/入选理由（2 行）；第 5 行简介/备注（3 行）；第 6 行来源链接；正文获取页「获取与样本状态」在存在时显示 `原始文件名`。
- **改动范围**：`apps/admin/src/web/pages/BookEditPage.tsx`、`apps/admin/src/web/pages/NovelPage.tsx`
- **依赖**：无
- **验收**：
  1. `pnpm --filter ./apps/admin typecheck`、`pnpm lint` 通过
  2. 浏览器检查 `/books/qidian-1041637443/edit`：第 1 行 4 字段跨度与只读标识 ID 正确，各文本域双列紧凑排布，保存/补齐元数据按钮保留；检查 `/novels/qidian-1049898328`：状态区显示原始文件名「请勿高考时渡劫.txt」，页面不显示文件路径
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：[30-admin.md](30-admin.md#书目编辑)、[30-admin.md](30-admin.md#正文获取)

### T06 全量验证与收尾
- **目标**：确认全部测试、构建、门禁与手工验收通过，API 索引状态与实现一致，设计文档与实际行为无残留冲突。
- **改动范围**：无代码改动；仅在验证发现不一致时修正 `docs/api/00-api-index.md` 状态列
- **依赖**：T05
- **验收**：
  1. `pnpm typecheck`、`pnpm lint`、`pnpm --filter ./apps/admin test`、`pnpm --filter ./apps/web test`、`pnpm --filter ./apps/web build`、`pnpm --filter ./apps/admin build`、`pnpm data:check --ci`、`pnpm gate:source`、`pnpm gate:md`、`pnpm gate:dist` 全绿
  2. 按 [`test.md`](test.md#手工验收清单) 完成后台标注台、正文获取与元数据相关检查并记录结果；确认 `docs/api/00-api-index.md` 评述接口状态与实现一致
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：[test.md](test.md#手工验收清单)、[10-api-admin.md](../api/10-api-admin.md#get-booksidcommentary)
