# 接诊中 · Clinic in Session

一款离线运行的值班医生模拟游戏。你在精神科接诊、查体、开检查、下诊断、选择治疗，还得赶在交班前把患者安排妥当。当前为 **0.1.2 精神科桌面试玩版**，使用 Rust 和 Tauri 2。

> 本项目仅用于游戏和教学演示，不是诊疗或处方工具。游戏的检查结果与判分不能作为现实中的医疗依据。

项目内由 Dot 完成的改动见 [Dot 变更日志](docs/dot-changelog.md)。

## 上游与致谢

本项目改编自 [tianxiao123456/Doctor_Simulator（值班医生模拟器）](https://github.com/tianxiao123456/Doctor_Simulator)。桌面版沿用上游的诊疗玩法，将游戏逻辑移植到 Rust，通过 Tauri 接入桌面界面。感谢 TianxiaOMO 和上游贡献者。原有 MIT 许可与版权声明见 [LICENSE](LICENSE)。

部分模拟病例改编自 [MentalBench（Hoyun Song 等，CC BY 4.0）](https://huggingface.co/datasets/hysong/MentalBench)、[CMB（Apache 2.0）](https://github.com/FreedomIntelligence/CMB) 和 [medical-o1-reasoning-SFT（Apache 2.0）](https://huggingface.co/datasets/FreedomIntelligence/medical-o1-reasoning-SFT)。这些内容经过中文改写或转为游戏病例结构，来源信息保留在病例记录中；数据集继续适用各自的许可，不随代码改为 MIT。

## Linux 试玩

在本目录执行 `./run-linux.sh`。它优先运行当前源码构建出的 `src-tauri/target/release/clinic-in-session`；没有本地编译产物时才使用 AppImage。要明确运行 AppImage，可执行 `./run-linux.sh --appimage`。也可单独复制 AppImage，给它执行权限，用下面的命令运行。

```bash
APPIMAGE_EXTRACT_AND_RUN=1 "./Clinic in Session_0.1.2_amd64.AppImage"
```

本地构建产物放在 release，仓库不包含安装包。校验命令为 `cd release && sha256sum -c SHA256SUMS`。发行文件、构建缓存和测试截图不随 Git 提交。当前包在 Arch Linux 上构建，较老的发行版可能需要以本机系统库重新构建。Deb 依赖 GTK 3 和 WebKitGTK 4.1。

## 界面与操作

浅色像素风主菜单使用虚构医院正门作为背景。使用鼠标或方向键选择入口，按 Enter 确认，按 Esc 返回。班次确认页显示八班进度、已获星级和锁定状态。值班时点击床位查看对应患者，按中文按钮执行诊疗，没有字母快捷键。时钟下方的细条显示本班时间进度，底部的彩色条显示评分。

## 游戏范围

精神科的闯关和无尽模式都支持简单、普通、困难、地狱四档。闯关共八班；白班 08:00–17:00，夜班 17:00–次日 08:00。其他科室仍可作为会诊对象。提前离岗只结算，不解锁下一班。离开时选“保存并返回主菜单”可继续。

| 难度 | 时间 / 总分倍率 | 自然恶化进度 | 同时在场危重上限 | 初始危重倒计时 | 每例诊断选项 | 白班 / 夜班开场人数 |
| --- | --- | --- | --- | --- | --- | --- |
| 简单 | ×0.8 | ×0.5 | 0 | 不触发 | 3 | 2 / 3 |
| 普通 | ×1.0 | ×1.0 | 1 | 70 分钟 | 4 | 2 / 3 |
| 困难 | ×1.1 | ×1.5 | 2 | 55 分钟 | 5 | 3 / 3 |
| 地狱 | ×1.25 | ×2.0 | 无上限 | 40 分钟 | 5 | 3 / 3 |

普通及以上每班只抽一次危重开关，白班 35%、夜班 55%。开关开启后才可能抽到或转为危重，难度不保证生成指定数量；有上限的档位会把候诊、在检和术中危重也计入。普通操作按时间倍率后向上取到 5 分钟，检查另叠乘精力和熟练倍率，四舍五入到整分钟。提示局总分仍额外乘 ×0.55。

诊断后，用药弹窗同时显示「当前诊断常用药」与可搜索的其他药品。主药库使用新版的 133 条药物，兼容药库保留不在新文件里的 38 条旧药。共 171 条，药物 ID 去重，不改动已存档的病例顺序。支持药名、商品名、拼音及首字母；切换搜索词会保留勾选。单选、多选及是否须完成专科复核，由该病例的结构化字段决定。验收记录见[四份数据接入验证](docs/psychiatry-integration-verification.md)。

游戏不会把能开立的药物自动视为正确。每份病历只按一套完整方案计分，并继续核对该病例需要的仪器。超出命中方案的药物不叠加给分；**未命中任何可用方案时，统一按「治疗有误/病情加重」扣分**。

[cases.json](database/psychiatry/cases.json) 原有 108 例中有 **106 例**启用了非一线/次选可用药物（单纯智力障碍及[黄春风首诊监护病例](docs/case-huang-chunfeng.md)未配置替代药）：明确可治疗当前状态的药物/联合方案（`effectiveDrugIds` / `effectiveRegimens`）与一线**同分**（45/45），其他可用非一线/次选药物（`secondaryDrugIds`）**低 10 分**（35/45）。[drugs.json](database/psychiatry/drugs.json) 中的 `rules` 字段额外保留「精神分裂症阴性症状伴手抖」（`ext_psychiatry_9694f079`）的特殊门控规则（须先完成查体再换药，且喹硫平与奥氮平互斥替代原双药答案）。三线方案规则路径仅用于合成测试。规则是游戏评分设定，不是临床处方建议；详见[药物判分说明](docs/medication-scoring.md)。

病例、药品和检查快照按科室存放在 [database/](database/)（共享 `catalogs.json`，精神科 `psychiatry/cases.json`、`psychiatry/drugs.json`、`psychiatry/exams.json`），构建时嵌入，运行时无需外部数据文件。220 例共配置 910 条推荐检查与 15,311 条病例专属排查回报。目录共 74 项，其中 8 项归入「精神科常用量表与专项检查」。黄春风没有配置的检查结果保持未知。门诊完成任意一项原推荐检查即得检查满分，一项未做则检查计 0/20。额外排查前两项免扣，第三项起每项扣 2 分、每位患者累计最多扣 10 分；住院离院同样结算过度排查。优先显示当前病例原结果，未命中的项目只按同一病例的排查数据回报。

开检查不会直接快进：患者先离开诊室腾出位置，各项检查按游戏时间并行。可以继续处理其他患者，或通过「待命」推进时间。检查完成会发通知，全部回报后患者优先分配可用诊室续诊；门诊或病房没有可用位置时先候诊。到交班点若还有患者在检查，本班延时、不接收新患者，直到这些患者接诊结束。

主库与兼容药（133 + 38 = 171）及替代规则均合并在 `database/psychiatry/drugs.json`；仪器、术式、科室和缩写合并在共享的 `database/catalogs.json`（取自原项目 `js/data/catalogs.js`）。

Rust 引擎位于 `src-tauri/`（标准 Tauri 布局），由 `src-tauri/src/lib.rs` 统一处理命令和状态，catalog.rs 读取数据，options.rs 生成候选，clinical.rs 管理诊疗、手术和离院，shift.rs 推进时间、分床和计分。frontend 复用网页的页面模板、CSS、音效和交互，通过 Tauri 调用 Rust。发行包不加载原网页引擎。游戏在应用数据目录 com.antares.clinic-in-session 下写入 demo-v1.json，独立于网页存档。更换病例顺序会改变存档中的病例索引，因此更换病例库前应备份旧存档。

移植中保留现有玩法，并处理了几个边界情况。病历开头写明年龄时沿用该年龄，其余按区间随机。重名患者追加序号以区分通知。加班时若分床后仍没有可操作的在诊患者，按正常交班结算剩余手术，避免无法推进时钟。

### 扩展病例的用药复核

新增病例中有 23 份在转介之外支持药物方案复核。正确诊断并完成查体和知情人访谈后，可以打开药房单选方案，避免将互为替代的药物当作联合方案。等效方案与主选同分，次选治疗项扣 10 分，命中任一档均可获得一次有效用药奖励。具体配置见[逐例复核清单](docs/medication-expansion.md)。

### 知情人访谈和留观复评

病例库保留 108 个原有病例及其存档索引，并追加 112 份原创虚构题材，共 220 份。详见[病例目录](docs/psychiatry-case-catalog.md)与[扩库说明](docs/psychiatry-case-expansion.md)。49 份资料稀疏的旧病历共增加 130 条标为「虚构补充」的既往史、个人史或查体观察。35 份有明确旧检查记录的病例在交班复盘中显示原文摘录，避免把待查项目或推测当作本次检查结果。

- 原有 51 份和新增 112 份病例中，可从患者叙述栏进行一次知情人访谈。访谈按基础 5 分钟计时，内容进入完整病历，受专注和洞察影响。
- 「成绩差不合群拒学」保留原有治疗方案。完成访谈并正确诊断后，也可选择评估转介，基础耗时 10 分钟。匹配的方案取得治疗项 45 分，按评分获得好转收益，不另发有效用药奖励。选错记一次治疗错误，可以重选。
- 「夜间意识混乱」在首诊好转、诊断确认、收治入院、完成访谈及电解质面板和血糖回报后可提交一次复评。选对增加 10 点当班基础分。正常交班时，尚未复评的稳定住院患者可随「下一班」交接一次，占用一个开局名额。提前离岗、重试和新开局不会继承。黄春风继续使用原有的留观处置规则。

以上内容只用于虚构游戏情境，未经临床审核。

## 源码运行与打包

使用稳定版 Rust 和系统 WebView。从本目录运行 `cargo run --manifest-path src-tauri/Cargo.toml --locked --release`。Linux 需要 GTK 3、WebKitGTK 4.1 和对应开发文件，播放音频需要 GStreamer 的音频插件。Arch Linux 的包包括 gtk3、webkit2gtk-4.1、gst-plugins-good。打包 AppImage 还需要 patchelf，Arch 可将 GSTREAMER_HELPERS_DIR 指向包含 gst-plugin-scanner 的目录。Windows 10 和更新版本使用 MSVC、Windows SDK 和 WebView2，macOS 使用 Xcode 命令行工具与系统 WebKit。

发行工具使用 Node.js 22 和 npm，先执行 `npm ci`，再在对应系统运行下表命令（本地仅编译原生可执行文件可运行 `npm run build`）。所有构建产物会自动统一收集到项目根目录的 `release/`，按 `clinic-in-session-<版本>-<平台>-<架构>.<扩展名>` 命名（Linux/macOS 原生二进制自动补 `.bin`，Windows 为 `.exe`，安装包保留 `.AppImage` / `.deb` / `-setup.exe` / `.dmg`），并自动刷新 `release/SHA256SUMS`。仅配置本地构建，不会上传或发布。

| 系统 | 构建命令 | 格式 |
| --- | --- | --- |
| Linux | `npm run release:linux` | AppImage、Deb |
| Windows 10+ | `npm run release:windows` | NSIS 安装程序 |
| macOS | `rustup target add aarch64-apple-darwin x86_64-apple-darwin` 后执行 `npm run release:mac` | 通用 App、DMG |

未配置发行签名或 macOS 公证。Windows 和 macOS 尚未实机构建验证。

## 测试

```bash
cargo test --manifest-path src-tauri/Cargo.toml --locked --no-default-features
cargo fmt --manifest-path src-tauri/Cargo.toml --check
cargo clippy --manifest-path src-tauri/Cargo.toml --locked --no-default-features --all-targets -- -D warnings
npm ci
npx playwright install chromium
npm run test:ui
```

UI 测试用 `src-tauri/examples/test_bridge.rs` 通过标准输入输出连接相同 Rust 游戏引擎，无需 HTTP 服务。可设置 CHROMIUM 指向已有的 Chromium 可执行文件，SHOTS 指向测试截图目录。桌面 IPC 和文件存档还需在原生环境中验证。
