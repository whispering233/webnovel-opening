# 任务卡片

清单约定见仓库根 [`AGENTS.md`](../../AGENTS.md)「任务卡片」。

### T01 修复榜单 bookId 绑定与重抓幂等
- **目标**：已有/新建书目能绑定到所有期同 `(platformId, platformBookId)` 的榜单记录；重抓保留既有 `bookId`，平台作者/分类/状态字段变化能被识别；共享采集逻辑返回逐期结果（状态、记录数、拒绝原因，区分零记录异常与收缩保护）。
- **改动范围**：`scripts/collect/**`（`merge.ts`、`collect.ts`、`book-draft.ts`、`books.ts`、`ranks.ts`、`self-test.ts` 及同目录必要辅助模块）。不改后台、不改 schema、不改文档。
- **依赖**：无
- **验收**：
  1. `pnpm data:collect:test` 全绿，新增覆盖：按书目回填与重抓保留 `bookId`、`sameExceptCapturedAt` 比对平台作者/分类/状态、`data:books` 拒绝重复平台书目并回填所有期 `bookId`、`collectBoard` 逐期结果区分零记录异常与收缩拒绝
  2. `pnpm typecheck` 通过
  3. `git diff --stat` 仅含改动范围内文件，未改动 `data/library/**`
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/design/10-pipeline.md` §8.2.3、§8.3；`docs/db/10-db-library.md` `rank_record`

### T02 榜单数据管理端到端（后台 API 与榜单页）
- **目标**：后台新增「榜单」页双 Tab（按期快照 / 按书历史），可按已结束月份单期 top100 同步采集（收缩/换人/缺号拒绝后页内展示差异并二次确认），查看多源并列记录与归因链接，勾选未绑定记录生成书目草稿（默认 slug `{platformId}-{platformBookId}` 可改）并回填全期 `bookId`。
- **改动范围**：`apps/admin/src/server/**`、`apps/admin/src/web/**`（榜单页、组件、路由、导航、API 客户端、样式）、`docs/api/00-api-index.md`、`docs/api/10-api-admin.md`、`docs/design/30-admin.md`（仅对应接口与榜单状态/细节同步）。不改 `scripts/collect/**`、不改 schema。
- **依赖**：T01
- **验收**：
  1. `pnpm --filter ./apps/admin test` 全绿，覆盖 GET `/ranks`（按期/过滤/多源并列/`books` 摘要）、GET `/ranks/history`（按书聚合/50 本截断/`sourceUrl`）、POST `/ranks/collect`（未结束月份 1001、成功与 unchanged、收缩拒绝 1006 且 `kind=shrink-refusal`、`confirmShrink` 二次确认、并发 1006 且 `kind=collect-busy`、零记录或外部异常 1007）、POST `/books/from-rank`（默认/自定义/非法 slug、最新一期取数、跳过已有、批量逐行结果、全期回填 `bookId`）
  2. `pnpm typecheck`、`pnpm lint`、`pnpm --filter ./apps/admin build` 通过；`docs/api/00-api-index.md` 上述 4 个接口状态改为「已实现」，`docs/design/30-admin.md` 排行榜状态改为「已实现」
  3. 浏览器实测 `/ranks`（使用现有 `2026-11` 快照）：双 Tab 可切换、按期表显示 100 条记录、采集控件不可选当前月与未来月、页面无 `pnpm` 字样
- **回滚**：`git revert <sha>`；无数据迁移；联调产生的书目/榜单改动不提交
- **参考**：`docs/design/30-admin.md#排行榜`；`docs/api/10-api-admin.md` GET `/ranks`、GET `/ranks/history`、POST `/ranks/collect`、POST `/books/from-rank`；`docs/design/10-pipeline.md` §8.2.3、§8.3

### T03 来源同步与单书 enrich 端到端
- **目标**：榜单页来源状态卡可页内同步 DaoSearch 来源并刷新 `syncedAt`；书目编辑页可页内补齐单书元数据、指标与归因链接并展示 `changed/warnings`，失败按 1007/1008 展示（速率类附 `retryAfterSeconds`）。
- **改动范围**：`apps/admin/src/server/**`、`apps/admin/src/web/**`（来源状态卡与同步按钮、书目编辑页补齐元数据按钮与归因链接、API 客户端、测试）、`docs/api/00-api-index.md`、`docs/api/10-api-admin.md`、`docs/design/30-admin.md`（对应状态同步）。不改 `scripts/collect/**`、不改 schema。
- **依赖**：T02
- **验收**：
  1. `pnpm --filter ./apps/admin test` 全绿，覆盖 POST `/sources/sync`（缓存命中/刷新、保留 `boards`、1007/1008 映射、以仓库根读取 `.env.local`）与 POST `/books/{id}/enrich`（成功/无变化/warnings、1002/1007/1008/1004），测试全程注入 mock、不访问外网
  2. `pnpm typecheck`、`pnpm lint`、`pnpm --filter ./apps/admin build` 通过；`docs/api/00-api-index.md` 中 `/sources/sync`、`/books/{id}/enrich` 状态改为「已实现」
  3. 页面验收：`/ranks` 来源状态卡显示平台 `syncedAt` 与「同步来源」按钮；`/books/{id}/edit` 显示「补齐元数据」按钮与 `sourceUrl` 归因链接（为空时不渲染空链接）；页面无 `pnpm` 字样
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/design/30-admin.md#来源同步与元数据补齐`；`docs/api/10-api-admin.md` POST `/sources/sync`、POST `/books/{id}/enrich`；`docs/research/10-data-sources.md` §3.2

### T04 后台页内闭环与 CLI 文案清理
- **目标**：后台页面不再出现 CLI 操作指引；空事实源与缺失本机状态以中性空态和页内入口闭环；返回给页面的提示为自然语言而非 `pnpm` 命令。
- **改动范围**：`apps/admin/src/web/**`、`apps/admin/src/server/**`（提示文案与测试）、`scripts/annotate/context.ts`、`scripts/annotate/validate.ts`、`scripts/annotate/self-test.ts`。不改路由集合与 API 契约、不改 schema。
- **依赖**：T03
- **验收**：
  1. `grep -R "pnpm" apps/admin/src scripts/annotate/context.ts scripts/annotate/validate.ts` 无命中
  2. `pnpm --filter ./apps/admin test`、`pnpm data:annotate:test`、`pnpm typecheck`、`pnpm lint` 全绿；测试覆盖空书目引导去榜单页、缺本地 meta 的 `data.hint` 不含 `pnpm` 且页面按中性空态处理
  3. 浏览器验收（空事实源数据根目录）：`/books` 显示「去榜单页」入口并可跳转 `/ranks`；缺本机语料的 `/novels/{id}` 显示中性空态与页内上传/抓取/切章入口而非红色错误；全程不出现 `pnpm` 命令
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/design/30-admin.md#页内闭环原则`、`#页面清单`、`#正文获取`

### T05 历史榜单回填与零 diff 验证
- **目标**：事实源补齐 `2025-01` 至 `2026-11` 共 23 期起点月票榜 top100 快照，并完成同轮重抓零 diff 验证。
- **改动范围**：`data/library/ranks/qidian-monthly-ticket-*.json`（仅榜单快照）。不改代码与文档。
- **依赖**：T01
- **验收**：
  1. `data/library/ranks/` 存在 2025-01..2025-12（12 期）与 2026-01..2026-11（11 期）各 100 条快照；`pnpm data:check --ci` 通过
  2. 立即重跑 `pnpm data:ranks --board qidian-monthly-ticket --period 2026-11 --top 100`：退出码 0 且 `git diff --quiet -- data/library/ranks/qidian-monthly-ticket-2026-11.json` 为真（零 diff）
  3. 全程手动单次并遵守 20 次/分；不使用 `--force-shrink`；任一期连续失败两次立即停止并在任务报告记录期号与原因
- **回滚**：`git revert <sha>`；删除新增榜单快照文件即可，无其他数据迁移
- **参考**：`docs/design/10-pipeline.md` §8.2、§8.2.3；`docs/research/10-data-sources.md` §3.1.1
