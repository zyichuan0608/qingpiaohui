import { spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';

const __dirname = dirname(fileURLToPath(import.meta.url));
const appDir = resolve(__dirname, '..');
const distDir = process.env.DIST_DIR ? resolve(appDir, process.env.DIST_DIR) : join(appDir, 'dist');
const releaseRoot = join(appDir, 'release');
const bundleName = process.env.BUNDLE_NAME || '轻票汇_V1.1_全能识图开源版';
const bundleDir = join(releaseRoot, bundleName);
const webSubDir = join(bundleDir, 'web');
const launcherSrcDir = join(__dirname, 'launcher');
const launcherOutDir = join(bundleDir, 'launcher');

if (!existsSync(distDir)) {
  throw new Error('dist/ not found. Run pnpm build first.');
}

rmSync(bundleDir, { recursive: true, force: true });
mkdirSync(webSubDir, { recursive: true });
mkdirSync(launcherOutDir, { recursive: true });
cpSync(distDir, webSubDir, { recursive: true });

// 1. Build native Windows launcher executable (轻票汇.exe) using built-in .NET csc.exe
const cscExe = 'C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe';
const iconPath = join(launcherSrcDir, 'app.ico');
const csPath = join(launcherSrcDir, 'Launcher.cs');
const exeOutPath = join(bundleDir, '轻票汇.exe');

if (!existsSync(cscExe)) {
  throw new Error(`Built-in .NET compiler not found at ${cscExe}`);
}
if (!existsSync(iconPath)) {
  throw new Error(`Icon not found at ${iconPath}. Run make_icon.py first.`);
}

const compileRes = spawnSync(
  cscExe,
  [
    '/nologo',
    '/target:winexe',
    '/optimize+',
    '/utf8output',
    `/win32icon:${iconPath}`,
    '/r:System.dll',
    '/r:System.Drawing.dll',
    '/r:System.Windows.Forms.dll',
    `/out:${exeOutPath}`,
    csPath,
  ],
  { encoding: 'utf-8' },
);

if (compileRes.status !== 0) {
  throw new Error(`csc.exe failed:\n${compileRes.stdout}\n${compileRes.stderr}`);
}

// 2. Write backup PowerShell local server & offline OCR script (UTF-8 with BOM for Windows PowerShell 5.1)
const psSource = readFileSync(join(launcherSrcDir, 'server.ps1'), 'utf-8');
const bomPrefixedPs = Buffer.concat([
  Buffer.from([0xef, 0xbb, 0xbf]),
  Buffer.from(psSource.replace(/\r?\n/g, '\r\n'), 'utf-8'),
]);
writeFileSync(join(launcherOutDir, 'server.ps1'), bomPrefixedPs);

const ocrSource = readFileSync(join(launcherSrcDir, 'ocr.ps1'), 'utf-8');
const bomPrefixedOcr = Buffer.concat([
  Buffer.from([0xef, 0xbb, 0xbf]),
  Buffer.from(ocrSource.replace(/\r?\n/g, '\r\n'), 'utf-8'),
]);
writeFileSync(join(launcherOutDir, 'ocr.ps1'), bomPrefixedOcr);

// 3. Clean pure-ASCII single-line .bat fallback
const winBat = `@echo off
chcp 65001 >nul
title QingPiaoHui Local Offline Server
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0launcher\\server.ps1"
if errorlevel 1 pause
`;
writeFileSync(join(bundleDir, '双击打开轻票汇_备用.bat'), winBat.replace(/\r?\n/g, '\r\n'), 'ascii');

// 4. macOS launcher
const macCmd = `#!/bin/bash
DIR="$(cd "$(dirname "$0")" && pwd)"
PORT=41789
echo "正在启动「轻票汇 V1.1」本地离线工作台（断网可用）..."
(sleep 1 && open "http://127.0.0.1:$PORT/") &
cd "$DIR/web" && python3 -m http.server "$PORT" --bind 127.0.0.1
`;
writeFileSync(join(bundleDir, '双击打开轻票汇_Mac.command'), macCmd, { encoding: 'utf-8', mode: 0o755 });

const readmeTxt = `==================================================
  轻票汇 V1.1 · 全能识图开源版（GNU AGPL-3.0）
==================================================

1. 启动方式（极简一键打开）：
   - Windows 用户：直接双击【轻票汇.exe】即可自动弹出独立工作台窗口，
     右下角托盘图标可随时重开窗口或退出本地服务。
   - 如果公司电脑策略拦截了 .exe，可双击【双击打开轻票汇_备用.bat】。
   - Mac 用户：双击【双击打开轻票汇_Mac.command】即可自动用浏览器打开
     （需系统自带或已安装 Python 3；图片离线 OCR 目前主要适配 Windows）。
   * 提示：请先将整个压缩包完整解压后再双击打开，不要在压缩包预览窗口内直接双击。

2. V1.1 开源版核心功能（全功能免费无限制）：
   - 纯本地混合解析：支持数电票 PDF / XML、普通电子发票、高铁客票、滴滴发票与行程单。
   - 本机离线 OCR 识图：Windows 下直连系统内置简体中文 OCR 引擎，支持纯图片扫描件 PDF、
     JPG / PNG / WEBP / BMP 发票照片及财政医疗/非税电子票据自动识图，支持多页扫描件自动拆票。
   - 重复旧票置顶红章拦截：查出的同号重复票自动置顶显示，一键剔除防财务退单。
   - 滴滴发票 + 行程单自动配对拼同页：支持 A4 2合1 / 4合1 / 滴滴同页拼版（带裁剪虚线）。
   - 智能凑票 + 导出：输入限额快速计算足额票据组合，一键导出含人民币大写的双表 Excel、
     A4 合并打印 PDF 与按规则重命名的原件 ZIP。
   - 全字段双击微调：销售方、票据号码、日期、金额及分类均支持表格内双击修改。

3. 开源协议与免责说明：
   - 本项目依据 GNU AGPL-3.0 协议开源：https://github.com/zyichuan0608/qingpiaohui
   - 允许个人与组织免费自用；任何修改、再分发或作为网络服务提供均须同等以 AGPL-3.0 开源并保留原作者署名。
   - 数据仅在当前本机处理，不上传远端服务器。
   - 本工具仅作本地报销整理与打印排版辅助，不替代企业财务审核、官方发票真伪查验及税务申报。
`;
writeFileSync(join(bundleDir, '使用说明_必看.txt'), readmeTxt.replace(/\r?\n/g, '\r\n'), 'utf-8');

function addDirToZip(zipFolder, currentPath) {
  for (const entry of readdirSync(currentPath)) {
    const full = join(currentPath, entry);
    if (statSync(full).isDirectory()) {
      addDirToZip(zipFolder.folder(entry), full);
    } else {
      zipFolder.file(entry, readFileSync(full));
    }
  }
}

const zip = new JSZip();
addDirToZip(zip.folder(bundleName), bundleDir);
const zipBytes = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
const zipOut = join(releaseRoot, `${bundleName}.zip`);
writeFileSync(zipOut, zipBytes);

console.log(`Native launcher built: ${exeOutPath}`);
console.log(`Offline release built: ${bundleDir}`);
console.log(`Offline zip built: ${zipOut} (${zipBytes.byteLength} bytes)`);
