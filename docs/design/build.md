# 构建与部署

本文件描述目标形态。`v0.0.1` 已实现：`pnpm install`、`apps/web dev` 与 `build`、`data:check`。
未实现：`apps/admin dev`（后台无 dev 脚本）、`data:leak`、`.github/workflows/` 下全部 CI 与发布流程。

## 本地

| 命令 | 作用 |
| :--- | :--- |
| `pnpm install` | 安装 workspace 依赖 |
| `pnpm --filter ./apps/web dev` | 静态站开发服务器 |
| `pnpm --filter ./apps/admin dev` | 后台（Hono + Vite） |
| `pnpm --filter ./apps/web build` | 静态站构建 |
| `pnpm data:check` | 事实源全量校验 |
| `pnpm data:leak` | 本地泄露自查（需要语料） |

构建静态站**不需要** `data/raw-novel/` 与 `data/preprocess-novel/`。只要 `data/library/` 齐全，构建即可完成 —— 这是事实源设计的直接推论，也是 CI 能工作的前提。

## CI

两个 workflow，都在 `.github/workflows/`。

### `ci.yml`

触发：`push`（全部分支）、`pull_request`、`workflow_dispatch`。

| job | 权限 | 内容 |
| :--- | :--- | :--- |
| `check` | `contents: read` | install → typecheck → lint → test → `data:check --ci` → 门禁 |
| `build` | `contents: read` | 构建 `apps/web` → 体积 ratchet → 上传 Pages artifact |
| `deploy` | `pages: write`、`id-token: write` | 仅 `main` 且非 PR；`environment: github-pages` |

`deploy` 必须是独立 job：`environment` 只有 job 级键（protection rule 的挂载点），且 `pages: write` 不应扩散到构建步骤。

### `release.yml`

触发：`push` tag `v*`。用 `hermannm/release-from-changelog` 从根 `CHANGELOG.md` 取对应版本段建 GitHub Release，作为研究快照的版本节点。

### 门禁清单

| # | 门禁 | 失败后果 |
| :--- | :--- | :--- |
| 1 | `git ls-files` 不得包含 `data/raw-novel/`、`data/preprocess-novel/` | 语料被提交 |
| 2 | 源码文本扫描：`apps/web` 中不得出现 `raw-novel` / `preprocess-novel` 字面量（`packages/schema` 是路径常量的唯一定义处，后台需要读取语料，故不扫） | 静态站引用了语料路径 |
| 3 | Zod schema 拒绝 `content` / `body` / `text` / `raw` 等字段与未知键 | 原文被写进事实源 |
| 4 | 引文上限：单条 ≤100 字；单本累计 ≤3000 字且 ≤正文 3%。覆盖事实源 JSON 与 Markdown 两类载体 | 引用过量 |
| 5 | 指纹完备：`book_chapter` 章号连续、`sha256` 齐全 | 数据不完整 |
| 6 | 引用完整性：无悬空 `bookId` / `dimensionId` / `paradigmId` / `refTable` 指向 | 数据腐化 |
| 7 | 体积 ratchet：入口 chunk / 单页 HTML / 单书 chunk / 字体切片 / dist 总量 | 体积失控 |
| 8 | `dist` 中不得残留未解析的 `{{...}}` 引用标记 | 引用解析漏了 |
| 9 | Markdown 启发式：`review/*.md` 与 `books/*.md` 中不得出现 ≥40 字的连续引号内文本 | 绕过引用语法直接粘贴正文 |

门禁 1、2 是泄露防护的主防线。**为什么不做"拿原文去搜 dist"**：CI 从 git 构建，而 git 里没有原文，搜无可搜；且真发生泄露必然源于某行写着 `preprocess-novel` 的代码，文本扫描正好命中。第 3、4 条则把防线前移到数据层。

第 8 条容易被忽略：`{{obs:xxx}}` 指向不存在的 id 时，如果渲染器静默跳过，读者会看到缺失的句子而无人报错。

## 部署

| 项 | 设置 |
| :--- | :--- |
| Pages Source | **GitHub Actions**（不是 Deploy from a branch） |
| 环境 | `github-pages`（仓库没有时自动创建） |
| 保护 | 给 `github-pages` 环境加 deployment protection rule，只允许默认分支部署 |
| 产物 | `apps/web/dist` |
| 后台 | **不部署**，只在本地 `pnpm dev` |

两种发布模式互斥：选了 "GitHub Actions" 之后，推 `gh-pages` 分支不再能发布。

Pages 产物**公开可访问，即使仓库是私有的**。所以"静态产物不含原文"不是卫生要求，是公开发布风险的控制项。

## 发布流程

1. 更新 `CHANGELOG.md`（`[Unreleased]` 段落整理成 `## [vX.Y.Z] - <日期>`）
2. 提升根 `package.json` 的 `version`
3. `git tag vX.Y.Z && git push --tags`
4. `release.yml` 自动建 Release

数据变更不 bump 版本号：语料新增写在 `### Highlights`，数据本身的差异由 `data/library/` 的 diff 承载。

## 约定

| 约定 | 理由 |
| :--- | :--- |
| pnpm 版本只写在 `packageManager` | CI 硬编码 version 会产生"本地 12 / CI 11"的静默漂移 |
| 部署命令显式指向 `apps/web` | `pnpm -r build` 会把后台也构建进产物目录 |
| 构建期间不访问网络 | 事实源全在 git 里；构建依赖网络会引入与代码无关的失败类 |
