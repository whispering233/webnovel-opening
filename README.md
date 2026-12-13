# webnovel-opening

网络小说「开头」的文本研究项目。把中文网络小说的前 30 章当作研究对象，测量「黄金三章」这条行业规范在真实文本里的落地程度，并测绘它之外的开头范式。

产出两份静态读物与一个本地工具：

| 产物 | 形态 | 面向 |
| :--- | :--- | :--- |
| 静态展示页 | 矩阵（书 × 维度）+ 个案详情页 | 查阅与比较证据 |
| 调查研究综述页 | 论文式长文（编号小节 / 摘要 / 脚注 / 参考文献） | 阅读论证 |
| 后台管理 | 仅 localhost 的 SPA + 本地服务 | 作者自己 |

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
        │  切章 + 清洗 + 校验
        ▼
data/preprocess-novel/{slug}/01..30.txt  切章产物（不入库）
        │  自动派生
        ▼
book_chapter / book_chapter_metrics       章节指纹、字数、对话占比
        │  人工标注
        ▼
data/library/**                           唯一事实源（入库、可 diff）
        │  构建期读取 + Zod 校验
        ▼
apps/web 静态产物                         公开（GitHub Pages）
```

## 目录

```text
apps/
├── web/       Astro 静态站（展示页 + 综述页）
└── admin/     Vite + React 后台（永不部署）
packages/
├── schema/    Zod schema + 类型 + 数据校验
└── ui/        无状态展示组件 + tokens.css
data/
├── raw-novel/            原始文本（不入库）
├── preprocess-novel/     切章产物（不入库）
└── library/              唯一事实源（入库）
docs/                       设计文档，见 docs/docs-map.md
```

## 版权与数据边界

- 原始文本与切章产物**不入 git**，只在本机
- 静态产物**不含原文**，只含元数据、指标、名次、章节指纹与受限引文
- 引文单条 ≤100 字，单本累计 ≤3000 字且 ≤正文 3%
- 语料不进 CI，不在 GitHub 服务端留存

## 状态

设计与文档阶段，尚无实现代码。文档见 [docs/docs-map.md](docs/docs-map.md)。
