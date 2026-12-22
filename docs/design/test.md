# 测试

## 分层

| 层 | 对象 | 数量上限 | 说明 |
| :--- | :--- | :--- | :--- |
| 单元 | 编码探测、raw 清洗规则与幂等性、标题候选打分、中文数字解析、字数统计、引文限长、来源适配器/状态映射/坐标换算 | 每模块 ≤15 例 | 纯函数，输入输出确定 |
| 数据校验 | `data/library/**` 全量 | 每次跑一次 | `pnpm data:check --ci` / `--strict` |
| 切章回归 | 合成 fixture（内存构造文本） | 内联字面量 ≤1 KB/个；允许构造器在内存里生成大文本 | 断言章数、标题、指纹、目录块、卷边界、样本判据与派生指标 |
| 采集/下载/元数据回归 | 离线 fixture（假浏览器/假 HTTP 响应） | 每模块 ≤10 例 | 断言来源适配器/整本下载与清洗边界、状态文件、DaoSearch 映射、作者/书名冲突规则 |
| 门禁自测 | `scripts/gate/self-test.ts` 的合成 fixture | 每门禁 ≤6 例 | 反例必命中、干净样本不得误报 |
| 构建 | 静态站产物 | 1 次 | 门禁 |
| 手工验收 | 三变体版式 | 每变体 ≤5 屏 | 不做视觉快照 |

切章回归不读真实语料：CI 从 git 构建、原文不入库，依赖原文的测试在 CI 里跑不了。真实语料只做一次性回归，见下节。

## 切章判据

任一失败即视为不合格：

| 判据 | 阈值 |
| :--- | :--- |
| 序号单调递增率 | ≥95%（无编号标题时记 `na`） |
| 每章非空白字符中位数 | 1500–10000 |
| P10 / P90 | ≥800 / ≤12000 |
| 短章 | `<300` 字章占比 ≤5%，且每个短章标题均须命中 `感言\|请假\|公告\|求票` |
| 超长章 | `>12000` 字章数为 0 |
| 归一化标题重复次数 | ≤2 |
| 守恒误差 | `Σ章节字数 + 切章丢弃字数` 对比参与切章前缀非空白字数，±0.5%（不含章节区间外字符；raw 清洗丢弃的行已不在底稿中） |
| 章末残留 | 末 200 字内不得出现「本章未完」「下一章」 |
| 样本合格判据 | `样本章数 === 30 \|\| 样本非空白字符数 >= 100000`（OR；两者都不满足即不合格） |
| 样本总上限 | 落盘样本 ≤112000 非空白字符（=100000 + 单章超长阈值 12000）；超过即 `sample-cap` 失败 |

字数口径统一为**非空白字符数**（汉字、标点、字母数字，去空白）。「参与切章前缀」在本节指从第 1 章起按章累加、达到样本判据（30 章 OR ≥100,000 字，跨线章完整）为止的连续前缀；清洗后 `{slug}.txt` 前缀之后的尾部不参与判据。

样本边界用例必须覆盖：

- 30 章、每章 2000 字（约 6 万字）→ 合格（章数先到）；
- 长章网文（如 12 章、每章约 9000 字，累计 ≥100000 字且单章 ≤12000）→ 合格；中位数 >10000 或单章 >12000 → 判据失败；
- raw 有 20 章且累计 ≥100000 字 → 样本在累计达到 100000 时停止（可少于 30 章）→ 合格（字数先到）；
- 恰好 30 章且累计 <100000 → 合格；恰好 30 章且累计 ≥100000 → 合格；
- 累计达到 100000 的跨线最后一章完整保留（此前最多 99999、单章 ≤12000，故 ≤111999）→ 合格；
- 30 章样本累计 >112000（如 29×3000 加末章 >25000，同时会触发超长章判据）→ 失败（`sample-cap`），不截断章内；若单章均 ≤12000，跨线最后一章完整保留时最多 111999，故 `sample-cap` 是防御性判据，测试可通过超长末章或阈值注入单独触发；
- 样本 <30 章且 <100000 → 失败。

切章自测命令：`pnpm data:split:test`（目录块、标题体长短、卷边界、中文数字解析、重跑指纹、CRLF 一致性、策略生效、样本 OR 判据/上限拦截、派生指标计算、前缀范围判据、首个章节标题前书名页眉行不触发区间外告警、页眉与额外区间外字符共存仍告警、其他区间外字符告警含行号与片段、超容差额外列出候选行、样本不合格时不写事实源/不覆盖旧样本）。全部在内存里构造文本，不落盘。中文数字解析至少包含 `parseChineseNumber('廿三') === 23` 与 `parseChineseNumber('卅五') === 35` 这类断言。

采集自测命令：`pnpm data:collect:test`（全离线：fixture 解析、URL 形态、期号不符、行号与名次双校验、区间展开、合并三态与字段漂移、收缩保护、DaoSearch 番茄总榜（reading/newbook/following/completed）分页/字段映射/30 分钟缓存/按 sourceKind 替换只动 api 记录、同一 source_book_id 跨期改名不触发收缩或换人、统一自动绑定（只补空、不覆盖非空、多书目/不一致/悬空跳过、换键清旧绑定、重复执行零 diff）、书目草稿作者匹配与缺平台作者 ID 时 `authors: []` +「作者待补」、已有同平台书目返回已绑定并回填榜单、同 slug 冲突跳过、浏览器参数拼装与跨 chunk UTF-8 解码），不启动真浏览器。

## 离线自测命令（CI `check` job 同口径）

- raw 清洗纯函数：`pnpm data:raw:test`（全离线；解码探测含 `--encoding` 覆盖、BOM/GBK/CRLF/CRCRLF 归一、标题序号前缀规范化、通用规则与来源 profile 分层及正反例、幂等性与报告计数）。
- 下载/清洗/状态：`pnpm data:download:test`（全离线；来源适配器注册表与 `label`/`cleanProfileId`/`matchUrl`/`searchCooldownMs` 契约、qishuxia 书页 TXT 链接识别、qishuxia 搜索结果 DOM 解析（分类方括号清理、书名/作者/最新章节/更新时间、书页 URL 归一与 bookId 去重、空页面/无结果）与假浏览器表单搜索、URL 自动匹配路由与无法匹配错误、浏览器下载成功/失败（假浏览器，不启动真浏览器）；书籍页打开失败重试一次与超时文案区分；适配器进度与错误文案不含站点名；raw 清洗每条规则正反例（正文含相似词不得误删）、幂等性、编码探测（含 `--encoding` 覆盖）、GBK/CRLF/CRCRLF 归一与标题序号前缀规范化、通用规则与来源 profile 分层；人工导入任意文件名/50MB 上限、清洗报告与 meta 字段、`.source` 保留与 `.txt`/meta 原子替换、失败不覆盖上一版文件与原件、重试入口幂等；浏览器临时 profile 清理失败不覆盖真实结果；不请求官方章节页）。
- DaoSearch 元数据与标题/作者归属：`pnpm data:collect:test`（全离线；`/sources` → `platforms.json` 的 metricKeys/syncedAt 与 24h 缓存语义；`/fanqie/rankings/{board}` 榜单列表/分页/`channel=0`/字段映射与 `source_book_id` 稳定性；`/books` → `book`/`book_metric`/`sourceUrl` 映射与 `ongoing→serializing`、`completed→completed`、period 映射；归因链接非空；不把 `latest_chapter` 当章节进度；`book.title` 冲突优先级与 `altTitles` 去重、`platformTitle` 不改写；作者按 `platformAuthorIds` 命中 → 同名回填 → `{platformId}-a{platformAuthorId}` 新建 → 无 ID 人工补录，冲突报错不猜；番茄只用 `page.authorId`）。
- 标注草稿：`pnpm data:annotate:test`（全离线；草稿 schema/未知字段、当前维度字典存在性与 state/value 组合、motif `axis` 校验、引文单条 ≤100 字与单本累计 ≤3000 字/≤正文 3%、`NN.txt` 文件偏移边界、`fromCumulativeChar`/`toCumulativeChar` 与公式一致、`chapterSha256` 匹配；合法草稿只保存为 pending 且不改事实源，校验失败不写草稿，缺本机样本给出可执行提示）。
- AI 评审 Skill：`pnpm skill:test`（全离线合成 fixture；`brief` 精确 bookId/书名、别名歧义与未命中候选、作者列表过滤 `editor` 且全 `editor` 时回退、资格/语料缺失或过期阻断、动态字典与 `reviewGuide` 完整性、白名单投影与排除 `synopsis`/`platformTags`/`importanceTier`/`includedReason`/`book.notes`/榜单/既有 `observations`/`evidences`；`locate` 唯一/零/多命中与 `--occurrence`、章内偏移与跨章累计坐标；`validate` 覆盖缺失、`assessed` 无证据、`absent`/`na` 带位置/证据或无说明、低置信无说明、`createdAt` 缺失/非法/非法日历时刻、同一引文重复挂载、`multi` 维度状态混用、`sourceRef` 宽松格式、ref 错轴、`producer`、未知字段、引文预算警告与硬上限、缺 `reviewGuide`；`report` 仅接受已校验草稿、默认路径确定性覆盖、拒绝 `--out`、四节结构与中文显示名、不含路径/内部字段/SHA/规则版本/既有内容；只读不写事实源与待审核目录）。
- 坐标与假设：`pnpm --filter ./apps/web test`（`formatObservation` 使用 `fromCumulativeChar`/`toCumulativeChar` 且不以 `fromChar` 折算累计；H1/H2/H3 纯函数按累计轴计算，覆盖缺失值、`absent`/`na` 未完成与缺失第 3 章；静态站名次曲线纯函数按榜分组、完整快照键轴、缺期断线、单点只画点、来源优先级 `api > crawl > manual`；不含浏览器 E2E）。
- 后台服务：`pnpm --filter ./apps/admin test`（临时事实源副本与临时目录；`GET/PUT /books` schema、六位置字段、引文、偏移/累计坐标、mtime 冲突与保存后自动绑定（只补空、冲突跳过、按保存前旧键清旧绑定、返回 boundRankRecords/unboundRankRecords、校验失败不写盘/写盘失败可幂等重试）；`DELETE /books/{id}` 删除书目/评述/本机产物、清理该书草稿与规则暂存与 `.data/ai-review/{id}/`、榜单记录解绑且保留历史、`authors.json` 保留、Markdown 引用阻断 1005、缺书 1002；`GET /novels/{id}/ai-review` 可用/不可用/无法解析返回中性状态、id 格式反例 1001、不泄露路径；`POST /novels/{id}/ai-review/import` 走同一导入校验（成功入 pending、1001/1002/1003/1004 错误映射、不写事实源）；multi enum/ref 多值草稿“接受 → 回显 → 保存”往返与既有观测 ID/证据保留；`GET /books` 的 `assessedDimensionCount` 按 `dimensionId` 去重并覆盖 `assessed`/`absent`/`na`、0 与当前维度总数边界；`GET /books` 的 `sampleStage` 六态派生（合格 / 待切章 / 切章失败 / 获取失败 / 未获取 / 状态异常）与 `sampleStatus`/`sampleReason` 兼容（待切章兼容新旧原因），前端文案断言下载整本 TXT 口径；单书评述 `GET/PUT /books/{id}/commentary` 的缺文件空内容返回、引用目标存在性校验、40 字引号保护、mtime 冲突 1006、空白内容清除文件；`apps/admin/src/web/ai-review.test.ts` 覆盖 AI 评审视图三态（available/unreadable/empty）、导入错误文案按错误码映射且清理路径/程序术语、草稿工作流（load 并行读取与单失败隔离、scan 只读、importDraft 成功后刷新队列与摘要/失败不刷新）；acquisition、上传任意文件名与 50MB 上限、raw 清洗结果、`GET /download-capabilities` 能力查询（不返回来源列表与标签）、`POST /novels/{id}/download` 按 URL 自动路由/无法匹配 1001/不请求官方章节、`POST /novels/{id}/download/search` 的聚合候选/target 匹配标记/空结果/跨源不合并/候选唯一 key 与 sourceLabel/部分失败 `partial` 与中性提示、书目不存在 1002、参数 1001、全部不可用 1007 或全部限流 1008 及 `retryAfterSeconds`、按来源独立冷却与并发单飞（注入时钟与假搜索，不启动真浏览器、不真实等待 30 秒）、失败原因与进度不含站点名、不写事实源与语料目录、`GET /novels/{id}/download/progress` 阶段轮询（响应不含 source）、split report/trigger/exclusions、annotation-drafts、check；`GET /ranks`（多榜 `boards`、派生 `collectible`、多周期快照键与 `YYYY-Www`/`YYYY-MM-DD` 校验、日历日/ISO 周合法性与 Asia/Shanghai 边界、`snapshotDate` 字段、既有缺 snapshotDate 文件兼容、滚动/无周期榜读写当前日期文件键、未知榜/非法周期 1001）、`GET /ranks/history`（`board` 过滤、`boards` 含 `platformName`/`periods`、先过滤后聚合/截断、多来源排序）、`POST /ranks/collect`（按周期单期采集、非 collectible 榜 1001、滚动/无周期省略 period、番茄 DaoSearch 榜单注入假 HTTP 采集与 1007/1008 错误映射、最多 top100 不足取全部）与 `PUT /ranks/manual`（整期 manual 来源替换、保留 crawl/api、字段类型/必填/status 枚举、重复平台书号与重复名次 1004、空数组清空、自动绑定、空快照文件移除、非周期榜传 period 返回 1001）、`POST /books/from-rank`（含已有同平台书目返回 `linked` 并按保守规则回填空 `bookId`；缺平台作者 ID 且名称未命中时生成 `authors: []` 与「作者待补」）、`POST /sources/sync`、`POST /books/{id}/enrich`、`check` 分类将「可绑定但未绑定」归入 `references`；空状态与提示文案不含 CLI 指令；错误码 1001–1008；断言监听 `127.0.0.1` 且草稿未确认不入事实源）。
- 坐标校验细分：`pnpm data:check:test` 覆盖 `fromChar/toChar` 相对 `NN.txt` 含空白偏移、`fromCumulativeChar/toCumulativeChar` 非空白累计坐标（单点只填 `from*`、`to*` 为空；区间 from≤to 且上界 `novel_source.sampledCharCount`）、`absent/na` 六个位置字段全空、`--ci` 无原文校验与 `--strict` 本机语料复核；另覆盖 `data:check` 校验的维度字典每条具备非空 `reviewGuide`（`criterion`/`evidence`）以及语义必需维度（H1/H2 四项位置维度、`paradigmMembership`、`openingTrigger`、`openingEvent`）存在且类型/基数/`refTable` 匹配的 fail-fast 校验、motif axis 校验。

门禁自测命令：`pnpm gate:test`（源码扫描 / `dist` 完整性 / Markdown 引文三条门禁各自的正例与反例，全部在临时目录里构造后再删除）。

## 真语料一次性回归

条件：手上有原文（`data/raw-novel/` 不入 git）。它不是门禁，只证明一次「已通过的语料没有回归」。

1. 记基线：现有 `data/preprocess-novel/{book}/NN.txt` 的逐章 SHA-256（**必须在重跑前做**）
2. 造草稿书目：`--book-file` 指向 `data/preprocess-novel/{book}/_book-draft.json`（该目录不入库），避免回写事实源
3. 跑新代码：`--out` 指向 `{book}-after`，保留旧报告作对照；raw 为整本清洗底稿时，切章只取开头连续覆盖样本的前缀，基线样本判据按 `30 章 OR ≥100000 字` 与 112000 上限核对
4. 比对：通过的语料要求质量判据全通过，合法样本的逐章指纹全等（未改切章规则时）且 `failures` 为 0；合订本要求失败项减少，且报告里出现「疑似 N 卷」与卷边界行号；本地 `meta.json` 的 qualified/unqualified 与报告一致
5. 清理草稿与 `-after` 目录

原文不在手上时跳过，并记为已知缺口：合订本形态只有合成 fixture 覆盖，无真语料回归。

## 数据校验

`pnpm data:check` 的输出被 CI 与后台体检页共同消费，自带 `pnpm data:check:test`（坏样本逐条断言）。

| 检查 | 说明 |
| :--- | :--- |
| schema | Zod 失败项逐条列出：文件、路径、期望 |
| 未知键 | 任何未在 schema 中声明的键即失败（防止原文偷渡） |
| 保留字 | 拒绝 `content` / `body` / `text` / `raw` |
| 枚举 | 取值必须在 `dimension.options` / `platform_board.boardKind` 等集合内 |
| 引用完整性 | `bookId` / `dimensionId` / `paradigmId` / `motif.id` 不得悬空；榜单记录存在同平台同书号书目时 `bookId` 应已绑定（未绑定记 warning「可绑定但未绑定」，不阻断；归入体检的引用完整性）；`bookId` 非空时须同平台且 `platformBookId` 一致 |
| 榜单周期与快照 | 记录 `periodType` 与 `periodKey` 格式匹配（month `YYYY-MM` / day `YYYY-MM-DD` / week `YYYY-Www` / rolling·unknown 记录 `periodType=unknown`、`periodKey=null`）；快照文件 `snapshotDate` 周期榜为 null、滚动/无周期榜为 `YYYY-MM-DD` 且与文件键一致；缺 `snapshotDate` 字段按 null 兼容，新写文件显式落盘 |
| 基数 | `cardinality=single` 的维度在同一书内只能一条 |
| 父子深度 | `motif` 层级 ≤2；`aliases` 全局唯一 |
| 位置合法 | 单点观测只填 `from*`（`toChapter`/`toChar`/`toCumulativeChar` 为空）；区间观测 `fromChapter` ≤ `toChapter`、`fromChar` ≤ `toChar`；`fromChar`/`toChar` 不超出该章 `charLength`（文件内字符数，含空白与换行）；`fromCumulativeChar`/`toCumulativeChar` 区间单调且落在样本累计范围（上界 `novel_source.sampledCharCount`） |
| 状态一致 | `state∈{absent,na}` 时 `value` 为 null 且六个位置字段（章/章、文件偏移×2、累计×2）全空；`state=assessed` 且 `valueType=position` 时 `fromChapter` 必填；`fromCumulativeChar` 由标注/导入时结合正文计算 |
| ref 指向 | `valueType=ref` 时 `value` 必须在 `refTable` 中存在；motif 引用按维度语义校验 `axis`（`openingTrigger` 只接受 trigger，`openingEvent` 只接受 event） |
| 维度字典 | `data:check` 校验的维度字典每条具备非空 `reviewGuide`（`criterion`、`evidence` 必填，`boundary` 可空）；分析语义必需的维度 ID 存在且类型/基数/`refTable` 匹配（H1/H2 四项位置维度、`paradigmMembership`、`openingTrigger`、`openingEvent`） |
| 引文上限 | 事实源 JSON：单条 ≤100 字；单本累计 ≤3000 字且 ≤正文 3% |
| 引文上限（Markdown） | `review/*.md` 与 `books/*.md`：不得出现 ≥40 字的连续引号内文本；有语料时再用原文对比对 |
| 指纹完备 | `book_chapter` 章号 1..N 连续、N ≤30；`sha256` 齐全；派生指标字段合法 |
| 样本/来源 | 落盘样本满足 `30 章 OR ≥100000 字` 且总字数 ≤112000；`book.sourceUrl`（DaoSearch 归因链接）非空（来自 DaoSearch 元数据的书）；`optionLabels` 键集合与 `options` 一致 |
| 数值范围 | `dialogueRatio`、`pushEventRatio` ∈ [0,1]；`confidence` 在枚举内 |
| 坐标严格复核 | `--strict` 且有本地语料时：`fromChar/toChar` 与 `NN.txt` 偏移匹配、`fromCumulativeChar/toCumulativeChar` 与非空白累计匹配、`evidence.quoteText` 能在位置命中；`--ci` 不依赖语料 |

**fixture 同步口径**：`packages/schema/fixtures/base/books/demo-book.json` 是 `chapterCount: 1 / sampledCharCount: 2000` 的合法最小测试夹具，`data:check` 对 `acquiredFrom === 'fixture'` 明确豁免 `sample-qualified`（仅豁免测试夹具，不放宽真实书的 30 章 OR ≥100000 字与 ≤112000 判据）；`packages/schema/fixtures/base/dimensions.json` 作为 `data:check` 正向基线需补齐 7 个语义必需维度（H1/H2 四项、`paradigmMembership`、`openingTrigger`、`openingEvent`）并为每条提供非空 `reviewGuide`；不经过 `data:check` 的最小单测内联维度（如 `scripts/annotate/self-test.ts`）使用 `reviewGuide: null`。真实书不合格用例由 `scripts/data-check/self-test.ts` 覆盖，`pnpm data:check:test` 保持全绿。

## 构建门禁

见 [build.md](build.md)。门禁 1、2 由 `ci.yml` 的 `check` job 执行，3–6 由 `pnpm data:check --ci` 执行，8、9 由 `build` job 在构建产物上执行；三条门禁脚本自身的正反例由 `pnpm gate:test` 覆盖。第 7 项（体积 ratchet）与 `data:leak` 延后，不写进 workflow。

## 不做

| 项 | 理由 |
| :--- | :--- |
| 浏览器端 E2E | 本地工具 + 静态页，人工验收 5 屏足够 |
| 视觉快照回归 | 三变体尚未稳定，快照会变成噪音 |
| 覆盖率阈值 | 本项目大量逻辑是数据校验，覆盖率不反映质量 |
| 真机 / 多浏览器矩阵 | 桌面优先，只保证当前 Chrome 可读 |

## 手工验收清单

每次改动界面后按此走一遍，每屏不超过 1 分钟；逐项记录通过/失败与证据（离线自测输出、`ui-verifier` 报告或人工观察），阻塞项关闭前不得视为通过：

1. 矩阵：一次排序 + 一次筛选，URL 可回退，未评估与不适用视觉可分辨
2. 详情页：引文可展开，定位坐标与章号一致；多榜单数据按榜单分节展示名次曲线，各节独立期号/快照日期轴、缺期断线、单点只画点、同步多来源按 `api > crawl > manual` 取主记录；滚动/无周期榜注明按采集日期
3. 综述页：禁用 JS 后正文、目录、脚注仍完整
4. 后台导航与入口：顶部 3 项导航（榜单/书目/数据体检）居中、点击区 ≥40px、按阶段高亮，`/novels` 与 `/annotate` 列表路径回落到书目列表并高亮书目；单书五页共享工作区头部与二级 Tabs（元数据 / 正文获取与切章 / 标注工作台 / 单书评述 / 草稿审核）且一级导航高亮「书目」；表单、筛选、表格、按钮为 Ant Design v6 且圆角/无阴影/语义色与 tokens 一致；书目列表为单行表格、编号独立列、`sampleStage` 六态徽标 + Tooltip 原因、`标注完成度` 列（`已完成 x/N`，N 为当前维度总数）、图标操作（Tooltip + `aria-label`）、更新时间最后一列，不展示「结论 / 引文」列；筛选含关键词/平台/分层/样本状态三态/标注完成度未完成与已完成，区分空事实源与筛选无结果并提供清空筛选；操作列五个图标（编辑/正文获取与切章/标注工作台/重新抓取/删除）按状态突出主操作，删除为危险色图标 + Popconfirm 二次确认并说明删除范围与引用阻断
5. 后台标注台：单书工作区五页；标注页为固定两栏左:右 ≈ 7:3（右栏约 30% 限幅 360–480px，栏间距 16px），两栏顶部对齐且宽度恒定（面板开合/选中自动展开不改变正文栏宽）；左栏章节卡片标题为章标题、`[1..N]` 平铺章号选择器（上限 30）、字号工具栏 `A- 18px A+`（14–28px 步进 2px，`localStorage` 持久化，非法值回退 18px），正文全文显示且无内部滚动/固定高度；右栏批注面板 `sticky` 在顶部导航下方，高度为视口减去顶部偏移与底部留白，头部/选区/Tab 导航固定且仅当前 Tab 表单内容区滚动；无 `Drawer` 与右下角浮层按钮，头部含完成度/保存标注/收起，收起保留同宽占位卡与「展开批注」入口，选中正文时若收起则自动展开；选区信息位于面板顶部（章节/累计位置/引文预览/超 100 字警示/清除），无选区时不渲染且无空态提示/引导文案/`{{obs:...}}` 程序语义；标注页无页面 lede；5 层 Tab（默认位置、显示完成度、切换不丢状态）；字段常显，留空/填值/「无结果」标记行为符合预期，多选枚举可见可点，ref 显示中文词表名；选中文本后非位置维度显示「引用为证据」，位置型未定位不显示、定位后显示「追加引文」，「取选区起点/区间」与引用坐标及 `sha256` 对应正确，引文卡片可删除；单书评述独立页可编辑 Markdown 并独立保存，冲突/空内容清除/未保存离开确认（刷新/关闭、跨 Tab、面包屑、一级导航）正确，静态站单书详情页第 5 节可见；界面无 `NN.txt`/`observation`/`dimensionId`/`sourceRef`/`mtime` 等程序侧文案；草稿审核独立页页面文案不出现「事实源」「JSON」「校验」等程序术语，可导入外部草稿 JSON（含被拒草稿）→ 草稿不出现在事实源，人工确认后在标注页保存才入库并记录来源；草稿被修改越界/引文超限时拒绝；存在 AI 评审草稿时页面显示识别卡片（不显示路径）；扫描只读，点「导入待审核」后进入待审队列；多值维度接受、回显与保存往返后全部并列值保留
6. 单书正文获取与切章：获取状态与原因可见（不展示来源名称/来源页面，历史原因兜底脱敏） → 通过候选确认或手动填写书籍页 URL 下载整本 TXT（按 URL 自动匹配适配器）并自动清洗（`.source` 保留、`.txt` 为清洗底稿）、首次/再次文案为「下载整本 TXT」/「重新下载整本 TXT」、下载期间按阶段显示进度并说明单本同步、错误提示不暴露 `client` 错误码且按错误码映射并展示具体失败原因；缺失获取状态（1003）时不渲染「获取与样本状态」卡片，缺失切章报告时无占位提示但保留「切章与报告」卡片及「切章」按钮，三处旧 Alert（尚无本机获取状态 / 说明 / 尚无切章报告）不再出现；切章按钮所有状态固定显示「切章」，页面、标注台过期章节提示等提示文案与设计文档中不出现「重新切章」；上传任意文件名 txt（含 50MB 上限与覆盖确认）成功原子替换，失败保留上一版文件；切章报告只展示业务化信息（无置信度/理由码/规则版本），首个章节标题前《书名》页眉不触发区间外警告、其他区间外文字仍告警并带行号与片段且文案不出现内部字段名，填写排除清单后重跑，产物质量与指纹变化可解释；全部为不合格时不写事实源；切章合格后提供去标注工作台入口；页面不展示路径/SHA/mtime/字段名等程序侧信息
7. 正文搜索下载：`/novels/qidian-1041637443` 默认填入书名「捞尸人」且进入页面不自动搜索；页面不展示来源下拉或站点示例；手动搜索后展示候选表（书名/来源/作者/分类/最新章节/更新时间/匹配/选择，来源以标签展示且只在候选列表出现），同名多版本时按书名/作者标记匹配且仅唯一精确匹配预选；候选表选中行在浅色与暗色主题下背景与文字对比度清晰可读（不出现深灰底黑字）；部分来源不可用时展示中性提示，点击「下载所选版本」弹确认框展示候选与当前书目差异及已有语料覆盖提示（不展示来源）；确认后按 URL 自动路由走现有下载进度与清洗流程；结束后按服务端返回的冷却秒数倒计时（奇书网 30 秒），1008 展示 `retryAfterSeconds`，空结果/失败保留查询词与候选；「手动填写书籍页链接」折叠区可用且无站点示例，上传原始 txt 卡片保留；获取状态、进度、错误文案不显示站点名/来源页面，页面不显示路径/内部字段
8. 后台暗色模式：默认浅色；顶部右侧动作式图标按钮（浅色显示月亮、暗色显示太阳，`aria-label` / `title` 随动作变化，无 `aria-pressed`）；点击切换后页面、批注面板/收起占位卡、Select/DatePicker/Tooltip、表格、表单与状态色全部跟随，刷新后保持偏好且无首屏白闪；`localStorage` 非法值或读取异常回退浅色；原生滚动条与原生表单控件随主题变暗；正文/次要文字/链接/主按钮/危险与禁用按钮对比度可读，表格选中行/激活项浅底在浅暗两主题均不吞没文字对比度；静态站页面仍为浅色且不设置 `data-theme`
9. 排行榜/元数据：按期快照采用 1:3 双栏，单榜单显示静态信息，按平台分组的多榜选择；所有已登记 `month`/`day`/`week` 榜都按期号类型显示选择器（month 月份 `YYYY-MM` 上限上一已结束月份、day 日期 `YYYY-MM-DD` 上限昨日、week ISO 周 `YYYY-Www` 上限上一完整周；`collectible` 只控制采集按钮），滚动/无周期不显示期号选择器、只显示当前日期（Asia/Shanghai）快照并注明无固定周期（含跨日与跨年 ISO 周边界，如 2026-W53）；非采集榜无快照时显示中性空态，手动录入后正常展示并可搜索/抓取书目数据；切换榜单/期号自动读取、可采集榜无快照期显示采集入口、非采集榜无快照期显示中性空态，搜索即时筛选当前期；进入 `/ranks` 恢复 `localStorage` 键 `wn-ranks-selection-v1` 的 `{ boardId, period }`（所有周期榜按格式与上限校验，rolling/unknown 的 `period` 为 `null`），未知榜单/非法值/读取异常回退默认规则，切换榜单按新榜单默认期重置，切换期号、采集与手动录入完成后保存；快照表单行、无归因链接/来源/逐行采集时间列，书目状态列两态图标，采集按钮按周期显示「采集该期榜单 / 重新采集该期榜单」或「采集当前榜单 / 重新采集当前榜单」，左栏「抓取本期书目数据」遇到已有同平台书目时按统一自动绑定规则回填空 `bookId` 并记为「已绑定已有书目」（不覆盖书目、不自动 enrich），仅同 slug 冲突跳过、失败明细可展开；快照级展示抓取时间、滚动/无周期榜标题注明无固定周期；多源记录并列时显示来源缩写徽标；书目编辑页补齐元数据后来源归因链接可见，生成书目成功后可进入编辑页补齐元数据；书目编辑页基础信息为紧凑网格，平台书号后显示只读标识 ID；单书正文获取与切章页状态区在存在时显示原始文件名；所有已登记榜可打开「手动录入榜单」表单，逐行增删填写名次（正整数）/仅上榜 top10|top100、平台书号（必填）、书名、作者、作者 ID、分类（多级标签）、连载状态（连载中/已完结/未知，必选），同批平台书号或名次重复校验失败，保存后以 manual 来源整组替换当前期 manual 记录且保留 crawl/api 来源，空数组可清空 manual 记录，保存即自动绑定并刷新当前期快照表；按书历史支持按平台分组的榜单筛选、书内按榜分节折线图（完整期号/快照日期轴、缺期断线、单点只画点、`rank=null` 不画点并注明、来源优先级取主记录）与默认收起的「数据明细」表（含多来源与采集时间，rowKey 含 boardId）；静态站单书页按榜分节展示名次曲线
10. 书目删除与自动绑定一致性：`/books` 行内删除按钮为危险色图标 + Popconfirm 二次确认；确认后删除书目 JSON 与评述 MD，清理该书本机语料、切章产物、规则暂存、AI 评审工作区与标注草稿，榜单历史记录保留但 `bookId` 置空，`authors.json` 保留；若其他 Markdown 仍引用该书或所属观测，返回 1005 且不删除任何文件（书目/榜单/本机产物保持不变）；删除后可从榜单重新生成书目并自动恢复绑定；书目保存/新建（PUT、`data:books --from-rank`）与榜单采集/手动录入写入后自动回填同平台书号的空 `bookId`，不覆盖非空绑定，多书目/不一致/悬空冲突跳过并保留现状由 `data:check` 报错；书目换平台/书号时清理旧绑定再回填；读取接口与 `data:check` 不写盘；一次性回填命令可重复执行且当前仓库实测 0 条可绑定未绑定；`/api/check` 不再出现可自动绑定但未绑定的记录（冲突除外）

11. AI 评审 Skill（真语料一次性验收，不入 CI）：选一本 qualified 且本机有切章样本的书，经 `/skill:webnovel-opening-review` 流程生成 `.data/ai-review/{id}/draft.json` 与 `report.md`；确认报告不含简介/标签/榜单/既有标注内容，`draft.json` 无额外字段且引文经 `locate` 精确校验，当前维度全集覆盖；`pnpm data:annotate:import` 或后台扫描发现草稿并点「导入待审核」入队成功，人工接受并保存后 multi 维度并列值与既有观测 ID 保留；不写入事实源直到人工保存

## 样本

| 用途 | 数量 |
| :--- | :--- |
| 切章回归 | 合成 fixture，内联在 `scripts/split/self-test.ts` |
| 真语料一次性回归 | 1–2 本，手动执行，不入 CI |
| 门禁冒烟 | 2 本（事实源完整、事实源故意缺章） |

**不得把真实小说正文提交进仓库当测试数据** —— 与主仓库同一条红线。合成 fixture 使用中性构造文本，不引用任何真实作品内容。
