# 架构

## 技术栈

| 层 | 选型 | 版本基线 | 理由 |
| :--- | :--- | :--- | :--- |
| 语言 | TypeScript | 6.x | 严格模式，Node 原生类型剥离直跑 TS 脚本 |
| 包管理 | pnpm workspace | 10.31 | `packageManager` 字段为唯一版本源 |
| 静态站 | Astro + Tailwind v4 | 7.4 / 4.3 | 综述页零 JS、内容集合直接吃 JSON/Markdown |
| 后台前端 | Vite + React + Ant Design v6 + Tailwind v4 | 8.4 / 19.3 / 6.7 / 4.3 | 交互密集，SPA 足够；表单/控件/弹层用 Ant Design v6 |
| 后台服务 | Hono | 4.13 | 轻量、运行在 Node |
| 校验 | Zod | 4.6 | 一份 schema 三用：表单/API、构建期、泄露白名单 |
| 图表/排版 | 手写 SVG + 论文/数据/工具三变体 token | — | 一张折线图不引入图表库；长文排版不依赖重型组件库 |

后台控件与交互统一使用 Ant Design v6（含 `@ant-design/icons`），样式主题通过 `ConfigProvider` 映射 `packages/ui/tokens.css` 的语义 token；不再手写基础表单控件与弹层。静态站的矩阵仍用原生 module script 与手写 SVG；不引入第二套后台组件库。

### 后台样式与 Ant Design CSS Variables

- Ant Design v6 的 `@ant-design/cssinjs` 默认采用纯 CSS Variables 架构：运行时注入组件样式与 `--ant-*` 变量；本后台显式设置 `cssVar.key: 'wn-admin'`，AntD 组件根类带 `wn-admin`（CSS 变量与样式随组件样式注入到 `@layer antd`）。项目 token 位于 `packages/ui/tokens.css`（Tailwind v4 `@theme` 生成的 `--color-*` / `--font-*` 等命名空间），两者命名空间分离，**不手写或覆盖 `--ant-*` 变量**。
- 主题配置集中在后台根节点：`createAdminTheme(mode)` 按 `theme.defaultAlgorithm` / `theme.darkAlgorithm` 生成浅色/暗色两套 ThemeConfig，经 `<ConfigProvider theme={...} locale={zhCN}>` 注入；浅色映射保持不变，暗色把背景/文字/边框/链接/语义色映射到 `html[data-theme='dark']` 的暗色 token，并将 `colorPrimary` 设为反转 ink、主按钮文字显式设为深色以保持对比度；两侧均显式设置 `colorPrimaryBg` / `colorPrimaryBgHover` 为 ink 的轻量叠加色（浅色 `rgba(17,17,17,.06/.10)`，暗色 `rgba(240,240,235,.08/.12)`；AntD 专用叠加色，基准对齐 `--color-ink-hover` 的 `.06/.08`，hover 略增，不新增 `tokens.css` 变量），避免单色主色自动派生深灰选中底导致文字对比度不足；保留 `cssVar.key: 'wn-admin'` 与 `components` 映射（Button 三态阴影 none）。`theme.ts` 取值以字面色值书写，并与 `tokens.css` 的 `html[data-theme='dark']` 块保持同名同值；`borderRadius: 8`、`fontFamily: var(--font-ui)`、`boxShadow*: none` 等继续映射到项目 token；具体消费通过 `token`/`useToken`，不在组件内覆写 antd 内部类名。
- 主题模式仅作用于后台：双态手动切换（浅色/暗色，默认浅色），偏好存 `localStorage` 键 `wn-admin-theme`（非法值或读取异常回退浅色）；`apps/admin/index.html` `<head>` 内联首屏脚本在渲染前设置 `document.documentElement.dataset.theme`，React 初值同步读取（state 初始化，非 effect）防闪白；暗色 token 写在 `packages/ui/tokens.css` 的 `@theme` 之外、以 `html[data-theme='dark']` 作用域覆盖（不用 `@theme inline`），`color-scheme` 随主题切换；静态站不设置 `data-theme`，保持浅色；不读取 `prefers-color-scheme`，不提供跟随系统第三态。
- 与 Tailwind v4 共存：全局样式文件顶层先声明 `@layer theme, base, antd, components, utilities;` 再 `@import 'tailwindcss';`；根节点必须用 `<StyleProvider layer>`（来自 `@ant-design/cssinjs`，作为直接依赖与 antd 版本对齐）包裹 `<ConfigProvider>`，使 antd 样式降权到 `antd` 层，Tailwind 的 base/utilities 与项目自定义样式可按层覆盖。
- 不引入 `antd/dist/reset.css`（与 Tailwind preflight 重复）；`message`、`modal`、`notification` 等通过 Ant Design `<App>` 上下文使用，避免静态方法拿不到 `ConfigProvider` 主题。
- 不启用 `zeroRuntime`（本地工具 SPA，浅/暗双主题）；若未来启用，必须同时引入 `antd/dist/antd.css` 并放进 `layer(antd)`，否则其权重会高于 `StyleProvider layer` 注入的样式。
- 已实测验证：`@layer` 顺序、CSS Variables 注入与 Tailwind preflight/utilities 的计算样式无冲突；`antd lint` 检查废弃 API 与可访问性；API 查询使用本地 `@ant-design/cli` 与项目 `.agents/skills/antd`；中文 `locale` 与 `dayjs/locale/zh-cn` 同步设置。

## 包结构

```text
apps/
├── web/      Astro 静态站（展示页 + 综述页）
└── admin/    Hono 服务端 + Vite/React 前端（本机工具，永不部署）
packages/
├── schema/   Zod schema + TS 类型 + data:check 校验
└── ui/       共享版式 token（tokens.css）
scripts/      命令行入口（切章、raw 清洗、校验、采集、下载、标注草稿、门禁）
```

现状：`apps/web`、`apps/admin`（服务端 + 前端 + 标注工作台 + 榜单页）与 `scripts/` 下各子目录均已实现；仓库事实源（git 跟踪）有 29 个榜单快照共 2612 条名次（起点月票榜 2025-01..2026-11 共 23 期 top100；2026-12-19 番茄四总榜与起点畅销榜/签约新书榜当前快照）、11 平台 43 个已登记榜单（起点月票榜支持历史月份，起点畅销榜、阅读指数榜、签约新书榜与番茄阅读榜/新书榜/追更榜/完本榜当前快照可采集）、8 本书目（6 本已写入切章事实，共 162 章），尚无观测与引文。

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
| `apps/admin`（服务端） | `data/library/**`、`data/raw-novel/**`、`data/preprocess-novel/**`、`.data/ai-review/**`、`.data/annotation-drafts/**`、`.data/split-policies/**` | `data/library/**`、`data/raw-novel/**`、`data/preprocess-novel/**`、`.data/ai-review/**`（仅删除时清理）、`.data/annotation-drafts/**`、`.data/split-policies/**` |
| AI 评审 Skill（外部 Agent） | `data/library/dimensions.json`、`paradigms.json`、`motifs.json`、`books/{id}.json`（仅经 brief 白名单投影）、`authors.json`、`platforms.json`、`data/preprocess-novel/{id}/NN.txt` | `.data/ai-review/{id}/draft.json`、`report.md`（仅此工作区由 Skill 写）；`.data/annotation-drafts/` 由现有 CLI/后台导入写入；不写事实源与语料 |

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
| 图表库、定时采集 | 需求不存在（见 [00-master-design.md](00-master-design.md) 第 7 节） |
| 内置 LLM / 外部下载器 | 项目内不调用 LLM、不集成 so-novel 等外部下载器；标注草稿由外部工具生成后经校验导入 |

## Node 与工具链

- `engines.node` 已收紧至 `>=22.18`：脚本入口是 `node scripts/*.ts`，依赖 Node 默认的类型剥离，22.12–22.17 不支持；本地开发机为 24.14，CI 取 24
- pnpm 版本只写在根 `package.json` 的 `packageManager`（当前 10.31.0），CI 不硬编码 version —— 否则会出现"本地 12 / CI 11"的静默漂移
- 不使用 `better-sqlite3`（Node 24 需 ≥12.x 的预编译二进制，且本项目根本不需要 SQLite）
- `node:sqlite` 在本机可用（SQLite 3.51.2，零原生依赖），作为将来派生索引的备选，v1 不启用
