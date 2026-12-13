# 任务卡片

本批次完成线：**能读到静态成品** —— 真实切章产物进事实源，静态站能构建出矩阵、详情页与综述页。不含后台界面、采集命令、CI 发布，它们属于下一批次。

执行约定：一张卡片执行完并验证通过后立即删除；`CHANGELOG.md` 不出现卡片编号。

## 卡片清单

### T01 工作区骨架与工具链

- **目标**：`pnpm install` 成功；空壳状态下 `pnpm typecheck` 与 `pnpm lint` 全绿
- **改动范围**：根 `package.json`、`pnpm-workspace.yaml`、`tsconfig.base.json`、`eslint.config.js`、`apps/{web,admin}/`、`packages/{schema,ui}/` 的 `package.json` 与 `tsconfig.json`；不写任何业务逻辑
- **依赖**：无
- **验收**：
  1. `pnpm install && pnpm -r exec tsc --noEmit && pnpm lint` 退出码均为 0
  2. `pnpm-workspace.yaml` 同时匹配 `apps/*` 与 `packages/*`，`pnpm ls -r --depth -1` 列出 4 个包
- **回滚**：`git revert <sha>`
- **参考**：`docs/design/architecture.md`（包结构、依赖链）

### T02 事实源 schema 与数据校验

- **目标**：`pnpm data:check --ci` 能对 `data/library/` 全量校验并逐条定位错误；保留字与未知键被拒绝
- **改动范围**：`packages/schema/**`；不改 `data/library/` 内容
- **依赖**：T01
- **验收**：
  1. 构造 4 个坏样本（未知键、`content` 保留字、悬空 `dimensionId`、单值维度重复），各自失败且报错含文件与字段路径
  2. 一个合法的最小样本（1 本书 + 1 条观测 + 1 条引文）通过
- **回滚**：`git revert <sha>`
- **参考**：`docs/db/00-db-index.md`（全局字段约定）、`docs/db/10-db-library.md`、`docs/db/20-db-analysis.md`、`docs/design/test.md`（数据校验）

### T03 字典种子数据

- **目标**：四个字典文件就位，内容与设计文档逐条一致，`data:check --ci` 通过
- **改动范围**：`data/library/dimensions.json`、`motifs.json`、`paradigms.json`、`platforms.json`
- **依赖**：T02
- **验收**：
  1. `dimensions.json` 恰为 18 条，`id` / `valueType` / `cardinality` 与 `docs/db/20-db-analysis.md` 附录表逐行一致
  2. `motifs.json` 两级父子深度 ≤2、`axis` 两值齐备、别名全局唯一；`paradigms.json` 每条 `criterion` 非空
- **回滚**：`git revert <sha>`
- **参考**：`docs/db/20-db-analysis.md`（附录：v1 维度清单）

### T04 切章管线

- **目标**：`pnpm data:split --book <id>` 产出 `01..NN.txt`、`_report.json` 与 `novel_source`（含全书守恒与 `splitPolicy`）；同一输入重跑得到同一 `sha256`
- **改动范围**：`scripts/split/**`、`scripts/data-check/**`；产物写 `data/preprocess-novel/`（不入库）与 `data/library/books/*.json` 的 `novelSource` 块
- **依赖**：T03
- **验收**：
  1. 3 个合成样本（UTF-8 干净 / GB18030 带广告行 / 带卷首目录）各自产出预期章数与标题，报告含 8 项判据结论
  2. 连续两次切章，`book_chapter.sha256` 完全一致；改一个 CRLF 换行后指纹不变
  3. 真实语料存在时抽查 **1 本**，人工判断与判据结论一致
- **回滚**：`git revert <sha>`；产物目录可删，无数据迁移
- **参考**：`docs/design/10-pipeline.md` §1–§7、`docs/design/test.md`（切章判据）、`docs/db/10-db-library.md`（`book_chapter`、`novel_source`）

### T05 静态站骨架与论文变体

- **目标**：`apps/web` 能构建出可读 HTML；首页与一个静态占位详情页在关闭 JS 后完整可读；`tokens.css` 落地三变体
- **改动范围**：`apps/web/**`、`packages/ui/tokens.css`；不接矩阵与引用语法
- **依赖**：T03
- **验收**：
  1. `pnpm --filter ./apps/web build` 成功；`dist` 内不含 `raw-novel` / `preprocess-novel` 字面量
  2. 关闭 JS 后正文、标题层级、目录可见；页面无 `client:*` 岛
  3. `tokens.css` 单文件包含三变体差异项，组件无内联样式
- **回滚**：`git revert <sha>`
- **参考**：`docs/ui/DESIGN.md`、`docs/design/20-rendering.md`（产物边界、内容集合）

### T06 矩阵视图

- **目标**：列表页以「书 × 维度」矩阵呈现，可按列排序、按平台/分层/范式筛选，状态写进 URL
- **改动范围**：`apps/web/src/pages/index.astro`、`apps/web/src/components/matrix/**`
- **依赖**：T05
- **验收**：
  1. 20 本合成书目下，任一列排序与任一筛选生效，刷新后 URL 可还原视图
  2. 四态（未评估 / `absent` / `na` / 有值）视觉可分辨；`multi` 维度超过 2 个显示 `+N`
  3. 新增岛数量 ≤1，并在 `docs/design/20-rendering.md` 岛清单登记
- **回滚**：`git revert <sha>`
- **参考**：`docs/design/20-rendering.md`（主视图：矩阵）、`docs/ui/DESIGN.md`（数据表变体）

### T07 引用语法与综述页

- **目标**：`{{obs:}}` / `{{book:}}` / `{{dim:}}` 在构建期解析；综述页用论文变体排版（编号小节、摘要块、脚注、参考文献）
- **改动范围**：`apps/web/src/lib/remark-*/**`、`apps/web/src/pages/review/**`、`data/library/review/*.md`
- **依赖**：T06
- **验收**：
  1. 引用不存在的 id 时构建失败并指出文件与 id；合法引用渲染为判定值 + 可展开引文
  2. `dist` 中无残留 `{{...}}`；关闭 JS 后目录、脚注、参考文献完整
  3. 综述 Markdown 中不存在 ≥40 字的连续引号内文本（门禁 9 的本地等价检查）
- **回滚**：`git revert <sha>`
- **参考**：`docs/design/20-rendering.md`（引用语法、综述页）、`docs/ui/DESIGN.md`（论文变体）

### T08 详情页与名次曲线

- **目标**：单书页面展示元数据、按层分组的观测、可展开引文与手写 SVG 名次曲线
- **改动范围**：`apps/web/src/pages/books/[id].astro`、`apps/web/src/components/chart/**`、`apps/web/src/pages/books/[id].astro` 相关组件
- **依赖**：T07
- **验收**：
  1. 一条观测可展开其引文，定位章号与 `charLength` 内偏移一致
  2. 名次曲线为内联 SVG，无图表库依赖；颜色全部来自 token
  3. 无名次数据时不渲染空图，显示「无榜单数据」而不是空白
- **回滚**：`git revert <sha>`
- **参考**：`docs/design/20-rendering.md`（详情页、图表）、`docs/db/10-db-library.md`（`rank_record`）
