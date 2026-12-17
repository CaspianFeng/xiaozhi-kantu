# 更新日志 (Changelog)

本项目遵循 [语义化版本 (Semantic Versioning)](https://semver.org/lang/zh-CN/) 规范。

---

## [v1.1.0] - 2026-12-17

### ✨ 新增功能
- **资源管理器缩略图范围大幅扩展至 29 种格式**：
  - 设计 / 矢量 / 文档：`PSD`、`PSB`、`AI`、`EPS`、`PDF`、`SVG`、`SVGZ`
  - 现代网页 / 手机：`WebP`、`AVIF`、`HEIC`、`HEIF`、`JFIF`、`JPE`、`JXL`
  - 位图 / 印刷 / 图标：`TIF`、`TIFF`、`TGA`、`ICO`、`CUR`、`BMP`
  - 主流相机 RAW：`CR2`、`CR3`、`NEF`、`ARW`、`DNG`、`ORF`、`RW2`、`RAF`、`PEF`（内置 C# 进程内高速提取嵌入式 JPEG 预览，毫秒级出图）
- **一键关联文件缩略图**：在底部「工具」菜单与「偏好设置 → 系统集成」中均提供**一键关联全部 29 种格式缩略图**入口，明确**仅接管缩略图、绝不改动 Photoshop / Illustrator / Acrobat 等默认打开软件**。
- **版本号规范化**：主程序、偏好设置界面、COM 缩略图扩展 DLL 与安装包统一升级至 `v1.1.0`。

### 🐛 问题修复
- 修复 Windows 10/11 下默认打开软件（`UserChoice` 如 `Photoshop.Image.*`、`Adobe.Illustrator.*`、`AcroExch.*`、`MSEdgePDF`）覆盖扩展名缩略图导致不出图的问题。
- 修复 COM 缩略图扩展 `DisableProcessIsolation = 0` 在 AppContainer 沙箱下无法加载 .NET 与 Node 解码器的问题。
- 升级缩略图辅助渲染脚本 `render-thumb.cjs` 优先使用 `ag-psd` 解析 PSD/PSB，兼容最新 Photoshop CC / CMYK / 16-bit 文件。

---

## [v1.0.2] - 2026-12-17

### ✨ 优化与修复
- **彻底修复缩放模糊问题**：移除容器 `willChange: 'transform'` 与 CSS `scale()` GPU 贴图拉伸，改为按实际显示尺寸高精度重采样，并按 `devicePixelRatio` 对齐物理像素网格，高分屏（125%/150%/200%）文字与 SVG 矢量图显著更锐利。
- **PDF / AI 放大自动高清矢量重绘**：放大 PDF/AI 停稳 220ms 后自动按当前缩放倍率（最高 6x / 6144px）后台无感高清重绘，不打断当前浏览位置。

---

## [v1.0.1] - 2026-12-16

### ✨ 新增功能
- **PSD 实时分层查看全面升级**：接入 `ag-psd` 作为主解析引擎，支持真实 Photoshop CC 多图层、嵌套图层组与中文图层名；打开分层 PSD 自动展开图层面板，新增顶部「查看图层」悬浮胶囊、**点击图层名一键独显 (Solo)**、「全显/重置」及**单层导出透明 PNG**。

### 🔒 安全、性能与全量审计修复
- **API Key 本地加密**：使用 Windows DPAPI (`safeStorage`) 加密存储所有 AI API Key，渲染进程仅接收脱敏掩码值。
- **安全加固**：限制 `kantu-media://` 协议访问范围；拦截 `fs:rename` 路径穿越与 `fs:open-external` 直接执行可执行文件；修复壁纸设置命令注入风险。
- **标注编辑器内存暴降**：矢量标注快照改为零拷贝共享底图，彻底消除大图多步撤销/重做内存暴涨；同步提交编辑中文本框防漏字；马赛克画笔支持插值与防黑边；覆盖原图前弹出确认提示。
- **性能与交互修复**：修复快速切图竞态、幻灯片重叠调度、旋转后吸管取色坐标偏差、鸟瞰图比例对齐、PDF 渲染改用 Blob URL 降内存；文档漂白/抠图滑块预览降采样至 1100px 保持 60fps 流畅；拼图缓存已解码图片；批量转换/加水印增加同名去重与防覆盖保护。

---

## [v1.0.0] - 2026-12-15

### 🎉 首个完整版本发布
- **全格式看图**：支持 JPG/PNG/WebP/GIF/BMP/ICO/AVIF/TGA/HEIC/SVG/PSD/AI/TIFF/PDF，2345 看图王式滚轮与方向键交互，Apple macOS HIG / Liquid Glass 极简无广告界面。
- **微信风格矢量标注编辑**：画框、椭圆、箭头、序号 `①②③`、画笔、荧光笔、文字、裁剪、马赛克。
- **实用图像工具箱**：一键文字/Logo 水印（支持批量）、格式转换与按目标 KB 二分压缩、文档漂白与离线抠图（换底/提红章签名）、拼长图/九宫格、PDF 合并与批量导图、双图对比、GIF 逐帧拆帧、吸管取色器。
- **四引擎 OCR 与 AI 助手**：PDF 原生文字直取 + 离线 PaddleOCR (PP-OCRv4) + Windows OCR + AI 视觉识字；接入 DeepSeek / OpenAI / Gemini，支持一键原位图片翻译、AI 修图、隐私打码、发票表格转 Excel、文件夹语义搜图与批量重命名。
- **Windows 系统集成**：资源管理器原生缩略图扩展与右键快捷菜单。
