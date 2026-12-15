# 任务卡片

清单与生命周期约定见仓库根 [`AGENTS.md`](../../AGENTS.md)「任务卡片」。

### T01 后台导航壳层与单书工作区基础
- **目标**：后台顶部导航为单行居中的 5 项阶段入口并按当前阶段高亮；单书三页共享工作区头部与二级 Tabs；`.variant-tool` 真正接入并收敛颜色 token；通用错误提示不再暴露 `client` 错误码。
- **改动范围**：`packages/ui/tokens.css`、`apps/admin/src/web/App.tsx`、`apps/admin/src/web/router.ts`、`apps/admin/src/web/api.ts`、`apps/admin/src/web/styles/global.css`、`apps/admin/src/web/components/NavLink.tsx`、`apps/admin/src/web/components/ErrorNotice.tsx`、`apps/admin/src/web/components/BookWorkspaceHeader.tsx`、`apps/admin/src/web/pages/BookEditPage.tsx`、`apps/admin/src/web/pages/NovelPage.tsx`、`apps/admin/src/web/pages/AnnotatePage.tsx`、`apps/admin/src/web/pages/NovelListPage.tsx`（占位壳）、`apps/admin/src/web/pages/AnnotateListPage.tsx`（占位壳）；不改服务端、schema、采集器、数据
- **依赖**：无
- **验收**：
  1. `pnpm typecheck`、`pnpm lint`、`pnpm --filter ./apps/admin test`、`pnpm --filter ./apps/admin build`、`pnpm data:check --ci` 全绿
  2. 结构检查：`packages/ui/tokens.css` 的 `.variant-tool` 中 `--layout-measure` 为 1280px、颜色 token 集合与 `docs/ui/DESIGN.md` 色板表一致；`apps/admin/package.json` 依赖数量不增加；`global.css` 无硬编码颜色值；`.admin-shell` 应用 `.variant-tool`，`.admin-main` 的 `max-width` 使用 `var(--layout-measure)`，根字号使用 `var(--layout-body-size)`，导航字号显式使用 14px token
  3. 隔离环境浏览器冒烟：顶部导航 5 项居中、点击区高度 ≥40px、按 `/books`、`/books/:id/edit`、`/ranks`、`/novels`、`/novels/:id`、`/annotate`、`/novels/:id/annotate`、`/check`、`/` 映射正确高亮；单书三页共享面包屑、书名与二级 Tabs，标题区重复跳转按钮移除；本地校验错误文案显示「输入有误」且不含 `client`
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/design/30-admin.md#全局导航与单书工作区`、`docs/design/30-admin.md#页内闭环原则`、`docs/ui/DESIGN.md#版式`、`docs/ui/DESIGN.md#色板`

### T02 管线入口页与标注完成度
- **目标**：`/novels` 与 `/annotate` 列表入口可用并按状态筛选；书目页区分空事实源与筛选无结果并按状态突出主操作；`GET /books` 返回 `assessedDimensionCount`，标注列表与单书标注页显示 `已评估 x/18` 并支持未完成/已完成筛选。
- **改动范围**：`apps/admin/src/server/app.ts`、`apps/admin/src/server/app.test.ts`、`apps/admin/src/web/api.ts`、`apps/admin/src/web/pages/BooksPage.tsx`、`apps/admin/src/web/pages/NovelListPage.tsx`、`apps/admin/src/web/pages/AnnotateListPage.tsx`、`apps/admin/src/web/pages/AnnotatePage.tsx`、`apps/admin/src/web/styles/global.css`；不改 schema、采集器、数据
- **依赖**：T01
- **验收**：
  1. `pnpm typecheck`、`pnpm lint`、`pnpm --filter ./apps/admin test`、`pnpm --filter ./apps/admin build`、`pnpm data:check --ci` 全绿
  2. `apps/admin/src/server/app.test.ts` 新增并通过：`GET /books` 的 `assessedDimensionCount` 按 `dimensionId` 去重、`assessed`/`absent`/`na` 均计入、覆盖 0 与 18 边界；既有摘要字段不回归
  3. 隔离环境浏览器冒烟：书目页筛选无结果出现「清空筛选」且与空事实源文案不同，行内主操作按状态切换；`/novels` 展示全部书目并支持关键词/平台/获取状态筛选；`/annotate` 展示 `已评估 x/18` 并支持全部/未完成/已完成筛选；单书标注页头部显示当前 `已评估 x/18`；空事实源时可从书目页进入榜单页
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/design/30-admin.md#书目列表`、`docs/design/30-admin.md#正文获取`、`docs/design/30-admin.md#标注工作台`、`docs/api/10-api-admin.md#get-books`、`docs/design/test.md#手工验收清单`

### T03 单书流程闭环
- **目标**：单书从元数据补齐、正文抓取到切章、标注的操作结果都提供显式下一步；qidian 抓取 URL 自动推导且服务端可省略 `url`；qishuxia 仍手填；正文页首次/再次文案与错误提示统一；标注页支持页内导入外部草稿 JSON。
- **改动范围**：`apps/admin/src/server/app.ts`、`apps/admin/src/server/app.test.ts`、`apps/admin/src/web/api.ts`、`apps/admin/src/web/pages/BookEditPage.tsx`、`apps/admin/src/web/pages/NovelPage.tsx`、`apps/admin/src/web/pages/AnnotatePage.tsx`、`apps/admin/src/web/components/annotate/DraftQueuePane.tsx`、`apps/admin/src/web/styles/global.css`；不改 schema、采集器、下载红线、数据
- **依赖**：T02
- **验收**：
  1. `pnpm typecheck`、`pnpm lint`、`pnpm --filter ./apps/admin test`、`pnpm --filter ./apps/admin build`、`pnpm data:check --ci` 全绿
  2. `apps/admin/src/server/app.test.ts` 新增并通过：`source=qidian` 省略 `url` 时由书目 `platformBookId` 推导并成功抓取（mock fetch）；qidian 无法推导（缺 `platformBookId` 或 `platformId` 非 qidian）返回 1001；`source=qishuxia` 缺 `url` 返回 1001；失败不覆盖上一版可用 raw
  3. 隔离环境浏览器冒烟：书目编辑页保存/补齐成功出现「去正文获取与切章」；正文页 qidian 显示只读推导 URL、qishuxia 显示必填 URL 输入、首次/再次文案随本机数据切换、本地校验显示「输入有误」且无 `client`、错误保留已加载状态与报告、上传/抓取成功提供「去切章」（不自动执行）、切章合格提供「去标注工作台」；标注页草稿队列可上传 JSON 文件并刷新出 pending 草稿，保存成功提供返回列表与去数据体检入口
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/design/30-admin.md#正文获取`、`docs/design/30-admin.md#标注工作台`、`docs/design/30-admin.md#页内闭环原则`、`docs/design/30-admin.md#来源同步与元数据补齐`、`docs/api/10-api-admin.md`「POST /novels/{id}/download」

### T04 榜单页信息架构重构
- **目标**：榜单页快照表改为单行 6 列（名次、书名、作者、分类、连载状态、书目状态）；书目状态列只渲染两态图标并支持单条抓取书目数据；左栏提供「抓取本期书目数据」批量动作与统一后的按钮/单榜单表达；移除多选、草稿面板、归因链接列、逐行来源与采集时间列。
- **改动范围**：`apps/admin/src/web/pages/RanksPage.tsx`、`apps/admin/src/web/components/ranks/SnapshotView.tsx`、`apps/admin/src/web/components/ranks/CollectPanel.tsx`、`apps/admin/src/web/components/ranks/RankRecordsTable.tsx`、`apps/admin/src/web/components/ranks/HistoryView.tsx`、`apps/admin/src/web/components/ranks/rank-display.ts`、`apps/admin/src/web/components/ranks/BookDraftsPanel.tsx`（删除）、`apps/admin/src/web/styles/global.css`；不改榜单采集 API、schema、数据
- **依赖**：T03
- **验收**：
  1. `pnpm typecheck`、`pnpm lint`、`pnpm --filter ./apps/admin test`、`pnpm --filter ./apps/admin build`、`pnpm data:check --ci` 全绿
  2. 隔离环境浏览器冒烟：单榜单显示静态信息「榜单：月票榜（起点中文网 · 月度）」；采集按钮为「采集该期榜单 / 重新采集该期榜单」；「抓取本期书目数据」位于采集按钮正下方，本期全部已有书目或期号为空/无快照时禁用并给中性说明；结果展示成功/跳过/失败汇总且失败与跳过项可展开
  3. 隔离环境浏览器冒烟（含书目已绑定/未绑定与多源 fixture）：快照表为单行 6 列、无复选框/归因链接/来源/逐行采集时间列，快照标题区显示抓取时间一次；未绑定行点击「抓取书目数据」后调用 `from-rank` 成功并变为书目跳转图标，已存在书目跳过不覆盖且不自动 enrich；同键多源并列时显示来源缩写徽标、单源不显示；按书历史不展示 DaoSearch 归因链接
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/design/30-admin.md#排行榜`、`docs/design/30-admin.md#从榜单生成书目草稿`、`docs/design/30-admin.md#来源同步与元数据补齐`、`docs/design/test.md#手工验收清单`
