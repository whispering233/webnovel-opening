# 40 AI 评审 Skill

## 1 定位与边界

为 AI/CLI Agent 提供项目专用 Skill `webnovel-opening-review`，真实目录为 `.agents/skills/webnovel-opening-review/`。Skill 把单本网络小说开头的评审流程、维度口径、证据规则与输出契约固定下来，供外部 Agent 读取本项目并产出可导入的标注草稿与可读评审报告。

- 只处理**单本**已有合格切章样本的书；不做批量执行。
- 项目不内置 LLM：Skill 不调用模型 API，只提供指令、参考文档与确定性脚本；推理由外部 Agent 宿主完成。
- 草稿不是事实源：只有人工在后台接受、修改并保存后才写入 `data/library/`。
- 只提交 `.agents/skills/`；暂不为其他 Agent 专用目录建立符号链接。
- 不生成单书评述草稿，不对既有观测/评述做审计复核，不启用独立子 Agent 交叉评审；后台不渲染报告文件。

## 2 触发、输入与前置

- 触发：用户要求审阅/评审/标注某本书的开头、生成开头评审或 AI 评审草稿时使用；手动入口为 `/skill:webnovel-opening-review [bookId|书名]`。
- 输入：**一本书**。支持精确 `bookId`，或精确匹配 `book.title` / `book.altTitles`；歧义或未命中时停止并列出候选，不做模糊猜测。
- 前置检查（任一不满足即报告阻断原因，不自动采集、不自动切章、不写事实源）：
  1. `data/library/books/{id}.json` 存在且通过 schema，含非空 `novelSource` 与 `chapters`；
  2. 本机 `data/preprocess-novel/{id}/` 存在，且每章 `NN.txt` 的 SHA-256、字符长度、非空白字符数与事实源一致。

### 2.1 读取路径

| 读取 | 用途 |
| :--- | :--- |
| `data/library/dimensions.json` | 当前维度全集、标签、选项/选项中文名、基数、取值类型、引用词表、`notes`、`reviewGuide` |
| `data/library/paradigms.json` | 范式归属取值与中文标签 |
| `data/library/motifs.json` | 情节词表（按 `axis` 区分触发/事件） |
| `data/library/books/{id}.json` | **仅经 `brief` 白名单投影**读取 `book` 基础字段（书名、作者引用、平台、分类）与 `chapters` 索引（章号/标题/字数/累计坐标/指纹/文件名）；禁止直接将原始文件或其被排除字段送入评审上下文 |
| `data/library/authors.json`、`platforms.json` | 作者名、平台名（用于证据出处与报告展示） |
| `data/preprocess-novel/{id}/NN.txt` | 评审正文（按章顺序读取） |

评审阶段**不读取/不输出**：`synopsis`、`platformTags`、`importanceTier`、`includedReason`、`book.notes`、榜单名次、既有 `observations`/`evidences`、单书评述、综述正文。`brief` 输出不得包含上述任何字段，Skill 自测须断言。唯一例外：`validate` 内部可读取既有引文总字数用于配额校验，但不得向评审上下文或报告展示其内容。证据 `sourceRef` 统一为「《书名》作者名 · 第 N 章」，多作者用顿号连接。

### 2.2 写入路径

| 写入 | 说明 |
| :--- | :--- |
| `.data/ai-review/{bookId}/draft.json` | AI 评审草稿（严格对齐现有标注草稿输入契约）；重跑覆盖 |
| `.data/ai-review/{bookId}/report.md` | 由已校验草稿确定性生成的可读报告；重跑覆盖 |
| `.data/annotation-drafts/{draftId}.json` | 由现有导入校验生成（pending，不入库）；Skill 不直接调用写入 |

Skill 永不直接修改 `data/library/`、`data/raw-novel/`、`data/preprocess-novel/`。删除书目时后台一并清理 `.data/ai-review/{bookId}/`。

## 3 审阅流程

采用独立盲评 + 定向复核，不另起子 Agent：

1. **预检与摘要**：运行 `brief`，确认资格、读取当前字典与本书章节索引；不输出简介、标签、分层、榜单、既有标注内容。
2. **按章阅读**：按章号顺序逐章（或小批章节）读取正文；边读边记录候选位置、≤100 字短引文与不确定项，不凭简介或记忆补结论。
3. **逐维判定**：按当前维度全集逐维给出 `assessed` / `absent` / `na`；位置型维度记录起点（必要时终点）；多值维度按实际值分别记录。
4. **证据固化**：所有 `assessed` 维度至少挂 1 条证据；用 `locate` 在正文中精确查找引文并取得章内偏移、累计坐标、`chapterSha256`；不手算偏移或累计字数。
5. **定向复核**：草稿完成后不重读全书，只对位置型维度、低置信项、边界项、多值项与遗漏维度回查对应原文片段；修正后进入确定性校验。
6. **校验与报告**：依次运行 `validate` → `report` → 现有导入校验；任一步失败按错误定位修正，不进入人工队列。
7. **人工交接**：通过导入校验后进入后台待审核草稿；人工接受、修改并保存后才写入事实源。

### 3.1 覆盖与证据规则

- 覆盖：当前 `dimensions.json` 中**每一个维度**都必须出现（数量动态，不写死）；`single` 维度恰好一条观测，`multi` 维度按实际值一条值一条观测。
- `assessed`：按**维度**计至少 1 条证据（挂在其中一条值观测上即覆盖整个维度；每条值观测也可各自挂不同证据）；`position` 型必须填起始位置；引文 ≤100 字，为所在章正文的精确子串。
- `absent` / `na`：`value` 为 null，六个位置字段全空，不得挂证据；`note` 必须写明判定依据（如检索范围）或不适用的原因。
- `confidence=low` 必须用 `note` 说明不确定点；边界判断写入 `note`，供人工复核。
- 引文总量：Skill 草稿目标为 `min(2000, floor(正文非空白字符数 × 0.03))` 字，超出给本地警告；同一引文不得重复挂到多条观测，配额按已挂证据的引文字数累计。硬上限仍为单本总引文（含既有引文）≤3000 字且 ≤正文 3%，由现有校验强制；盲评不知道既有引文占用，若导入时因合并总量超限，需裁剪引文后再导入。
- 多值维度的多条观测共享位置、说明与置信度；Skill 校验的警告只输出在本地命令结果，不写入待审核草稿的 `warnings`（现有导入行为保持不变）。
- `reviewGuide` 缺失的维度不允许进入评审：`brief` 与 `validate` 明确报错。

## 4 输出契约

### 4.1 标注草稿

`draft.json` 严格使用现有 `AnnotationDraftInput` 字段，不新增任何字段：

- 顶层：`bookId`、`producer`、`createdAt`（必填，ISO 8601 UTC）、`observations`（非空数组）；Skill `validate` 拒绝缺失或非法的 `createdAt`，确保报告日期可复现。
- `producer` 固定为 `webnovel-opening-review/<skill version>`，保证后台记录 `draft:<producer>` 不超过 40 字符；Skill 版本只维护在 `SKILL.md` frontmatter 的 `metadata.version`，脚本读取该值生成 `producer` 与报告，自测断言长度上限。
- 每条观测：`dimensionId`、`state`、`value`、六个位置字段、`note`、`confidence`、`annotatedAt`（可选）、`evidences`。
- 每条证据：`quoteText`、`locatorChapter`、`locatorCharStart`、`locatorCharEnd`、`chapterSha256`、`sourceRef`、`quoteKind`（可选）、`notes`（可选）。
- 字段约束、位置公式与引文上限沿用现有标注草稿校验，不在 Skill 内另立一套。

### 4.2 评审报告

`report.md` 只在草稿通过校验后由脚本确定性生成，不手写第二套结论，不引入新证据。固定结构：

1. **审阅范围**：书名、作者、平台、章节数、样本非空白字符数、评审日期（取草稿创建日期）、所用 Skill 版本。
2. **覆盖摘要**：`assessed` / `absent` / `na` 数量、维度总数、证据条数与引文字数。
3. **逐维结果**：按层分组；每维显示中文名、判定值（枚举显示 `optionLabels` 中文名，ref 显示字典中文名）、位置（章号 + 累计字数，区间显示起止）、置信度（高/中/低）、说明、证据引文（章号 + 引文）。
4. **待人工确认**：低置信条目、多值维度、`absent`/`na` 条目。

报告使用业务语言，不出现路径、内部字段名、SHA、规则版本等程序侧信息。报告中的引文仅用于本地阅读，不进入 `data/library`；后续写入评述/综述必须使用 `{{obs:}}` 引用。

## 5 辅助脚本与校验回路

Skill 自带脚本，位于 `.agents/skills/webnovel-opening-review/scripts/`，复用项目现有校验与文本函数，不重写判据。写入范围仅限 `.data/ai-review/{bookId}/`；`.data/annotation-drafts/` 由现有 CLI 或后台导入流程写入，不属于 Skill 脚本直接写入：

| 脚本 | 职责 | 约束 |
| :--- | :--- | :--- |
| `brief` | 资格预检；按当前字典输出单书评审摘要（章节索引、维度与 `reviewGuide`、范式/情节词表） | 只读；白名单投影书目，排除简介/标签/分层/入选理由/备注/榜单/既有标注 |
| `locate` | 输入 `bookId + 章号 + 精确引文`，返回全部命中的章内偏移、累计坐标、`chapterSha256` | 只读；0 次或多次命中时明确失败/列出候选；不自动猜 |
| `validate` | 复用现有草稿校验（含 motif `axis` 共享规则），并叠加覆盖、按维度必挂证据、`absent/na` 约束、同一 `multi` 维度不得混用状态、低置信说明、`createdAt` 必填、`sourceRef` 基础格式、引文预算与 `reviewGuide` 完整性检查 | 只读；不写待审核队列；警告只输出本地 |
| `report` | 先跑校验，通过后从草稿 + 当前字典生成 `report.md` | 仅写 `.data/ai-review/{bookId}/report.md`；草稿不合法则拒绝生成；确定性输出 |

最终以现有 `pnpm data:annotate:import --book <id> --file <draft.json>` 作为入队门禁（或后台草稿审核页「导入待审核」入口调用同一逻辑）。Skill 的校验结果不替代导入校验；导入通过后写入 `.data/annotation-drafts/`（pending）。辅助脚本的离线自测入口为 `pnpm skill:test`。

## 6 后台接入

- **草稿审核页** `/novels/{id}/drafts` 进入时只读检查该书的 AI 评审工作区；「扫描 AI 草稿」按钮始终可见且只读，「刷新队列」只刷新待审核列表。存在可读草稿时展示「发现 AI 评审草稿 · 生成时间 · 覆盖 x 个维度 · m 条建议」卡片与「导入待审核」按钮；文件存在但无法读取时显示中性提示。只有点「导入待审核」才由服务端读取该草稿并调用现有导入校验，成功后刷新待审核队列。不监听文件、不轮询、不自动入队，页面不展示路径等程序侧信息。
- 接口：`GET /api/novels/{id}/ai-review` 返回 `{ available, unreadable, createdAt, itemCount, dimensionCount, hasReport }`；文件存在且可解析为 JSON 对象时 `available=true`（结构不完整仍可点导入，由导入返回具体失败原因），读取/解析失败时 `unreadable=true`。`POST /api/novels/{id}/ai-review/import` 读取 AI 草稿并调用同一导入校验，返回现有 `{ draftId, status, itemCount, warnings }`。两个接口先校验 `id` 为合法书目 id（否则 1001）；文件缺失/书目不存在 1002，草稿无法读取/解析或校验失败 1004，语料缺失/变化 1003。
- **多值草稿接受/回显与保存**：草稿审核接受、标注表单加载与保存往返时，同一 `multi` 维度的多条观测聚合到同一条目（枚举与引用多选均支持），证据合并去重并保持所属观测，位置/说明/置信度取该维度统一值；既有观测 ID 不丢失，保存引用型多值不再误报缺少 ref id。
- **删除书目**：在现有清理范围基础上增加 `.data/ai-review/{id}/`。
- **motif `axis` 校验**：`openingTrigger` 仅接受 `axis=trigger` 的 motif，`openingEvent` 仅接受 `axis=event` 的 motif；导入校验、后台保存校验与 `data:check` 共用同一规则拒绝错轴引用。
- **错误呈现**：扫描与导入失败只返回业务化文案与清理后的字段级原因，不暴露文件路径、CLI 参数或程序术语。

## 7 维度维护与派生

- **单一事实源**：`data/library/dimensions.json`。维度列表、标签、选项/中文名、基数、取值类型、引用词表与评审指引都只在该文件维护。
- **`reviewGuide` 字段**：`dimensionSchema` 增加可空对象 `reviewGuide: { criterion: string, evidence: string, boundary: string | null } | null`（schema 中键存在且可为 null；子字段键均存在，`boundary` 用 null 表示无补充）；`criterion`（判定步骤，≤600 字）与 `evidence`（证据要求，≤300 字）必填，`boundary`（边界/反例/`absent`/`na` 规则，≤300 字或 null）可空。当前维度全部补齐；`data:check` 校验的维度字典要求每条维度具备非空 `reviewGuide`（`criterion`、`evidence` 非空）。admin 与静态站不消费该字段。
- **Skill 不复制维度清单**：`SKILL.md` 与 `references/workflow.md` 只写通用协议；`brief`/`validate`/`report` 运行时按当前字典动态派生，覆盖率、报告维度数与完成度都使用当前维度总数。
- **文档去重**：`docs/db/20-db-analysis.md` 只描述 `dimension` 字段结构与约束，不再复制维度条目与选项值；设计文档与 `data/library/review/index.md` 避免硬编码维度数量（综述改为不依赖固定数量的表述）；综述中的 `{{dim:...}}` 引用缺失由构建期拦截。
- **语义护栏**：`data:check` 校验分析语义依赖的维度 ID 存在且类型/基数/`refTable` 匹配（H1/H2 四项位置维度、`paradigmMembership`、`openingTrigger`、`openingEvent`），改维度时快速失败；`packages/schema/fixtures/base/dimensions.json` 作为 `data:check` 正向基线同步补齐这 7 个维度与 `reviewGuide`。

## 8 验证口径

- `pnpm skill:test`：离线合成 fixture 覆盖 `brief` 资格预检、动态字典与 `reviewGuide` 完整性、白名单投影不含被排除字段、`locate` 唯一/零/多命中与累计坐标、`validate` 各拒绝项与警告（`createdAt`、覆盖、按维度证据、`absent`/`na`、低置信、预算公式、motif axis、去重引用）、`report` 确定性与拒绝非法草稿；不依赖真语料。
- Skill 脚本纳入根 `tsconfig` 的 typecheck 覆盖（`.agents/skills/webnovel-opening-review/scripts/**/*.ts`），并受现有 lint 检查。
- `pnpm data:annotate:test`：补充 motif axis 校验。
- `pnpm data:check:test`：补充 `reviewGuide` 完整性、语义维度护栏与 motif axis 校验。
- `pnpm --filter ./apps/admin test`：补充 AI 评审扫描/导入接口（含 id 格式反例）、删除清理、multi enum/ref 多值草稿“接受 → 回显 → 保存”往返与既有观测 ID/证据保留。
- `pnpm --filter ./apps/web test`：保持既有假设/渲染测试通过；语义护栏变更按需补测试。
- 真语料手工验收（不入 CI）：选一本合格书执行完整 Skill 流程，确认草稿/报告生成、导入、后台扫描与人工审核可用；不得写入事实源除非人工确认。
