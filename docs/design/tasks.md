# 任务卡片

### T01 移除 nhf2tj 来源适配器并恢复奇书网下载口径
- **目标**：下载核心只保留奇书网整本 TXT 适配器与人工导入；删除 nhf2tj 适配器、前缀来源相关类型与自测，恢复奇书网下载进度/失败原因/成功待切章原因与 CLI 输出文案。
- **改动范围**：`scripts/download/**`（删除 `nhf2tj.ts`；`sources.ts` 仅保留 `qishuxiaAdapter`；`types.ts` 移除 `DownloadNetwork.sleep`；`qishuxia.ts` 进度/错误恢复为下载整本 TXT 口径；`book.ts` 恢复 `下载失败`、`正在准备下载…`、`已下载并清洗，待切章`；`index.ts` 移除 sleep 注入与恢复成功输出；`self-test.ts` 移除 nhf2tj 导入/夹具/用例，注册表断言恢复 1 个适配器，30 章 raw+切章兼容用例改用 `runManualBytesImport` 保留覆盖并保留 `runSplit` 引用）；不改 `apps/admin/**`、schema、文档。
- **依赖**：无
- **验收**：
  1. `pnpm data:download:test` 全绿：清理全部 nhf2tj 用例后，断言 `DOWNLOAD_SOURCE_ADAPTERS` 仅含 `qishuxia`、nhf2tj URL 匹配为 `null` 且 `resolveDownloadSource('nhf2tj')` 报未知来源；奇书网进度/错误/成功原因与 CLI 输出为下载口径；人工导入 30 章合成文本经 raw 清洗后可被 `runSplit` 识别为 30 章且满足样本判据。
  2. `scripts/download/**` 不含 `nhf2tj`/`年后小说网`/章节页前缀逻辑；`pnpm typecheck` 与 `pnpm lint` 通过。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/design/10-pipeline.md#102-来源适配器与人工兜底`、`docs/design/10-pipeline.md#104-raw-结构状态与-meta`、`docs/design/config.md`、`docs/design/test.md`

### T02 后台移除 nhf2tj 接入并恢复下载整本 TXT 文案
- **目标**：后台下载链路不再注入/要求限速 `sleep`，只按 URL 路由到奇书网；单书页、搜索/确认、错误与状态提示恢复「下载整本 TXT」口径；保留历史 `已获取并清洗，待切章` 的 `pending_split` 兼容；不展示来源名。
- **改动范围**：`apps/admin/**`（`src/server/app.ts` 移除下载 network 的 sleep 注入但保留 `AdminAppDeps.sleep` 供榜单采集、恢复 IDLE/进度/1003/完成与失败文案、`PENDING_SPLIT_REASONS` 同时包含 `已下载并清洗，待切章` 与历史 `已获取并清洗，待切章`；`src/server/split-service.ts`、`src/server/book-validation.ts` 恢复原文提示；`src/web/pages/NovelPage.tsx`、`src/web/components/novels/DownloadSearchPanel.tsx`、`src/web/components/ErrorNotice.tsx`、`src/web/components/StatusBadge.tsx`、`src/web/pages/CheckPage.tsx`、`src/web/pages/AnnotatePage.tsx` 恢复下载整本 TXT 文案；`src/server/app.test.ts` 删除 nhf2tj 路由/文案用例，恢复奇书网测试与进度断言并补失败进度前缀断言）；保留既有状态词「获取失败 / 尚未获取正文」、`check-service.ts` 与 `download-reason.ts` 通用状态提示不改；不改 `scripts/download/**`、schema、文档。
- **依赖**：T01
- **验收**：
  1. `pnpm --filter ./apps/admin test` 全绿：删除 nhf2tj 用例后，奇书网下载测试断言 `meta.reason=已下载并清洗，待切章`、失败原因 `下载整本 TXT 失败`、进度/完成文案为下载口径，失败后 `GET /download/progress` 的 `message` 以 `下载失败：` 开头并等于 `下载失败：下载整本 TXT 失败`；`pendingReasons` 同时覆盖 `已下载并清洗，待切章` 与历史 `已获取并清洗，待切章`；1003 hint 为「先下载或上传正文并完成切章。」。
  2. 前端文案精确断言：存在「下载整本 TXT」「重新下载整本 TXT」「搜索可下载版本」「下载所选版本」「确认下载所选版本」「确认下载并清洗」等旧口径；不存在本次新增的精确短语「搜索可获取版本」「获取所选版本」「确认获取所选版本」「确认获取并清洗」「获取并清洗完成」「先上传原文或获取正文」「上传或获取正文」「获取失败，请重试获取正文或上传原文」「经真实无头浏览器获取并清洗」「重新获取正文」，且页面文件不含 `nhf2tj`/`年后小说网`；不断言裸子串 `获取正文`/`获取失败`（既有状态词保留）；`apps/admin/src` 不含 nhf2tj 来源接入代码。
  3. `pnpm --filter ./apps/admin build`、`pnpm typecheck` 与 `pnpm lint` 通过。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/design/30-admin.md#单书正文获取与切章`、`docs/api/10-api-admin.md`（`GET /books`、`POST /novels/{id}/download`、`GET /novels/{id}/download/progress`）、`docs/design/test.md`
