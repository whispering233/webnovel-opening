# webnovel-opening

网络小说「开头」的文本研究项目。把中文网络小说的前 30 章当作研究对象，测量「黄金三章」这条行业规范在真实文本里的落地程度，并测绘它之外的开头范式。

产出两份静态读物与一个本地工具：

| 产物 | 形态 | 面向 |
| :--- | :--- | :--- |
| 静态展示页 | 矩阵（书 × 维度）+ 个案详情页 + 名次曲线 | 查阅与比较证据 |
| 调查研究综述页 | 论文式长文（编号小节 / 摘要 / 脚注 / 参考文献） | 阅读论证 |
| 后台管理 | 仅 localhost 的 SPA + 本地服务 | 作者自己 |

在线站点：<https://whispering233.github.io/webnovel-opening/>（GitHub Pages 项目站，随 `main` 自动发布）

## 范围

| 约束 | 取值 |
| :--- | :--- |
| 章节上限 | 30 章 |
| 字数上限 | 累计 10 万字 |
| 采样规则 | 按整章截断，取两者先到者 |
| 跨书比较坐标 | 累计字数；章号只作表述单位 |

## 数据流

```
data/raw-novel/{slug}.txt                原始文本（不入库）
        │  pnpm data:split：切章 + 清洗 + 判据 + 指纹
        ▼
data/preprocess-novel/{slug}/01..30.txt  切章产物（不入库）+ _report.json
        │  人工标注
        ▼
data/library/**                          唯一事实源（入库、可 diff）
        ▲
        │  pnpm data:ranks：榜单快照（经真实无头浏览器）
data/library/ranks/*.json

        │  构建期读取 + Zod 校验
        ▼
apps/web 静态产物                         公开（不含原文）
```

章节正文始终不入库：库里只有章号、标题、字数与 SHA-256 指纹，引文自包含在证据条目里。

## 命令

```bash
pnpm typecheck          # 全 workspace 类型检查
pnpm lint               # ESLint
pnpm data:check         # 事实源全量校验
pnpm data:split --book <id> --raw <path>   # 切章，产出 _report.json（--encoding 可覆盖编码探测）
pnpm data:ranks --board qidian-monthly-ticket --period 2026-11   # 采榜单
pnpm data:books --from-rank "<书名>" --slug <id>                  # 由快照建书目草稿
pnpm gate:source        # 站点源码不得出现语料路径字面量
pnpm gate:dist          # 构建产物不得残留 {{...}} 或无前缀站内链接
pnpm gate:md            # Markdown 不得直接粘贴 ≥40 字引文
```

自测：`pnpm data:check:test`、`pnpm data:split:test`、`pnpm data:collect:test`、`pnpm gate:test`。

采集只经真实浏览器（`--headless --dump-dom`），不做伪造 UA、不解析挑战脚本、不维护 cookie 池；默认限速 20 次/分，手动单次运行。

## 目录

```text
apps/
├── web/       Astro 静态站（首页 / 矩阵 / 综述 / 单书详情）
└── admin/     本机后台（仅骨架，永不部署）
packages/
├── schema/    Zod schema + 类型 + 数据校验
└── ui/        版式 token（三变体）
data/
├── raw-novel/            原始文本（不入库）
├── preprocess-novel/     切章产物（不入库）
└── library/              唯一事实源（入库）
scripts/                  切章、校验、采集、门禁的 CLI
docs/                     设计文档，入口见 docs/docs-map.md
```

## 版权与数据边界

- 原始文本与切章产物**不入 git**，只在本机
- 静态产物**不含原文**，只含元数据、指标、名次、章节指纹与受限引文
- 引文单条 ≤100 字，单本累计 ≤3000 字且 ≤正文 3%
- 语料不进 CI，不在 GitHub 服务端留存
- 榜单快照保留书名与作者名等公开元数据，用于头部定位与抽样框说明，**不支撑任何比例结论**

## 许可

本项目代码与文档采用 [Mozilla Public License 2.0](LICENSE)（MPL-2.0）许可，详见根目录 [`LICENSE`](LICENSE)。各 workspace 的 `package.json` 已同步声明 `"license": "MPL-2.0"`。

## 状态

`v0.0.2`：CI 与构建门禁上线，切章修复完成；仍无真实书目与观测。

| 项 | 现状 |
| :--- | :--- |
| CI / 站点 | `ci.yml` 三 job 绿；站点已发布，产物不含原文 |
| 构建门禁 | 源码扫描、产物完整性、Markdown 引文三条，含正反例自测 |
| 切章管线 | 可用；目录块全篇识别、卷边界只报告、判据失败不写样本 |
| 榜单快照 | 一期 top100（2026-11 起点月票榜） |
| 书目 / 观测 / 引文 | 0 / 0 / 0，下一批次补 |

设计文档见 [docs/docs-map.md](docs/docs-map.md)。
