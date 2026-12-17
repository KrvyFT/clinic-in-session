#!/usr/bin/env node
// 将 Tauri / Cargo 构建产物统一收集到项目根目录 release/，规范命名并自动补全扩展名，同时刷新 SHA256SUMS。
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const releaseDir = path.join(root, 'release');
const tauriDir = path.join(root, 'src-tauri');
const targetDir = path.join(tauriDir, 'target');

const conf = JSON.parse(fs.readFileSync(path.join(tauriDir, 'tauri.conf.json'), 'utf8'));
const version = conf.version;
const appSlug = 'clinic-in-session';

const target = process.argv[2] || 'native';

function archLabel() {
    if (process.arch === 'x64') return process.platform === 'win32' ? 'x64' : 'x86_64';
    if (process.arch === 'arm64') return 'arm64';
    return process.arch;
}

function listFiles(dir, ext) {
    if (!fs.existsSync(dir)) return [];
    return fs.readdirSync(dir)
        .filter(name => name.toLowerCase().endsWith(ext.toLowerCase()))
        .map(name => path.join(dir, name))
        .filter(p => fs.statSync(p).isFile())
        .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
}

function ensureExt(filename, fallbackExt) {
    return filename.toLowerCase().endsWith(fallbackExt.toLowerCase()) ? filename : `${filename}${fallbackExt}`;
}

function removeMatching(regex) {
    if (!fs.existsSync(releaseDir)) return;
    for (const name of fs.readdirSync(releaseDir)) {
        if (regex.test(name)) {
            fs.rmSync(path.join(releaseDir, name), { recursive: true, force: true });
        }
    }
}

function copyArtifact(src, destName, executable = false) {
    fs.mkdirSync(releaseDir, { recursive: true });
    const dest = path.join(releaseDir, destName);
    fs.copyFileSync(src, dest);
    if (executable && process.platform !== 'win32') {
        fs.chmodSync(dest, 0o755);
    }
    console.log(`-> release/${destName}`);
}

function writeChecksums() {
    if (!fs.existsSync(releaseDir)) return;
    const files = fs.readdirSync(releaseDir)
        .filter(name => name !== 'SHA256SUMS' && fs.statSync(path.join(releaseDir, name)).isFile())
        .sort();
    const lines = files.map(name => {
        const hash = createHash('sha256').update(fs.readFileSync(path.join(releaseDir, name))).digest('hex');
        return `${hash}  ${name}`;
    });
    fs.writeFileSync(path.join(releaseDir, 'SHA256SUMS'), lines.length ? `${lines.join('\n')}\n` : '');
}

const copied = [];

if (target === 'linux') {
    const appimages = listFiles(path.join(targetDir, 'release', 'bundle', 'appimage'), '.AppImage');
    const debs = listFiles(path.join(targetDir, 'release', 'bundle', 'deb'), '.deb');
    if (appimages.length) {
        removeMatching(/\.(appimage)$/i);
        const name = `${appSlug}-${version}-linux-${archLabel()}.AppImage`;
        copyArtifact(appimages[0], name, true);
        copied.push(name);
    }
    if (debs.length) {
        removeMatching(/\.deb$/i);
        const debArch = process.arch === 'x64' ? 'amd64' : process.arch;
        const name = `${appSlug}-${version}-linux-${debArch}.deb`;
        copyArtifact(debs[0], name);
        copied.push(name);
    }
    // 同步原生二进制（自动加 .bin 扩展名）
    const bin = path.join(targetDir, 'release', appSlug);
    if (fs.existsSync(bin)) {
        removeMatching(new RegExp(`^${appSlug}-.*-linux-.*\\.bin$`));
        const name = ensureExt(`${appSlug}-${version}-linux-${archLabel()}`, '.bin');
        copyArtifact(bin, name, true);
        copied.push(name);
    }
} else if (target === 'windows') {
    const winReleaseDirs = [
        path.join(targetDir, 'x86_64-pc-windows-msvc', 'release'),
        path.join(targetDir, 'release'),
    ];
    const exes = winReleaseDirs.flatMap(d => listFiles(path.join(d, 'bundle', 'nsis'), '.exe'))
        .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
    if (exes.length) {
        removeMatching(/-windows-.*-setup\.exe$/i);
        const name = `${appSlug}-${version}-windows-x64-setup.exe`;
        copyArtifact(exes[0], name);
        copied.push(name);
    }
    const bin = winReleaseDirs.map(d => path.join(d, `${appSlug}.exe`)).find(p => fs.existsSync(p));
    if (bin) {
        removeMatching(new RegExp(`^${appSlug}-.*-windows-[^-]+\\.exe$`, 'i'));
        const name = `${appSlug}-${version}-windows-x64.exe`;
        copyArtifact(bin, name);
        copied.push(name);
    }
} else if (target === 'mac') {
    const universalDmg = listFiles(path.join(targetDir, 'universal-apple-darwin', 'release', 'bundle', 'dmg'), '.dmg');
    const localDmg = listFiles(path.join(targetDir, 'release', 'bundle', 'dmg'), '.dmg');
    const dmg = universalDmg[0] || localDmg[0];
    if (dmg) {
        removeMatching(/\.dmg$/i);
        const tag = universalDmg.length ? 'universal' : archLabel();
        const name = `${appSlug}-${version}-macos-${tag}.dmg`;
        copyArtifact(dmg, name);
        copied.push(name);
    }
} else if (target === 'native') {
    const isWin = process.platform === 'win32';
    const plat = isWin ? 'windows' : process.platform === 'darwin' ? 'macos' : 'linux';
    const src = path.join(targetDir, 'release', isWin ? `${appSlug}.exe` : appSlug);
    if (!fs.existsSync(src)) {
        console.error(`未找到构建产物：${path.relative(root, src)}`);
        process.exit(1);
    }
    const ext = isWin ? '.exe' : '.bin';
    removeMatching(new RegExp(`^${appSlug}-.*-${plat}-[^-]+\\${ext}$`, 'i'));
    const name = ensureExt(`${appSlug}-${version}-${plat}-${archLabel()}`, ext);
    copyArtifact(src, name, !isWin);
    copied.push(name);
} else {
    console.error(`未知目标：${target}（支持 native | linux | windows | mac）`);
    process.exit(1);
}

if (!copied.length) {
    console.error(`未在 ${path.relative(root, targetDir)} 找到 ${target} 对应的构建产物`);
    process.exit(1);
}

writeChecksums();
console.log(`已更新 release/SHA256SUMS（共复制 ${copied.length} 个文件）`);
