# 任务卡片

本批次完成线：**能读到静态成品** —— 真实切章产物进事实源，静态站能构建出矩阵、详情页与综述页。不含后台界面、采集命令、CI 发布，它们属于下一批次。

执行约定：一张卡片执行完并验证通过后立即删除；`CHANGELOG.md` 不出现卡片编号。

## 卡片清单

### T07 引用语法与综述页

- **目标**：`{{obs:}}` / `{{book:}}` / `{{dim:}}` 在构建期解析；综述页用论文变体排版（编号小节、摘要块、脚注、参考文献）
- **改动范围**：`apps/web/src/lib/remark-*/**`、`apps/web/src/pages/review/**`、`data/library/review/*.md`
- **依赖**：无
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
