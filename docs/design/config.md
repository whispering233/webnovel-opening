# 配置

## 目录

| 键 | 默认值 | 说明 |
| :--- | :--- | :--- |
| `paths.rawNovel` | `data/raw-novel` | 本机原始文本与清洗底稿目录，不入库；同目录下保存 `{slug}.source`（原始字节或章节页前缀文本）、`{slug}.txt`（清洗后工作底稿）与 `{slug}.meta.json`（获取/清洗/样本状态） |
| `paths.preprocessed` | `data/preprocess-novel` | 切章产物目录，不入库 |
| `paths.library` | `data/library` | 唯一事实源目录，入库 |
| `paths.derived` | `.data` | 派生缓存、`annotation-drafts/` 草稿与 `split-policies/` 规则暂存（不入库，可整体删除） |

路径默认值由各命令与模块自己给出，尚未抽成配置对象：`scripts/split/index.ts`（`--raw` / `--out` / `--book-file`）、`scripts/collect/ranks.ts` 与 `scripts/collect/books.ts`（`resolve('data','library')`）、`scripts/download/config.ts` 与 `scripts/annotate/context.ts`、`scripts/data-check/index.ts`（`--root` 默认 `data/library`）、`apps/admin/src/server/app.ts`（`root` 默认项目根目录）、`apps/web/src/content.config.ts` 与 `apps/web/src/lib/remark-references/load-sources.ts`（相对路径 `../../data/library`）。`scripts/collect/config.ts` 只放采集参数，不含路径。本表是这些默认值的口径声明；当前只要求 `apps/web` 不出现指向语料目录的字面量，由构建门禁 2 强制。

## 范围

| 键 | 默认值 | 说明 |
| :--- | :--- | :--- |
| `scope.maxChapters` | `30` | 采样章数上限；达到 30 章即满足样本判据 |
| `scope.maxChars` | `100000` | 样本字数阈值；达到即满足样本判据 |
| `scope.maxSampleChars` | `112000` | 样本非空白字符总硬上限（`100000 + 12000`）；超过即不合格 |
| `scope.truncate` | `wholeChapter` | 按整章截断，不切章内；跨过 100000 字的最后一章完整保留 |

样本判据是 **OR**：`样本章数 === 30 || 样本非空白字符数 >= 100000`。按章顺序累加，满足任一条件即停止；最后一个跨线章节完整保留，因此样本可能略超 100000 字，但不得超过 `scope.maxSampleChars`（112000）。单章超长判据 `split.overlongChapter = 12000` 独立生效。跨书比较用累计字数（非空白字符），不用章号。

**语义范围**：`data/raw-novel/{slug}.txt` 可保留整本小说（非官方渠道整本 TXT 经清洗后的工作底稿），或章节页来源提供的前 30 章连续前缀文本；切章与判据只作用于从第 1 章起、按章累加达到样本判据（30 章 OR ≥100,000 字，跨线章完整）为止的连续前缀；前缀之后的尾部不参与判据。`novel_source.chapterCount` / `totalCharCount` 描述该参与切章前缀；在现行规则下前缀内的章节即样本，故与 `sampledChapterCount` / `sampledCharCount` 一致，`data:check` 维持这两组恒等约束。

## 切章

| 键 | 默认值 | 说明 |
| :--- | :--- | :--- |
| `split.titleMaxLength` | `40` | **标题体**最大长度（去掉「第X章」后的部分）；整行不受此限 |
| `split.unassignedTolerance` | `0.005` | 章节区间外字符占参与切章前缀非空白字符的比例阈值；首个章节标题前第一条书名页眉行不告警，其余区间外字符 `>0` 一律 warning，超过此值额外列出候选行（判定占比时剔除书名页眉行） |
| `split.tocBodyMaxChars` | `20` | 目录块判定的「近空」阈值：相邻候选之间非空白字符数低于此值才算目录条目 |
| `split.ruleVersion` | 见 `data/library` 记录 | 规则集标识，写入 `novel_source.splitRuleVersion` |
| `split.dropLeadingLines` | `0` | 丢弃前 N 行，用于卷首目录 |
| `split.shortChapter` | `300` | 短章阈值（非空白字符） |
| `split.overlongChapter` | `12000` | 单章超长阈值（非空白字符）；也是样本 112000 上限的推导项 |

标题体 41–60 字的行仍进候选表并被接受，置信度 0.35、报告中标记 `long-title`；超过 60 字的标题体不进候选。上限衡量的是标题体而非整行 —— 中英双语标题的标题体常在 40 字内，硬拒整行会把整章并进上一章。

`book_chapter.title` 受 schema 的 40 字上限约束：落盘标题取标题体前 40 字，报告里的 `candidates[].raw` 保留完整行。两者不一致是刻意的 —— 报告用于诊断，事实源用于统计。

`--encoding` 属于 raw 清洗入口（下载/上传/重跑），只接受 `utf-8` / `gb18030` / `utf-16le`，用于覆盖自动探测结果（例如一个坏字节使 UTF-8 探测失败、整本回落 gb18030）；`data:split` 不再接受 `--encoding`，只消费清洗后的 UTF-8 底稿。Big5 文本需先按对应编码转成 UTF-8；原始探测编码记录在 `meta.clean.encoding` 与 `novel_source.encoding`。

判据阈值（中位数、P10/P90、短章占比、超长章数、守恒误差）见 [test.md](test.md)，不在此重复。

## 指纹

| 键 | 默认值 | 说明 |
| :--- | :--- | :--- |
| `fingerprint.algorithm` | `sha256` | 内容哈希算法 |
| `fingerprint.normalize` | `utf8-lf-nobom` | UTF-8、LF 换行、无 BOM、末尾单个换行 |
| `fingerprint.encodingOnDisk` | `utf8` | 落盘编码；哈希按此编码计算字节 |

## 引文

| 键 | 默认值 | 说明 |
| :--- | :--- | :--- |
| `quote.maxLength` | `100` | 单条引文字数上限 |
| `quote.maxPerBookChars` | `3000` | 单本累计引文字数上限 |
| `quote.maxPerBookRatio` | `0.03` | 单本累计引文占正文比例上限 |

两者取先触发者。由 `pnpm data:check` 强制。

## 采集

| 键 | 默认值 | 说明 |
| :--- | :--- | :--- |
| `collect.topN` | `100` | 榜单取前 N 名 |
| `collect.includeCategoryBoards` | `false` | 分类子榜，v1 不采 |
| `collect.rateLimitPerMinute` | `20` | 页面抓取限速；页与页之间按此间隔（默认 3 秒一笔） |
| `collect.pageSize` | `20` | 起点列表每页条数，用于校验解析完整性 |
| `collect.retry` | `1` | 单页抓取失败重试次数 |
| `collect.maxPeriodsPerRun` | `12` | 单次区间展开的期数上限，防止一气之下扫全部历史 |
| `collect.maxPages` | `25` | 单次榜单抓取的页数上限（`topN` 之外的第二道保护，按 20 条/页约 500 名） |
| `collect.browserPath` | 空（自动探测） | 无头浏览器可执行文件；空值时依次尝试 `COLLECT_BROWSER_PATH`、常见安装路径，找不到即报错并列出候选 |
| `collect.sourcesCacheTtlHours` | `24` | 平台字典缓存时长（数据源文档要求缓存一天） |

`collect.*` 的运行时定义在 `scripts/collect/config.ts`，本表与它同批对齐；不散写成命令里的字面量。

## 正文下载

| 键 | 默认值 | 说明 |
| :--- | :--- | :--- |
| `download.rateLimitPerMinute` | `20` | 书页/来源页面/章节页请求限速（3 秒一笔；章节页前缀适配器逐步应用） |
| `download.retry` | `1` | 页面请求失败重试次数；仍失败则记录并停止该来源尝试 |
| `download.browserPath` | 空（复用 `collect.browserPath` / `COLLECT_BROWSER_PATH`） | 真实无头浏览器路径，不自动下载浏览器 |
| `rawClean.encodings` | `["utf-8","gb18030","utf-16le"]` | 解码探测顺序，BOM 优先于试探；清洗入口支持 `--encoding` 覆盖 |
| `raw.maxBytes` | `50MB` | 单本上传/导入/下载原始 TXT 或提取前缀文本的大小上限 |
| `rawClean.ruleVersion` | `raw-clean-v1` | raw 清洗规则集版本；规则或来源 profile 变更时递增 |

- 正文获取：起点官方页只读元数据（enrich/交叉校验），不抓取章节正文；不提供绕过登录/付费墙的抓取能力。非官方渠道由来源适配器经真实无头浏览器获取正文（qishuxia 整本 TXT；nhf2tj 章节页前 30 章前缀）到本机；人工 `--from`/上传作为兜底。
- 每份获取/上传文档先运行 raw 清洗管线：`{slug}.source` 只读保留原始字节或章节页前缀文本；`{slug}.txt` 为清洗后的 UTF-8 工作底稿（保留整本或前缀内容，不做章节重排/合并/去重）。清洗规则分为通用规则与来源 profile，规则版本、命中计数写入本地 meta；清洗是确定性的，不联网、不调用 LLM。
- 上述「不抓官方正文、不绕过付费/登录、清洗确定性、不自动修复结构」是**硬规则，不提供关闭开关**；不提供跳过锁定章节、跳过卷/章或抓取官方付费章节的配置项。
- 每次获取/清洗/切章尝试写 `data/raw-novel/{slug}.meta.json`（不入库）：`status` 为 `qualified` / `unqualified`，附带原因、来源、时间、原件与清洗后哈希、清洗规则版本与报告摘要；只有合格且切章判据通过的书写入切章事实字段（`novelSource`/`chapters`），`book`/`author` 元数据可先入库为草稿。重新获取原子替换，失败不覆盖上一版可用原件与工作底稿。
- 后台保存的切分规则在尚未落盘事实源时暂存 `.data/split-policies/{slug}.json`（不入库）；成功切章后随 `novel_source.splitPolicy` 写入事实源。

## 环境变量

| 变量 | 必填 | 说明 |
| :--- | :--- | :--- |
| `DAO_SEARCH_API_KEY` | 采集时需要 | DaoSearch API 密钥，放在 `Authorization: Bearer <key>`。只在本地 `.env.local`（或 `.env`），不进 git、不进 CI、不进 URL |
| `DAO_SEARCH_USER_AGENT` | DaoSearch 采集时需要 | 必须写明工具名；本项目建议固定为 `webnovel-opening-research/0.1` 或正式标识 |
| `DAO_SEARCH_BASE_URL` | 否 | 默认 `https://daosearch.io/api/v1` |
| `COLLECT_BROWSER_PATH` | 否 | 无头浏览器可执行文件路径，优先于 `collect.browserPath` / `download.browserPath` |

`.env` 与 `.env.*` 已被 `.gitignore` 忽略；`.env.example` 已入库，只放占位名，不放真实密钥。CI 不放这些变量 —— **构建不采集**，事实源全在 git 里。

## 站点

| 键 | 默认值 | 说明 |
| :--- | :--- | :--- |
| `site.baseUrl` | `/webnovel-opening/` | 项目站前缀；定义处是 `apps/web/astro.config.mjs` 的 `base` |
| `site.title` | 见 `README` | 站点标题 |
| `site.locale` | `zh-CN` | 语言 |

## 界面

`site`、`base` 定义在 `apps/web/astro.config.mjs`，没有运行时配置文件；本表是它们的口径说明。

配色、字号阶梯、间距、三变体边界见 [../ui/DESIGN.md](../ui/DESIGN.md)。本文件不重复界面 token。

## 不做的配置

以下项刻意不提供开关，避免"能配但没人配"的复杂度：

- 定时采集
- SQLite / 派生索引（预留但无开关）
- 跨平台标签归一的映射表
- 多用户与鉴权
- 泛化 `--force`：切章与采集都不提供。采集只有 `--force-shrink`（允许集合收缩），切章判据失败即不写样本与事实源
- 抓取官方付费章节或绕过登录/付费墙的开关：硬规则，不提供任何配置或旁路
- 关闭 raw 清洗或自动修复章节结构的开关：硬规则，不提供绕过校验的配置
- 内置 LLM 调用：项目不集成模型调用；标注草稿由外部 agent CLI 等工具生成后再导入
- 单独的 `book_id → book_name` 映射表：由事实源 `book.title` / `book.altTitles` 派生，不维护第二份映射
