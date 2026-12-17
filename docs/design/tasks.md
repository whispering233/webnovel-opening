# 任务卡片

任务卡片只由主会话修改；规则见根目录 [`AGENTS.md`](../../AGENTS.md)。修改 `packages/schema` 的 commit 必须同时包含 `docs/db/` 对应改动。

### T01 qishuxia 搜索解析与适配器搜索能力
- **目标**：为 qishuxia 建立搜索结果页纯解析器（`ul.txt-list.txt-list-row5 > li` 的 `s1`–`s5`；分类去方括号、书页 URL 归一为 `https://www.qishuxia.com/book/{id}/`、`updatedAt` 保留 `MM-DD`、`latestChapter` 缺失为空串、按 `bookId` 去重；容器存在且 0 行返回 `[]`，容器缺失/异常报错）；来源适配器与网络类型增加可选 `search`/`searchForm` 能力，qishuxia 实现 search；`GET /download-sources` 的来源项增加 `searchable`。
- **改动范围**：`scripts/download/**`（类型、qishuxia 适配器、来源注册表、离线自测）；不改后台接口、前端与文档
- **依赖**：无
- **验收**：
  1. `pnpm data:download:test` 全绿，新增离线夹具覆盖同名多版本保留、按 bookId 去重、分类方括号清理、URL 归一、字段缺失、空容器返回 `[]`、容器缺失报错、缺少 `searchForm` 报错；`listDownloadSources()` 返回项为 `{ id, label, searchable }`
  2. `pnpm typecheck`、`pnpm lint` 通过
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：[10-pipeline.md](10-pipeline.md#102-来源适配器与人工兜底)、[10-data-sources.md](../research/10-data-sources.md#33-qishuxiacom奇书网)、[10-api-admin.md](../api/10-api-admin.md#post-novelsiddownloadsearch)

### T02 可交互 CDP 表单搜索会话
- **目标**：在浏览器封装中增加基于真实无头浏览器的可交互 CDP 表单搜索能力（非 `--dump-dom`）：打开表单页、填写 `input[name=searchkey]`、点击搜索按钮（页面脚本提交）、等待结果列表渲染后读取 DOM 并返回 HTML；设置超时与明确错误，临时 profile 用后清理且清理失败不覆盖结果；复用现有 CDP 连接与 UTF-8 规则。
- **改动范围**：`scripts/collect/browser.ts`、`scripts/collect/self-test.ts`（新增纯函数/参数拼装等离线断言）；不改后台接口与前端
- **依赖**：无
- **验收**：
  1. `pnpm typecheck`、`pnpm lint`、`pnpm data:collect:test` 通过（离线部分不启动真实浏览器）
  2. 受控真实浏览器验证一次：对奇书网首页提交一次 `捞尸人` 搜索并返回包含 `ul.txt-list.txt-list-row5` 结果列表的 DOM，临时 profile 清理；遵守站点限速，最多 1 次真实搜索请求（失败最多重试 1 次后停止并记录）
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：[10-pipeline.md](10-pipeline.md#102-来源适配器与人工兜底)、[10-data-sources.md](../research/10-data-sources.md#33-qishuxiacom奇书网)

### T03 搜索 API 与限流/单飞
- **目标**：实现 `POST /api/novels/:id/download/search`：校验书目存在（1002）、来源/参数（1001）；调用来源适配器 search；返回 `target`（当前书名+作者名）与候选 `titleMatch`/`authorMatch`；进程内全局单飞 + 30 秒冷却（含失败；注入时钟可测），冷却/并发返回 1008 与 `retryAfterSeconds`；站点自身 30 秒间隔提示映射 1008；外部不可用/结构异常 1007；不写事实源、不下载文件、不写语料目录；同步 API 索引状态。
- **改动范围**：`apps/admin/src/server/**`、`docs/api/00-api-index.md`（接口状态列）；不改 `packages/schema`、事实源结构
- **依赖**：T01、T02
- **验收**：
  1. `pnpm --filter ./apps/admin test` 全绿，新增覆盖：成功候选与 target/匹配标记/空结果；1002；1001（空 query、未知来源、不支持搜索）；1007（搜索抛错/结果页异常）；1008（冷却中、并发搜索、站点 30 秒提示）及 `retryAfterSeconds`，通过注入时钟与受控假搜索测试，不启动浏览器、不真实等待 30 秒；调用前后 `data/library`、`data/raw-novel`、`.data` 无新增/变更
  2. `pnpm typecheck`、`pnpm lint` 通过；`docs/api/00-api-index.md` 搜索接口状态改「已实现」
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：[10-api-admin.md](../api/10-api-admin.md#post-novelsiddownloadsearch)、[30-admin.md](30-admin.md#正文获取)

### T04 正文获取页搜索下载交互
- **目标**：把正文获取单书页的「下载整本 TXT」改为整行搜索下载卡片：来源（`searchable` 才显示搜索区）、搜索框默认当前书名并可改作者、手动点击/回车触发且不自动搜索、loading、成功后 30 秒冷却倒计时与禁用、1008 展示 `retryAfterSeconds`；候选表（书名/作者/分类/最新章节/更新时间/单选选择）带书名/作者匹配标记，仅唯一精确匹配预选，无选中时「下载所选版本」禁用；点击后弹确认框展示候选与当前书目差异、已有本机语料时的覆盖提示，确认才用候选 `bookUrl` 调用现有下载清洗流程；失败/空结果保留查询词与上次候选（旧候选标注「上次搜索（查询词）」）；「手动填写书籍页链接」折叠兜底；上传原始 txt 保留独立卡片置于下载卡下方。
- **改动范围**：`apps/admin/src/web/api.ts`、`apps/admin/src/web/pages/NovelPage.tsx`、`apps/admin/src/web/components/novels/**`（如需拆分组件）、`apps/admin/src/web/styles/global.css`
- **依赖**：T03
- **验收**：
  1. `pnpm --filter ./apps/admin typecheck`、`pnpm lint` 通过
  2. 浏览器检查 `/novels/qidian-1041637443`：搜索框默认「捞尸人」且进入页面不自动请求；搜索后候选表与匹配标记显示，唯一精确匹配预选、未选中时下载按钮禁用；确认框展示候选/当前书目差异与已有语料覆盖提示、取消不触发下载；确认后走现有下载进度与清洗；成功后 30 秒冷却倒计时、1008 显示等待秒数；失败/空结果保留查询与上次候选并标注；手动 URL 折叠区可用；上传卡片保留；页面不显示文件路径/内部字段
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：[30-admin.md](30-admin.md#正文获取)、[test.md](test.md#手工验收清单)

### T05 全量验证与收尾
- **目标**：确认 B 组测试、构建、门禁与真实站点受控验证通过，接口状态与设计文档一致，任务卡片清空。
- **改动范围**：无代码改动；仅在验证发现不一致时修正 `docs/api/00-api-index.md` 状态列
- **依赖**：T01、T02、T03、T04
- **验收**：
  1. `pnpm typecheck`、`pnpm lint`、`pnpm data:download:test`、`pnpm data:collect:test`、`pnpm --filter ./apps/admin test`、`pnpm --filter ./apps/web test`、`pnpm --filter ./apps/web build`、`pnpm --filter ./apps/admin build`、`pnpm data:check --ci`、`pnpm gate:source`、`pnpm gate:md`、`pnpm gate:dist` 全绿
  2. 浏览器实测 `/novels/qidian-1041637443` 真实搜索一次（遵守 30 秒限速，最多 1 次请求）：展示候选且无新增写入 `data/library/`、`data/raw-novel/`；取消确认框不触发下载；手动 URL 折叠区与上传卡片可用；确认 `docs/api/00-api-index.md` 搜索接口状态与实现一致，并清空已完成任务卡
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：[test.md](test.md#手工验收清单)、[10-api-admin.md](../api/10-api-admin.md#post-novelsiddownloadsearch)
