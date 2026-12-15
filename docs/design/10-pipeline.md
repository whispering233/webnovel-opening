# 10 管线

从外部数据源到可标注、可分析的数据，中间每一步都可重跑、可复现、可回归。正文红线：**只取免费章节，付费/订阅（VIP）章节永不请求、不解析、不落盘**。

## 总览

```text
[来源同步/元数据]
  DaoSearch /sources → platforms.json（平台字典 / metricKeys / syncedAt，缓存 24h）
  起点榜单页 → data/library/ranks/*.json
  DaoSearch /books/{source}/{id} + 起点官方书籍页 → 书目元数据、metrics、归因链接
        │
        ▼
data/library/books/{slug}.json · authors.json · platforms.json · ranks/*.json   ← 唯一事实源（入库）
        │
[正文获取（不入库）]
  起点：官方免费卷内、逐章连续的免费正文章（真实无头浏览器）
  非起点：qishuxia 适配器（真实无头浏览器）；人工 --from 导入兜底
        → data/raw-novel/{slug}.txt（连续免费正文章摘录，尽量覆盖以留切章余量）
        → data/raw-novel/{slug}.meta.json（qualified / unqualified 状态与审计）
        │
[切章与派生]
  gb18030/UTF-8 探测 → 归一化 → 清洗 → 标题候选 → 校对策略
  → 整份 raw 切章与守恒 → 样本截取（30 章 OR ≥100000 字，硬上限 112000）→ 指纹
  → book_chapter_metrics 派生指标（对话占比/段落数/平均句长/章末钩子等）
        → data/preprocess-novel/{slug}/01..30.txt + _report.json（不入库）
        → book.novelSource + chapters(+metrics) 写回事实源（仅合格样本）
        │
[标注]
  人工双栏工作台 + 外部 agent CLI 草稿导入（项目不内置 LLM）
  → observation（含累计字数坐标）+ evidence（引文 + 文件偏移 + 章节 sha256）
        │
[分析与发布]
  H1/H2/H3 构建期从事实源计算；data:check --strict 本地复核语料相关约束
  → apps/web 静态产物（不读语料、不含原文）
```

## 1 编码探测

顺序固定，不依赖第三方检测库的猜测：

1. BOM 嗅探（UTF-8 / UTF-16LE）
2. `TextDecoder('utf-8', { fatal: true })` 试探 —— 抛错即非 UTF-8
3. `gb18030` 兜底

WHATWG Encoding 规定 GBK 的 decoder 就是 GB18030 的 decoder，因此解 GBK 文件直接用 `gb18030` 即可，并能顺带解 4 字节区。qishuxia 页面与 TXT 已实测为 GBK（尽管 TXT 响应头误写 `charset=UTF-8`），可由此链处理。`chardet` 一类库只作日志参考，不作判定依据；不要按 chunk 检测，多字节字符被切断会产生乱码。

## 2 归一化

- 换行统一为 `\n`（`\r\n`、`\r`、`\u2028` 全部归一）
- Unicode NFC
- 删除 `U+FEFF`（尤其行首残留 —— 它会让 `^第` 全部匹配失败，整本切出 0 章）
- 删除零宽字符 `U+200B` / `U+200C` / `U+200D`
- 段首全角空格 `U+3000`、`U+00A0` 统一处理
- 从浏览器 DOM 提取的正文先转纯文本（段落以换行分隔），去掉站点导航/广告容器；保留原始章节标题用于候选标题识别

## 3 清洗

两级，不可混用：

| 级别 | 适用 | 做法 |
| :--- | :--- | :--- |
| 整行删除 | 导航、网址、广告整行、求票、请假条 | 整行丢弃并计数到 `droppedLines` |
| 行内替换 | 固定话术（「本章未完，请点击下一页继续阅读」「天才一秒记住本站地址」等） | 定点替换为空 |

**禁止宽匹配跨行清洗。** `本章未完.+?继续阅读` 在 DOTALL 下会吃掉正文；宽匹配「请记住本书首发域名」可能误删整段。

qishuxia 正文存在站内广告注入（如句尾插入其他书名），清洗规则只做定点、可审计的短串替换，不做会伤及正文的宽匹配。起点免费章节正文来自页面状态中的 HTML 段落，转纯文本后进入同一清洗管线。

## 4 标题候选竞争

不依赖单一正则，而是多套候选规则并行打分，选结构最合理的一条：

- 数字覆盖分两处同步：正则字符类与解析表
  - 正则：`零〇一二三四五六七八九十百千万两` + 大写 `壹贰叁肆伍陆柒捌玖拾佰仟` + `廿卅` + 常见错字 `干`
  - 解析：`廿`/`卅` 按乘数处理（等价于「二十」/「三十」，即 `廿三` → 23、`卅五` → 35），`干` 作为 `千` 的错字参与同一次归一化。只改正则不改解析，这些标题的 `numberValue` 会变成 null，序号单调率与目录的严格 +1 序列都会在此断开
- 标题行限定：行级匹配；长度按**标题体**（去掉「第X章」后的部分）计，上限 40 字，整行不限
- 标题体 41–60 字：仍进候选并接受，置信度 0.35，报告中标 `long-title`；超过 60 字不进候选。上限量的是标题体，不是整行 —— 中英双语标题的标题体常在 40 字内，硬拒整行会把整章并进上一章
- 卷/章两级分开匹配，同行同现时卷优先；卷标题不产生章节，只作为卷边界锚点记录；带句末标点（`。！？；，` 等）的正文句子不按卷标题匹配
- 评分维度：标题数量、最长块长度、空行率、序号一致性

**目录块全篇扫描。** 目录不止出现在卷首：多卷合订本每卷都带一份。识别不依赖「全局序号单调」——合订本每卷章号从 1 重启，全局严格 +1 的序列只能覆盖其中一卷。做法是扫全篇收集**所有**满足下列条件的极大连续段：

| 条件 | 说明 |
| :--- | :--- |
| 行距 | 相邻候选行距 ≤2 |
| 序号 | 段内严格 +1（可从任意值起，不要求从 1 开） |
| 块长 | 连续候选数 ≥6 |
| 内容 | 每个候选到下一个候选之间的非空白字符数低于阈值（近空） |

满足即整段标 `toc` 并排除。「近空」的阈值是 `split.tocBodyMaxChars`（默认 20 个非空白字符）：真章节的正文远超这个量级，目录条目之间只有标题行与空行。**同号重复不算目录** —— 同一标题在正文重复出现是源文件重复贴标题，不是目录。卷锚点只用于报告卷边界，**不是**目录识别的必要条件（合订本可能根本没有「第X卷」行）。

**卷边界判定（只报告，不拆卷）。** 满足任一即记一条边界，报告给出边界行号、触发信号与「疑似 N 卷」（= 边界数 + 1）：

| 信号 | 条件 | 置信 |
| :--- | :--- | :--- |
| 卷标题 | 出现 `第X卷` / `卷N` 行，且其后 5 行内出现章标题 | 高 |
| 章号重置 | 已接受章节的序号回落到不大于前一个起点（新一段从 1 重新计数） | 高 |
| 特殊标题重复 | `楔子` / `序章` / `尾声` 在同一文件中出现 ≥2 次 | 低（仅作佐证） |

边界不产生章节、不重置 `index`、不改 `bookId`；它只出现在 `_report.json` 与命令输出里。

**局部降级，绝不全局否决。** 超长块重扫或按段落兜底；不允许出现「任一块超过阈值就丢弃整本结果」这类实现 —— 漏一个中文数字写法就会毁掉全书目录。

## 5 校对与规则落盘

人工介入只允许两种形态，都落在**规则与排除清单**上，不产生一次性手工结果：

| 形态 | 说明 |
| :--- | :--- |
| 排除清单 | 候选标题表里勾掉的行使之永不成为标题。落在 `novel_source.splitPolicy.excludedLines`，入库 |
| 丢弃前 N 行 | 处理卷首目录页。落在 `novel_source.splitPolicy.dropLeadingLines`，入库 |
| 手动边界 | 结构性无章节号时的兜底。落在 `novel_source.splitPolicy.manualBoundaries`，入库 |

结构性歧义（全书无章节号）走最小的兜底入口：一个纯文本输入框，粘贴「章号:起始行:结束行」清单。

当前切章脚本已消费 `dropLeadingLines` 与 `excludedLines`（行号由 1 开始，与编辑器行号一致）；`manualBoundaries` 尚未消费，非空时报告会给出 warning，不静默忽略。被策略排除的行计入「丢弃字数」，因此仍参与守恒等式。

不提供「手工合并/拆分」类操作。手工修复在下次重跑时消失，除非把它持久化成规则 —— 那就退化成了排除清单。

## 6 判据

可直接写进测试的断言，任一失败即视为切章不合格：

| 判据 | 阈值 |
| :--- | :--- |
| 序号单调递增率 | ≥95%（无编号标题时记 `na`） |
| 每章非空白字符中位数 | 1500–10000 |
| P10 | ≥800 |
| P90 | ≤12000 |
| 短章 | `<300` 字章占比 ≤5%，且每个短章标题均须命中 `感言\|请假\|公告\|求票` |
| 超长章 | `>12000` 字章数为 0 |
| 归一化标题重复次数 | ≤2（卷首目录 + 正文各一次） |
| 整份 raw 守恒 | `Σ章节字数 + 丢弃字数 + 行内删除字数` 对比 raw 非空白字数，±0.5% |
| 章末残留 | 末 200 字内不得出现「本章未完」「下一章」 |
| 样本合格判据 | `样本章数 === 30 \|\| 样本非空白字符数 >= 100000`（OR） |
| 样本总上限 | 样本非空白字符数 ≤ `112000`（= 100000 + 单章超长阈值 12000） |

判据口径全部以**非空白字符数**计（汉字、标点、字母数字，去空白），与网文平台的日更口径一致。

**采样算法**：按章顺序累加，加入下一章后若满足「满 30 章」或「累计 ≥100000 字」即停止；最后一个跨线章节完整保留。若 30 章先到（短章书），样本可少于 100000 字；若 100000 字先到（长章书），样本可少于 30 章；两者均为合格样本。样本不得超出 112000 字，单章仍受 12000 字超长判据约束。

**守恒判据只在整份 raw 尺度成立。** 切章先对整份 raw 切章，再截取样本落盘：若用样本章字数去比 raw 字数，任何超过 30 章的书都会恒定失败。书字数、章数分布、重复标题数这些判据同样在整份 raw 上算，报告里同时给出 raw 值与样本值。

**守恒等式不能包含「章节区间外的字符」。** 若把区间外字符也计入等式左边，等式对任何输入都恒成立，判据就抓不到最需要抓的失败：卷首若干章被误判为目录而整段吞掉。区间外字符单独报为 `chars.unassignedNonWhitespace`：`>0` 一律 warning；超过 `split.unassignedTolerance`（默认 0.5%）时额外列出区间外的候选行（行号与内容），由人工用 `splitPolicy.dropLeadingLines` / `excludedLines` 排除（前言、设定注属此类）。这个阈值**独立于守恒容差** —— 两者量的是不同东西，只是默认值相同。它不参与守恒等式，也不单列为判据，否则任何自带前言的文件都会恒失败。

`data:split` 失败时不写样本、不回写事实源；但抓取/切章状态要写入本地 `data/raw-novel/{slug}.meta.json`，标记 `unqualified` 与原因。重新抓取/导入入口可重复执行；仅当样本合格且全部判据通过才标记 `qualified` 并写入切章事实字段（`novelSource`/`chapters`）。

## 7 指纹与派生指标

- 指纹：对落盘后的 `NN.txt` 取 SHA-256，输入为规范化内容（UTF-8、LF、无 BOM、末尾单个换行）
- 派生指标（`book_chapter.metrics`，切章/派生步骤自动计算并写入事实源）：
  - `dialogueRatio`：引号内字符占非空白字符比例（0–1，保留 3 位小数）
  - `paragraphCount`：非空段落数
  - `avgSentenceLength`：平均句长（保留 1 位小数）
  - `endsWithHook`：末段是否以疑问、省略、悬置句式结束
  - `sceneCount`：场景切换估算，启发式，可为 `null`（准确率未验证，待定/可能移除）
- 派生指标全部自动生成，不占人工标注预算
- 句/词切分优先使用 Node 内置 `Intl.Segmenter('zh-CN', ...)`；不引入额外分词依赖，除非后续验证需要
- 派生指标与指纹一起受版本/规则标识约束；重跑同一输入应得到同一结果

累计字数是跨书比较的主坐标：`cumulativeCharCount` 让「第 3 章末」这类表述可以折算成「累计第 N 字」，从而排除章长差异（单章 2000–6000 字，三章对应的文本量相差可达三倍）。

## 8 来源同步与元数据

### 8.1 DaoSearch 核心接入

- `GET /sources`（1 点，9 小时刷新）：同步 11 个平台、`metricKeys`、排序/筛选档位；本地缓存至少 24 小时（`collect.sourcesCacheTtlHours`）；写入 `data/library/platforms.json` 的 `platforms[].metricKeys` 与 `syncedAt`；平台 id 必须来自 `/sources`，不得写死。
- `GET /books/{source}/{source_book_id}`（1 点，6 小时）：补全书目元数据与 `book_metric`；批量 `GET /books?ids=...`（最多 50 本，按本计点）。
- 字段映射（详见 `docs/db/10-db-library.md`）：
  - `title.zh` → `book.title`（冲突优先级见 §9）；`author.zh` → 作者名候选；`genre/subgenre` → `platformCategory`；`tags[].zh` → `platformTags`；`synopsis_zh` → `synopsis`；`released.date` → `publishStartYear`；`word_count` → `wordCount`；`facets` 中 `audience` → `genderChannel`；`status`：`ongoing → serializing`、`completed → completed`、其余 `unknown`；
  - `metrics[]` → `book_metric`：保留 `key/value/period`，`observedAt` 取 `refreshed_at`，`sourceKind = api`，`sourceUrl` 取 DaoSearch 书的 `url`；period 映射见 `docs/db/10-db-library.md`；
  - 保存 DaoSearch 归因链接（每本书的 `url`）到书目（`book.sourceUrl`）；展示 DaoSearch 数据处必须可见链接（后台榜单页数据来自榜单采集，不展示归因链接；链接保留在书目编辑页等使用 DaoSearch 数据的位置）；
  - 不采 `latest_chapter` 作为章节进度（实测存在质量问题）；不接 `rank-history`、`/history`、`/details`、评论、书单（后续扩展）；
  - `chapter_count` 等无落点字段不强行入库（YAGNI）；`availability.state` 仅记录到来源状态/备注或导入元数据。
- 起点页面作为交叉校验与缺失兜底；冲突不覆盖，保留时间戳/原值；指标多源并置（`book_metric` 可按复合键保留多条来源）。
- 请求头：`Authorization: Bearer <DAO_SEARCH_API_KEY>` + 工具名 `User-Agent`；`/limits/me` 免费检查额度；遵守 60 次/分、账号日额度与 8 并发；使用 ETag；密钥不进仓库/URL/公共页面。

### 8.2 起点榜单页面采集

两源分工，写同一张 `rank_record`：

| 要什么 | 来源 | 形态 | 状态 |
| :--- | :--- | :--- | :--- |
| 历史月榜 top100 | 起点榜单页面 `year{YYYY}-month{MM}-` | 按榜抓，`sourceKind=crawl` | 已实现 |
| 名次逐日历史（≥ 2026-10-15） | DaoSearch `/rank-history` | 按书抓，`sourceKind=api` | 延后，不在当前接入范围 |
| 书目元数据 | DaoSearch `/books/{source}/{id}` + 起点官方书籍页 | 按书抓，`sourceKind=api/crawl` | 已接入 |
| 零散「曾上榜」 | 人工录入 | `sourceKind=manual` | 保留 |

触发方式为**手动单次**，不做定时任务：两个数据源都保留历史，不存在「不持续采集就会丢」的数据，而自动 commit 会污染事实源的 diff 质量。

历史月榜回填按批离线执行（后台不提供区间入口）：

- 当前已回填 `2025-01..2026-11`（23 期，top100），`2026-11` 已做同轮重抓零 diff 验证；
- 后续向 `2020-06` 逐段扩展仍按批次离线执行；每批不超过 `maxPeriodsPerRun`（12 期）；只回填已结束月份，当前月数据仍在滚动，不作为历史事实归档；
- 零 diff 验证以同轮连续两次采集为准（首抓后立即重抓）；跨日重抓可能因页面字段（分类/状态）漂移产生合法 diff；
- 字段口径不变：`rank_record.platformTitle` / `platformAuthorName` / `platformCategory` / `platformStatus` 为采集时刻原值，只有名次按历史事实使用。

#### 8.2.1 起点页面必须经真实浏览器

起点对非浏览器请求返回 `202` 与约 200 字节挑战页（`probe.js`），实测榜单、书籍、目录、章节页均如此；`robots.txt` 同样被挡住。因此采集只能经真实浏览器，且**不做**：伪造 UA 硬闯、解析挑战脚本、维护 cookie 池、引入 Playwright。浏览器可执行文件路径来自 `collect.browserPath`（环境变量 `COLLECT_BROWSER_PATH` 优先），找不到时报错并给出候选路径，不自动下载浏览器。浏览器进程的 stdout/stderr 必须按完整 UTF-8 字节流解码，不得逐个 chunk 独立转字符串，避免多字节字符被管道分块切断后产生 `U+FFFD`。

#### 8.2.2 榜单解析口径

| 项 | 实测值 |
| :--- | :--- |
| 条目容器 | `<li data-rid="{页内行号}">`，行号每页从 1 重新计数 |
| 名次 | 条目内 `rank-tag` 的文本（第 2 页实测 21–25）；`data-rid` **不是**名次 |
| 平台书籍 id | 条目内 `data-bid` |
| 书名 | 条目内 `<h2>` 首个链接文本 |
| 作者 | `p.author` 内 `a.name`，其 `href` 含平台作者 id（`/author/400116550/`） |
| 分类 / 状态 | 分类链接文本；「连载」/「完本」 |
| 简介/最新章节/更新时间 | `p.intro`；`p.update`（当前解析器提取了更新时间但 rank schema 未落盘；是否扩字段另定） |
| 每页条数 | 20 |
| 分页 | `year{YYYY}-month{MM}-page{N}/`，`--top` 上限 500 |
| 月票数 | **字体混淆**：每次请求随机，本项目不采；`metricKey/metricValue` 恒为 null |

**URL 形态**：第 1 页用不带 page 后缀的模板，第 2 页起用 `year{YYYY}-month{MM}-page{N}/`；`-page1/` 从未实测，不得假定等价。

**期号自证**：页面 `<title>` 必须含期望「{YYYY}年{MM}月」。不匹配即终止。

**解析完整性校验**：首页 0 条视为结构变化整期失败；后续页 0 条记警告停止；页内 `data-rid` 必须为 `1…n` 连续；`rank-tag` 必须等于 `(page-1)*20 + 行号`；末页不足 20 条正常；宁可失败，不写半份快照。

#### 8.2.3 落盘、幂等与失败

一期一个文件：`data/library/ranks/{boardId}-{periodKey}.json`，整体校验 schema 后原子写入。

- **同源替换**：重采只替换 `sourceKind=crawl` 记录；`capturedAt` 按**期级常量**；同一期重跑若除 `capturedAt` 外逐字段相同，沿用旧值、不写盘（零 diff）。
- **收缩保护**：新集合真子集、名次缺号、同排名换人 → 拒绝并退出码 1，需显式 `--force-shrink`；不提供泛化 `--force`。后台单期采集同样默认拒绝，页内展示差异后由用户显式二次确认，等价本次 `force-shrink`，不保存常驻开关。
- **bookId 回填与重抓保留**：入库/合并前先回填 incoming 的 `bookId`：优先沿用 existing 中同源同 `(boardId, periodType, periodKey, platformBookId)` 记录的既有非空 `bookId`，否则按 `(platformId, platformBookId)` 查 `data/library/books/` 中已有书目，命中写其 id，否则为 `null`；回填在零 diff 比较**之前**完成，重抓不得把既有 `bookId` 覆盖为 `null`；回填不改动名次等其他字段。`data:check` 对「应绑未绑」警告。
- **字段比较**：幂等判定须比较除 `capturedAt` 外的全部字段（含 `platformAuthorId` / `platformAuthorName` / `platformCategory` / `platformStatus`），避免字段漂移被误判为无变化。
- **失败策略**：单页失败重试 1 次，仍失败则该期失败；区间采集停止后续期；已完成的期保留。
- **限速**：默认 20 次/分（3 秒一笔）。
- **bookId 与书名**：不维护单独 `book_id → book_name` 映射表；`book.title` 是当前书名权威值，`book.altTitles` 收别名/曾用名，`rank_record.platformTitle` 保留采集时原值。

### 8.3 由榜单快照生成书目草稿

`pnpm data:books --from-rank <书名>` 在已采快照中按书名精确匹配，后台从榜单行生成按 `(platformId, platformBookId)` 精确匹配；两者都取最新一期记录，生成书目与作者草稿；不覆盖已有书目（同 slug 文件或已有同 `(platformId, platformBookId)` 书目均视为已存在）。

- 字段来源：`book.title`、`platformId`、`platformBookId`、`platformCategory`、`status` 取自快照；`platformTags`/`wordCount`/`publishStartYear`/`synopsis`/`sourceUrl` 后续由 DaoSearch/官方页补齐；`importanceTier=untiered`；`includedReason=["由榜单快照生成，待确认"]`；`notes` 标注待人工确认；作者按 §9 规则匹配。
- `slug`：CLI 的 `--slug` 必填；后台生成默认 `{platformId}-{platformBookId}`，可逐行修改，须满足 `fileId`（小写字母/数字/连字符，1–40）；不自动音译书名。
- 批量生成：逐本独立校验与写入，单本失败不影响其他本，逐行返回结果；不做批事务。
- 生成后回填：所有期、所有来源中同 `(platformId, platformBookId)` 榜单记录的 `bookId` 写为新书目 id，名次等其他字段不改。
- `data:check` 约束：`authors.json` 内 `name` 唯一；`platformAuthorIds` 值反转后全库唯一；悬空 authorId/bookId 报错。
- 选期与选源：先按 `periodKey` 最大值（非 `capturedAt`），同期的按 `sourceKind` 优先级（`api > crawl > manual`）去重；CLI 按书名匹配（命中 0 条或多条不同 `platformBookId` 报错退出，不猜）；后台按 `(platformId, platformBookId)` 直接定位。
- 生成结果先通过 `bookFileSchema` 与 `authorsFileSchema`，两个文件要么都写、要么都不写。

## 9 标题与作者归属

### 9.1 `book.title` 与别名

- 不单独维护 `book_id → book_name` 映射表；当前书名的权威字段是 `book.title`，`book.altTitles` 存别名、曾用名、简繁差异。
- 冲突优先级：
  1. 人工确认的 `book.title`（自动脚本只补空缺，**不静默覆盖**已有标题）；
  2. 官方平台当前书籍页中文标题（起点/番茄官方页）；
  3. DaoSearch `title.zh`；
  4. qishuxia 标题（仅匹配/第三方来源记录）；
  5. 榜单快照 `platformTitle`（历史原值，永不用于覆盖当前标题）。
- 其他来源出现且不等于 canonical 的书名，去重后写入 `book.altTitles`；无法自动判定的冲突记录待确认（本地抓取/补全报告或 book notes），不猜。
- 版本/扫描器解析 `bookId` 时直接读 `book.title`；未绑定 `bookId` 的榜单记录显示 `platformTitle` 快照原值；绑定后 `platformTitle` 仍保留不改写。

### 9.2 作者信息来源

| 来源 | 作者名 | 平台作者 ID | 说明 |
| :--- | :--- | :--- | :--- |
| 起点榜单页 | ✅ | ✅ `/author/{id}/` | `platformAuthorId` 已落盘 |
| 起点官方书籍页 | ✅ `og:novel:author`、JSON-LD、页面 | ✅ `/author/{id}/` | 下载时复用它 |
| 番茄官方书籍页 | ✅ `page.author` / JSON-LD | ✅ `page.authorId`（JSON-LD `/author-page/{id}`）；内部 `originalAuthors` ID 不用 | 只读元数据，不访问锁定章节 |
| DaoSearch `/books` | ✅ `author.zh/en` | ❌ | 仅名称核对/补全；`details.author_card` 也无平台作者 ID 且不接入 |
| qishuxia | ✅ 作者名 | ❌ | 仅名称匹配/交叉核对，不作身份主键 |
| 人工录入 | ✅ | 可选 | 无 ID/冲突兜底 |

### 9.3 作者匹配规则

写入 `data/library/authors.json`，书目通过 `authors[]`（`book_author`，`role/order`）引用：

1. 已有作者 `platformAuthorIds[platformId] === 平台作者 ID` → 直接使用；若同名冲突/不同名 → 报错并由人工确认，不覆盖；
2. 否则已有作者 `name` 精确匹配且缺少此平台 ID → 回填 `platformAuthorIds`；若已有不同 ID → 冲突报错；
3. 否则平台作者 ID 存在 → 新建 `{platformId}-a{platformAuthorId}`；
4. 无平台作者 ID 且无法精确匹配 → 不自动新建，要求人工补录或先补抓官方书籍页元数据。

补充：`name` 全库唯一、`platformAuthorIds` 同一平台 ID 只能归属一个 author；别名/曾用名进 `aliases`；同一平台 ID 名称变化需人工确认；多作者按平台页面实际写入多条 `book_author`，不臆造；仅使用身份字段（id/name/aliases/platformAuthorIds/notes），不采集作者简介/粉丝/等级等。

## 10 正文下载

### 10.1 红线与范围

- **起点样本**：只接受起点官方**免费卷**内、从第 1 章开始**逐章连续**的免费正文章；公告、感言、欢迎收藏、请假、总结等非正文条目**不进入下载范围**，也不计入 30 章；一旦遇到付费/订阅章节、免费卷结束或正文章号断档立即停止；不跳卷、不跳章、不补抓 VIP 卷中的免费条目。
- **VIP 红线**：付费/订阅章节永不请求（不发 HTTP 请求）、不解析、不落盘、不留临时 HTML；浏览器临时 profile 用后清理；异常响应（锁定/付费/无正文）直接丢弃只记原因。
- **raw 范围**：起点 raw 从第 1 章起尽可能下载免费卷内全部连续免费正文章，为清洗/短章/公告排除留切章余量；不对起点 raw 固定截断 30 章。qishuxia raw 按书籍页目录逐章抓取连续正文章，达到 30 章或 ≥100000 非空白字符即停（不下载整本，详见 §10.3）。若实际连续免费正文章只有 N 章：N < 30 但累计非空白字符 ≥100000 仍属合格（OR 判据）；**只有 N < 30 且累计 <100000** 才标记不足/不合格；任何情况都不越过免费卷/付费边界，不触碰 VIP。
- **切章样本**：仍按 §6 截取（最多 30 章、`30 章 OR ≥100000 字`、总上限 112000）；raw 可多于样本。
- **非起点样本**：番茄官方匿名网页实测仅前 10 章解锁（`isChapterLock:false`，第 11 章起 true），不登录、不绕过；非起点样本以 **qishuxia 适配器**抓取为主，找不到/不足/质量不合格时人工 `--from` 导入兜底；来源差异写入状态与文档。
- **不集成 so-novel/外部下载器**：仅参考其规则化/清洗思路；不复制 AGPL 代码/规则，不引入其遥测与随机 UA/cf-bypass。

### 10.2 起点免费章节判定与提取

- 通过真实无头浏览器访问书籍页/目录页；不从猜测的 URL 构造章节请求。
- 目录页卷头标记 `免费` / `VIP`；逐章条目有锁图标（`<em class="iconfont ...">`）。**必须按逐章锁图标判断**，不能只看卷头（VIP 卷内可能混有未锁定条目；本项目范围更严格：只有免费卷内的无锁条目可选）。
- 只取免费卷内、从第 1 章起逐章连续、且无锁标记的正文章；公告/感言按固定可审查规则排除（标题/内容特征，跳过项记录在 meta）；遇付费标记/章号断档/卷尾停止。
- 实测示例：`神宠供应商` 第一卷 68 章免费、第二卷 250 章 VIP；`请勿高考时渡劫` 免费卷含「欢迎收藏」30 字与「上架感言加月票抽奖」875 字；`诡秘之主` 免费卷含「上架感言」，VIP 卷内有未锁定条目（仍不跨越免费卷边界）。
- 章节页正文从页面状态（`chapterInfo.content`）与渲染 DOM 提取；请求前检查白名单、请求后检查正文非空且无锁定/付费标记；失败重试 1 次后停止该来源尝试。
- 页面限速默认 20 次/分（3 秒一笔）；手动单次运行；不做验证码/挑战绕过。

### 10.3 qishuxia 适配器与人工兜底

- 只经真实无头浏览器访问；搜索表单间隔 ≥30 秒（实测）；页面/章节请求按保守限速；推荐直接接受用户提供的 qishuxia 书籍页 URL（`--url`）避免反复搜索。
- qishuxia 页面与 TXT 实际为 GBK（TXT 响应头 charset 误标 UTF-8）；正文从 `#content` 提取或整本 TXT 解码，但**优先按书籍页目录逐章取所需连续章节**，不下载整本：整本 TXT 会超出样本范围并可能包含官方付费内容，违反只取连续免费章节与不落盘付费内容的红线。书籍页目录优先解析 `#section-list`（正文目录、章节升序，排除「开始阅读」按钮与「最新章节」区块）；旧结构再回退到「正文」标题后的锚点。
- 已知质量风险：转载滞后、分类错标、正文广告注入、缺章；清洗后仍不合格则 `unqualified`，可人工导入替换。
- 人工 `--from <file>`：文本同样只放连续章节（建议前 30+ 章），进入同一编码检测/切章/状态流程；来源记为 manual。

### 10.4 raw 结构与下载状态

`data/raw-novel/{slug}.txt` 保存“连续免费正文章摘录”（不入库）：

- 由下载器按章节顺序拼接：章节标题行 + 正文段落；使用平台章节标题，保留原有章号格式（中文/阿拉伯数字）供切章候选识别；
- 下载阶段不丢正文；广告/非正文排除/行内替换在构建 raw 前或切章清洗阶段完成，过滤项记录可追溯；
- 编码保持原始字节或统一 UTF-8 均可，但必须记录实际编码并让 `data:split` 可探测/复现（qishuxia GBK 文本可原样保存由 gb18030 分支解码）。

`data/raw-novel/{slug}.meta.json`（不入库，随 raw 清理）：

```json
{
  "bookId": "cong-gu-huo-niao",
  "source": "qidian | qishuxia | manual",
  "sourceUrl": "https://...",
  "fetchedAt": "2026-12-15T00:00:00Z",
  "rawSha256": "...",
  "rawFileName": "cong-gu-huo-niao.txt",
  "range": {
    "freeVolume": "第一卷 ...",
    "startedAt": "第1章 ...",
    "stoppedAt": "付费章节 / 卷尾 / 章号断档",
    "downloadedChapters": 68,
    "downloadedCharCount": 180000,
    "excludedNotices": ["欢迎收藏", "上架感言"],
    "skippedChapters": []
  },
  "status": "qualified | unqualified",
  "reason": "样本合格或失败原因（不足 30 章且不足 100000 字 / 切章判据失败 / 下载失败等）",
  "attempts": [
    {
      "at": "2026-12-15T00:00:00Z",
      "action": "download | import | split",
      "source": "qidian | qishuxia | manual",
      "outcome": "success | failed",
      "status": "qualified | unqualified",
      "reason": "本次尝试的结果/原因"
    }
  ]
}
```

- 每次抓取/切章尝试追加到 `attempts`（元素固定六字段：`at`/`action`/`source`/`outcome`/`status`/`reason`），当前状态以顶层 `status/reason` 为准；
- 只有 `qualified` 且切章判据通过的书写入**切章相关事实字段**：`novelSource`、`chapters`（含派生 metrics，写入对应书目文件）；`book`/`author` 元数据可先由榜单或 DaoSearch 入库为书目草稿（此时没有 `novelSource`/`chapters` 块）。`unqualified` 不写 `novelSource`/`chapters`（也不写样本），但状态与原因保留在本地 meta，供后台展示和重新抓取；
- 重新抓取入口：CLI 可重复执行 `data:download` / `data:split`（或后台等价按钮/API）；成功才原子替换 raw 与 meta，失败不覆盖上一版可用 raw；
- 切章判据失败时 `_report.json` 照常落盘供诊断；raw 与 meta 不被删除。

### 10.5 采集命令形态

```bash
# DaoSearch 来源同步与元数据
pnpm data:sources
pnpm data:enrich --book <slug>

# 正文下载
pnpm data:download --book <slug> --source qidian --url <bookUrl>
pnpm data:download --book <slug> --source qishuxia --url <bookUrl>
pnpm data:download --book <slug> --from <local.txt>

# 榜单、书目、切章与草稿
pnpm data:ranks --board qidian-monthly-ticket --period 2026-11 --top 100
pnpm data:books --from-rank "书名" --slug <slug>
pnpm data:split --book <slug>
pnpm data:annotate:import --book <slug> --file <draft.json>
```

- 以上命令均已实现；不提供跳过免费/付费红线的 `--force` 类开关；
- 重新抓取是同一命令的平常重跑，不是第二套入口；后台/agent 走等价 API/CLI。

## 11 标注

### 11.1 数据模型与坐标

- 标注写入事实源书目的 `observations` / `evidences`（schema 见 `docs/db/20-db-analysis.md`）；一张表一条观测 = 书 × 维度 × 区间 × 判定；证据存自包含引文 + 定位坐标 + `chapterSha256`。
- **两套位置坐标**：
  - `fromChar` / `toChar`：相对落盘 `NN.txt` 的字符偏移，用于引文定位与校验（保持原定义不变）；
  - `fromCumulativeChar` / `toCumulativeChar`（新增）：样本内非空白累计字符坐标，用于跨书比较与 H1/H2；由标注保存或草稿导入时结合本机章节正文计算；`state=absent|na` 时为空；单点观测只填 `from*`，区间才填 `to*`；
- `state` 四态不可混淆：没有观测行 = 未评估；`assessed` 有值；`absent` 评估过但未出现；`na` 不适用；
- 引文硬约束：单条 ≤100 字；单本累计 ≤3000 字且 ≤正文 3%；`sourceRef` 不可为空；引文只存在于 `evidence`，Markdown 只能通过 `{{obs:...}}` 引用。

### 11.2 人工工作台与 agent CLI 草稿

- **项目不内置 LLM 调用**、不配置模型 API key；不引入 Label Studio/Argilla/doccano 等外部服务作为事实源；
- 人工双栏工作台（`apps/admin`，已实现）：
  - 左侧只读本机 `data/preprocess-novel/{slug}/NN.txt`，支持选中文本；
  - 右侧按 18 个维度分组表单；选中即填入 `fromChapter`/`fromChar` 并生成 `evidence`，同时计算 `fromCumulativeChar`；
  - 支持单值/多值维度、四态、置信度、备注、引文预览与删除；
  - 保存走原子写入 + schema/引文/偏移校验；写后由 `data:check --strict` 本地复核；
  - 设计稿补充（当前未实现）：标注页宽屏模式内容区 1600px，不引入侧栏；当前保持 1280px 双栏。
- **外部草稿导入（agent CLI 等，已实现）**：
  - `pnpm data:annotate:import --book <slug> --file <draft.json>` 供 agent CLI 等外部工具把本项目当工程直接阅读本机语料、生成候选标注 JSON；
  - 通过校验的草稿写入 `.data/annotation-drafts/{draftId}.json`（不入库、状态 pending），草稿不是事实源；
  - 导入时逐条校验：维度存在、state/value 组合、引文长度/累计配额、`fromChar`/`toChar` 范围、`chapterSha256` 与当前章节匹配、累计坐标与正文一致；缺本机切章语料时以退出码 3 返回可执行提示；
  - 校验通过的草稿由后台「待确认草稿」队列（`GET /api/novels/{id}/annotation-drafts?detail=true`）展示，人工可接受/修改/拒绝；人工确认后才通过 `PUT /books/{id}` 写入 `observations` / `evidences`；`annotator` 记录最终标注者/来源（如 `draft:{producer}`），保留审计信息；
  - 未确认草稿不得出现在静态站/事实源。

### 11.3 标注流程与门槛

1. 前提：该书样本 `qualified`，`novelSource` 与 `chapters` 已写入事实源，本机存在 `preprocess` 样本；
2. 按 18 个维度完成或标记 `absent`/`na`；单值维度只能一条；
3. 每条位置/引用型观测检查证据引文与坐标；
4. 完成度 = 已评估维度 / 18；后台列表可筛选未完成书；
5. 修改已确认观测需重新过校验并更新 `annotatedAt`；不做手工合并/拆分章节（通过切章策略+重跑处理）。

## 12 分析

- H1：单书四项（`coreSettingFirst`、`goldenFingerFirst`、`strongConflictFirst`、`firstPayoffLoop`）首现位置的累计字数均不超过该书第 3 章末的 `cumulativeCharCount`；遵守率 = 命中书数 / 样本数；
- H2：四项首现位置的累计字数均 ≤1000（非空白字符）；跨书比较使用 `fromCumulativeChar`；敏感性分析另算 ≤300 与 ≤3000，仅作参考；
- H3：起点（付费）vs 番茄（免费）在相同累计字数阈值下的完成率差异；样本需两平台同时具备；H3 只做平台分层，不下性别结论（v1 只取男频）；
- 所有位置→累计字数换算依赖 `fromCumulativeChar`（事实源字段），**构建期/CI 不读取原文**即可计算 H1/H2/H3；
- 派生指标（章节级）由切章/派生步骤写入 `book_chapter.metrics`，不占标注预算，不写入 `observation`；
- `data:check --strict` 在本地有语料时复核：`fromChar`/`toChar` 与原文一致、`fromCumulativeChar` 与正文非空白前缀一致、证据引文与偏移匹配；`--ci` 只做 schema/引用/引文长度/指纹等无原文检查；
- 观察渲染与 H1/H2/H3 统一读 `fromCumulativeChar`/`toCumulativeChar`（非空白累计字符；单点观测只填 `from*`，区间才填 `to*`）；`apps/web/src/lib/observation.ts` 已按累计字段渲染与排序，`fromChar`/`toChar` 只用于文件偏移定位/引文校验；
- 分析结果按现有设计用于综述页/详情页/矩阵；不引入新的统计阈值，不根据数据调整 H2 的 50%/1000 字等预注册阈值；
- 章号只作表述单位，不作跨书统计轴；分析脚本/构建代码只读事实源，不读 `data/raw-novel`、`data/preprocess-novel`。

## 13 冷启动与命令

密钥已就绪，不再阻塞。冷启动顺序：

1. `pnpm data:sources`（同步平台字典）→ `pnpm data:ranks ...`（采榜单）→ `pnpm data:books --from-rank ... --slug ...`（建书目草稿）；
2. `pnpm data:enrich --book <slug>`（DaoSearch 元数据/metrics/归因链接，官方页校验）；
3. `pnpm data:download --book <slug> ...`（正文；或 `--from`）→ 本地 meta 状态；
4. `pnpm data:split --book <slug>`（切章+派生指标；合格写事实源，不合格写 meta 状态/报告）；
5. 人工/agent CLI 草稿导入 → 人工确认标注 → `data:check --strict`；
6. `apps/web` 构建静态站。

现有命令表：

| 命令 | 作用 | 状态 |
| :--- | :--- | :--- |
| `pnpm data:split --book <id>` | 切章并产出 `_report.json` + 样本 + 写回事实源（仅判据通过） | 已实现（OR 判据、112000、派生指标与本地 meta） |
| `pnpm data:check` | 全量校验事实源 | 已实现（`--strict` 本机语料复核 / `--ci` 无原文档） |
| `pnpm data:ranks ...` | 采起点历史月榜 | 已实现 |
| `pnpm data:books --from-rank <书名> --slug <id>` | 由榜快照生成书目草稿 | 已实现（作者归属规则） |
| `pnpm data:sources` / `data:enrich` | DaoSearch 平台字典/核心元数据 | 已实现 |
| `pnpm data:download ...` | 免费章节正文获取/人工导入/状态记录 | 已实现 |
| `pnpm data:annotate:import ...` | 外部草稿导入校验 | 已实现 |
| `pnpm data:leak` | 本地泄露自查 | 延后 |

`data:split` 的参数：`--raw`（默认 `data/raw-novel/{book}.txt`）、`--out`（默认 `data/preprocess-novel/{book}`）、`--book-file`、`--encoding`（只接受 `utf-8` / `gb18030` / `utf-16le`）。

**`data:split` 不提供 `--force`。** 判据失败即不写样本、不回写事实源；`_report.json` 与本地 meta 照常记录，供诊断与重抓。输出目录上一轮 `NN.txt` 只在判据通过之后清理；失败的一轮不碰旧样本。

## 14 语料准备要求

切章脚本假定一个 txt 是**一本可研究小说的连续正文文本**，现在通常是免费卷内逐章连续的免费正文章摘录（可能多于 30 章，由切章截取样本）：

| 情形 | 表现 | 处理 |
| :--- | :--- | :--- |
| 公告/感言混入（如「欢迎收藏」30 字） | 短章标题不命中闲话词 → 判据失败；或挤占前 30 章 | 下载阶段排除并记录 `excludedNotices`；人工导入由 `splitPolicy.excludedLines` 排除 |
| 多卷合订本 | 每卷章号从 1 重启，重名、超长章、守恒失败 | 工具不自动拆卷；按报告拆成多本逐本跑 |
| Big5 编码 | UTF-8 探测失败回落 gb18030 成错字，0 章失败 | 先转 UTF-8 再切；原始编码记入 novelSource.notes |
| 单章 >12000 字 | 超长章判据失败 | 非合订则补规则/校对 |
| 无章节号 | 只用空行分隔 | 走 `splitPolicy.manualBoundaries` 兜底 |
| 章节本身很长（纸质出版物等，中位数 >10000 或 P90 >12000） | 中位数/P90 超阈 | 超出本项目样本口径；换样本或声明口径差异 |
| raw 不足 30 章且不足 100000 字 | 样本不合格 | 标记 unqualified；重新抓取/换书/人工导入；不触碰 VIP |

实测参考：常规网文 759 章（中位数 2305 字，未归属 0.16%）通过；长章网文可在单章 ≤12000 字、中位数 ≤10000、P90 ≤12000 的范围内通过；七卷合订 248 章（中位数 23 字，重复标题 17 个，守恒误差 11.56%）被判据拒绝，属语料形态不符。

## 15 范围声明

榜单数据支撑「头部定位」「入选理由」「抽样框说明」，**不支撑任何比例结论**：H1/H2 的样本是人工选定的书目前 30 章（或累计 10 万字先到），H3 是免费与付费平台的组间比较；没有番茄一侧的数据之前不得引用名次作证。正文获取仅限免费章节，原始文本与派生样本只在本机，不入库、不进 CI、不进静态产物。
