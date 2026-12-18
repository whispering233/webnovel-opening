# 任务卡片

任务卡片规则见根目录 [`AGENTS.md`](../../AGENTS.md)。以下为当前批次待执行卡片。

### T01 后台书目列表统一与导航精简
- **目标**：一级导航只保留「榜单 · 书目 · 数据体检」；移除 `/novels`、`/annotate` 两个列表页并回落到 `/books`；书目列表合并样本状态六态徽标、`标注完成度` 列与三态样本筛选/完成度筛选及五个图标操作；单书工作区五页与高亮保持不变，相关提示文案改为返回书目列表。
- **改动范围**：`apps/admin/src/web/App.tsx`、`apps/admin/src/web/router.ts`、`apps/admin/src/web/pages/BooksPage.tsx`、`apps/admin/src/web/pages/NovelListPage.tsx`（删除）、`apps/admin/src/web/pages/AnnotateListPage.tsx`（删除）、`apps/admin/src/web/pages/AnnotatePage.tsx`、`apps/admin/src/web/components/StatusBadge.tsx`、`apps/admin/src/web/router.test.ts`（新增）、`apps/admin/package.json`（测试入口）；不改服务端接口、数据与榜单页。
- **依赖**：无
- **验收**：
  1. `pnpm typecheck`、`pnpm --filter ./apps/admin test`、`pnpm --filter ./apps/admin build` 全绿；`router.test.ts` 断言 `/novels`、`/annotate` 回落到书目列表，`/books/{id}/edit`、`/novels/{id}`、`/novels/{id}/annotate`、`/books/{id}/commentary`、`/novels/{id}/drafts` 仍可路由。
  2. `BooksPage.tsx` 同时包含样本状态徽标、`标注完成度` 列、关键词/平台/分层/样本状态/标注完成度五类筛选与编辑/正文获取与切章/标注工作台/重新抓取/删除五个操作按钮；`NovelListPage.tsx`、`AnnotateListPage.tsx` 已删除；`App.tsx` 导航项恰为 3 项。
  3. 搜索确认页面无「返回批注列表」或指向已删除列表的旧文案。
- **回滚**：`git revert <sha>`；仅前端页面与路由调整，无数据迁移。
- **参考**：`docs/design/30-admin.md#全局导航与单书工作区`、`docs/design/30-admin.md#书目列表`、`docs/design/test.md#手工验收清单`

### T02 榜单周期模型、校验与静态站按榜拆分
- **目标**：数据模型支持 `week` 周期与 `month/day/week` 三种期号格式、`rankFile.snapshotDate` 与无期号快照；`data:check` 校验真实日历日/ISO 周/快照键一致性；提供 Asia/Shanghai 共享日期/周期工具；静态站单书页名次曲线按榜单分节并由纯函数单测覆盖；既有 23 个快照文件零 diff 兼容。
- **改动范围**：`packages/schema/src/common.ts`、`packages/schema/src/rank.ts`、`packages/schema/src/period.ts`（新建）、`packages/schema/src/check.ts`、`packages/schema/src/index.ts`、`scripts/collect/book-draft.ts`（仅可空期号/新文件字段的类型兼容，绑定逻辑归 T03）、`apps/admin/src/server/rank-service.ts`（仅读取快照文件新字段与可空期号的兼容适配，多周期查询归 T04）、`apps/web/src/lib/rank-chart.ts`（新建）、`apps/web/src/lib/rank-chart.test.ts`（新建）、`apps/web/src/pages/books/[id].astro`、`apps/web/src/components/chart/RankChart.astro`（如需）；不改 `data/library/ranks/*` 既有文件内容。
- **依赖**：无
- **验收**：
  1. `pnpm typecheck`、`pnpm data:check --ci`、`pnpm data:check:test`、`pnpm --filter ./apps/web test`、`pnpm --filter ./apps/web build` 全绿；`git diff --exit-code data/library/ranks` 通过（既有 23 个快照零改动）。
  2. `data:check:test` 新增用例覆盖：`month`/`day`/`week`/`rolling`/`unknown` 期号与文件键规则；合法 ISO 周 `2026-W53` 通过；`2026-W00`、`2026-W54`、`2026-02-30` 等非法格式失败；`rank_record` 中 `week` 与 `rolling/unknown → unknown/null` 校验；`snapshotDate` 缺失按 null 兼容、周期榜必须为 null、滚动/无周期必须为 `YYYY-MM-DD` 且与文件键一致。
  3. `rank-chart.test.ts` 覆盖按榜分组、完整快照键轴、缺期与主记录 `rank=null` 断线、单点只画点、来源优先级 `api > crawl > manual`、滚动/无周期以快照日期为轴；`[id].astro` 按榜分节渲染并在单榜数据下输出对应榜单标题与曲线。
- **回滚**：`git revert <sha>`；兼容读取既有快照文件，无数据迁移。
- **参考**：`docs/db/10-db-library.md#platform_board-榜单类型`、`docs/db/10-db-library.md#rank_record-排行榜记录`、`docs/design/20-rendering.md#图表`、`docs/design/10-pipeline.md` §8.2、`docs/design/test.md#数据校验`

### T03 统一自动绑定与回填命令
- **目标**：抽出统一自动绑定函数，书目保存/新建与榜单采集/手动录入写入后只补空 `bookId`、不覆盖非空、冲突跳过并交体检、书目换平台/书号时只清除保存前旧键且指向本书记录的旧绑定；`PUT /books/{id}` 返回绑定/解绑数量并明确先榜单后书目的写盘顺序；提供 `pnpm data:ranks:bind` 一次性回填命令。
- **改动范围**：`scripts/collect/rank-binding.ts`（新建）、`scripts/collect/books.ts`、`scripts/collect/book-draft.ts`、`scripts/collect/collect.ts`、`scripts/collect/merge.ts`（如需）、`scripts/collect/ranks-bind.ts`（新建）、`scripts/collect/self-test.ts`、`package.json`（新增 `data:ranks:bind` 脚本）、`apps/admin/src/server/app.ts`（仅 `PUT /books/{id}` 自动绑定、响应数量与写盘顺序）、`apps/admin/src/server/app.test.ts`；不改前端页面与榜单服务多周期接口。
- **依赖**：T02
- **验收**：
  1. `pnpm typecheck`、`pnpm data:collect:test`、`pnpm --filter ./apps/admin test` 全绿；新增用例覆盖只补 `bookId === null`、不覆盖非空、多书目/绑定不一致/悬空跳过、换平台/书号仅清保存前旧键且指向本书的绑定、校验失败 1004 不写任何文件、写盘失败 1006 后可幂等重试并最终清掉旧绑定。
  2. `PUT /books/{id}` 成功响应包含数字型 `boundRankRecords` 与 `unboundRankRecords`；测试断言写入顺序为先榜单文件、后书目 JSON 提交点。
  3. `pnpm data:ranks:bind` 连续执行两次第二次零写盘/零 diff；新增用例覆盖只补空、冲突跳过、重复执行零 diff 且不改名次/来源/`capturedAt`。
- **回滚**：`git revert <sha>`；绑定为幂等文件回填，无数据迁移。
- **参考**：`docs/design/30-admin.md#自动绑定已有书目`、`docs/api/10-api-admin.md#put-booksid`、`docs/api/10-api-admin.md#post-booksfrom-rank`、`docs/design/10-pipeline.md` §8.2/§8.3

### T04 榜单服务端多周期与手动录入接口
- **目标**：`GET /ranks` 与 `GET /ranks/history` 支持 `month/day/week/rolling/unknown` 快照键、`periodKey`/`snapshotDate` 口径与 Asia/Shanghai 日期边界及上限校验；`POST /ranks/collect` 参数与响应多周期化；新增 `PUT /ranks/manual` 实现整期 manual 来源替换、保留 crawl/api、字段校验、空数组清空与空文件移除、自动绑定与零 diff。
- **改动范围**：`apps/admin/src/server/rank-service.ts`、`apps/admin/src/server/app.ts`、`apps/admin/src/server/app.test.ts`；不改前端页面、schema 与采集器适配实现（T06）。
- **依赖**：T03
- **验收**：
  1. `pnpm typecheck`、`pnpm --filter ./apps/admin test` 全绿；新增用例覆盖 `GET /ranks` 多周期快照键与 `periodKey`/`snapshotDate` 字段、rolling/unknown 不传 period 时取当前日期快照且传 period 返回 1001、跨日/跨年 ISO 周（如 `2026-W53`）与上限边界、非法周期 1001、旧快照缺 `snapshotDate` 兼容；`GET /ranks/history` 每条记录附 `snapshotDate` 并按周期键/快照日期降序排序。
  2. `PUT /ranks/manual` 用例覆盖整期 manual 替换且保留 crawl/api 来源；空数组清空 manual 并在无其他来源时删除空文件；必填/字段类型/`platformStatus` 枚举、`rank` 与 `rankBucket` 恰好一个非空、重复平台书号与非空名次重复返回 1004；`period` 格式/上限非法返回 1001；保存后自动绑定只补空并返回 `boundCount`；除 `capturedAt` 外相同的重复保存零 diff。
  3. `POST /ranks/collect` 用例覆盖周期参数/上限/非周期榜省略 period 的响应 `periodKey`/`snapshotDate` 口径，非 collectible 榜仍返回 1001；既有采集与 idempotency 用例保持通过。
- **回滚**：`git revert <sha>`；仅新增/修改本地后台接口与已有快照读取兼容，无数据迁移。
- **参考**：`docs/api/10-api-admin.md#get-ranks`、`docs/api/10-api-admin.md#get-rankshistory`、`docs/api/10-api-admin.md#post-rankscollect`、`docs/api/10-api-admin.md#put-ranksmanual`、`docs/design/30-admin.md#排行榜`

### T05 后台榜单页多周期与手动录入表单
- **目标**：后台榜单页所有已登记周期榜按 `periodType` 显示期号选择器（`collectible` 只控制采集按钮），rolling/unknown 统一当前日期快照；选择记忆支持 `YYYY-MM`/`YYYY-MM-DD`/`YYYY-Www`/null 与默认规则；非采集榜已有快照时正常展示/搜索/抓取书目；提供页内整期手动录入表单（逐行增删、校验、`PUT /ranks/manual` 保存、自动绑定结果与刷新）；按书历史使用快照日期轴并显示记录 `snapshotDate`。
- **改动范围**：`apps/admin/src/web/api.ts`、`apps/admin/src/web/components/ranks/**`（含新增手动录入表单组件及单测）、`apps/admin/src/web/pages/RanksPage.tsx`（文案如需）；不改服务端、schema、scripts。
- **依赖**：T04
- **验收**：
  1. `pnpm --filter ./apps/admin typecheck`、`pnpm --filter ./apps/admin test`、`pnpm --filter ./apps/admin build` 全绿；`rank-selection` 测试覆盖 month/day/week 格式与上限、rolling/unknown `period=null`、非采集周期榜保留 `period`、默认期规则、非法值/读取异常回退。
  2. 新增手动录入表单纯校验与提交测试覆盖：必填项、名次/仅上榜二选一、重复平台书号/名次拦截、分类标签与三态连载状态、成功保存后调用 `PUT /ranks/manual`、刷新当前快照并提示绑定结果；非采集榜空快照显示中性空态、有手动快照后可搜索与抓取书目数据。
  3. `rank-history-chart` 测试覆盖无期号记录用 `snapshotDate` 作为快照键、历史图完整快照日期轴与明细表显示采集日期；UI 源码检查确认周期选择器按 `periodType` 显示、滚动/无周期显示当前日期并注明无固定周期、`collectible` 不控制期号选择器。
- **回滚**：`git revert <sha>`；仅前端页面与交互，无数据迁移。
- **参考**：`docs/design/30-admin.md#排行榜`、`docs/api/10-api-admin.md#put-ranksmanual`、`docs/design/test.md` 手工验收 9

### T06 起点多榜来源核实与采集适配
- **目标**：先以真实无头浏览器核实起点其余已登记榜（畅销、阅读指数、签约新书等）的页面结构、分页与周期口径；按核实结果调整 `platforms.json` 的 `periodType`/`sourceUrlTemplate` 与可采集清单；将采集器从起点月票单榜硬编码抽象为来源适配器，支持多周期与 rolling/unknown 当前日期快照、通用收缩保护/幂等/自动绑定；未核实或不可稳定采集的榜保持不可采集。
- **改动范围**：`scripts/collect/qidian-rank.ts`、`scripts/collect/collect.ts`、`scripts/collect/ranks.ts`、`scripts/collect/config.ts`、`scripts/collect/self-test.ts`、`scripts/collect/fixtures/**`、`data/library/platforms.json`（仅核实后的元数据变更）、`apps/admin/src/server/rank-service.ts` 与 `apps/admin/src/server/app.test.ts`（仅采集器/collectible 对接与错误映射）；不改 admin web、packages/schema。
- **依赖**：T04
- **验收**：
  1. 交付说明记录每个起点候选榜的核实结果（页面 URL、分页、周期口径、是否可采集）；同一端点连续失败 2 次即停止探测并记录结论；`platforms.json` diff 只包含核实后的 `periodType`/`sourceUrlTemplate` 等配置变更，仅当前/本周口径的榜改配 `rolling`/`unknown` 或保持不可采集，不写入不可靠数据。
  2. `pnpm typecheck`、`pnpm data:collect:test`、`pnpm --filter ./apps/admin test` 全绿；fixture 自测覆盖多榜页面解析、多周期文件键与上限、rolling/unknown 当前日期快照、零 diff/收缩保护/自动绑定、非可采集榜返回 1001；CI 测试完全离线不访问外网、不启动真浏览器。
  3. `pnpm data:check --ci` 全绿；`GET /ranks` 的 `collectible` 仅对已核实且适配就绪的榜为 `true`，不可采集榜仍可手动录入且不返回假数据。
- **回滚**：`git revert <sha>`；恢复 `platforms.json` 配置与旧采集适配，无数据迁移。
- **参考**：`docs/design/10-pipeline.md` §8.2、`docs/db/10-db-library.md#platform_board-榜单类型`、`docs/design/30-admin.md#排行榜`、`docs/research/10-data-sources.md`

### T07 全量验证与文档状态收尾
- **目标**：同步实现状态到设计/接口文档（移除「未实现」「待实现」等实施期标记），跑通全量测试与构建矩阵，确认无残留任务卡片与文档矛盾后清理本卡。
- **改动范围**：`docs/api/00-api-index.md`、`docs/api/10-api-admin.md`、`docs/design/30-admin.md`、`docs/design/test.md`、`docs/design/tasks.md`、`README.md`、`AGENTS.md`（仅状态与文档同步，不改设计语义）；不改业务代码。
- **依赖**：T05、T06
- **验收**：
  1. `pnpm typecheck`、`pnpm lint`、`pnpm data:check --ci`、`pnpm data:check:test`、`pnpm data:split:test`、`pnpm data:collect:test`、`pnpm data:raw:test`、`pnpm data:download:test`、`pnpm data:annotate:test`、`pnpm --filter ./apps/web test`、`pnpm --filter ./apps/admin test`、`pnpm gate:test`、`pnpm --filter ./apps/web build`、`pnpm --filter ./apps/admin build` 全绿。
  2. 文档状态与实现一致：`PUT /ranks/manual` 标注已实现；30-admin 页面清单/实现范围无「待实现」残留；文档中周期、快照日期、自动绑定、导航 3 项与实现/测试一致。
  3. `docs/design/tasks.md` 中本卡完成并删除后无待执行卡片，工作区无本任务遗留临时文件。
- **回滚**：`git revert <sha>`；仅文档状态与任务清单变更，无数据迁移。
- **参考**：`docs/docs-map.md`、`docs/design/test.md`、`docs/api/00-api-index.md`
