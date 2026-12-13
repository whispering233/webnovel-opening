# 任务卡片

本批次完成线：**能读到静态成品** —— 真实切章产物进事实源，静态站能构建出矩阵、详情页与综述页。不含后台界面、采集命令、CI 发布，它们属于下一批次。

执行约定：一张卡片执行完并验证通过后立即删除；`CHANGELOG.md` 不出现卡片编号。

## 卡片清单

### T08 详情页与名次曲线

- **目标**：单书页面展示元数据、按层分组的观测、可展开引文与手写 SVG 名次曲线
- **改动范围**：`apps/web/src/pages/books/[id].astro`、`apps/web/src/components/chart/**`、`apps/web/src/pages/books/[id].astro` 相关组件
- **依赖**：无
- **验收**：
  1. 一条观测可展开其引文，定位章号与 `charLength` 内偏移一致
  2. 名次曲线为内联 SVG，无图表库依赖；颜色全部来自 token
  3. 无名次数据时不渲染空图，显示「无榜单数据」而不是空白
- **回滚**：`git revert <sha>`
- **参考**：`docs/design/20-rendering.md`（详情页、图表）、`docs/db/10-db-library.md`（`rank_record`）
