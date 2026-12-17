# 任务卡片

任务卡片规则见根目录 [`AGENTS.md`](../../AGENTS.md)。

### T01 书目样本阶段派生字段
- **目标**：`GET /api/books` 为每本书返回本地派生 `sampleStage`（六态：qualified / pending_split / split_failed / failed / missing / invalid），按 meta 当前 `status`/`reason` 派生且不看 `attempts`；保留 `sampleStatus`/`sampleReason` 与现有筛选行为。
- **改动范围**：`apps/admin/src/server/app.ts`、`apps/admin/src/server/app.test.ts`；不改数据库结构、事实源结构，不改 `GET /novels/{id}/acquisition`。
- **依赖**：无
- **验收**：
  1. `pnpm --filter ./apps/admin test` 全绿，新增用例覆盖六态派生：`missing`（无 meta）、`invalid`（meta 解析失败且 `sampleStatus` 仍为 `unqualified`）、`qualified`、`pending_split`（四种待切章原因）、`split_failed`（两种前缀）、`failed`（首次获取失败）。
  2. `GET /api/books` 响应项包含 `sampleStage`，`sampleStatus`/`sampleReason` 字段与原筛选参数 `platform`/`tier`/`q` 行为不变。
  3. `pnpm --filter ./apps/admin typecheck` 通过。
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/api/10-api-admin.md#get-books`、`docs/design/30-admin.md#列表页统一表格规范`

### T02 章节阅读区改造
- **目标**：标注工作台章节卡片以章标题为标题，提供 `[1..N]` 平铺章号选择器与字号工具栏（默认 18px，14–28px 步进 2，`localStorage` 持久化，非法值回退 18px），正文完整显示原文且不内部滚动/不改内容，移除章节下拉、章节引导与选区空态提示。
- **改动范围**：`apps/admin/src/web/components/annotate/ChapterPane.tsx`、`apps/admin/src/web/styles/global.css`、`packages/ui/tokens.css`（仅阅读字号语义变量，如需）；不改后端接口。
- **依赖**：无
- **验收**：
  1. 浏览器打开 `/novels/qidian-1041637443/annotate`：卡片标题为章标题（如「第一章」），无章节下拉框/章节引导/选区空态提示；章号选择器为一行数字按钮（12 章显示 1–12），点击可切换章节；正文全文显示且无内部滚动。
  2. 工具栏显示 `A- 18px A+`，点击可调 14–28px 且步进 2；刷新后保持；将 `localStorage` 的 `wn-annotate-font-size` 设为非法值后刷新回退 18px；字号只作用于章节正文。
  3. `pnpm typecheck`、`pnpm lint`、`pnpm --filter ./apps/admin test` 通过。
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/design/30-admin.md#标注工作台`、`docs/ui/DESIGN.md#字号阶梯`

### T03 标注工作台固定两栏与批注面板
- **目标**：`/novels/{id}/annotate` 采用固定两栏（左:右 ≈ 7:3，右栏约 30% 限幅 360–480px，间距 16px），两栏顶部对齐且宽度恒定；右侧批注面板 `sticky` 在顶部导航下方（非 Drawer、无右下角 FloatButton），头部含 `已完成 x/18`/`保存标注`/`收起`，收起保留同宽占位卡，选中正文自动展开；面板顶部显示选区信息（无选区时不渲染）；仅当前 Tab 表单内容区滚动；移除页面 lede、程序语义与重复引导。
- **改动范围**：`apps/admin/src/web/pages/AnnotatePage.tsx`、`apps/admin/src/web/components/annotate/ChapterPane.tsx`、`apps/admin/src/web/components/annotate/DimensionPane.tsx`、`apps/admin/src/web/styles/global.css`；不改后端接口。
- **依赖**：T02
- **验收**：
  1. 浏览器实测 1920/1440/1280 视口：两栏顶部对齐，右栏宽约 466/413/365px（位于 360–480px 区间）；面板展开、收起、选中正文自动展开前后正文栏宽度数值不变；无 `.ant-drawer` 与右下角浮层按钮。
  2. 面板头部显示 `已完成 x/18`、`保存标注`、`收起`；点击收起出现同宽占位卡「批注已收起 · 已完成 x/18」与「展开批注」，选中正文自动展开；无选区时不显示选区区，选区后展示章节/累计位置/引文预览/超 100 字警示/清除；5 层 Tab 切换保留状态且仅当前 Tab 内容区滚动。
  3. 页面无 lede、`{{obs:...}}` 提示及「请先在正文中选中文本」等重复引导；`pnpm typecheck`、`pnpm lint`、`pnpm --filter ./apps/admin test` 通过。
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/design/30-admin.md#标注工作台`

### T04 单书工作区五页与批注导航
- **目标**：一级导航「标注工作台」改「批注」；`/annotate` 列表页标题改「批注」，标注保存成功按钮改「返回批注列表」；单书工作区扩展为 5 Tabs/URL（新增 `/books/{id}/commentary` 单书评述、`/novels/{id}/drafts` 草稿审核）；`/novels/{id}/annotate` 移除评述与草稿区块；评述未保存修改时刷新/关闭/跨 Tab/面包屑/一级导航离开均确认；草稿审核文案业务化；宽屏模式仅 `/novels/{id}/annotate` 启用。
- **改动范围**：`apps/admin/src/web/App.tsx`、`apps/admin/src/web/router.ts`、`apps/admin/src/web/components/BookWorkspaceHeader.tsx`、`apps/admin/src/web/pages/AnnotatePage.tsx`、`apps/admin/src/web/pages/AnnotateListPage.tsx`、`apps/admin/src/web/components/annotate/CommentaryEditor.tsx`、`apps/admin/src/web/components/annotate/DraftQueuePane.tsx`、新增 `apps/admin/src/web/pages/CommentaryPage.tsx` 与 `apps/admin/src/web/pages/DraftsPage.tsx`、`apps/admin/src/web/styles/global.css`；不改后端接口。
- **依赖**：T03
- **验收**：
  1. 一级导航显示「批注」，`/annotate` 页面标题为「批注」；单书工作区显示 5 个二级 Tabs 并可互相切换，`/books/:id/commentary` 与 `/novels/:id/drafts` 可直达且一级导航高亮「批注」；`/novels/:id/annotate` 不再出现评述与草稿区块；保存标注成功按钮为「返回批注列表」。
  2. 评述页有未保存修改时，刷新/关闭、切换其他工作区 Tab、点击面包屑、点击一级导航均触发离开确认；草稿审核页不出现「事实源」「JSON」「校验」等程序术语；1920 视口下仅 `/novels/:id/annotate` 内容区最大 1600px，其余页面最大 1280px。
  3. `pnpm typecheck`、`pnpm lint`、`pnpm --filter ./apps/admin test` 通过。
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/design/30-admin.md#全局导航与单书工作区`、`docs/design/30-admin.md#单书评述`、`docs/design/30-admin.md#草稿审核`

### T05 三个列表页统一单行表格与图标操作
- **目标**：`/books`、`/novels`、`/annotate` 三个列表页统一采用单行表格规范：书名/编号拆列、长文本单行截断+Tooltip、`sampleStage` 六态徽标+业务化 Tooltip 原因（missing 中性、pending_split 警告、failed/split_failed/invalid 错误、qualified 成功）、图标操作按钮（Tooltip+`aria-label`，主操作高亮）、更新时间最后一列；`/books` 与 `/annotate` 去掉「结论 / 引文」列，`/annotate` 保留标注完成度。
- **改动范围**：`apps/admin/src/web/pages/BooksPage.tsx`、`apps/admin/src/web/pages/NovelListPage.tsx`、`apps/admin/src/web/pages/AnnotateListPage.tsx`、`apps/admin/src/web/components/StatusBadge.tsx`、`apps/admin/src/web/components/NavLink.tsx`、`apps/admin/src/web/api.ts`、`apps/admin/src/web/styles/global.css`；不改后端接口。
- **依赖**：T01、T04
- **验收**：
  1. 浏览器实测三页：表格行内单行渲染无副行堆叠（无 `.table-sub` 额外行）；编号为独立列；长书名单行截断且 Tooltip 可见全文；更新时间在最后一列；操作列仅图标按钮且每个带 `aria-label` 与 Tooltip。
  2. 三页状态使用 `sampleStage` 六态徽标与颜色映射，Tooltip 不出现路径/解析报错原文；`/books` 与 `/annotate` 无「结论 / 引文」列，`/annotate` 保留标注完成度；`/books` 主操作按 `sampleStage` 与观测数正确高亮。
  3. `pnpm typecheck`、`pnpm lint`、`pnpm --filter ./apps/admin test` 通过。
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/design/30-admin.md#列表页统一表格规范`、`docs/design/30-admin.md#书目列表`、`docs/design/30-admin.md#批注列表`、`docs/design/30-admin.md#正文获取`

### T06 全量验证与文档状态收尾
- **目标**：全量验证本批标注工作台与列表改造通过，`docs/design/30-admin.md` 页面清单中本批页面状态更新为「已实现」，文档与实现一致。
- **改动范围**：`docs/design/30-admin.md`（仅页面清单状态列）；不改代码。
- **依赖**：T01、T02、T03、T04、T05
- **验收**：
  1. `pnpm typecheck && pnpm lint && pnpm --filter ./apps/admin test` 全绿；`pnpm --filter ./apps/admin build` 成功。
  2. 浏览器实测关键路径：三列表页、单书五页、批注面板展开/收起/选中自动展开/字号持久化/评述离开确认/草稿导入均可完成且控制台无错误；页面无 CLI 操作指引、路径/SHA/mtime/内部字段等程序侧文案。
  3. `docs/design/30-admin.md` 页面清单中本批相关页面状态为「已实现」，与实现一致。
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/design/30-admin.md#页面清单`、`docs/design/test.md`
