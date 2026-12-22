# 00 接口索引

## 范围

本索引只覆盖**本地后台**的接口。静态站没有后端：它的数据在构建期从 `data/library/` 读入，运行时是纯静态文件。

| 属性 | 取值 |
| :--- | :--- |
| Base | `/api` |
| 监听 | `127.0.0.1`，不绑定 `0.0.0.0` |
| 鉴权 | 无。信任边界由"仅本机"承担，不提供跨机访问能力 |
| 传输 | JSON（`Content-Type: application/json`）；章节正文接口返回 `text/plain; charset=utf-8` |
| 方法 | `GET` 只读；`PUT` 覆盖写；`POST` 触发动作；`DELETE` 删除 |
| 写入落点 | 事实源写/删 `data/library/**`；本机语料/状态写/删 `data/raw-novel/**`、`data/preprocess-novel/**`；来源缓存写 `.data/daosearch/sources.json`；AI 评审工作区由外部 Skill 写 `.data/ai-review/**`、后台只读扫描并在删除书目时清理；标注草稿写/删 `.data/annotation-drafts/**`、切分规则暂存写/删 `.data/split-policies/**`（均不入库）；全部采用 atomic write（临时文件 + rename） |

## 公共响应体

| 字段 | 是否必选 | 数据类型 | 取值范围 | 备注 |
| :--- | :--- | :--- | :--- | :--- |
| code | 是 | string | 见下表 | 错误码，成功为 `"0"` |
| msg | 是 | string | — | 错误码对应说明，成功为 `"success"` |
| data | 否 | object / array | — | 成功时的载荷 |

```json
{
  "code": "0",
  "msg": "success",
  "data": {}
}
```

失败时 `data` 可携带定位信息，例如 `{"path": "observations[3].dimensionId", "expected": "已声明的 dimension id"}`。

## 错误码

| code | msg |
| :--- | :--- |
| "0" | success |
| "1001" | 参数格式错误 |
| "1002" | 资源不存在 |
| "1003" | 语料缺失 |
| "1004" | 校验失败 |
| "1005" | 引用被占用，无法删除 |
| "1006" | 写入冲突 |
| "1007" | 外部数据源不可用 |
| "1008" | 额度或速率受限 |

## 接口清单

状态列：**已实现**表示当前 `apps/admin/src/server/app.ts` 提供实际路由；**未实现**表示仅保留设计稿、当前服务不提供该路由。

| 方法 | 路径 | 作用 | 文档 | 状态 |
| :--- | :--- | :--- | :--- | :--- |
| GET | `/books` | 书目列表 | 10-api-admin | 已实现 |
| GET | `/books/{id}` | 单书详情 | 10-api-admin | 已实现 |
| PUT | `/books/{id}` | 覆盖写单书 | 10-api-admin | 已实现 |
| DELETE | `/books/{id}` | 删除书目与本机产物，解除榜单绑定 | 10-api-admin | 已实现 |
| GET | `/books/{id}/commentary` | 读单书评述 Markdown | 10-api-admin | 已实现 |
| PUT | `/books/{id}/commentary` | 写单书评述 Markdown | 10-api-admin | 已实现 |
| POST | `/books/from-rank` | 从榜单生成书目草稿（单本/批量） | 10-api-admin | 已实现 |
| POST | `/books/{id}/enrich` | 单书元数据补齐（DaoSearch + 官方页） | 10-api-admin | 已实现 |
| POST | `/sources/sync` | 同步 DaoSearch 来源到 `platforms.json` | 10-api-admin | 已实现 |
| GET | `/dictionaries/{name}` | 读字典 | 10-api-admin | 未实现 |
| PUT | `/dictionaries/{name}` | 写字典 | 10-api-admin | 未实现 |
| GET | `/novels/{id}/acquisition` | 读取本机获取/清洗/样本状态 | 10-api-admin | 已实现 |
| GET | `/download-capabilities` | 查询下载能力（是否支持搜索） | 10-api-admin | 已实现 |
| POST | `/novels/{id}/download` | 按书籍页 URL 自动匹配来源适配器下载整本 TXT 并清洗 | 10-api-admin | 已实现 |
| POST | `/novels/{id}/download/search` | 聚合所有可搜索来源适配器搜索候选下载版本 | 10-api-admin | 已实现 |
| GET | `/novels/{id}/download/progress` | 读取当前进程内下载/清洗进度（内存态） | 10-api-admin | 已实现 |
| GET | `/novels/{id}/chapter/{no}` | 读本机章节正文 | 10-api-admin | 已实现 |
| POST | `/novels/{id}/raw` | 上传原始 txt 并运行 raw 清洗管线 | 10-api-admin | 已实现 |
| GET | `/novels/{id}/annotation-drafts` | 列出本地标注草稿 | 10-api-admin | 已实现 |
| POST | `/novels/{id}/annotation-drafts` | 导入/校验标注草稿（不写事实源） | 10-api-admin | 已实现 |
| GET | `/novels/{id}/ai-review` | 读取单书 AI 评审草稿概要 | 10-api-admin | 未实现 |
| POST | `/novels/{id}/ai-review/import` | 校验并导入 AI 评审草稿到待审队列 | 10-api-admin | 未实现 |
| GET | `/novels/{id}/split/report` | 切章报告 | 10-api-admin | 已实现 |
| POST | `/novels/{id}/split` | 触发切章（只读前缀） | 10-api-admin | 已实现 |
| PUT | `/novels/{id}/split/exclusions` | 保存排除清单 | 10-api-admin | 已实现 |
| GET | `/ranks` | 查询榜单快照（按期视图） | 10-api-admin | 已实现 |
| GET | `/ranks/history` | 按书查询跨期名次 | 10-api-admin | 已实现 |
| POST | `/ranks/collect` | 按周期单期同步采集（最多 top100） | 10-api-admin | 已实现 |
| PUT | `/ranks/manual` | 榜单页整期手动录入表单（manual 来源整组替换） | 10-api-admin | 已实现 |
| GET | `/check` | 数据体检报告 | 10-api-admin | 已实现 |
| GET | `/review/{name}` | 读综述章节 | 10-api-admin | 未实现 |
| PUT | `/review/{name}` | 写综述章节 | 10-api-admin | 未实现 |

## 不做

| 项 | 理由 |
| :--- | :--- |
| git 操作接口 | 提交与推送由人执行，后台不代替 git |
| 静态构建接口 | 构建由命令行或 CI 执行，避免后台长期持有构建进程 |
| 鉴权与 CORS 配置 | 只在本机 127.0.0.1，且无跨源消费方 |
| 分页 | 数据量在几百条量级，一次返回即可；按书历史单次最多返回 50 本 |
| 后台历史区间回填、批量 enrich | 批次型长任务由维护者离线执行，后台页面不提供入口，也不展示 CLI 命令 |
| 后台页面 CLI 操作指引 | 页面承接的交互在页内闭环，见 `docs/design/30-admin.md` |
