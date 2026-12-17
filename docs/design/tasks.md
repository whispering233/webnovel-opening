# 任务卡片

任务卡片只由主会话修改；规则见根目录 [`AGENTS.md`](../../AGENTS.md)。修改 `packages/schema` 的 commit 必须同时包含 `docs/db/` 对应改动。

### T04 正文获取页搜索下载交互
- **目标**：把正文获取单书页的「下载整本 TXT」改为整行搜索下载卡片：来源（`searchable` 才显示搜索区）、搜索框默认当前书名并可改作者、手动点击/回车触发且不自动搜索、loading、成功后 30 秒冷却倒计时与禁用、1008 展示 `retryAfterSeconds`；候选表（书名/作者/分类/最新章节/更新时间/单选选择）带书名/作者匹配标记，仅唯一精确匹配预选，无选中时「下载所选版本」禁用；点击后弹确认框展示候选与当前书目差异、已有本机语料时的覆盖提示，确认才用候选 `bookUrl` 调用现有下载清洗流程；失败/空结果保留查询词与上次候选（旧候选标注「上次搜索（查询词）」）；「手动填写书籍页链接」折叠兜底；上传原始 txt 保留独立卡片置于下载卡下方。
- **改动范围**：`apps/admin/src/web/api.ts`、`apps/admin/src/web/pages/NovelPage.tsx`、`apps/admin/src/web/components/novels/**`（如需拆分组件）、`apps/admin/src/web/styles/global.css`
- **依赖**：无
- **验收**：
  1. `pnpm --filter ./apps/admin typecheck`、`pnpm lint` 通过
  2. 浏览器检查 `/novels/qidian-1041637443`：搜索框默认「捞尸人」且进入页面不自动请求；搜索后候选表与匹配标记显示，唯一精确匹配预选、未选中时下载按钮禁用；确认框展示候选/当前书目差异与已有语料覆盖提示、取消不触发下载；确认后走现有下载进度与清洗；成功后 30 秒冷却倒计时、1008 显示等待秒数；失败/空结果保留查询与上次候选并标注；手动 URL 折叠区可用；上传卡片保留；页面不显示文件路径/内部字段
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：[30-admin.md](30-admin.md#正文获取)、[test.md](test.md#手工验收清单)

### T06 qishuxia 搜索解析兼容表头行
- **目标**：解析结果列表时跳过无书页链接的表头行（`<li>` 中 `s2` 无 `<a>`）；仅表头行时返回 `[]`；有效链接但书页地址非法仍报错。
- **改动范围**：`scripts/download/qishuxia.ts`、`scripts/download/self-test.ts`
- **依赖**：无
- **验收**：
  1. `pnpm data:download:test` 全绿，新增表头行夹具解析、仅表头返回 `[]`、非法书页链接报错用例
  2. `pnpm typecheck`、`pnpm lint` 通过；对实测保存的奇书网搜索结果 HTML 解析出 11 条候选（离线验证，无需再次请求站点）
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：[10-data-sources.md](../research/10-data-sources.md#33-qishuxiacom奇书网)、[10-pipeline.md](10-pipeline.md#102-来源适配器与人工兜底)

### T05 全量验证与收尾
- **目标**：确认 B 组测试、构建、门禁与真实站点受控验证通过，接口状态与设计文档一致，任务卡片清空。
- **改动范围**：无代码改动；仅在验证发现不一致时修正 `docs/api/00-api-index.md` 状态列
- **依赖**：T04、T06
- **验收**：
  1. `pnpm typecheck`、`pnpm lint`、`pnpm data:download:test`、`pnpm data:collect:test`、`pnpm --filter ./apps/admin test`、`pnpm --filter ./apps/web test`、`pnpm --filter ./apps/web build`、`pnpm --filter ./apps/admin build`、`pnpm data:check --ci`、`pnpm gate:source`、`pnpm gate:md`、`pnpm gate:dist` 全绿
  2. 浏览器实测 `/novels/qidian-1041637443` 真实搜索一次（遵守 30 秒限速，最多 1 次请求）：展示候选且无新增写入 `data/library/`、`data/raw-novel/`；取消确认框不触发下载；手动 URL 折叠区与上传卡片可用；确认 `docs/api/00-api-index.md` 搜索接口状态与实现一致，并清空已完成任务卡
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：[test.md](test.md#手工验收清单)、[10-api-admin.md](../api/10-api-admin.md#post-novelsiddownloadsearch)
