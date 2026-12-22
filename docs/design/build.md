# 构建与部署

本文件描述现行构建、CI 与发布流程。门禁与命令的实现归属见文末「实现归属」：**未实现的条目不得写进 workflow** —— 清单上有、实际不跑，比没有清单更危险。

## 本地

| 命令 | 作用 |
| :--- | :--- |
| `pnpm install` | 安装 workspace 依赖 |
| `pnpm --filter ./apps/web dev` | 静态站开发服务器；站点带 `base`，本地地址是 `http://localhost:4321/webnovel-opening/` |
| `pnpm --filter ./apps/web build` | 静态站构建 |
| `pnpm data:check --ci` | 事实源全量校验（CI 口径） |
| `pnpm data:split:test` | 切章自测 |
| `pnpm data:check:test` | 数据校验自测 |
| `pnpm data:collect:test` | 采集 / DaoSearch / 作者与标题归属自测（全离线） |
| `pnpm data:raw:test` | raw 清洗纯函数、规则、编码探测与幂等性自测（全离线） |
| `pnpm data:download:test` | 非官方来源整本 TXT 获取、raw 清洗规则与本地状态文件自测（全离线） |
| `pnpm data:annotate:import --book <id> --file <draft.json>` | 校验并导入外部标注草稿到 `.data/annotation-drafts/`（不写事实源） |
| `pnpm data:annotate:test` | 标注草稿校验、坐标换算与导入 CLI 自测（全离线） |
| `pnpm skill:test` | AI 评审 Skill 辅助脚本离线自测（brief/locate/validate/report，合成 fixture） |
| `pnpm --filter ./apps/web test` | 静态站累计坐标渲染与 H1/H2/H3 纯函数自测 |
| `pnpm --filter ./apps/admin test` | 后台服务与管道 API 集成测试（临时目录，不碰真实事实源） |
| `pnpm data:sources` / `pnpm data:enrich --book <id>` | DaoSearch 平台字典同步 / 元数据补齐 |
| `pnpm data:download --book <id> ...` | 非官方来源整本 TXT 获取或人工导入并清洗（本机，不入库） |
| `pnpm --filter ./apps/admin serve` | 启动后台 Hono 服务（仅绑定 `127.0.0.1:4322`） |
| `pnpm --filter ./apps/admin dev` | 启动后台前端开发服务器（仅绑定 `127.0.0.1:5173`，`/api` 代理到 4322） |
| `pnpm --filter ./apps/admin build` / `preview` | 构建 / 预览后台前端（本地工具，不部署） |
| `pnpm gate:source` / `gate:dist` / `gate:md` | 三项构建门禁 |
| `pnpm gate:test` | 三项门禁自身的正反例自测（临时目录，不碰真实产物） |

构建静态站**不需要** `data/raw-novel/` 与 `data/preprocess-novel/`。只要 `data/library/` 齐全，构建即可完成 —— 这是事实源设计的直接推论，也是 CI 能工作的前提。

`apps/admin` 是本机工具：`serve` 启动 Hono 服务（只绑定 `127.0.0.1:4322`），`dev` 启动 Vite 前端（只绑定 `127.0.0.1:5173`，把 `/api` 代理到 4322），`build` 产出本地前端构建。后台服务集成测试在 CI 的 `check` job 运行（离线、临时目录）；后台不参与 Pages 构建与部署。

## CI

两个 workflow，都在 `.github/workflows/`。全部 job 跑在 `ubuntu-latest`。

### `ci.yml`

触发：`push`（仅分支，`branches: ['**']`）、`pull_request`、`workflow_dispatch`。tag 推送由 `release.yml` 处理，不进 CI。

`check` 与 `build` **各用独立组**（`ci-check-${{ github.ref }}` / `ci-build-${{ github.ref }}`）并 `cancel-in-progress: true`：同一分支的旧运行没有保留价值。两者**不能共用同一个组** —— job 级 concurrency 是全局的，共用组时后启动的 job 会取消同一次运行里先启动的 job。`deploy` 单独用 `group: pages`、`cancel-in-progress: false`，部署不可被后续推送打断。

| job | 权限 | 内容 |
| :--- | :--- | :--- |
| `check` | `contents: read` | install → typecheck → lint → 离线自测（`data:split:test`、`data:check:test`、`data:collect:test`、`data:raw:test`、`data:download:test`、`data:annotate:test`、`skill:test`、`web test`、`admin test`）→ `data:check --ci` → `gate:test` → 门禁 1、2 |
| `build` | `contents: read` | 构建 `apps/web` → 门禁 8、9 → 上传 Pages artifact |
| `deploy` | `pages: write`、`id-token: write` | 仅 `main` 且非 PR；`environment: github-pages` |

`deploy` 必须是独立 job：`environment` 只有 job 级键（protection rule 的挂载点），且 `pages: write` 不应扩散到构建步骤。

依赖与运行时版本只来自仓库文件：`pnpm/action-setup` 在 `setup-node` **之前**执行且不填 `version`（读 `packageManager`），缓存走 `setup-node` 的 `cache: pnpm`；Node 显式取 24 —— 脚本入口是 `node scripts/*.ts`，依赖 Node 默认的类型剥离，`engines` 需同步收紧到 `>=22.18`（`>=22.12` 会放过不支持类型剥离的小版本）。

### `release.yml`

触发：`push` tag `v*`。

| 步骤 | 内容 |
| :--- | :--- |
| 一致性校验 | tag `vX.Y.Z` 必须等于根 `package.json` 的 `version`，且 `CHANGELOG.md` 存在 `## [vX.Y.Z] - <日期>` 段；任一不符即失败 |
| 建 Release | 用 `hermannm/release-from-changelog` 取对应版本段建 GitHub Release |

Release 是研究快照的版本节点，不附构建产物：站点由 Pages 部署，构建产物由 workflow artifact 承载，Release 只留文本。

## 门禁清单

| # | 门禁 | 执行位置 | 失败后果 |
| :--- | :--- | :--- | :--- |
| 1 | `git ls-files` 不得包含 `data/raw-novel/`、`data/preprocess-novel/` | `check` | 语料被提交 |
| 2 | 源码文本扫描：`apps/web` 中不得出现 `raw-novel` / `preprocess-novel` 字面量 | `check` | 静态站引用了语料路径 |
| 3 | Zod schema 拒绝 `content` / `body` / `text` / `raw` 等字段与未知键 | `check` | 原文被写进事实源 |
| 4 | 引文上限：单条 ≤100 字；单本累计 ≤3000 字且 ≤正文 3% | `check` | 引用过量 |
| 5 | 指纹完备：`book_chapter` 章号连续、`sha256` 齐全 | `check` | 数据不完整 |
| 6 | 引用完整性：无悬空 `bookId` / `dimensionId` / `paradigmId` / `refTable` 指向；榜单「可绑定但未绑定」仅 warning 不阻断 | `check` | 数据腐化 |
| 7 | 体积 ratchet：入口 chunk / 单页 HTML / 单书 chunk / 字体切片 / dist 总量 | **延后** | 体积失控 |
| 8 | `dist` 完整性：无未解析的 `{{...}}`；无未加 `base` 的根绝对链接（`href="/books/`、`/matrix/`、`/review/`） | `build` | 引用解析漏了，或子路径部署下链接 404 |
| 9 | Markdown 启发式：`review/*.md` 与 `books/*.md` 中不得出现 ≥40 字的连续引号内文本 | `build` | 绕过引用语法直接粘贴正文 |

门禁 1、2 是泄露防护的主防线。**为什么不做"拿原文去搜 dist"**：CI 从 git 构建，而 git 里没有原文，搜无可搜；且真发生泄露必然源于某行写着 `preprocess-novel` 的代码，文本扫描正好命中。第 3、4 条则把防线前移到数据层。

第 8 条容易被忽略：`{{obs:xxx}}` 指向不存在的 id 时，如果渲染器静默跳过，读者会看到缺失的句子而无人报错。同一条门禁还要拦**根绝对路径**：`remark` 插件在 Markdown 里生成的链接若写死 `/books/...`，在 `/webnovel-opening/` 子路径下就是 404，而它既不是 `{{...}}` 也不会被引文启发式抓到。

**第 7 条为什么延后**：站点目前是 9 个页面、`dist` 约 180 KB，此时定阈值，基线会随矩阵与详情页上量而反复失效，ratchet 只会制造噪音。页面数量稳定后再定基线，才是有意义的约束。

**本地泄露自查 `data:leak` 同样延后**：它依赖不入库的语料、无法在 CI 执行，且「多少字算复现」的阈值必须用真实引文来定 —— 首批观测落地后再做。本批的泄露防护由门禁 1、2、9 覆盖，不依赖语料。

## 部署

| 项 | 设置 |
| :--- | :--- |
| Pages Source | **GitHub Actions**（不是 Deploy from a branch） |
| 站点形态 | 项目站：`site = https://whispering233.github.io`、`base = /webnovel-opening/` |
| 环境 | `github-pages`（仓库没有时自动创建） |
| 保护 | 给 `github-pages` 环境加 deployment protection rule，只允许默认分支部署 |
| 产物 | `apps/web/dist` |
| 后台 | **不部署**，只在本地 `pnpm dev` |

`site` 与 `base` 定义在 `apps/web/astro.config.mjs`，内部链接与静态资源路径在构建期注入，页面里不手写前缀。切换自定义域名时只改这两个值并添加 `public/CNAME`。

**子路径部署对所有链接生效，没有例外。** 页面级链接经 `apps/web/src/lib/urls.ts` 的 `withBase()`（基于 `import.meta.env.BASE_URL`）注入；Markdown 渲染路径（`remark-references` 生成的 `{{book:}}` / `{{obs:}}` 链接）必须走同一套前缀 —— 插件从 `astro.config.mjs` 接收 `base` 参数（`remarkReferences({ base })`），不从 `import.meta.env` 猜。否则综述页会指向站点根而不是 `/webnovel-opening/` 下，且门禁 8 的根绝对路径断言会失败。

两种发布模式互斥：选了 "GitHub Actions" 之后，推 `gh-pages` 分支不再能发布。

Pages 产物**公开可访问，即使仓库是私有的**。所以"静态产物不含原文"不是卫生要求，是公开发布风险的控制项。

**启用 Pages 是仓库设置动作，不是代码改动**：未启用时目标 URL 返回 404，workflow 的 `deploy` job 也会失败。这一步只能由仓库所有者完成。

## 发布流程

1. 更新 `CHANGELOG.md`（`[Unreleased]` 段落整理成 `## [vX.Y.Z] - <日期>`）
2. 同步提升根与各 workspace `package.json` 的 `version`
3. `git tag vX.Y.Z && git push origin vX.Y.Z`
4. `release.yml` 校验三方一致后自动建 Release

数据变更不 bump 版本号：语料新增写在 `### Highlights`，数据本身的差异由 `data/library/` 的 diff 承载。

## 许可

- 项目采用 **MPL-2.0**（Mozilla Public License 2.0）。
- 根目录放置 `LICENSE`（MPL-2.0 全文）；根 `package.json` 与各 workspace `package.json` 的 `license` 字段统一为 `"MPL-2.0"`；`README.md` 增加许可说明与指向 `LICENSE` 的链接。
- 不逐文件添加许可证头注释（MPL-2.0 不要求，避免噪音）。
- 外部 AGPL/GPL 项目（如 so-novel）只作架构参考，不复制其代码/规则/模板；引入新依赖前需核对其许可证与本项目兼容性。

## 约定

| 约定 | 理由 |
| :--- | :--- |
| pnpm 版本只写在 `packageManager` | CI 硬编码 version 会产生"本地 12 / CI 11"的静默漂移 |
| 部署命令显式指向 `apps/web` | `pnpm -r build` 会把后台前端也构建进 dist 类目录；后台不参与 Pages 产物 |
| CI 离线自测不进真实网络 | 采集/下载自测使用内存或临时目录 fixture；`admin test` 使用临时事实源副本，不启动真实浏览器、不修改 `data/library` |
| 构建期间不访问网络 | 事实源全在 git 里；构建依赖网络会引入与代码无关的失败类 |
| 只跑 `ubuntu-latest` | 本地开发在 Windows，CI 的增量价值正是那个非 Windows 的环境。CI 执行的脚本里唯一与平台相关的是两个自测开头的**盘符归一化**（`data-check/self-test.ts`、`collect/self-test.ts` 的 `/^\/(?:[A-Za-z]:)/`），在 Linux 上是无操作分支；浏览器候选路径只在 `scripts/collect/browser.ts`，而采集不进 CI。需要平台专项验证时加临时 job，不建长期 matrix |

## 实现归属

| 能力 | 入口 |
| :--- | :--- |
| 门禁 1 | `ci.yml` 内的 `git ls-files` 检查 |
| 门禁 2 / 8 / 9 | `scripts/gate/` 下三个脚本，根 `package.json` 暴露为 `gate:source` / `gate:dist` / `gate:md`；门禁 8 同时覆盖 `{{...}}` 残留与根绝对链接；三者共用 `gate:test` 的正反例自测 |
| 门禁 3–6 | `pnpm data:check --ci`（`packages/schema/src/check.ts`） |
| 门禁 7、`data:leak` | 未实现，按上文延后 |
