# Deutsch Study

面向德语初学者的零构建口语跟读、语音校准与德语区文化备考站。整合《studio 21》语音课程与《新编大学德语》（第一册 U1–5）核心对话、欧标 A1 朗读短文与 45 道高频自测题，支持手机与电脑端通过 Cloudflare D1 无感同步进度。

[![Live Site](https://img.shields.io/badge/Live-deutsch--study.pages.dev-9d1d20?style=flat-square)](https://deutsch-study.pages.dev)
[![Platform](https://img.shields.io/badge/Hosted%20on-Cloudflare%20Pages%20%2B%20D1-161513?style=flat-square)](https://pages.cloudflare.com)
[![Zero Build](https://img.shields.io/badge/Build-Zero%20Dependencies-166534?style=flat-square)](#架构与设计取舍)
[![License](https://img.shields.io/badge/License-MIT-767168?style=flat-square)](LICENSE)

**在线体验**：[https://deutsch-study.pages.dev](https://deutsch-study.pages.dev)  
**快速跳转**：[使用导读](#使用导读四步过关) · [仓库结构](#仓库结构导览) · [架构与设计取舍](#架构与设计取舍) · [自托管部署](#本地运行与自托管部署) · [致谢与许可](#致谢与许可)

---

## 为什么做这个项目

刚学德语准备口语与随堂测验时，资料往往散落在各处：教材 PDF 在电脑里，配套音频在文件夹里，单词发音要切词典，对话跟读没法变速，手机上刷了一半的题换回电脑又要重来。

`deutsch-study` 把这套入门备考流程收敛到一个打开即用的单页应用中——不依赖任何前端构建工具，把 513 份预校验的真实德语音频直接托管在边缘节点上，点哪句读哪句，电脑和手机随时续学。

---

## 使用导读（四步过关）

如果你第一次打开网站，建议按顶部导航栏从左到右推进，而不是一上来就刷题：

### 1. 语音校准（`语音`）
先把最容易被英语习惯带偏的拼读规则定型。顶部播放器直接挂载 4 轨 *Studio 21* 语音课程原声（字母、长短元音、复合元音、辅音），下方 30 个字母与 353 个配套词均可独立点读。
- 重点关注 5 个高频扣分点：`ei/ai` vs `ie`、词首 `st/sp`、`ch` 与 `-ig` 双音、词尾清化（`b/d/g`）、元音后静音 `h`。
- 配套《studio 21》第 18 页 32 组长短元音对比短语，适合考前做节奏热身。

### 2. 情景跟读（`对话`）
收录 Unit 1–5 六段核心校园与生活对话（问候、课堂拼写、食堂交友、大学作息、家庭聚会、餐厅点餐与结账）。
- 顶部支持 `0.75x / 0.85x / 1.0x / 1.15x` 变速，可先 `0.85x` 逐句点击跟读，再开启「遮罩德语」盲听复述。
- 支持浏览器麦克风录音回放，并调用 Web Speech API（`de-DE`）做实时德语识别自检。

### 3. 欧标 A1 朗读模拟（`A1 短文`）
提供 4 篇主题完整的仿真 A1 朗读短文，每句标有陈述句降调（`↘`）与一般疑问句升调（`↗`），文末列出本篇易错词与 IPA 音标。
- 考前可点「随机抽签」模拟现场抽题朗读，练熟后点「标记过关」记录状态。

### 4. 堂测与文化速查（`堂测` & `文化与速查`）
- **堂测**：45 道覆盖 DACHL 文化、发音铁律与 A1 语法的单选题，答错自动归入「错题」分类，也支持「随机 15 题」考前快测。
- **文化与速查**：按 DACHL 版图、国家符号与历史坐标、饮食与社交礼仪、语言机制与语音十条铁律分块整理，另提供 Markdown 版便携速查文档见 [`docs/study-guide.md`](docs/study-guide.md)。

---

## 仓库结构导览

```text
deutsch-study/
├── README.md                 # 当前导读文档
├── LICENSE                   # MIT 开源协议
├── wrangler.jsonc            # Cloudflare Pages 与 D1 绑定配置
├── schema.sql                # D1 云同步数据库建表 SQL
├── docs/
│   └── study-guide.md        # 德语语音十条铁律与文化速查手册（Markdown）
└── public/                   # Cloudflare Pages 直接发布目录（零构建）
    ├── index.html            # 完整单页应用（液态玻璃交互 + 景深视觉）
    ├── sync.js               # 客户端云同步模块（本地哈希鉴权 + 自动合并）
    ├── _worker.js            # Pages Advanced Mode 边缘同步接口（/api/sync）
    ├── _routes.json          # 仅将 /api/* 路由至 Worker，静态资源直出边缘缓存
    └── audio/                # 513 份预托管音频资产（共约 24.7 MB）
        ├── course/           # 4 轨 Studio 21 语音课程原声
        ├── words/            # 383 份字母与单词独立发音（真人母语词典音为主）
        ├── lines/            # 116 份对话与 A1 短文逐句切片音频
        ├── dlg_u1.mp3 ...    # Unit 1–5 完整对话音轨（6 轨）
        └── a1_p1.mp3 ...     # 欧标 A1 朗读短文完整音轨（4 轨）
```

---

## 架构与设计取舍

- **零构建单页前端**：整个应用不依赖 React/Vue 或打包链路，`public/index.html` 与 `public/sync.js` 可直接被浏览器解析。这样做的好处是二次修改成本极低——改完 HTML 就能立刻部署或离线打开。
- **三层预托管音频，彻底弃用浏览器 TTS**：不同设备的 `window.speechSynthesis` 德语音色差异极大且机械感强。本项目将全部 513 份 MP3 预先收敛到 `public/audio/`：
  1. 语音总览使用 4 轨课程原声 MP3；
  2. 字母与单词点读优先采用德语 Wiktionary / Wikimedia Commons 真人母语录音，缺失词条以高保真德语神经语音补齐；
  3. 对话与 A1 短文按男女角色分声部预合成，并切分出 116 条逐句片段。
- **隐私友好的多端云同步**：用户只需输入任意「昵称 + 4 位口令」，前端在本地计算 SHA-256 哈希后提交到 `/api/sync`，Cloudflare D1 仅保存哈希与进度 JSON，不采集邮箱、手机号或明文口令。多端同时学习时，服务端按字段做并集合并，避免较旧设备覆盖新进度。

---

## 本地运行与自托管部署

### 方式一：本地直接使用

克隆仓库后，在根目录启动任意静态文件服务器即可（直接双击 `public/index.html` 也可离线使用，但推荐通过本地 HTTP 服务运行以获得完整的录音与音频体验）：

```bash
git clone https://github.com/Estiado/deutsch-study.git
cd deutsch-study
python -m http.server -d public 8080
```

随后浏览器访问 `http://localhost:8080`。

### 方式二：部署到自己的 Cloudflare Pages + D1

如果你希望拥有独立的域名和专属云同步数据库，只需 4 步（需安装 Node.js 与 Wrangler CLI）：

```bash
# 1. 登录 Cloudflare 并创建 D1 数据库
npx wrangler login
npx wrangler d1 create deutsch-study-sync

# 2. 初始化云同步数据表
npx wrangler d1 execute deutsch-study-sync --remote --file=./schema.sql

# 3. 将第 1 步返回的 database_id 填入 wrangler.jsonc

# 4. 一键发布静态站点与边缘同步接口
npx wrangler pages deploy public --project-name=deutsch-study
```

部署完成后，在 Cloudflare Dashboard → Pages 项目 → **Settings → Bindings** 中确认 `SYNC_DB` 已绑定到 `deutsch-study-sync`，访问 `/api/health` 返回 `{"ok":true,"db":true}` 即表示云同步就绪。

---

## 致谢与许可

- 部分德语字母与单词真人发音源自 [Wiktionary (de.wiktionary.org)](https://de.wiktionary.org) 与 [Wikimedia Commons](https://commons.wikimedia.org)，遵循其原始 CC-BY-SA 许可协议。
- 网页字体经由开放字体镜像加载 Inter、Noto Sans SC、Newsreader 与 JetBrains Mono。
- 本仓库代码与文档基于 [MIT License](LICENSE) 开源。
