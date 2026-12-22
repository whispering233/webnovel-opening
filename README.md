# webnovel-opening

网络小说「开头」的文本研究项目。把中文网络小说的前 30 章当作研究对象，测量「黄金三章」这条行业规范在真实文本里的落地程度，并测绘它之外的开头范式。

产物：

| 产物 | 形态 | 面向 |
| :--- | :--- | :--- |
| 静态展示页 | 矩阵（书 × 维度）+ 个案详情页 + 名次曲线 | 查阅与比较证据 |
| 调查研究综述页 | 论文式长文（编号小节 / 摘要 / 脚注 / 参考文献） | 阅读论证 |
| 本机后台 | 绑定 127.0.0.1 的 Hono 服务 + Vite/React 前端（书目、榜单、获取切章、批注、单书评述、草稿审核、体检） | 作者自己，永不部署 |

在线站点：<https://whispering233.github.io/webnovel-opening/>（GitHub Pages 项目站，随 `main` 自动发布）

## 范围

| 约束 | 取值 |
| :--- | :--- |
| 章节上限 | 30 章 |
| 字数阈值 | 累计 100,000 非空白字符 |
| 样本硬上限 | 112,000 非空白字符（100,000 + 单章超长阈值 12,000） |
| 采样规则 | 按整章截断；满足「30 章 OR 累计 ≥100,000 字」即停止，跨线章节完整保留 |
| 章长判据 | 每章非空白字符中位数 1,500–10,000；P90 ≤12,000；单章 ≤12,000（超长章拒绝） |
| 跨书比较坐标 | 非空白累计字数（`fromCumulativeChar`/`toCumulativeChar`）；章号只作表述单位 |

## 数据流

```text
外部来源：起点榜单/官方页（仅元数据）· DaoSearch API · qishuxia 搜索候选/整本 TXT · 人工导入
        │ data:sources / data:ranks / data:books / data:enrich
        ▼
data/library/{platforms,authors,ranks,books}.json   事实源（入库）
        ▲
        │ data:download：来源适配器取原始文档 → raw 清洗管线（.source 保留原件）
        ▼
data/raw-novel/{slug}.source · {slug}.txt · {slug}.meta.json   原件 / 清洗底稿 / 本地状态（不入库）
        │ data:split：只取开头连续前缀 → 切章 → 判据 → 样本（30 章 OR ≥100000 字）→ 派生指标
        ▼
data/preprocess-novel/{slug}/{01..30}.txt + _report.json   切章产物（不入库）
        │ 人工标注工作台（章节全文 + 固定两栏批注面板 + 独立单书评述/草稿审核页）/ data:annotate:import 草稿导入（人工确认）
        ▼
data/library/books/{slug}.json：novelSource · chapters · observations · evidences · metrics
        │ data:check（--ci 无原文 / --strict 本机语料复核）+ 构建期 Zod 校验
        ▼
apps/web 静态产物                                  公开（不含原文）
```

章节正文始终不入库：库里只有章号、标题、字数与 SHA-256 指纹，引文自包含在证据条目里。

## AI 评审 Skill

项目专用 Skill 位于 `.agents/skills/webnovel-opening-review/`：面向单本已具备合格切章样本的书做开头盲评，经 `brief` / `locate` / `validate` / `report` 产出 `.data/ai-review/{id}/draft.json` 与确定性评审报告 `.data/ai-review/{id}/report.md`；通过 `pnpm data:annotate:import` 或后台单书「草稿审核」页只读扫描 AI 草稿后点「导入待审核」进入待审核队列，人工接受、修改并保存后才写入事实源。项目不内置 LLM，Skill 只提供流程口径与离线脚本，不做批量执行，也不直接写事实源或待审核草稿。

## 命令

```bash
pnpm typecheck                               # 全 workspace 类型检查
pnpm lint                                    # ESLint
pnpm data:check [--ci]                       # 事实源全量校验（--strict 默认含本机语料复核）
pnpm data:sources                            # 同步 DaoSearch /sources → platforms.json（缓存 24h）
pnpm data:enrich --book <id>                 # DaoSearch 元数据 / metrics / 归因链接补齐
pnpm data:ranks --board qidian-monthly-ticket --period 2026-11 --top 100
pnpm data:ranks:bind                         # 一次性回填已有书目与榜单空 bookId 绑定
pnpm data:books --from-rank "<书名>" --slug <id>
pnpm data:download --book <id> --url <bookUrl>                 # 按 URL 自动匹配来源适配器；--source <id> 可选强制指定
pnpm data:download --book <id> --from <local.txt>
pnpm data:clean --book <id>                  # 用 .source 重跑 raw 清洗
pnpm data:split --book <id> [--raw <path>]   # 只读清洗后 UTF-8 底稿；切章 + _report.json
pnpm data:annotate:import --book <id> --file <draft.json>
pnpm skill:test                              # AI 评审 Skill 辅助脚本离线自测
pnpm gate:source / gate:dist / gate:md       # 三道构建门禁
```

后台本地运行：

```bash
pnpm --filter ./apps/admin serve             # Hono 服务，仅 127.0.0.1:4322
pnpm --filter ./apps/admin dev               # Vite 前端，仅 127.0.0.1:5173（/api 代理到 4322）
pnpm --filter ./apps/admin build             # 本地构建（不部署）
```

自测（全部离线）：`pnpm data:check:test`、`pnpm data:split:test`、`pnpm data:collect:test`、`pnpm data:raw:test`、`pnpm data:download:test`、`pnpm data:annotate:test`、`pnpm skill:test`、`pnpm --filter ./apps/web test`、`pnpm --filter ./apps/admin test`、`pnpm gate:test`。

采集只经真实无头浏览器，不做伪造 UA、不解析挑战脚本、不维护 cookie 池、不引入 Playwright；默认限速 20 次/分，手动单次运行。起点官方页只读元数据，不抓取章节正文；非官方渠道整本 TXT 只落本机 `data/raw-novel/`（不入库、不进静态产物），经 raw 清洗管线后只对开头连续前缀切章与判据。后台正文获取支持经来源适配器搜索候选（奇书网搜索间隔至少 30 秒，人工选择确认后才下载），并保留手动 URL 与上传 TXT 兜底。

配置：`.env.local`（不入库）保存 `DAO_SEARCH_API_KEY`；`DAO_SEARCH_USER_AGENT` 需写明工具名（建议 `webnovel-opening-research/0.1`），`DAO_SEARCH_BASE_URL` 默认 `https://daosearch.io/api/v1`；浏览器路径可用 `COLLECT_BROWSER_PATH` 覆盖。`.env.example` 只放占位名。

## 目录

```text
apps/
├── web/       Astro 静态站（首页 / 矩阵 / 综述 / 单书详情；页头统一「研究说明 / 综述 / 矩阵」导航）
└── admin/     本机后台（Hono 服务 + Vite/React 前端；仅 127.0.0.1，永不部署）
packages/
├── schema/    Zod schema + 类型 + data:check 校验
└── ui/        共享版式 token（tokens.css）
data/
├── raw-novel/            原始字节 .source、清洗底稿 .txt 与 {slug}.meta.json（不入库）
├── preprocess-novel/     切章产物与 _report.json（不入库）
└── library/              唯一事实源（入库）
scripts/                  切章、校验、采集、下载、草稿校验、门禁的 CLI
docs/                     设计文档，入口见 docs/docs-map.md
```

## 版权与数据边界

- 原始文本、切章产物、本地 meta 与标注草稿不入 git，只在本机
- 静态产物不含原文，只含元数据、指标、名次、章节指纹与受限引文
- 引文单条 ≤100 字，单本累计 ≤3000 字且 ≤正文 3%
- 语料不进 CI，不在 GitHub 服务端留存
- 榜单快照保留书名与作者名等公开元数据，用于头部定位与抽样框说明，不支撑任何比例结论
- 项目不内置 LLM，不集成外部下载器；标注草稿由外部工具生成后经校验导入

## 许可

本项目代码与文档采用 [Mozilla Public License 2.0](LICENSE)（MPL-2.0）许可，详见根目录 [`LICENSE`](LICENSE)。各 workspace 的 `package.json` 已同步声明 `"license": "MPL-2.0"`。

## 状态

| 项 | 现状 |
| :--- | :--- |
| CI / 站点 | `ci.yml` 三 job 绿；站点已发布，产物不含原文 |
| 数据管线 | DaoSearch 来源/元数据与番茄总榜、起点榜单采集、非官方整本 TXT 获取与 raw 清洗、切章前缀判据/派生指标、草稿校验导入均可用 |
| AI 评审 Skill | `.agents/skills/webnovel-opening-review/`：单本合格书目盲评、证据唯一定位、严格校验与确定性报告；只写 `.data/ai-review/{id}/`；`pnpm skill:test` 已接入 CI |
| 维度字典 | `data/library/dimensions.json` 为维度与 `reviewGuide` 单一事实源，数量动态派生；`data:check` 强制 `reviewGuide`、语义必需维度与 motif axis；文档不复制维度清单 |
| 本机后台 | 一级导航「榜单 / 书目 / 数据体检」与单书工作区五页 Tabs（元数据 / 正文获取与切章 / 标注工作台 / 单书评述 / 草稿审核）；书目列表统一承载书目/正文获取/批注入口（单行表格、`sampleStage` 六态徽标、标注完成度与图标操作）；榜单页按平台分组的平台多榜、按周期（月/日/周/当前快照）选择期号、期号记忆、整期手动录入表单、采集与差异确认；按书历史榜单筛选与手写 SVG 名次曲线/可展开数据明细；静态站单书页名次曲线按榜单分节；书目/榜单写入自动绑定已有书目（只补空、冲突交体检）；书目删除（本机产物清理、榜单解绑、引用阻断）；单书正文获取与切章页切章文案统一；正文搜索候选下载与手动 URL/上传兜底；单书 enrich 与数据体检；紧凑书目编辑与只读标识 ID；双态手动暗色模式；仅绑定 127.0.0.1，单次操作全部页内闭环；Ant Design v6 控件、标注页固定两栏（≈7:3）章节全文 + sticky 批注面板、章号平铺选择器与字号工具栏（默认 18px、14–28px 可调并记忆）、选区信息置顶与选中自动展开、raw 清洗、切章书名页眉告警静默与页面文案清理已落地 |
| 榜单配置 | 11 平台 43 个已登记榜（`platforms.json.boards` 手工维护；起点月票榜支持历史月份，起点畅销榜/阅读指数榜/签约新书榜与番茄阅读榜/新书榜/追更榜/完本榜按当前快照采集；所有已登记榜可手动录入，其余平台按核实结果扩展，不可采集且无快照的榜为空态展示） |
| 榜单快照 | 共 29 个快照 / 2612 条名次：起点月票榜 2025-01..2026-11 共 23 期 × top100（2300 条）；2026-12-19 番茄四总榜（112 条）与起点畅销榜/签约新书榜当前快照（各 100 条） |
| 书目 / 章节 / 观测 / 引文 | 仓库事实源 8 本书目、6 本已写入切章事实（162 章）、0 条观测 / 0 条引文；待标注 |

设计文档见 [docs/docs-map.md](docs/docs-map.md)。
