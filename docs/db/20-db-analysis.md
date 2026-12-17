# 20 数据模型 · 分析域

本域的四张字典表（`dimension` `paradigm` `motif`）与分析结果表（`observation` `evidence`）。

分析域的形态是**长表**：一条观测 = 「一本书 × 一个维度 × 一个区间 × 一个判定」。选长表而非宽表的原因是同一维度在书中可以是多值的（第 1 章钩子强、第 7 章转弱），宽表结构上存不下。

## 表清单

### `dimension` 维度字典

| 字段 | 数据类型 | 是否必选 | 默认值 | 说明 |
| :--- | :------- | :------- | :----- | :--- |
| id | string | 是 | 无 | 主键，camelCase，如 `goldenFingerFirst` |
| label | string | 是 | 无 | 中文名 |
| layer | enum | 是 | 无 | `position` / `form` / `plot` / `rhythm` / `paradigm` |
| valueType | enum | 是 | 无 | `position` / `enum` / `scale` / `number` / `ratio` / `boolean` / `ref` |
| cardinality | enum | 是 | single | `single` / `multi`。`multi` 允许同一书同一维度存在多条观测（如范式归属、情节类型）；`single` 后写覆盖 |
| options | string[] | 否 | null | `valueType=enum` 时的合法取值 |
| optionLabels | object | 否 | null | `valueType=enum` 时必填：`{ [option]: 中文显示名 }`，键集合必须与 `options` 完全一致，值 ≤60 字；非 enum 维度为 null。数据值仍存 `options` 原值，界面/静态站显示中文名 |
| range | object | 否 | null | `valueType=scale` 时的 `{min, max}`。**当前 18 条维度无一使用 `scale`**，此取值作为预留 |
| refTable | string | 否 | null | `valueType=ref` 时指向的字典表：`paradigm` / `motif` |
| source | string | 是 | 无 | 维度来源框架，如「黄金三章」「Del Lungo (2003)」「Hirdt–Hescher」「反方话语」「本项目」 |
| isCounterExample | boolean | 是 | false | 是否为「可能推翻黄金三章」的反例维度 |
| notes | string | 否 | null | 判定口径补充，≤300 字 |

- 索引/约束：`id` 唯一；`valueType=enum` 时 `options` 必填且非空，`optionLabels` 必填且键集合与 `options` 一致；`valueType=ref` 时 `refTable` 必填；`cardinality=multi` 时读取方不得做"取最新"去重
- 关系：`dimension` 1─N `observation`
- 待下线：无

`source` 字段是刻意保留的：一份维度清单如果全部来自同一个框架，它天然带着那个框架的偏见。要求每条维度写明出处，是为了在综述里能说清「这张表覆盖了哪几个框架」。

### `paradigm` 范式字典

| 字段 | 数据类型 | 是否必选 | 默认值 | 说明 |
| :--- | :------- | :------- | :----- | :--- |
| id | string | 是 | 无 | 主键，如 `goldenThree` / `slowBurn` / `suspenseMaze` |
| label | string | 是 | 无 | 中文名 |
| definition | string | 是 | 无 | 判别定义，≤200 字 |
| criterion | string | 是 | 无 | 可复核的判定判据（"看到什么就算"），不是修辞描述 |
| sourceRefs | string[] | 是 | [] | 文献或行业话语来源 |
| representativeBooks | string[] | 是 | [] | 典型书目的 `book.id` |
| isCounterExample | boolean | 是 | false | 是否为「不遵循黄金三章仍成立」的候选范式 |
| notes | string | 否 | null | ≤300 字 |

- 索引/约束：`id` 唯一；`criterion` 必填，禁止留空或只写"见定义"
- 关系：通过 `observation`（`dimensionId=paradigmMembership`）关联到 `book`，一侧可多个范式并存
- 待下线：无

范式与书之间不建独立关联表。走 `observation` 的好处是：范式归属天然是多值的，且每条归属可以带注释、置信度和证据。代价是查询要过一次观测表，在几百条数据上不构成问题。

### `motif` 情节词表

| 字段 | 数据类型 | 是否必选 | 默认值 | 说明 |
| :--- | :------- | :------- | :----- | :--- |
| id | string | 是 | 无 | 主键，如 `prisonInvestigation` |
| label | string | 是 | 无 | 中文名，如「牢狱破案」 |
| axis | enum | 是 | 无 | `trigger`（主角如何进入故事，如穿越/重生）/ `event`（第一个场景在做什么，如退婚/破案） |
| parentId | string | 否 | null | 父级 id，**只允许两级**；父级自身 `parentId` 必须为 null |
| aliases | string[] | 是 | [] | 同义叫法，如「开局破案」「县令断案」 |
| notes | string | 否 | null | ≤300 字 |

- 索引/约束：`id` 唯一；`axis` 相同的 `label` 唯一；父子层级深度 ≤2；`aliases` 全局不得重复（一个别名不能指向两个词条）
- 关系：通过 `observation`（`dimensionId=openingTrigger|openingEvent`）关联到 `book`
- 待下线：无

两级的必要性来自实际用法：记录挂叶子（牢狱破案），统计按父级聚合（破案追查）。没有层级时这两件事只能二选一。别名与层级是两件事 —— 别名处理「同一事物的不同叫法」，层级处理「不同粗细的同类事物」，混在一起会污染统计。

`axis` 拆两个轴，是因为「穿越」与「退婚」不在同一分类维度上：前者回答主角怎么来的，后者回答第一个场景在做什么。合成一个词表后两者的频率不可比。

### `observation` 观测

| 字段 | 数据类型 | 是否必选 | 默认值 | 说明 |
| :--- | :------- | :------- | :----- | :--- |
| id | string | 是 | 无 | 主键，`obs-0001`（连字符，不用下划线） |
| bookId | string | 是 | 无 | 引用 `book.id` |
| dimensionId | string | 是 | 无 | 引用 `dimension.id` |
| fromChapter | integer | 否 | null | 起始章号 |
| fromChar | integer | 否 | null | 起点的章内字符偏移，相对落盘后的 `NN.txt`（含空白与换行） |
| toChapter | integer | 否 | null | 结束章号 |
| toChar | integer | 否 | null | 终点的章内字符偏移，相对落盘后的 `NN.txt`（含空白与换行） |
| fromCumulativeChar | integer | 否 | null | 起点的累计非空白字符坐标（样本累计范围内，上界 `novel_source.sampledCharCount`，与 `book_chapter.cumulativeCharCount` 对齐）；标注/导入时结合本机正文计算 |
| toCumulativeChar | integer | 否 | null | 终点的累计非空白字符坐标；**单点观测与 `toChar`/`toChapter` 一样为空，仅区间观测填写** |
| value | any | 是 | 无 | 判定值；`state=absent` 或 `state=na` 时为 null。各 `valueType` 的形态见下表 |
| state | enum | 是 | assessed | `assessed`（有判定）/ `absent`（评估过，未出现或未闭合）/ `na`（该维度对此书不适用） |
| note | string | 否 | null | 判定理由，≤200 字 |
| confidence | enum | 是 | 无 | `high` / `medium` / `low` |
| annotator | string | 是 | 无 | 标注者标识 |
| annotatedAt | string | 是 | 无 | ISO 日期 |

- 索引/约束：`id` 唯一；`cardinality=single` 的维度在同一 `bookId` 下只能有一条（`state=na` 也算一条）；`state=assessed` 且 `valueType=position` 时 `fromChapter` 必填；`state∈{absent,na}` 时 `value` 为 null 且六个位置字段（`fromChapter`/`fromChar`/`fromCumulativeChar`/`toChapter`/`toChar`/`toCumulativeChar`）全空；**单点**观测只填 `from*`，`toChapter`/`toChar`/`toCumulativeChar` 均为空；**区间**观测两套坐标的 from 与 to 均单调且不超出样本范围（累计上界 `novel_source.sampledCharCount`，文件偏移上界 `book_chapter.charLength`）；**不写这条观测 = 未评估**，与 `absent` / `na` 是三件不同的事
- 关系：`observation` N─1 `book`、`observation` N─1 `dimension`；`observation` 1─N `evidence`
- 待下线：无

位置字段与 `state` 组合出四种形态，共用同一组字段，不额外建结构：

| 填法 | 含义 | 用例 |
| :--- | :--- | :--- |
| 只填 `from*`（两套坐标同时填起点；`to*` 全空） | 单点 | 「金手指首次出现位置」 |
| `from*` 与 `to*` 都填 | 区间 | 逐章深读、跨章现象 |
| 全空且 `state=absent` | 评估过但未出现 | 「`suspenseClose`：30 章内未闭合」 |
| 全空且 `state=na` | 该维度不适用 | 无金手指设定的书 |
| 全空且 `state=assessed` | 全书级判定 | 「范式归属」这类不需要位置的维度 |

标注工作台界面不展示 `assessed`/`absent`/`na` 四态术语：留空表示未评估；输入取值或设置位置后自动成为 `assessed`；「无结果」是唯一的显式标记入口，内含「未出现/未闭合」（`absent`）与「不适用」（`na`）两项。

**两套坐标的分工**：

- `fromChapter`/`toChapter` + `fromChar`/`toChar`：定位原文位置，偏移相对落盘后的 `NN.txt`（含空白与换行，上界是 `book_chapter.charLength`）；`evidence.locatorCharStart/End` 采用同一口径。
- `fromCumulativeChar`/`toCumulativeChar`：跨书比较坐标，按**非空白字符**累计（与 `book_chapter.charCount`/`cumulativeCharCount` 同口径），由标注工作台/草稿导入时结合本机正文计算并写入事实源；`state=absent|na` 时为空。H1/H2 等统计只读该字段，构建期不需要原文。
- 非位置型观测（enum/number/ratio/boolean/ref）按需可空；`data:check --strict` 在本机有语料时复核两套坐标与原文/引文的一致性（`--ci` 不依赖语料，只校验 schema、单调性、范围与引文上限）。

**换算公式**（`fromChar` 是相对 `NN.txt` 的字符串偏移，含空白与换行；累计坐标是非空白字符）：

```text
fromCumulativeChar = 第 fromChapter-1 章末的 cumulativeCharCount
                   + countNonWhitespace(chapterText.slice(0, fromChar))
```

区间观测的 `toCumulativeChar` 同理，用 `toChapter`/`toChar` 计算；单点观测不填 `to*`。标注工作台与草稿导入在保存时用本机 `NN.txt` + `book_chapter.cumulativeCharCount` 计算并校验；构建期只读事实源字段。

`value` 的形态按 `valueType` 固定，不允许自由解释：

| valueType | `value` 形态 | 位置字段 |
| :--- | :--- | :--- |
| position | null | 必要（`absent` / `na` 除外） |
| enum | string，必须在 `options` 内 | 可空 |
| scale | number，在 `range` 内 | 可空 |
| number | integer | 可空 |
| ratio | number，0–1，保留 3 位小数 | 可空 |
| boolean | boolean | 可空 |
| ref | string，必须是 `refTable` 中存在的 id | 可空 |

### `evidence` 证据

| 字段 | 数据类型 | 是否必选 | 默认值 | 说明 |
| :--- | :------- | :------- | :----- | :--- |
| id | string | 是 | 无 | 主键，`ev-0001` |
| observationId | string | 是 | 无 | 引用 `observation.id` |
| quoteText | string | 是 | 无 | 引文，**≤100 字** |
| locatorChapter | integer | 是 | 无 | 所在章号 |
| locatorCharStart | integer | 是 | 无 | 章内起始偏移 |
| locatorCharEnd | integer | 是 | 无 | 章内结束偏移 |
| chapterSha256 | string | 是 | 无 | 对应 `book_chapter.sha256`，用于判断定位是否失效 |
| sourceRef | string | 是 | 无 | 出处标识：平台 / 作者 / 作品名，供读者自行查找 |
| quoteKind | enum | 是 | evidence | `evidence`（支持）/ `counter`（反例）/ `illustration`（示例） |
| notes | string | 否 | null | ≤200 字 |

- 索引/约束：`id` 唯一；`quoteText` 长度 ≤100 字，单本累计 ≤3000 字且 ≤正文 3%（取先触发者），由 `pnpm data:check` 强制；`sourceRef` 不得为空字符串
- 关系：`evidence` N─1 `observation`
- 待下线：无

**引文只存在于本表**。综述页与书评述里引用观测必须走 `{{obs:N}}` 语法，构建期解析，**不得在 Markdown 里粘贴第二份引文文本**。否则长度上限的校验覆盖不全，且两份副本会漂移。`locatorChapter`/`locatorCharStart`/`locatorCharEnd` 与 `observation.fromChar/toChar` 同为 `NN.txt` 文件偏移（含空白）；`chapterSha256` 用于判断切章变化后定位是否失效。

引文「自包含」而不是「指针」，是因为原文不入库：只有定位坐标的读者（有原文的人）能验证，只有引文的读者（没原文的人）能读懂，两者缺一不可。

## 附录：v1 维度清单

共 18 条。位置层用 `position`，界面呈现时显示为「第 N 章 + 累计字数」，跨书统计时使用 `observation.fromCumulativeChar`/`toCumulativeChar`（非空白累计字符），不依赖原文；文件字符偏移（`fromChar`/`toChar`）只用于定位与校验，不在界面展示。

| # | id | label | 层 | valueType | 基数 | 来源 |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 1 | `protagonistIntro` | 主角登场位置 | position | position | single | 黄金三章 |
| 2 | `coreSettingFirst` | 核心设定首现位置 | position | position | single | 黄金三章 |
| 3 | `goldenFingerFirst` | 金手指首现位置 | position | position | single | 黄金三章 |
| 4 | `strongConflictFirst` | 强冲突首现位置 | position | position | single | 黄金三章 |
| 5 | `firstPayoffLoop` | 首个爽点闭环完成位置 | position | position | single | 黄金三章（第 6 条） |
| 6 | `protagonistGoalFirst` | 主角核心目标首次明示 | position | position | single | 黄金三章 |
| 7 | `incipitFunction` | incipit 功能类型 | form | enum | single | Del Lungo (2003) |
| 8 | `incipitSituation` | 开篇情境类型 | form | enum | single | Del Lungo (2003) |
| 9 | `openingSceneType` | 开篇场景类型 | form | enum | multi | Hirdt–Hescher |
| 10 | `first300HookType` | 首章前 300 字钩子类型 | form | enum | multi | 「黄金 300 字」反方话语 |
| 11 | `openingTrigger` | 开篇触发机制 | plot | ref→motif(trigger) | multi | 本项目 |
| 12 | `openingEvent` | 开篇核心事件 | plot | ref→motif(event) | multi | 本项目 |
| 13 | `suspenseOpen` | 第一个未解信息提出位置 | rhythm | position | single | 叙事悬念理论 |
| 14 | `suspenseClose` | 该信息闭合位置 | rhythm | position | single | 叙事悬念理论 |
| 15 | `conflictEscalations` | 30 章内冲突升级次数 | rhythm | number | single | 黄金三章（强冲突） |
| 16 | `pushEventRatio` | 前 3 章推进型事件占比 | rhythm | ratio | single | 反例判据（慢热） |
| 17 | `paradigmMembership` | 范式归属 | paradigm | ref→paradigm | multi | 多框架综合 |
| 18 | `counterExampleFlags` | 反例标记 | paradigm | enum | multi | 反方话语 |

取值集合（中文显示名由维度字典的 `optionLabels` 提供）：

- `incipitFunction`：`coding`（编码型，先给语境与交代）/ `seducing`（诱惑型，先给悬念）
- `incipitSituation`：`inMediasRes`（事件中段切入）/ `postRes`（事后追述）/ `dailyGround`（日常铺垫）
- `openingSceneType`：`action`（动作）/ `atmosphere`（氛围）/ `vision`（画面）/ `description`（描写）
- `first300HookType`：`suspense`（悬念）/ `conflict`（冲突）/ `anomaly`（异常）/ `empathy`（共情）/ `informationGap`（信息差）
- `counterExampleFlags`：`slowBurn`（慢热）/ `emotionalCompensation`（情绪代偿）/ `delayedGratification`（延迟满足）/ `unfulfilledSuspense`（悬念未兑现）

`suspenseClose` 的「30 章内未闭合」用 `state=absent` 表达（`value` 为 null、六个位置字段全空），不是「不写观测」（那表示未评估），也不是 `na`（那表示维度不适用）。

标注总量：18 条 × 50 本 ≈ 900 条，是本项目唯一的人工瓶颈。其中 1–6 与 13–16 为位置/数值型，可由标注工作台（固定两栏：章节全文 + 批注面板）通过字段旁的「取选区起点/区间」与「引用为证据」操作直接产出，同时生成 `evidence`。

反例维度（16、18）是刻意保留的：若维度清单全部由黄金三章派生，结论必然是「大部分书三章内都做到了」——因为清单本身就是按那三件事去找的。
