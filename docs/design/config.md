# 配置

## 目录

| 键 | 默认值 | 说明 |
| :--- | :--- | :--- |
| `paths.rawNovel` | `data/raw-novel` | 原始文本目录，不入库 |
| `paths.preprocessed` | `data/preprocess-novel` | 切章产物目录，不入库 |
| `paths.library` | `data/library` | 唯一事实源目录，入库 |
| `paths.derived` | `.data` | 派生索引入口，v1 未使用 |

路径集中定义一处，不在命令与组件里散写字符串。**唯一定义处是 `packages/schema`**：`apps/admin` 从它取（后台需要读写语料）；`apps/web` 不得引用任何指向语料目录的常量，这条由构建门禁 2 的源码扫描强制。

## 范围

| 键 | 默认值 | 说明 |
| :--- | :--- | :--- |
| `scope.maxChapters` | `30` | 采样章数上限 |
| `scope.maxChars` | `100000` | 采样累计字数上限 |
| `scope.truncate` | `wholeChapter` | 按整章截断，不切章内 |

采样上限取两者先到者。跨书比较用累计字数，不用章号。

## 切章

| 键 | 默认值 | 说明 |
| :--- | :--- | :--- |
| `split.encodings` | `["utf-8","gb18030","utf-16le"]` | 探测顺序，BOM 优先于试探 |
| `split.titleMaxLength` | `40` | 标题行最大长度 |
| `split.ruleVersion` | 见 `data/library` 记录 | 规则集标识，写入 `novel_source.splitRuleVersion` |
| `split.dropLeadingLines` | `0` | 丢弃前 N 行，用于卷首目录 |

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
| `collect.browserPath` | 空（自动探测） | 无头浏览器可执行文件；空值时依次尝试 `COLLECT_BROWSER_PATH`、常见安装路径，找不到即报错并列出候选 |
| `collect.sourcesCacheTtlHours` | `24` | 平台字典缓存时长（数据源文档要求缓存一天） |

`collect.*` 的运行时定义在 `scripts/collect/config.ts`，本表与它同批对齐；不散写成命令里的字面量。

## 环境变量

| 变量 | 必填 | 说明 |
| :--- | :--- | :--- |
| `DAOSEARCH_KEY` | 采集时需要 | DaoSearch API 密钥。只在本地 `.env`，不进 git、不进 CI |
| `DAOSEARCH_USER_AGENT` | 采集时需要 | 必须写明工具名，数据源要求 |
| `DAOSEARCH_BASE_URL` | 否 | 默认 `https://daosearch.io/api/v1` |
| `COLLECT_BROWSER_PATH` | 否 | 无头浏览器可执行文件路径，优先于 `collect.browserPath` |

`.env` 与 `.env.*` 已被忽略，`.env.example` 入库。CI 不放这两个变量 —— **构建不采集**，事实源全在 git 里。

## 站点

| 键 | 默认值 | 说明 |
| :--- | :--- | :--- |
| `site.baseUrl` | `/` | GitHub Pages 项目站需带仓库名前缀 |
| `site.title` | 见 `README` | 站点标题 |
| `site.locale` | `zh-CN` | 语言 |

## 界面

配色、字号阶梯、间距、三变体边界见 [../ui/DESIGN.md](../ui/DESIGN.md)。本文件不重复界面 token。

## 不做的配置

以下项刻意不提供开关，避免"能配但没人配"的复杂度：

- 暗色模式
- 定时采集
- SQLite / 派生索引（预留但无开关）
- 跨平台标签归一的映射表
- 多用户与鉴权
