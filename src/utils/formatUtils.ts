export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let idx = 0;
  let val = bytes;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx++;
  }
  return `${val >= 100 || idx === 0 ? val.toFixed(0) : val.toFixed(2)} ${units[idx]}`;
}

export function formatDateTime(ms: number): string {
  if (!ms) return '-';
  try {
    return new Date(ms).toLocaleString('zh-CN', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    return '-';
  }
}

export function getFormatCategory(ext: string): string {
  const e = ext.toLowerCase();
  if (['.psd', '.psb'].includes(e)) return 'Photoshop 源文件';
  if (e === '.ai') return 'Illustrator 矢量源文件';
  if (e === '.pdf') return 'PDF 文档';
  if (e === '.svg') return 'SVG 矢量图';
  if (['.tif', '.tiff'].includes(e)) return 'TIFF 印刷/多页位图';
  if (['.heic', '.heif'].includes(e)) return 'HEIF 高效图像';
  if (e === '.gif') return 'GIF 动态图';
  if (e === '.webp' || e === '.avif') return '现代高压缩位图';
  return '位图图像';
}
