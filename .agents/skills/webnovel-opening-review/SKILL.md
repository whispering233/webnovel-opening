---
name: webnovel-opening-review
description: >-
  用于对仓库中单本网络小说开头做独立盲评，产出可导入后台待审核队列的标注草稿与可读评审报告。
  当用户要求审阅、评审或标注某本书的开头、生成开头评审报告或 AI 评审草稿，或使用入口
  /skill:webnovel-opening-review [bookId|书名] 时使用。关键词：网络小说开头、开篇评审、
  开头标注、盲评、证据定位、评审报告、AI 评审草稿。只处理已有合格切章样本的单本书，不做批量评审；
  不自动采集正文、不自动切章、不修改事实源。
metadata:
  version: "1.0.0"
compatibility: 需要 Node.js 22 及以上与项目仓库根目录；脚本仅使用项目现有离线校验与文本函数。
license: MPL-2.0
---

# 网络小说开头 AI 评审

本 Skill 把单本网络小说开头的评审流程、维度口径、证据规则与输出契约固定下来。你负责阅读正文并作出判断，脚本负责资格预检、证据定位、严格校验与确定性报告生成；项目不内置模型，也不接受批量执行。

## 何时使用

- 用户要求审阅、评审、标注某本网络小说的开头，或生成开头评审、AI 评审草稿、开头评审报告。
- 用户调用 `/skill:webnovel-opening-review [bookId|书名]`。
- 需要复核某本书的开头判定是否有正文证据支撑，并希望产出可交给后台人工审核的草稿。

## 边界

- 只评审**单本**书，不做批量评审，不对既有观测或单书评述做审计复核。
- 只接受仓库中**已具备合格切章样本**的书：书目事实与切章记录存在，且本机 `data/preprocess-novel/{bookId}/` 下每章样本与事实源一致。
- 不自动采集正文、不自动下载、不自动切章、不调用外部模型或下载器。
- 不修改 `data/library/`、`data/raw-novel/`、`data/preprocess-novel/`，不直接写 `.data/annotation-drafts/`，不生成单书评述草稿。
- 草稿不是事实源：只有人工在后台审核、修改并保存后才写入 `data/library/`。
- 遇到资格不合格、书名歧义、缺失维度指引、语料缺失或过期时，停止并报告阻断原因，不得猜测或绕过。

## 输入与前置检查

入口：`/skill:webnovel-opening-review [bookId|书名]`

- 接受**精确 `bookId`**，或精确匹配书目 `title` / `altTitles` 的书名或别名。
- 歧义或未命中时停止，列出候选，要求用户改用精确 `bookId`；不做模糊猜测。
- 先运行 `brief` 完成资格预检并读取当前字典、章节索引与 `reviewGuide`。`brief` 会区分书目不存在、未切章、本机缺少样本、样本与事实源不一致等问题。
- 任一前置不满足直接报告阻断原因；不要自行运行采集、下载或切章命令。

## 读取路径白名单与禁读字段

只允许读取下列内容：

| 读取 | 用途 |
| :--- | :--- |
| `data/library/dimensions.json` | 当前维度全集、中文名、层、取值类型、基数、选项/中文名、引用词表、`notes`、`reviewGuide` |
| `data/library/paradigms.json` | 范式归属取值与中文标签 |
| `data/library/motifs.json` | 情节词表（按 `axis` 区分触发/事件） |
| `data/library/books/{id}.json` | **仅经 `brief` 白名单投影**：书名、作者名、平台、分类、章节索引；不得直接把原始书目 JSON 整体读入评审上下文 |
| `data/library/authors.json`、`platforms.json` | 作者名与平台名 |
| `data/preprocess-novel/{id}/NN.txt` | 评审正文，按章顺序逐章或小批读取 |

评审阶段**不读取、不输出、不引用**：`synopsis`、`platformTags`、`importanceTier`、`includedReason`、`book.notes`、榜单名次、既有 `observations` / `evidences`、单书评述或综述正文。唯一例外是 `validate` 内部为引文配额读取既有引文总字数，但不得展示其内容。

## 评审流程：独立盲评 + 定向复核

不启用独立子 Agent，采用单 Agent 盲评后再定向复核：

- [ ] **1. 预检与摘要**：运行 `brief --book <bookId|书名>`，确认资格与 `reviewGuide` 完整，取得当前维度全集、范式/情节词表与章节索引。按 `dimensions` 的 `layer` 顺序阅读，不预设维度数量。
- [ ] **2. 按章阅读**：按章号顺序逐章或小批读取正文；边读边记录候选位置、短引文（≤100 字）与不确定项。不凭简介、标签、记忆或既有结论补结论。
- [ ] **3. 候选记录**：为每个候选判定记录原句、所在章、大致情节；多值维度按实际值分别记录，不把不同值合并成一条。
- [ ] **4. 逐维判定**：对照当前字典逐维给出 `assessed` / `absent` / `na`；结合 `valueType`、`cardinality`、`layer`、`refTable` 与 `reviewGuide` 判定，不凭维度名称猜测。
- [ ] **5. 证据固化**：所有 `assessed` 维度按维度汇总至少挂 1 条证据；用 `locate` 在正文中精确查找引文，取得章内偏移、累计坐标与章节指纹；不手算偏移或累计字数。
- [ ] **6. 定向复核**：草稿完成后不重读全书，只回查位置型维度、低置信项、边界项、多值项、`absent`/`na` 项与遗漏维度对应的原文片段；修正后再进入校验。
- [ ] **7. 校验与报告**：依次运行 `validate`、`report`，必要时运行现有导入校验 `pnpm data:annotate:import`。任一步失败按错误定位修正，不进入人工队列。
- [ ] **8. 人工交接**：导入通过后进入后台待审核草稿；由人工接受、修改并保存，才写入事实源。

## 覆盖、取值与证据规则

维度全集与说明**从运行时字典读取**，数量动态，不在本文或脚本里写死。

- **覆盖**：当前 `dimensions.json` 中每个维度都必须出现观测。`cardinality=single` 恰好一条；`cardinality=multi` 按实际值一条值一条观测，至少一条。
- **状态**：
  - `assessed`：有判定。`valueType=position` 时必须给出起始位置且 `value=null`；其他类型按取值规则给出 `value`。
  - `absent`：评估过但样本内未出现/未闭合。`value=null`，六个位置字段全空，不得挂证据，`note` 必须写明检索范围或判定依据。
  - `na`：该维度对此书不适用。`value=null`，六个位置字段全空，不得挂证据，`note` 必须写明不适用原因。
  - 同一 `multi` 维度不得混用 `assessed` 与 `absent`/`na`。
  - 三种状态与“完全没有观测”不同；缺失维度会被校验拒绝。
- **通用取值规则**：
  - `position`：填 `fromChapter`、`fromChar`、`fromCumulativeChar`；区间观测再填 `toChapter`、`toChar`、`toCumulativeChar`；单点只填 `from*`。
  - `enum`：`value` 必须是 `options` 原值；中文显示名由 `optionLabels` 决定，不得把中文名写进草稿值。
  - `scale`：数字在 `range` 内；`number`：整数；`ratio`：0–1 的数字；`boolean`：布尔值。
  - `ref`：`value` 必须是 `refTable`（`paradigm` 或 `motif`）中的 id。引用 `motif` 时只能选与维度语义匹配的 `axis` 词条；错轴由共享校验规则拒绝。
- **证据**：
  - `assessed` 维度按**维度**汇总至少 1 条证据（挂在其中一条值观测上即覆盖该维度）；证据引文 ≤100 字，且为所在章正文的精确子串。
  - 位置与偏移一律用 `locate` 取得：`locatorCharStart` 为起始偏移，`locatorCharEnd` 为 exclusive 结束偏移，`cumulativeChar` 为累计非空白坐标。
  - 证据 `sourceRef` 统一为「《书名》作者名 · 第 N 章」，多作者用顿号连接；`validate` 会做宽松格式校验（以「《」开头、包含「· 第」并以「章」结尾）。
  - 同一维度内相同引文（章号、起止偏移与引文文本相同）不得重复挂载。
  - `confidence=low` 必须用 `note` 说明不确定点；边界判断写入 `note` 供人工复核。
- **引文预算**：Skill 草稿引文合计目标 `min(2000, floor(样本非空白字符数 × 0.03))` 字，超出由 `validate` 产生本地警告（不失败）；单本总引文（含既有引文）≤3000 字且 ≤正文 3% 的硬上限仍由现有导入校验强制。若导入时因合并既有引文超限，裁剪引文后再导入。
- **`reviewGuide` 完整性**：当前每条维度必须具备非空 `reviewGuide`（`criterion`、`evidence`）；缺失时 `brief` 与 `validate` 明确报错，需先补齐维度字典。

## 输出契约

草稿路径：`.data/ai-review/{bookId}/draft.json`（重跑覆盖）。报告路径：`.data/ai-review/{bookId}/report.md`（由脚本覆盖生成）。

- 草稿严格使用现有 `AnnotationDraftInput` 字段，不新增字段：
  - 顶层：`bookId`、`producer`、`createdAt`（必填，ISO 8601 UTC）、`observations`（非空数组）。
  - 每条观测：`dimensionId`、`state`、`value`、六个位置字段、`note`、`confidence`、`annotatedAt`（可选）、`evidences`。
  - 每条证据：`quoteText`、`locatorChapter`、`locatorCharStart`、`locatorCharEnd`、`chapterSha256`、`sourceRef`、`quoteKind`（可选）、`notes`（可选）。
- `producer` 固定为 `webnovel-opening-review/<version>`；版本唯一来源是本文件 frontmatter 的 `metadata.version`，脚本读取该值生成预期 `producer` 与报告。后台记录 `draft:<producer>` 必须 ≤40 字符。
- 报告固定包含「审阅范围」「覆盖摘要」「逐维结果」「待人工确认」四节；报告只使用业务语言，不出现路径、内部字段名、SHA、规则版本等技术信息；报告不手写新结论或新引文。报告中的引文仅用于本地阅读，后续写入评述/综述必须使用既有引用语法，不得粘贴第二份引文。
- 报告只写入 `.data/ai-review/{bookId}/report.md`（唯一输出路径，不提供自定义输出位置参数）。
- 多值维度多条观测共享位置、说明与置信度；本地警告只出现在命令结果，不写入待审核草稿的 `warnings`。

## 脚本与校验回路

以下命令均从仓库根目录运行（脚本也会基于当前目录与脚本位置定位仓库根）。脚本只读或只写 `.data/ai-review/{bookId}/`，不写事实源与待审核草稿队列。

```bash
# 1) 预检 + 当前维度全集/词表/章节索引（确定性 JSON）
node .agents/skills/webnovel-opening-review/scripts/brief.ts --book <bookId|书名>

# 2) 证据定位（唯一命中返回偏移与累计坐标；零/多命中非零退出）
node .agents/skills/webnovel-opening-review/scripts/locate.ts \
  --book <bookId> --chapter <章号> --quote "<精确引文>" [--occurrence <第几处>]

# 3) 严格校验草稿（输出 JSON，不写盘）
node .agents/skills/webnovel-opening-review/scripts/validate.ts \
  --book <bookId> --file .data/ai-review/<bookId>/draft.json

# 4) 生成确定性报告（先跑同一套校验；只写 .data/ai-review/<bookId>/report.md）
node .agents/skills/webnovel-opening-review/scripts/report.ts \
  --book <bookId> --file .data/ai-review/<bookId>/draft.json

# 5) 现有导入门禁：校验通过后写入 .data/annotation-drafts/（pending）
pnpm data:annotate:import --book <bookId> --file .data/ai-review/<bookId>/draft.json
```

校验回路：`brief → 写 draft.json → validate → report → pnpm data:annotate:import → 后台人工审核`。`validate` 沿用现有草稿校验（含 motif `axis` 规则）并叠加覆盖、按维度证据、`multi` 维度状态一致性、`sourceRef` 基础格式、`absent`/`na`、低置信说明、`createdAt`、`producer`、`reviewGuide` 与引文预算检查；它不替代导入校验。`validate` 与 `report` 共用退出码：结构/校验失败 1，输入/读取失败 2，缺少语料或语料过期 3。

## 后台人工交接

- `pnpm data:annotate:import` 通过后草稿进入 `.data/annotation-drafts/`（pending，不写事实源）。
- 也可由人工在后台单书工作区的草稿审核页点击「扫描 AI 草稿」与「导入待审核」；扫描只读，不自动入队、不轮询。发现草稿时可看到生成时间、覆盖维度数与建议条数，但页面不展示路径。
- 人工在后台接受、修改并保存后才写入事实源；`warnings` 仅在本地命令结果中提示。

## 常见陷阱

- 不要手算偏移或累计坐标：一律调用 `locate`，多命中必须用 `--occurrence` 确认后再写入草稿。
- 不要修改 `data/library/`、`data/preprocess-novel/` 或 `.data/annotation-drafts/`；不要自动采集或切章。
- 不要一次性把原始 `data/library/books/{id}.json` 读入上下文；只用 `brief` 白名单投影，避免污染盲评。
- 不要读取或引用简介、平台标签、重要性分层、入选理由、书目备注、榜单、既有观测/证据或单书评述。
- 不要凭记忆或简介下结论；按章读完样本，位置型维度必须落到可复核的正文位置。
- 不要写死维度清单或维度数量；每次重新运行 `brief` 获取当前字典与 `reviewGuide`，新维度缺指引先补字典。
- 不要把中文显示名写入枚举草稿值；草稿只写 `options` 原值，报告显示字典中文名。
- 不要给 `absent`/`na` 挂证据或填位置；两者必须写清 `note`，低置信项必须写清不确定点。
- 不要跳过 `validate` 直接写报告或导入；`report` 复用同一套校验，草稿不合法会拒绝生成。
- 不要在报告中写路径、内部字段名、SHA 或规则版本，也不要手写新结论。
- 更多细则、报告格式与错误修复见 `references/workflow.md`。
