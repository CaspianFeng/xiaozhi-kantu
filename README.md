<div align="center">
  <img src="assets/app-icon.png" alt="小智看图 Logo" width="96" height="96" />
  <h1>小智看图 (XiaoZhi Image Viewer)</h1>
  <p><strong>极简、无广告的 Windows 全格式看图、设计源文件分层预览、微信风格标注与 AI 图像处理桌面软件</strong></p>
  <p>
    <img src="https://img.shields.io/badge/Version-v1.1.0-0A84FF?style=flat-square" alt="Version" />
    <img src="https://img.shields.io/badge/Platform-Windows%2010%2F11%20x64-0A84FF?style=flat-square" alt="Platform" />
    <img src="https://img.shields.io/badge/Electron-33-47848F?style=flat-square" alt="Electron" />
    <img src="https://img.shields.io/badge/React-18%20%2B%20TypeScript-61DAFB?style=flat-square" alt="React" />
    <img src="https://img.shields.io/badge/License-MIT-30D158?style=flat-square" alt="License" />
  </p>
</div>

---

## 一、功能速览

- **全格式极速秒开**：支持 JPG / PNG / WebP / GIF / BMP / ICO / AVIF / TGA / HEIC / SVG，以及 **PSD / PSB、AI、PDF、TIFF** 等设计与印刷源文件；**PSD 支持实时分层开关、独显和单层导出 PNG**，**PDF 支持原生文字划选复制**。
- **2345 交互习惯 + 无模糊高清缩放**：滚轮以鼠标指针为中心高清缩放（物理像素对齐，PDF 放大自动高清矢量重绘）、方向键切图、鸟瞰图导航、双图对比、GIF 逐帧拆帧、像素吸管取色。
- **微信风格矢量标注编辑**：画框、椭圆、箭头、自动序号 `①②③`、画笔、荧光笔、行内文字、裁剪，以及涂抹/框选像素与高斯模糊马赛克。
- **实用图像工具箱**：一键加文字/Logo 防盗水印（支持批量）、单张/批量格式转换与**按目标 KB 精准压缩**、文档漂白与离线抠图（证件照换底/提红章签名）、拼长图与九宫格、PDF 合并与批量导图。
- **四引擎文字提取（OCR）与 AI 助手**：内置 **PDF 原生提取 + 离线 PaddleOCR (PP-OCRv4) + Windows OCR + AI 视觉识字**；支持接入 **DeepSeek / OpenAI / Gemini / 兼容接口**，提供**一键原位图片翻译**、AI 修图去水印、隐私自动打码、发票表格转 Excel、文件夹语义搜图与智能批量重命名。
- **Windows 深度集成（一键关联 29 种格式缩略图）**：支持在底部「工具」菜单或「偏好设置」中**一键关联 29 种格式资源管理器缩略图**（PSD / PSB / AI / EPS / PDF / SVG / SVGZ / WebP / AVIF / HEIC / TIFF / TGA / ICO / 相机 RAW 等），**绝不改动 Photoshop / Illustrator / Acrobat 等默认打开软件**，并提供右键快捷菜单。

---

## 二、详细功能介绍

### 1. 全格式看图与 PSD 实时分层查看

- **广泛格式兼容**：覆盖常见位图、苹果 HEIC/HEIF 照片、无损 SVG 矢量图、多页 TIFF、GIF/WebP 动图，以及专业设计源稿 PSD/PSB、AI、PDF。
- **PSD 实时分层检查器**：内置 `ag-psd` 解析引擎，打开多层 PSD 时自动展开右侧图层面板，支持：
  - 点击小眼睛图标实时开关任意图层；
  - 点击图层名一键**独显单层 (Solo)**，再次点击恢复全显；
  - 点击图层右侧下载按钮，将单个图层导出为**透明背景 PNG**。
- **高清无模糊缩放**：采用真实显示尺寸重采样与物理像素网格对齐，避免高分屏（125%/150%/200%）缩放发虚；放大 PDF/AI 时后台自动按当前倍率进行高分辨率矢量重绘。
- **浏览增强**：支持深色/浅色主题、暗黑/明亮/棋盘格画布背景、鸟瞰图导航、GIF 逐帧控制与拆帧、像素吸管取色（`P`）、双图分屏/滑块对比、相机 EXIF 信息查看。

![主界面与 PSD 实时分层查看](docs/screenshots/01-main-psd-layers.png)

---

### 2. 微信风格矢量标注编辑（`Ctrl + E`）

参照微信截图编辑器的顺手交互设计，所有矢量标注支持随时选中、拖动、改色与删除：

- **丰富标注工具**：选择/移动、矩形画框、椭圆、微信风格箭头、自动递增步骤序号 `①②③`、画笔、半透明荧光笔、行内文字（双击可二次编辑）、自由裁剪。
- **双模式马赛克**：支持**涂抹打码**与**框选打码**，可切换**像素格子**或**高斯模糊**样式并自由调节强度。
- **安全与高效**：支持 35 步撤销/重做（零拷贝底图快照，大图编辑不爆内存）、一键复制到剪贴板、另存为或覆盖保存（覆盖原图前弹出确认提醒）。

![微信风格矢量标注编辑](docs/screenshots/02-wechat-editor.png)

---

### 3. 一键添加防盗水印（`W`）

- **文字 & 图片 Logo 双模式**：支持自定义文字内容、颜色、加粗、防背景融合阴影，或导入本地透明 PNG/SVG 作为 Logo 水印。
- **5 款常用预设**：内置「证件防盗用」「版权保护」「内部保密」「样稿预览」「摄影右下署名」，点击即套用。
- **满屏平铺 & 九宫格定位**：支持全屏防盗平铺（可调水平密度、垂直行距、旋转角度与透明度）以及九宫格单点定位，支持对当前目录所有图片**一键批量加水印**。

![一键添加水印](docs/screenshots/03-watermark.png)

---

### 4. 格式转换、改分辨率与按目标 KB 精准压缩

- **8 种目标格式互转**：支持导出为 **PNG、JPG、WebP、AVIF、TIFF、BMP、ICO、PDF**，支持单张处理或整文件夹批量转换（内置重名自动去重与防覆盖保护）。
- **专业分辨率与元数据控制**：支持指定像素（含 4K / 2K / 1080P / 微信表情预设、锁定宽高比）、按百分比缩放、切换重采样算法（Lanczos3 / Bicubic / Nearest）、设置印刷 DPI、清除 EXIF/GPS 隐私元数据。
- **按目标体积精准压缩**：针对网申、证件照、报销单据等限制文件大小的场景，输入目标上限（如 `≤ 100 KB`、`≤ 500 KB`），自动二分搜索最高画质精准压缩达标。

![格式转换与按目标大小压缩](docs/screenshots/04-convert-compress.png)

---

### 5. 四引擎高精度文字提取（`Ctrl + T`）

- **PDF 原生文字无损直取**：直接读取 PDF 嵌入式文字层，100% 精准，支持提取当前页或一键提取整份 PDF 全部页面（扫描型 PDF 自动回退 OCR）；主界面看 PDF 时也可直接鼠标划选复制文字。
- **离线 PaddleOCR (PP-OCRv4)**：内置本地高精度中英文识别模型，无需联网、保护隐私，自动标注识别行框。
- **Windows 系统极速 OCR**：支持自动高清锐化、文档高对比、暗色截图反相等预处理模式。
- **AI 视觉识字**：复杂排版或手写内容可一键切换视觉大模型提取。
- 支持**鼠标在图上画框局部放大识别**、一键复制及导出为 TXT 文件。

![文字提取 OCR](docs/screenshots/05-ocr.png)

---

### 6. AI 助手与一键原位图片翻译（`T`）

支持自由接入 **DeepSeek、OpenAI、Google Gemini** 及各类 OpenAI 兼容接口（OneAPI / 硅基流动 / 通义千问等）或本地 Stable Diffusion WebUI，API Key 使用 Windows DPAPI 本地加密保存。

- **一键原位图片翻译**：底部工具栏外部直达，结合本地 PaddleOCR 文字定位与大模型翻译，自动采样周围背景色擦除原文并在原位回填译文，支持逐条手动微调，**纯文本模型（如 DeepSeek）即可直接翻译海报与说明书**。
- **AI 修图与局部重绘**：内置老照片修复、高清超分、去摩尔纹、去水印杂物、换背景、动漫化、电商纯白底等模板，支持涂抹局部蒙版重绘与前后滑块对比。
- **隐私自动打码**：自动识别截图/证件中的手机号、身份证号、姓名、地址等敏感信息并一键打码。
- **发票 / 表格转 Excel & 代码提取**：将图片中的表格、发票或代码结构化导出为 CSV / Markdown。
- **文件夹语义搜图与智能批量整理**：建立本地图文索引，支持自然语言搜图与按内容批量重命名/子目录归类（预览确认后执行，支持一键撤销）。

![AI 助手与一键原位图片翻译](docs/screenshots/06-ai-translate.png)

---

### 7. 图像工具箱 & Windows 系统深度集成

- **文档漂白与离线抠图**：彩色文档漂白（去纸张底灰同时保留红章蓝字）、黑白扫描件增强；100% 离线去除纯色背景（一键换纯白/证件蓝/证件红底）、一键提取透明电子红章与手写电子签名。
- **拼图与 PDF 工具**：纵向无缝拼长图、横向拼接、2×N 双列网格、3×3 九宫格；多张图片一键合并为 PDF（A4 竖版 / 横版 / 原图尺寸）以及 PDF 指定页码批量导图。
- **Windows 资源管理器集成**：在底部「工具」菜单或「偏好设置 → 系统集成」中可一键启用：
  - **一键关联 29 种格式原生缩略图扩展 (`IThumbnailProvider`)**：覆盖 PSD / PSB / AI / EPS / PDF / SVG / SVGZ、WebP / AVIF / HEIC / JFIF / JXL、TIFF / TGA / ICO / CUR / BMP 以及主流相机 RAW（CR2 / CR3 / NEF / ARW / DNG / ORF / RW2 / RAF / PEF），**仅接管缩略图显示，不改动 Photoshop / AI / Acrobat 等默认打开软件**；
  - **右键快捷菜单**：右键任意图片或设计源稿即可直达格式转换、添加水印、文字提取。

![偏好设置与 Windows 系统集成](docs/screenshots/07-settings.png)

---

## 三、常用快捷键

| 快捷键 | 功能说明 | 快捷键 | 功能说明 |
| :--- | :--- | :--- | :--- |
| `←` / `→` | 上一张 / 下一张图片 | `Ctrl + E` | 进入微信风格矢量标注编辑 |
| `PageUp` / `PageDown` | 多页 PDF / TIFF 翻页 | `W` | 一键添加文字 / Logo 水印 |
| 滚轮 / `+` / `-` | 以指针为中心缩放 | `T` | 一键原位图片翻译 |
| 双击图片 / `1` / `0` | 1:1 原尺寸 ↔ 适应窗口 | `Ctrl + T` | 提取文字 (OCR / PDF 直取) |
| `R` / `L` | 向右 / 向左旋转 90° | `P` | 像素放大镜吸管取色器 |
| `H` / `V` | 水平翻转 / 垂直翻转 | `I` | 展开 / 收起属性与 PSD 图层 |
| `Space` | 开始 / 暂停幻灯片播放 | `F11` / `Enter` | 切换全屏浏览 |
| `Ctrl + C` | 复制当前图片或选中文字 | `F2` / `Delete` | 重命名 / 移至回收站 |

---

## 四、本地开发与打包

### 环境要求
- Windows 10 / 11 (x64)
- Node.js 20+ & pnpm 9+

### 启动与构建

```bash
# 1. 安装依赖
pnpm install

# 2. 开发模式运行
pnpm run start:dev

# 3. 生产构建（前端 + Electron 主进程）
pnpm run build

# 4. 打包 Windows 安装版 (.exe) 或绿色便携版
pnpm run dist:installer
pnpm run dist:portable
```

---

## 五、更新日志

完整迭代记录请查看 [CHANGELOG.md](CHANGELOG.md)：

- **v1.1.0 (2026-12-17)**：资源管理器缩略图范围扩展至 **29 种格式**（新增 EPS / SVGZ / JXL / ICO / CUR / BMP 及 9 种相机 RAW 毫秒级预览）；新增底部工具栏与设置页「一键关联文件缩略图」；修复与 Photoshop / AI / Acrobat / Edge 默认打开方式共存及进程隔离问题；规范语义化版本号。
- **v1.0.2 (2026-12-17)**：彻底修复缩放发虚问题（真实尺寸高精度重采样 + 物理像素对齐）；新增 PDF/AI 放大后自动高清矢量重绘。
- **v1.0.1 (2026-12-16)**：接入 `ag-psd` 全面升级 PSD 实时分层查看（独显 / 开关 / 单层导出 PNG）；API Key Windows DPAPI 本地加密；标注编辑器零拷贝防爆内存及全量安全/性能审计修复。
- **v1.0.0 (2026-12-15)**：首个开源版本发布（全格式看图、微信风格标注、水印、格式转换与按 KB 压缩、离线 PaddleOCR + PDF 原生直取、AI 原位翻译与修图、Windows 系统集成）。

---

## 六、开源协议

本项目基于 [MIT License](LICENSE) 开源，欢迎 Star、Fork 与提交 Pull Request。
