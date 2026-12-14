# Changelog

格式基于 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，
版本号遵循 [语义化版本](https://semver.org/lang/zh-CN/)。

## [Unreleased]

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
