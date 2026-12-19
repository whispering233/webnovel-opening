# 10 管线

从外部数据源到可标注、可分析的数据，中间每一步都可重跑、可复现、可回归。正文红线：**起点官方页只读元数据（不抓取章节正文、不请求章节页），不提供绕过登录/付费墙的抓取；非官方渠道获取的整本 TXT 或章节页来源的开头连续前缀文本只允许落盘到本机 `data/raw-novel/`（不入库、不进 CI、不进静态产物），样本只取从第 1 章起连续覆盖样本的前缀**。

## 总览

```text
[来源同步/元数据]
  DaoSearch /sources → platforms.json（平台字典 / metricKeys / syncedAt，缓存 24h）
  起点榜单页 → data/library/ranks/*.json
  DaoSearch /books/{source}/{id} + 起点官方书籍页 → 书目元数据、metrics、归因链接
        │
        ▼
data/library/books/{slug}.json · books/{slug}.md · authors.json · platforms.json · ranks/*.json   ← 唯一事实源（入库）
        │
[正文获取（不入库）]
  非官方来源适配器（整本 TXT 或章节页开头前缀；真实无头浏览器）；人工 --from/上传兜底
        → data/raw-novel/{slug}.source（原始字节或章节页前缀文本，只读保留）
        → raw 清洗管线（解码 → 归一化 → 通用规则 + 来源 profile → 标题规范化 → 报告）
        → data/raw-novel/{slug}.txt（清洗后 UTF-8 工作底稿，保留整本或前缀内容）
        → data/raw-novel/{slug}.meta.json（qualified / unqualified 状态与获取/清洗/切章审计）
        │
[切章与派生]
  从第 1 章起连续覆盖样本的前缀 → 标题候选 → 校对策略
  → 前缀切章与守恒 → 样本截取（30 章 OR ≥100000 字，硬上限 112000）→ 指纹
  → book_chapter_metrics 派生指标（对话占比/段落数/平均句长/章末钩子等）
        → data/preprocess-novel/{slug}/01..30.txt + _report.json（不入库）
        → book.novelSource + chapters(+metrics) 写回事实源（仅合格样本）
        │
[标注]
  人工标注工作台（章节全文 + 固定两栏批注面板 + 独立单书评述页）+ 外部 agent CLI 草稿导入（项目不内置 LLM）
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

编码探测与解码由 raw 清洗管线统一负责：`{slug}.source` 保留原始下载/上传字节，或章节页来源提取拼接的前缀 UTF-8 文本；`{slug}.txt` 统一输出 UTF-8/LF；meta 记录原始编码与探测方式。

## 2 归一化

raw 清洗管线在解码后、规则清洗前完成文本归一化：

- 换行统一为 `\n`：连续 `\r` + `\n`（qishuxia 实测 `\r\r\n`）先归一为单个 `\n`，再处理 `\r\n`、`\r`、`\u2028`
- Unicode NFC
- 删除 `U+FEFF`（尤其行首残留 —— 它会让 `^第` 全部匹配失败，整本切出 0 章）
- 删除零宽字符 `U+200B` / `U+200C` / `U+200D`
- 段首全角空格 `U+3000`、`U+00A0` 统一处理
- 若来源适配器从浏览器 DOM 提取文本，先转纯文本（段落以换行分隔），去掉站点导航/广告容器，再进入同一管线

## 3 raw 清洗管线

清洗是独立于下载与切章的共享纯函数：下载/上传取得原始文档或提取前缀文本后立即运行，`{slug}.source` 只读保留原始字节或前缀文本，`{slug}.txt` 输出清洗后的 UTF-8 工作底稿；`data:split` 不再承担站点噪声清洗，只消费 `{slug}.txt` 并应用 `splitPolicy`。

固定阶段：解码 → 文本归一化 → 规则清洗 → 标题规范化 → 校验与报告。规则分两类，不可混用：

| 级别 | 适用 | 做法 |
| :--- | :--- | :--- |
| 整行删除 | 导航、网址、广告整行、站点水印、求票/请假条 | 整行丢弃并计数到清洗报告 `droppedLines` |
| 行内替换 | 固定短话术（「本章未完，请点击下一页继续阅读」「天才一秒记住本站地址」、站点域名等） | 定点替换为空白，只计数到 `meta.clean.inlineRemovedChars`（不进入切章守恒等式） |

规则集分两层：

- **通用规则**：跨来源一致的 URL/广告/导航/分隔线/水印整行与短串规则（含「最快更新阅读」「请收藏本站阅读最新小说」等常见站点声明）；
- **来源 profile**：按来源适配器声明的额外规则（如 qishuxia 的站名/声明短语），新增来源只需增加适配器与 profile，不改管线骨架。

每条规则有稳定 ID、说明与正/反例用例；规则集版本号（`raw-clean-v1`）写入本地 meta 与 `novel_source.rawCleanRuleVersion`，规则或 profile 变更时递增。管线必须幂等（重复运行同输入结果不变）、可复现（不联网、不调用 LLM、不做时间/随机依赖），报告记录规则命中计数与警告。

**禁止宽匹配跨行清洗。** `本章未完.+?继续阅读` 在 DOTALL 下会吃掉正文；宽匹配「请记住本书首发域名」可能误删整段。站内广告注入只做定点、可审计的短串替换；规则必须配反例测试（正文含相似词不得误删）。

**标题规范化**只作用于窄前缀规则匹配的标题行（如 `^\s*\d+\s+第…章`，把 ` 1 第1章 绯红` 的序号前缀去掉，保留标题体与章号格式）；不做章节切分、不参与判据，也不触碰正文行。**清洗不做章节重排、合并、去重或自动修复乱序**——断档、重复标题、尾部乱序等结构异常由切章判据诚实报告。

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

当前切章脚本已消费 `dropLeadingLines` 与 `excludedLines`（行号由 1 开始，相对清洗后的 `{slug}.txt`）；`manualBoundaries` 尚未消费，非空时报告会给出 warning，不静默忽略。被策略排除的行计入「丢弃字数」，因此仍参与守恒等式。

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
| 参与切章前缀守恒 | `Σ章节字数 + 切章丢弃字数` 对比参与切章前缀非空白字数，±0.5%（raw 清洗丢弃的行已不在工作底稿中，不计入） |
| 章末残留 | 末 200 字内不得出现「本章未完」「下一章」 |
| 样本合格判据 | `样本章数 === 30 \|\| 样本非空白字符数 >= 100000`（OR） |
| 样本总上限 | 样本非空白字符数 ≤ `112000`（= 100000 + 单章超长阈值 12000） |

判据口径全部以**非空白字符数**计（汉字、标点、字母数字，去空白），与网文平台的日更口径一致。

**采样算法与判据范围**：参与切章的范围是从第 1 章起、按章顺序累加，达到「满 30 章」或「累计 ≥100000 非空白字」即停止的连续前缀（跨线章节完整保留）；该前缀内的全部章节即样本。若 30 章先到（短章书），样本可少于 100000 字；若 100000 字先到（长章书），样本可少于 30 章；两者均为合格样本。样本不得超出 112000 字，单章仍受 12000 字超长判据约束。

**切章与判据只作用于该连续前缀**；清洗后 `{slug}.txt` 中前缀之后的尾部保留在文件里，但不参与标题候选、统计、守恒或任何判据。书字数、章数分布、重复标题数这些判据在该前缀上计算；报告中的「全书」均指参与切章前缀。

**判据严格度变化**：短章占比等比例型判据改为只在≤30 章前缀上计算后会明显变严——30 章前缀最多允许 1 个短章；长章书前缀不足 20 章时任何短章都会使占比超过 5%。这是把判据限定在研究对象范围内的直接结果，不另设补偿阈值。

**守恒等式不能包含「章节区间外的字符」。** 若把区间外字符也计入等式左边，等式对任何输入都恒成立，判据就抓不到最需要抓的失败：卷首若干章被误判为目录而整段吞掉。区间外字符单独报为 `chars.unassignedNonWhitespace`（保留含书名页眉的实际统计值与 `chars.unassignedRatio`）：仅当 `chapters.length > 0`、首个章节标题之前的第一条区间外非空白行（`line.index < chapters[0].startLine`）trim 后匹配 `^《[^》]{1,40}》$` 时，该行视为已知书名页眉，不触发 warning，也不计入后续 warning 字符数/占比、候选行阈值判定与行列表。除此以外的区间外非空白字符 `>0` 一律 warning，warning 列出最多 5 条区间外非空行的行号（相对清洗后底稿从 1 起）与原文片段（trim 后截取前 30 字）；剔除书名页眉后的区间外字符占比超过 `split.unassignedTolerance`（默认 0.5%）时额外列出区间外的候选行（行号与内容），由人工在切章页人工排除清单中填写行号排除（前言、设定注属此类），warning 文案不出现内部字段名。这个阈值**独立于守恒容差** —— 两者量的是不同东西，只是默认值相同。它不参与守恒等式，也不单列为判据，否则任何自带前言的文件都会恒失败。本次只调整 warning 判定与文案，不改变样本、章节与指纹，`splitRuleVersion` 保持 `split-v3`。

`data:split` 失败时不写样本、不回写事实源；但获取/清洗/切章状态要写入本地 `data/raw-novel/{slug}.meta.json`，标记 `unqualified` 与原因。重新获取/导入入口可重复执行；仅当样本合格且全部判据通过才标记 `qualified` 并写入切章事实字段（`novelSource`/`chapters`）。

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

### 8.2 多平台多榜单采集

两源分工，写同一张 `rank_record`：

| 要什么 | 来源 | 形态 | 状态 |
| :--- | :--- | :--- | :--- |
| 历史月榜 top100 | 起点榜单页面 `year{YYYY}-month{MM}-` | 按榜抓，`sourceKind=crawl` | 已实现 |
| 番茄总榜当前快照 | DaoSearch `/fanqie/rankings/{board}`（reading / newbook / following / completed，`channel=0`） | 按榜分页抓，`sourceKind=api` | 已接入（阅读榜/新书榜/追更榜/完本榜） |
| 名次逐日历史（≥ 2026-10-15） | DaoSearch `/rank-history` | 按书抓，`sourceKind=api` | 延后，不在当前接入范围 |
| 书目元数据 | DaoSearch `/books/{source}/{id}` + 起点官方书籍页 | 按书抓，`sourceKind=api/crawl` | 已接入 |
| 零散「曾上榜」/补录 | 榜单页手动录入表单（整期 `sourceKind=manual`）或人工录入 | `sourceKind=manual` | 保留 |

触发方式为**手动单次**，不做定时任务：两个数据源都保留历史，不存在「不持续采集就会丢」的数据，而自动 commit 会污染事实源的 diff 质量。

榜单配置由 `data/library/platforms.json` 的 `boards` 手工维护，`/sources/sync` 保留 `boards` 不变；可采集性由来源适配器与榜单元数据共同派生，起点官方页已接入月票榜（历史月份）与畅销榜、阅读指数榜、签约新书榜（经页面核实仅当前榜，改配 rolling/unknown 按当前日期快照）；番茄只保留阅读榜/新书榜/追更榜/完本榜四个总榜（`periodType=rolling`，经 DaoSearch `/fanqie/rankings/{board}` 当前快照接入：`channel=0`、按 `page.next_url` 同源翻页并限制页数、30 分钟缓存（注入时钟/损坏回落/无缓存 304 报错）、`sourceKind=api`、平台书号取 `book.source_book_id`、作者平台 ID 为空、`platformTitle←title.zh`、`platformAuthorName←author.zh`、`platformCategory←[genre.zh]｜[]`、`platformStatus` 按 `ongoing→serializing`/`completed→completed`/其余 `unknown`、`rank←position`、`rankBucket/metricKey/metricValue=null`、`sourceUrl←book.url`、`capturedAt←now`；`source_book_id` 与 `title` 非空，`position` 正整数且跨页唯一，空值落 `null` 不落空串；单页 0 条或后续页失败不写盘；同一快照键重采改名只更新 `platformTitle` 不触发换人/缺号/收缩，身份始终按 `platformBookId`；API 仅当前快照，CLI 不接受非今日快照日期）；其他平台按核实结果逐个增加适配器，未接入来源保持中性空态。周期模型：`month` 期号 `YYYY-MM`、`day` 期号 `YYYY-MM-DD`、`week` 期号 `YYYY-Www`（ISO 周），日期边界统一按 Asia/Shanghai 自然日/月/ISO 周计算并在服务端、CLI、后台前端共用同一日期工具；`rolling`/`unknown` 记录 `periodType=unknown`、`periodKey=null`，快照以当前日期 `YYYY-MM-DD` 为文件键；后台支持按周期的期号选择与整期 manual 表单录入，静态站单书页名次曲线按榜单分节展示。

历史月榜回填按批离线执行（后台不提供区间入口）：

- 当前已回填 `2025-01..2026-11`（23 期，top100），`2026-11` 已做同轮重抓零 diff 验证；
- 后续向 `2020-06` 逐段扩展仍按批次离线执行；每批不超过 `maxPeriodsPerRun`（12 期）；只回填已结束月份，当前月数据仍在滚动，不作为历史事实归档；
- 零 diff 验证以同轮连续两次采集为准（首抓后立即重抓）；跨日重抓可能因页面字段（分类/状态）漂移产生合法 diff；
- 字段口径不变：`rank_record.platformTitle` / `platformAuthorName` / `platformCategory` / `platformStatus` 为采集时刻原值，只有名次按历史事实使用。

#### 8.2.1 起点页面必须经真实浏览器

起点对非浏览器请求返回 `202` 与约 200 字节挑战页（`probe.js`），实测榜单、书籍、目录、章节页均如此；`robots.txt` 同样被挡住。因此网页采集只能经真实浏览器（DaoSearch 榜单与元数据按 §8.1 的官方 API、密钥与限额访问），且**不做**：伪造 UA 硬闯、解析挑战脚本、维护 cookie 池、引入 Playwright。浏览器可执行文件路径来自 `collect.browserPath`（环境变量 `COLLECT_BROWSER_PATH` 优先），找不到时报错并给出候选路径，不自动下载浏览器。浏览器进程的 stdout/stderr 必须按完整 UTF-8 字节流解码，不得逐个 chunk 独立转字符串，避免多字节字符被管道分块切断后产生 `U+FFFD`。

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

一期/一快照一个文件：周期榜 `data/library/ranks/{boardId}-{periodKey}.json`，滚动/无周期榜 `{boardId}-{YYYY-MM-DD}.json`；快照文件含 `boardId`/`periodKey`/`snapshotDate`/`records`（周期榜 `snapshotDate=null`，滚动/无周期榜 `periodKey=null`、`snapshotDate=采集日期`；既有缺字段文件按 `null` 兼容），整体校验 schema 后原子写入。

- **同源替换**：重采只替换当前来源的 `sourceKind` 记录（起点页面为 `crawl`、番茄 DaoSearch 榜单为 `api`，`manual` 及其他来源保留）；`capturedAt` 按**期级常量**；同一期重跑若除 `capturedAt` 外逐字段相同，沿用旧值、不写盘（零 diff）。
- **收缩保护**：新集合真子集、名次缺号、同排名换人 → 拒绝并退出码 1，需显式 `--force-shrink`；不提供泛化 `--force`。后台单期采集同样默认拒绝，页内展示差异后由用户显式二次确认，等价本次 `force-shrink`，不保存常驻开关。
- **统一自动绑定与重抓保留**：按 `(platformId, platformBookId)` 精确匹配唯一书目，只回填 `bookId === null` 的记录、不覆盖非空绑定；多书目/绑定不一致/悬空跳过并交 `data:check` 报错；书目换键先清旧绑定再回填；采集、手动录入、书目保存/新建写入后统一执行，写入前计算全部变更并校验；书目保存先按预计算结果写榜单文件、最后写书目 JSON 作为提交点（校验失败 1004 不写盘，写盘失败 1006 可幂等重试）；读取与 `data:check` 保持只读，另提供 `pnpm data:ranks:bind` 一次性回填命令（自测覆盖只补空、不覆盖非空、冲突跳过、重复执行零 diff）。重抓沿用同源同键既有 `bookId`，零 diff 比较在回填之后，重抓不得把既有 `bookId` 覆盖为 `null`。
- **字段比较**：幂等判定须比较除 `capturedAt` 外的全部字段（含 `platformAuthorId` / `platformAuthorName` / `platformCategory` / `platformStatus`），避免字段漂移被误判为无变化。
- **失败策略与限速**：网页单页失败重试 1 次，仍失败则该期失败；区间采集停止后续期；已完成的期保留；网页采集默认 20 次/分（3 秒一笔），DaoSearch API 按官方限额与缓存（429 不重试，错误按状态映射，网络/5xx 重试一次，请求带超时）。
- **bookId 与书名**：不维护单独 `book_id → book_name` 映射表；`book.title` 是当前书名权威值，`book.altTitles` 收别名/曾用名，`rank_record.platformTitle` 保留采集时原值；同一 `platformBookId` 跨期改名只更新 `platformTitle`，不触发书目减少/名次换人/名次缺号。

### 8.3 由榜单快照生成书目草稿

`pnpm data:books --from-rank <书名>` 或 `--platform-id <id> --platform-book-id <平台书号>` 在已采快照中定位（前者按书名精确匹配、后者按平台键精确匹配，二选一），后台从榜单行生成按 `(platformId, platformBookId)` 精确匹配；两者都取最新一期记录，生成书目与作者草稿；已有同 `(platformId, platformBookId)` 书目时不覆盖也不新建，改为回填榜单 `bookId` 并返回已绑定（`linked`）；仅同 slug 文件被其他平台书号占用时跳过。CLI 与后台共用 `createBookFromRank`：命中已有同平台书目时 CLI 输出「已绑定已有书目 <id>」并以退出码 0 结束，不新建、不报错；同 slug 被其他平台书号占用时按错误退出。

- 字段来源：`book.title`、`platformId`、`platformBookId`、`platformCategory`、`status` 取自快照；`sourceKind` 取快照记录的来源（`api` / `crawl`）；`platformTags`/`wordCount`/`publishStartYear`/`synopsis`/`sourceUrl` 后续由 DaoSearch/官方页补齐；`importanceTier=untiered`；`includedReason=["由榜单快照生成，待确认"]`；`notes` 标注待人工确认；作者按 §9 规则匹配——缺少平台作者 ID 且名称未命中已有作者时生成 `authors: []` 并在 `notes` 标注「作者待补」，不发起外部请求，后续由 enrich/人工补齐。
- `slug`：CLI 的 `--slug` 必填；后台生成默认 `{platformId}-{platformBookId}`，可逐行修改，须满足 `fileId`（小写字母/数字/连字符，1–40）；不自动音译书名。
- 批量生成：逐本独立校验与写入，单本失败不影响其他本，逐行返回结果；不做批事务。
- 生成或命中已有同平台书目后按统一自动绑定规则回填：仅补空 `bookId`，不覆盖非空；冲突跳过交体检；名次等其他字段不改。
- `data:check` 约束：`authors.json` 内 `name` 唯一；`platformAuthorIds` 值反转后全库唯一；悬空 authorId/bookId 报错。
- 选期与选源：周期榜先按 `periodKey` 最大值、滚动/无周期榜按快照采集日期最大值（非 `capturedAt` 替代期号），同期按 `sourceKind` 优先级（`api > crawl > manual`）去重；CLI 按书名匹配（命中 0 条或多条不同 `platformBookId` 报错退出，不猜）；后台按 `(platformId, platformBookId)` 直接定位。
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
| 起点官方书籍页 | ✅ `og:novel:author`、JSON-LD、页面 | ✅ `/author/{id}/` | 元数据/enrich 时复用 |
| 番茄官方书籍页 | ✅ `page.author` / JSON-LD | ✅ `page.authorId`（JSON-LD `/author-page/{id}`）；内部 `originalAuthors` ID 不用 | 只读元数据，不访问锁定章节 |
| DaoSearch `/books` | ✅ `author.zh/en` | ❌ | 仅名称核对/补全；`details.author_card` 也无平台作者 ID 且不接入 |
| qishuxia | ✅ 作者名 | ❌ | 仅名称匹配/交叉核对，不作身份主键 |
| 人工录入 | ✅ | 可选 | 无 ID/冲突兜底 |

### 9.3 作者匹配规则

写入 `data/library/authors.json`，书目通过 `authors[]`（`book_author`，`role/order`）引用：

1. 已有作者 `platformAuthorIds[platformId] === 平台作者 ID` → 直接使用；若同名冲突/不同名 → 报错并由人工确认，不覆盖；
2. 否则已有作者 `name` 精确匹配且缺少此平台 ID → 回填 `platformAuthorIds`；若已有不同 ID → 冲突报错；
3. 否则平台作者 ID 存在 → 新建 `{platformId}-a{platformAuthorId}`；
4. 无平台作者 ID 且无法精确匹配 → 不自动新建，要求人工补录或先补抓官方书籍页元数据；从榜单生成书目草稿时记 `authors: []` 并在 `notes` 标注「作者待补」。

补充：`name` 全库唯一、`platformAuthorIds` 同一平台 ID 只能归属一个 author；别名/曾用名进 `aliases`；同一平台 ID 名称变化需人工确认；多作者按平台页面实际写入多条 `book_author`，不臆造；仅使用身份字段（id/name/aliases/platformAuthorIds/notes），不采集作者简介/粉丝/等级等。

## 10 正文获取与 raw 清洗

### 10.1 来源与红线

- **起点官方页**：只用于书目元数据/enrich（官方书籍页交叉校验），**不抓取章节正文、不请求章节页**；不提供绕过登录/付费墙的抓取。
- **非官方渠道**：通过来源适配器扩展（qishuxia 整本 TXT；nhf2tj 章节页前缀）；允许经真实无头浏览器搜索候选并下载整本 TXT，或对仅提供章节页的来源按顺序抓取从第 1 章起最多前 30 章的连续前缀文本，落盘到本机 `data/raw-novel/`（不入库、不进 CI、不进静态产物）；搜索结果只作候选，须人工确认后复用下载流程；手动 URL 兜底按适配器 `matchUrl` 自动路由。
- **样本范围**：无论来源，切章与判据只作用于从第 1 章起连续覆盖样本的连续前缀（30 章 OR ≥100,000 非空白字，总上限 112,000）；前缀之后的尾部保留在工作底稿中但不参与判据。来源不足 30 章**且**不足 100,000 字时记 `unqualified`。
- **人工兜底**：`--from`/上传 TXT 走同一 raw 清洗管线，来源记为 `manual`；不强制整本。
- **采集手段**：只经真实无头浏览器；不做伪造 UA、不解析挑战脚本、不维护 cookie 池、不引入 Playwright；默认限速 20 次/分（页面请求），手动单次运行。浏览器临时 profile 用后清理，清理失败不得覆盖真实结果。
- **不集成 so-novel/外部下载器**：仅参考其规则化/清洗思路；不复制 AGPL 代码/规则，不引入其遥测与随机 UA/cf-bypass。

### 10.2 来源适配器与人工兜底

- 来源适配器声明 `id`、`label`（候选列表来源标签，如「奇书网」）、`cleanProfileId`、`matchUrl`（与下载 URL 归一化为同一谓词）、书页解析/下载链接识别、可选搜索能力（搜索表单字段与结果解析；实现 `search` 时必须声明 `searchCooldownMs`）与下载行为；对仅提供章节页的来源，适配器用 `network.fetchPage` 顺序读取目录/章节页（章节间通过注入的 `network.sleep` 实现 20 次/分限速），提取章节标题与正文容器纯文本并拼接为连续文本交同一 raw 清洗管线；注册表按声明顺序排列，多个适配器同时匹配 URL 时取注册顺序首个。新增来源只需增加适配器与 profile，不改编排与清洗骨架。
- 多源入口：页面不展示来源选择、来源名称与来源页面；搜索由服务端并行聚合所有可搜索且未冷却的适配器，每个适配器独立维护单飞与冷却（搜索失败也计入冷却）；部分来源跳过或失败时返回可用候选并给中性提示，全部不可用才报错。候选全部保留、不跨源合并，同源内按书号去重并保持来源内顺序，匹配书名+作者优先，其后按书名匹配、作者匹配、未匹配分档；候选表以来源标签区分，**来源标签只在候选列表展示**，获取状态、确认弹窗、下载进度、错误提示与手动 URL 区域均不出现站点名。
- 下载路由：后台下载接口只接收 URL，后端按适配器 `matchUrl` 自动路由；CLI `--source` 为可选强制指定，省略时同样按 URL 匹配；无匹配返回通用输入错误。
- 用户可读文案：适配器错误与进度消息必须用户可读且不含站点名（如「书籍页未找到 TXT 下载链接」「搜索触发限流，请 30 秒后重试」）；适配器（或统一包装层）必须将浏览器/网络错误包装为不含站点名、URL、host、stderr 的中性原因，不直接透传底层错误文本；错误以结构化类型区分限流（`rate-limit`，可带 `retryAfterSeconds`）与不可用（`unavailable`），不靠文案匹配；`meta.reason` 与 `attempts[].reason` 新写入同样不含站点名，历史 meta 展示层兜底脱敏；`meta.source`/`sourceUrl` 仅保留在本地 meta 内部审计，不展示。raw 清洗 profile 从适配器声明的 `cleanProfileId` 读取。
- **qishuxia**：只经真实无头浏览器打开用户提供的书籍页 URL（`--url`；打开书籍页失败自动重试一次，连续失败区分超时文案且不含站点名），识别书页上的整本 TXT 下载链接（如 `/modules/article/txtarticle.php?id=...`），通过浏览器下载行为（CDP）取得原始字节；搜索需在浏览器封装中增加可交互 CDP 会话（`--dump-dom` 无法填表）：打开首页、填写 `input[name=searchkey]`、点击搜索按钮（页面脚本提交）、等待结果列表渲染后读取 DOM，解析 `ul.txt-list.txt-list-row5 > li` 的 `s1` 分类、`s2` 书名/书页链接、`s3` 最新章节、`s4` 作者、`s5` 更新时间；两次搜索至少间隔 30 秒（按来源维护冷却与单飞），候选需人工确认后才下载；不再逐章抓取目录/章节页。TXT 实测为 GB18030（响应头误标 UTF-8），原始字节交 raw 清洗管线解码；已知质量风险：转载滞后、缺章、章节顺序错乱、标题前缀（如 ` 1 第1章 绯红`）、站点广告行与乱序尾部，清洗管线只做确定性去噪与标题规范化，结构异常交切章判据报告。
- **nhf2tj（章节页前缀来源）**：不提供搜索（仅支持手动 URL 兜底，URL 归一为书籍页 `https://www.nhf2tj.com/{纯数字书号}/`，只接受 http/https、有无 www 归一）；真实无头浏览器打开书籍页，在目录容器 `#list` 中**先定位第 1 章锚点（标题以 `第1章` / `第一章` 开头且 URL 匹配章节路径）再顺序读取**——实测 `#list` 顶部先列最新章节（番外/周平篇等）、`没有了`/分页链接，随后才是第 1 章起目录，不能直接取容器首条链接；章节链接须经 `new URL(href, bookUrl)` 解析并校验同源、同 `/bookId/`、形如 `/{bookId}/{chapterId}.html`，拒绝外链/跨书号/分页/`javascript:`/非章节链接，按 URL 去重后从第 1 章起取前 min(30, 可用章数) 章；找不到第 1 章锚点或目录为空则失败。逐章打开章节页（每次页面请求前按 `DOWNLOAD.rateLimitPerMinute` 计算约 3 秒间隔，含书页到第 1 章、章间与重试请求；未注入 `network.sleep` 时回退真实定时器），标题取 `h1.bookname` 并去除 `（1/1）` 后缀与首尾空白，正文取 `#content`、缺失时回退 `#booktxt`，先移除 `script`/`style`/注释再按段落转纯文本；标题或正文为空视为该章失败，单章失败重试一次；任一章节仍失败则整次失败、不写半成品、不覆盖上一版；所有网络/解析/超时异常统一包装为 `DownloadAdapterError` 中性文案，不含站点名/URL/host/stderr。将章节按「标题行 + 正文段落」拼接为 UTF-8 连续文本交 raw 清洗管线（`cleanProfileId=generic`），`.source` 保存此前缀文本、`sourceUrl` 为归一书籍页 URL、`sourceFileName=null`；进度文案统一为通用获取文案（不显示逐章进度、不区分来源形态）。
- 人工 `--from <file>` / 后台上传：接受任意文件名，原始字节保存为 `.source`，清洗结果写入 `.txt`；来源记为 `manual`，使用通用清洗 profile；单本上限 50MB。

### 10.3 raw 清洗管线

- 输入：原始字节、来源 id、清洗 profile；输出：清洗后 UTF-8/LF 文本与清洗报告。固定阶段：解码（BOM → UTF-8 fatal → GB18030 兜底）→ 归一化 → 规则清洗（通用规则 + 来源 profile，整行删除/短串替换）→ 标题规范化 → 校验与报告。
- 规则必须版本化（`raw-clean-v1`），每条规则有稳定 ID、说明、正反例；报告记录每条规则命中数、`droppedLines`、`inlineRemovedChars`、`headingNormalized`、编码与探测方式。
- 管线是纯函数、幂等、可复现；不联网、不调用 LLM；不做章节重排、合并、去重或自动修复乱序。
- 失败语义：下载/读取失败时不写入任何半成品；成功才原子替换 `.source`、`.txt` 与 meta。切章失败保留 `.txt`、`_report.json` 与 meta 供诊断。

### 10.4 raw 结构、状态与 meta

`data/raw-novel/{slug}.source`：原始下载/上传字节，或章节页来源提取拼接的前缀 UTF-8 文本，只读保留（不入库），用于审计与规则升级后离线重跑。

`data/raw-novel/{slug}.txt`：raw 清洗后的 UTF-8/LF 工作底稿，保留整本内容或来源提供的前缀内容（仅去除站点噪声并规范化标题），切章读取其开头连续前缀；`splitPolicy` 行号相对此文件（从 1 起）。

`data/raw-novel/{slug}.meta.json`（不入库）：

```json
{
  "bookId": "cong-gu-huo-niao",
  "source": "qishuxia | nhf2tj | manual",
  "sourceUrl": "https://...",
  "fetchedAt": "2026-12-15T00:00:00Z",
  "sourceFileName": "诡秘之主.txt",
  "sourceSha256": "...",
  "rawFileName": "cong-gu-huo-niao.txt",
  "rawSha256": "...",
  "clean": {
    "ruleVersion": "raw-clean-v1",
    "profileId": "qishuxia",
    "encoding": "gb18030",
    "detectedBy": "gb18030-fallback",
    "counts": { "droppedLines": 12, "inlineRemovedChars": 0, "headingNormalized": 278 },
    "ruleHits": [{ "id": "ad-line-common", "hits": 12 }]
  },
  "status": "qualified | unqualified",
  "reason": "样本合格或失败原因（不足 30 章且不足 100000 字 / 切章判据失败 / 获取失败 / 待切章等）",
  "attempts": [
    {
      "at": "2026-12-15T00:00:00Z",
      "action": "download | import | split",
      "source": "qishuxia | nhf2tj | manual",
      "outcome": "success | failed",
      "status": "qualified | unqualified",
      "reason": "本次尝试的结果/原因"
    }
  ]
}
```

- `source` 为来源适配器 id（`qishuxia` / `nhf2tj`）或 `manual`（内部审计字段，页面不展示）；`sourceUrl` 同样仅内部保留；`reason` 与 `attempts[].reason` 为用户可读且不含站点名；`sourceSha256` 为 `.source` 原始字节哈希（章节页来源为前缀 UTF-8 文本字节哈希）；`rawSha256` 为清洗后 `.txt` 哈希；`clean.ruleVersion`/`profileId` 记录清洗规则与来源 profile。`sourceFileName` 在章节页前缀来源为 `null`。
- `novel_source` 写回规则：`encoding` 取 `meta.clean.encoding`（meta 缺失 `clean` 时回退 `utf-8`）；`droppedLineCount` = `meta.clean.counts.droppedLines` + 本次切章策略丢弃行数（守恒判据只使用后者）；`rawCleanRuleVersion` 取 `meta.clean.ruleVersion`（缺失时为 null）。
- 每次获取/切章尝试追加到 `attempts`（元素固定六字段：`at`/`action`/`source`/`outcome`/`status`/`reason`；清洗发生在 download/import 内，清洗失败记为对应 download/import 的 failed attempt，不单独新增 action），当前状态以顶层 `status/reason` 为准；
- 只有 `qualified` 且切章判据通过的书写入**切章相关事实字段**：`novelSource`、`chapters`（含派生 metrics，写入对应书目文件）；`book`/`author` 元数据可先由榜单或 DaoSearch 入库为书目草稿（此时没有 `novelSource`/`chapters` 块）。`unqualified` 不写 `novelSource`/`chapters`（也不写样本），但状态与原因保留在本地 meta，供后台展示和重新获取；
- 重新获取入口：CLI 可重复执行 `data:download` / `data:split`（或后台等价按钮/API）；成功才原子替换 `.source`、`.txt` 与 meta，失败不覆盖上一版可用文件；
- 切章判据失败时 `_report.json` 照常落盘供诊断；`.source`/`.txt` 与 meta 不被删除。

### 10.5 采集命令形态

```bash
# DaoSearch 来源同步与元数据
pnpm data:sources
pnpm data:enrich --book <slug>

# 正文下载（非官方来源适配器；整本 TXT 或章节页前缀经清洗管线）
pnpm data:download --book <slug> --url <bookUrl>   # 按 URL 自动匹配来源适配器；可加 --source <id> 强制指定
pnpm data:download --book <slug> --from <local.txt>
pnpm data:clean --book <slug>              # 用 .source 重跑 raw 清洗（规则升级/审计）

# 榜单、书目、切章与草稿
pnpm data:ranks --board <id> --period <期号|期号区间> --top 100  # month:YYYY-MM / day:YYYY-MM-DD / week:YYYY-Www；rolling/unknown 省略 --period 取当前快照
pnpm data:books --from-rank "书名" --slug <slug>
pnpm data:split --book <slug>
pnpm data:annotate:import --book <slug> --file <draft.json>
```

- 状态见 §13 命令表；不提供绕过清洗/切章校验的 `--force` 类开关；
- 重新获取是同一命令的平常重跑，不是第二套入口；后台/agent 走等价 API/CLI。

## 11 标注

### 11.1 数据模型与坐标

- 标注写入事实源书目的 `observations` / `evidences`（schema 见 `docs/db/20-db-analysis.md`）；一张表一条观测 = 书 × 维度 × 区间 × 判定；证据存自包含引文 + 定位坐标 + `chapterSha256`。
- **两套位置坐标**：
  - `fromChar` / `toChar`：相对落盘 `NN.txt` 的字符偏移，用于引文定位与校验（保持原定义不变）；
  - `fromCumulativeChar` / `toCumulativeChar`（新增）：样本内非空白累计字符坐标，用于跨书比较与 H1/H2；由标注保存或草稿导入时结合本机章节正文计算；`state=absent|na` 时为空；单点观测只填 `from*`，区间才填 `to*`；
- `state` 四态不可混淆：没有观测行 = 未评估；`assessed` 有值；`absent` 评估过但未出现；`na` 不适用；
- 引文硬约束：单条 ≤100 字；单本累计 ≤3000 字且 ≤正文 3%；`sourceRef` 不可为空；引文只存在于 `evidence`，Markdown 引文只能通过 `{{obs:...}}` 引用。
- 单书评述写入 `data/library/books/{slug}.md`（无 frontmatter 的 Markdown，独立于 `book.notes`）；空白内容等同无评述；Markdown 引用只能通过 `{{obs:...}}` / `{{book:...}}` / `{{dim:...}}`，保存与构建期均拒绝 ≥40 字连续引号内正文。

### 11.2 人工工作台与 agent CLI 草稿

- **项目不内置 LLM 调用**、不配置模型 API key；不引入 Label Studio/Argilla/doccano 等外部服务作为事实源；
- 人工标注工作台（`apps/admin`）：
  - 单书标注页 `/novels/{id}/annotate` 仅含章节阅读区与批注面板；视口 ≥1440px 时内容区流式最大 1600px（视口 ≥1664px 完整 1600px；顶部导航与内容区同宽），<1440px 回退 1280px；固定两栏左:右 ≈ 7:3（右栏约 30% 限幅 360–480px，间距 16px），两栏顶部对齐且宽度恒定（面板开合/自动展开不改变正文栏宽）；
  - 左栏章节全文展示、不内部滚动；卡片标题为章标题，章号 `[1..N]` 平铺选择器（上限 30）与字号工具栏 `A- 18px A+`（14–28px，步进 2px，偏好存 `localStorage`）；不展示章节下拉、引导文案与选区空态提示；
  - 批注面板位于右栏，与章节卡片顶部对齐并 `sticky` 在顶部导航下方，不使用 `Drawer` 与右下角浮层按钮；头部含完成度、保存标注、收起，收起保留同宽占位卡，选中正文自动展开；头部/选区/Tab 导航固定，仅当前 Tab 表单内容区滚动；面板顶部固定区显示选区信息（章节/累计位置/引文/超 100 字警示/清除），无选区时不渲染；
  - 面板内按 5 层分 Tab（位置/形态/情节/节奏/范式），显示各层完成度，默认「位置」，不引入 Anchor 锚点导航；
  - 正文区只读本机 `data/preprocess-novel/{slug}/NN.txt`，支持选中文本；页面文案不展示 `{{obs:...}}` 引用语法、程序术语或重复引导；
  - 18 个维度按层分组在对应 Tab 内字段常显：留空=未评估，填入取值/设置位置后自动成为已评估；「无结果」是唯一显式标记入口（内含「未出现/未闭合」与「不适用」）；位置型维度提供「取选区起点」「取选区区间」「清除位置」；非位置型维度提供「引用为证据」；位置型未定位时不显示引用按钮、定位后显示「追加引文」；位置定位时自动附带引文，也可追加多条；引文卡片显示章节、累计位置、引文与删除；
  - 枚举单选用可见单选控件（显示 `optionLabels` 中文名），多选用可见多选控件，ref 型从词表中文 `label` 选择；置信度用中文「高/中/低」；
  - 单书评述在独立页 `/books/{id}/commentary`：Markdown 文本域 + 独立「保存评述」按钮，无实时预览；写入 `data/library/books/{slug}.md`，空内容视为清除；保存校验引用存在与 40 字引号保护，带独立 mtime/ETag 冲突检测与未保存离开/切换确认；与 `book.notes` 不混用；
  - 草稿审核在独立页 `/novels/{id}/drafts`；`annotator`、`sourceRef`、文件偏移等默认自动生成，不在界面展示；保存走原子写入 + schema/引文/偏移校验，写后由 `data:check --strict` 本地复核。
- **外部草稿导入（agent CLI 等，已实现）**：
  - `pnpm data:annotate:import --book <slug> --file <draft.json>` 供 agent CLI 等外部工具把本项目当工程直接阅读本机语料、生成候选标注 JSON；
  - 通过校验的草稿写入 `.data/annotation-drafts/{draftId}.json`（不入库、状态 pending），草稿不是事实源；
  - 导入时逐条校验：维度存在、state/value 组合、引文长度/累计配额、`fromChar`/`toChar` 范围、`chapterSha256` 与当前章节匹配、累计坐标与正文一致；缺本机切章语料时以退出码 3 返回可执行提示；
  - 校验通过的草稿由后台「草稿审核」页（`GET /api/novels/{id}/annotation-drafts?detail=true`）展示，人工可接受/修改/拒绝；人工确认后才通过 `PUT /books/{id}` 写入 `observations` / `evidences`；`annotator` 记录最终标注者/来源（如 `draft:{producer}`），保留审计信息；
  - 未确认草稿不得出现在静态站/事实源。

### 11.3 标注流程与门槛

1. 前提：该书样本 `qualified`，`novelSource` 与 `chapters` 已写入事实源，本机存在 `preprocess` 样本；
2. 按 18 个维度完成或标记 `absent`/`na`；单值维度只能一条；
3. 每条位置/引用型观测检查证据引文与坐标；
4. 完成度 = 已完成（有值或「无结果」标记）维度 / 18；后台列表可筛选未完成书；单书评述独立保存，不参与完成度统计；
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
3. `pnpm data:download --book <slug> ...`（非官方来源整本 TXT 或章节页前缀经清洗管线；或 `--from`）→ `.source`/`.txt` 与本地 meta 状态；
4. `pnpm data:split --book <slug>`（切章+派生指标；合格写事实源，不合格写 meta 状态/报告）；
5. 人工/agent CLI 草稿导入 → 人工确认标注 → `data:check --strict`；
6. `apps/web` 构建静态站。

现有命令表：

| 命令 | 作用 | 状态 |
| :--- | :--- | :--- |
| `pnpm data:split --book <id>` | 切章并产出 `_report.json` + 样本 + 写回事实源（仅判据通过） | 已实现（前缀判据、OR 判据、112000、派生指标与本地 meta） |
| `pnpm data:check` | 全量校验事实源 | 已实现（`--strict` 本机语料复核 / `--ci` 无原文档） |
| `pnpm data:ranks ...` | 采起点历史月榜与番茄 DaoSearch 总榜 | 已实现 |
| `pnpm data:books --from-rank <书名>` 或 `--platform-id <id> --platform-book-id <平台书号>` `--slug <id>` | 由榜快照生成书目草稿 | 已实现（作者归属规则；已有同平台书目返回 `linked` 并回填绑定；缺平台作者 ID 时作者待补） |
| `pnpm data:sources` / `data:enrich` | DaoSearch 平台字典/核心元数据 | 已实现 |
| `pnpm data:download ...` | 非官方来源整本 TXT 或章节页前缀获取/人工导入/raw 清洗与状态记录 | 已实现 |
| `pnpm data:clean --book <id>` | 用 `.source` 原件重跑 raw 清洗并回写 `.txt`/meta | 已实现 |
| `pnpm data:annotate:import ...` | 外部草稿导入校验 | 已实现 |
| `pnpm data:leak` | 本地泄露自查 | 延后 |

`data:split` 的参数：`--raw`（默认 `data/raw-novel/{book}.txt`，必须是 raw 清洗后的 UTF-8 底稿）、`--out`（默认 `data/preprocess-novel/{book}`）、`--book-file`；不再接受 `--encoding`（编码覆盖属于 raw 清洗入口：`data:download`/上传/`data:clean` 支持 `--encoding utf-8|gb18030|utf-16le`）。

**`data:split` 不提供 `--force`。** 判据失败即不写样本、不回写事实源；`_report.json` 与本地 meta 照常记录，供诊断与重新获取。输出目录上一轮 `NN.txt` 只在判据通过之后清理；失败的一轮不碰旧样本。

## 14 语料准备要求

切章脚本假定清洗后的 `{slug}.txt` 是**一本可研究小说的连续正文文本**（可整本，但只取开头连续前缀）：

| 情形 | 表现 | 处理 |
| :--- | :--- | :--- |
| 公告/感言混入（如「欢迎收藏」30 字） | 短章标题不命中闲话词 → 判据失败；或挤占前 30 章 | 清洗管线按规则排除站点噪声；`splitPolicy.excludedLines` 人工排除 |
| 多卷合订本 | 每卷章号从 1 重启，重名、超长章、守恒失败 | 工具不自动拆卷；按报告拆成多本逐本跑 |
| Big5 编码 | UTF-8 探测失败回落 gb18030 成错字，0 章失败 | 先转 UTF-8 再切；原始编码记入 novelSource.notes |
| 单章 >12000 字 | 超长章判据失败 | 非合订则补规则/校对 |
| 无章节号 | 只用空行分隔 | 走 `splitPolicy.manualBoundaries` 兜底 |
| 章节本身很长（纸质出版物等，中位数 >10000 或 P90 >12000） | 中位数/P90 超阈 | 超出本项目样本口径；换样本或声明口径差异 |
| 开头连续前缀不足 30 章且不足 100000 字 | 样本不合格 | 标记 unqualified；重新获取/换书/人工导入；不提供绕过校验的开关 |
| 尾部乱序/重复（样本前缀之后） | 不影响判据 | 保留在工作底稿中；切章只读取并判据前缀 |

实测参考：常规网文 759 章（中位数 2305 字，未归属 0.16%）通过；长章网文可在单章 ≤12000 字、中位数 ≤10000、P90 ≤12000 的范围内通过；七卷合订 248 章（中位数 23 字，重复标题 17 个，守恒误差 11.56%）被判据拒绝，属语料形态不符。

## 15 范围声明

榜单数据支撑「头部定位」「入选理由」「抽样框说明」，**不支撑任何比例结论**：H1/H2 的样本是人工选定的书目前 30 章（或累计 10 万字先到），H3 是免费与付费平台的组间比较；没有番茄一侧的数据之前不得引用名次作证。正文获取的原始字节/前缀文本、清洗底稿、派生样本与本机状态只在本机，不入库、不进 CI、不进静态产物；起点官方页不抓取正文，非官方整本 TXT 与章节页前缀仅供本机研究且样本只取开头连续前缀。
