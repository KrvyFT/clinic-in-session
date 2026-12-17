# 值班医生模拟器 · 精神科试玩版 0.1.1

这是独立的 Rust / Tauri 2 桌面项目，离线运行。病例仅用于游戏。

## 在这台 Linux 电脑上试玩

在本目录执行 `./run-linux.sh`。它优先使用 release 中的 x86_64 AppImage，开启解压运行，避免依赖 FUSE 挂载权限。也可单独复制 AppImage，给它执行权限，用下面的命令运行。

```bash
APPIMAGE_EXTRACT_AND_RUN=1 ./doctor-demo-0.1.1-x86_64.AppImage
```

本机产物放在 release，校验命令为 `cd release && sha256sum -c SHA256SUMS`。发行文件、构建缓存和测试截图不随 Git 提交。当前包在 Arch Linux 上构建，较老的发行版可能需要以本机系统库重新构建。Deb 依赖 GTK 3 和 WebKitGTK 4.1。

## 游戏范围

闯关模式支持简单或普通，精神科共八班。白班 08:00–17:00，夜班 17:00–次日 08:00。无尽、困难、地狱及其他科室在界面和 Rust 入口都受限。其他科室仍可作为会诊对象。提前离岗只结算，不解锁下一班。离开时选“保存并返回主菜单”可继续。

简单难度不生成危重病例，患者也不会转为危重。普通难度在开班时有 15% 的概率允许危重事件，具体是否出现取决于抽到的病例和后续诊疗。同一时间最多一名在场危重患者，包括候诊、术中和稳定后未离院者。第八班不再强制生成危重患者。旧版进行中的存档载入后，本班不再触发危重，下一班开始正常抽取。

诊断后打开用药弹窗。当前诊断常用药来自病历中同一诊断的药品合集，其他精神科用药显示 146 种精神科药品中其余的药物。补充药品只有在属于该诊断常用药时才列出。支持药名、商品名、拼音和首字母搜索，切换搜索词会保留勾选，可点“只看已选”复核。评分仍按患者本人的用药和仪器需求判定。

病例、药品和检查源自 `/home/krvy/Documents/data/` 三份 JSON，快照在 database 目录，构建时嵌入，发行后不依赖原始路径。107 例中有 381 条检查结果。19 项检查加上病例独有的 8 项，共 27 项。检查 ID 只在当前病例 exams 中匹配，未命中显示“未见异常”，命中保留原文。精神状态评估也适用。146 种药品之外，从原项目目录补入病例引用的 25 种药物，单独列在补充药品.json。仪器、术式、科室和缩写取自原项目 js/data/catalogs.js。

Rust 引擎由 src/lib.rs 统一处理命令和状态，catalog.rs 读取数据，options.rs 生成候选，clinical.rs 管理诊疗、手术和离院，shift.rs 推进时间、分床和计分。frontend 复用网页的页面模板、CSS、音效和交互，通过 Tauri 调用 Rust。发行包不加载原网页引擎。游戏在应用数据目录 com.krvy.doctor-demo 下写入 demo-v1.json，独立于网页存档。更换病例顺序会改变存档中的病例索引，因此更换病例库前应备份旧存档。

移植中保留现有玩法，并处理了几个边界情况。病历开头写明年龄时沿用该年龄，其余按区间随机。重名患者追加序号以区分通知。加班时若分床后仍没有可操作的在诊患者，按正常交班结算剩余手术，避免无法推进时钟。

## 源码运行与打包

使用稳定版 Rust 和系统 WebView。从本目录运行 `cargo run --locked --release`。Linux 需要 GTK 3、WebKitGTK 4.1 和对应开发文件，播放音频需要 GStreamer 的音频插件。Arch Linux 的包包括 gtk3、webkit2gtk-4.1、gst-plugins-good。打包 AppImage 还需要 patchelf，Arch 可将 GSTREAMER_HELPERS_DIR 指向包含 gst-plugin-scanner 的目录。Windows 10 和更新版本使用 MSVC、Windows SDK 和 WebView2，macOS 使用 Xcode 命令行工具与系统 WebKit。

发行工具使用 Node.js 22 和 npm，先执行 `npm ci`，再在对应系统运行下表命令。生成物在 target 的 release/bundle 下，macOS 通用版位于 target/universal-apple-darwin/release/bundle。仅配置本地构建，不会上传或发布。

| 系统 | 构建命令 | 格式 |
| --- | --- | --- |
| Linux | `npm run release:linux` | AppImage、Deb |
| Windows 10+ | `npm run release:windows` | NSIS 安装程序 |
| macOS | `rustup target add aarch64-apple-darwin x86_64-apple-darwin` 后执行 `npm run release:mac` | 通用 App、DMG |

未配置发行签名或 macOS 公证。Windows 和 macOS 尚未实机构建验证。

## 测试

```bash
cargo test --locked --no-default-features
cargo fmt --check
cargo clippy --locked --no-default-features --all-targets -- -D warnings
npm ci
npx playwright install chromium
npm run test:ui
```

UI 测试用 examples/test_bridge.rs 通过标准输入输出连接相同 Rust 游戏引擎，无需 HTTP 服务。可设置 CHROMIUM 指向已有的 Chromium 可执行文件，SHOTS 指向测试截图目录。桌面 IPC 和文件存档还需在原生环境中验证。
