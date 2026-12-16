# 任务卡片

> 本批卡片按设计文档（commit `fc07942`）拆分；`docs/db/` 与 `packages/schema` 的变更必须在同一 commit 完成。任务卡片只由主会话修改。

### T01 数据模型与字典中文显示名
- **目标**：维度枚举字典具备 `optionLabels` 中文显示名；`novel_source` 具备可空的 `rawCleanRuleVersion`；Zod schema、`data:check` 校验、fixture、`data/library/dimensions.json` 与 `docs/db/` 同步一致。
- **改动范围**：`packages/schema/**`、`data/library/dimensions.json`、`docs/db/00-db-index.md`、`docs/db/10-db-library.md`、`docs/db/20-db-analysis.md`；不改数据库文件。
- **依赖**：无
- **验收**：
  1. `pnpm data:check:test` 全绿；新增用例覆盖 enum 缺少 `optionLabels` 或键集合与 `options` 不一致时被拒绝，以及 `rawCleanRuleVersion` 可空/可写。
  2. `pnpm data:check` 通过；`data/library/dimensions.json` 的 5 个 enum 维度均提供与 `options` 等键的中文 `optionLabels`。
  3. `docs/db/` 的字段与 `packages/schema` 实际定义逐项一致（`optionLabels`、`rawCleanRuleVersion`、`chapterCount`/`totalCharCount` 前缀口径、`droppedLineCount` 口径、`book_chapter.droppedLines` 仅计切章策略丢弃）。
- **回滚**：`git revert <sha>`；仅新增可选 schema 字段与字典显示名，无数据迁移。
- **参考**：`docs/db/20-db-analysis.md#dimension-维度字典`、`docs/db/10-db-library.md#novel_source-语料来源登记`、`docs/design/10-pipeline.md#6-判据`

### T02 raw 清洗管线（纯函数）
- **目标**：提供确定性、幂等、版本化的 raw 清洗管线：解码 → 归一化（含 CRCRLF/GBK）→ 通用规则 + 来源 profile（整行删除/短串替换）→ 标题序号前缀规范化 → 报告；不做章节重排/合并/去重。
- **改动范围**：`scripts/raw/**`（含离线自测）；不改下载、切章、后台页面。
- **依赖**：无
- **验收**：
  1. `node scripts/raw/self-test.ts` 全绿：规则正反例（正文含相似词不得误删）、幂等、编码探测与 `--encoding` 覆盖、GBK/CRLF/CRCRLF 归一、` 1 第1章` 前缀处理、通用规则与来源 profile 分层。
  2. 管线返回包含 `ruleVersion`、`profileId`、编码与探测方式、规则命中计数与命中列表的报告；非法编码覆盖被拒绝。
  3. `pnpm typecheck` 通过。
- **回滚**：`git revert <sha>`；纯代码，无持久化数据。
- **参考**：`docs/design/10-pipeline.md#1-编码探测`、`docs/design/10-pipeline.md#2-归一化`、`docs/design/10-pipeline.md#3-raw-清洗管线`

### T03 正文获取后端与 CLI（适配器/整本下载/上传/清洗/meta/EPERM）
- **目标**：移除起点官方章节下载与新下载的 qidian 来源；实现来源适配器注册表与 qishuxia 书页 TXT 链接识别 + 浏览器 CDP 下载整本 TXT；下载/上传/导入统一运行 raw 清洗管线并原子写入 `.source`、`.txt` 与新 meta；修复浏览器临时 profile 清理 EPERM 覆盖结果；新增 `pnpm data:clean` 重跑入口。
- **改动范围**：`scripts/download/**`、`scripts/raw/**`（仅调用，不改规则）、`scripts/acquisition-meta.ts`、`scripts/collect/browser.ts`、`scripts/split/index.ts`（仅 meta 兼容适配）、`apps/admin/src/server/app.ts`、`apps/admin/src/server/app.test.ts`、`apps/admin/src/server/split-service.ts`（仅 meta 兼容适配）、`apps/admin/src/web/api.ts`、`apps/admin/src/web/pages/NovelPage.tsx`（仅移除旧 meta 字段引用以保持编译）、根 `package.json`（新增 `data:clean` 脚本）；不改 split 前缀判据与前端整体样式。
- **依赖**：T01、T02
- **验收**：
  1. `pnpm data:download:test` 与 `pnpm --filter ./apps/admin test` 全绿：覆盖适配器注册表、qishuxia TXT 链接识别、假浏览器下载成功/失败、上传任意文件名/50MB 上限、清洗报告与 meta 新结构、`.source` 保留、`.txt`/meta 原子替换、失败不覆盖上一版文件与原件、EPERM 清理失败不覆盖真实结果、不请求官方章节页。
  2. `pnpm typecheck` 通过；下载成功返回值与 `GET /novels/{id}/acquisition`、`GET /download-sources`、`GET /novels/{id}/download/progress` 契约符合设计（进度阶段为 `preparing/book-page/downloading/cleaning/writing/done/failed`）。
  3. 离线 CLI 冒烟：`pnpm data:download --book <id> --from <fixture.txt>` 写出 `.source`/`.txt`/meta 并含 `clean.ruleVersion` 与 `sourceSha256`；`pnpm data:clean --book <id>` 可从 `.source` 重跑清洗并保持幂等。
- **回滚**：`git revert <sha>`；本地 `data/raw-novel/**` 不入库，回滚后旧代码可能无法读取新 meta，如需清理可手工删除对应本机 `.source`/`.txt`/meta 并重新获取；无事实源数据迁移。
- **参考**：`docs/design/10-pipeline.md#10-正文获取与-raw-清洗`、`docs/design/30-admin.md#正文获取`、`docs/api/10-api-admin.md#post-novelsidraw`

### T04 切章前缀化与 novel_source 写回口径
- **目标**：切章只读取清洗后 `{id}.txt` 从第 1 章起连续覆盖样本的前缀；守恒只计入切章策略丢弃行；`novel_source` 写回 `rawCleanRuleVersion`、`encoding`/`droppedLineCount` 新口径；`data:split` 不再接受 `--encoding`。
- **改动范围**：`scripts/split/**`、`apps/admin/src/server/split-service.ts`、`apps/admin/src/server/app.test.ts`（仅切章/报告相关断言）；不改下载、raw 管线、前端页面。
- **依赖**：T03
- **验收**：
  1. `pnpm data:split:test` 全绿：前缀范围判据、尾部不参与判据、守恒等式、短章严格度、` 1 第1章` 清洗后切章、无 `--encoding` 入口。
  2. `pnpm --filter ./apps/admin test` 全绿：`POST /novels/{id}/split` 只取前缀、报告契约与 `novel_source` 写回字段（`rawCleanRuleVersion`、`encoding`、`droppedLineCount`）正确。
  3. `pnpm typecheck` 通过；旧本地 meta 缺少 `clean` 时按设计缺省值处理且不崩溃。
- **回滚**：`git revert <sha>`；不迁移既有事实源数据（当前仓库无真实观测；历史书目在下次切章时补齐可选字段）。
- **参考**：`docs/design/10-pipeline.md#6-判据`、`docs/design/10-pipeline.md#103-raw-清洗管线`、`docs/api/10-api-admin.md#post-novelsidsplit`、`docs/db/10-db-library.md#novel_source-语料来源登记`

### T05 Ant Design v6 接入骨架与主题/CSS Variables 验证
- **目标**：后台引入 Ant Design v6（含 `@ant-design/icons`、显式 `@ant-design/cssinjs` 依赖），建立 `StyleProvider layer` + `ConfigProvider`（`cssVar.key`、token 映射、`zhCN`）+ `<App>`；全局 CSS 声明 `@layer theme, base, antd, components, utilities;` 后导入 Tailwind 4；`tokens.css` 增加宽屏 measure 语义变量；完成 `@layer`/Tokens 注入/Preflight 共存的最小实测验证。
- **改动范围**：`apps/admin/package.json`、`apps/admin/src/web/main.tsx`、`apps/admin/src/web/App.tsx`、`apps/admin/src/web/styles/global.css`、`apps/admin/src/web/theme.ts`、`packages/ui/tokens.css`；不改业务页面。
- **依赖**：无
- **验收**：
  1. `pnpm --filter ./apps/admin typecheck`、`pnpm --filter ./apps/admin build`、`pnpm --filter ./apps/admin test` 通过；`antd lint apps/admin/src` 无阻塞错误。
  2. 启动后台页面实测计算样式：AntD 组件样式位于 `antd` 层、Tailwind `theme/base/components/utilities` 层序正确、`--ant-*` 变量与项目 `--color-*` 变量互不覆盖；`/` 页面正常渲染无控制台错误（保留验收证据）。
  3. 记录并确认 AntD v6 的 `cssVar` 实际形态与 `antd/dist/reset.css` 不引入策略；若实测与设计文档有出入，同时更新 `docs/design/architecture.md` 与 `docs/ui/DESIGN.md`。
- **回滚**：`git revert <sha>`；移除新增依赖与 Provider 包装，无数据变更。
- **参考**：`docs/design/architecture.md#后台样式与-ant-design-css-variables`、`docs/ui/DESIGN.md#后台组件库`、`docs/ui/DESIGN.md#token-落点`

### T06 正文获取与切章校对页改造
- **目标**：正文获取页移除程序侧技术字段；上传接受任意文件名并展示清洗摘要；下载入口使用来源适配器列表与书籍页 URL；进度按阶段展示；切章报告按业务化契约展示（中文判据表、失败/警告、样本统计、候选表四列、人工排除清单；去掉置信度/理由码/规则版本/截断信息）。
- **改动范围**：`apps/admin/src/web/pages/NovelPage.tsx`；不改 `apps/admin/src/web/api.ts`（T03 已提供）、不改共享 `ErrorNotice`/`BookWorkspaceHeader`（T08 处理）。
- **依赖**：T04、T05
- **验收**：
  1. `pnpm --filter ./apps/admin typecheck` 通过；`pnpm --filter ./apps/admin test` 通过。
  2. 用 `ui-verifier` 在开发服务器实测 `/novels/qidian-1041637443`（及缺失状态书）：上传任意文件名成功并展示清洗摘要；下载入口仅列注册表来源、qishuxia URL 必填；进度阶段文案正确；错误提示展示错误码与具体失败原因；切章报告无置信度/理由码/规则版本/截断信息；页面无路径/SHA/mtime/内部字段名。
  3. 验收证据（截图/断言）随任务提交说明记录；无阻塞问题。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/design/30-admin.md#正文获取`、`docs/design/30-admin.md#切章校对`、`docs/design/test.md#手工验收清单`

### T07 标注工作台改造（宽屏/表单/控件/引文/草稿队列）
- **目标**：标注工作台按设计改造：视口 ≥1440px 进入宽屏模式（流式最大 1600px，≥1664px 完整 1600px；导航同宽；<1440px 回退 1280px 单栏）；AntD `Splitter` 可拖拽双栏、左侧正文 sticky 独立滚动、右侧 5 层锚点导航；表单字段常显、留空/填值/「无结果」标记；枚举显示 `optionLabels` 中文名、ref 用中文词表选择；位置/引文使用字段旁操作与引文卡片；移除 annotator/sourceRef/偏移/mtime/字段名等技术信息；草稿队列业务化。
- **改动范围**：`apps/admin/src/web/pages/AnnotatePage.tsx`、`apps/admin/src/web/pages/AnnotateListPage.tsx`、`apps/admin/src/web/components/annotate/**`；不改 `annotate/model.ts` 的保存数据结构、不改 `apps/admin/src/web/api.ts`、不改共享 `BookWorkspaceHeader`（必要时仅传空 lede）。
- **依赖**：T01、T03、T05（在 T06 完成后执行，避免共享样式冲突）
- **验收**：
  1. `pnpm --filter ./apps/admin typecheck` 通过；`pnpm --filter ./apps/admin test` 通过（含已有 schema/引文/坐标/草稿校验）。
  2. 用 `ui-verifier` 在 `/novels/qidian-1041637443/annotate` 实测并取证：≥1440px 与 <1440px 的布局切换；Splitter 拖拽与 5 层锚点；留空/填值自动已评估/「无结果」absent/na；枚举多选可点击、ref 显示中文名；选中文本→字段旁取选区起点/区间与引用当前选区→引文卡片可删除；界面无 `NN.txt`/observation/dimensionId/valueType/cardinality/sourceRef/mtime 等文案；草稿队列业务化。
  3. 保存后事实源观测/引文结构与现有 `data:check` 校验保持兼容（`pnpm data:check` 通过）。
- **回滚**：`git revert <sha>`；无数据迁移（保存结构未改）。
- **参考**：`docs/design/30-admin.md#标注工作台`、`docs/design/10-pipeline.md#112-人工工作台与-agent-cli-草稿`、`docs/design/test.md#手工验收清单`、`docs/ui/DESIGN.md#版式`

### T08 其余后台页面文案清理与 AntD 控件收口
- **目标**：书目列表、书目编辑、正文列表、数据体检、榜单组件与共享组件清除程序侧技术字段（路径、SHA、mtime、内部字段名、规则版本、接口路径等）；表单控件统一为 Ant Design v6；保留数据体检页的可读文件/字段定位例外。
- **改动范围**：`apps/admin/src/web/pages/BooksPage.tsx`、`apps/admin/src/web/pages/BookEditPage.tsx`、`apps/admin/src/web/pages/NovelListPage.tsx`、`apps/admin/src/web/pages/CheckPage.tsx`、`apps/admin/src/web/components/ranks/**`、`apps/admin/src/web/components/ErrorNotice.tsx`、`apps/admin/src/web/components/StatusBadge.tsx`、`apps/admin/src/web/components/BookWorkspaceHeader.tsx`、`apps/admin/src/web/components/NavLink.tsx`、`apps/admin/src/web/styles/global.css`（仅必要样式收口）。
- **依赖**：T06、T07
- **验收**：
  1. `pnpm --filter ./apps/admin typecheck`、`pnpm --filter ./apps/admin build`、`pnpm --filter ./apps/admin test` 通过。
  2. 用 `ui-verifier` 抽查 `/books`、`/books/qidian-1041637443/edit`、`/novels`、`/ranks`、`/check`：技术字段（路径/SHA/mtime/内部字段名/规则版本/接口路径）不再展示；数据体检页保留可读文件与字段定位；表单/弹层/表格控件为 Ant Design v6 且视觉保持 tokens（8px 圆角、无阴影、语义色）。
  3. `apps/admin/src` 中检索 `NN.txt`、`observation`、`evidence`、`sourceRef`、`mtime：`、`raw SHA`、`novelSource` 等程序侧文案，除数据体检页可读定位与代码内部类型外不出现于页面文案。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/design/30-admin.md#页内闭环原则`、`docs/design/30-admin.md#书目列表`、`docs/design/30-admin.md#书目编辑`、`docs/design/test.md#手工验收清单`

### T09 全量验证与设计文档状态收尾
- **目标**：全部改造完成后运行全量离线验证，并同步设计文档/README 中「改造设计稿/待实施」状态为已实现，确保文档与代码、schema 与 `docs/db` 一致。
- **改动范围**：`docs/design/30-admin.md`、`docs/design/10-pipeline.md`、`docs/design/architecture.md`、`docs/api/00-api-index.md`、`docs/api/10-api-admin.md`、`docs/design/test.md`、`README.md`；不改业务代码。
- **依赖**：T01、T02、T03、T04、T05、T06、T07、T08
- **验收**：
  1. 全量离线自测全绿：`pnpm typecheck`、`pnpm lint`、`pnpm data:check:test`、`pnpm data:split:test`、`pnpm data:collect:test`、`pnpm data:download:test`、`pnpm data:annotate:test`、`pnpm --filter ./apps/web test`、`pnpm --filter ./apps/admin test`、`pnpm gate:test`；`pnpm data:check` 通过。
  2. 文档状态与实现一致：设计/接口/README 中不再残留对应能力的「待实施/改造设计稿」标记；`docs/db/` 与 `packages/schema` 字段一致。
  3. 按 `docs/design/test.md` 手工验收清单逐项有记录，无未关闭阻塞项。
- **回滚**：`git revert <sha>`；纯文档状态同步。
- **参考**：`docs/design/tasks.md`、`docs/design/test.md`、`docs/docs-map.md`

## 并行与依赖说明

- T01、T02、T05 可并行（改动范围无交集）。
- T03 依赖 T01、T02；T04 依赖 T03；T06 依赖 T04、T05；T07 依赖 T01、T03、T05，并排在 T06 之后；T08 排在 T06、T07 之后；T09 最后。
- 任何情况下修改 `packages/schema` 的 commit 必须同步包含 `docs/db/` 对应改动（T01）。
