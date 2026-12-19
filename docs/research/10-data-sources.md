# 10 数据源

## 1. 一句话摘要

本项目的数据由七类来源拼成：起点榜单与书籍页面（历史月榜快照、官方元数据；官方页不再抓取章节正文）、DaoSearch 只读 API（结构化书目元数据与 metric 指标）、qishuxia.com（非官方整本 TXT 正文来源）、年后小说网 nhf2tj.com（章节页正文来源，只取开头最多 30 章前缀）、番茄官方网页（仅元数据，匿名只能读前 10 章）、本地私有语料（原始下载字节或前缀文本与清洗底稿，不入库）、手工录入（补零散无来源记录）。正文只落本机 `data/raw-novel/`，不入库、不进 git、不进静态产物；样本只取开头连续前缀。

### 数据源总览

| 数据源 | 覆盖数据 | 获取方式 | 鉴权 | 限额/节奏 | 验证状态 |
| --- | --- | --- | --- | --- | --- |
| 起点榜单页 | 历史月榜名次、书名、作者、主类·子类、简介片段、最新章节、更新时间、状态、封面；月票数被字体混淆 | 真实无头浏览器抓 HTML，URL 模板 | 无 | 页面无公开限额，保守 20 次/分 | 已实测（2026-12-14） |
| 起点官方书籍页 | 官方元数据（字数、推荐、标签、简介、首发日期、章节数等）；不抓取章节正文 | 真实无头浏览器读取书籍页；非浏览器请求返回 202 挑战页 | 匿名可读元数据 | 同上 | 已实测（仅元数据） |
| DaoSearch API | 书目元数据、当前指标、每日指标历史、逐日名次、来源说明、分类标签、榜单（含番茄总榜）、书单等 | HTTPS GET，JSON | `Authorization: Bearer <key>` + 工具名 User-Agent | 60 次/分/账号；新账号当前实测 2,000 点/天；默认 5,000 点/天；8 并发；API 全局 100 万点/天 | 已实跑（21 个接口文档与核心接口响应） |
| qishuxia.com（奇书网） | 第三方转载书籍的整本 TXT（书页识别下载链接） | 真实无头浏览器打开书籍页并经浏览器下载行为取得 TXT；直接 curl 返回 403 | 无（公开站点） | 页面保守限速（20 次/分） | 已实测书籍页 TXT 链接与下载（GBK） |
| nhf2tj.com（年后小说网） | 第三方转载章节页正文；只取开头最多前 30 章前缀 | 真实无头浏览器打开书籍页与章节页提取纯文本；无整本 TXT | 无 | 逐章请求，保守限速 20 次/分（约 3 秒/章） | 已实测（2026-12-19；搜索未核实） |
| 番茄官方网页 | 书籍页元数据（书名、作者名与作者 ID、目录、章节锁定标记）；第 1 章正文 | 真实无头浏览器 | 匿名 | 未测试节流；仅元数据使用 | 已实测（2026-12-15） |
| 本地语料 | 章节正文、章节指纹 | 本地文件读取 | 无 | 无（本地磁盘） | 下载/导入与切章流程已实现 |
| 手工录入 | 零散上榜记录、无来源记录、人工导入正文 | 直接写文件/`--from` 导入 | 无 | 无 | 约定已定 |

## 2. 字段 × 数据源矩阵

行 = 数据类别，列 = 数据源。`✅ 可取`；`⚠️ 部分`；`— 不可取`。nhf2tj 仅作为章节页前缀正文来源（最多前 30 章），不参与元数据矩阵；其正文与本地语料/人工导入行口径一致。

| 数据类别 | 起点页面 | DaoSearch API | qishuxia | 番茄官方网页（匿名） | 本地语料 | 手工录入 |
| --- | --- | --- | --- | --- | --- | --- |
| 书名（中文） | ✅ 榜单页/书籍页 | ✅ `title.zh` | ✅ 页面标题 | ✅ `bookName` | — | ⚠️ 人工录入 |
| 曾用名/别名 | — | ✅ `other_names` | — | — | — | ⚠️ 可录 |
| 作者名 | ✅ 榜单页/书籍页 | ✅ `author.zh` | ✅ 页面 | ✅ `authorName` | — | ⚠️ 人工录入 |
| 平台作者 ID | ✅ 榜单页/书籍页链接 | — | — | ✅ `page.authorId`（另有内部 `originalAuthors` ID，不用它作平台 ID） | — | ⚠️ 可录 |
| 状态/字数 | ✅ 书籍页（字数如 110.18 万） | ✅ `status` / `word_count` | ⚠️ 状态/字数不可靠 | ✅ 书籍页/目录 | — | ⚠️ 人工录入 |
| 平台分类/标签 | ✅ 主类·子类/标签 | ✅ `genre`/`subgenre`/`tags`/`facets` | ⚠️ 分类可能错标 | ✅ 分类 | — | — |
| 简介 | ✅ 书籍页 | ✅ `synopsis_zh` | ✅ 简介 | ✅ 书籍页 | — | ⚠️ 可录 |
| 首发日期/年份 | ✅ 书籍页 JSON-LD | ✅ `released`（带精度） | — | ✅ 书籍页 | — | ⚠️ 可录 |
| 当前指标（月票/推荐/粉丝等） | ⚠️ 仅书籍页明文月票/推荐；榜单页月票字体混淆 | ✅ `metrics` 数组，带 `key/value/period` | — | ⚠️ 书籍页部分计数 | — | — |
| 每日指标历史 | — | ✅ `/history`（2026-10-15 起） | — | — | — | — |
| 逐日名次历史 | ⚠️ 月榜逐月页面可拼月粒度 | ✅ `/rank-history`（按 board/channel，2026-10-15 起） | — | — | — | ✅ |
| 当前榜单 | ✅ 页面（按月份寻址） | ✅ `/{source}/rankings[/{board}]` | — | ✅ 书籍页 | — | — |
| 正文文本（整本 TXT 或章节页前缀） | —（官方页不抓正文） | — | ✅ 书籍页 TXT 下载链接（`txtarticle.php?id=...`） | ⚠️ 官方匿名仅前 10 章可读，不作为正文来源 | ✅ 本机语料来源（qishuxia 整本 / nhf2tj 章节页前 30 章前缀） | ✅ 人工导入整本 TXT |
| 官方付费/锁定章节 | ❌ 不请求、不解析（官方页只读元数据） | — | —（非官方 TXT 可能包含对应内容，仅本机保存不入库） | ❌ 不请求锁定章节 | — | — |
| 章节指纹 | — | — | — | — | ✅ 由切章产物计算 | — |

口径差异备注：

- DaoSearch 与起点页面存在缓存时间差：DaoSearch 单书每 6 小时更新，`refreshed_at` 必须随记录保存；起点页面是实时值。两者冲突时保留时间戳，不把不同时间的数值当同一时点。
- 起点页面「月票数」在榜单页被随机字体混淆；书籍页 `#monthCount` 为明文，可作交叉校验。
- 起点页面的主类·子类与 DaoSearch `genre/subgenre` 基本对应；标签集合不完全一致（实测 `神宠供应商`：起点标签为「丧尸/宠物/穿越/轻松」，DaoSearch 为「御兽流/轻松/宠物/航海/穿越」）。
- qishuxia 是第三方转载站：存在广告注入、分类错标、章节滞后；只能作为正文来源之一，不能当平台官方元数据来源。
- 番茄官方匿名网页只能读前 10 章（实测）；不尝试登录/绕过锁定，也不使用其锁定章节。

## 3. 各数据源

### 3.1 起点页面

#### 3.1.1 月票榜列表页

- 入口：`https://www.qidian.com/rank/yuepiao/`
- 历史月份模板：`https://www.qidian.com/rank/yuepiao/year{YYYY}-month{MM}-/`；实测 `year2020-month06-` 与 `year2026-month11-` 均可访问；当前 2026-12 页面标题为「2026年12月」。
- 分类段：`yuepiao/chn{N}/`；分页：`year{YYYY}-month{MM}-page{N}/`（第 1 页无后缀，`-page1/` 未验证）；每页 20 条。
- 实测 2026-12 月榜页面条目字段：名次（`rank-tag`）、`data-bid`、封面 URL、书名、作者名 + 作者 ID（`my.qidian.com/author/{id}/`）、两级分类、连载/完本、简介片段（`p.intro`）、最新章节标题/链接与更新时间（`p.update`）、字体混淆的月票数。
- 访问方式：`fetch`/`curl` 任意页面均返回 `202` + 约 209 字节挑战页；真实无头浏览器 `--headless --dump-dom` 正常渲染；`robots.txt` 同样被挑战页挡住。
- 月票数：`<span class="{随机字体类}">𘠎…</span>月票`，每次请求字体名/文件随机；本项目不还原榜单月票数。

#### 3.1.2 书籍详情页

实测 `https://www.qidian.com/book/1050460263/`（神宠供应商，浏览器返回约 200 KB DOM）：

- meta / Open Graph：`og:title`、`og:description`、`og:image`、`og:novel:category`、`og:novel:author`、`og:novel:status`、`og:novel:update_time`、`og:novel:latest_chapter_name`、`og:novel:author_link`（`/author/{id}/` 或 `my.qidian.com/author/{id}/`）。
- JSON-LD：`Book` 对象含 `name`、`url`、`identifier`（`QIDIAN_BOOK_ID`）、`author.name`/`author.url`、`genre`、`description`、`datePublished`、`dateModified`、`additionalProperty`（连载状态、最新章节）。
- DOM：`#bookName`、`.author`、`.update-time`、`.book-latest-chapter`、`.book-attribute`（状态、签约、VIP、分类/子分类）、`.intro`（作品说明）、`.count`（字数如 110.18 万字、总推荐、周推荐）、`#book-intro-detail`（简介）、`.all-label`（榜单标签、标签链接）、`#monthCount`（明文月票）、`#recCount`（周推荐票）、章节列表（318 个 `li.chapter-item`，其中 250 个带 `chapter-locked`）。
- 作者其他作品与封面 URL 也可读；不引入额外字段。

#### 3.1.3 目录页与章节页（不用于正文获取）

- 站点存在目录页 `/book/{bid}/catalog/`（卷级 `免费`/`VIP` 标记、逐章锁图标）与章节页 `/chapter/{bid}/{cid}/`（正文嵌入页面状态 `chapterInfo.content`）。
- **当前设计不抓取起点官方章节正文**：官方页只用于书目元数据/enrich；不请求章节页，不提供绕过登录/付费墙的能力。

#### 3.1.4 与 DaoSearch 交叉复核

- 历史月榜：起点 `year2026-month11-` 第 1 名「神宠供应商」与 DaoSearch `rank-history` 中 `yuepiao/overall` 2026-11-30 第 1 名一致。
- 当前月榜（2026-12）：起点页面前 9 名与 DaoSearch 快照顺序一致，第 10 名不同（起点 `1984：从川菜馆开始`，DaoSearch 快照第 10 为 `异度旅社`、第 11 为 `1984`）；双方刷新时间不同，说明时间差是主因。
- 单书对比（神宠供应商）：
  - 书名/作者/平台 ID/分类/状态一致（起点「连载」↔ DaoSearch `ongoing`）；
  - 字数：起点 110.18 万 vs DaoSearch 1,089,486；
  - 月票：起点 #monthCount 31,490 vs DaoSearch 30,898（快照 2026-12-14T15:15:05Z）；
  - 总推荐：起点 42.8 万 vs DaoSearch 425,902；
  - 章节：起点 318 章 vs DaoSearch 317 章（同一缓存时点）；
  - `latest_chapter`：DaoSearch 返回「第六十八章：镜月大鳄！」，起点为「第318章：再见了，我的挚友」——**DaoSearch 该字段存在质量问题，不作为章节进度依据**；
  - 标签集合不同（见上）。

#### 已知坑

- 非浏览器请求返回 202 挑战页；`robots.txt` 不可读；只靠保守限速、只取必要字段、手动单次运行自律。
- 历史月份页面可能不是字段级历史快照（简介、分类、字数会随当前数据更新）；只把月榜名次当历史事实。
- 分类 `chn{N}` 编号不连续；页面分类是展示分类。
- 月票数在榜单页字体混淆，不采。
- 官方页只读元数据；章节页不访问，不抓取正文。
- 新书方向按签约/未签约/新人作者拆分：`/rank/newbook/` 无效；`/rank/signNewBkAll/` 为签约新书榜、`/rank/pubnewbook/` 为未签约新书榜（DaoSearch 称公众作者新书榜）、`/rank/newauthor/` 为新人作者新书榜，页面均为本周阅读指数口径。

#### 未验证项

- 历史月份页面未来是否稳定不变。
- 其他榜单历史模板：实测 hotsales/readindex/recom/collect 的 `year{YYYY}-month{MM}-` 不按月份返回（返回当前榜/周榜），仅 `yuepiao` 支持历史月榜；其他平台官方榜单模板未逐一验证。
- 反爬策略未来变化。
- 番茄/起点其他账号登录态与付费内容（明确不采）。

### 3.2 DaoSearch API

#### 用途

结构化书目元数据、带 `period` 口径的指标、历史数据与名次（后续可扩展）；唯一覆盖 11 个平台的来源。

#### 获取方式与实测

- 文档页：`https://daosearch.io/developers?lang=zh`（浏览器可访问，更新日期 2026-12-09）；直接 curl 返回 403。
- Base：`https://daosearch.io/api/v1`；全部 GET，JSON。
- 鉴权：`Authorization: Bearer <key>`，密钥放 `.env.local` 的 `DAO_SEARCH_API_KEY`（不放 URL/仓库）；必须发送写明工具名的 `User-Agent`（本项目使用 `webnovel-opening-research/0.1` 或后续正式值）。
- 实跑日期：2026-12-15（UTC）。
- 实测 `/limits/me`（免费）：`limit: 2000`、`remaining: 1984`、`rate_per_minute: 60`、`resets_at: 2026-12-15T00:00:00Z`、`listed_free: 1000`。文档对早期账号有「前 7 天 2,000 点」与更新日志「前 14 天 1,000 点」两种说法，长期额度不能按 2,000/5,000 硬编码。

#### 已确认接口

| Endpoint | 点数/刷新 | 说明 |
| --- | --- | --- |
| `GET /sources` | 1 点 / 9 小时 | 11 平台、metric key 定义与 period、书库排序/筛选/档位、书单参数、统计；要求缓存一天 |
| `GET /books/{source}/{source_book_id}` | 1 点 / 6 小时 | 单书完整元数据；301 表示 moved；404 表示隐藏/不存在 |
| `GET /books?ids=...` | 1 点/本，最多 50 | 批量；`found`/`moved`/`not_found`；支持 ETag |
| `GET /search` | 5 点 / 6 小时 | `q` 或 `author`，`source`，`limit` 1–25 |
| `GET /{source}/books` | 5 点 / 15 分钟 | 书库筛选与排序，50/页；深页计费规则见文档 |
| `GET /{source}/genres` / `/{source}/tags` | 1 点 / 9 小时 | 分类/子分类、标签及作品数 |
| `GET /{source}/rankings` | 1 点 / 30 分钟 | 平台榜单列表（实测 11 平台共 255 项，其中起点 16 个榜；含分类频道、女频等） |
| `GET /{source}/rankings/{board}` | 5 点 / 30 分钟 | 最近一期榜单的一页（50 条），含 `position/previous_position/movement/change`、`metrics`；当前快照只有 `refreshed_at`，无 `periodKey` 或历史期 |
| `GET /books/{source}/{id}/history` | 1 点 / 1 小时 | 每日指标（2026-10-15 起；days 取整 7/30/90/365） |
| `GET /books/{source}/{id}/rank-history` | 1 点 / 1 小时 | 每日名次，按 `charts[].board/channel`，只含有记录的日期 |
| `GET /books/{source}/{id}/details` | 1 点 / 6 小时 | `author_card`、`honours`、`hall_of_fame`、`breakout`、`milestones`、`characters`、`adaptations`、`dates`、`circle`、`figures` 等 |
| `GET /books/{source}/{id}/similar` | 1 点 / 6 小时 | 平台相似作品，最多 20 |
| `GET /books/{source}/{id}/novels-like` | 5 点 / 6 小时 | 最多 200、50/页 |
| `GET /books/{source}/{id}/comments` | 5 点 / 6 小时 | 20/页，每种排序最多 5 页；不含作者信息 |
| `GET /books/{source}/{id}/editions` | 1 点 / 6 小时 | 仅番茄；其他平台 `not_supported` |
| `GET /{source}/booklists` / `/{source}/booklists/{id}` / `.../history` | 5/5/1 点 | 书单列表、单书单、每日数据 |
| `GET /limits/me` | 免费 | 当日额度、重置时间、速率、`listed_today` |
| `GET /me/history` | 1 点 | 账号浏览历史 |

#### 字段实测

- 响应外层：`{data, page?}`；文本字段为 `{en, zh}`；缺失为 `null`；时间为 RFC 3339 UTC。
- 单书响应字段（实测 `神宠供应商`）：`source`、`source_book_id`、`url`、`source_url`、`title{en,zh}`、`author{en,zh}`、`cover_url`、`synopsis_en`、`synopsis_zh`、`genre{en,zh}`、`subgenre{en,zh}`、`tags[{en,zh}]`、`facets[{key,label,value,value_label}]`、`status`、`word_count`、`chapter_count`、`latest_chapter`、`latest_chapter_en`、`updated_at`、`refreshed_at`、`released{date,precision,estimated,from_source,earlier_copy}`、`metrics[{key,label,value,period}]`、`source_comment_count`、`source_rating_count`、`rankings[{board,board_label,board_zh,channel,position,url}]`、`booklist_count`、`availability{state,since}`、`also_on[]`、`other_names[]`、`english_translation`、`licences`、`translated_by`、`pace`、`mature`、`similar_url`、`novels_like_url`、`comments_url`、`rank_history_url`、`history_url`、`details_url`。
- 实测 `status` 值为 `ongoing`、`completed`（与文档示例的 `completed` 一致；需映射到本项目 `serializing/completed/unknown`）。
- 实测 `metrics` 示例（起点）：`monthly_votes(month)`、`recommendation_votes(all_time)`、`fans(all_time)`；`/sources` 还列出 `collections(all_time)`。番茄：`reads(current)`、`reads_all_time(all_time)`、`shelves(current)`、`score(period=null)`、`listens(current)`；其他平台有 `week` 等 period。
- 实测 `rank-history` 示例（`神宠供应商`，days=30）：`from: 2026-11-15`、`to: 2026-12-14`，`charts` 含 `yuepiao/overall`、`yuepiao/chn12`、`hotsales`、`recom` 等；每日 `day/position`，缺失日期不补。
- 实测 `history`（days=7）：每日 `day/changed/metrics/chapter_count/extras`；`extras` 含 `bss_recom_total` 等。
- 实测 `details`：`author_card` 含 `pen_name/bio/tier/book_count/followers/badges/...`，**不含平台作者 ID**；`honours` 36 条；`hall_of_fame`、`breakout`、`milestones`、`circle`、`figures` 等。
- `/sources` 实测 11 平台：`qidian`、`fanqie`、`jjwxc`、`faloo`、`qimao`、`zongheng`、`seventeenk`、`sfacg`、`ciweimao`、`changpei`、`shuqi`；qidian 统计 967,279 本书；fanqie 2,969,959 本（as_of 2026-12-14）。

#### 番茄总榜（2026-12-19 实测，本机接入口径）

- 官方网页 `/rank` 只有 4 个榜单家族（男/女频 × 阅读榜/新书榜）拆分的 74 个分类榜、无总榜（见 3.4）；手机端口径总榜经 DaoSearch 提供。
- `GET /fanqie/rankings`（1 点 / 30 分钟）实测返回 9 个榜：`reading`（阅读榜，depth 64，16 个频道含全部/都市/现代言情/古代言情/玄幻/科幻末世/东方玄幻/奇幻仙侠/架空/穿越/系统/重生/打脸/衍生/都市脑洞/玄幻脑洞）、`recommend`（推荐榜，15）、`peak`（巅峰榜，30）、`darkhorse`（黑马榜，64）、`newbook`（新书榜，16）、`following`（追更榜，16）、`friends`（书友榜，16）、`completed`（完本榜，16）、`gifts`（礼物榜，40）。本机只接 `reading` / `newbook` / `following` / `completed` 四榜的 `channel=0`（全部）。
- `GET /fanqie/rankings/{board}`（5 点 / 30 分钟）每页 50 条，按响应 `page.next_url` 翻页；实测四榜条数：reading 64（2 页）、newbook 16、following 16、completed 16；`refreshed_at` 约 2026-12-19T04:00Z；只有当前快照，无 `periodKey` 或历史期。
- 条目字段：`position`、`previous_position`、`movement`、`change`、`book.source_book_id`、`book.title.zh`、`book.author.zh`、`book.genre.zh`、`book.status`（`ongoing` / `completed`）、`book.word_count`、`book.url`（DaoSearch 单书链接）、`book.metrics`、`book.updated_at`；**无作者平台 ID**。
- `book.source_book_id` 即番茄平台书籍 ID（19 位字符串，不能转 Number）；实测 `7617740782291651646` 与番茄官方页 `https://fanqienovel.com/page/7617740782291651646` 的 `page.bookId` 一致（官方页另有 `authorId = 1777232844959752`，需 enrich 时补）。书名可能变动，身份一律用 `(fanqie, source_book_id)`，`title.zh` 只作当次快照 `platformTitle`。
- 落地口径：`sourceKind=api`；四榜 `periodType=rolling`，快照键为采集当日 Asia/Shanghai `YYYY-MM-DD`；字段映射与校验按 `docs/design/10-pipeline.md` §8.2；rank 记录写 `metricKey/metricValue=null`；缺作者平台 ID 且名称未命中已有作者时，书目草稿生成 `authors: []` 并备注「作者待补」。

#### 已知坑与条款

- `status`、`period` 与现有 schema 不一致（见 `docs/db/10-db-library.md` 映射）。
- 番茄总榜仅当前快照、无历史期；书名可变，不按书名识别；DaoSearch 榜单条目无作者平台 ID。
- `latest_chapter` 实测与平台不符（见 3.1.4），不单独作为章节进度依据。
- 缺失验证：`rank-history` 分类频道、`/details`、书单、评论等未纳入当前核心接入。
- 使用条款（第 4 版，2026-11-12 生效）：
  - 免费面向个人、研究和社区工具；商业用途需事先许可；
  - 保存或展示超过 20,000 本书需许可；每个项目一个账号一个密钥，不得分散多账号；
  - 展示数据的页面必须在书旁附 DaoSearch 该书链接；遵守限额；缓存获取内容；
  - 禁止转发原始 API、批量复制书库、用于训练；不得在付费墙后展示或放强制/插屏广告；
  - 评论可用于分析、附链接简短引用，不得汇编或反查作者；
  - 密钥不得进入公开网页或仓库；必须发送工具名 User-Agent；
  - 学术研究允许对固定样本每日采集快照；按格式引用 DaoSearch (daosearch.io) 与获取日期。
- 响应头：`RateLimit-Limit`、`RateLimit-Remaining`、`RateLimit-Reset`；200 响应带 ETag；304 免费但计入每分钟请求数。

### 3.3 qishuxia.com（奇书网）

#### 用途

非起点（番茄）样本与兜底的第三方正文来源；不作为平台官方元数据来源。

#### 获取方式（实测）

- 首页 `https://www.qishuxia.com/` 直接 curl 返回 `403`（110 字节）；真实无头浏览器可访问；页面编码 **GBK**；`robots.txt` 浏览器可读为 `User-agent: * Allow: /`。
- 搜索表单（已实测）：首页搜索表单 `POST /modules/article/search.php`，字段 `searchkey`（输入框 `id=keyWord`，占位「可搜书名和作者，请您少字也别输错字。」），搜索按钮为 `type=button`（由页面脚本提交），需经真实无头浏览器填写并点击提交（结果页 URL 仍为 `/modules/article/search.php`，无查询参数）；页面与搜索页均为 GBK。
- 搜索结果结构（已实测）：`ul.txt-list.txt-list-row5 > li`，每行 `span.s1` 分类（如 `[科幻灵异]`）、`span.s2 a` 书名与书页链接 `https://www.qishuxia.com/book/{id}/`、`span.s3 a` 最新章节、`span.s4` 作者、`span.s5` 更新时间（`MM-DD`）；不含连载状态/字数；搜索「捞尸人」返回 11 条，其中 3 条同名不同书号/作者（`49375` 纯洁滴小龙、`344011` 歌舞未央、`53192` 陈十三），候选必须按书名+作者核对并由人工确认。未验证项：分页是否存在、无结果时是否仍渲染列表容器（或直接无容器）、30 秒间隔报错文案与所在阶段（本地计时外需保留 1008 兜底）。
- 搜索限流：**两次搜索间隔少于 30 秒会报错**（实测提示「两次搜索的间隔时间不得少于 30 秒」）。
- 书籍页 `/book/{id}/`：封面、书名、作者、最后更新、简介、最新章节、完整目录链接，并含整本 TXT 下载链接（实测 `诡秘之主` 书页：`<a href="/modules/article/txtarticle.php?id=181483">TXT下载</a>`）。
- TXT 下载 `/modules/article/txtarticle.php?id={id}`：`Content-Disposition: attachment`；响应头写 `text/plain;charset=UTF-8`，**实际字节是 GBK**（`TextDecoder('gb18030')` 可正常解码）。
- 实测整本 TXT 样本（`诡秘之主` `/book/181483/`）：经浏览器下载行为（CDP）取得 `诡秘之主.txt`，10,041,452 字节、GB18030 解码后约 556 万字；行尾为 `\r\r\n`；前 278 章标题带序号前缀（` 1 第1章 绯红`），后续标题为 `第X章`；全文识别 1364 个标题但存在 43 处序号断开、5 个标题重复超过 2 次，并夹有 `最快更新阅读，请访问 请收藏本站阅读最新小说!` 等广告行。前 30 章（约 9.8 万非空白字符）连续完整。
- 实测 `诡秘之主` 书页文件大小约 137 KB；`--dump-dom` 直接访问 TXT 下载链接会 `ERR_ABORTED`，必须经浏览器下载行为取得字节。
- 旧章节页 `/book/{id}/{chapterId}.html`（正文在 `#content`）仍存在，但当前设计不再逐章抓取。

#### 已知坑

- 第三方转载站，版权与内容质量风险：版本滞后、错分类、广告注入、章节缺漏或乱序、重复标题。
- 搜索 30 秒间隔；直接请求 403；TXT 响应 charset 误标；HTML 页面 GBK。
- 不提供平台作者 ID，仅有作者名。
- 只用于本地研究语料，不入库、不进静态产物；整本 TXT 经 raw 清洗管线处理（通用规则 + qishuxia profile），不做章节重排/合并/去重；切章判据只作用于开头连续前缀。

### 3.4 番茄官方网页（仅元数据核查）

- 书籍页 `https://fanqienovel.com/page/{bookId}` 用真实无头浏览器可访问（实测 `十日终焉` 7143038691944959011，约 666 KB HTML）。
- 页面内嵌完整目录 JSON（`__INITIAL_STATE__` 中 `chapterListWithVolume`）：`itemId`、`needPay`、`title`、`isChapterLock`、`isPaidPublication`、`isPaidStory`、`volume_name`、`realChapterOrder`、`firstPassTime`。
- 实测 `十日终焉` 1496 章：**前 10 章 `isChapterLock: false`，第 11 章起 `isChapterLock: true`**（`needPay` 均为 0）；第 1 章 `/reader/{itemId}` 可读正文。
- 书籍页可取得作者名与平台作者 ID：`page.authorId`（`66292947550`）与 JSON-LD `author.url`（`https://fanqienovel.com/author-page/66292947550`）；另有 `originalAuthors[].AuthorId` 为内部 ID，不作为平台作者 ID。
- 官方网页榜单 `/rank` 实测只有 4 个榜单家族（男频阅读榜/男频新书榜/女频阅读榜/女频新书榜）拆分的 74 个分类榜，无总榜、礼物榜、推荐榜；每榜 SSR 仅前 10 条，同源 API `/api/rank/category/list` 可取 top100，但书名/作者为 PUA 字体混淆（需逐本 `/api/book/info` 或字体映射解码）；`category_id=0` 返回空列表、`-1` 返回空榜、省略返回「分类类型错误」。番茄总榜改由 DaoSearch API 获取（见 3.2）。
- 结论：匿名网页不足以取得 30 章，且不尝试登录/绕过锁定；只用于元数据/作者 ID 核对与分类榜核实（不访问锁定章节）。

### 3.5 so-novel 参考评估

本机 `C:\projects\so-novel`（v1.12.1，commit `88de8b6`，GitHub `freeok/so-novel`）：

- 许可证 **AGPL-3.0**；不得复制代码/规则/模板到 MPL-2.0 仓库；本地外部运行也需注意 AGPL 边界与分发义务。
- 规则文件共 31 个站点（`main.json` 13、`rate-limit.json` 4、`no-search.json` 3、`proxy-required.json` 5、`cloudflare.json` 6），全部是第三方转载/笔趣阁类站点；**无起点官方、无番茄官方、无 qishuxia**；`qidian` 仅用于封面更新（需手工 cookie）。
- CLI 仅 `--url` 全本下载 + `--ext`（txt/epub/html/pdf）；章节范围只在 TUI 交互；默认 EPUB；无断点续传；不满足“只取前 30+ 章”的非交互自动化。
- 采集方式与本项目硬约束冲突：随机 User-Agent（`RandomUA.generate()`）、代理、`cf-bypass` 绕 Cloudflare；不是真实无头浏览器；不使用 Playwright（与约束无关）。
- 启动时无条件向硬编码 Cloudflare Workers 地址上报用户名、主机名、MAC、本地 IP、系统版本等（`Main.java:68` → `ClientReportRepository.report()`）。
- 本机源码 checkout 无构建产物、无 `mvn`；需 JDK 21 + Maven 构建或下载 release。
- 结论：**仅作架构参考**（规则化、限速/重试、清洗、TXT 合并思路），不集成、不作为下载源；不把规则文件引入仓库。

### 3.6 本地语料

- 原始字节或前缀文本：`data/raw-novel/{slug}.source`（不入 git），只读保留下载/上传原件或章节页来源提取拼接的前缀文本。
- 清洗后工作底稿：`data/raw-novel/{slug}.txt`（不入 git），UTF-8/LF，保留整本内容（仅去站点噪声与规范化标题）。
- 切章样本：`data/preprocess-novel/{slug}/01.txt … 30.txt`（不入 git）+ `_report.json`；切章只读取 `{slug}.txt` 从第 1 章起覆盖样本的连续前缀。
- 编码链（固定顺序）：
  1. BOM 嗅探（UTF-8 / UTF-16LE）；
  2. `TextDecoder('utf-8', { fatal: true })` 试探；
  3. 失败回落 `gb18030`（WHATWG 规定 GBK 的 decoder 即 GB18030；覆盖 GBK/GB2312）。
- 获取/清洗/样本状态：`data/raw-novel/{slug}.meta.json`（不入 git）：记录每次获取/清洗/切章尝试 `qualified` / `unqualified`、原因、来源、时间、原件与清洗后哈希、清洗规则版本与报告摘要；只有合格且切章判据通过的书写入切章相关事实字段（`novelSource`/`chapters`）；`book`/`author` 元数据可先由榜单或 DaoSearch 入库为书目草稿。
- 已知坑：整本清洗底稿不代表平台全书字数的统计口径；`novel_source.chapterCount` / `totalCharCount` 描述参与切章的连续前缀（从第 1 章起覆盖样本），前缀之后的尾部不参与判据。

### 3.7 手工录入

- 补零散上榜记录与人工导入正文（`--from`）。
- 人工导入同样走 raw 清洗管线（通用 profile）：`.source` 保留原始字节或前缀文本、`.txt` 为清洗底稿 + 本地 meta + 切章校验；`source` 标为 `manual`；不合格也可记录。
- `rank` 可为空；`sourceKind=manual` 与其他来源并存，读取侧需显式区分。

### 3.8 年后小说网（nhf2tj.com，章节页前缀来源）

- 书籍页 `https://www.nhf2tj.com/{bookId}/` 用真实无头浏览器可访问（无需登录、未遇 Cloudflare）；实测收录《我在精神病院学斩神》`/70066530/`（2031 章）、《十日终焉》`/700015167/`（1163 章）、《异兽迷城》`/700011851/` 等番茄热门书。
- 只有章节页，无整本 TXT 下载链接；目录按 100 章分页；书页顶部先列最新章节，随后才是从第 1 章起的目录（实测目录容器为 `#list` 下的 `dl > dd > a`，最新章节在 `#info` 区域）；章节页如 `/70066530/74897351.html` 可直接读到纯文本正文（无 PUA 字体混淆），标题在 `h1.bookname`（带 `（1/1）` 后缀），正文容器为 `#content` / `#booktxt`，正文 DOM 外夹有站点导航/推荐/广告文本，需按容器提取。
- 站内搜索表单 `GET /search/?searchkey=...` 本次实测返回空页 → 搜索能力**未核实**，适配器初版不提供 `search`，只支持手动书籍页 URL。
- 实测书页 `#list` 顶部先列最新章节（如番外、周平篇）与分页链接，之后才是第 1 章起目录（`第1章` 位于 `下一页` 之后），解析必须先定位第 1 章锚点再顺序读取，不能取容器首条链接。
- 适配器口径：`id=nhf2tj`、`label=年后小说网`、`cleanProfileId=generic`；从第 1 章起顺序取前 min(30, 可用章数) 章拼接为 UTF-8 前缀文本作 `.source`；每次页面请求按 20 次/分限速，逐章失败重试一次，任一章节仍失败则整次失败不覆盖上一版；文案与错误不含站点名。
- 站点声明内容来自搜索引擎转码、仅作宣传展示；属于第三方转载站，仅用于本地研究语料，不入库、不进静态产物。

### 3.9 爱下电子书（ixdzs8.com，仅人工浏览器可访问）

- 用户正常桌面浏览器可访问（有搜索、排行、分类、完本等入口）；**无头 Chrome** 因 UA 为 `HeadlessChrome/...` 被站点（Tengine）直接返回 403；**有头 Chrome 全新临时 profile**（普通 Chrome UA）返回 `Loading...` 后 `Access denied.`，说明站点还有 UA 之外的 JS/Cookie/会话或自动化环境校验（具体依赖**未核实**）。
- 按项目约束不伪造 UA、不解析/绕过站点校验、不维护 cookie 池，因此不接入自动化适配器；用户在其正常浏览器中下载的整本 TXT 可走现有后台上传或 CLI `--from`（来源记为 `manual`）。

## 4. 来源分工建议

| 字段 | 首选源 | 兜底/交叉校验 | 冲突处理 |
| --- | --- | --- | --- |
| 历史月榜名次 | 起点月票榜页面 | 手工录入 | 页面为准；手工只补页面取不到的月份/榜单 |
| 书目元数据 | DaoSearch `/books/{source}/{id}` | 起点官方书籍页 | 缺字段由页面补；冲突不覆盖，保留时间戳/原值；**书名优先级**见下 |
| 书名 canonical `book.title` | 人工确认值（若有） | 官方平台当前书籍页 > DaoSearch `title.zh` > qishuxia > 榜单快照 | 自动脚本不覆盖已有 `book.title`；差异名进 `book.altTitles`；`rank_record.platformTitle` 保留历史原值 |
| 作者名 | 官方书籍页/榜单页 | DaoSearch `author.zh`、qishuxia 页面 | 平台作者 ID 优先；同名冲突人工确认 |
| 平台作者 ID | 起点榜单/书籍页链接；番茄官方书籍页 `page.authorId` | 人工录入 | 无 ID 时需人工或官方元数据补 |
| 标签/分类 | DaoSearch `genre/subgenre/tags` | 起点书籍页标签/分类 | 不自动合并不同 taxonomy；保留原值 |
| 当前指标 | DaoSearch `metrics`（带 period） | 起点书籍页明文月票/推荐 | 保存 `observedAt/refreshed_at`；不跨时点比较 |
| 逐日名次/指标历史 | DaoSearch `/rank-history`、`/history`（后续扩展） | — | v1 核心接入不做；后续按通道模型扩展 |
| 正文（非官方） | qishuxia 适配器（真实浏览器下载整本 TXT）；nhf2tj 适配器（真实浏览器逐章取前 30 章前缀，手动 URL） | 人工上传/`--from` 导入（含爱下电子书等手动下载的 TXT） → 同一 raw 清洗管线 | 只存本机不入库；整本或前缀清洗后只对开头连续前缀切章与判据；不合格标记 unqualified 可重获取 |
| 起点官方章节正文 | ❌ 不抓取（官方页只读元数据/enrich） | — | 不请求章节页，不提供绕过登录/付费墙能力 |
| 章节指纹/派生指标 | 本地切章产物 | — | 由切章与派生步骤写入事实源 |

统一规则：

1. 外部记录带来源标记与时间；冲突不覆盖，保留多值或记录冲突待确认。
2. 跨源比对只在同口径（同 metric key/period/榜单/月份/时点）下进行。
3. `book.id` 是本项目存储主键；`(platformId, platformBookId)` 是外部唯一键；不单独维护 `book_id → book_name` 映射表，`book.title` 即当前书名权威值。
4. 正文红线：起点官方页只读元数据，不抓取章节正文；非官方渠道整本 TXT 或章节页来源的开头连续前缀文本只落本机 `data/raw-novel/`（不入库、不进静态产物），经 raw 清洗管线处理后，样本只取从第 1 章起连续覆盖样本的连续前缀；不提供绕过登录/付费墙的抓取。

## 5. 命令

```bash
pnpm data:sources                          # 同步 DaoSearch /sources → platforms.json（缓存 24h）
pnpm data:enrich --book <slug>             # DaoSearch 核心元数据/metrics 补齐与归因链接
pnpm data:ranks --board qidian-monthly-ticket --period 2026-11 --top 100
pnpm data:books --from-rank "书名" --slug <slug>
pnpm data:download --book <slug> --url <bookUrl>          # 按 URL 自动匹配来源适配器；--source qishuxia 可选强制指定
pnpm data:download --book <slug> --from <local.txt>
pnpm data:split --book <slug>
pnpm data:annotate:import --book <slug> --file <draft.json>   # 外部草稿校验导入
```

- 起点按榜横切：`year{YYYY}-month{MM}-` + 分页，历史可回溯到 2020-06，仅月粒度、仅起点；
- DaoSearch 核心接入：`/sources`、`/books/{source}/{id}`（及批量）、番茄总榜 `/fanqie/rankings/{reading|newbook|following|completed}`、归因链接；`rank-history`/`history`/`details` 延后；
- 下载范围：非官方来源整本 TXT 经真实浏览器下载并清洗，或章节页来源经真实浏览器顺序读取第 1 章起最多前 30 章并拼接为前缀文本清洗；`.source` 保留原件或前缀文本、`.txt` 保留整本或前缀清洗底稿；切章只取从第 1 章起连续覆盖样本（`30 章 OR ≥100000 非空白字`，硬上限 112000，跨线章节完整保留）的前缀；
- 获取/清洗/样本状态写 `data/raw-novel/{slug}.meta.json`；重新获取/导入入口可重复执行，失败不覆盖上一版可用原件与工作底稿。

## 6. 合规与边界

| 约束 | 具体要求 |
| --- | --- |
| 原文不入库 | `data/raw-novel/**`（含 `.source`、`.txt`、`.meta.json`）与 `data/preprocess-novel/**` 均不进 git、不进数据库、不进静态产物 |
| 静态产物不含原文 | 只允许元数据、指标、名次、章节指纹与受限引文 |
| 引文上限 | 单条 ≤100 字；单本累计 ≤3000 字且 ≤正文 3% |
| 起止边界 | 起点官方页只读元数据，不抓取章节正文；非官方整本 TXT 或章节页前缀只落本机，不做章节自动修复；样本只取从第 1 章起连续覆盖样本的前缀 |
| 采集手段 | 只经真实无头浏览器（整本 TXT 经浏览器下载行为取得；章节页来源逐章读取、最多前 30 章、约 3 秒/次）；不伪造 UA、不解析挑战脚本、不维护 cookie 池、不引入 Playwright；默认保守限速、手动单次运行 |
| DaoSearch 条款 | 每本展示数据的书附 DaoSearch 链接；发送工具名 UA；密钥不进仓库/公共页面；遵守限额与缓存；禁止转发 API/批量复制/训练；商业用途与 >20,000 本需许可；学术固定样本采集允许并需引用 |
| qishuxia / nhf2tj / 第三方 | 仅本地研究语料，不入库；整本 TXT 或章节页前缀文本经 raw 清洗管线与切章校验；接受其转载版权风险由研究者自行判断 |
| so-novel | 仅参考；AGPL-3.0 代码/规则不复制；不集成外部程序、不引入其遥测 |
| 项目许可证 | MPL-2.0：根 `LICENSE`、各 `package.json` 声明、README 说明；无逐文件头部 |

## 7. 未验证清单

### 阻塞/待核查项

| # | 未验证项 | 影响 | 解除条件 |
| --- | --- | --- | --- |
| 1 | 起点历史月份页面长期稳定性 | 历史月榜存档可信度 | 隔期复抓同一 URL 比对 |
| 2 | 其他平台官方榜单历史模板 | 可采榜单种类 | 逐平台实测；起点除月票榜外已实测 year-month 不按月份返回 |
| 3 | 番茄官方网页登录后的正文可读性 | 制定官方正文红线边界 | 需登录实测；当前不绕过锁定；匿名仅有前 10 章；本项目不抓取官方正文 |
| 4 | qishuxia 非官方热门书整本 TXT 覆盖率与质量 | H3 番茄样本可得性 | 对样本候选逐本验证书页链接、下载、清洗与开头前缀切章 |
| 5 | DaoSearch 长期额度（7/14 天后的实际点数） | 长期采集容量 | 账号到期后查 `/limits/me` |
| 6 | DaoSearch 其他接口完整字段（`rank-history` 分类频道、`details` 等） | 后续扩展模型 | 已在调研样例中部分实测；按后续任务逐个固化 |

### 非阻塞项

| # | 未验证项 | 影响 |
| --- | --- | --- |
| 7 | 起点 `page{N}` 越界表现 | 已有上限 500 / `page25` 实测存在，越界未测 |
| 8 | qishuxia 书籍页/整本下载限速阈值 | 下载器按保守限速（20 次/分）；搜索 30 秒间隔仍为站点限制 |
| 9 | 起点反爬策略升级 | 页面结构或访问方式变化时采集器需更新 |
| 10 | GB18030 探测实际命中率 | 编码链是否需扩展；qishuxia 整本 TXT 已实测 GBK 可被 gb18030 解码 |

已解除的旧阻塞项：DaoSearch 密钥已获取并实跑核心接口；`/sources` 已返回 11 平台；`rank-history` 覆盖榜单/频道已实跑；榜单列表/单个榜单已实跑确认只给最近一期快照；`year{YYYY}-month{MM}-` 模板通用性已实测成立（2020-06、2026-11、2026-12）；起点其他榜单 year-month 模板已排除（仅月票榜支持历史）。
