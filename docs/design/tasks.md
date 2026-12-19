# 任务卡片

### T01 新增 nhf2tj 章节页前缀来源适配器
- **目标**：`pnpm data:download --book <id> --url https://www.nhf2tj.com/{bookId}/` 通过真实无头浏览器逐章读取第 1 章起最多前 30 章，拼接为 UTF-8 前缀文本经 raw 清洗写入本机 `.source`/`.txt`/meta；失败不覆盖上一版；注册表、CLI 与自测覆盖该适配器。
- **改动范围**：`scripts/download/**`（`types.ts` 增加可选 `sleep`；新增 `nhf2tj.ts`；注册入 `sources.ts`；`index.ts` 注入真实 sleep；`book.ts` 成功/失败原因文案改为通用「获取」口径并保留历史待切章原因兼容；`qishuxia.ts` 进度文案改通用；更新 `self-test.ts`）；不改 `apps/admin/**`、schema、数据模型、文档。
- **依赖**：无
- **验收**：
  1. `pnpm data:download:test` 全绿，新增离线用例覆盖：URL 归一/拒绝、`#list` 顶部最新章节与分页后定位第 1 章、章节链接同源/同书号校验与去重、最多 30 章/不足 30 章/空目录/找不到第 1 章、`#content`/`#booktxt` 与 `h1.bookname` 抽取、段落/实体/脚本样式清理、每次请求（含重试）按 20 次/分调用注入 `sleep`、逐章失败重试一次、失败不覆盖、进度/错误不含站点名、`.source`/`sourceSha256`/`sourceUrl`/`sourceFileName`/generic profile 与 30 章合成文本经 raw 清洗后切章兼容。
  2. `pnpm typecheck` 与 `pnpm lint` 通过。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/design/10-pipeline.md#102-来源适配器与人工兜底`、`docs/design/10-pipeline.md#104-raw-结构状态与-meta`、`docs/research/10-data-sources.md` §3.8、`docs/design/test.md`

### T02 后台接入 nhf2tj 并统一获取正文文案
- **目标**：后台手动 URL 按适配器自动路由支持 nhf2tj（假网络测试不等待），获取进度使用通用文案且注入可测 `sleep`；单书页、搜索/确认、错误与状态提示统一为「获取正文」口径，历史原因展示兼容脱敏，不展示来源名。
- **改动范围**：`apps/admin/**`（`src/server/app.ts` 注入 `sleep`、进度/错误/1003 hint 与待切章兼容；`src/server/split-service.ts`、`src/server/book-validation.ts` 文案；`src/web/pages/NovelPage.tsx`、`src/web/components/novels/DownloadSearchPanel.tsx`、`src/web/components/ErrorNotice.tsx`、`src/web/components/StatusBadge.tsx`、`src/web/pages/CheckPage.tsx`、`src/web/pages/AnnotatePage.tsx`；`src/server/app.test.ts`）；不改 `scripts/download/**`、schema、数据模型、文档。
- **依赖**：T01
- **验收**：
  1. `pnpm --filter ./apps/admin test` 全绿；新增用例以假网络+假 `sleep` 验证 `POST /novels/{id}/download` 路由 nhf2tj 成功清洗（`meta.source=nhf2tj`、generic profile、前缀文本）、失败保留上一版、不产生真实等待；断言进度/失败文案不含站点名及 `1003` 新文案、新旧待切章原因均派生 `pending_split`。
  2. 前端不再出现「下载整本 TXT」「重新下载整本 TXT」「搜索可下载版本」「下载所选版本」「确认下载并清洗」等旧文案；`NovelPage`/`DownloadSearchPanel`/`ErrorNotice`/`StatusBadge`/`CheckPage`/`AnnotatePage` 使用「获取正文」「搜索可获取版本」「获取所选版本」「确认获取并清洗」「先上传原文或获取正文，并完成切章后再试」口径；页面仍不展示来源名称/路径/内部字段。
  3. `pnpm --filter ./apps/admin build`、`pnpm typecheck` 与 `pnpm lint` 通过。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/design/30-admin.md#单书正文获取与切章`、`docs/api/10-api-admin.md`（`POST /novels/{id}/download`、`GET /novels/{id}/download/progress`）、`docs/design/test.md`
