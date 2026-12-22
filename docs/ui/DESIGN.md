# 界面规范

## 风格族

一套色相与间距基准，三个变体。变体差异只允许出现在下表列出的六个维度上。

| 变体 | 用于 | 版心 | 圆角 | 阴影 | 字体 | 彩色 |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 论文 | 综述页、书评述 | 700px | 0 | 无 | 衬线 | 仅 hyperref blue |
| 数据表 | 展示页矩阵、详情 | 1600px | 0 | 无 | 表格内 sans | + scale 色阶 |
| 工具 | 后台 | 1280px；单书标注工作台（`/novels/{id}/annotate`）视口 ≥1440px 进入宽屏模式（流式最大 1600px） | 8px | 无 | sans | + 语义色 |

纪律：**不得从变体往另一个变体借规则。** 矩阵用了列分隔线，不代表综述页的表格可以有竖线。

## 色板

| token | 值 | 用途 |
| :--- | :--- | :--- |
| `--color-ink` | `#111111` | 正文、标题、三线表的粗线 |
| `--color-paper` | `#ffffff` | 纸面，纯白不泛黄 |
| `--color-hyperref-blue` | `#0b5394` | 链接与交叉引用；论文变体里唯一允许的彩色 |
| `--color-theorem-ground` | `#f5f5f0` | 引文块与代码块浅底 |
| `--color-muted` | `#6b6b66` | 图注、元数据、次要信息 |
| `--color-rule` | `#d4d4d0` | 表头细线、极次级分隔 |
| `--color-success` | `#10b981` | 工具变体：成功状态，仅小面积 |
| `--color-alert` | `#ef4444` | 工具变体：错误、未读数，仅小面积 |
| `--color-warn` | `#f59e0b` | 工具变体：待确认状态，仅小面积 |
| `--color-success-ink` | `#047857` | 工具变体：成功状态文字与描边 |
| `--color-alert-ink` | `#b91c1c` | 工具变体：错误状态文字与描边 |
| `--color-warn-ink` | `#b45309` | 工具变体：警告状态文字与描边 |
| `--color-success-surface` | `#ecfdf5` | 工具变体：成功提示浅底 |
| `--color-alert-surface` | `#fef2f2` | 工具变体：错误提示浅底 |
| `--color-warn-surface` | `#fffbeb` | 工具变体：警告提示浅底 |
| `--color-ink-hover` | `rgba(17, 17, 17, 0.06)` | 工具变体：导航与交互 hover 浅底 |
| `--color-scale-1` | `#0b5394` | 数据表：位置型维度「最快」档 |
| `--color-scale-2` | `#4a7fb5` | 第二档 |
| `--color-scale-3` | `#9db8d2` | 第三档 |
| `--color-scale-4` | `#e8e8e4` | 「最慢」档；空格用 `--color-paper` 区分 |

`--color-scale-*` 是由 hyperref blue 与纸白插值得到的派生值，**尚未用实际数据校验对比度**。原型阶段需用真实分布验证相邻档是否可辨，必要时替换。

刻意不引入第二套蓝（如 `#3b82f6`）与第二套深灰（如 `#1e293b`）：token 文件里出现两组近似色，任何一次配色调整都会漏掉一边。

### 暗色主题（仅后台）

仅后台支持双态手动暗色模式（浅色 / 暗色，默认浅色，`localStorage` 键 `wn-admin-theme`）；静态站保持浅色，不设置 `data-theme`。暗色 token 在 `packages/ui/tokens.css` 的 `html[data-theme='dark']` 作用域覆盖，语义变量名不变，按明度反转暖中性关系：

| token | 暗色值 | 用途 |
| :--- | :--- | :--- |
| `--color-ink` | `#f0f0eb` | 正文、标题、强调文字与反转主按钮底 |
| `--color-paper` | `#1b1b18` | 卡片、导航、输入等纸面 |
| `--color-theorem-ground` | `#111110` | 页面底、引文/选区/进度浅底 |
| `--color-muted` | `#a6a69e` | 次要文字与元数据 |
| `--color-rule` | `#3a3a35` | 分隔线与边框 |
| `--color-hyperref-blue` | `#7fb2e5` | 链接与交叉引用 |
| `--color-ink-hover` | `rgba(240, 240, 235, 0.08)` | 交互 hover 底色 |
| `--color-success` / `alert` / `warn` | 保持 `#10b981` / `#ef4444` / `#f59e0b` | 小面积状态色 |
| `--color-success-ink` / `surface` | `#6ee7b7` / `#10261f` | 成功状态文字与浅底 |
| `--color-alert-ink` / `surface` | `#fca5a5` / `#2b1516` | 错误状态文字与浅底 |
| `--color-warn-ink` / `surface` | `#fcd34d` / `#2a2110` | 警告状态文字与浅底 |
| `--color-scale-1..4` | `#7fb2e5` / `#5c8fb8` / `#40687f` / `#2a3b45` | 数据表色阶的暗色版本 |

按 WCAG 2.x 相对亮度计算，暗色下正文对 `paper`/`ground` 对比度约 15:1，`muted` 约 7:1，链接蓝约 7.7:1，语义文字对各自 surface 9–11:1；暗色 `--color-scale-*` 尚未用真实数据校验对比度（同浅色声明）。AntD 组件暗色映射通过 `createAdminTheme('dark')` 的 `darkAlgorithm` 与暗色语义 token 完成，主色反转 ink 并显式设置主按钮文字色；两侧均通过 `colorPrimaryBg` / `colorPrimaryBgHover` 映射 ink 轻量叠加底作为选中/激活浅底（AntD 专用叠加色，基准对齐 `--color-ink-hover`，hover 略增；不新增项目 token），保证选中行文字对比度；浅色映射保持 ink 主色。

## 字体

| token | 取值 | 用途 |
| :--- | :--- | :--- |
| `--font-prose` | `'Source Serif 4', 'Noto Serif SC', 'Songti SC', 'SimSun', serif` | 综述正文、书评述 |
| `--font-ui` | `'Inter', system-ui, -apple-system, 'PingFang SC', 'Microsoft YaHei', sans-serif` | 界面、表格、表单 |
| `--font-mono` | `ui-monospace, 'SFMono-Regular', Menlo, monospace` | 代码、指纹、数值列 |

中文衬线必须显式入链：源规范的替代链（Computer Modern / Source Serif / Georgia）不含中文字体，中文会落到系统默认的黑体，与「全文衬线」直接矛盾。

自托管，不用 CDN：`@fontsource/noto-serif-sc` 与 `@fontsource/noto-sans-sc` 提供按 unicode-range 切片的版本；需要更小的子集时用 `cn-font-split` 按实际用字再切。`font-display: swap` 配合 `fontaine` 生成 fallback 度量，避免中文 webfont 加载造成的 CLS。

## 字号阶梯

| token | 字号 | 行高 | 字距 | 用途 |
| :--- | :--- | :--- | :--- | :--- |
| `--text-display` | 34px | 1.2 | -0.01em | 综述标题；工具变体标题用 `--text-heading`（26px） |
| `--text-heading` | 26px | 1.25 | — | 一级小节；工具变体一级标题用 20px |
| `--text-subheading` | 20px | 1.3 | — | 二级小节 |
| `--text-body-lg` | 17px | 1.8 | — | 中文正文（论文）；工具变体正文用 `--text-small`（13px / 1.5） |
| `--text-body` | 14px | 1.8 | — | 中文正文（紧凑）；表格内用 `--font-ui` |
| `--text-small` | 13px | 1.5 | — | 工具变体列表、工具条 |
| `--text-label` | 12px | 1.4 | 0.04em | 图注、标签、元数据 |

**中文正文行高取 1.8，不是源规范的 1.55。** 1.55 是按拉丁文密度给的；汉字字形方正、信息密度高，1.55 会显得拥挤。

标注工作台章节正文默认 18px，阅读工具栏可调 14–28px（步进 2px，仅作用于章节正文）；其余工具变体正文仍使用 `--text-small`（13px）。

Latin 正文可保持 1.55，中文 1.8 —— 同一个风格的两种文字各取其正确落值。

## 间距

基准 4px。阶梯：4 / 8 / 12 / 16 / 24 / 32 / 48 / 64。

| 变体 | 区块间距 | 卡片内边距 | 元素间距 |
| :--- | :--- | :--- | :--- |
| 论文 | 48px | 16px | 12px |
| 数据表 | 32px | 16px | 8px |
| 工具 | 32px | 24px | 8px |

## 版式

| 变体 | 版心 | 定位 |
| :--- | :--- | :--- |
| 论文 | 700px，居中，单栏 | 细读 |
| 数据表 | 1600px 流式 | 横向比较 |
| 工具 | 顶部单行居中导航 + 内容区 1280px | 扫描与编辑 |

工具变体的顶部导航：单行居中，与内容区同宽（默认 1280px）；左侧品牌，中间导航项，右侧 40×40 主题切换图标按钮。仅单书标注工作台路由 `/novels/{id}/annotate` 在视口 ≥1440px 时进入宽屏模式（书目列表、单书评述、草稿审核保持 1280px），顶部导航与内容区同步为流式最大 1600px（视口 ≥1664px 时达到完整 1600px）；视口 <1440px 时回退 1280px。单书标注工作台采用固定两栏（左:右 ≈ 7:3，右栏约 30% 限幅 360–480px，间距 16px）：左栏章节正文全文展示，右栏批注面板与章节卡片顶部对齐并 `sticky` 在顶部导航下方；两栏宽度恒定，不提供连续拖拽调宽；不使用 `Drawer` 与右下角浮层按钮。矩阵视图按数据表变体使用 1600px。

后台不做移动端适配：它是本地桌面工具，断点与移动端导航抽屉是纯浪费。

### 后台组件库

后台使用 Ant Design v6 组件；主题由 `ConfigProvider` 映射本文件的语义 token（8px 圆角、无阴影、语义色、中文语言包）；后台浅/暗双主题通过 `createAdminTheme(mode)` 的 `defaultAlgorithm` / `darkAlgorithm` 切换，暗色主色反转 ink 并显式设置主按钮文字色，两侧以 ink 轻量叠加色覆盖 `colorPrimaryBg` / `colorPrimaryBgHover` 作为选中/激活浅底（AntD 专用叠加色，不新增 `tokens.css` 变量），保证选中行对比度。Ant Design v6 默认注入纯 CSS Variables（`--ant-*` 命名空间）；项目 token 仍在 `packages/ui/tokens.css`（`--color-*` / `--font-*` 等），不手写或覆盖 `--ant-*`。全局样式声明 `@layer theme, base, antd, components, utilities;` 后再导入 Tailwind 4，并用 `StyleProvider layer` 包裹 `ConfigProvider` 使 antd 样式降权到 `antd` 层；不引入 `antd/dist/reset.css`。

后台页面只展示业务语言；程序侧技术字段不进入页面（需要排查时看文件、日志或数据体检页）。

## 组件

### 编号小节

格式「1 引言」「1.1 背景」，编号与标题之间 12px 空隙，不用制表符。编号不缩进，与标题左对齐。

### 摘要块

最大宽度 36rem，左右各 32px 内边距，居中。上方 12px / 700 居中小标题「摘要」。正文 14px 衬线、行高 1.8。

### 引文块

替代源规范的「定理环境」：浅底 `--color-theorem-ground` 或 `--color-paper` 底配 2px ink 左线，零圆角，内边距 12px 16px。标签 12px / 700 正体（如「引文 3」），正文 14px 斜体衬线。

### 三线表（论文）

顶部 2px ink、表头下 1px `--color-rule`、底部 2px ink，单元格内边距 4px 12px，数值列右对齐。无竖线、无斑马纹。表题在表上方，格式「表 1：」。

### 矩阵表（数据表）

列数多时**允许** 1px 列分隔线或列底色区分，**允许**斑马纹。这是刻意的偏离：三线表是为 3–5 列设计的，维度列较多时无分隔会让眼睛无法横向追踪。数值列用 `--font-ui` + `font-variant-numeric: tabular-nums`。

### 参考文献条目

14px 衬线、行高 1.5、悬挂缩进（`padding-left: 1.5em` + `text-indent: -1.5em`），编号 `[1]`。条目之间 8px。

### 内容卡（工具）

`--color-paper` 底、8px 圆角、1px `--color-rule` 描边、内边距 24px、**无阴影**。分组靠描边与留白，不靠投影：密集表单里多层阴影会让"这张卡是否叠在另一张上"变得不可判断。

### 顶部导航（工具）

单行居中导航，与内容区同宽（默认 1280px，单书标注工作台宽屏模式流式最大 1600px），`--color-paper` 底、底部 1px `--color-rule`。左侧品牌；中间导航项字号 14px、最小点击高度 40px、左右内边距 14px、项间距 4px；右侧 40×40 主题切换图标按钮。当前项字重 700 且底部 2px ink 线；hover 使用 `--color-ink-hover` 底色，过渡 150ms。

## 允许与禁止

### 论文

- 允许：全文衬线、编号小节、三线表、hyperref blue 链接、零圆角零阴影
- 禁止：表格竖线与斑马纹、彩色大按钮与渐变、无衬线正文、圆角、阴影、装饰图形与 emoji

### 数据表

- 允许：列分隔线、斑马纹、scale 色阶、tabular-nums、chip 多值
- 禁止：圆角、阴影、渐变、装饰插画

### 工具

- 允许：8px 圆角、1px 描边卡、语义色小面积、150ms 过渡
- 禁止：阴影、渐变、超过 12px 的圆角、导航项之间堆叠无关动作、两套以上图标风格

## 对源规范的四条偏离

| 偏离 | 源规范 | 本项目 | 理由 |
| :--- | :--- | :--- | :--- |
| 中文正文行高 | 1.55 | 1.8 | 中文密度与拉丁文不同 |
| 综述正文对齐 | `justify` | `start` | 浏览器缺标点挤压（`text-spacing-trim` 非 Baseline），中文行末会留空洞；仅摘要块保留 justify |
| 表格竖线 | 绝对禁止 | 数据表变体允许 | 维度列较多时需要列分隔才能横向追踪 |
| 卡片圆角 | 全部 0 | 工具变体 8px | 密集表单需要分组线索，而阴影同样被禁 |

## 认证与实验性

| 特性 | 支持情况 | 结论 |
| :--- | :--- | :--- |
| `text-spacing-trim`（标点挤压） | Chrome / Edge 123+；Safari、Firefox 无 | 非 Baseline，只能做渐进增强 |
| `text-autospace`（中英自动间距） | Firefox 145+、Safari 27+；Chrome 无 | 非 Baseline，只能做渐进增强 |

因此**中英混排的间距由内容层与组件层保证**（渲染时插入间隔或避免长段混排），不依赖 CSS。避头尾同理，靠组件控制。

## token 落点

项目 token 全部写在 `packages/ui/tokens.css`，用 Tailwind v4 的 `@theme` 声明，产出原生 CSS 变量。自定义组件只消费 `var(--...)` 与工具类，不写裸 CSS、不写内联样式。`tokens.css` 为工具变体提供默认 `--layout-measure: 1280px` 与宽屏 `--layout-measure-wide: 1600px`（语义变量，由单书标注工作台宽屏模式启用）。

三个变体通过 `.variant-paper` / `.variant-data` / `.variant-tool` 三个类切换差异项，而不是复制三套 token。

后台 Ant Design v6 的 Design Token 属于组件库运行时派生值，由 `ConfigProvider theme.token` / `components` 从项目 token 映射生成（`--ant-*` 命名空间），不复制到 `tokens.css`，也不允许在业务组件中手写 `--ant-*` 覆盖。
