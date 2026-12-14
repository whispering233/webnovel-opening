# 任务卡片

约定：一张卡片执行完并验证通过后立即删除；commit 首行为 `T0x <标题>`；`CHANGELOG.md` 不出现卡片编号。卡片格式与并行判定见仓库根 `AGENTS.md`。

## 卡片清单

### T01 MPL-2.0 许可落地

- **目标**：仓库与各 workspace 统一声明 MPL-2.0，根 `LICENSE` 提供全文，README 增加许可说明与链接。
- **改动范围**：`LICENSE`（新增）、`README.md`、根 `package.json`、`apps/*/package.json`、`packages/*/package.json`；不改源码与依赖。
- **依赖**：无
- **验收**：
  1. `LICENSE` 为 MPL-2.0 全文；根与各 workspace `package.json` 的 `license` 字段均为 `"MPL-2.0"`。
  2. `README.md` 含许可说明并链接 `LICENSE`；仓库无逐文件许可证头注释。
  3. `pnpm typecheck` 通过。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/design/build.md`（许可）、`docs/design/00-master-design.md`（关键裁决索引）。

### T02 数据模型扩展与数据校验

- **目标**：Zod schema 与 `data:check` 支持定稿的数据模型（`book.sourceUrl`、`book_metric.period` 新增 `week`/`current`、`sampledCharCount` 上限 112000 与 30 章 OR 判据、`observation` 累计坐标），同步 `docs/db/` 并移除所有“待实现，schema 暂未更新”标注。
- **改动范围**：`packages/schema/**`、`scripts/data-check/**`、`docs/db/**`；不改采集、切章、后台与静态站逻辑。
- **依赖**：无（与 T01 无共同文件，可并行）
- **验收**：
  1. `pnpm data:check:test` 全绿，覆盖：样本 30 章且 <100000 合格、少于 30 章且 ≥100000 合格、30 章且 >112000 失败、>112000 失败；未知/保留字段拒绝；`book.sourceUrl` 与 `period` 枚举合法值；`observation` 单点只填 `from*`、区间单调、`absent/na` 六字段为空、越界拒绝；`--strict` 本地复核偏移/引文/累计坐标。
  2. `pnpm data:check --ci` 对当前 `data/library` 通过；`pnpm typecheck` 通过。
  3. `docs/db/00-db-index.md`、`docs/db/10-db-library.md`、`docs/db/20-db-analysis.md` 与 schema 一致，不再存在“待实现，schema 暂未更新”字样；合法 fixture 同步满足新样本判据（或仅对 `fixture` 显式豁免且有测试覆盖）。
- **回滚**：`git revert <sha>`；schema 为加法变更，无数据迁移。
- **参考**：`docs/db/10-db-library.md`（`book`/`novel_source`/`book_metric`）、`docs/db/20-db-analysis.md`（`observation`）、`docs/design/test.md`（数据校验）。

### T03 DaoSearch 来源同步、元数据补齐与标题/作者归属

- **目标**：提供 `pnpm data:sources` 与 `pnpm data:enrich`，同步 DaoSearch `/sources` 到 `platforms.json`，按 `/books/{source}/{id}`（含批量）补齐书目的元数据、`book_metric` 与归因链接，并落实书名冲突优先级与作者平台 ID 归属规则；起点官方页作交叉校验/兜底；不接入 `rank-history`/`history`/`details`/评论/书单。
- **改动范围**：`scripts/collect/**`、根 `package.json`（新增 scripts）、`data/library/platforms.json`；不改 schema、下载、切章、后台与静态站。
- **依赖**：T01（根 `package.json` 改动串行）、T02（schema 字段/枚举）
- **验收**：
  1. `pnpm data:collect:test` 全绿，离线覆盖：`/sources` 缓存与 `platforms.json` 映射（metricKeys/syncedAt/24h）、`/books` 映射（`ongoing→serializing`、`completed→completed`、period `month/week/current/all_time/null→point_in_time`）、归因链接非空、`latest_chapter` 不作进度、标题不静默覆盖与 `altTitles`、作者四步匹配（`platformAuthorIds` 命中 → 同名回填 → `{platformId}-a{platformAuthorId}` 新建 → 无 ID 人工补录）、番茄只用 `page.authorId`。
  2. 使用本机 `.env.local` 的 `DAO_SEARCH_API_KEY` 运行 `pnpm data:sources`：`data/library/platforms.json` 写入 11 个平台、非空 `metricKeys` 与 `syncedAt`，且 `pnpm data:check --ci` 通过；密钥不出现在任何仓库文件与输出日志。
  3. 用至少一个临时书目/现有 slug 执行 `pnpm data:enrich --book <slug>`，验证生成/补全书目与 `book_metric`、`sourceUrl`、作者归属，已有 `book.title` 不被覆盖；完成后清理临时书目或保留经评审的事实源 diff。
- **回滚**：`git revert <sha>`；无 schema 迁移，榜单/平台事实源按 git 回退。
- **参考**：`docs/research/10-data-sources.md`（DaoSearch、作者/书名来源）、`docs/design/10-pipeline.md`（§8、§9）、`docs/design/config.md`（环境变量）。

### T04 免费章节获取器与本地状态文件

- **目标**：提供 `pnpm data:download`：起点官方免费卷内从第 1 章起逐章连续的无锁免费正文章、qishuxia 适配、人工 `--from` 兜底；公告/感言等非正文排除且不占名额；遇付费/断档/卷尾即停；VIP/锁定章节永不请求/解析/落盘；写入 `data/raw-novel/{slug}.meta.json` 并支持原子重抓/失败保留旧 raw。
- **改动范围**：`scripts/download/**`、`scripts/acquisition-meta.ts`、根 `package.json`（新增 scripts）；不改 schema、split、后台与静态站。
- **依赖**：T03（根 `package.json` 改动串行；复用采集浏览器与限速模块）
- **验收**：
  1. `pnpm data:download:test` 全绿（离线 fixture）：起点免费卷与逐章锁判定（VIP 卷内未锁不可越过免费卷；免费卷公告/感言排除不计 30 章）、断档/卷尾即停、锁定章节零请求、qishuxia GBK 解码/广告清洗/搜索 30 秒间隔、人工导入、meta 的 `qualified/unqualified` 与 `attempts` 六字段、原子替换失败不覆盖上一版 raw、重抓幂等。
  2. 用本地构造的连续章节 txt 运行 `pnpm data:download --book demo --from <file>`，写出 raw + meta（待切章 `unqualified` 且原因正确）；再传失败路径不覆盖已有 raw/meta。
  3. `pnpm typecheck`、`pnpm lint` 通过；不新增伪造 UA、挑战解析、cookie 池或 Playwright 路径。
- **回滚**：`git revert <sha>`；删除本地 raw/meta 即可，无需迁移。
- **参考**：`docs/design/10-pipeline.md`（§10 正文下载）、`docs/research/10-data-sources.md`（起点/qishuxia）、`docs/design/config.md`（正文下载）。

### T05 切章判据、样本合格性与派生指标

- **目标**：`pnpm data:split` 实现 `30 章 OR ≥100000 非空白字` 的样本判据、跨线最后章完整保留、`sample-cap`（≤112000，超出失败）、派生指标自动计算写入 `book_chapter.metrics`；只有样本合格且全部判据通过才写切章事实字段（`novelSource`/`chapters`），并更新本地 meta 状态；失败保留旧样本与 `_report.json`。
- **改动范围**：`scripts/split/**`；不改 schema、下载器、后台与静态站。
- **依赖**：T02（schema 上限与字段）、T04（共享 `scripts/acquisition-meta.ts` 与 raw/meta 产物）
- **验收**：
  1. `pnpm data:split:test` 全绿：样本边界用例（30 章/<100000、<30 章/≥100000、跨线章完整保留、30 章累计 >112000 → `sample-cap` 失败、<30 章且 <100000 失败）、`sample-qualified` 判据、派生指标（对话占比/段落数/平均句长/章末钩子，`sceneCount` 可空）、守恒与原有判据不回归。
  2. 对 T04 产出的 `demo` raw/meta 运行 `pnpm data:split --book demo`：合格时写入 `novelSource`/`chapters`(+metrics) 且 meta 更新为 `qualified`；不合格/判据失败时只更新本地 meta（`unqualified` + 原因）与 `_report.json`，不写 `novelSource`/`chapters` 且不清理上一版样本。
  3. `pnpm data:check --ci`（含合格样本）、`pnpm typecheck`、`pnpm lint` 通过。
- **回滚**：`git revert <sha>`；样本可由 raw 重切重建，无不可逆数据迁移。
- **参考**：`docs/design/10-pipeline.md`（§6、§7、§10.4、§13）、`docs/design/test.md`（切章判据）、`docs/design/config.md`（范围/切章）。

### T06 累计坐标渲染与构建期假设计算

- **目标**：静态站不再把 `fromChar`/`toChar` 当作累计字数：位置渲染使用 `fromCumulativeChar`/`toCumulativeChar`；新增纯函数在构建期仅从事实源计算 H1/H2/H3（样本达标率与累计阈值判定），不读取原文。
- **改动范围**：`apps/web/src/lib/observation.ts`、`apps/web/src/lib/hypotheses.ts`（或等价统计模块）、`apps/web/src/**/*.test.ts`、`apps/web/package.json`（仅新增 test script）；不改 schema、后台、语料与采集。
- **依赖**：T01（`apps/web/package.json` 许可先落）、T02（累计坐标字段）
- **验收**：
  1. `pnpm --filter ./apps/web test` 全绿：`formatObservation` 使用累计坐标字段（单点/区间/空值），不再用 `fromChar` 折算累计字数；H1/H2/H3 纯函数仅读事实源字段并覆盖缺失值与 `absent`/`na` 不计入、跨书按累计轴比较的断言。
  2. `pnpm --filter ./apps/web typecheck && pnpm --filter ./apps/web build` 通过；构建不读取 `data/raw-novel/`、`data/preprocess-novel/`（门禁 2/8 通过）。
  3. 用 fixture 渲染检查 tooltip/详情同时展示文件偏移与累计字数；未新增浏览器 E2E 或 Web 依赖。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/design/10-pipeline.md`（§12 分析）、`docs/design/20-rendering.md`（主视图）、`docs/design/00-master-design.md`（§3.1 假设）、`docs/db/20-db-analysis.md`（两套坐标）。

### T07 标注草稿导入 CLI 与坐标校验

- **目标**：提供 `pnpm data:annotate:import` 与校验模块：外部 agent CLI 生成的草稿经 schema、维度、引文长度/单本配额、章节 sha256、文件偏移与累计坐标公式校验后只写入 `.data/annotation-drafts/`（不入库、不写事实源）；项目不内置 LLM。
- **改动范围**：`scripts/annotate/**`、根 `package.json`（新增 scripts）；不改 schema、`scripts/split`、后台与静态站。
- **依赖**：T05（依赖链含 T01–T04，根 `package.json` 改动串行）
- **验收**：
  1. `pnpm data:annotate:test` 全绿：合法草稿接受并保存 pending 草稿（含 `producer`/`draftId`）；未知维度、非法 state/value、引文 >100 字、单本累计 >3000 字或 >正文 3%、文件偏移越界、累计坐标与公式不符、`chapterSha256` 不匹配均被拒绝并指出位置。
  2. 运行 `pnpm data:annotate:import --book <id> --file <draft.json>`：成功只写 `.data/annotation-drafts/`，不修改 `data/library/books/{id}.json`；校验失败返回非零且不写草稿；本机缺章节样本时返回可执行提示。
  3. `pnpm typecheck`、`pnpm lint` 通过，且草稿目录被 `.gitignore` 覆盖、不进入 `data:check --ci` 事实源校验。
- **回滚**：`git revert <sha>`；删除 `.data/annotation-drafts/`，无事实源迁移。
- **参考**：`docs/design/10-pipeline.md`（§11 标注）、`docs/db/20-db-analysis.md`（observation/evidence）、`docs/api/10-api-admin.md`（annotation-drafts）。

### T08 后台服务与管道 API

- **目标**：搭建绑定 `127.0.0.1` 的后台 Hono 服务（原子写入、校验、错误码），实现管道 API：书目读写与校验、本机章节读取、获取状态与重抓/上传、切章报告/触发/排除、标注草稿列表/导入、数据体检；不内置 LLM。
- **改动范围**：`apps/admin/package.json`、`apps/admin/tsconfig.json`、`apps/admin/src/server/**`；不改 schema、`apps/web`、`scripts/`。
- **依赖**：T02、T04、T05、T07（依赖链已含 T01/T03）
- **验收**：
  1. `pnpm --filter ./apps/admin typecheck` 与服务端集成测试（`pnpm --filter ./apps/admin test`）全绿：`GET /books`、`GET/PUT /books/{id}`（schema、六位置字段、引文、偏移/累计坐标、mtime 冲突）、`GET /novels/{id}/acquisition`、`POST /novels/{id}/download|raw|split`、`GET .../split/report`、`PUT .../split/exclusions`、`GET/POST .../annotation-drafts`、`GET /check`；错误码 1003/1004/1006/1007/1008 按文档返回。
  2. 测试使用临时目录/副本，不改动真实 `data/library`；服务仅监听 `127.0.0.1`，写入均为临时文件 + rename，未确认草稿不进入事实源。
  3. `pnpm typecheck`、`pnpm lint` 与现有事实源 `pnpm data:check --ci` 通过。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/api/00-api-index.md`、`docs/api/10-api-admin.md`、`docs/design/30-admin.md`、`docs/design/10-pipeline.md`（§10.4、§11）。

### T09 后台前端：书目、正文获取与切章页面

- **目标**：建立 `apps/admin` 的 Vite + React 前端骨架，提供书目列表（含 qualified/unqualified/missing 与原因、重抓入口）、书目编辑、正文获取/重新抓取/上传与切章报告/排除重跑页面、数据体检页，与后台 API 联通。
- **改动范围**：`apps/admin/package.json`、`apps/admin/index.html`、`apps/admin/vite.config.ts`、`apps/admin/tsconfig.json`、`apps/admin/src/web/**`（不含标注工作台目录）；不改服务端、schema 与 scripts。
- **依赖**：T08
- **验收**：
  1. `pnpm --filter ./apps/admin typecheck && pnpm --filter ./apps/admin build` 通过；开发/预览服务只绑定 `127.0.0.1`，页面可访问书目、获取/切章与体检路由。
  2. 用临时副本事实源与本地 raw/meta 验证：书目列表展示 `sampleStatus`/`sampleReason`；执行重新抓取入口或上传 txt 后界面显示新状态；切章失败展示 `failures` 且不写切章事实字段，保存排除后重跑可更新报告；缺语料显示可执行提示而非空状态。
  3. 前端不展示/不请求锁定或付费章节内容，不提供跳过 VIP/付费开关；构建不把 `data/preprocess-novel`/`data/raw-novel` 打进产物。
- **回滚**：`git revert <sha>`；本地草稿/临时数据可删除。
- **参考**：`docs/design/30-admin.md`（页面清单、正文获取、切章校对、数据体检）、`docs/api/10-api-admin.md`、`docs/design/config.md`（正文下载）。

### T10 后台双栏标注工作台与草稿队列

- **目标**：在后台实现双栏标注工作台：左侧只读本机 `NN.txt` 并支持选中定位，右侧 18 维度四态表单；保存/导入时按公式计算 `fromCumulativeChar`/`toCumulativeChar` 并校验；展示草稿审核队列，人工确认后才经 `PUT /books/{id}` 写事实源并记录 `annotator` 来源；拒绝/未确认草稿不入事实源。
- **改动范围**：`apps/admin/src/web/**`（标注路由、组件、草稿队列与路由注册）；不改服务端 API、schema、scripts 与静态站。
- **依赖**：T09、T07
- **验收**：
  1. `pnpm --filter ./apps/admin typecheck && pnpm --filter ./apps/admin build` 通过；无新增 LLM 调用或模型密钥配置。
  2. 用临时副本验证：选中文本得到正确文件偏移，累计坐标按公式与 `book_chapter.cumulativeCharCount` 计算；`absent/na` 时六位置字段清空；引文超限/偏移越界保存被拒；接受一条草稿并保存后，`data/library/books/{id}.json` 才新增对应 `observation`/`evidence` 且保留 `annotator`/来源，拒绝草稿不产生事实源 diff。
  3. 缺本机语料或冻结章节指纹不匹配时显示可执行提示且拒绝保存；不请求付费/锁定章节。
- **回滚**：`git revert <sha>`；删除 `.data/annotation-drafts/` 与本地临时副本，无事实源迁移。
- **参考**：`docs/design/30-admin.md`（标注工作台）、`docs/design/10-pipeline.md`（§11）、`docs/db/20-db-analysis.md`（observation/evidence）、`docs/api/10-api-admin.md`（草稿与 PUT /books）。

### T11 CI 自测接入与管线联调

- **目标**：把 T02–T10 新增的测试接入 `.github/workflows/ci.yml` 的 `check` job，并同步 `docs/design/build.md` / `test.md` 的命令口径，跑通全管线（不触发真实网络采集/浏览器）。
- **改动范围**：`.github/workflows/ci.yml`、`docs/design/build.md`（本地命令/CI 表）、`docs/design/test.md`（自测命令）；不改业务代码与根 `package.json` scripts。
- **依赖**：T02、T03、T04、T05、T06、T07、T08、T09、T10
- **验收**：
  1. CI `check` job 包含所有已实现的离线自测（现有 `data:check:test`、`data:split:test`、`data:collect:test`、`gate:test` 与新增 `data:download:test`、`data:annotate:test`、`web test`、`admin test` 等实际存在的脚本），不引用不存在或已延后的命令。
  2. 本地等价全量命令全绿：`pnpm typecheck && pnpm lint && pnpm data:check --ci` 加上述全部自测与 `gate:test`；不访问网络、不启动真实浏览器。
  3. `docs/design/build.md` 与 `test.md` 的命令/门禁描述与 CI 一致；门禁 7 与 `data:leak` 仍未写入 workflow。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/design/build.md`（CI、门禁清单）、`docs/design/test.md`（自测命令、不做）。
