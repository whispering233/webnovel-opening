# 详细工作流

本文件是 `webnovel-opening-review` 的操作细则。维度全集、中文名、选项、引用词表与 `reviewGuide` 不在文档中复制，全部在运行时从仓库当前字典读取；数量与清单可能随字典维护而变化，任何步骤都不得写死维度数量或维度 ID。

## 0. 预检与摘要

在仓库根目录运行：

```bash
node .agents/skills/webnovel-opening-review/scripts/brief.ts --book <bookId|书名>
```

- 输入解析：先接受精确 `bookId`；没有对应文件时再扫描书目的 `title` 与 `altTitles` 做精确匹配。歧义会列出匹配候选并非零退出；未命中会列出当前书目候选并非零退出，不会做模糊猜测。
- 资格预检复用项目现有校验：书目文件存在且通过 schema；有非空切章来源与章节；本机 `data/preprocess-novel/{bookId}/` 存在且每章 `NN.txt` 的 SHA-256、字符长度、非空白字符数与事实源一致。
- 失败提示会区分：书目不存在、尚未切章、本机缺少样本、样本与事实源不一致（需重新切章）等；遇到任一失败即停止并报告用户，不自行收集语料或切章。
- `brief` 输出确定性 JSON，包含：
  - `skillVersion` 与 `producer`（`producer` 为 `webnovel-opening-review/<metadata.version>`）；
  - `book` 白名单投影：`id`、`title`、`authors`（作者中文名列表，按 `order` 排序并过滤 `editor` 角色，全为 `editor` 时回退保留全部）、`platform`（`id` 与名称）、`category`（平台分类）；
  - `sample`：章节数、样本章数、样本非空白字符数、总字数口径；
  - `chapters`：章号、标题、非空白字数、文件字符长度、累计非空白字数、章节指纹、文件名、相对仓库的正文路径；
  - `dimensions`：当前维度全集全部字段，含 `valueType`、`cardinality`、`layer`、`options`、`optionLabels`、`range`、`refTable`、`source`、`isCounterExample`、`notes` 与 `reviewGuide`；
  - `paradigms`：范式词条与判据；
  - `motifs`：按 `axis` 分组的触发/事件词表。
- 任一当前维度缺少 `reviewGuide`（`criterion` 或 `evidence` 为空）时，`brief` 直接报错并非零退出；需先补齐维度字典，不能跳过评审指引。
- `brief` 绝不输出简介、平台标签、重要性分层、入选理由、书目备注、榜单、既有观测/证据、单书评述或综述正文。不要把原始书目文件整体读入上下文。

## 1. 按章阅读与小批分段

- 按 `chapters` 索引的章号顺序阅读 `data/preprocess-novel/{bookId}/NN.txt`；可以逐章读，也可以按 3–5 章小批读，但必须覆盖样本全部章节。
- 阅读时只关注正文可观察的事实：人物、场景、冲突、信息、结构、节奏与语言信号。不要凭简介、标签、榜单或既有结论推断。
- 记录阅读进度（读到第几章）与候选清单；候选至少包含：所在章、初步原句或关键词、候选维度（运行时字典中的维度或待归类观察）、确定/不确定标记。
- 位置型与时间顺序判断要顺着样本实际顺序推进，注意跨章现象与尚未闭合的信息。
- 发现文本与 `brief` 章节索引明显不一致时停止，重新运行 `brief` 确认资格，不继续产出草稿。

## 2. 候选记录与归类

- 对每一条候选判定记录：
  - 候选维度：只在 `brief` 的当前 `dimensions` 中选；不要自造维度或猜测不存在的维度；
  - 状态：可能是 `assessed`（有判定）、`absent`（评估过但样本内未出现/未闭合）、`na`（该维度对此书不适用）；
  - 取值候选：按该维度的 `valueType` 与 `options`/`refTable` 记录原值，不先翻成中文；
  - 位置候选：章号、原句或短引文（不超过 100 字）、是否区间；
  - 置信度候选与不确定点。
- 同一维度出现多个实际值时分别记录；不要用一条观测拼多个值，也不要覆盖先前值。
- 暂时无法确定归类的内容先写在候选区，不强行塞进不相关维度。

## 3. 逐维判定（通用规则）

对当前 `dimensions` 中每个维度逐条处理；`reviewGuide` 是每个维度的第一手判据，其中 `criterion` 说明如何判定，`evidence` 说明证据要求，`boundary` 说明边界/反例/`absent`/`na` 规则（可能为空）。

### 3.1 按 `valueType` 取值

- `position`：判定“落点”而不是描述；`value` 必须为 `null`。`assessed` 时必须填起点三件套（章号、章内文件偏移、累计非空白坐标）；单点不填终点；区间观测才填 `to*` 三件套。具体位置通过 `locate` 获取。
- `enum`：取 `options` 中的一个原值写入 `value`；显示用中文名由字典的 `optionLabels` 提供，草稿不要写中文显示名。
- `scale`：数字必须在字典 `range.min` 与 `range.max` 之间。
- `number`：整数。
- `ratio`：0–1 之间的数字，保留合理精度，不做百分比转换。
- `boolean`：`true` / `false`。
- `ref`：取 `refTable` 指向词表中的 `id`。`refTable` 为范式时选范式 id；为情节词表时选 motif id，并满足字典与共享校验对该维度要求的 `axis`（触发轴或事件轴），错轴会被拒绝。报告里显示出词表的中文标签。

### 3.2 按 `cardinality` 与 `layer` 组织

- `single`：每个维度恰好一条观测；同一维度重复会被校验拒绝。`single` 的新判定覆盖旧判定，不要保留两条。
- `multi`：按实际值一条值一条观测，至少一条；不要把多个值塞进一个 `value`，也不要做“取最新”去重。多值维度的多条观测共享位置、说明与置信度（有位置时保持一致）；同一 `multi` 维度不得混用 `assessed` 与 `absent`/`na`。
- `layer`：只用于阅读顺序与报告分组；不改变取值与覆盖规则。逐层阅读时可先完成位置层再完成形态/情节/节奏/范式层，但最终覆盖必须包含当前字典的全部维度。
- 维度名称与说明可能带框架色彩；结合 `source`、`notes`、`reviewGuide` 使用，不把某一框架当评价标准。

### 3.3 状态与说明

- `assessed`：有判定；按取值规则填 `value` 或位置。非位置型维度一般不需要位置字段；全书级判定可留空位置。
- `absent`：评估过但样本内未出现/未闭合。`value=null`，六个位置字段全空，`evidences` 为空数组或不写；`note` 必须写明检索范围或依据（例如“样本 1–N 章未见……”）。
- `na`：该维度对此书不适用。`value=null`，六个位置字段全空，不得挂证据；`note` 必须写明不适用原因。
- `assessed` 与 `absent`/`na` 是状态分支，不要混淆“未评估”：缺少某维度观测会被覆盖检查拒绝。
- `confidence`：`high` / `medium` / `low`。`low` 必须用 `note` 说明不确定点与边界；边界判断即使置信度不低也建议写入 `note`，供人工复核。
- `note` 不超过 200 字，简洁写判定依据或不确定点，不粘贴大段原文。

## 4. 证据选取与 `locate` 定位

- 证据规则：所有 `assessed` 维度按**维度**汇总至少 1 条证据；证据挂在其中一条值观测上即覆盖整个维度，但每条值观测也可各挂不同证据。
- 引文要求：单条 `quoteText` 1–100 字，必须是所在章正文的精确子串（含标点与空白一致）；不要引用正文中不存在的句子或改写后再校验。
- 证据 `sourceRef` 统一格式：「《书名》作者名 · 第 N 章」，多作者用顿号连接；不要写文件路径或内部标识。`validate` 要求以「《」开头、包含「· 第」并以「章」结尾，否则报错。
- 对每条引文运行 `locate`：

```bash
node .agents/skills/webnovel-opening-review/scripts/locate.ts \
  --book <bookId> --chapter <章号> --quote "<精确引文>" [--occurrence <第几处>]
```

- `locate` 输出确定性 JSON：`bookId`、`chapter`、`sha256`、`quoteText`、`matches`；每条命中包含 `startChar`（章内起始偏移）、`endChar`（exclusive 结束偏移）、`cumulativeChar`（累计非空白字符坐标）。
- 偏移口径：`startChar`/`endChar` 相对 `NN.txt` 文本（含空白与换行）；`cumulativeChar` 按“前序章节累计非空白字数 + 本章起点前非空白字数”计算，与校验公式一致。
- 命中处理：
  - 唯一命中：取该匹配的 `startChar`、`endChar`、`cumulativeChar`，连同 `sha256` 写入草稿证据和位置；不要手算或改动偏移。
  - 零命中：检查引文是否复制错误、是否跨章、是否含全半角/空白差异；修改引文后重新 `locate`，不要编造偏移。
  - 多命中：命令非零退出并在 JSON 的 `matches` 列出全部候选；结合上下文选择正确的一处，用 `--occurrence <1-based>` 重新运行取得唯一结果。仍不确定时缩小引文范围或记为低置信并在 `note` 说明；不要随便取第一处。
  - `--occurrence` 越界会报错并返回候选；按实际命中数修正。
- 每次切章或事实源变化后，章节指纹可能变化；重新运行 `brief` 与 `locate`，不要沿用旧偏移或旧 `sha256`。
- 同一维度内，同一引文（章号、起止偏移、引文文本相同）只能挂一次；多值维度不要为了“每条值都有证据”重复挂同一句。跨维度可复用相同引文，但需符合各自证据要求。
- 引文预算：草稿引文合计目标为 `min(2000, floor(样本非空白字符数 × 0.03))` 字；超出只给本地警告。单本总引文（含既有引文）上限 3000 字且不超过正文 3%，由现有导入校验强制；若导入时提示合并超限，按证据重要性裁剪引文后重试。

## 5. 定向复核

草稿形成后不重读全书，只回查以下内容：

- 位置型维度的起点/终点是否与 `locate` 返回一致，区间是否顺序正确且落在样本范围；单点是否误填终点。
- 低置信项：是否补了 `note`，不确定点是否写清楚，是否需要人工确认。
- 边界项：对照 `reviewGuide.boundary`，确认是否应改判 `absent`/`na` 或调整取值。
- 多值项：是否覆盖所有并列值，是否误把不同值合并；同一维度的多条观测是否共享位置、说明与置信度。
- 遗漏维度：重新对照 `brief` 的当前维度全集（动态数量）确认每个维度都有观测；不要凭记忆补。
- `absent`/`na` 项：是否六个位置字段全空、`value=null`、无证据、`note` 非空且说明依据。
- 证据去重与预算：同维度是否重复挂同一引文，引文字数是否明显超出目标。
- 最后人工检查 `producer`、`createdAt`（ISO 8601 UTC）与 `bookId` 是否匹配 `brief` 输出。

## 6. 草稿、校验与报告

### 6.1 写入草稿

写入 `.data/ai-review/{bookId}/draft.json`（重跑覆盖）。字段严格限定：

- 顶层：`bookId`、`producer`、`createdAt`、`observations`；
- 观测：`dimensionId`、`state`、`value`、`fromChapter`、`fromChar`、`fromCumulativeChar`、`toChapter`、`toChar`、`toCumulativeChar`、`note`、`confidence`、`annotatedAt`（可选）、`evidences`；
- 证据：`quoteText`、`locatorChapter`、`locatorCharStart`、`locatorCharEnd`、`chapterSha256`、`sourceRef`、`quoteKind`（可选）、`notes`（可选）。

不要新增字段；`producer` 使用 `brief` 输出的值（`webnovel-opening-review/<SKILL.md metadata.version>`），`createdAt` 使用当前 UTC 时刻且保留时区 `Z`（例如 `2026-12-20T08:30:00Z`）。

### 6.2 校验

```bash
node .agents/skills/webnovel-opening-review/scripts/validate.ts \
  --book <bookId> --file .data/ai-review/<bookId>/draft.json
```

- 脚本只读，不写 `.data/annotation-drafts/` 或事实源；输出 JSON：`{ ok, errors, warnings, summary }`。
- 校验内容：
  - 复用项目现有草稿解析与校验：未知字段、字段类型、状态与取值、位置公式、偏移边界、`chapterSha256`、引文精确子串、motif 错轴、单本引文硬上限等；
  - 叠加规则：`createdAt` 必填且合法 UTC；`producer` 必须等于当前 Skill 版本约定值且 `draft:<producer>` ≤40 字符；当前维度全部覆盖（`single` 恰好一条、`multi` 至少一条）；同一 `multi` 维度不得混用 `assessed` 与 `absent`/`na`；`assessed` 维度至少一条证据；同维度引文重复挂载拒绝；证据 `sourceRef` 宽松格式校验（以「《」开头、包含「· 第」并以「章」结尾）；`absent`/`na` 禁位置/证据且 `note` 非空；低置信 `note` 非空；当前维度 `reviewGuide` 完整性；草稿引文预算警告。覆盖摘要口径：维度总数 = 已判定 + 未出现/未闭合 + 不适用。
- 退出码：结构或校验失败 1；输入/读取失败 2；缺少语料或语料过期 3（与现有导入一致）。
- 失败时按 `errors[].path` 与 `message` 定位修正：先修结构/覆盖/证据，再修位置与引文。`warnings` 不阻断，但应检查是否需精简引文。

### 6.3 生成报告

```bash
node .agents/skills/webnovel-opening-review/scripts/report.ts \
  --book <bookId> --file .data/ai-review/<bookId>/draft.json
```

- `report` 先运行与 `validate` 相同的校验；草稿不合法时拒绝生成并非零退出，不写报告。
- 通过后从已校验草稿与当前字典确定性生成 Markdown，并原子写入唯一输出路径 `.data/ai-review/{bookId}/report.md`（相对仓库根目录，不提供自定义输出位置参数）。同一草稿与字典重跑应得到字节一致的报告。
- 退出码与 `validate` 相同：结构或校验失败 1，输入/读取失败 2，缺少语料或语料过期 3。
- 报告不引入新结论或新引文；只看到草稿已记录的内容与字典中文名。`warnings` 只在本地命令输出提示，不写入报告。

### 6.4 导入门禁

```bash
pnpm data:annotate:import --book <bookId> --file .data/ai-review/<bookId>/draft.json
```

- 导入复用现有校验（含既有引文合并后的总配额），通过后写入 `.data/annotation-drafts/{draftId}.json`（status=pending），不写事实源。
- 若导入因与既有引文合并超限失败，回到报告/草稿裁剪引文后重新 `validate → report → import`。

## 7. 人工审核交接

- 导入成功后，草稿进入后台单书工作区的草稿审核页待审核队列；也可由人工在页面点击「扫描 AI 草稿」只读识别 `.data/ai-review/{bookId}/draft.json`，再点「导入待审核」调用同一导入逻辑。扫描不自动入队、不轮询，页面不显示路径。
- 页面会显示草稿生成时间、覆盖维度数与建议条数；多值维度草稿接受/回显/保存会保留全部并列值。
- 人工接受、修改并保存后才写入 `data/library/`；Skill 永不直接写入事实源。`warnings` 只在本地命令结果出现，不写入待审核草稿的 `warnings`。
- 将生成路径、校验结果（errors/warnings）与报告交给用户/人工审核者；如报告有待人工确认条目，在交接说明中提示人工重点确认，但不要改动报告结构。

## 8. 报告格式详解

`report.md` 固定结构：

1. `# 《书名》开头评审报告`：书名已带书名号时不重复包裹。
2. `## 审阅范围`：书名、作者（顿号连接）、平台名、样本章节数、样本非空白字符数、评审日期（取草稿 `createdAt` 的 UTC 日期）、Skill 版本。
3. `## 覆盖摘要`：维度总数、已判定数量、未出现/未闭合数量、不适用数量、证据条数、引文字数（可含本地目标上限）。
4. `## 逐维结果`：按层分组（层中文名；来自维度字典的层顺序，未知层按原值兜底分组）；每维显示中文名，逐条观测列出：
   - 判定值：`assessed` 由取值呈现——枚举显示 `optionLabels` 中文名，引用类型显示词表中文名，数值/比例显示原值，布尔显示是/否，位置型显示「已定位」，空值显示「—」；`absent`/`na` 显示中文状态「未出现/未闭合」「不适用」。
   - 位置：单点显示「第 N 章 · 累计第 M 字」，区间显示起止（「起 至 止」）；无位置显示全书级判定，非 assessed 显示不适用。
   - 置信度：高 / 中 / 低。
   - 说明：草稿 `note`，无则“无”。
   - 证据：每条一行「第 N 章「引文」——引文为本地阅读副本」；无证据显示无。
5. `## 待人工确认`：低置信条目、多值判定（同一维度多个并列值）、未出现/未闭合与不适用条目；每行含维度中文名与说明；没有时写“无”。

报告使用业务语言，不出现任何文件路径、内部字段名、章节 SHA、规则版本、接口路径或程序术语。报告中的引文只用于本地阅读，不进入事实源；后续写评述或综述必须使用项目既有引用语法，不得粘贴第二份引文文本。

## 9. 常见错误与修复

| 错误定位/现象 | 原因 | 修复 |
| :--- | :--- | :--- |
| `book`：未找到或匹配多本 | 书名不精确或别名冲突 | 用 `brief` 列出的精确 `bookId` 重跑；不要猜 |
| 未切章 / 缺少本机样本 / 语料过期 | 该书尚无合格切章产物或本机样本变化 | 停止评审并报告用户，由维护者完成切章后重跑 `brief` |
| `dimensions.<id>.reviewGuide` 缺少 | 当前维度字典有维度未补评审指引 | 先补齐维度字典再评审，不跳过 |
| 缺少维度（`observations`） | 覆盖遗漏当前字典某维度 | 用 `brief` 的当前维度全集补齐 `absent`/`na` 或 `assessed` |
| `observations[i].evidences` 至少需要证据 | 该维度有 `assessed` 但所有值观测都无证据 | 为该维度任一值观测补 ≥1 条精确引文，按维度汇总即可 |
| 同一维度引文重复挂载 | 多值维度复用了同一引文或同一观测重复证据 | 换成不同引文或把证据挂在其中一条值观测上 |
| `multi` 维度混用 assessed 与 absent/na | 同一多值维度既有判定值又有未出现/不适用观测 | 有实际值时逐条按值写 `assessed`；无实际值时整体只写 `absent` 或 `na` 一条 |
| `sourceRef` 格式错误 | 缺少书名号或「· 第」「章」结构 | 改为「《书名》作者名 · 第 N 章」，多作者用顿号连接 |
| `absent`/`na` 带位置/取值/证据 | 状态分支混用 | 清空 `value`、六个位置字段与证据，并补齐 `note` |
| `absent`/`na`/低置信缺少 `note` | 说明为空或只有空白 | 写明检索范围/不适用原因/不确定点 |
| `createdAt` 缺失或格式错误 | 缺省或非 UTC | 填必填的 ISO 8601 UTC 时刻（以 `Z` 结尾） |
| `producer` 不符 | 版本或格式未按约定 | 用 `brief` 输出的 `producer`，版本只随 `SKILL.md` 的 `metadata.version` 更新 |
| ref 值不在词表或 axis 不符 | 选了词表外 id 或错轴 motif | 从 `brief` 的对应词表取 id，并检查 motif `axis` 与维度语义一致 |
| 位置/累计坐标不符或偏移越界 | 手算偏移、跨章引文或旧指纹 | 重新 `locate` 取 `startChar`/`endChar`/`cumulativeChar`/`sha256`，不要手改 |
| 引文与偏移原文不匹配 | 引文被改写、含省略号或空白不同 | 使用正文精确子串重新 `locate` |
| 引文超过 100 字 | 引文过长 | 截短为能支撑判定的最短原句，≤100 字 |
| 引文预算警告 | 草稿引文合计超过 `min(2000, floor(样本字数×3%))` | 非阻断；精简次要引文，注意导入时还有含既有引文的总上限 |
| 导入校验提示总引文超限 | 与既有引文合并后超过 3000 字或 3% | 裁剪草稿引文后重新校验、生成报告并导入 |
| 报告被拒绝且无文件 | 草稿未通过 `validate` | 先修复 `errors`，再运行 `report`；不要绕过校验 |
| 报告含中文显示名不对 | 写死维度标签或选项名 | 重新运行 `brief`/`report`，显示名由当前字典动态派生 |
