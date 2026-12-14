# 10 数据源

## 1. 一句话摘要

本项目的数据由六类来源拼成：起点榜单与书籍页面（历史月榜快照、官方元数据、免费章节正文）、DaoSearch 只读 API（结构化书目元数据与 metric 指标）、qishuxia.com（非起点样本与兜底的第三方正文来源）、番茄官方网页（仅元数据，匿名只能读前 10 章）、本地私有语料（正文，不入库）、手工录入（补零散无来源记录）。凡是正文，一律不落库、不进 git、不进静态产物；付费/订阅章节永不请求。

### 数据源总览

| 数据源 | 覆盖数据 | 获取方式 | 鉴权 | 限额/节奏 | 验证状态 |
| --- | --- | --- | --- | --- | --- |
| 起点榜单页 | 历史月榜名次、书名、作者、主类·子类、简介片段、最新章节、更新时间、状态、封面；月票数被字体混淆 | 真实无头浏览器抓 HTML，URL 模板 | 无 | 页面无公开限额，保守 20 次/分 | 已实测（2026-12-14） |
| 起点书籍/目录/章节页 | 官方元数据（字数、推荐、标签、简介、首发日期、章节数等）；免费/VIP 标记；免费章节正文 | 真实无头浏览器，逐页读取；非浏览器请求返回 202 挑战页 | 匿名可读免费内容；VIP 需订阅 | 同上；VIP 不请求 | 已实测免费章节；VIP 仅看元数据标记 |
| DaoSearch API | 书目元数据、当前指标、每日指标历史、逐日名次、来源说明、分类标签、榜单、书单等 | HTTPS GET，JSON | `Authorization: Bearer <key>` + 工具名 User-Agent | 60 次/分/账号；新账号当前实测 2,000 点/天；默认 5,000 点/天；8 并发；API 全局 100 万点/天 | 已实跑（21 个接口文档与核心接口响应） |
| qishuxia.com（奇书网） | 第三方转载书籍的目录、章节正文、整本 TXT | 真实无头浏览器；直接 curl 返回 403；搜索表单 POST | 无（公开站点） | 搜索间隔 ≥30 秒；页面未知，按保守节奏 | 已实测书籍页/章节页/TXT |
| 番茄官方网页 | 书籍页元数据（书名、作者名与作者 ID、目录、章节锁定标记）；第 1 章正文 | 真实无头浏览器 | 匿名 | 未测试节流；仅元数据使用 | 已实测（2026-12-15） |
| 本地语料 | 章节正文、章节指纹 | 本地文件读取 | 无 | 无（本地磁盘） | 格式约定已定，下载器设计中 |
| 手工录入 | 零散上榜记录、无来源记录、人工导入正文 | 直接写文件/`--from` 导入 | 无 | 无 | 约定已定 |

## 2. 字段 × 数据源矩阵

行 = 数据类别，列 = 数据源。`✅ 可取`；`⚠️ 部分`；`— 不可取`。

| 数据类别 | 起点页面 | DaoSearch API | qishuxia | 番茄官方网页（匿名） | 本地语料 | 手工录入 |
| --- | --- | --- | --- | --- | --- | --- |
| 书名（中文） | ✅ 榜单页/书籍页 | ✅ `title.zh` | ✅ 页面标题 | ✅ `bookName` | — | ⚠️ 人工录入 |
| 曾用名/别名 | — | ✅ `other_names` | — | — | — | ⚠️ 可录 |
| 作者名 | ✅ 榜单页/书籍页/目录页 | ✅ `author.zh` | ✅ 页面 | ✅ `authorName` | — | ⚠️ 人工录入 |
| 平台作者 ID | ✅ 榜单页/书籍页链接 | — | — | ✅ `page.authorId`（另有内部 `originalAuthors` ID，不用它作平台 ID） | — | ⚠️ 可录 |
| 状态/字数 | ✅ 书籍页（字数如 110.18 万） | ✅ `status` / `word_count` | ⚠️ 状态/字数不可靠 | ✅ 书籍页/目录 | — | ⚠️ 人工录入 |
| 平台分类/标签 | ✅ 主类·子类/标签 | ✅ `genre`/`subgenre`/`tags`/`facets` | ⚠️ 分类可能错标 | ✅ 分类 | — | — |
| 简介 | ✅ 书籍页 | ✅ `synopsis_zh` | ✅ 简介 | ✅ 书籍页 | — | ⚠️ 可录 |
| 首发日期/年份 | ✅ 书籍页 JSON-LD | ✅ `released`（带精度） | — | ✅ 书籍页 | — | ⚠️ 可录 |
| 当前指标（月票/推荐/粉丝等） | ⚠️ 仅书籍页明文月票/推荐；榜单页月票字体混淆 | ✅ `metrics` 数组，带 `key/value/period` | — | ⚠️ 书籍页部分计数 | — | — |
| 每日指标历史 | — | ✅ `/history`（2026-10-15 起） | — | — | — | — |
| 逐日名次历史 | ⚠️ 月榜逐月页面可拼月粒度 | ✅ `/rank-history`（按 board/channel，2026-10-15 起） | — | — | — | ✅ |
| 当前榜单 | ✅ 页面（按月份寻址） | ✅ `/{source}/rankings[/{board}]` | — | ✅ 书籍页 | — | — |
| 免费/付费标记 | ✅ 目录页卷级 + 逐章锁图标；书籍页 `chapter-locked` | — | — | ✅ 目录 `isChapterLock`/`needPay`/`isPaidPublication`/`isPaidStory` | — | — |
| 免费章节正文 | ✅ 浏览器可读免费章节（实测第 1 章） | — | ✅ 章节页 `#content`；整本 TXT | ⚠️ 实测仅前 10 章解锁（`isChapterLock:false`） | ✅ 唯一入库之外来源 | — |
| 付费/订阅章节 | ❌ 不请求、不解析、不落盘 | — | — | ❌ 不请求锁定章节 | — | — |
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

#### 3.1.3 目录页与章节页

- 目录页 `/book/{bid}/catalog/`：按卷分组，卷头标注 `<span class="free">免费</span>` 或 `订阅本卷` + `<span class="vip">VIP</span>`；章节条目 `li > h2.book_name > a`，`title` 属性含「书名 章节名 首发时间 章节字数」；锁定章节条目带 `<em class="iconfont ...">` 锁图标（免费条目没有）。
- **必须按章节判断，不能只看卷头**：实测 `诡秘之主` VIP 卷内也存在未锁定条目（第 2 卷 85 条中 84 条锁定；第 9 卷 54 条中 41 条锁定）。
- 实测 `神宠供应商`：318 章，第一卷 68 章免费，第二卷 250 章 VIP；`请勿高考时渡劫` 免费卷 75 条（含「欢迎收藏」30 字、「上架感言加月票抽奖」875 字）；`诡秘之主` 免费卷 130 条（含「上架感言」）。免费卷会混入公告/感言等非正文条目。
- 章节页 `/chapter/{bid}/{cid}/`：免费章节无需登录，正文嵌入页面状态（`chapterInfo.content`，`isLogin:0`、`isBuy:0`、`vipStatus:0`、`wordsCount`）并渲染在 DOM；VIP 章节页面不访问。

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
- 免费卷包含公告/感言、短章；下载前需按规则排除，不计入 30 章也不计入下载范围。
- VIP 卷内也可能有未锁定条目；下载策略是最严格的白名单：只取免费卷内无锁章节、逐章连续，不跳卷跳章。

#### 未验证项

- 历史月份页面未来是否稳定不变。
- 其他榜单（畅销/留存/阅读指数等）是否支持 `year{YYYY}-month{MM}-` 历史模板。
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
| `GET /{source}/rankings` | 1 点 / 30 分钟 | 平台榜单列表（起点 21 个榜：含分类频道、女频、深度等） |
| `GET /{source}/rankings/{board}` | 5 点 / 30 分钟 | 最近一期榜单的一页（50 条），含 `position/previous_position/movement/change`、`metrics` |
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

#### 已知坑与条款

- `status`、`period` 与现有 schema 不一致（见 `docs/db/10-db-library.md` 映射）。
- `latest_chapter` 实测与平台不符（见 3.1.4），不单独作为章节进度依据。
- 缺失验证：`rank-history` 分类频道、`/details`、书单、评论等未纳入 v1 核心接入（Q8=A）。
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
- 搜索表单：`POST /modules/article/search.php`，字段 `searchkey`；页面编码 GBK，需经浏览器表单提交；**两次搜索间隔少于 30 秒会报错**（实测提示「两次搜索的间隔时间不得少于 30 秒」）。
- 书籍页 `/book/{id}/`：封面、书名、作者、最后更新、简介、最新章节、完整目录（链接 `/book/{id}/{chapterId}.html`）。
- 章节页 `/book/{id}/{chapterId}.html`：正文在 `#content`（`<br>` 分段，`&nbsp;` 缩进，可能夹带站内广告文本）。
- TXT 下载 `/modules/article/txtarticle.php?id={id}`：同源浏览器 fetch 可下载，`Content-Disposition: attachment`；响应头写 `text/plain;charset=UTF-8`，**实际字节是 GBK**（用 `TextDecoder('gbk')` 可正常解码；UTF-8 解码乱码）。
- 实测样本：
  - `神宠供应商` `/book/430632/`：132 章，最后更新 2026-10-17，起点为 318 章（2026-12-14）；分类错标「网游竞技」；第 1 章标题/正文与起点一致；正文中有广告注入（如 `斗破苍穹` 第一章正文夹带「武动乾坤。」）；
  - `十日终焉` `/book/42586/`：作者「杀虫队队员」，约 1424 个唯一章节链接，前 30 章在；第 1 章正文可读；番茄官方 1496 章；
  - `斗破苍穹` `/book/1/`：完整目录；TXT 为 GBK。

#### 已知坑

- 第三方转载站，版权与内容质量风险：版本滞后、错分类、广告注入、站内章节可能缺漏。
- 搜索 30 秒间隔；直接请求 403；TXT 响应 charset 误标；HTML 页面 GBK。
- 不提供平台作者 ID，仅有作者名。
- 只用于本地研究语料，不入库、不进静态产物；下载范围仍遵守“连续章节 + 前 30 章所需余量”，不得跳过付费内容（qishuxia 页面无付费门禁，本项目政策仍不接受订阅/VIP 内容）。

### 3.4 番茄官方网页（仅元数据核查）

- 书籍页 `https://fanqienovel.com/page/{bookId}` 用真实无头浏览器可访问（实测 `十日终焉` 7143038691944959011，约 666 KB HTML）。
- 页面内嵌完整目录 JSON（`__INITIAL_STATE__` 中 `chapterListWithVolume`）：`itemId`、`needPay`、`title`、`isChapterLock`、`isPaidPublication`、`isPaidStory`、`volume_name`、`realChapterOrder`、`firstPassTime`。
- 实测 `十日终焉` 1496 章：**前 10 章 `isChapterLock: false`，第 11 章起 `isChapterLock: true`**（`needPay` 均为 0）；第 1 章 `/reader/{itemId}` 可读正文。
- 书籍页可取得作者名与平台作者 ID：`page.authorId`（`66292947550`）与 JSON-LD `author.url`（`https://fanqienovel.com/author-page/66292947550`）；另有 `originalAuthors[].AuthorId` 为内部 ID，不作为平台作者 ID。
- 结论：匿名网页不足以取得 30 章，且不尝试登录/绕过锁定；只用于元数据/作者 ID 核对（不访问锁定章节）。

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

- 原始文本：`data/raw-novel/{slug}.txt`（不入 git），保存下载器获取的**连续免费正文章摘录**（不是整本；尽量覆盖免费卷全部连续免费正文章以留切章余量）。
- 切章样本：`data/preprocess-novel/{slug}/01.txt … 30.txt`（不入 git）+ `_report.json`。
- 编码链（固定顺序）：
  1. BOM 嗅探（UTF-8 / UTF-16LE）；
  2. `TextDecoder('utf-8', { fatal: true })` 试探；
  3. 失败回落 `gb18030`（WHATWG 规定 GBK 的 decoder 即 GB18030；覆盖 GBK/GB2312）。
- 获取状态：`data/raw-novel/{slug}.meta.json`（不入 git，随 raw 清理）：记录每次抓取/切章尝试 `qualified` / `unqualified`、原因、来源、时间、raw SHA、实际章数/字数、停止原因、跳过条目；只有合格且切章判据通过的书写入切章相关事实字段（`novelSource`/`chapters`）；`book`/`author` 元数据可先由榜单或 DaoSearch 入库为书目草稿。
- 已知坑：raw 是摘录，`novel_source.chapterCount` / `totalCharCount` 仅描述已获取文本，不代表平台全书；切章判据中的“全书”口径都是“整份 raw 文本”。

### 3.7 手工录入

- 补零散上榜记录与人工导入正文（`--from`）。
- 人工导入同样走 `data:raw-novel/{slug}.txt` + 本地 meta + 切章校验；`source` 标为 `manual`；不合格也可记录。
- `rank` 可为空；`sourceKind=manual` 与其他来源并存，读取侧需显式区分。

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
| 免费章节正文（起点） | 起点官方免费卷（浏览器） | 人工导入 | 只取免费卷无锁且逐章连续的免费正文章；非正文不计；VIP 永不请求/落盘 |
| 非起点正文（番茄等） | qishuxia 适配器（浏览器） | 人工 `--from` 导入 | 第三方质量校验；不合格标记 unqualified 可重抓；不碰锁定/VIP |
| 章节指纹/派生指标 | 本地切章产物 | — | 由切章与派生步骤写入事实源 |

统一规则：

1. 外部记录带来源标记与时间；冲突不覆盖，保留多值或记录冲突待确认。
2. 跨源比对只在同口径（同 metric key/period/榜单/月份/时点）下进行。
3. `book.id` 是本项目存储主键；`(platformId, platformBookId)` 是外部唯一键；不单独维护 `book_id → book_name` 映射表，`book.title` 即当前书名权威值。
4. 正文红线：起点只接受免费卷内逐章连续的免费正文章，遇付费/订阅章节立即停止；VIP/锁定章节永不请求、不解析、不落盘；公告/感言/欢迎收藏等非正文不在下载范围。

## 5. 命令

已实现：

```bash
pnpm data:ranks --board qidian-monthly-ticket --period 2026-11 --top 100
pnpm data:books --from-rank "书名" --slug <slug>
pnpm data:split --book <slug>
```

设计/后续任务（尚未实现，名称以任务卡为准）：

```bash
pnpm data:sources                          # 同步 DaoSearch /sources → platforms.json（缓存 24h）
pnpm data:enrich --book <slug>             # DaoSearch 核心元数据/metrics 补齐与归因链接
pnpm data:download --book <slug> --source qidian --url <bookUrl>
pnpm data:download --book <slug> --source qishuxia --url <bookUrl>
pnpm data:download --book <slug> --from <local.txt>
pnpm data:annotate:import --book <slug> --file <draft.json>   # 人工工作台草稿导入（预留）
```

- 起点按榜横切：`year{YYYY}-month{MM}-` + 分页，历史可回溯到 2020-06，仅月粒度、仅起点；
- DaoSearch 核心接入：`/sources`、`/books/{source}/{id}`（及批量）、归因链接；`rank-history`/`history`/`details` 延后（Q8=A）；
- 下载范围：raw 尽量覆盖免费卷内全部连续免费正文章，不固定截断 30 章；切章样本仍为 `30 章 OR ≥100000 非空白字`，硬上限 112000；跨线章节完整保留；
- 样本状态写 `data/raw-novel/{slug}.meta.json`；重新抓取/导入入口可重复执行，失败不覆盖上一版可用 raw。

## 6. 合规与边界

| 约束 | 具体要求 |
| --- | --- |
| 原文不入库 | `data/raw-novel/**`（含 `.meta.json`）与 `data/preprocess-novel/**` 均不进 git、不进数据库、不进静态产物 |
| 静态产物不含原文 | 只允许元数据、指标、名次、章节指纹与受限引文 |
| 引文上限 | 单条 ≤100 字；单本累计 ≤3000 字且 ≤正文 3% |
| 起止边界 | 起点只取免费卷内逐章连续免费正文章；公告/感言不在下载范围；遇付费/订阅即停；VIP 永不请求/不落盘 |
| 采集手段 | 只经真实无头浏览器；不伪造 UA、不解析挑战脚本、不维护 cookie 池、不引入 Playwright；默认保守限速、手动单次运行 |
| DaoSearch 条款 | 每本展示数据的书附 DaoSearch 链接；发送工具名 UA；密钥不进仓库/公共页面；遵守限额与缓存；禁止转发 API/批量复制/训练；商业用途与 >20,000 本需许可；学术固定样本采集允许并需引用 |
| qishuxia / 第三方 | 仅本地研究语料，不入库；质量校验与来源记录；接受其转载版权风险由研究者自行判断 |
| so-novel | 仅参考；AGPL-3.0 代码/规则不复制；不集成外部程序、不引入其遥测 |
| 项目许可证 | MPL-2.0：根 `LICENSE`、各 `package.json` 声明、README 说明；无逐文件头部 |

## 7. 未验证清单

### 阻塞/待核查项

| # | 未验证项 | 影响 | 解除条件 |
| --- | --- | --- | --- |
| 1 | 起点历史月份页面长期稳定性 | 历史月榜存档可信度 | 隔期复抓同一 URL 比对 |
| 2 | 起点其他榜单历史模板 | 可采榜单种类 | 实测其他 board 的 year-month 模板 |
| 3 | 番茄官方网页登录后的免费章节可读性 | 是否可不经 qishuxia 取得番茄正文 | 需登录实测；当前不绕过锁定；匿名仅有前 10 章 |
| 4 | qishuxia 非起点热门书覆盖率与质量 | H3 番茄样本可得性 | 对样本候选逐本做前 30 章完整/清洗校验 |
| 5 | DaoSearch 长期额度（7/14 天后的实际点数） | 长期采集容量 | 账号到期后查 `/limits/me` |
| 6 | DaoSearch 其他接口完整字段（`rank-history` 分类频道、`details` 等） | 后续扩展模型 | 已在调研样例中部分实测；按后续任务逐个固化 |

### 非阻塞项

| # | 未验证项 | 影响 |
| --- | --- | --- |
| 7 | 起点 `page{N}` 越界表现 | 已有上限 500 / `page25` 实测存在，越界未测 |
| 8 | qishuxia 页面/章节抓取限速阈值 | 下载器按保守限速（搜索 30 秒，页面 ≥3 秒） |
| 9 | 起点反爬策略升级 | 页面结构或访问方式变化时采集器需更新 |
| 10 | GB18030 探测实际命中率（当前无真实样书） | 编码链是否需扩展；qishuxia 已实测 GBK 可被 gb18030 解码 |

已解除的旧阻塞项：DaoSearch 密钥已获取并实跑核心接口；`/sources` 已返回 11 平台；`rank-history` 覆盖榜单/频道已实跑；榜单列表/单个榜单已实跑确认只给最近一期快照；`year{YYYY}-month{MM}-` 模板通用性已实测成立（2020-06、2026-11、2026-12）。
