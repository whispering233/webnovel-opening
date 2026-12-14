# 仓库规则

网络小说「开头」研究项目。设计文档入口：[`docs/docs-map.md`](docs/docs-map.md)——先读地图，再读具体文档。

## 事实源

`data/library/**` 是**唯一事实源**（JSON + Markdown，入库、可 diff、可 review）。数据库结构以 Zod schema（`packages/schema`）为准，`docs/db/` 是它的镜像：改 schema 的同一个 commit 必须同步改 `docs/db/`。

`data/raw-novel/`、`data/preprocess-novel/` 不入 git。章节正文**永不入库**，库里只留章号、标题、字数与 SHA-256 指纹。

## 命令

```bash
pnpm typecheck                               # 全 workspace
pnpm lint
pnpm data:check                              # 事实源全量校验
pnpm data:split --book <id> --raw <path>     # 切章 + _report.json（--encoding 可覆盖探测）
pnpm data:ranks --board <id> --period <YM>   # 榜单快照
pnpm data:books --from-rank "<书名>" --slug <id>
pnpm gate:source / gate:dist / gate:md       # 三道构建门禁
```

自测：`data:check:test`、`data:split:test`、`data:collect:test`、`gate:test`。改对应模块必须让它的自测全绿。

## 硬约束

- 静态产物不得含原文；引文单条 ≤100 字，单本累计 ≤3000 字且 ≤正文 3%。
- 采集只经真实无头浏览器，不做伪造 UA、不解析挑战脚本、不维护 cookie 池、不引入 Playwright。默认限速 20 次/分，手动单次运行。
- 唯一强制开关是 `--force-shrink`（允许采集集合收缩）。不提供泛化 `--force`：能跳校验的开关最终必被用来跳校验。
- `capturedAt` 是期级常量，不是身份字段；同一期重跑必须零 diff。
- 后台只绑 `127.0.0.1`，永不部署。
- 榜单数据支撑头部定位与抽样框说明，**不支撑任何比例结论**。
- 泄露防护由 CI 强制：门禁 1（语料不入库）、2（站点源码扫描）、3–6（`data:check`）、8（产物 `{{...}}` 与无前缀链接）、9（Markdown 引文）；门禁 7（体积 ratchet）与 `data:leak` 延后，未实现的不得写进 workflow。

## 写法

- 函数式风格；函数入参不超过 5 个。
- 除用户注释（`<human>` 开头）与必要的工具注释外，不写注释。
- 全局样式 token 只在 `packages/ui/tokens.css`；组件只消费 `--layout-*` 等语义变量。

## 任务卡片

清单在 [`docs/design/tasks.md`](docs/design/tasks.md)，只由主会话修改。

- 一张卡片执行完并**验证通过后立即删除**，同时修掉其余卡片指向它的 `依赖`。
- commit 首行 `T0x <标题>`；卡号在本批次内递增，删除后不复用。
- 卡片六字段：目标、改动范围、依赖、验收、回滚、参考。验收必须可执行可判定，禁止「功能正常」。
- 两份卡片可并行的条件是：依赖已全部完成**且**改动范围无交集。

## 版本与变更记录

- 版本号在 `CHANGELOG.md` 与 `package.json` 里同步；没有明确要求不得自行 bump。
- `CHANGELOG.md` 遵循 Keep a Changelog：`## [vX.Y.Z] - <日期>`，`### Highlights` 每版必写，面向用户。
- 数据变更（语料、榜单快照）不进版本号，由 `data/library/` 的 diff 承载。
- CHANGELOG 与 commit 里不出现卡片编号。

## 环境

- Windows + pnpm workspace（`apps/*`、`packages/*`）；Node ≥22.18，CI 取 24。
- 无头浏览器由 `COLLECT_BROWSER_PATH` → BetterWright Chromium → 本机 Chrome/Edge 顺序解析；找不到时命令会列出全部候选路径。

## 交付

- 静态站：<https://whispering233.github.io/webnovel-opening/>；Pages Source 必须是 **GitHub Actions**（不是 Deploy from a branch）。
- `ci.yml`：`check` → `build` → `deploy`，只跑 `ubuntu-latest`；`deploy` 仅 `main` 且非 PR。
- `release.yml`：推 `v*` tag 后校验 tag、`package.json.version`、`CHANGELOG` 三方一致，再建 Release；Release 不附构建产物。
