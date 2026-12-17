using System;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Runtime.InteropServices.ComTypes;
using System.Security.Cryptography;
using System.Text;

[assembly: AssemblyTitle("XiaoZhiKantu Thumbnail Handler")]
[assembly: AssemblyDescription("Windows Explorer IThumbnailProvider for PSD, PSB, AI, EPS, PDF, SVG, SVGZ, WebP, HEIC, AVIF, TIFF, TGA, ICO, and Camera RAW")]
[assembly: AssemblyVersion("1.1.0.0")]
[assembly: ComVisible(true)]

namespace KantuPro.ShellExtension
{
    public enum WTS_ALPHATYPE
    {
        WTSAT_UNKNOWN = 0,
        WTSAT_RGB = 1,
        WTSAT_ARGB = 2
    }

    [ComImport]
    [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    [Guid("e357fccd-a995-4576-b01f-234630154e96")]
    public interface IThumbnailProvider
    {
        void GetThumbnail(uint cx, out IntPtr phbmp, out WTS_ALPHATYPE pdwAlpha);
    }

    [ComImport]
    [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    [Guid("b824b49d-22ac-4161-ac8a-9916e8fa3f7f")]
    public interface IInitializeWithStream
    {
        void Initialize(IStream pstream, uint grfMode);
    }

    [ComImport]
    [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    [Guid("b7d14566-0509-4cce-a71f-0a554233bd9b")]
    public interface IInitializeWithFile
    {
        void Initialize([MarshalAs(UnmanagedType.LPWStr)] string pszFilePath, uint grfMode);
    }

    [ComVisible(true)]
    [ClassInterface(ClassInterfaceType.None)]
    [Guid("A7E4C910-5B32-4F8A-9C1D-8E2F4A6B1024")]
    [ProgId("KantuPro.ThumbnailHandler")]
    public class KantuThumbnailProvider : IThumbnailProvider, IInitializeWithStream, IInitializeWithFile
    {
        private byte[] _streamBytes;
        private string _filePath;

        public void Initialize(IStream pstream, uint grfMode)
        {
            if (pstream == null) return;
            try
            {
                System.Runtime.InteropServices.ComTypes.STATSTG stat;
                pstream.Stat(out stat, 1); // STATFLAG_NONAME
                long size = stat.cbSize;
                // Cap stream read to 120MB for shell safety
                if (size <= 0 || size > 120L * 1024L * 1024L) return;

                byte[] buffer = new byte[size];
                int offset = 0;
                IntPtr bytesReadPtr = Marshal.AllocCoTaskMem(sizeof(int));
                try
                {
                    while (offset < buffer.Length)
                    {
                        int chunk = Math.Min(65536, buffer.Length - offset);
                        byte[] temp = new byte[chunk];
                        pstream.Read(temp, chunk, bytesReadPtr);
                        int read = Marshal.ReadInt32(bytesReadPtr);
                        if (read <= 0) break;
                        Buffer.BlockCopy(temp, 0, buffer, offset, read);
                        offset += read;
                    }
                }
                finally
                {
                    Marshal.FreeCoTaskMem(bytesReadPtr);
                }

                if (offset == buffer.Length)
                {
                    _streamBytes = buffer;
                }
                else if (offset > 0)
                {
                    _streamBytes = new byte[offset];
                    Buffer.BlockCopy(buffer, 0, _streamBytes, 0, offset);
                }
            }
            catch
            {
                _streamBytes = null;
            }
        }

        public void Initialize(string pszFilePath, uint grfMode)
        {
            _filePath = pszFilePath;
        }

        public void GetThumbnail(uint cx, out IntPtr phbmp, out WTS_ALPHATYPE pdwAlpha)
        {
            phbmp = IntPtr.Zero;
            pdwAlpha = WTS_ALPHATYPE.WTSAT_ARGB;
            int targetSize = (int)Math.Max(32, Math.Min(1024, cx));

            try
            {
                byte[] data = _streamBytes;
                if (data == null && !string.IsNullOrEmpty(_filePath) && File.Exists(_filePath))
                {
                    FileInfo fi = new FileInfo(_filePath);
                    if (fi.Length > 0 && fi.Length <= 120L * 1024L * 1024L)
                    {
                        data = File.ReadAllBytes(_filePath);
                    }
                }
                if (data == null || data.Length < 4) return;

                Bitmap source = TryDecodeFastNative(data);

                if (source == null)
                {
                    source = TryRenderViaNodeHelper(data, _filePath, targetSize);
                }

                if (source != null)
                {
                    using (source)
                    using (Bitmap resized = ResizePreserveAspect(source, targetSize))
                    {
                        phbmp = resized.GetHbitmap(Color.Transparent);
                        pdwAlpha = WTS_ALPHATYPE.WTSAT_ARGB;
                    }
                }
            }
            catch
            {
                phbmp = IntPtr.Zero;
            }
        }

        /// <summary>
        /// Ultra-fast in-process decoding for PSD embedded 8BIM thumbnails and standard GDI+ images (TIFF, PNG, JPG, BMP, GIF).
        /// </summary>
        private static Bitmap TryDecodeFastNative(byte[] data)
        {
            // 1. PSD / PSB ("8BPS"): extract embedded JPEG thumbnail from 8BIM Resource 1036 / 1033 (< 2ms!)
            if (data.Length > 34 && data[0] == '8' && data[1] == 'B' && data[2] == 'P' && data[3] == 'S')
            {
                byte[] embeddedJpg = ExtractPsdEmbeddedThumbnail(data);
                if (embeddedJpg != null)
                {
                    try
                    {
                        using (MemoryStream ms = new MemoryStream(embeddedJpg))
                        using (Image img = Image.FromStream(ms))
                        {
                            return new Bitmap(img);
                        }
                    }
                    catch { }
                }
                return null;
            }

            // 2. Skip formats that GDI+ cannot decode natively (PDF, AI, EPS, SVG, SVGZ, WebP, HEIC, AVIF)
            if (IsAsciiPrefix(data, "%PDF") || IsAsciiPrefix(data, "%!PS") || IsAsciiPrefix(data, "RIFF") ||
                LooksLikeSvg(data) || LooksLikeHeifOrAvif(data) || (data.Length > 2 && data[0] == 0x1F && data[1] == 0x8B))
            {
                return null;
            }

            // 3. Fast in-process Camera RAW embedded JPEG preview extraction (CR2/CR3/NEF/ARW/DNG/ORF/RW2/RAF/PEF)
            if (LooksLikeCameraRaw(data))
            {
                byte[] rawPreview = ExtractLargestEmbeddedJpeg(data);
                if (rawPreview != null)
                {
                    try
                    {
                        using (MemoryStream ms = new MemoryStream(rawPreview))
                        using (Image img = Image.FromStream(ms, false, false))
                        {
                            return new Bitmap(img);
                        }
                    }
                    catch { }
                }
            }

            // 4. Native GDI+ (TIFF, PNG, JPG, BMP, GIF, ICO)
            try
            {
                using (MemoryStream ms = new MemoryStream(data))
                using (Image img = Image.FromStream(ms, false, false))
                {
                    return new Bitmap(img);
                }
            }
            catch
            {
                return null;
            }
        }

        private static byte[] ExtractPsdEmbeddedThumbnail(byte[] buf)
        {
            try
            {
                int offset = 26;
                if (offset + 4 > buf.Length) return null;
                uint colorModeLen = ReadUInt32BE(buf, offset);
                offset += 4 + (int)colorModeLen;
                if (offset + 4 > buf.Length) return null;

                uint resourcesLen = ReadUInt32BE(buf, offset);
                offset += 4;
                int resourcesEnd = Math.Min(buf.Length, offset + (int)resourcesLen);

                while (offset + 12 <= resourcesEnd)
                {
                    if (buf[offset] != '8' || buf[offset + 1] != 'B' || buf[offset + 2] != 'I' || buf[offset + 3] != 'M')
                        break;
                    offset += 4;
                    ushort resId = ReadUInt16BE(buf, offset);
                    offset += 2;
                    int nameLen = buf[offset];
                    offset += 1 + nameLen;
                    if ((1 + nameLen) % 2 != 0) offset += 1;
                    if (offset + 4 > resourcesEnd) break;

                    uint dataLen = ReadUInt32BE(buf, offset);
                    offset += 4;

                    if ((resId == 1036 || resId == 1033) && dataLen > 28 && offset + dataLen <= buf.Length)
                    {
                        int jpgStart = offset + 28;
                        int jpgLen = (int)dataLen - 28;
                        if (jpgLen > 4 && buf[jpgStart] == 0xFF && buf[jpgStart + 1] == 0xD8)
                        {
                            byte[] jpg = new byte[jpgLen];
                            Buffer.BlockCopy(buf, jpgStart, jpg, 0, jpgLen);
                            return jpg;
                        }
                    }

                    offset += (int)dataLen;
                    if (dataLen % 2 != 0) offset += 1;
                }
            }
            catch { }
            return null;
        }

        private static Bitmap TryRenderViaNodeHelper(byte[] data, string originalPath, int targetSize)
        {
            string dllDir = Path.GetDirectoryName(Assembly.GetExecutingAssembly().Location);
            string cfgPath = Path.Combine(dllDir, "handler-config.txt");
            if (!File.Exists(cfgPath)) return null;

            string[] lines = File.ReadAllLines(cfgPath, Encoding.UTF8);
            if (lines.Length < 2) return null;
            string nodeExe = lines[0].Trim();
            string renderScript = lines[1].Trim();
            if (!File.Exists(nodeExe) || !File.Exists(renderScript)) return null;

            string cacheDir = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "KantuPro",
                "shell-thumb-cache"
            );
            Directory.CreateDirectory(cacheDir);

            string hash = ComputeQuickHash(data);
            string cachedPng = Path.Combine(cacheDir, hash + "_" + targetSize + ".png");
            if (File.Exists(cachedPng))
            {
                return LoadBitmapUnlocked(cachedPng);
            }

            string ext = GuessExtension(data, originalPath);
            string uniqueId = Guid.NewGuid().ToString("N");
            string tempIn = Path.Combine(cacheDir, "in_" + hash + "_" + uniqueId + ext);
            string tempOut = Path.Combine(cacheDir, "out_" + hash + "_" + uniqueId + ".png");
            try
            {
                File.WriteAllBytes(tempIn, data);
                ProcessStartInfo psi = new ProcessStartInfo
                {
                    FileName = nodeExe,
                    Arguments = string.Format("\"{0}\" \"{1}\" \"{2}\" {3}", renderScript, tempIn, tempOut, targetSize),
                    CreateNoWindow = true,
                    UseShellExecute = false,
                    WindowStyle = ProcessWindowStyle.Hidden
                };
                using (Process proc = Process.Start(psi))
                {
                    if (proc != null)
                    {
                        bool exited = proc.WaitForExit(7000);
                        if (!exited)
                        {
                            try { proc.Kill(); } catch { }
                            return null;
                        }
                        if (proc.ExitCode == 0 && File.Exists(tempOut))
                        {
                            try
                            {
                                if (!File.Exists(cachedPng))
                                {
                                    File.Move(tempOut, cachedPng);
                                }
                            }
                            catch { }
                            string loadPath = File.Exists(cachedPng) ? cachedPng : tempOut;
                            return LoadBitmapUnlocked(loadPath);
                        }
                    }
                }
            }
            catch { }
            finally
            {
                try { if (File.Exists(tempIn)) File.Delete(tempIn); } catch { }
                try { if (File.Exists(tempOut)) File.Delete(tempOut); } catch { }
            }
            return null;
        }

        private static Bitmap LoadBitmapUnlocked(string pngPath)
        {
            byte[] bytes = File.ReadAllBytes(pngPath);
            using (MemoryStream ms = new MemoryStream(bytes))
            using (Image img = Image.FromStream(ms))
            {
                return new Bitmap(img);
            }
        }

        private static Bitmap ResizePreserveAspect(Bitmap src, int maxDim)
        {
            double ratio = Math.Min((double)maxDim / Math.Max(src.Width, 1), (double)maxDim / Math.Max(src.Height, 1));
            int w = Math.Max(1, (int)Math.Round(src.Width * Math.Min(ratio, 1.0)));
            int h = Math.Max(1, (int)Math.Round(src.Height * Math.Min(ratio, 1.0)));

            Bitmap dst = new Bitmap(w, h, PixelFormat.Format32bppArgb);
            using (Graphics g = Graphics.FromImage(dst))
            {
                g.Clear(Color.Transparent);
                g.CompositingQuality = CompositingQuality.HighQuality;
                g.InterpolationMode = InterpolationMode.HighQualityBicubic;
                g.SmoothingMode = SmoothingMode.HighQuality;
                g.DrawImage(src, 0, 0, w, h);
            }
            return dst;
        }

        private static string GuessExtension(byte[] data, string originalPath)
        {
            if (!string.IsNullOrEmpty(originalPath))
            {
                string ext = Path.GetExtension(originalPath);
                if (!string.IsNullOrEmpty(ext)) return ext.ToLowerInvariant();
            }
            if (IsAsciiPrefix(data, "8BPS")) return ".psd";
            if (IsAsciiPrefix(data, "%PDF")) return ".pdf";
            if (IsAsciiPrefix(data, "%!PS")) return ".ai";
            if (IsAsciiPrefix(data, "RIFF") && data.Length > 12 && data[8] == 'W' && data[9] == 'E') return ".webp";
            if (LooksLikeSvg(data)) return ".svg";
            if (LooksLikeHeifOrAvif(data))
            {
                string ftyp = Encoding.ASCII.GetString(data, 4, Math.Min(16, data.Length - 4)).ToLowerInvariant();
                if (ftyp.Contains("avif")) return ".avif";
                return ".heic";
            }
            if (data.Length > 4 && ((data[0] == 'I' && data[1] == 'I' && data[2] == 42) || (data[0] == 'M' && data[1] == 'M' && data[3] == 42)))
                return ".tiff";
            return ".tga";
        }

        private static bool IsAsciiPrefix(byte[] data, string prefix)
        {
            if (data.Length < prefix.Length) return false;
            for (int i = 0; i < prefix.Length; i++)
            {
                if (data[i] != (byte)prefix[i]) return false;
            }
            return true;
        }

        private static bool LooksLikeSvg(byte[] data)
        {
            int len = Math.Min(512, data.Length);
            string head = Encoding.UTF8.GetString(data, 0, len).ToLowerInvariant();
            return head.Contains("<svg") || (head.Contains("<?xml") && head.Contains("svg"));
        }

        private static bool LooksLikeHeifOrAvif(byte[] data)
        {
            if (data.Length < 12) return false;
            return data[4] == 'f' && data[5] == 't' && data[6] == 'y' && data[7] == 'p';
        }

        private static bool LooksLikeCameraRaw(byte[] data)
        {
            if (data.Length < 16) return false;
            // Canon CR2 ("II*\0" + "CR"), Nikon NEF / Sony ARW / DNG / PEF (TIFF header + large size), Fuji RAF ("FUJIFILM"), Olympus ORF ("IIRO"), Panasonic RW2 ("IIU\0")
            if (IsAsciiPrefix(data, "FUJIFILM")) return true;
            if (data[0] == 'I' && data[1] == 'I' && data[2] == 'R' && data[3] == 'O') return true;
            if (data[0] == 'I' && data[1] == 'I' && data[2] == 0x55 && data[3] == 0x00) return true;
            if (data[0] == 'I' && data[1] == 'I' && data[2] == 0x2A && data[3] == 0x00 && data[8] == 'C' && data[9] == 'R') return true;
            if (data.Length > 512 * 1024 && ((data[0] == 'I' && data[1] == 'I' && data[2] == 42) || (data[0] == 'M' && data[1] == 'M' && data[3] == 42)))
                return true;
            return false;
        }

        private static byte[] ExtractLargestEmbeddedJpeg(byte[] buf)
        {
            // Scan first 6 MB for embedded JPEG preview (SOI FF D8 FF ... EOI FF D9)
            int scanLimit = Math.Min(buf.Length - 4, 6 * 1024 * 1024);
            int bestStart = -1;
            int bestLen = 0;
            int i = 16;
            while (i < scanLimit)
            {
                if (buf[i] == 0xFF && buf[i + 1] == 0xD8 && buf[i + 2] == 0xFF)
                {
                    int j = i + 3;
                    int endLimit = Math.Min(buf.Length - 1, i + 4 * 1024 * 1024);
                    while (j < endLimit)
                    {
                        if (buf[j] == 0xFF && buf[j + 1] == 0xD9)
                        {
                            int len = (j + 2) - i;
                            if (len > bestLen && len >= 4096)
                            {
                                bestStart = i;
                                bestLen = len;
                            }
                            i = j + 2;
                            break;
                        }
                        j++;
                    }
                    if (j >= endLimit) break;
                }
                else
                {
                    i++;
                }
            }
            if (bestStart >= 0 && bestLen > 0)
            {
                byte[] jpg = new byte[bestLen];
                Buffer.BlockCopy(buf, bestStart, jpg, 0, bestLen);
                return jpg;
            }
            return null;
        }

        private static uint ReadUInt32BE(byte[] b, int o)
        {
            return ((uint)b[o] << 24) | ((uint)b[o + 1] << 16) | ((uint)b[o + 2] << 8) | b[o + 3];
        }

        private static ushort ReadUInt16BE(byte[] b, int o)
        {
            return (ushort)((b[o] << 8) | b[o + 1]);
        }

        private static string ComputeQuickHash(byte[] data)
        {
            using (SHA256 sha = SHA256.Create())
            {
                byte[] sample;
                if (data.Length <= 65536)
                {
                    sample = data;
                }
                else
                {
                    sample = new byte[65544];
                    Buffer.BlockCopy(data, 0, sample, 0, 32768);
                    Buffer.BlockCopy(data, data.Length - 32768, sample, 32768, 32768);
                    byte[] lenBytes = BitConverter.GetBytes(data.Length);
                    Buffer.BlockCopy(lenBytes, 0, sample, 65536, 4);
                }
                byte[] hash = sha.ComputeHash(sample);
                StringBuilder sb = new StringBuilder(32);
                for (int i = 0; i < 16; i++) sb.Append(hash[i].ToString("x2"));
                return sb.ToString();
            }
        }
    }
}
