# 架构

## 技术栈

| 层 | 选型 | 版本基线 | 理由 |
| :--- | :--- | :--- | :--- |
| 语言 | TypeScript | 5.x | — |
| 包管理 | pnpm workspace | 10.31 | `packageManager` 字段为唯一版本源 |
| 静态站 | Astro | 7.x | 综述页零 JS、内容集合直接吃 JSON/Markdown |
| 后台前端 | Vite + React | 8.x / 19.x | 交互密集，SPA 足够 |
| 后台服务 | Hono | 4.x | 轻量、运行在 Node |
| 组件 | shadcn/ui（Base UI 底座）+ Tailwind v4 | `@base-ui/react` 1.9 | 源码入仓，无运行时依赖 |
| 表单 | react-hook-form + zod | 7.x / 4.x | 与 shadcn 直接对接 |
| 表格 | `@tanstack/react-table` | 9.x | 矩阵视图的排序/筛选基础 |
| 长文排版 | `@tailwindcss/typography` | 0.5.x | v4 下用 `@plugin` 加载 |

## 包结构

```text
apps/
├── web/      Astro 静态站（展示页 + 综述页）
└── admin/    Vite + React 后台 SPA（永不部署）
packages/
├── schema/   Zod schema + TS 类型 + data:check 校验
└── ui/       无状态展示组件 + tokens.css
scripts/      命令行入口（切章、校验、采集、门禁）
```

现状：`apps/web` 与 `scripts/` 下的三个子目录（`split` / `data-check` / `collect`）已实现；`gate/` 待本批新增；`apps/admin` 只有 workspace 骨架，界面未开始。

## 依赖链

```text
packages/ui      ─┐
packages/schema  ─┴─→  apps/web
                 ─┴─→  apps/admin
```

必须成立的三条：

1. `apps/*` 依赖 `packages/*`，反向不成立
2. `packages/schema` 与 `packages/ui` **互不依赖**
3. `apps/web` 与 `apps/admin` **互不依赖**

pnpm 按 workspace 依赖做拓扑构建，一旦出现环会直接失败。第三条是为了让静态站的构建图不含后台任何代码 —— 这是"原文不入产物"的结构保证，不是纪律。

## 运行时

| 进程 | 命令 | 生命周期 |
| :--- | :--- | :--- |
| 静态站开发 | `pnpm --filter ./apps/web dev` | 按需 |
| 静态站构建 | `pnpm --filter ./apps/web build` | 本地或 CI |
| 后台 | `pnpm --filter ./apps/admin dev` | 目标形态：本机常驻、绑定 127.0.0.1；当前无 `dev` 脚本，界面未实现 |

后台的 Hono 服务与 Vite dev server 通过开发代理连接；生产构建只产出静态站，后台无构建产物。

## 数据访问

| 侧 | 读什么 | 写什么 |
| :--- | :--- | :--- |
| `apps/web`（构建期） | `data/library/**` | 无 |
| `apps/web`（浏览器） | 构建产物本身 | 无 |
| `apps/admin`（服务端） | `data/library/**`、`data/preprocess-novel/**` | `data/library/**` |

静态站**不读取** `data/raw-novel/` 与 `data/preprocess-novel/`。后台读取并只读语料。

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

## Node 与工具链

- `engines.node` ≥22.18（本批需同步改 `package.json`：脚本入口是 `node scripts/*.ts`，依赖 Node 默认的类型剥离，22.12–22.17 不支持）；本地开发机为 24.14，CI 取 24
- pnpm 版本只写在根 `package.json` 的 `packageManager`，CI 不硬编码 version —— 否则会出现"本地 12 / CI 11"的静默漂移
- 不使用 `better-sqlite3`（Node 24 需 ≥12.x 的预编译二进制，且本项目根本不需要 SQLite）
- `node:sqlite` 在本机可用（SQLite 3.51.2，零原生依赖），作为将来派生索引的备选，v1 不启用
