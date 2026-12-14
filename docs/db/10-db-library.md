# 10 数据模型 · 书目域

外部数据（平台元数据、榜单名次）与本地语料登记都在本域。分析域的观测与证据见 [20-db-analysis.md](20-db-analysis.md)。

## 表清单

### `book` 书目

| 字段 | 数据类型 | 是否必选 | 默认值 | 说明 |
| :--- | :------- | :------- | :----- | :--- |
| id | string | 是 | 无 | 主键，即 slug：小写字母 / 数字 / 连字符，≤40 字符；同时是 `books/{id}.json` 与 `books/{id}.md` 的文件名 |
| title | string | 是 | 无 | 书名 |
| altTitles | string[] | 是 | [] | 别名、曾用名、简体/繁体差异写法 |
| platformId | string | 是 | 无 | 引用 `platform.id` |
| platformBookId | string | 是 | "" | 平台内部 id；纯手工录入的书为空字符串 |
| platformCategory | string[] | 是 | [] | 平台原样分类，如 `["玄幻","东方玄幻"]`；**不做跨平台归一** |
| platformTags | string[] | 是 | [] | 平台原样标签；不做归一 |
| status | enum | 是 | unknown | `serializing` / `completed` / `unknown` |
| genderChannel | enum | 是 | unknown | `male` / `female` / `unknown` |
| wordCount | integer | 否 | null | 平台给出的全书字数；缺数据时为 null，不估算 |
| publishStartYear | integer | 否 | null | 首次发布年份，供年代分层与局限说明使用 |
| synopsis | string | 否 | null | 简介，≤200 字；不占引文配额，但同样受长度约束 |
| importanceTier | enum | 是 | untiered | 人工分层：`head` / `waist` / `tail` / `untiered`；**这是人工判断，不与其他指标合成** |
| includedReason | string[] | 是 | [] | 样本入选理由，如 `["头部","代表作","反例","混用"]` |
| sourceKind | enum | 是 | manual | 元数据主要来源：`api` / `crawl` / `manual` |
| createdAt | string | 是 | 无 | ISO 日期 |
| updatedAt | string | 是 | 无 | ISO 日期 |
| notes | string | 否 | null | 自由备注，≤500 字 |

- 索引/约束：`id` 唯一；`(platformId, platformBookId)` 在 `platformBookId` 非空时唯一；`importanceTier` 与 `includedReason` 必填，避免"未说明为什么入选"
- 关系：`book` N─1 `platform`；`book` N─M `author`（经 `book_author`）；`book` 1─N `book_chapter`
- 待下线：无

两种键不互相替代：`id` 是本项目的**存储主键**（同时是文件名），`(platformId, platformBookId)` 是**外部唯一键**，用于把同一本书在 API、榜单页面、手工录入三处对齐。数据源调研文档里「ID 以 `{source}:{source_book_id}` 为主键」指的是跨源去重键，不是存储主键；两者共存，不合并。

### `author` 作者

| 字段 | 数据类型 | 是否必选 | 默认值 | 说明 |
| :--- | :------- | :------- | :----- | :--- |
| id | string | 是 | 无 | 主键，slug |
| name | string | 是 | 无 | 笔名 |
| aliases | string[] | 是 | [] | 曾用笔名、常见误写 |
| platformAuthorIds | object | 是 | {} | `{ [platformId]: string }`，各平台的作者 id |
| notes | string | 否 | null | ≤300 字 |

- 索引/约束：`id` 唯一；`name` 在项目内唯一
- 关系：`author` N─M `book`（经 `book_author`）
- 待下线：无

### `book_author` 书-作者署名

| 字段 | 数据类型 | 是否必选 | 默认值 | 说明 |
| :--- | :------- | :------- | :----- | :--- |
| bookId | string | 是 | 无 | 引用 `book.id` |
| authorId | string | 是 | 无 | 引用 `author.id` |
| role | enum | 是 | author | `author` / `coauthor` / `editor` |
| order | integer | 是 | 1 | 署名顺序，从 1 起 |

- 索引/约束：`(bookId, authorId)` 唯一；`order` 在同一 `bookId` 内唯一
- 关系：连接 `book` 与 `author`
- 待下线：无

### `platform` 平台

| 字段 | 数据类型 | 是否必选 | 默认值 | 说明 |
| :--- | :------- | :------- | :----- | :--- |
| id | string | 是 | 无 | 主键，slug；**取值必须与数据源 `source` 字符串一致**，启动时从 `/sources` 校验，不在代码中硬编码 |
| name | string | 是 | 无 | 平台中文名 |
| chargeModel | enum | 是 | unknown | `paid` / `free` / `mixed` / `unknown`；供 H3 平台分层使用 |
| metricKeys | string[] | 是 | [] | 该平台可取的指标键，来自 `/sources`，缓存一天 |
| syncedAt | string | 否 | null | `metricKeys` 最近一次同步时刻 |
| notes | string | 否 | null | ≤300 字 |

- 索引/约束：`id` 唯一
- 关系：`platform` 1─N `book`、`platform` 1─N `platform_board`
- 待下线：无

### `platform_board` 榜单类型

| 字段 | 数据类型 | 是否必选 | 默认值 | 说明 |
| :--- | :------- | :------- | :----- | :--- |
| id | string | 是 | 无 | 主键，`{platformId}-{boardKind}`，如 `qidian-monthly-ticket`；只用连字符 |
| platformId | string | 是 | 无 | 引用 `platform.id` |
| name | string | 是 | 无 | 榜单名，如「月票榜」 |
| boardKind | enum | 是 | 无 | `monthly_ticket` / `sales` / `new_book` / `read_index` / `friend` / `recommend` / `follow` / `collect` / `update` / `vip_collect` / `unknown` |
| genderChannel | enum | 是 | both | `male` / `female` / `both` |
| periodType | enum | 是 | unknown | `month` / `day` / `rolling` / `unknown`；普通榜按期号寻址，滚动榜（如按字数窗口的新书榜）无期号 |
| categoryScope | enum | 是 | all | v1 固定为 `all`，只采全部总榜 |
| sourceUrlTemplate | string | 否 | null | 该榜的历史寻址模板，如 `https://www.qidian.com/rank/yuepiao/year{YYYY}-month{MM}-/` |
| notes | string | 否 | null | ≤300 字 |

- 索引/约束：`id` 唯一；`(platformId, boardKind, genderChannel, categoryScope)` 唯一
- 关系：`platform_board` 1─N `rank_record`
- 待下线：`categoryScope` 的分类子榜取值 —— 保留字段，但 v1 不采集分类榜

### `rank_record` 排行榜记录

| 字段 | 数据类型 | 是否必选 | 默认值 | 说明 |
| :--- | :------- | :------- | :----- | :--- |
| boardId | string | 是 | 无 | 引用 `platform_board.id` |
| platformBookId | string | 是 | 无 | 平台内部书籍 id（起点为 `data-bid`）；榜单背景书未入库时也能标识是哪本书 |
| bookId | string | 否 | null | 引用 `book.id`；按 `platformBookId` 能对应上时回填，否则为 null |
| platformTitle | string | 否 | null | 采集时刻的平台书名原值，供未绑定书目的记录可读 |
| platformAuthorId | string | 是 | 无（可显式 null） | 平台内部作者 id；页面未给出时为 null |
| platformAuthorName | string | 否 | null | 采集时刻的作者名原值；`data:books` 建书目时用 |
| platformCategory | string[] | 是 | 无（可为空数组） | 采集时刻的分类路径；不跟书目分类联动 |
| platformStatus | enum | 是 | 无 | `serializing` / `completed` / `unknown`；采集时刻的连载状态 |
| periodType | enum | 是 | 无 | `day` / `month` / `unknown`；滚动榜取 `unknown` |
| periodKey | string | 否 | null | 期号：`2026-11`（月）或 `2026-11-30`（日）；滚动榜为 null |
| rank | integer | 否 | null | 名次；手工「仅上榜」记录为 null |
| rankBucket | enum | 否 | null | `top10` / `top100`；只在 `rank` 为 null 时使用 |
| metricKey | string | 否 | null | 与名次同源的指标键；起点页面因字体混淆不采，v1 恒为 null |
| metricValue | integer | 否 | null | 指标值，如月票数；同上，v1 恒为 null |
| capturedAt | string | 是 | 无 | 抓取或录入时刻，ISO 时间；唯一对所有榜单类型都成立的时序锚点 |
| sourceKind | enum | 是 | 无 | `crawl` / `api` / `manual` |
| sourceUrl | string | 否 | null | 取数页面或接口地址 |

- 索引/约束：身份键 `(boardId, periodType, periodKey, platformBookId, sourceKind)`；`capturedAt` **不是身份字段**，而是可被替换的采集时间戳（同一期重采时整组替换）；`bookId` 可为 null，但 `platformBookId` 必填；`rank` 与 `rankBucket` 至少一个非空
- 关系：`rank_record` N─1 `platform_board`；`rank_record` 0..1 ─ 1 `book`（同平台下 `rank_record.platformBookId` = `book.platformBookId`；未绑定则为空）
- 待下线：无

榜单快照里绝大多数是**未入库的书**：它们仍必须入表，因为「某期 top100 里有谁」是不可再生的历史事实（页面会漂移，重抓补不回来）。绑定关系靠 `platformBookId`，书目入库后重跑即可回填 `bookId`，不改动历史名次。

同一 `(boardId, periodType, periodKey, platformBookId)` 允许来自不同 `sourceKind` 的多条记录（如抓页面与调接口各一份），**跨源全部保留不覆盖**，读取方按 `sourceKind` 优先级（`api` > `crawl` > `manual`）选取。同一来源重采时只替换该来源的记录，不碰其他来源；变更由 git diff 承载。

`capturedAt` 在同一期的同一来源内是**一个常量**（本期本次运行的采集时刻），不是逐条取时。由此得到一条硬性幂等规则：若重采得到的记录集合除 `capturedAt` 外与既有集合逐字段相同，则沿用旧的 `capturedAt`、**不写盘**，重跑零 diff。

### `book_chapter` 章节

| 字段 | 数据类型 | 是否必选 | 默认值 | 说明 |
| :--- | :------- | :------- | :----- | :--- |
| bookId | string | 是 | 无 | 引用 `book.id` |
| index | integer | 是 | 无 | 章号，1–30 连续 |
| title | string | 是 | 无 | 标题体前 40 字（标题体 = 去掉「第X章」后的部分）；切章报告保留原始整行，两者不一致是刻意的 |
| charCount | integer | 是 | 无 | 非空白字符数（含汉字、标点、字母数字，去空白）；仅用于统计字数，**不作偏移上界** |
| charLength | integer | 是 | 无 | 文件内字符数（含空白与换行）；`fromChar` / `toChar` 的合法上界 |
| cumulativeCharCount | integer | 是 | 无 | 含本章在内的累计字符数；跨书比较的主坐标 |
| sha256 | string | 是 | 无 | 规范化内容的 SHA-256（hex） |
| fileName | string | 是 | 无 | `01.txt` 形式 |
| droppedLines | integer | 是 | 0 | 清洗时整行丢弃的数量，用于守恒校验 |

- 索引/约束：`(bookId, index)` 唯一；`index` 在同一 `bookId` 内从 1 连续递增且 ≤30
- 关系：`book_chapter` N─1 `book`；1─1 `book_chapter_metrics`
- 待下线：无

指纹口径：对落盘后的 `NN.txt` 取 SHA-256，输入为**规范化内容** —— UTF-8 编码、LF 换行、无 BOM、文件末尾保留单个换行。目的是让同一份文本在任何机器上得到同一哈希，Windows 的 CRLF 不得影响结果。

### `book_chapter_metrics` 章节派生指标

| 字段 | 数据类型 | 是否必选 | 默认值 | 说明 |
| :--- | :------- | :------- | :----- | :--- |
| bookId | string | 是 | 无 | 引用 `book.id` |
| index | integer | 是 | 无 | 章号 |
| dialogueRatio | number | 是 | 无 | 引号内字符占非空白字符的比例，0–1，保留 3 位小数 |
| paragraphCount | integer | 是 | 无 | 非空段落数 |
| avgSentenceLength | number | 是 | 无 | 平均句长（字符），保留 1 位小数 |
| sceneCount | integer | 否 | null | 场景切换估算，仅启发式，可为 null |
| endsWithHook | boolean | 是 | 无 | 末段是否以疑问、省略、悬置句式结束 |

- 索引/约束：`(bookId, index)` 唯一，且必须在 `book_chapter` 中有对应行
- 关系：`book_chapter_metrics` 1─1 `book_chapter`
- 待下线：`sceneCount` —— 启发式准确率未经验证，可能整体移除

本表全部由切章脚本自动生成，不占人工标注预算，也不写入 `observation`。

### `novel_source` 语料来源登记

| 字段 | 数据类型 | 是否必选 | 默认值 | 说明 |
| :--- | :------- | :------- | :----- | :--- |
| bookId | string | 是 | 无 | 引用 `book.id`，一书记一次 |
| acquiredFrom | string | 是 | 无 | 获取渠道的可读标识（站点、下载器、人工录入） |
| acquiredAt | string | 是 | 无 | ISO 日期 |
| rawFileName | string | 是 | 无 | 原始文件名 |
| rawSha256 | string | 是 | 无 | 原始文件字节的 SHA-256 |
| encoding | enum | 是 | 无 | `utf-8` / `gb18030` / `utf-16le`；探测结果 |
| chapterCount | integer | 是 | 无 | 全书切章得到的章数 |
| totalCharCount | integer | 是 | 无 | **全书**非空白字符总数（不是样本范围）；守恒判据的比较基准 |
| sampledChapterCount | integer | 是 | 无 | 实际落盘的样本章数（≤30） |
| sampledCharCount | integer | 是 | 无 | 样本范围内的非空白字符总数（≤100000） |
| droppedLineCount | integer | 是 | 0 | 全书清洗丢弃行数 |
| splitRuleVersion | string | 是 | 无 | 切章规则集版本标识，用于复现 |
| splitPolicy | object | 是 | 见下 | 人工介入的持久化：`{ dropLeadingLines, excludedLines[], manualBoundaries[] }` |
| notes | string | 否 | null | ≤300 字；记录异常与人工介入原因 |

- 索引/约束：`bookId` 唯一
- 关系：`novel_source` 1─1 `book`
- 待下线：无

`splitPolicy` 必须存在事实源，不能只落在 `preprocess` 目录里（后者不入库、会被清理）。否则换机或清理后人工排除清单丢失，切章结果无法复现，`sha256` 指纹就失去可验证性。后台保存排除清单时写的就是这个字段。

语料不入库，因此"这本书的文本从哪来、什么时候取的、用什么规则切的"必须留在事实源里。否则复现链断在起点。

### `book_metric` 指标

| 字段 | 数据类型 | 是否必选 | 默认值 | 说明 |
| :--- | :------- | :------- | :----- | :--- |
| id | — | — | — | 本表不使用 `id`，主键为复合键 |
| bookId | string | 是 | 无 | 引用 `book.id` |
| metricKey | string | 是 | 无 | 如 `monthly_votes` / `recommendation_votes` / `followers` / `citation_count` |
| value | number | 是 | 无 | 数值 |
| unit | string | 否 | null | 如 `vote` / `person` / `count` |
| period | enum | 是 | 无 | `month` / `all_time` / `point_in_time` |
| observedAt | string | 是 | 无 | ISO 时间；平台声明的统计截止时刻优先于抓取时刻 |
| sourceKind | enum | 是 | 无 | `api` / `crawl` / `manual` |
| sourceUrl | string | 否 | null | 来源地址 |

- 索引/约束：复合主键 `(bookId, metricKey, period, observedAt, sourceKind)`
- 关系：`book_metric` N─1 `book`
- 待下线：无

**不设单一合成分。** 榜单名次、在读人数、人工分层三者的口径不可比，加权求和会把差异掩盖成一个无法辩护的数字。多源并置、逐条标注来源，是本表的立表理由。

**字段暂定。** `metricKey` 的合法取值依赖 `/sources` 的返回，密钥可用前不锁定；`period` 的枚举也可能需要扩展。数据源调研把「完整响应字段」列为阻塞项，因此本表允许在密钥验证后调整字段名，不影响其他表。
