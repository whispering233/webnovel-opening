# Changelog

格式基于 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，
版本号遵循 [语义化版本](https://semver.org/lang/zh-CN/)。

版本头只写 `## [vX.Y.Z] - <日期>`（不带主题后缀或子标题）；正文只写条目：标准节（`### Added` / `### Changed` / `### Fixed` / `### Removed` / `### Security`）与说明节（`### Note` / `### Breaking` / `### Highlights`），不写摘要段。

`### Highlights` 是唯一面向用户的说明节（2–5 条短句，写用户能感知到什么），每版必写。条目不用 markdown 强调语法。

数据变更不进版本号：语料新增写在 `### Highlights` 里，数据本身的差异由 `data/library/` 的 diff 承载。

## [Unreleased]

### Added

- 设计与文档：总体设计、数据模型、管线、渲染、后台、界面规范、API 与测试口径。
- 数据源调研记录：起点月票榜历史页与 DaoSearch API 的覆盖范围、限额与未验证项。
