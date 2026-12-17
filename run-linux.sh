#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")"
# 直接解压运行，兼容没有 FUSE 挂载权限的桌面。发行包之外也可启动本地 Cargo 构建。
app=./release/doctor-demo-0.1.2-x86_64.AppImage
if [[ -x "$app" ]]; then
    export APPIMAGE_EXTRACT_AND_RUN=1
    exec "$app"
fi
exec ./target/release/doctor-demo
