# 实施与验收
1. 在 src-tauri/src/tests.rs 验证 108 个索引、49 份补充、访谈、转介、防重复结算、跨班留观。
2. 更新 database/psychiatry/cases.json 并逐项比对旧非空资料和检查答案。
3. 接入 Rust 操作、读档与选项，更新 frontend 接诊、病历与复盘，保留原有用药和黄春风多选流程。
4. 运行 Rust 全库测试、格式化、Clippy 和浏览器交互测试，离线构建并检查实际工作区差异。
