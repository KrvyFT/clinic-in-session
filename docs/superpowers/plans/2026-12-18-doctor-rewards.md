# 医生状态与收益实施计划

**目标** 让玩家看到每次诊疗的收益和医生状态，保留后续技能升级空间。
**架构** Rust 结算金币并随存档保存，Tauri 页面读取快照。班次内的收支和状态随新班重置，余额独立保存。
**技术** Rust、Serde、原生 JS、CSS、Playwright。

## 1. 收益和状态
- [x] 在 src-tauri/src/tests.rs 写跨班、复诊、旧档、联合治疗、分档和扣款测试，用 npm test -- doctor 验证失败。
- [x] 在 src-tauri/src/doctor.rs 实现收支和状态，lib.rs 加存档默认值，shift.rs 接入开班、待命和复诊，clinical.rs 复用现有判定，在检查回报、治疗结果和手术预约成功时入账。
- [x] 用 npm test 验证每例一次、旧档兼容和原评分不变。

## 2. 值班界面
- [x] tests/desktop.cjs 验证入口、检查到账、面板、存档与交班，先跑 npm run test:ui 观察失败。
- [x] frontend/screens.js 放入口和交班摘要，game-ui.js、dialogs.js 与 game-ui.css 提供像素金币、状态表和流水。核对 880、1024、1280 及宽屏的底栏左侧布局。
- [x] 用 Playwright 实测，运行格式检查、Clippy、完整测试和 Linux 构建。在 docs/api.md 记录后续对接位置。
