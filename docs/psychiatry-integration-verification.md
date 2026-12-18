# 220 例、74 项精神科检查接入验证

采用 Downloads 同一批次的 cases、exams、drugs、catalogs，在临时副本验证后接入项目。Downloads 和真实存档未改。未使用本机 Codex、发行构建、打包、提交或推送。

| 文件 | 输入 SHA-256 | 接入 SHA-256 |
| --- | --- | --- |
| cases.json | `657552fc3b35a7ee3d219e621ee61a75faf3d55ec5a266e48583ddcc23ed3976` | `de4a5180ae19a31a3044b21a9ee50f2f4d5bac114fdd4f372a5786f43af52276` |
| exams.json | `bf37598a50e47989a749edb322e6181e124cd3a3c6dea731232e767c0e04bd4f` | `23a22bf00cfa1ff7cba31872b4ac4cb607e987e8b0cca4b880b15bb4ced96e0b` |
| drugs.json | `f91dfbe174633870c51c53468d3a7584d766b7249a29e720d1ee9ec46c2f9274` | 同输入 |
| catalogs.json | `8863792cbbffcc720183d586e33280e013dd58c217a86eee3f0fe2a32b7c6bd1` | 同输入 |

- 输入批次在落地前已删除 177 项重复回报；实际接入前后均为零重叠。220 个身份和数组顺序不变，全部病例按适用流程验证。引擎按推荐、同病例额外、未知的顺序取结果。
- 第 12、27 例 PANSS 改为与病历相符的访谈描述，不杜撰分量表；第 212 例 Y-BOCS 从推荐移至额外，明确未施测，保留复评前置检查。第 5 例 CK 耗时统一至目录 25 分钟。接入后为 910 条推荐、15,311 条额外；黄春风 15 条已编写报告，其余 59 项保持未知。
- 药物复核、单/多选、路线可提交状态由 Rust 统一推导；缺字段支持旧数据，不修改存档结构。复核说明不约束是否复核，答题时仅提示模式展示说明；正常结算和复盘均可阅读。有药物和设备要求的两类确认齐备才评分。
- 保留两条已有审核规则与第 68 例的查体条件；条件药不再经通用一线/替代数组绕过。未恢复旧草案规则；拟议的氯氮平及仑卡奈单抗关联在输入中已撤下，未计分。
- 171 种药、30 种设备、49 个缩写，新增 8 项专项检查独立展示。MECT、rTMS、光疗仅进入目录，本轮不启用它们的病例治疗。游戏药物分档及拟议临床路径仍需专业人工审核。
- 验证命令：`cargo fmt --manifest-path src-tauri/Cargo.toml --check`；`cargo test --manifest-path src-tauri/Cargo.toml --locked --offline --no-default-features`；同参数 Clippy 加 `--all-targets -- -D warnings`；`CARGO_NET_OFFLINE=true npm run test:ui`；`git diff --check`。
- 验收：88 项 Rust 测试通过，浏览器联调通过。前端测试使用隔离 Rust 测试桥，未测试发行安装包或其它平台。
