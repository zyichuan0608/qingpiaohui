# 轻票汇（QingPiaoHui）V1.1 · 纯本地离线电子发票混合报销台账

> **纯本地离线处理 · 断网可用 · 票据文件仅留本机，不上传任何远端服务器**  
> 本项目基于 **GNU AGPL-3.0** 协议开源，所有核心功能面向个人与团队免费无限制开放（无份数上限、无激活弹窗）。

---

## 核心特性（V1.1 全能识图版）

- **原生一键桌面启动器（Windows）**：编译自带 `轻票汇.exe`（仅 ~37 KB，托盘守护 + Edge/Chrome 独立应用窗口打开），告别黑框批处理；同步提供备用 `.bat` 与 macOS `.command` 一键启动脚本。
- **PDF 扫描件 + 发票照片本机离线 OCR**：Windows 下直接调用系统自带简体中文离线 OCR 引擎（`Windows.Media.Ocr`），支持扫描版 PDF、JPG / PNG / WEBP / BMP 发票照片自动识别，并支持将图片发票直接拼进 A4 打印版。
- **财政医疗 / 非税电子票据与多页自动拆票**：兼容医疗门诊/非税电子票据的 `票据号码`、`收款单位` 与中文大写金额交叉校对防噪点；多页合集扫描 PDF 自动按页拆成独立明细。
- **重复旧票置顶朱红印章拦截**：混入同号旧发票或重复下载副本时，自动置顶展示并标红提示，支持一键剔除防止财务退单。
- **滴滴电子发票 + 行程单自动配对拼同页**：按金额与日期自动配成对，上下拼进同一张 A4 纸（带裁剪虚线，保留清晰二维码），另支持 A4 2 合 1 / 4 合 1 拼版与点阵实时校样预览。
- **智能凑票 + 一键导出全套报销件**：输入本月报销限额快速算出贴合度最高的票据组合并一键同步勾选；支持导出含人民币大写的双表《报销明细汇总表.xlsx》、《A4合并打印版.pdf》以及按 `日期_分类_金额_销售方` 规范重命名的原件 ZIP；表内全字段支持双击微调。

---

## 快速上手（无需编程环境）

1. **国内高速下载（Gitee 码云镜像，推荐国内用户）**：前往 **[Gitee Releases](https://gitee.com/zyichuan/qingpiaohui/releases/tag/v1.1.0)** 直接下载 **`qingpiaohui-v1.1.0-win-mac-offline.zip`**。
2. **GitHub 官方发行版**：前往本仓库右侧 **[Releases](https://github.com/zyichuan0608/qingpiaohui/releases)**，点开最新版本（`v1.1.0`）页面最底部的 **Assets** 下载完整离线压缩包 **`qingpiaohui-v1.1.0-win-mac-offline.zip`**。
3. **完整解压**压缩包到本地文件夹（不要直接在压缩包预览窗内双击）。
4. **Windows**：直接双击 **`轻票汇.exe`**（若首次遇到系统 SmartScreen 蓝屏安全提醒，点击「更多信息 → 仍要运行」；若公司电脑策略拦截 `.exe`，可直接双击透明脚本 `双击打开轻票汇_备用.bat`）。
5. **macOS**：双击 **`双击打开轻票汇_Mac.command`**（需系统自带或已安装 Python 3；本地离线图片 OCR 当前主要适配 Windows 10/11）。

---

## 问题反馈与交流

- **问题提交与功能建议**：欢迎在本仓库 **[Issues](https://github.com/zyichuan0608/qingpiaohui/issues)** 提交使用问题或特定票据版式适配需求（提交样本前请务必对税号、姓名、行程起止点打码脱敏）。
- **联系与反馈邮箱**：`zyichuan0608@gmail.com`（若仅需获取使用与下载指引，可在邮件标题中包含「轻票汇」获取自动回复说明）。

---

## 开发者本地构建与测试

环境要求：Node.js 20+、`pnpm`（若需重编 Windows 启动器需 Windows 内置 .NET Framework 4.x `csc.exe`）。

```bash
pnpm install
pnpm test
pnpm typecheck
pnpm build
pnpm package:offline
```

构建完成后，离线发行目录与交付压缩包位于 `release/轻票汇_V1.1_全能识图开源版.zip`。

---

## 目录结构

```text
qingpiaohui/
├── public/                 # PWA manifest 与 Service Worker
├── scripts/
│   ├── launcher/           # Windows 原生启动器 Launcher.cs、本地 HTTP 与离线 OCR 脚本
│   └── package_offline.mjs # 一键编译启动器与打包离线发行 ZIP
├── src/
│   ├── core/               # 纯前端 PDF/XML 解析、OCR 桥接、查重、滴滴配对、A4 拼版、凑票与导出
│   ├── license/            # 开源全功能授权配置（无付费限制）
│   └── ui/                 # 温润纸质账本风格界面组件
└── tests/                  # 核心算法与边界用例单元测试
```

---

## 开源协议与免责声明

- **开源协议**：本项目采用 **[GNU Affero General Public License v3.0 (AGPL-3.0)](./LICENSE)**。
  - 允许个人和组织免费使用、学习与修改；
  - 任何对本项目的修改、再分发或部署为网络服务（SaaS/在线网页）均**必须**在相同 AGPL-3.0 协议下公开全部源码，并保留原作者署名与开源声明，禁止闭源打包转售。
- **财务与税务免责声明**：本工具仅提供本机电子票据文本提取、查重提示与打印排版辅助，不替代企业财务审核、官方发票真伪查验及税务申报，最终报销与入账结果请以贵司财务制度及税务官方核验为准。
