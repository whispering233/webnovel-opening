# 任务卡片

任务卡片只由主会话修改；规则见根目录 [`AGENTS.md`](../../AGENTS.md)。修改 `packages/schema` 的 commit 必须同时包含 `docs/db/` 对应改动。

### T01 单书评述后端接口与校验
- **目标**：提供 `GET/PUT /books/{id}/commentary`，读写 `data/library/books/{id}.md`；文件缺失时读取返回空评述，空白内容保存视为清除文件，非空内容原子写入；保存校验 `{{obs:}}`/`{{book:}}`/`{{dim:}}` 引用目标、无法解析的 `{{...}}`/代码块引用、40 字引号保护；支持 mtime/ETag 冲突与 `If-None-Match: *` 期望不存在语义；同步 API 索引状态。
- **改动范围**：`apps/admin/src/server/**`、`docs/api/00-api-index.md`（接口状态列）；不改 `packages/schema`、不改书目 JSON 结构、不改 `book.notes`
- **依赖**：无
- **验收**：
  1. `pnpm --filter ./apps/admin test` 全绿，新增覆盖：缺文件 GET 返回空、PUT 写入/读取、空白清除文件且 GET 不再返回 mtime 头、非法引用/代码块引用/40 字四类引号拒绝（1004）、mtime 冲突与创建竞态返回 1006（`expectedMtime`/`currentMtime`）、书目不存在 1002
  2. `pnpm typecheck` 与 `pnpm lint` 通过；`docs/api/00-api-index.md` 中两个接口状态已改为「已实现」
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：[10-api-admin.md](../api/10-api-admin.md#get-booksidcommentary)、[30-admin.md](30-admin.md#标注工作台)

### T02 静态站书评述集合与详情页展示
- **目标**：静态站新增 `commentaries` 集合读取 `data/library/books/*.md`；单书详情页在 `4 出处与可复现性` 后新增 `5 书评述`，无文件或正文为空白时不渲染小节；`remark-references` 的 40 字引号规则与门禁 9 同口径（四类引号、原始正文扫描）。
- **改动范围**：`apps/web/src/**`（`content.config.ts`、`pages/books/[id].astro`、`lib/remark-references/**` 及其测试）、`apps/web/package.json`（测试脚本如新增测试文件）；不改后台与事实源 JSON
- **依赖**：无
- **验收**：
  1. `pnpm --filter ./apps/web test` 全绿，新增测试覆盖引用解析与四类引号 40 字边界
  2. `pnpm --filter ./apps/web build` 通过；临时创建 `data/library/books/{id}.md` 后构建产物单书详情页渲染 `5 书评述` 且解析 `{{obs:...}}`，缺失或空白时不渲染该小节，验证后删除临时文件
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：[20-rendering.md](20-rendering.md#详情页)、[test.md](test.md#构建门禁)

### T03 标注工作台全宽正文与浮动批注面板
- **目标**：取消 Splitter 双栏与 Anchor；正文阅读区全宽、固定高度内部滚动，选区信息栏固定高度；右侧 AntD 非模态 Drawer 浮动批注面板默认展开、可收起/调宽并用 `localStorage` 记忆；面板内 5 层 Tab（位置/形态/情节/节奏/范式）显示完成度、默认位置、切换保留表单状态；引用按钮按位置型/非位置型调整文案与显示条件。
- **改动范围**：`apps/admin/src/web/pages/AnnotatePage.tsx`、`apps/admin/src/web/components/annotate/**`、`apps/admin/src/web/styles/global.css`
- **依赖**：无
- **验收**：
  1. `pnpm --filter ./apps/admin typecheck`、`pnpm lint` 通过
  2. 浏览器检查 `/novels/qidian-1041637443/annotate`：正文全宽且固定高度不随第 1/2 章切换跳动；Drawer 可收起/展开/调宽且刷新后保留；5 层 Tab 计数与表单状态正确；非位置维度显示「引用为证据」，位置维度未定位不显示引用按钮、定位后显示「追加引文」；无 `NN.txt`/`observation`/`dimensionId` 等程序侧文案
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：[30-admin.md](30-admin.md#标注工作台)、[test.md](test.md#手工验收清单)

### T04 标注工作台单书评述编辑器
- **目标**：在正文阅读区下方接入常显固定高度的 Markdown 文本域与独立「保存评述」按钮；读取/保存 `GET/PUT /books/{id}/commentary`，内容为空时清除文件；独立 mtime/ETag 冲突检测与 1006 业务提示；未保存修改时离开页面/刷新前确认提示；切换章节不丢评述内容，不与 `book.notes` 混用。
- **改动范围**：`apps/admin/src/web/api.ts`、`apps/admin/src/web/pages/AnnotatePage.tsx`、`apps/admin/src/web/components/annotate/**`、`apps/admin/src/web/styles/global.css`
- **依赖**：T01、T03
- **验收**：
  1. `pnpm --filter ./apps/admin typecheck`、`pnpm lint` 通过
  2. 浏览器检查 `/novels/qidian-1041637443/annotate`：评述区常显固定高度、加载/编辑/保存后刷新可见、清空保存后文件删除且刷新为空、模拟外部改动后保存出现 1006 提示且编辑内容保留、有未保存内容时离开提示生效；界面不显示文件路径/mtime/字段名
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：[30-admin.md](30-admin.md#表单与操作)、[10-api-admin.md](../api/10-api-admin.md#put-booksidcommentary)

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
- **依赖**：T01、T02、T03、T04、T05
- **验收**：
  1. `pnpm typecheck`、`pnpm lint`、`pnpm --filter ./apps/admin test`、`pnpm --filter ./apps/web test`、`pnpm --filter ./apps/web build`、`pnpm --filter ./apps/admin build`、`pnpm data:check --ci`、`pnpm gate:source`、`pnpm gate:md`、`pnpm gate:dist` 全绿
  2. 按 [`test.md`](test.md#手工验收清单) 完成后台标注台、正文获取与元数据相关检查并记录结果；确认 `docs/api/00-api-index.md` 评述接口状态与实现一致
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：[test.md](test.md#手工验收清单)、[10-api-admin.md](../api/10-api-admin.md#get-booksidcommentary)
