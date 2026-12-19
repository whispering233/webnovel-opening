# 10 数据模型 · 书目域

外部数据（平台元数据、榜单名次）与本地语料登记都在本域。分析域的观测与证据见 [20-db-analysis.md](20-db-analysis.md)。

## 表清单

### `book` 书目

| 字段 | 数据类型 | 是否必选 | 默认值 | 说明 |
| :--- | :------- | :------- | :----- | :--- |
| id | string | 是 | 无 | 主键，即 slug：小写字母 / 数字 / 连字符，≤40 字符；同时是 `books/{id}.json` 与 `books/{id}.md` 的文件名 |
| title | string | 是 | 无 | 当前书名唯一权威值；自动脚本只补空缺，不静默覆盖已有标题 |
| altTitles | string[] | 是 | [] | 别名、曾用名、简体/繁体差异写法；其他来源与 canonical 不同的书名去重后放这里 |
| platformId | string | 是 | 无 | 引用 `platform.id` |
| platformBookId | string | 是 | "" | 平台内部 id；纯手工录入的书为空字符串 |
| platformCategory | string[] | 是 | [] | 平台原样分类，如 `["玄幻","东方玄幻"]`；**不做跨平台归一** |
| platformTags | string[] | 是 | [] | 平台原样标签；不做归一 |
| status | enum | 是 | unknown | `serializing` / `completed` / `unknown` |
| genderChannel | enum | 是 | unknown | `male` / `female` / `unknown` |
| wordCount | integer | 否 | null | 平台给出的全书字数（起点/DaoSearch 口径可能差几万，按来源保留；缺数据时为 null，不估算） |
| publishStartYear | integer | 否 | null | 首次发布年份，供年代分层与局限说明使用 |
| synopsis | string | 否 | null | 简介，≤200 字；不占引文配额，但同样受长度约束 |
| importanceTier | enum | 是 | untiered | 人工分层：`head` / `waist` / `tail` / `untiered`；**这是人工判断，不与其他指标合成** |
| includedReason | string[] | 是 | [] | 样本入选理由，如 `["头部","代表作","反例","混用"]` |
| sourceKind | enum | 是 | manual | 元数据主要来源：`api` / `crawl` / `manual` |
| sourceUrl | string | 否 | null | 元数据主来源/归因链接；来自 DaoSearch 时填其书目 `url`，展示 DaoSearch 数据时必须给出；≤300 字 |
| createdAt | string | 是 | 无 | ISO 日期 |
| updatedAt | string | 是 | 无 | ISO 日期 |
| notes | string | 否 | null | 自由备注，≤500 字 |

- 索引/约束：`id` 唯一；`(platformId, platformBookId)` 在 `platformBookId` 非空时唯一；`importanceTier` 与 `includedReason` 必填，避免"未说明为什么入选"；`title` 不单独做全局唯一（同名/改名由 `altTitles` 与人工确认处理）
- 关系：`book` N─1 `platform`；`book` N─M `author`（经 `book_author`）；`book` 1─N `book_chapter`
- 待下线：无

两种键不互相替代：`id` 是本项目的**存储主键**（同时是文件名），`(platformId, platformBookId)` 是**外部唯一键**，用于把同一本书在 API、榜单页面、手工录入三处对齐。数据源调研文档里「ID 以 `{source}:{source_book_id}` 为主键」指的是跨源去重键，不是存储主键；两者共存，不合并。

`status` 映射：DaoSearch `ongoing` → `serializing`、`completed` → `completed`、其他/缺失 → `unknown`；起点页面「连载/完本」同此映射。`book.title` 冲突优先级：人工确认 > 官方平台当前书籍页 > DaoSearch `title.zh` > qishuxia > 榜单快照；榜单/历史记录的 `rank_record.platformTitle` 保留采集时原值，永不用于覆盖当前标题。不单独维护 `book_id → book_name` 映射表，`book.title` 即唯一权威当前书名。

### `author` 作者

| 字段 | 数据类型 | 是否必选 | 默认值 | 说明 |
| :--- | :------- | :------- | :----- | :--- |
| id | string | 是 | 无 | 主键，slug |
| name | string | 是 | 无 | 笔名 |
| aliases | string[] | 是 | [] | 曾用笔名、常见误写 |
| platformAuthorIds | object | 是 | {} | `{ [platformId]: string }`，各平台的作者 id |
| notes | string | 否 | null | ≤300 字 |

- 索引/约束：`id` 唯一；`name` 在项目内唯一；`platformAuthorIds` 中同一 `platformId` 的 ID 值全库唯一（不能把同一平台作者 ID 挂到两个 author）；`id` 新建时按 `{platformId}-a{platformAuthorId}` 生成（如 `qidian-a400116550`），无 ID 的人工补录另定
- 作者身份规则：起点榜单/书籍页作者链接与番茄官方书籍页 `page.authorId` 是平台作者 ID 来源；番茄 `originalAuthors[].AuthorId` 是内部 ID，不得当平台作者 ID；DaoSearch/qishuxia 只有作者名，仅用于名称核对/回填；不采作者简介、粉丝数、等级等扩展数据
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
| metricKeys | string[] | 是 | [] | 该平台可取的指标键，来自 DaoSearch `/sources`（同步到 `platforms.json`），缓存至少一天（24h）；不硬编码 |
| syncedAt | string | 否 | null | `metricKeys` 最近一次同步时刻（ISO）；展示数据来源时保留 |
| notes | string | 否 | null | ≤300 字 |

- 索引/约束：`id` 唯一
- 关系：`platform` 1─N `book`、`platform` 1─N `platform_board`
- 待下线：无

### `platform_board` 榜单类型

| 字段 | 数据类型 | 是否必选 | 默认值 | 说明 |
| :--- | :------- | :------- | :----- | :--- |
| id | string | 是 | 无 | 主键，平台内语义 slug（建议 `{platformId}-{boardKind}`，如 `qidian-monthly-ticket`）；只用小写字母、数字与连字符，1–40 字符 |
| platformId | string | 是 | 无 | 引用 `platform.id` |
| name | string | 是 | 无 | 榜单名，如「月票榜」 |
| boardKind | enum | 是 | 无 | `monthly_ticket` / `sales` / `new_book` / `read_index` / `friend` / `recommend` / `follow` / `collect` / `update` / `vip_collect` / `unknown` |
| genderChannel | enum | 是 | both | `male` / `female` / `both` |
| periodType | enum | 是 | unknown | `month` / `day` / `week` / `rolling` / `unknown`；周期榜按期号寻址（`week` 用 ISO 周 `YYYY-Www`），滚动榜与无周期榜无期号 |
| categoryScope | enum | 是 | all | v1 固定为 `all`，只采全部总榜 |
| sourceUrlTemplate | string | 否 | null | 该榜的寻址模板：`month` 用 `{YYYY}`/`{MM}`，`day` 用 `{YYYY}`/`{MM}`/`{DD}`，`week` 用 `{YYYY}`/`{WW}`；`rolling` / `unknown` 用不含日期占位符的固定 URL（如 `https://www.qidian.com/rank/yuepiao/...`）；由来源适配器按榜单 id/API 寻址的榜（如番茄 DaoSearch 总榜）可为 `null` |
| notes | string | 否 | null | ≤300 字 |

- 索引/约束：`id` 唯一；`(platformId, boardKind, genderChannel, categoryScope)` 唯一
- 关系：`platform_board` 1─N `rank_record`；`boards` 由维护者手工维护（`/sources/sync` 只更新平台名称与指标定义、保留 `boards` 不变）；综合/销售/新人新书等榜单维度仅作为选榜参考，不落 schema 字段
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
| periodType | enum | 是 | 无 | `day` / `month` / `week` / `unknown`；滚动榜与无周期榜取 `unknown` |
| periodKey | string | 否 | null | 期号：`2026-11`（月）、`2026-11-30`（日）、`2026-W51`（ISO 周，含大写 W；文件名 `{boardId}-{YYYY-Www}.json`）；滚动榜与无周期榜为 null，快照按采集日期 `YYYY-MM-DD` 落盘与展示 |
| rank | integer | 否 | null | 名次；手工「仅上榜」记录为 null |
| rankBucket | enum | 否 | null | `top10` / `top100`；只在 `rank` 为 null 时使用 |
| metricKey | string | 否 | null | 与名次同源的指标键；起点页面因字体混淆不采，v1 恒为 null |
| metricValue | integer | 否 | null | 指标值，如月票数；同上，v1 恒为 null |
| capturedAt | string | 是 | 无 | 抓取或录入时刻，ISO 时间；唯一对所有榜单类型都成立的时序锚点 |
| sourceKind | enum | 是 | 无 | `crawl` / `api` / `manual` |
| sourceUrl | string | 否 | null | 取数页面或接口地址 |

- 索引/约束：身份键为 `(boardId, periodType, periodKey, platformBookId, sourceKind)`；滚动/无周期榜以快照文件的 `snapshotDate` 代替 `periodKey`，即 `(boardId, snapshotDate, platformBookId, sourceKind)`；`capturedAt` **不是身份字段**，而是可被替换的采集时间戳（同一期重采时整组替换）；`bookId` 可为 null，但 `platformBookId` 必填；`rank` 与 `rankBucket` 二选一必填、恰好一个非空（rank 非空时 rankBucket 必须为 null）；写入时按统一自动绑定规则仅回填空 `bookId`（不覆盖非空，冲突跳过交体检）
- 关系：`rank_record` N─1 `platform_board`；`rank_record` 0..1 ─ 1 `book`（同平台下 `rank_record.platformBookId` = `book.platformBookId`；未绑定则为空）
- 待下线：无

榜单快照里绝大多数是**未入库的书**：它们仍必须入表，因为「某期 top100 里有谁」是不可再生的历史事实（页面会漂移，重抓补不回来）。绑定关系靠 `platformBookId`，书目入库后重跑即可回填 `bookId`，不改动历史名次。

同一 `(boardId, periodType, periodKey, platformBookId)` 允许来自不同 `sourceKind` 的多条记录（如抓页面与调接口各一份），**跨源全部保留不覆盖**，读取方按 `sourceKind` 优先级（`api` > `crawl` > `manual`）选取。同一来源重采时只替换该来源的记录，不碰其他来源；变更由 git diff 承载。

周度榜单：`platform_board.periodType=week` 对应 `rank_record.periodType=week`，`periodKey` 使用 ISO 周 `YYYY-Www`（如 `2026-W51`）；滚动榜与无周期榜记录 `periodType=unknown`、`periodKey=null`，快照以采集日期（Asia/Shanghai 自然日）`YYYY-MM-DD` 作为文件键（`{boardId}-{YYYY-MM-DD}.json`）。

榜单快照文件（`rankFile`）结构为 `{ boardId, periodKey, snapshotDate, records }`：周期榜 `periodKey` 非空、`snapshotDate=null`；滚动/无周期榜 `periodKey=null`、`snapshotDate=YYYY-MM-DD`；既有快照文件缺少 `snapshotDate` 字段时通过 schema 缺省归一为 `null`（零 diff 兼容，23 个既有文件不改写），新写入文件显式落盘。

`capturedAt` 在同一期的同一来源内是**一个常量**（本期本次运行的采集时刻），不是逐条取时。由此得到一条硬性幂等规则：若重采得到的记录集合除 `capturedAt` 外与既有集合逐字段相同，则沿用旧的 `capturedAt`、**不写盘**，重跑零 diff。

### `book_chapter` 章节

| 字段 | 数据类型 | 是否必选 | 默认值 | 说明 |
| :--- | :------- | :------- | :----- | :--- |
| bookId | string | 是 | 无 | 引用 `book.id` |
| index | integer | 是 | 无 | 章号，1–30 连续 |
| title | string | 是 | 无 | 标题体前 40 字（标题体 = 去掉「第X章」后的部分）；切章报告保留原始整行，两者不一致是刻意的 |
| charCount | integer | 是 | 无 | 非空白字符数（含汉字、标点、字母数字，去空白）；仅用于统计字数，**不作偏移上界** |
| charLength | integer | 是 | 无 | 文件内字符数（含空白与换行）；`fromChar` / `toChar` 的合法上界 |
| cumulativeCharCount | integer | 是 | 无 | 含本章在内的累计**非空白**字符数；跨书比较的主坐标，与 `observation.fromCumulativeChar`/`toCumulativeChar` 对齐 |
| sha256 | string | 是 | 无 | 规范化内容的 SHA-256（hex） |
| fileName | string | 是 | 无 | `01.txt` 形式 |
| droppedLines | integer | 是 | 0 | 切章阶段应用 `splitPolicy` 时整行丢弃的数量；raw 清洗阶段丢弃的行不计入章节 |

- 索引/约束：`(bookId, index)` 唯一；`index` 在同一 `bookId` 内从 1 连续递增且 ≤30
- 关系：`book_chapter` N─1 `book`；1─1 `book_chapter_metrics`
- 待下线：无

指纹口径：对落盘后的 `NN.txt` 取 SHA-256，输入为**规范化内容** —— UTF-8 编码、LF 换行、无 BOM、文件末尾保留单个换行。目的是让同一份文本在任何机器上得到同一哈希，Windows 的 CRLF 不得影响结果。

### `book_chapter_metrics` 章节派生指标

逻辑表与 `book_chapter` 一一对应；物理落盘为 `book_chapter.metrics` 对象，不单独生成文件。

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

本表由切章/派生步骤自动计算并写入事实源（不占人工标注预算，也不写入 `observation`）。`sceneCount` 为启发式估算且可为 null，待准确率验证后决定是否保留。

### `novel_source` 语料来源登记

| 字段 | 数据类型 | 是否必选 | 默认值 | 说明 |
| :--- | :------- | :------- | :----- | :--- |
| bookId | string | 是 | 无 | 引用 `book.id`，一书记一次 |
| acquiredFrom | string | 是 | 无 | 获取渠道标识：来源适配器 id（如 `qishuxia`）或 `manual`；原始下载/上传字节保存在本机 `.source` 文件，不进入事实源 |
| acquiredAt | string | 是 | 无 | ISO 日期 |
| rawFileName | string | 是 | 无 | 清洗后工作底稿文件名 `{id}.txt` |
| rawSha256 | string | 是 | 无 | 清洗后工作底稿字节的 SHA-256 |
| encoding | enum | 是 | 无 | 原始下载/上传文本的探测编码：`utf-8` / `gb18030` / `utf-16le` |
| chapterCount | integer | 是 | 无 | 参与切章的连续前缀（从第 1 章起覆盖样本）切章得到的章数 |
| totalCharCount | integer | 是 | 无 | 参与切章前缀的非空白字符总数；守恒判据的比较基准 |
| sampledChapterCount | integer | 是 | 无 | 实际落盘的样本章数（≤30；短章书满 30 章即停时可能不足 100000 字）；现行切章范围下与 `chapterCount` 一致 |
| sampledCharCount | integer | 是 | 无 | 样本范围内的非空白字符总数；合格判据 `30 章 OR ≥100000 字`，总硬上限 ≤112000（100000 + 单章超长阈值 12000）；现行切章范围下与 `totalCharCount` 一致 |
| droppedLineCount | integer | 是 | 0 | raw 清洗丢弃行数 + 切章策略丢弃行数；守恒判据只使用切章策略丢弃行数（raw 清洗丢弃的行已不在工作底稿中） |
| rawCleanRuleVersion | string | 否 | 缺省按 null | raw 清洗规则集版本标识（如 `raw-clean-v1`）；历史书目可缺省或为 null，读取方按 null 处理 |
| splitRuleVersion | string | 是 | 无 | 切章规则集版本标识，用于复现 |
| splitPolicy | object | 是 | 见下 | 人工介入的持久化：`{ dropLeadingLines, excludedLines[], manualBoundaries[] }` |
| notes | string | 否 | null | ≤300 字；记录异常与人工介入原因 |

- 索引/约束：`bookId` 唯一
- 关系：`novel_source` 1─1 `book`
- 待下线：无

`splitPolicy` 必须存在事实源，不能只落在 `preprocess` 目录里（后者不入库、会被清理）。否则换机或清理后人工排除清单丢失，切章结果无法复现，`sha256` 指纹就失去可验证性。已切章书目的排除清单写入本字段；尚未落盘事实源的规则暂存 `.data/split-policies/{bookId}.json`，下次成功切章时随本字段写入事实源。

语料不入库，因此"这本书的文本从哪来、什么时候取的、用什么规则清洗与切的"必须留在事实源里。否则复现链断在起点。切章判据只作用于从第 1 章起连续覆盖样本的前缀，样本之后的尾部保留在工作底稿中但不参与判据。

### `book_metric` 指标

| 字段 | 数据类型 | 是否必选 | 默认值 | 说明 |
| :--- | :------- | :------- | :----- | :--- |
| id | — | — | — | 本表不使用 `id`，主键为复合键 |
| bookId | string | 是 | 无 | 引用 `book.id` |
| metricKey | string | 是 | 无 | 如 `monthly_votes` / `recommendation_votes` / `followers` / `citation_count` |
| value | number | 是 | 无 | 数值 |
| unit | string | 否 | null | 如 `vote` / `person` / `count` |
| period | enum | 是 | 无 | `month` / `week` / `current` / `all_time` / `point_in_time`；`current` 表示平台当前/滚动口径，`point_in_time` 表示无周期快照（如 `score`） |
| observedAt | string | 是 | 无 | ISO 时间；DaoSearch 核心接入取 `refreshed_at`；平台声明的统计截止时刻优先于抓取时刻 |
| sourceKind | enum | 是 | 无 | `api` / `crawl` / `manual` |
| sourceUrl | string | 否 | null | 来源地址；DaoSearch 书目的 `url`（归因链接） |

- 索引/约束：复合主键 `(bookId, metricKey, period, observedAt, sourceKind)`
- 关系：`book_metric` N─1 `book`
- 待下线：无

**不设单一合成分。** 榜单名次、在读人数、人工分层三者的口径不可比，加权求和会把差异掩盖成一个无法辩护的数字。多源并置、逐条标注来源，是本表的立表理由。

**字段口径。** `metricKey` 的合法取值依赖 `/sources` 的返回（同步到 `platform.metricKeys`），不硬编码；`period` 映射：DaoSearch `month → month`、`all_time → all_time`、`week → week`、`current → current`、`null`（如番茄 `score`）`→ point_in_time`。当前 DaoSearch 接入使用 `/sources`、`/books/{source}/{id}`（含批量）与番茄总榜 `/fanqie/rankings/{board}`，不接 `/details`、评论、书单等；`book_metric` 保留来源与时间，不合成单一分数。`latest_chapter` 不采作章节进度。
