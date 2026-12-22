# 10 后台接口

响应体统一为 [00-api-index.md](00-api-index.md) 定义的 `{code, msg, data}` 结构，各接口只描述 `data`。实现在 `apps/admin/src/server/app.ts`；标注「（未实现）」的小节仍是目标设计，当前服务没有对应路由。

## GET /books

书目列表。返回摘要字段，不含观测明细。

| 参数 | 位置 | 必选 | 说明 |
| :--- | :--- | :--- | :--- |
| platform | query | 否 | 按平台过滤 |
| tier | query | 否 | 按 `importanceTier` 过滤 |
| q | query | 否 | 书名 / 作者模糊匹配 |

`data`：数组，每项含 `id` / `title` / `platformId` / `platformCategory` / `status` / `importanceTier` / `includedReason` / `observationCount` / `evidenceCount` / `assessedDimensionCount` / `updatedAt` / `sourceUrl`（DaoSearch 归因链接）；另从本地 `data/raw-novel/{id}.meta.json` 读取 `sampleStatus`（`qualified` / `unqualified` / `missing`）、`sampleReason` 与本地派生 `sampleStage`（仅本机后台返回，不属于事实源）。`sampleStage` 按 meta 当前 `status`/`reason` 派生（不看 `attempts`），判断顺序为 `missing`（无 meta 文件）→ `invalid`（meta 读取或解析失败）→ `qualified`（`meta.status=qualified`）→ `pending_split`（`unqualified` 且当前原因为 `已下载并清洗，待切章` / 历史 `已获取并清洗，待切章` / `已上传，待切章` / `已导入，待切章` / `已重新清洗，待切章`）→ `split_failed`（`unqualified` 且原因以 `切章判据未通过：` 或 `写回事实源校验失败：` 开头）→ `failed`（其余 `unqualified`，即首次获取失败）；`invalid` 时 `sampleStatus` 仍为 `unqualified`。列表页用 `sampleStage` 显示单行状态徽标（合格 / 待切章 / 切章失败 / 获取失败 / 未获取 / 状态异常），Tooltip 使用业务化简短原因（`missing` → 尚未获取正文、`invalid` → 本机获取状态无法读取，不回显 `sampleReason` 中的路径与解析报错原文）；`sampleReason` 仅作前端业务化映射的数据源，既有按 `sampleStatus` 的筛选保持三态不变。`assessedDimensionCount` 为按 `observations[].dimensionId` 去重后的已评估维度数（`assessed` / `absent` / `na` 均计入，范围 0–当前维度总数），不属于事实源落盘字段，供标注入口列表显示与筛选。

## GET /books/{id}

单书全量，即 `data/library/books/{id}.json` 的内容。

`data`：`{ book, authors, novelSource, chapters, observations, evidences, metrics }`。`chapters` 来自 `book_chapter`（合并派生指标），不含正文。响应头 `X-File-Mtime` 与 `ETag` 给出当前文件 mtime，供 `PUT` 做冲突检测。

## PUT /books/{id}

覆盖写。请求体为完整对象，服务端先按 Zod 校验再落盘。

| 校验 | 失败码 |
| :--- | :--- |
| schema 与未知键 | 1004 |
| 保留字（`content` / `body` / `text` / `raw`） | 1004 |
| `dimensionId` 未声明 | 1005 |
| `cardinality=single` 维度重复 | 1004 |
| 位置越界（`fromChar`/`toChar` > 该章 `charLength`，含空白） | 1004 |
| 累计坐标越界或单调顺序错误（单点只填 `from*`、`to*` 为空；区间 `fromCumulativeChar`/`toCumulativeChar` 超过样本累计或倒置） | 1004 |
| 引文超长 / 单本引文配额超限 | 1004 |
| 文件在读取后被改动（mtime 变化） | 1006 |

冲突检测：`PUT` 请求可带 `If-Match: "<mtimeMs>"`、`X-Expected-Mtime: <mtimeMs>` 或查询参数 `expectedMtime`；与当前 mtime 不一致时返回 1006，`data` 含 `expectedMtime` 与 `currentMtime`。写入成功后返回 `data`：`{ path, updatedAt, mtimeMs, boundRankRecords: number, unboundRankRecords: number }`（分别为本次新增绑定数、因换键解除数）；服务端不执行 `git add`。人工确认的标注草稿内容也通过本接口落盘；`annotation-drafts` 本身不自动写入事实源。`state∈{absent,na}` 时六个位置字段必须全空；保存/导入时累计坐标由服务端结合本机正文复核（缺语料时返回 1003 或拒绝无法校验的坐标）。

自动绑定规则：保存成功后按统一自动绑定规则回填同平台书号榜单记录的空 `bookId`（只补空、不覆盖非空；冲突跳过交体检）；若 `platformId` / `platformBookId` 相对保存前发生变化，只清除「保存前旧 `(platformId, platformBookId)` 键且 `bookId` 指向本书」的旧绑定，不清理其他不一致记录，再按新键回填空绑定；写入前预计算全部榜单变更并校验 schema，校验失败返回 1004 且不写任何文件，校验通过后按文件原子写入，中途写盘失败返回 1006 且可幂等重试。
写盘顺序：先按预计算结果写榜单文件（解绑与回填），最后写书目 JSON 作为提交点；1006 重试时以磁盘上尚未提交的旧书目键重新计算旧绑定，保证幂等。

## DELETE /books/{id}

删除书目及其本机产物，并解除榜单绑定。请求体为空。

- 书目不存在返回 1002。
- 引用阻断：除随删除移除的 `data/library/books/{id}.md` 外，扫描 `data/library/` 下所有 Markdown（`review/*.md`、其他书的评述）；按与单书评述校验相同的引用语法识别 `{{ book : id }}` / `{{ obs : id }}`（允许花括号内空白、忽略行内代码与围栏代码块，无法解析的 token 不参与阻断）。若仍存在 `{{book:id}}` 或属于该书 `observations[].id` 的 `{{obs:...}}`，返回 1005，`data.references` 为 `[{ path, line, reference }]`（`path` 为可读文件路径、`line` 从 1 起、`reference` 为原样 token）；此时不删除任何文件。
- 删除范围：`data/library/books/{id}.json`、`data/library/books/{id}.md`（若存在）；本机产物 `data/raw-novel/{id}.source` / `.txt` / `.meta.json`、`data/preprocess-novel/{id}/` 目录、`.data/split-policies/{id}.json`、`.data/ai-review/{id}/` 目录、`.data/annotation-drafts/` 中 `bookId` 为该 id 的草稿；其他书目的 AI 评审工作区保留。
- 榜单记录保留历史名次，仅将所有 `bookId=id` 的记录置为 `null`；不改 `platformBookId` 等其他字段，`authors.json` 不删。
- 执行顺序：引用校验并准备全部榜单文件内容 → 清理本机产物 → 原子写入榜单解绑 → 删除评述 → 删除书目 JSON（提交点）。提交点前失败可重试 `DELETE /books/{id}` 继续清理（解绑幂等）；书目 JSON 已不存在时返回 1002。若本机产物清理失败则不进入榜单解绑与书目删除。

成功 `data`：`{ bookId, unboundRankRecords: number, commentaryRemoved: boolean }`；服务端不执行 `git add`。

## GET /books/{id}/commentary

读取单书评述 Markdown，来源 `data/library/books/{id}.md`。

- 书目不存在返回 1002；评述文件不存在不是错误：`data` 返回 `{ bookId, markdown: "" }`，不返回 mtime 响应头。
- 文件存在时响应头 `X-File-Mtime` 与 `ETag` 给出当前文件 mtime，供 `PUT` 做冲突检测。
- `data`：`{ bookId, markdown }`；文件内容原样返回，不做 Markdown 渲染。

## PUT /books/{id}/commentary

覆盖写单书评述 Markdown（`data/library/books/{id}.md`，无 frontmatter）。请求体 JSON：`{ markdown: string }`；成功 `data`：`{ path, updatedAt, mtimeMs }`（清除时 `mtimeMs` 为 `null`，`path` 仍返回目标路径）；服务端不执行 `git add`。

| 校验 | 失败码 |
| :--- | :--- |
| 书目不存在 | 1002 |
| 请求体不是对象或 `markdown` 非字符串 | 1001 |
| `{{...}}` 语法不合法、id 超长、位于代码块内，或 `{{obs:...}}` / `{{book:...}}` / `{{dim:...}}` 引用目标不存在 | 1004 |
| 出现 ≥40 字的连续引号内正文文本（按门禁 9 的规则：`""` / `“”` / `「」` / `『』`，原始正文口径） | 1004 |
| 文件在读取后被改动（mtime 变化），或期望不存在但文件已存在 | 1006 |

- 冲突检测与 `PUT /books/{id}` 一致：可带 `If-Match`、`X-Expected-Mtime` 或查询参数 `expectedMtime`；不带冲突头时不做检查；`If-None-Match: *` 表示期望文件不存在，若此时文件已存在返回 1006，`data` 含 `expectedMtime: null` 与当前 `currentMtime`；不一致返回 1006，`data` 含 `expectedMtime` 与 `currentMtime`。
- 空白（仅空白字符）内容视为清除评述：删除已存在的 `data/library/books/{id}.md`，不写空文件；对不存在文件提交空白内容幂等成功；清除后 `GET` 不再返回 mtime/ETag 响应头。
- 非空内容原子写入；引号保护与门禁 9 同口径（四类引号、≥40 字、原始正文扫描）；保存接口拒绝无法解析的 `{{...}}` 与代码块内的引用语法，构建期仍会再校验一次。

## POST /books/from-rank

从榜单记录生成书目草稿（单本或批量）。

| 字段 | 必选 | 说明 |
| :--- | :--- | :--- |
| items | 是 | 1–100 项的数组；每项 `{ platformId, platformBookId, slug? }` |
| items[].platformId | 是 | 平台 id（须在 `platforms.json` 中声明） |
| items[].platformBookId | 是 | 平台书籍 id |
| items[].slug | 否 | 缺省为 `{platformId}-{platformBookId}`；须满足 `fileId`（小写字母/数字/连字符，1–40） |

规则：

- 按 `(platformId, platformBookId)` 在所有已采快照中取最新一期记录（周期榜按 `periodKey` 最大；滚动/无周期榜按快照采集日期最大；同期按 `sourceKind` 优先级 `api > crawl > manual`）；不存在则该行失败（1002）。
- 生成字段与 `data:books` 一致：`title`/`platformCategory`/`status`/`sourceKind` 取快照记录（`sourceKind` 可为 `api` / `crawl` / `manual`），`importanceTier=untiered`、`includedReason=["由榜单快照生成，待确认"]`、`notes` 标注待确认；其余分析字段为空；作者按作者匹配规则处理——缺少平台作者 ID 且名称未命中已有作者时生成 `authors: []` 并在 `notes` 标注「作者待补」，不发起外部请求。
- slug 判定顺序：先检查请求 slug 对应文件是否存在——存在且 `(platformId, platformBookId)` 与请求一致 → `linked`；存在但归属其他平台书号或无法解析 → 冲突，返回 `status: "skipped"`，不自动改名也不回填。请求 slug 未被占用时，再按 `(platformId, platformBookId)` 扫描已有书目，命中则 `linked` 到已有 owner id，未命中才新建。
- `linked` 不覆盖也不新建书目、不写 `authors.json`，按统一自动绑定规则回填所有期、所有来源中同平台书号记录的空 `bookId`（只补空、不覆盖非空；冲突跳过交体检）；`slug` 返回已有书目 id，`periodKey` 返回所取最新已采期，不返回 `authorId`，不自动 enrich。 滚动/无周期榜记录 `periodKey=null`，结果额外返回 `snapshotDate`（所取快照日期）；
- 批内 slug 重复、slug 非法等以逐行失败/跳过返回；`platformAuthorName` 为空时无法匹配作者，生成书目草稿时按作者待补处理（`authors: []`）。
- 滚动/无周期榜记录 `periodKey=null`，结果额外返回 `snapshotDate`（所取快照日期，周期榜为 `null`）；`created` 与 `linked` 结果均返回 `periodKey: string | null`（滚动/无周期榜为 `null`）与 `snapshotDate: string | null`。
- 新建成功或命中已有同平台书目（`linked`）后，按统一自动绑定规则回填所有期、所有来源中同 `(platformId, platformBookId)` 记录的空 `bookId`；榜单名次等其他字段不改。 滚动/无周期榜以 `snapshotDate` 作为取数快照日期。
- 逐本独立校验与写入，单本失败不影响其他本；请求体非法（空数组、超 100 项、缺字段）返回 1001。

`data`：`{ results: [{ platformBookId, platformId, slug, status: "created" | "linked" | "skipped" | "failed", code?, reason?, periodKey?: string | null, snapshotDate?: string | null, authorId? }] }`。顶层 `code` 为 `"0"` 表示批处理完成，逐项结果以 `results` 为准。

## POST /books/{id}/enrich

同步调用 DaoSearch 单书接口与官方页（起点/番茄）交叉校验，补齐元数据、`metrics` 与 `sourceUrl`，不覆盖已有 `book.title`。请求体为空。

成功 `data`：`{ bookId, authorId, changed, warnings }`；无变化时 `changed=false`。

| 失败 | 码 |
| :--- | :--- |
| 书目不存在 | 1002 |
| DaoSearch 密钥缺失、网络或响应异常 | 1007 |
| 额度或速率受限 | 1008，`data.retryAfterSeconds` 可能给出 |
| 书目或 authors 不符合 schema | 1004 |

`warnings` 为官方页不可用等非阻断提示；服务端按仓库根目录读取 `.env.local`/`.env` 与环境变量，不向页面泄露密钥。

## POST /sources/sync

同步 DaoSearch `/sources` 到 `data/library/platforms.json`（等价 `pnpm data:sources`）。缓存 `.data/daosearch/sources.json` 24 小时内直接复用；写回时只更新平台名称、`metricKeys`、`syncedAt`（并补充新平台），保留 `boards` 不变。

请求体为空。成功 `data`：`{ platformCount, written, fromCache, platforms: [{ id, name, syncedAt }] }`。

服务端按仓库根目录读取 `.env.local`/`.env` 与环境变量。失败：密钥缺失、网络或响应异常 1007；额度或速率受限 1008（`data.retryAfterSeconds`）。

## GET /dictionaries/{name}（未实现）

`name` ∈ `dimensions` / `paradigms` / `motifs` / `platforms`。

`data`：对应 JSON 文件的完整内容。

## PUT /dictionaries/{name}（未实现）

覆盖写。校验规则：

| 字典 | 校验 |
| :--- | :--- |
| dimensions | `valueType=enum` 必带非空 `options` 与 `optionLabels`（键集合与 `options` 一致）；`valueType=ref` 必带 `refTable` |
| paradigms | `criterion` 非空 |
| motifs | `axis` 二选一；父子深度 ≤2；`aliases` 全局唯一 |
| platforms | `id` 必须与数据源 `source` 集合一致（取 `/sources` 缓存） |

删除被引用的字典项返回 1005，`data` 中列出引用它的 `bookId` 与 `observationId`。

## POST /novels/{id}/raw

上传原始 txt，写入 `data/raw-novel/{id}.source`，运行 raw 清洗管线后写入 `data/raw-novel/{id}.txt`。

| 属性 | 取值 |
| :--- | :--- |
| 请求体 | `multipart/form-data`，字段名 `file`；或 `application/octet-stream` 直传 |
| 大小上限 | 50 MB |
| 覆盖 | 已有 `.source` / `.txt` 时返回 1006，带 `overwrite=true` 查询参数或 `X-Overwrite: true` 请求头才覆盖 |
| 校验 | 接受任意文件名（服务端存为 `{id}.txt` / `{id}.source`）；空文件拒绝 |

`data`：`{ path, sourcePath, byteLength, encoding, detectedBy, clean: { ruleVersion, profileId, counts: { droppedLines, inlineRemovedChars, headingNormalized }, ruleHits: [{ id, hits }] } }`。`encoding` 为原始文件探测结果（`utf-8` / `gb18030` / `utf-16le`），`detectedBy` 说明命中哪一步（`bom` / `utf8-fatal-probe` / `gb18030-fallback`）。

该接口只写语料目录与本地状态文件（标记为待切章的 `unqualified`，原因如「已上传，待切章」），不写事实源；成功才原子替换上一版 `.source` / `.txt` / meta，失败保留上一版可用文件。落盘后才能调用 `POST /novels/{id}/split`。上传文件走通用清洗 profile。

## GET /download-capabilities

查询后台下载能力，不返回来源 id、展示名或来源列表：`data`：`{ searchable: boolean }`。`searchable` 表示注册表中至少存在一个实现可选 `search` 能力的来源适配器；后台页面据此决定是否展示搜索区，不展示来源范围或来源选择。

## GET /novels/{id}/acquisition

读取本地获取/清洗/样本状态文件 `data/raw-novel/{id}.meta.json`（不属于事实源）。

`data`：`{ bookId, source, sourceUrl, fetchedAt, sourceFileName, sourceSha256, rawFileName, rawSha256, clean: { ruleVersion, profileId, encoding, detectedBy, counts: { droppedLines, inlineRemovedChars, headingNormalized }, ruleHits: [{ id, hits }] } | null, status, reason, attempts }`；`attempts` 元素为 `{ at, action, source, outcome, status, reason }`（与 `docs/design/10-pipeline.md` §10.4 一致）。`rawSha256` 是清洗后工作底稿 `{id}.txt` 的哈希；`sourceSha256` 是原始 `.source` 的哈希；历史本地 meta 缺少 `clean` 或 `sourceSha256` 时读取方按缺省值处理。

- `source`、`sourceUrl` 与 `attempts[].source` 为本地审计字段，后台页面不展示；新写入的 `reason` 与 `attempts[].reason` 为用户可读且不含站点名，读取历史 meta 时服务端对展示用 `reason` 做兜底脱敏。
- `status` 为 `qualified` 或 `unqualified`；`reason` 说明样本合格或不合格原因（不足 30 章**且**未达 100000 字、切章判据失败、下载失败、待切章等）；切章判据失败时以中文判据名、实际值与阈值记录。
- 文件不存在返回 1003，`data.hint` 为自然语言提示（先下载或上传正文并完成切章），不含 CLI 命令；页面不以红色错误渲染该状态。

## POST /novels/{id}/download

按书籍页 URL 自动匹配来源适配器下载整本 TXT 并运行 raw 清洗管线；等价于 CLI 的 `pnpm data:download`。成功才原子替换 `.source`、`.txt` 与 meta；失败保留上一版可用文件并更新尝试记录。

| 字段 | 说明 |
| :--- | :--- |
| `url` | 必填，书籍页 URL；后端按各适配器的 URL 匹配规则自动路由到唯一来源适配器，无法匹配返回 1001（通用输入提示，不含来源名） |

- 请求体仅接受 JSON 的 `url` 字段，不再接受 `multipart/form-data`、`source` 或 `manual` 标记（多余字段忽略）；人工上传走 `POST /novels/{id}/raw`，人工本地导入走 CLI `--from`。
- 起点官方页不抓取章节正文；不提供起点官方章节抓取来源。适配器通过真实无头浏览器打开书籍页、识别下载链接（当前 qishuxia 经浏览器下载整本 TXT），失败返回 1007。
- 红线：非官方整本 TXT 只落本机 `data/raw-novel/`（不入库、不进静态产物）；不提供绕过登录/付费墙的抓取能力；样本只取从第 1 章起连续覆盖样本的前缀。
- 成功返回 `data`：与 `GET /novels/{id}/acquisition` 相同结构（此时 `status` 可能仍为 `unqualified`，需再切章判定样本）。
- 外部站点不可用/结构变化返回 1007（书籍页打开失败自动重试一次，仍失败时 `data.reason` 区分超时与失败，不含站点名）；额度或速率受限返回 1008，`data.retryAfterSeconds` 给出建议等待时间。

## POST /novels/{id}/download/search

聚合注册表中所有具备可选 `search` 能力的来源适配器，按关键词并行搜索候选下载版本（各适配器经真实无头浏览器等自身方式取得结果）。不写事实源，不下载文件、不写语料目录。

| 字段 | 必选 | 说明 |
| :--- | :--- | :--- |
| query | 是 | 非空搜索词（书名或作者），去空白后 1–100 字 |

`data`：`{ query, target: { title, authors }, candidates: [{ key, sourceLabel, bookId, bookUrl, title, author, category, latestChapter, updatedAt, titleMatch, authorMatch }], cooldownSeconds, partial }`。

- `target` 为当前书目书名与作者名列表；`titleMatch` / `authorMatch` 为候选与当前书目去掉首尾空白、不区分大小写后的精确比较。
- 候选全部保留、不跨源合并；每个适配器内部按书号去重并保持来源内顺序；排序为「书名+作者均匹配」优先，其后书名匹配、作者匹配、未匹配，同档保持适配器注册顺序与来源内顺序。
- `key` 为候选唯一标识（含来源维度），前端只用于行标识与单选，不展示；`sourceLabel` 为候选列表展示的来源标签（如「奇书网」），**来源标签只在候选列表展示**；`bookUrl` 为来源可下载书籍页地址；`category` 去掉来源方括号；`updatedAt` 原样保留来源文本不做日期解析；`latestChapter` 缺失为空串。
- 注册表中没有任何可搜索适配器时返回 1001（通用提示，不含来源名）；页面由 `GET /download-capabilities` 的 `searchable: false` 隐藏搜索区。
- 并行与冷却：每个适配器按自身声明独立维护单飞与冷却（实现 `search` 必须声明 `searchCooldownMs`；qishuxia 为 30 秒，从实际发起搜索起算，失败也计入冷却）；只查询当前可搜索且未冷却的适配器。冷却状态为服务端进程内状态、按适配器 id 维护、跨书共享、进程重启清零。
- 至少一个适配器正常完成（含 0 结果）→ 返回 200；存在被跳过（冷却/单飞）或失败的适配器时 `partial: true`，页面展示中性提示（不含站点名）；`cooldownSeconds` 为距离下一次至少一个可搜索适配器可用的最短剩余秒数（≥0），前端据此倒计时；不同冷却时长下再次搜索仍可能返回 `partial: true`。
- 全部可搜索适配器都不可用时：全部处于冷却/单飞/限流返回 1008，`data.retryAfterSeconds` 取各适配器剩余等待秒数的最小值（≥1）；否则返回 1007，`data.reason` 取首个失败适配器的具体原因（不含站点名）。1007 不带冷却字段；因失败已计入冷却，冷却期内立即重试会按规则返回 1008。
- 结果容器存在但 0 行 → 视为正常完成并返回 `candidates: []`；容器缺失或提取不到预期节点 → 该适配器失败。书目不存在返回 1002；参数非法返回 1001。适配器以结构化错误区分限流（`rate-limit`，可带 `retryAfterSeconds`）与不可用（`unavailable`），服务端不靠错误文案正则判定；对外 `reason` 为不含站点名的用户可读原因。
- 候选确认后仍由 `POST /novels/{id}/download` 传入候选 `bookUrl` 执行下载与清洗。

## GET /novels/{id}/download/progress

读取后台当前进程内该书的下载与清洗进度，供页面阶段提示轮询；仅内存状态，不落盘、不属于事实源。同步 `POST /novels/{id}/download` 执行期间可读取阶段；空闲或进程重启后返回 `phase: "idle"`、`active: false`。

`data`：`{ active, phase, message, startedAt, updatedAt }`。

| 字段 | 说明 |
| :--- | :--- |
| `phase` | `idle` / `preparing` / `book-page` / `downloading` / `cleaning` / `writing` / `done` / `failed` |
| `message` | 当前阶段的通用中文状态说明，不含站点名 |
| `startedAt` / `updatedAt` | 时间戳；空闲时为 `null` |

## GET /novels/{id}/chapter/{no}

读本机章节正文，来源为 `data/preprocess-novel/{id}/{NN}.txt`。

| 属性 | 取值 |
| :--- | :--- |
| 返回 | `text/plain; charset=utf-8` |
| 参数 | `no` 为 1–30 的整数 |
| 语料缺失 | 1003，`data.hint` 给出「先上传原文并切章」 |

同时返回响应头 `X-Chapter-Sha256`，供前端校验偏移基准。**`fromChar`/`toChar` 与 `evidence.locatorChar*` 一律相对本文件的 UTF-8 字节之外的字素位置**，即前端按字符串索引计算，与服务端落盘内容同源；`fromCumulativeChar`/`toCumulativeChar` 按非空白字符累计，前端/服务端保存时结合正文计算。

该接口是后台与静态站的关键差异：静态站永不调用它。

## GET /novels/{id}/split/report

切章报告，来源为 `data/preprocess-novel/{id}/_report.json`。

`data`：`{ candidates, metrics, failures, ruleVersion }`。

| 字段 | 内容 |
| :--- | :--- |
| candidates | 候选标题行：`lineNo` / `raw` / `normalized` / `confidence` / `reasonCode` / `accepted`（`accepted=false` 的目录/卷候选不参与切章）；后台页面只展示 `lineNo` / `raw` / `normalized` / `accepted`，`confidence`/`reasonCode` 仅保留在 `_report.json` 与接口载荷供诊断；截断信息不进入页面 |
| metrics | 判据结果（按参与切章的从第 1 章起连续前缀计算）：章数、字数分位、短章占比、超长章数、重复标题数、守恒误差、样本合格判据（30 章 OR ≥100000 字）、样本总上限（≤112000）、派生指标/卷边界（如适用） |
| failures | 未通过的判据逐条列出（样本不合格如 `sample-qualified` / `sample-cap` 也在此列） |
| ruleVersion | 本次切章使用的规则集标识（报告文件保留；后台页面不展示） |

## POST /novels/{id}/split

触发切章并重新生成产物与报告。

| 参数 | 说明 |
| :--- | :--- |
| `bookId` | 路径参数 |
| `dropLeadingLines` | 可选，丢弃前 N 行 |
| `dryRun` | 可选，只出报告不落盘 |

切章读取清洗后的 `data/raw-novel/{id}.txt`，只对从第 1 章起连续覆盖样本的前缀进行候选识别、判据与样本截取；前缀之后的尾部保留但不参与。成功返回与 `GET .../split/report` 相同结构，并附带 `data.sampleQualified`（布尔）与本地 meta 状态。若判据未通过，仍返回报告，`code` 为 `"0"` 且 `data.failures` 非空 —— 报告失败不视为请求失败；此时不写样本/事实源，仅写 `_report.json` 与本地 meta（`unqualified` + 原因），旧样本不被清理。

## PUT /novels/{id}/split/exclusions

保存人工排除清单，随后由下一次 `POST .../split` 生效。

| 字段 | 说明 |
| :--- | :--- |
| `excludedLines` | 永不作为标题的行号数组（行号相对清洗后的 `{id}.txt`，从 1 起） |
| `manualBoundaries` | 兜底：`[{index, startLine, endLine}]`，仅用于无章节号的结构性歧义 |

不提供合并/拆分操作：那类修复在重跑时消失，会破坏指纹可复现性。

## GET /novels/{id}/annotation-drafts

列出 `data/preprocess-novel/{id}/` 对应的本地标注草稿（`.data/annotation-drafts/`，不属于事实源）。

`data`：草稿摘要数组：`{ draftId, fileName, createdAt, producer, status, itemCount, warnings }`；带 `?detail=true` 时每项额外含 `observations`（草稿内观测数组），供后台草稿审核队列一次性展示。没有草稿返回空数组；不读事实源。

## POST /novels/{id}/annotation-drafts

导入外部工具的标注草稿（如 agent CLI 生成的 JSON），只做校验与本地保存，**不写 `data/library/books/{id}.json`**。请求体为 JSON 草稿（或 multipart JSON 文件）。

| 校验 | 失败码 |
| :--- | :--- |
| 草稿 schema / 未知字段 | 1004 |
| `dimensionId` 未声明、state/value 组合非法 | 1004 |
| 引文超长或单本累计超限 | 1004 |
| 位置偏移超出 `NN.txt`、累计坐标与正文不符、`chapterSha256` 不匹配 | 1004 |
| 本机缺少对应切章样本 | 1003 |

`data`：`{ draftId, status: "pending", itemCount, warnings }`。人工确认后的观测通过 `PUT /books/{id}` 写入事实源；草稿被拒绝或未确认时不得出现在事实源、静态站或构建产物中。项目内不调用 LLM；`producer` 记录草稿来源（如外部 agent CLI 标识）。

## GET /novels/{id}/ai-review

只读检查该书 AI 评审工作区中的草稿与报告是否存在；不写盘、不读事实源、不返回文件路径。非法 `id`（不匹配 `^[a-z0-9-]{1,40}$`）返回 1001。

`data`：`{ available, unreadable, createdAt, itemCount, dimensionCount, hasReport }`。

- 草稿文件不存在：`available=false`、`unreadable=false`，其余字段为 `null`/`0`；
- 草稿存在但读取/解析失败：`available=false`、`unreadable=true`，其余字段为 `null`/`0`（页面保持中性提示，不返回技术错误）；
- 草稿可解析为 JSON 对象：`available=true`（即使结构不符合草稿完整约束，也允许点击导入并由导入返回具体校验失败原因），`createdAt` 取草稿内创建时间（缺省为 `null`），`itemCount` 为观测数组条数（无法识别时为 `0`），`dimensionCount` 为去重后的 `dimensionId` 数，`hasReport` 表示 `report.md` 是否存在（后台不渲染报告内容）。

GET 不校验书目是否存在，仅扫描工作区；`id` 非法返回 1001。

## POST /novels/{id}/ai-review/import

读取 `.data/ai-review/{id}/draft.json` 并调用与 `POST /novels/{id}/annotation-drafts` 相同的导入校验，只写本机待审核草稿队列（`.data/annotation-drafts/`，pending），**不写事实源**。无请求体。非法 `id` 返回 1001。

| 情况 | 失败码 |
| :--- | :--- |
| 书目不存在或 AI 评审草稿文件不存在 | 1002 |
| AI 评审草稿无法读取/解析，或导入校验失败（schema、维度、位置、引文、motif axis 等） | 1004 |
| 本机缺少对应切章样本或样本已变化 | 1003 |

`data`：`{ draftId, status: "pending", itemCount, warnings }`。成功后由前端刷新待审核草稿队列，后续人工接受/修改/保存流程不变。

## GET /ranks

查询榜单快照（按期视图）。

| 参数 | 必选 | 说明 |
| :--- | :--- | :--- |
| board | 否 | 榜单 id；缺省取 `platforms.json` 中第一个榜单；未知榜单返回 1001 |
| period | 否 | 期号快照键：`month` 为 `YYYY-MM`、`day` 为 `YYYY-MM-DD`、`week` 为 `YYYY-Www`（格式或日历/ISO 周非法、超过上限返回 1001）；`rolling` / `unknown` 不传（传了返回 1001）；缺省：周期榜取该榜最新已有快照期，无快照时为 null；`rolling` / `unknown` 取当前日期（Asia/Shanghai）快照；日期边界统一按 Asia/Shanghai（UTC+8）自然日/月/ISO 周计算 |
| q | 否 | 在 `platformTitle` / `platformAuthorName` / `platformBookId` 中做关键字过滤（不区分大小写） |

`data`：`{ boards, platforms, boardId, periodKey, snapshotDate, periods, records, books }`

- `boards`：`platforms.json.boards` 的榜单定义（`id`、`platformId`、`name`、`periodType`、`notes`），每项另含服务端派生的 `collectible` 布尔值（是否支持后台采集，不落事实源；由来源适配器与榜单元数据共同派生，当前起点月票榜（历史月份）与畅销榜、阅读指数榜、签约新书榜（当前快照）及番茄阅读榜/新书榜/追更榜/完本榜（DaoSearch API 当前快照）已接入，其余平台按核实结果扩展，未接入来源保持中性空态）；`periodType` 支持 `month` / `day` / `week` / `rolling` / `unknown`；
- `platforms`：`[{ id, name, syncedAt }]`，供榜单页左栏「平台来源」折叠区展示；
- `periods`：该榜已有快照键数组（升序；周期榜为期号，滚动/无周期榜为采集日期 `YYYY-MM-DD`）；`periodKey` 为选中真实期号（滚动/无周期榜为 `null`）；`snapshotDate` 为滚动/无周期榜选中快照日期（周期榜为 `null`），页面以 `snapshotDate ?? periodKey` 作为选中快照键；
- `records`：选中快照的 `RankRecord` 数组（每项附来自快照文件的 `snapshotDate: string | null`，周期榜为 `null`，滚动/无周期榜为快照日期）；按 `rank` 升序，同一键多源记录全部并列返回，不自动取舍；不提供分页；
- `books`：`records` 中已绑定书目的摘要 `[{ id, title, sourceUrl }]`（按 `bookId` 去重），供页面确认书目绑定与跳转；`sourceUrl` 为已绑定书目的 DaoSearch 归因链接，榜单页不展示该链接。

## GET /ranks/history

按书查看跨期名次；只读。

| 参数 | 必选 | 说明 |
| :--- | :--- | :--- |
| q | 是 | 书名 / 作者名 / 平台书号子串，不区分大小写；空白返回 1001 |
| board | 否 | 榜单 id；缺省为全部榜单；未知榜单返回 1001 |

`data`：`{ matchedBooks, truncated, boards, books: [{ platformId, platformBookId, bookId, platformTitle, platformAuthorName, sourceUrl, records }] }`

- `boards`：全部 `platforms.json.boards` 的元数据 `[{ id, platformId, platformName, name, periodType, periods }]`；`periods` 为该榜全部有效快照文件的快照键数组（升序，独立于 `q`/`board` 过滤；周期榜为期号，滚动/无周期榜为采集日期），供榜单筛选与名次曲线期号/快照日期轴使用；
- 先按 `q` 与可选 `board` 过滤，再按 `(platformId, platformBookId)` 聚合；单次最多返回 50 本，`matchedBooks` 为筛选后命中总数，超出时 `truncated=true`；
- 每本的 `records` 仅含筛选后榜单的跨期、跨来源记录（同键多源并列，不自动取舍），按周期键/快照日期降序、`rank` 升序、`sourceKind` 升序排列，元素为 `RankRecord` 另附来自快照文件的 `snapshotDate: string | null`；滚动/无周期榜记录 `periodKey=null`，页面用 `snapshotDate` 作为快照键；页面按 `boardId` 分组时使用 `boards` 元数据解析平台名、榜单名与期号/快照日期轴；
- 顶层 `platformTitle` / `platformAuthorName` 取筛选后最新一期记录；`bookId` 为空或已绑定书目 id；`sourceUrl` 为已绑定书目的 DaoSearch 归因链接（无则 null；榜单页不展示该链接）；
- 无匹配返回 `books: []`，不视为错误。

## POST /ranks/collect

后台按周期单期同步采集（最多 top100，榜单实际不足 100 条时取全部）。可采集范围由来源适配器与 `collectible` 派生（当前起点月票榜（历史月份）与畅销榜、阅读指数榜、签约新书榜（当前快照）及番茄阅读榜/新书榜/追更榜/完本榜（DaoSearch API 当前快照）已接入，其余平台按核实结果扩展，未接入来源不开放采集）；不提供区间批量、top 可选、分类榜，也不接入 DaoSearch `rank-history`/`/history`。

| 字段 | 必选 | 说明 |
| :--- | :--- | :--- |
| boardId | 是 | 榜单 id，须存在且 `collectible=true`；否则返回 1001 |
| period | 视周期 | `month` 为 `YYYY-MM`（不晚于上一已结束月份）、`day` 为 `YYYY-MM-DD`（不晚于昨日）、`week` 为 `YYYY-Www`（不晚于上一完整周）；`rolling` / `unknown` 不传（传了返回 1001），服务端按当前日期生成快照 |
| confirmShrink | 否 | 仅在拒绝后用户显式二次确认时传 `true`，等价本次 `force-shrink`；不保存开关 |

约束与行为：

- `collectible` 由服务端单一判定函数按来源适配器与榜单元数据派生；`/ranks` 的 `boards[].collectible`、`/ranks/collect` 校验与采集器共用该判定，非 collectible 榜拒绝采集返回 1001；`period` 格式/日历/ISO 周非法或超过上限返回 1001，日期边界按 Asia/Shanghai（UTC+8）计算；
- 复用 CLI 采集逻辑与参数：top 上限 100（`COLLECT.topN`；榜单不足时取全部）、网页采集限速 20 次/分、单页失败重试 1 次、DaoSearch API 按官方限额与 30 分钟缓存、`capturedAt` 期级常量、同源替换、零 diff 不写盘、schema 校验后原子写；
- 同步执行；同一时间仅允许一个采集请求（并发请求返回 1006，`data.kind: "collect-busy"`）；服务端请求超时须覆盖正常抓取与单页重试的最坏时长；
- 成功写盘或无变化返回 `code: "0"`，`data`：`{ boardId, periodKey, snapshotDate, status: "written" | "unchanged", recordCount }`（周期榜 `snapshotDate=null`；滚动/无周期榜 `periodKey=null`、`snapshotDate=YYYY-MM-DD`）；
- 收缩保护拒绝（新集合真子集 / 名次缺号 / 同排名换人）返回 `code: "1006"`，`data`：`{ boardId, periodKey, snapshotDate, kind: "shrink-refusal", reasons: string[] }`，不写盘；页面展示差异，用户确认后带 `confirmShrink: true` 重新请求；`kind` 非 `shrink-refusal` 时页面不展示收缩确认；
- 二次确认会重新采集并接受本次结果，写入以该次采集为准；
- 首页 0 条、页面结构异常或浏览器/外部页面不可用（含 DaoSearch 密钥缺失、响应异常）返回 1007；额度或速率受限返回 1008，`data.retryAfterSeconds` 给出建议等待时间。

## PUT /ranks/manual

榜单页内整期手动录入表单的后端接口；以 `sourceKind=manual` 整组替换指定榜单/期号的 manual 来源记录（`crawl` / `api` 记录保留不动）。所有已登记榜可用，不依赖采集适配器。

| 字段 | 必选 | 说明 |
| :--- | :--- | :--- |
| boardId | 是 | 已登记榜单 id；不存在返回 1001 |
| period | 视周期 | 周期榜必填：`month` 为 `YYYY-MM`、`day` 为 `YYYY-MM-DD`、`week` 为 `YYYY-Www`；`rolling` / `unknown` 不传（传了返回 1001），写入当前日期快照 |
| records | 是 | 0–500 条 manual 记录；字段见下表；空数组表示清空该期 manual 记录 |

| records[] 字段 | 类型 | 必填 | 说明 |
| :--- | :--- | :--- | :--- |
| rank | integer \| null | 二选一必填 | 正整数名次或 null；与 rankBucket 恰好一个非空 |
| rankBucket | `top10` / `top100` / null | 二选一必填 | 仅在 rank 为 null 时允许非空 |
| platformBookId | string | 是 | 平台书号，非空、≤40；同一保存批不得重复 |
| platformTitle | string \| null | 否 | 平台书名，≤120；空串按 null |
| platformAuthorId | string \| null | 否 | 平台作者 ID，≤40；空串按 null |
| platformAuthorName | string \| null | 否 | 作者名，≤60；空串按 null |
| platformCategory | string[] | 否 | 平台原样分类路径（每项 ≤40），空数组表示无 |
| platformStatus | enum | 是 | `serializing` / `completed` / `unknown`（页面显示连载中 / 已完结 / 未知） |

规则：服务端补全 `boardId` / `periodType` / `periodKey` / `snapshotDate` / `sourceKind=manual` 与统一期级 `capturedAt`；`metricKey` / `metricValue` / `sourceUrl` 固定为 null，`bookId` 按自动绑定结果写入；`rank` 与 `rankBucket` 恰好一个非空；同一保存批内 `platformBookId` 不得重复、非空 `rank` 不得重复（名次空缺允许）；`period` 参数格式/上限非法返回 1001，记录内容/schema 校验失败返回 1004 且不写盘；滚动/无周期榜使用当前日期（Asia/Shanghai）快照；写入前按统一自动绑定规则回填已有书目的空 `bookId`（冲突跳过交体检）；无 `crawl` / `api` 且 manual 记录为空时移除空快照文件。成功返回 `data`：`{ boardId, periodKey, snapshotDate, manualRecordCount, boundCount }`。 重复保存同一批 manual 记录时，若除 `capturedAt` 外逐字段相同则沿用旧 `capturedAt`、不写盘（零 diff）。

## GET /check

数据体检。等价于 `pnpm data:check`，结果为结构化报告供体检页渲染。查询参数 `mode=ci|strict`，默认 `strict`（后台体检页使用）；`mode=ci` 跳过依赖本机语料的检查。

`data`：`{ schema, references, quotes, fingerprints, coordinates, sampleStatus, corpus }`，每项为 `{ ok, items: [{severity, path, message}] }`。

- `schema`：含榜单周期格式（真实日历日、合法 ISO 周）与快照文件键一致性校验；`references`：含悬空引用、绑定不一致/跨平台绑定与自动绑定后仍存在的「可绑定但未绑定」；`coordinates`：有本机语料时复核 `fromChar`/`toChar` 与原文偏移、`fromCumulativeChar`/`toCumulativeChar` 与非空白累计、`evidence.quoteText` 定位；
- `sampleStatus`：读取本地 meta 与事实源样本判据（30 章 OR ≥100000 字、≤112000），列出不合格原因/缺样本；
- `corpus` 项是后台特有的：列出「事实源里存在但本机缺切章产物」的书。

`--ci` 档不依赖语料，只返回 schema/引用/引文上限/指纹/数值范围等检查；后台体检默认 `--strict`。

## GET /review/{name}（未实现）

读综述章节 Markdown，来源 `data/library/review/{name}.md`。

`data`：`{ name, markdown, frontmatter }`。

## PUT /review/{name}（未实现）

覆盖写。校验：

| 规则 | 说明 |
| :--- | :--- |
| 引用语法 | `{{obs:...}}` / `{{book:...}}` / `{{dim:...}}` 中的 id 必须存在，否则 1004 |
| 引文保护 | 正文中连续 ≥40 字的正文片段被拒绝，提示改用引用语法 |
| 结构提示 | 不阻断保存，仅在 `data.warnings` 中提示四段结构缺项 |

构建期会用同一套 remark 插件再解析一次。若此处通过而构建失败，说明插件行为不一致，属于缺陷。
