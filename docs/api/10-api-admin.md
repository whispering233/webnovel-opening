# 10 后台接口

响应体统一为 [00-api-index.md](00-api-index.md) 定义的 `{code, msg, data}` 结构，各接口只描述 `data`。实现在 `apps/admin/src/server/app.ts`；标注「（未实现）」的小节仍是目标设计，当前服务没有对应路由。

## GET /books

书目列表。返回摘要字段，不含观测明细。

| 参数 | 位置 | 必选 | 说明 |
| :--- | :--- | :--- | :--- |
| platform | query | 否 | 按平台过滤 |
| tier | query | 否 | 按 `importanceTier` 过滤 |
| q | query | 否 | 书名 / 作者模糊匹配 |

`data`：数组，每项含 `id` / `title` / `platformId` / `platformCategory` / `status` / `importanceTier` / `includedReason` / `observationCount` / `evidenceCount` / `updatedAt` / `sourceUrl`（DaoSearch 归因链接）；另从本地 `data/raw-novel/{id}.meta.json` 读取 `sampleStatus`（`qualified` / `unqualified` / `missing`）与 `sampleReason`（仅本机后台返回，不属于事实源）。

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

冲突检测：`PUT` 请求可带 `If-Match: "<mtimeMs>"`、`X-Expected-Mtime: <mtimeMs>` 或查询参数 `expectedMtime`；与当前 mtime 不一致时返回 1006，`data` 含 `expectedMtime` 与 `currentMtime`。写入成功后返回 `data`：`{ path, updatedAt, mtimeMs }`；服务端不执行 `git add`。人工确认的标注草稿内容也通过本接口落盘；`annotation-drafts` 本身不自动写入事实源。`state∈{absent,na}` 时六个位置字段必须全空；保存/导入时累计坐标由服务端结合本机正文复核（缺语料时返回 1003 或拒绝无法校验的坐标）。

## GET /dictionaries/{name}（未实现）

`name` ∈ `dimensions` / `paradigms` / `motifs` / `platforms`。

`data`：对应 JSON 文件的完整内容。

## PUT /dictionaries/{name}（未实现）

覆盖写。校验规则：

| 字典 | 校验 |
| :--- | :--- |
| dimensions | `valueType=enum` 必带非空 `options`；`valueType=ref` 必带 `refTable` |
| paradigms | `criterion` 非空 |
| motifs | `axis` 二选一；父子深度 ≤2；`aliases` 全局唯一 |
| platforms | `id` 必须与数据源 `source` 集合一致（取 `/sources` 缓存） |

删除被引用的字典项返回 1005，`data` 中列出引用它的 `bookId` 与 `observationId`。

## POST /novels/{id}/raw

上传原始 txt，写入 `data/raw-novel/{id}.txt`。

| 属性 | 取值 |
| :--- | :--- |
| 请求体 | `multipart/form-data`，字段名 `file`；或 `application/octet-stream` 直传 |
| 大小上限 | 20 MB |
| 覆盖 | 同名文件已存在时返回 1006，带 `overwrite=true` 查询参数或 `X-Overwrite: true` 请求头才覆盖 |
| 校验 | 文件名与 `id` 一致；空文件拒绝 |

`data`：`{ path, byteLength, sha256, encoding, detectedBy }`。`encoding` 为探测结果（`utf-8` / `gb18030` / `utf-16le`），`detectedBy` 说明命中哪一步（`bom` / `utf8-fatal-probe` / `gb18030-fallback`）。

该接口只写语料目录与本地状态文件（标记为待切章的 `unqualified`，原因如“已上传，待切章”），不写事实源；不覆盖上一版可用 raw 的原子替换规则同样适用。落盘后才能调用 `POST /novels/{id}/split`。上传的应是连续章节文本摘录（人工兜底），不强制整本、不接受跳过付费章节的来源。

## GET /novels/{id}/acquisition

读取本地抓取/样本状态文件 `data/raw-novel/{id}.meta.json`（不属于事实源）。

`data`：`{ bookId, source, sourceUrl, fetchedAt, rawSha256, rawFileName, range: { freeVolume, startedAt, stoppedAt, downloadedChapters, downloadedCharCount, excludedNotices, skippedChapters }, status, reason, attempts }`；`attempts` 元素为 `{ at, action, source, outcome, status, reason }`（与 `docs/design/10-pipeline.md` §10.4 一致）。

- `status` 为 `qualified` 或 `unqualified`；`reason` 说明样本合格或不合格原因（不足 30 章**且**未达 100000 字、切章判据失败、下载失败、待切章等）。
- 文件不存在返回 1003，`data.hint` 提示先抓取/上传并切章。

## POST /novels/{id}/download

重新抓取或导入正文；等价于 CLI 的 `pnpm data:download`。成功才原子替换 `data/raw-novel/{id}.txt` 与 meta，失败保留上一版可用 raw 并更新尝试记录。

| 字段 | 说明 |
| :--- | :--- |
| `source` | `qidian`（起点官方免费卷连续免费正文章）/ `qishuxia`（非起点适配）/ `manual`（等价本地上传，详见 `POST /novels/{id}/raw`） |
| `url` | `qidian`/`qishuxia` 时必填，对应书籍页 URL |
| `file` | `manual` 或人工兜底时的本地 txt（JSON 中为路径或 multipart 字段） |

- 红线：只抓免费卷内从第 1 章起逐章连续的无锁免费正文章；公告/感言等非正文不进入下载范围也不计数；遇付费/订阅/断档/卷尾即停；VIP/锁定章节永不请求、不解析、不落盘。不提供跳过锁定的参数。
- 成功返回 `data`：与 `GET /novels/{id}/acquisition` 相同结构（此时 `status` 可能仍为 `unqualified`，需再切章判定样本）。
- 外部站点不可用/结构变化返回 1007；额度或速率受限返回 1008，`data.retryAfterSeconds` 给出建议等待时间。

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
| candidates | 候选标题行：`lineNo` / `raw` / `normalized` / `confidence` / `reasonCode` |
| metrics | 判据结果：章数、字数分位、短章占比、超长章数、重复标题数、守恒误差、样本合格判据（30 章 OR ≥100000 字）、样本总上限（≤112000）、派生指标/卷边界（如适用） |
| failures | 未通过的判据逐条列出（样本不合格如 `sample-qualified` / `sample-cap` 也在此列） |
| ruleVersion | 本次切章使用的规则集标识 |

## POST /novels/{id}/split

触发切章并重新生成产物与报告。

| 参数 | 说明 |
| :--- | :--- |
| `bookId` | 路径参数 |
| `dropLeadingLines` | 可选，丢弃前 N 行 |
| `dryRun` | 可选，只出报告不落盘 |

成功返回与 `GET .../split/report` 相同结构，并附带 `data.sampleQualified`（布尔）与本地 meta 状态。若判据未通过，仍返回报告，`code` 为 `"0"` 且 `data.failures` 非空 —— 报告失败不视为请求失败；此时不写样本/事实源，仅写 `_report.json` 与本地 meta（`unqualified` + 原因），旧样本不被清理。

## PUT /novels/{id}/split/exclusions

保存人工排除清单，随后由下一次 `POST .../split` 生效。

| 字段 | 说明 |
| :--- | :--- |
| `excludedLines` | 永不作为标题的行号数组 |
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
| `dimensionId` 未声明、state/value 组合非法 | 1004/1005 |
| 引文超长或单本累计超限 | 1004 |
| 位置偏移超出 `NN.txt`、累计坐标与正文不符、`chapterSha256` 不匹配 | 1004 |
| 本机缺少对应切章样本 | 1003 |

`data`：`{ draftId, status: "pending", itemCount, warnings }`。人工确认后的观测通过 `PUT /books/{id}` 写入事实源；草稿被拒绝或未确认时不得出现在事实源、静态站或构建产物中。项目内不调用 LLM；`producer` 记录草稿来源（如外部 agent CLI 标识）。

## GET /ranks（未实现）

| 参数 | 必选 | 说明 |
| :--- | :--- | :--- |
| book | 否 | 按书过滤 |
| board | 否 | 按榜单过滤 |
| period | 否 | 按期号过滤 |

`data`：记录数组。同一键存在多源记录时全部返回，不自动取舍。

## POST /ranks/collect（未实现）

触发采集，等价于 CLI 的 `pnpm data:ranks`；只支持按榜抓起点页面（Q8=A 已将 DaoSearch `rank-history`/`/history` 延后，不提供按书抓历史名次模式）。

| 字段 | 说明 |
| :--- | :--- |
| `platform` | 平台 id（当前 `qidian`） |
| `board` | 榜单 id，如 `qidian-monthly-ticket` |
| `period` | 期号，形如 `2026-11` |
| `top` | 取前 N 名（≤500） |

数据源不可用时返回 1007；额度或速率受限返回 1008，`data.retryAfterSeconds` 给出建议等待时间。同一期重跑零 diff、收缩保护拒绝需 CLI `--force-shrink`。

## GET /check

数据体检。等价于 `pnpm data:check`，结果为结构化报告供体检页渲染。查询参数 `mode=ci|strict`，默认 `strict`（后台体检页使用）；`mode=ci` 跳过依赖本机语料的检查。

`data`：`{ schema, references, quotes, fingerprints, coordinates, sampleStatus, corpus }`，每项为 `{ ok, items: [{severity, path, message}] }`。

- `coordinates`：有本机语料时复核 `fromChar`/`toChar` 与原文偏移、`fromCumulativeChar`/`toCumulativeChar` 与非空白累计、`evidence.quoteText` 定位；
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
