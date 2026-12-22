# 仓库规则

网络小说「开头」研究项目。设计文档入口：[`docs/docs-map.md`](docs/docs-map.md)——先读地图，再读具体文档。

## 事实源

`data/library/**` 是**唯一事实源**（JSON + Markdown，入库、可 diff、可 review）。数据库结构以 Zod schema（`packages/schema`）为准，`docs/db/` 是它的镜像：改 schema 的同一个 commit 必须同步改 `docs/db/`。

`data/raw-novel/**`（含 `.meta.json`）、`data/preprocess-novel/**`、`.data/**`（AI 评审工作区、标注草稿、切分规则暂存、派生缓存）不入 git。章节正文**永不入库**，库里只留章号、标题、字数与 SHA-256 指纹；引文自包含在 `evidence` 里。`data/library/books/{id}.md` 是单书评述（纯 Markdown，独立于 `book.notes`；缺失或空白时不渲染）。

## 命令

```bash
pnpm typecheck                                # 全 workspace
pnpm lint
pnpm data:check [--ci]                        # 事实源全量校验
pnpm data:sources                             # DaoSearch /sources → platforms.json
pnpm data:enrich --book <id>                  # DaoSearch 元数据/metrics/归因链接
pnpm data:ranks --board <id> [--period <期号|期号区间>]   # 榜单快照（month YYYY-MM / day YYYY-MM-DD / week YYYY-Www；rolling/unknown 省略）
pnpm data:ranks:bind                          # 一次性回填已有书目与榜单空 bookId 绑定
pnpm data:books --from-rank "<书名>" --slug <id>   # 或 --platform-id <id> --platform-book-id <平台书号>
pnpm data:download --book <id> --url <url>      # 按 URL 自动匹配来源适配器；--source <id> 可选强制指定
pnpm data:download --book <id> --from <local.txt>
pnpm data:clean --book <id>                   # 用 .source 重跑 raw 清洗（规则升级/审计）
pnpm data:split --book <id> [--raw <path>]    # 只读清洗后 UTF-8 底稿；切章 + _report.json
pnpm data:annotate:import --book <id> --file <draft.json>
pnpm gate:source / gate:dist / gate:md        # 三道构建门禁
pnpm --filter ./apps/admin serve              # 后台 Hono，仅 127.0.0.1:4322
pnpm --filter ./apps/admin dev                # 后台 Vite，仅 127.0.0.1:5173（/api 代理 4322）
```

自测（均离线）：`data:check:test`、`data:split:test`、`data:collect:test`、`data:raw:test`、`data:download:test`、`data:annotate:test`、`skill:test`、`--filter ./apps/web test`、`--filter ./apps/admin test`、`gate:test`。改对应模块必须让它的自测全绿。

## 硬约束

- 静态产物不得含原文；引文单条 ≤100 字，单本累计 ≤3000 字且 ≤正文 3%。
- 样本判据：`30 章 OR ≥100000 非空白字符`；整章截断，跨线章节完整保留；总硬上限 112000 非空白字符。切章长度判据：每章非空白字符中位数 `1500–10000`、P90 `≤12000`、单章 `≤12000`；任一判据失败不写样本与事实源。
- 正文获取：起点官方页只读元数据（enrich/交叉校验），不抓取章节正文、不请求章节页；不提供绕过登录/付费墙的抓取。非官方渠道经适配器下载整本 TXT 落盘到本机 `data/raw-novel/`（不入库、不进静态产物），自动经 raw 清洗管线处理：`{id}.source` 只读保留原始字节，`{id}.txt` 为清洗后的 UTF-8 工作底稿（保留整本）。
- raw 清洗管线是纯函数：解码 → 归一化 → 通用规则与来源 profile 的行级清洗 → 标题规范化 → 报告；规则版本化、可复现、幂等；禁止跨行宽匹配，不做章节自动重排/合并/去重。
- 切章与判据只作用于从第 1 章起连续覆盖样本所需的前缀（30 章 OR ≥100000 非空白字，跨线章完整）；样本之后的尾部保留在工作底稿中但不参与判据。切章报告对首个章节标题前的书名页眉行不触发区间外告警，其余区间外字符仍告警并列出最多 5 条行号与原文片段（文案不含内部字段名）。
- 榜单绑定与删除：`rank_record.bookId` 由统一自动绑定规则维护——书目保存/新建（`PUT /books/{id}`、`data:books --from-rank`）与榜单采集/手动录入写入后自动回填同 `(platformId, platformBookId)` 的空 `bookId`，只补空不覆盖非空，多书目/不一致/悬空冲突跳过交体检，书目换键先清旧绑定再回填；读取与 `data:check` 只读；另提供 `pnpm data:ranks:bind` 一次性回填。`from-rank` 命中已有同平台书目返回 `linked` 且不覆盖书目；删除书目需清理该书本机语料/切章产物/规则暂存/标注草稿/AI 评审工作区（`.data/ai-review/{id}/`），榜单历史保留且仅置空 `bookId`，`authors.json` 保留；其他 Markdown 引用该书或所属观测时拒绝删除（1005）。
- 网页采集与整本 TXT 下载只经真实无头浏览器（整本 TXT 经浏览器下载取得），不做伪造 UA、不解析挑战脚本、不维护 cookie 池、不引入 Playwright；DaoSearch 元数据/番茄总榜按官方 API、密钥与限额调用。默认限速 20 次/分，手动单次运行。
- 后台正文获取可经来源适配器搜索候选：服务端并行聚合所有可搜索适配器，按适配器独立冷却与单飞（当前仅保留 qishuxia 整本 TXT 适配器，站内搜索经真实无头浏览器填表提交，两次搜索至少间隔 30 秒）；候选表显示来源标签（如「奇书网」），来源只在候选列表展示；候选须人工选择并确认后才复用下载/清洗；保留手动 URL（按 URL 自动匹配适配器）与上传 TXT/`--from` 兜底。
- 榜单周期模型：`month` 期号 `YYYY-MM`、`day` 期号 `YYYY-MM-DD`、`week` 期号 `YYYY-Www`（ISO 周）；`rolling` / `unknown` 记录 `periodType=unknown`、`periodKey=null`，快照按当前日期（Asia/Shanghai 自然日）`YYYY-MM-DD` 命名并在快照标题注明无固定周期。榜单页在 `localStorage` 键 `wn-ranks-selection-v1` 记忆 `{ boardId, period }`；所有已登记 `month`/`day`/`week` 榜（不论是否可采集）按周期格式与上限校验（月=上一已结束月份、日=昨日、周=上一完整周），`rolling`/`unknown` 榜 `period` 为 `null`；非法值/读取异常/未知榜单回退默认规则；切换榜单按新榜单默认期号重置后保存。
- 榜单读侧与录入：`platforms.json.boards` 手工维护，`/sources/sync` 保留 `boards`；可采集性由来源适配器与榜单元数据共同派生（当前起点月票榜支持历史月份，起点畅销榜、阅读指数榜、签约新书榜经核实为当前榜并按 rolling/unknown 当前日期快照采集；番茄只保留阅读榜/新书榜/追更榜/完本榜四个总榜并统一 rolling，经 DaoSearch `/fanqie/rankings/{board}` 当前快照采集，`sourceKind=api`，平台书号取 `book.source_book_id`，作者平台 ID 为空，缺平台作者 ID 的书目草稿记 `authors: []` 与「作者待补」；其余平台按核实结果扩展，未接入来源保持中性空态）；后台按平台分组展示多榜，所有 `month`/`day`/`week` 榜均按期号选择并传 `period`、`rolling`/`unknown` 固定当前日期快照，`collectible` 只控制采集入口；所有已登记榜支持页内「手动录入榜单」整期表单（`sourceKind=manual` 整组替换，保留 crawl/api 来源，保存即自动绑定）；按书历史按平台分组筛选、书内按榜分节，以手写 SVG 名次曲线（完整期号/快照日期轴、缺期与主记录 `rank=null` 断线、单点只画点、多来源按 `api > crawl > manual` 取主记录）+ 默认收起的「数据明细」表展示；不引入图表库；静态站单书页名次曲线按榜单分节展示。
- 后台删除书目使用 `/books` 行内危险图标 + Popconfirm 二次确认；成功刷新列表，被 Markdown 引用时页面给出引用阻断提示。
- 维度与评审指引单一事实源：`data/library/dimensions.json` 同时维护维度全集与 `reviewGuide`（`criterion`/`evidence` 必填、`boundary` 可空）；维度数量、覆盖与报告均动态读取，文档不复制维度清单；`data:check` 强制校验 `reviewGuide`、语义必需维度（H1/H2 四项位置维度、`paradigmMembership`、`openingTrigger`、`openingEvent`）类型/基数/引用词表与 motif `axis` 匹配。
- AI 评审 Skill 位于 `.agents/skills/webnovel-opening-review/`：只处理单本具备合格切章样本的书，盲评正文且不读取简介/标签/分层/入选理由/备注/榜单/既有标注；只写 `.data/ai-review/{id}/`，永不直接写 `data/library/` 或 `.data/annotation-drafts/`；后台草稿审核页只读扫描，人工点击「导入待审核」时复用导入校验入队，人工确认保存后才进入事实源；项目不内置 LLM。
- 后台草稿审核页接受 multi 维度多值草稿往返（多值观测聚合到同一条目并保留既有观测 ID 与证据，枚举与引用多选均支持，证据合并去重保持所属观测）；页面不展示路径、文件名等程序侧信息。
- 浏览器 stdout/stderr 按完整 UTF-8 字节流解码，禁止逐 chunk 解码；多字节字符被切断会写入 `U+FFFD` 污染事实源。
- 榜单历史回填按批离线执行（每批 ≤12 期，只采已结束月份）；后台对可采集榜提供按周期单期最多 top100 采集（榜单不足取全部），起点月票榜支持历史已结束月份；收缩/换人/缺号默认拒绝写盘，页内二次确认仅对本次有效；手动录入表单与采集共用写入校验与自动绑定，历史批量回填仍离线执行。
- 后台页面不展示 CLI 操作指引，也不展示程序侧技术字段（路径、SHA、mtime、内部字段名、规则版本、接口路径等）；只保留业务语言、错误码与具体失败原因；数据体检页例外，可展示相对可读文件与字段定位并隐藏原始系统错误文本。维护者排查时查看文件、日志或数据体检页。页面承接的单次交互在页内闭环，历史回填与批量 enrich 仅由维护者离线执行。
- 后台导航与单书工作区：一级导航固定「榜单 · 书目 · 数据体检」；书目列表统一承载书目/正文获取/批注入口（列含样本状态与标注完成度，筛选含样本状态三态与标注完成度，操作五个图标），`/novels` 与 `/annotate` 列表路径回落到书目列表；单书工作区为元数据 / 正文获取与切章 / 标注工作台 / 单书评述 / 草稿审核五页，一级导航高亮归属「书目」；标注页固定两栏（左:右 ≈ 7:3）、章节全文不内部滚动、右侧 sticky 批注面板；布局与交互详见 `docs/design/30-admin.md`。
- 唯一强制开关是 `--force-shrink`（允许采集集合收缩）。不提供泛化 `--force`：能跳校验的开关最终必被用来跳校验。
- `capturedAt` 是期级常量，不是身份字段；同一期重跑必须零 diff；同一期多来源记录按 `(boardId, periodType, periodKey, platformBookId, sourceKind)` 并存，manual 来源整组替换、不碰其他来源。
- 后台只绑 `127.0.0.1`，永不部署；不内置 LLM，不集成外部下载器或 LLM 服务；标注草稿未确认不得进入事实源或静态站。
- 榜单数据支撑头部定位与抽样框说明，**不支撑任何比例结论**。
- 泄露防护由 CI 强制：门禁 1（语料不入库）、2（站点源码扫描）、3–6（`data:check`）、8（产物 `{{...}}` 与无前缀链接）、9（Markdown 引文）；门禁 7（体积 ratchet）与 `data:leak` 延后，未实现的不得写进 workflow。
- 项目许可 MPL-2.0；不复制 AGPL/GPL 代码或规则。

## 写法

- 函数式风格；函数入参不超过 5 个。
- 除用户注释（`<human>` 开头）与必要的工具注释外，不写注释。
- 全局样式 token 只在 `packages/ui/tokens.css`；组件只消费 `--layout-*` 等语义变量。
- 后台前端使用 Ant Design v6；主题通过 `ConfigProvider` 映射现有 tokens，不在组件里覆写 antd 内部样式或手写第二套色板。Ant Design v6 默认注入纯 CSS Variables（`--ant-*` 命名空间）；全局样式需先声明 `@layer theme, base, antd, components, utilities;` 再导入 Tailwind 4，根节点用 `@ant-design/cssinjs` 的 `StyleProvider layer` 包裹 `ConfigProvider`，并禁用 `antd/dist/reset.css`；不启用 `zeroRuntime`（若启用则 `antd/dist/antd.css` 必须放进 `layer(antd)`）。中文 `locale` 与 `dayjs/locale/zh-cn` 同步设置，按钮禁用 `autoInsertSpace`。
- 后台暗色模式仅作用于后台：双态手动切换（默认浅色，偏好存 `localStorage` 键 `wn-admin-theme`，非法值/读取异常回退浅色），静态站保持浅色；暗色 token 在 `packages/ui/tokens.css` 的 `html[data-theme='dark']` 作用域覆盖，AntD 主题由 `createAdminTheme(mode)` 在 `defaultAlgorithm` / `darkAlgorithm` 间切换，主色反转 ink 并显式设置主按钮文字色；两侧以 ink 轻量叠加色覆盖 `colorPrimaryBg` / `colorPrimaryBgHover` 作为选中/激活浅底，避免单色主色派生深灰底导致文字对比度不足。

## 任务卡片

清单在 [`docs/design/tasks.md`](docs/design/tasks.md)，只由主会话修改；当前无待执行卡片。

- 一张卡片执行完并**验证通过后立即删除**，同时修掉其余卡片指向它的 `依赖`。
- commit 首行 `T0x <标题>`；卡号在本批次内递增，删除后不复用。
- 卡片六字段：目标、改动范围、依赖、验收、回滚、参考。验收必须可执行可判定，禁止「功能正常」。
- 两份卡片可并行的条件是：依赖已全部完成**且**改动范围无交集。

## 版本与变更记录

- 版本号在 `CHANGELOG.md`、根与各 workspace `package.json` 里同步；没有明确要求不得自行 bump。
- `CHANGELOG.md` 遵循 Keep a Changelog：`## [vX.Y.Z] - <日期>`，`### Highlights` 每版必写，面向用户。
- 数据变更（语料、榜单快照）不进版本号，由 `data/library/` 的 diff 承载。
- CHANGELOG 与 commit 里不出现卡片编号。

## 环境

- Windows + pnpm workspace（`apps/*`、`packages/*`）；Node ≥22.18，CI 取 24。
- 无头浏览器由 `COLLECT_BROWSER_PATH` → BetterWright Chromium → 本机 Chrome/Edge 顺序解析；找不到时命令会列出全部候选路径。
- 环境变量：`DAO_SEARCH_API_KEY`（只放 `.env.local`/`.env`，不进 git/CI/URL）、`DAO_SEARCH_USER_AGENT`（写明工具名）、`DAO_SEARCH_BASE_URL`；`.env.example` 只放占位名。构建与 CI 不访问外网、不启动真实浏览器。

## 交付

- 静态站：<https://whispering233.github.io/webnovel-opening/>；Pages Source 必须是 **GitHub Actions**（不是 Deploy from a branch）。
- `ci.yml`：`check` → `build` → `deploy`，只跑 `ubuntu-latest`；`deploy` 仅 `main` 且非 PR。
- `release.yml`：推 `v*` tag 后校验 tag、`package.json.version`、`CHANGELOG` 三方一致，再建 Release；Release 不附构建产物。
