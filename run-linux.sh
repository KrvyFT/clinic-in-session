#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")"

# 开发时优先使用最新构建的原生可执行文件，不被较旧发行包覆盖。
force_appimage=false
if [[ ${1-} == --appimage ]]; then
    force_appimage=true
    shift
fi

if ! $force_appimage; then
    for native in ./src-tauri/target/release/clinic-in-session ./release/clinic-in-session-*-linux-*.bin; do
        if [[ -x "$native" ]]; then
            exec "$native" "$@"
        fi
    done
fi

# 发行包免 FUSE 挂载。
for app in ./release/clinic-in-session-*-linux-*.AppImage \
           "./release/Clinic in Session_0.1.2_amd64.AppImage"; do
    if [[ -x "$app" ]]; then
        export APPIMAGE_EXTRACT_AND_RUN=1
        exec "$app" "$@"
    fi
done

printf '%s\n' '未找到可运行的《接诊中》。请先运行 npm run build 或 npm run release:linux。' >&2
exit 1
