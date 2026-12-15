# 架构

## 技术栈

| 层 | 选型 | 版本基线 | 理由 |
| :--- | :--- | :--- | :--- |
| 语言 | TypeScript | 6.x | 严格模式，Node 原生类型剥离直跑 TS 脚本 |
| 包管理 | pnpm workspace | 10.31 | `packageManager` 字段为唯一版本源 |
| 静态站 | Astro + Tailwind v4 | 7.4 / 4.3 | 综述页零 JS、内容集合直接吃 JSON/Markdown |
| 后台前端 | Vite + React + Tailwind v4 | 8.4 / 19.3 / 4.3 | 交互密集，SPA 足够 |
| 后台服务 | Hono | 4.13 | 轻量、运行在 Node |
| 校验 | Zod | 4.6 | 一份 schema 三用：表单/API、构建期、泄露白名单 |
| 图表/排版 | 手写 SVG + 论文/数据/工具三变体 token | — | 一张折线图不引入图表库；长文排版不依赖重型组件库 |

当前未引入 shadcn/Base UI、react-hook-form、react-table、typography 等组件库：后台表单和表格用原生 React + 语义 CSS 类，矩阵用原生 module script 与手写 SVG。

## 包结构

```text
apps/
├── web/      Astro 静态站（展示页 + 综述页）
└── admin/    Hono 服务端 + Vite/React 前端（本机工具，永不部署）
packages/
├── schema/   Zod schema + TS 类型 + data:check 校验
└── ui/       共享版式 token（tokens.css）
scripts/      命令行入口（切章、校验、采集、下载、标注草稿、门禁）
```

现状：`apps/web`、`apps/admin`（服务端 + 前端 + 标注工作台 + 榜单页）与 `scripts/` 下各子目录均已实现；`data/library/` 已有 23 期（2025-01..2026-11）起点月票榜 top100 快照，尚无真实书目与观测。

## 依赖链

```text
packages/ui      ─┐
packages/schema  ─┴─→  apps/web
                 ─┴─→  apps/admin
scripts/*        ───→  packages/schema（部分 CLI 复用）
apps/admin/server ──→  scripts/*（相对路径复用下载、切章、草稿校验与数据体检模块）
```

必须成立的三条：

1. `apps/*` 与 `scripts/*` 可依赖 `packages/*`，反向不成立
2. `packages/schema` 与 `packages/ui` **互不依赖**
3. `apps/web` 与 `apps/admin` **互不依赖**

第三条是为了让静态站的构建图不含后台与语料读取代码 —— 这是"原文不入产物"的结构保证，不是纪律。后台服务端复用 `scripts/` 中的纯逻辑模块，但不进入静态站构建图。

## 运行时

| 进程 | 命令 | 生命周期 |
| :--- | :--- | :--- |
| 静态站开发 | `pnpm --filter ./apps/web dev` | 按需 |
| 静态站构建 | `pnpm --filter ./apps/web build` | 本地或 CI |
| 后台服务 | `pnpm --filter ./apps/admin serve` | 本机常驻，仅绑定 `127.0.0.1:4322` |
| 后台前端开发 | `pnpm --filter ./apps/admin dev` | 仅绑定 `127.0.0.1:5173`，`/api` 代理到 4322 |
| 后台前端构建/预览 | `pnpm --filter ./apps/admin build` / `preview` | 本地工具，不部署 |

静态站的生产构建只产出 `apps/web/dist`；后台前端构建只在本地使用，不进入 Pages 产物。

## 数据访问

| 侧 | 读什么 | 写什么 |
| :--- | :--- | :--- |
| `apps/web`（构建期） | `data/library/**` | 无 |
| `apps/web`（浏览器） | 构建产物本身 | 无 |
| `apps/admin`（服务端） | `data/library/**`、`data/raw-novel/**`、`data/preprocess-novel/**`、`.data/annotation-drafts/**`、`.data/split-policies/**` | `data/library/**`、`data/raw-novel/**`、`data/preprocess-novel/**`、`.data/annotation-drafts/**`、`.data/split-policies/**` |

静态站**不读取** `data/raw-novel/` 与 `data/preprocess-novel/`。后台读取并按红线操作本机语料，写入均为临时文件 + rename 原子替换。

## 否决记录

| 方案 | 否决理由 |
| :--- | :--- |
| Preact | 省约 60 KB gzip，但要背 Base UI / Radix 的 compat 风险（官方未承诺支持，生产构建下有 Dialog/Select 异常的公开报告） |
| refine / react-admin | 卖的是 CRUD 生成、RBAC、i18n；本项目页面少、单人、无权限，而 dataProvider 契约是必付成本 |
| SQLite 作事实源 | CI 只读 git，事实源在本地数据库必然产生"导出快照"这类可被遗忘的步骤 |
| Tiptap 作正文载体 | ProseMirror JSON 不可 diff，与"事实源可 review"冲突 |
| MDX | 本质是可执行代码；自定义引用语法 `{{obs:N}}` 已能满足嵌入需求 |
| Recharts / ECharts | 一张折线图不值得带进 d3 全家桶 |
| 图表库、暗色模式、定时采集 | 需求不存在（见 [00-master-design.md](00-master-design.md) 第 7 节） |
| 内置 LLM / 外部下载器 | 项目内不调用 LLM、不集成 so-novel 等外部下载器；标注草稿由外部工具生成后经校验导入 |

## Node 与工具链

- `engines.node` 已收紧至 `>=22.18`：脚本入口是 `node scripts/*.ts`，依赖 Node 默认的类型剥离，22.12–22.17 不支持；本地开发机为 24.14，CI 取 24
- pnpm 版本只写在根 `package.json` 的 `packageManager`（当前 10.31.0），CI 不硬编码 version —— 否则会出现"本地 12 / CI 11"的静默漂移
- 不使用 `better-sqlite3`（Node 24 需 ≥12.x 的预编译二进制，且本项目根本不需要 SQLite）
- `node:sqlite` 在本机可用（SQLite 3.51.2，零原生依赖），作为将来派生索引的备选，v1 不启用
