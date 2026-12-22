# 00 数据模型索引

## 事实源声明

**唯一事实源：`data/library/` 下的 JSON 与 Markdown 文件。**

- 无迁移脚本，无 ORM，无 DDL。表结构由 `packages/schema` 的 Zod 定义表达，校验命令为 `pnpm data:check`。
- 本文档描述的是**逻辑模型**。物理上是文件，关系约束由校验脚本承担，不由数据库承担。
- 未入库的数据（原始下载字节、清洗后工作底稿、`data/raw-novel/{slug}.meta.json` 获取/清洗/样本状态、切章产物、切章报告、派生索引、`ai-review` 工作区、`annotation-drafts` 草稿）**不属于事实源**，可随时删除重建。事实源只收录 `qualified` 且切章判据通过的书的 `novelSource`/`chapters`；不合格样本的状态留在本地 meta，不写事实源。
- SQLite 若将来引入，只能作为可重建的派生出口，不得成为第二个事实源。后台写路径只写文件，永不写派生层。

## 存储布局

| 路径 | 内容 | 入库 |
| :--- | :--- | :--- |
| `data/library/books/{bookId}.json` | 单书聚合文件，块：`book`、`authors`（署名）、`novelSource`、`chapters`、`observations`、`evidences`、`metrics` | 是 |
| `data/library/books/{bookId}.md` | 该书评述 | 是 |
| `data/library/authors.json` | 作者字典 | 是 |
| `data/library/review/*.md` | 综述页正文 | 是 |
| `data/library/dimensions.json` | 维度字典 | 是 |
| `data/library/paradigms.json` | 范式字典 | 是 |
| `data/library/motifs.json` | 情节词表 | 是 |
| `data/library/platforms.json` | 平台字典 + 榜单类型字典（`platform` 与 `platform_board`） | 是 |
| `data/library/ranks/{boardId}-{periodKey}.json` / `{boardId}-{YYYY-MM-DD}.json` | 一次榜单快照的全部记录（周期榜按期号命名；滚动/无周期榜按采集日期命名） | 是 |
| `data/raw-novel/{bookId}.source` | 原始下载/上传字节（只读，不从事实源引用） | 否 |
| `data/raw-novel/{bookId}.txt` | raw 清洗后的 UTF-8 工作底稿（保留整本，切章只用其开头连续前缀） | 否 |
| `data/raw-novel/{bookId}.meta.json` | 每次获取/清洗/切章状态（qualified/unqualified、原因、来源、清洗与切章审计） | 否 |
| `data/preprocess-novel/{bookId}/{NN}.txt` | 切章样本产物（≤30 章、≤112000 非空白字符） | 否 |
| `data/preprocess-novel/{bookId}/_report.json` | 切章报告（候选行、判据结果） | 否 |
| `.data/` | 派生索引入口、AI 评审工作区（`ai-review/`）、本地标注草稿（`annotation-drafts/`）与切分规则暂存（`split-policies/`；不入库） | 否 |

## 表清单

| # | 表 | 一行代表 | 领域文档 |
| :--- | :--- | :--- | :--- |
| 1 | `book` | 一本书 | 10-db-library |
| 2 | `author` | 一位作者（笔名） | 10-db-library |
| 3 | `book_author` | 一次署名 | 10-db-library |
| 4 | `platform` | 一个平台 | 10-db-library |
| 5 | `platform_board` | 一种榜单类型 | 10-db-library |
| 6 | `rank_record` | 一次名次观测 | 10-db-library |
| 7 | `book_chapter` | 一章 | 10-db-library |
| 8 | `book_chapter_metrics` | 一章的派生指标 | 10-db-library |
| 9 | `novel_source` | 一次语料获取 | 10-db-library |
| 10 | `book_metric` | 一本书的一个指标一个来源 | 10-db-library |
| 11 | `dimension` | 一个分析维度 | 20-db-analysis |
| 12 | `paradigm` | 一套开头范式 | 20-db-analysis |
| 13 | `motif` | 一个情节类型（两级词表项） | 20-db-analysis |
| 14 | `observation` | 一条观测判断 | 20-db-analysis |
| 15 | `evidence` | 一段可展示的引文 | 20-db-analysis |

## 全局字段约定

| 约定 | 规则 |
| :--- | :--- |
| 命名 | camelCase；表名单数 |
| 主键 | 有 `id` 的表以 `id` 为主键：`book` `author` `platform` `platform_board` `dimension` `paradigm` `motif` `observation` `evidence`；其余以复合键为主键：`book_author`、`rank_record`、`book_chapter`、`book_chapter_metrics`、`novel_source`、`book_metric` |
| id 字符集 | 仅允许 `A-Z a-z 0-9 -`，≤40 字符。**禁止** `:` `/` `\` `_` 与空格 —— 冒号在 Windows 上是非法文件名字符，下划线与本约定不一致。用作文件名的 id 必须全小写 |
| 时间 | ISO 8601 字符串（`2026-12-14` / `2026-12-14T09:30:00Z`），不用时间戳数值 |
| 缺失 | 用 `null`，不用 `undefined`，不用空字符串表示"没有" |
| 数组 | 空数组用 `[]`，不用 `null` |
| 枚举 | 字符串枚举，取值在表内列明；不接受自由字符串 |
| 位置 | 两套坐标并存：① `fromChapter`/`toChapter` + `fromChar`/`toChar`，字符偏移相对落盘后的 `NN.txt`（含空白与换行）；② `fromCumulativeChar`/`toCumulativeChar`，非空白累计字符坐标，用于跨书比较（`state∈{absent,na}` 时两套均为空） |
| 来源 | 一切来自外部的记录必须带 `sourceKind`（`api` / `crawl` / `manual`）与 `observedAt` 或 `capturedAt`；来自 DaoSearch 的书目保存其 `url` 作为归因链接（`book.sourceUrl`），展示时必须可见 |
| 冲突 | 同键多源时不覆盖，保留多条，读取方按时间或来源优先级选取 |

## 表级关系图

```
platform 1─N platform_board 1─N rank_record N─1 book
platform 1─N book
book N─M author        （经 book_author）
book 1─N book_chapter
book 1─N book_chapter_metrics   （键为 book + index）
book 1─1 novel_source
book 1─N book_metric
book 1─N observation
observation 1─N evidence
dimension 1─N observation
paradigm 1─N observation        （经 dimension=paradigmMembership 的 ref 值）
motif 1─N observation           （经 ref 值）
```

`paradigm` 与 `motif` 不通过独立的关联表挂到 `book`，而是经 `observation` 的 `ref` 类型值。这样「范式归属」与「情节类型」天然是 multi 维度，且同时获得注释、置信度与证据挂载点。

## 归属唯一

每张表只出现在一个领域文档中：书目域见 [10-db-library.md](10-db-library.md)，分析域见 [20-db-analysis.md](20-db-analysis.md)。表名与归属在此登记一次，字段明细不进本文件。

## 分期

| 分期 | 表 |
| :--- | :--- |
| v1 必须 | `book` `platform` `book_chapter` `dimension` `paradigm` `motif` `observation` `evidence` `novel_source` |
| v1 随后 | `author` `book_author` `book_metric` `book_chapter_metrics` |
| 有数据再建 | `platform_board` `rank_record` |

`paradigm` 与 `motif` 在 v1 必须：维度清单里的 `paradigmMembership`、`openingTrigger`、`openingEvent` 都是 `ref` 类型，缺这两张字典表就无法落盘。

分期原则：只做加法。先少后多没有迁移成本，先多后少要删数据。
