using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Text;

namespace KantuProLauncher
{
    internal static class Program
    {
        private static string QuoteArg(string arg)
        {
            if (string.IsNullOrEmpty(arg)) return "\"\"";
            StringBuilder sb = new StringBuilder();
            sb.Append('"');
            int backslashes = 0;
            foreach (char c in arg)
            {
                if (c == '\\')
                {
                    backslashes++;
                }
                else if (c == '"')
                {
                    sb.Append('\\', backslashes * 2 + 1);
                    sb.Append('"');
                    backslashes = 0;
                }
                else
                {
                    if (backslashes > 0)
                    {
                        sb.Append('\\', backslashes);
                        backslashes = 0;
                    }
                    sb.Append(c);
                }
            }
            if (backslashes > 0) sb.Append('\\', backslashes * 2);
            sb.Append('"');
            return sb.ToString();
        }

        [STAThread]
        private static void Main(string[] args)
        {
            string appRoot = Path.GetDirectoryName(Assembly.GetExecutingAssembly().Location);
            string electronExe = Path.Combine(appRoot, "node_modules", "electron", "dist", "electron.exe");
            if (!File.Exists(electronExe)) return;

            StringBuilder argBuilder = new StringBuilder();
            argBuilder.Append(QuoteArg(appRoot));
            if (args != null && args.Length > 0)
            {
                string fileArg = null;
                string actionArg = null;
                for (int i = 0; i < args.Length; i++)
                {
                    if (args[i] == "--action" && i + 1 < args.Length)
                    {
                        actionArg = args[++i];
                    }
                    else if (!args[i].StartsWith("-") && fileArg == null)
                    {
                        fileArg = args[i];
                    }
                }
                if (!string.IsNullOrWhiteSpace(fileArg))
                {
                    argBuilder.Append(" --open-file ");
                    argBuilder.Append(QuoteArg(fileArg));
                }
                if (!string.IsNullOrWhiteSpace(actionArg))
                {
                    argBuilder.Append(" --action ");
                    argBuilder.Append(QuoteArg(actionArg));
                }
            }

            ProcessStartInfo psi = new ProcessStartInfo
            {
                FileName = electronExe,
                Arguments = argBuilder.ToString(),
                WorkingDirectory = appRoot,
                UseShellExecute = false
            };
            Process.Start(psi);
        }
    }
}
