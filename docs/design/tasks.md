# 任务卡片

本批次完成线：**能读到静态成品** —— 真实切章产物进事实源，静态站能构建出矩阵、详情页与综述页。不含后台界面、采集命令、CI 发布，它们属于下一批次。

执行约定：一张卡片执行完并验证通过后立即删除；`CHANGELOG.md` 不出现卡片编号。

## 卡片清单

### T06 矩阵视图

- **目标**：列表页以「书 × 维度」矩阵呈现，可按列排序、按平台/分层/范式筛选，状态写进 URL
- **改动范围**：`apps/web/src/pages/index.astro`、`apps/web/src/components/matrix/**`
- **依赖**：无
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
