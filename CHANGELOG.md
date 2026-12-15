# Changelog

格式基于 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，
版本号遵循 [语义化版本](https://semver.org/lang/zh-CN/)。

## [Unreleased]

## [v0.0.4] - 2026-12-16

### Highlights

- 数据管理后台补齐榜单数据闭环：榜单页 1:3 双栏与单一期号联动查看/采集、单期 top100 采集与收缩差异页内确认、从榜单生成书目草稿、来源同步、单书元数据补齐与页内重试。
- 事实源补齐历史榜单：起点月票榜 2025-01 至 2026-11 共 23 期 top100 快照（2300 条），同轮重抓零 diff。
- 修复无头浏览器输出按分块解码导致的偶发乱码，以及榜单重抓时 `bookId` 丢失、字段漂移漏检等问题；后台页面不再出现 CLI 命令指引。

### Added

- 后台新增榜单接口 `GET /ranks`、`GET /ranks/history`、`POST /ranks/collect`、`POST /books/from-rank` 及榜单页双视图（按期快照 / 按书历史）；支持单期 top100 采集、收缩/换人/缺号差异页内二次确认、按书跨期名次与批量生成书目草稿。
- 后台新增 `POST /sources/sync`、`POST /books/{id}/enrich` 及对应页内入口：来源同步更新平台名称/指标定义（缓存 24 小时），单书 enrich 补齐元数据、`metrics` 与来源归因链接。
- 榜单采集支持 `bookId` 回填与重抓保留、除 `capturedAt` 外字段完整比较、逐期结果输出（写入/一致/拒绝原因）；从榜单生成书目拒绝重复平台书目并回填全期 `bookId`。
- 后台补齐空事实源引导、缺失本机语料中性空态、自然语言错误提示与页面内重试。

### Changed

- 后台榜单页合并原筛选与采集重复卡片为单一「榜单 + 期号（月份输入框）」控制：切换期号自动读取，取消查询/刷新按钮，无快照月份显示采集入口；搜索即时筛选当前期；平台来源收进左栏底部折叠区。
- 后台页面承接的单次交互全部在页内闭环，不再展示 `pnpm` 等 CLI 操作指引；历史批量回填与批量 enrich 仍由维护者离线执行。
- 无头浏览器 stdout/stderr 改为按完整 UTF-8 字节流解码；同步更新后台、管线、接口与测试设计文档。

### Fixed

- 修复浏览器输出逐 chunk 解码导致多字节字符被切断、产生 `U+FFFD` 并污染榜单快照的问题。
- 修复榜单重抓时 `bookId` 被覆盖为 `null`，以及平台作者/分类/状态字段漂移未触发写入的问题。
- 修复后台来源同步与单书 enrich 在 `pnpm --filter` 工作目录下读取不到仓库根 `.env.local`/`.env` 的问题。

## [v0.0.3] - 2026-12-15

### Highlights

- 从数据源到标注的完整本机管线落地：DaoSearch 平台与元数据同步、免费章节抓取和人工导入、切章样本判据与派生指标、外部标注草稿校验导入。
- 本机后台可用了：书目列表与编辑、正文获取与切章、双栏标注工作台和草稿审核队列、数据体检；只绑定 `127.0.0.1`，不部署、不内置 LLM。
- 标注坐标统一为文件偏移与非空白累计字符两套：静态站统一读取累计坐标，H1/H2/H3 在构建期只从事实源计算。
- 项目代码与文档采用 MPL-2.0 许可。

### Added

- DaoSearch 核心接入：`data:sources` 同步平台字典（24 小时缓存），`data:enrich` 补齐元数据、指标与归因链接；支持起点/番茄官方页交叉校验、作者归属和标题冲突规则。
- 免费章节正文获取 `data:download`：支持起点官方免费卷逐章连续抓取、qishuxia 站点适配与人工 `--from` 导入；写入原始文本与本地 meta，失败保留上一版可用 raw；付费/订阅/锁定章节永不请求、不解析、不落盘，公告/感言等非正文条目排除在下载范围外。
- 切章扩展：样本判据改为「30 章 OR 累计 ≥100000 非空白字符」，总硬上限 112000；新增 `sample-qualified`、`sample-cap` 判据、跨线整章保留和章节派生指标（对话占比、段落数、平均句长、章末钩子），本地 meta 记录 qualified/unqualified 状态。
- 外部标注草稿：`data:annotate:import` 与独立校验模块，校验维度、四态取值、引文与配额、章节指纹、文件偏移与累计坐标公式；通过校验的草稿只存 `.data/annotation-drafts/`，人工确认后才写入事实源。
- 后台服务与前端：Hono API 绑定 `127.0.0.1`，支持原子写入、mtime 冲突、书目/章节/获取/切章/草稿/体检接口；Vite + React 前端提供书目、书目编辑、正文获取与切章、双栏标注工作台、草稿队列和数据体检。
- 静态站使用 `fromCumulativeChar`/`toCumulativeChar` 渲染观测位置，并新增 H1/H2/H3 计算模块与测试。
- 数据模型：新增 `book.sourceUrl`、累计坐标字段，指标 `period` 扩充 `week`/`current`；`data:check` 支持 CI 无原文校验与本机语料严格复核。
- 根目录 MPL-2.0 `LICENSE`、各 workspace `license` 声明与 README 许可说明；提供 `.env.example` 占位示例。
- CI `check` job 接入全部离线自测：下载、草稿校验、静态站与后台测试。

### Changed

- 样本采样由「不足 30 章不合格」改为 OR 判据与 112000 硬上限；切章失败不再写入样本或事实源，状态保留在本地 meta，旧样本不被清理。
- `data:split`、`data:check`、`data:sources`、`data:enrich`、`data:download`、`data:annotate:import` 的命令与文档口径统一。
- 后台前端开发与预览仅绑定 `127.0.0.1`（5173/4173），开发服务器将 `/api` 代理到后台服务 4322。
- 测试文档更新样本边界说明与 fixture 的 `sample-qualified` 豁免口径；新增离线自测命令清单。

### Fixed

- 静态站不再把文件偏移 `fromChar`/`toChar` 当作累计字数，累计坐标统一从 `fromCumulativeChar`/`toCumulativeChar` 读取。
- 跨过 100000 字的最后一章完整保留，修正样本上限边界的校验与测试。

## [v0.0.2] - 2026-12-14

### Highlights

- 站点上线了：`main` 合并后自动发布到 GitHub Pages，构建产物不含任何原文。
- 泄露防护从「本地约定」变成「CI 强制」：语料路径、`dist` 残留、Markdown 引文三类问题会在推送时被拦下。
- 切章能识别多卷合订本并报告卷边界；中英双语长标题不再把整章并进上一章。

### Added

- GitHub Actions 管线：`ci.yml` 分 `check` / `build` / `deploy` 三段，`main` 合并后自动发布静态站到 GitHub Pages；`release.yml` 只在 tag、`package.json` 与 `CHANGELOG` 三方一致时建 Release。
- 三道构建门禁：`gate:source`（站点源码不得出现语料路径）、`gate:dist`（产物不得残留 `{{...}}` 或漏掉部署前缀的站内绝对链接）、`gate:md`（Markdown 不得直接粘贴 ≥40 字引文）。三者由 `gate:test` 用合成 fixture 覆盖正反例。
- 切章报告新增卷边界与「疑似 N 卷合订」提示；`data:split` 新增 `--encoding` 可覆盖编码探测。

### Changed

- 静态站按 GitHub Pages 项目站路径发布（`/webnovel-opening/`），导航、Markdown 引用与静态资源统一带前缀。
- 标题长度改按标题体计：中英双语长标题不再把整章并进上一章。
- 目录块改为全篇识别：多卷合订本每卷的目录页都会被排除，不再产生只有两三个字的空章。
- 章节区间外字符的容差独立为 `split.unassignedTolerance`，超阈值时列出候选行供人工排除。

### Removed

- `data:split --force`：判据未通过不再写入样本与事实源，`_report.json` 仍落盘供诊断。

### Fixed

- CI 首次运行暴露的并发组冲突：`check` 与 `build` 共用 job 级并发组会互相取消，已拆成独立组；tag 推送不再触发 CI。

## [v0.0.1] - 2026-12-14

### Highlights

- 切章管线可用了：一个 txt 进去，章节、字数、指纹与切章报告出来，同一输入重跑字节一致；不符合语料形态的文件会被判据拒绝而不是悄悄切坏。
- 静态站有了四个页面的骨架：首页、矩阵、综述、单书详情。构建产物里没有任何原文。
- 榜单采集可用了：一条命令把起点月票榜某一期抓成 JSON 快照，同一期重跑零 diff。
- 目前事实源里只有一期榜单快照，还没有书目与观测，所以站点是空架子——这是下一批的事。

### Added

- 切章管线 `data:split`：编码探测（UTF-8 优先、gb18030 兜底）、清洗、标题候选打分、10 项判据、采样（min 30 章 / 10 万字）、SHA-256 指纹与 `_report.json`。
- 数据校验 `data:check`：15 张表的 Zod schema、引用完整性、引文上限、指纹完备、榜单绑定一致性。
- 静态站 `apps/web`：Astro + Tailwind，论文 / 数据表 / 工具三套版式 token；矩阵视图在构建期 pivot，排序与筛选走 URL；综述页的 `{{obs:}}` / `{{book:}}` / `{{dim:}}` 引用在构建期解析，无效 id 与超长引文直接构建失败。
- 单书详情页与手写 SVG 名次曲线；证据偏移在构建期校验。
- 榜单采集 `data:ranks`：经真实无头浏览器抓取，期号自证、名次与页内行号双校验、收缩保护、幂等重跑。
- 书目草稿 `data:books`：从榜单快照生成书目与作者条目，不覆盖人工录入。
- 设计文档：总体设计、数据模型、管线、渲染、后台、界面规范、API、测试口径与数据源调研。

### Note

- 数据变更不进版本号：语料与榜单快照的新增由 `data/library/` 的 diff 承载。
- 月票数在页面上被字体混淆，本版不还原；`metricKey` / `metricValue` 在榜单记录中恒为 null。
- 后台管理仍只有 workspace 骨架，界面属于后续批次。
