using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Threading;
using System.Windows.Forms;

namespace InvoiceKitLauncher
{
    internal static class Program
    {
        private static string _exeDir = "";
        private static string _webRoot = "";
        private static string _ocrScriptPath = "";
        private static string _baseUrl = "";
        private static TcpListener _listener;
        private static volatile bool _running = true;
        private static Form _mainForm;

        private static readonly Dictionary<string, string> MimeTypes = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
        {
            { ".html", "text/html; charset=utf-8" },
            { ".js", "application/javascript; charset=utf-8" },
            { ".mjs", "application/javascript; charset=utf-8" },
            { ".css", "text/css; charset=utf-8" },
            { ".json", "application/json; charset=utf-8" },
            { ".webmanifest", "application/manifest+json; charset=utf-8" },
            { ".svg", "image/svg+xml" },
            { ".png", "image/png" },
            { ".jpg", "image/jpeg" },
            { ".jpeg", "image/jpeg" },
            { ".webp", "image/webp" },
            { ".bmp", "image/bmp" },
            { ".ico", "image/x-icon" },
            { ".wasm", "application/wasm" }
        };

        [STAThread]
        private static int Main(string[] args)
        {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);

            _exeDir = AppDomain.CurrentDomain.BaseDirectory;
            _webRoot = Path.GetFullPath(Path.Combine(_exeDir, "web"));
            _ocrScriptPath = Path.GetFullPath(Path.Combine(_exeDir, "launcher\\ocr.ps1"));
            string indexPath = Path.Combine(_webRoot, "index.html");

            if (!File.Exists(indexPath))
            {
                MessageBox.Show(
                    "未找到 web\\index.html 资源文件。\n\n如果您是在压缩包内直接双击，请先将整个压缩包【全部解压】到文件夹后再双击打开 轻票汇.exe。",
                    "轻票汇启动提示",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Warning
                );
                return 1;
            }

            string selfTestStatusPath = null;
            for (int i = 0; i < args.Length; i++)
            {
                if (string.Equals(args[i], "--self-test", StringComparison.OrdinalIgnoreCase) && i + 1 < args.Length)
                {
                    selfTestStatusPath = args[i + 1];
                }
            }

            try
            {
                _listener = new TcpListener(IPAddress.Loopback, 0);
                _listener.Start();
                int port = ((IPEndPoint)_listener.LocalEndpoint).Port;
                _baseUrl = string.Format("http://127.0.0.1:{0}/", port);
            }
            catch (Exception ex)
            {
                MessageBox.Show(
                    "本地离线服务启动失败：" + ex.Message,
                    "轻票汇启动错误",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Error
                );
                return 2;
            }

            Thread acceptThread = new Thread(AcceptLoop);
            acceptThread.IsBackground = true;
            acceptThread.Start();

            if (!string.IsNullOrEmpty(selfTestStatusPath))
            {
                File.WriteAllText(selfTestStatusPath, _baseUrl, Encoding.UTF8);
                while (_running)
                {
                    Thread.Sleep(50);
                }
                StopServer();
                return 0;
            }

            OpenAppWindow(_baseUrl);
            RunTrayAndControlWindow();
            StopServer();
            return 0;
        }

        private static void AcceptLoop()
        {
            while (_running)
            {
                try
                {
                    TcpClient client = _listener.AcceptTcpClient();
                    ThreadPool.QueueUserWorkItem(HandleClient, client);
                }
                catch
                {
                    if (!_running) break;
                }
            }
        }

        private static int FindHeaderEnd(byte[] data, int length)
        {
            for (int i = 0; i <= length - 4; i++)
            {
                if (data[i] == 13 && data[i + 1] == 10 && data[i + 2] == 13 && data[i + 3] == 10)
                {
                    return i;
                }
            }
            return -1;
        }

        private static void HandleClient(object state)
        {
            TcpClient client = state as TcpClient;
            if (client == null) return;

            try
            {
                client.ReceiveTimeout = 15000;
                client.SendTimeout = 30000;
                using (NetworkStream stream = client.GetStream())
                using (MemoryStream reqBuf = new MemoryStream())
                {
                    byte[] chunk = new byte[16384];
                    int headerEnd = -1;

                    while (reqBuf.Length < 65536)
                    {
                        int n = stream.Read(chunk, 0, chunk.Length);
                        if (n <= 0) break;
                        reqBuf.Write(chunk, 0, n);
                        headerEnd = FindHeaderEnd(reqBuf.GetBuffer(), (int)reqBuf.Length);
                        if (headerEnd >= 0) break;
                    }

                    if (headerEnd < 0)
                    {
                        WriteStatus(stream, "400 Bad Request", "Bad Request");
                        return;
                    }

                    string headerText = Encoding.ASCII.GetString(reqBuf.GetBuffer(), 0, headerEnd);
                    string[] headerLines = headerText.Split(new string[] { "\r\n" }, StringSplitOptions.None);
                    if (headerLines.Length == 0)
                    {
                        WriteStatus(stream, "400 Bad Request", "Bad Request");
                        return;
                    }

                    string[] requestParts = headerLines[0].Trim().Split(' ');
                    if (requestParts.Length < 2)
                    {
                        WriteStatus(stream, "400 Bad Request", "Bad Request");
                        return;
                    }

                    string method = requestParts[0].ToUpperInvariant();
                    string rawTarget = requestParts[1];
                    int qIdx = rawTarget.IndexOf('?');
                    string rawPath = qIdx >= 0 ? rawTarget.Substring(0, qIdx) : rawTarget;
                    string decodedPath = Uri.UnescapeDataString(rawPath);

                    int contentLength = 0;
                    string reqContentType = "image/png";
                    for (int i = 1; i < headerLines.Length; i++)
                    {
                        string line = headerLines[i];
                        int colon = line.IndexOf(':');
                        if (colon <= 0) continue;
                        string key = line.Substring(0, colon).Trim();
                        string val = line.Substring(colon + 1).Trim();
                        if (string.Equals(key, "Content-Length", StringComparison.OrdinalIgnoreCase))
                        {
                            int parsedLen;
                            if (int.TryParse(val, out parsedLen) && parsedLen > 0)
                            {
                                contentLength = parsedLen;
                            }
                        }
                        else if (string.Equals(key, "Content-Type", StringComparison.OrdinalIgnoreCase))
                        {
                            reqContentType = val;
                        }
                    }

                    if (contentLength > 20 * 1024 * 1024)
                    {
                        WriteStatus(stream, "413 Payload Too Large", "Payload Too Large");
                        return;
                    }

                    int bodyStart = headerEnd + 4;
                    int alreadyReadBody = (int)reqBuf.Length - bodyStart;
                    byte[] bodyBytes = new byte[contentLength];
                    if (alreadyReadBody > 0 && contentLength > 0)
                    {
                        int toCopy = Math.Min(alreadyReadBody, contentLength);
                        Buffer.BlockCopy(reqBuf.GetBuffer(), bodyStart, bodyBytes, 0, toCopy);
                    }
                    int offset = Math.Min(alreadyReadBody, contentLength);
                    while (offset < contentLength)
                    {
                        int n = stream.Read(bodyBytes, offset, contentLength - offset);
                        if (n <= 0) break;
                        offset += n;
                    }

                    if (string.Equals(decodedPath, "/__shutdown", StringComparison.OrdinalIgnoreCase))
                    {
                        WriteBytes(stream, "200 OK", "text/plain; charset=utf-8", Encoding.UTF8.GetBytes("BYE"));
                        _running = false;
                        if (_mainForm != null && !_mainForm.IsDisposed)
                        {
                            try
                            {
                                _mainForm.BeginInvoke(new MethodInvoker(delegate { _mainForm.Close(); }));
                            }
                            catch { }
                        }
                        return;
                    }

                    if (string.Equals(decodedPath, "/__health", StringComparison.OrdinalIgnoreCase))
                    {
                        bool hasOcr = File.Exists(_ocrScriptPath);
                        string json = string.Format("{{\"ok\":true,\"ocr\":{0}}}", hasOcr ? "true" : "false");
                        WriteBytes(stream, "200 OK", "application/json; charset=utf-8", Encoding.UTF8.GetBytes(json));
                        return;
                    }

                    if (string.Equals(decodedPath, "/__ocr", StringComparison.OrdinalIgnoreCase) && method == "POST")
                    {
                        HandleOcrRequest(stream, bodyBytes, reqContentType);
                        return;
                    }

                    if (method != "GET" && method != "HEAD")
                    {
                        WriteStatus(stream, "405 Method Not Allowed", "Method Not Allowed");
                        return;
                    }

                    string rel = decodedPath.TrimStart('/');
                    if (string.IsNullOrEmpty(rel)) rel = "index.html";
                    rel = rel.Replace('/', Path.DirectorySeparatorChar);

                    string candidate = Path.GetFullPath(Path.Combine(_webRoot, rel));
                    if (!candidate.StartsWith(_webRoot, StringComparison.OrdinalIgnoreCase))
                    {
                        WriteStatus(stream, "403 Forbidden", "Forbidden");
                        return;
                    }

                    if (!File.Exists(candidate))
                    {
                        candidate = Path.Combine(_webRoot, "index.html");
                    }

                    string ext = Path.GetExtension(candidate);
                    string contentType;
                    if (!MimeTypes.TryGetValue(ext ?? "", out contentType))
                    {
                        contentType = "application/octet-stream";
                    }

                    byte[] body = File.ReadAllBytes(candidate);
                    if (method == "HEAD")
                    {
                        WriteHeaders(stream, "200 OK", contentType, body.Length);
                    }
                    else
                    {
                        WriteBytes(stream, "200 OK", contentType, body);
                    }
                }
            }
            catch
            {
                // Ignore transient browser socket resets
            }
            finally
            {
                try { client.Close(); } catch { }
            }
        }

        private static string EscapeJsonString(string s)
        {
            if (string.IsNullOrEmpty(s)) return "";
            StringBuilder sb = new StringBuilder(s.Length + 16);
            foreach (char c in s)
            {
                if (c == '\\') sb.Append("\\\\");
                else if (c == '"') sb.Append("\\\"");
                else if (c == '\r') sb.Append("\\r");
                else if (c == '\n') sb.Append("\\n");
                else if (c == '\t') sb.Append("\\t");
                else if (c < 32) sb.AppendFormat("\\u{0:x4}", (int)c);
                else sb.Append(c);
            }
            return sb.ToString();
        }

        private static void HandleOcrRequest(NetworkStream stream, byte[] imageBytes, string contentType)
        {
            if (imageBytes == null || imageBytes.Length == 0)
            {
                byte[] err = Encoding.UTF8.GetBytes("{\"ok\":false,\"error\":\"empty image\"}");
                WriteBytes(stream, "400 Bad Request", "application/json; charset=utf-8", err);
                return;
            }
            if (!File.Exists(_ocrScriptPath))
            {
                byte[] err = Encoding.UTF8.GetBytes("{\"ok\":false,\"error\":\"ocr script missing\"}");
                WriteBytes(stream, "500 Internal Server Error", "application/json; charset=utf-8", err);
                return;
            }

            string ext = ".png";
            if (!string.IsNullOrEmpty(contentType))
            {
                string lower = contentType.ToLowerInvariant();
                if (lower.Contains("jpeg") || lower.Contains("jpg")) ext = ".jpg";
                else if (lower.Contains("bmp")) ext = ".bmp";
                else if (lower.Contains("webp")) ext = ".webp";
            }

            string tmpFile = Path.Combine(Path.GetTempPath(), "invoice_kit_ocr_" + Guid.NewGuid().ToString("N") + ext);
            try
            {
                File.WriteAllBytes(tmpFile, imageBytes);

                ProcessStartInfo psi = new ProcessStartInfo();
                psi.FileName = "powershell.exe";
                psi.Arguments = string.Format("-NoProfile -ExecutionPolicy Bypass -File \"{0}\" \"{1}\"", _ocrScriptPath, tmpFile);
                psi.UseShellExecute = false;
                psi.CreateNoWindow = true;
                psi.RedirectStandardOutput = true;
                psi.RedirectStandardError = true;
                psi.StandardOutputEncoding = Encoding.UTF8;
                psi.StandardErrorEncoding = Encoding.UTF8;

                using (Process p = Process.Start(psi))
                {
                    string stdout = p.StandardOutput.ReadToEnd();
                    string stderr = p.StandardError.ReadToEnd();
                    p.WaitForExit(30000);

                    if (p.ExitCode != 0)
                    {
                        string msg = string.IsNullOrEmpty(stderr) ? "OCR failed" : stderr.Trim();
                        string errJson = string.Format("{{\"ok\":false,\"error\":\"{0}\"}}", EscapeJsonString(msg));
                        WriteBytes(stream, "200 OK", "application/json; charset=utf-8", Encoding.UTF8.GetBytes(errJson));
                        return;
                    }

                    string okJson = string.Format("{{\"ok\":true,\"text\":\"{0}\"}}", EscapeJsonString(stdout.Trim()));
                    WriteBytes(stream, "200 OK", "application/json; charset=utf-8", Encoding.UTF8.GetBytes(okJson));
                }
            }
            catch (Exception ex)
            {
                string errJson = string.Format("{{\"ok\":false,\"error\":\"{0}\"}}", EscapeJsonString(ex.Message));
                WriteBytes(stream, "200 OK", "application/json; charset=utf-8", Encoding.UTF8.GetBytes(errJson));
            }
            finally
            {
                try { if (File.Exists(tmpFile)) File.Delete(tmpFile); } catch { }
            }
        }

        private static void WriteHeaders(NetworkStream stream, string status, string contentType, int contentLength)
        {
            string headers = string.Format(
                "HTTP/1.1 {0}\r\nContent-Type: {1}\r\nContent-Length: {2}\r\nCache-Control: no-cache\r\nConnection: close\r\n\r\n",
                status,
                contentType,
                contentLength
            );
            byte[] headerBytes = Encoding.ASCII.GetBytes(headers);
            stream.Write(headerBytes, 0, headerBytes.Length);
        }

        private static void WriteBytes(NetworkStream stream, string status, string contentType, byte[] body)
        {
            WriteHeaders(stream, status, contentType, body.Length);
            if (body.Length > 0)
            {
                stream.Write(body, 0, body.Length);
            }
        }

        private static void WriteStatus(NetworkStream stream, string status, string text)
        {
            WriteBytes(stream, status, "text/plain; charset=utf-8", Encoding.UTF8.GetBytes(text));
        }

        private static string FindChromiumAppExe()
        {
            string localAppData = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            string pf86 = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86);
            string pf = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);

            string[] candidates = new string[]
            {
                Path.Combine(pf86, "Microsoft\\Edge\\Application\\msedge.exe"),
                Path.Combine(pf, "Microsoft\\Edge\\Application\\msedge.exe"),
                Path.Combine(localAppData, "Microsoft\\Edge\\Application\\msedge.exe"),
                Path.Combine(pf, "Google\\Chrome\\Application\\chrome.exe"),
                Path.Combine(pf86, "Google\\Chrome\\Application\\chrome.exe"),
                Path.Combine(localAppData, "Google\\Chrome\\Application\\chrome.exe")
            };

            foreach (string path in candidates)
            {
                if (!string.IsNullOrEmpty(path) && File.Exists(path))
                {
                    return path;
                }
            }
            return null;
        }

        private static void OpenAppWindow(string url)
        {
            try
            {
                string browserExe = FindChromiumAppExe();
                if (!string.IsNullOrEmpty(browserExe))
                {
                    ProcessStartInfo psi = new ProcessStartInfo();
                    psi.FileName = browserExe;
                    psi.Arguments = string.Format("--app=\"{0}\" --window-size=1360,880", url);
                    psi.UseShellExecute = false;
                    Process.Start(psi);
                    return;
                }
            }
            catch { }

            OpenInDefaultBrowser(url);
        }

        private static void OpenInDefaultBrowser(string url)
        {
            try
            {
                Process.Start(new ProcessStartInfo(url) { UseShellExecute = true });
            }
            catch (Exception ex)
            {
                MessageBox.Show(
                    "无法自动打开浏览器，请手动复制地址打开：\n" + url + "\n\n详情：" + ex.Message,
                    "轻票汇",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Information
                );
            }
        }

        private static void RunTrayAndControlWindow()
        {
            Form form = new Form();
            _mainForm = form;
            form.Text = "轻票汇 V1.1 · 本地服务运行中";
            form.ClientSize = new Size(370, 200);
            form.FormBorderStyle = FormBorderStyle.FixedSingle;
            form.MaximizeBox = false;
            form.StartPosition = FormStartPosition.CenterScreen;
            form.BackColor = Color.FromArgb(242, 239, 232);
            form.Font = new Font("Microsoft YaHei", 9.5f);
            try { form.Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch { }

            Label titleLabel = new Label();
            titleLabel.Text = "轻票汇 V1.1 本地服务与离线识图已就绪";
            titleLabel.Font = new Font("Microsoft YaHei", 10.5f, FontStyle.Bold);
            titleLabel.ForeColor = Color.FromArgb(26, 25, 23);
            titleLabel.Location = new Point(22, 20);
            titleLabel.AutoSize = true;

            Label descLabel = new Label();
            descLabel.Text = "100% 本地离线 · 断网可用 · 绝不上传云端\n本地地址：" + _baseUrl;
            descLabel.ForeColor = Color.FromArgb(87, 83, 78);
            descLabel.Location = new Point(22, 52);
            descLabel.Size = new Size(326, 46);

            Button openAppBtn = new Button();
            openAppBtn.Text = "打开轻票汇窗口";
            openAppBtn.BackColor = Color.FromArgb(30, 77, 69);
            openAppBtn.ForeColor = Color.White;
            openAppBtn.FlatStyle = FlatStyle.Flat;
            openAppBtn.FlatAppearance.BorderSize = 0;
            openAppBtn.Location = new Point(22, 114);
            openAppBtn.Size = new Size(154, 34);
            openAppBtn.Click += delegate { OpenAppWindow(_baseUrl); };

            Button openBrowserBtn = new Button();
            openBrowserBtn.Text = "用默认浏览器打开";
            openBrowserBtn.BackColor = Color.FromArgb(252, 251, 248);
            openBrowserBtn.ForeColor = Color.FromArgb(26, 25, 23);
            openBrowserBtn.FlatStyle = FlatStyle.Flat;
            openBrowserBtn.Location = new Point(192, 114);
            openBrowserBtn.Size = new Size(154, 34);
            openBrowserBtn.Click += delegate { OpenInDefaultBrowser(_baseUrl); };

            Button exitBtn = new Button();
            exitBtn.Text = "退出并关闭本地服务";
            exitBtn.BackColor = Color.FromArgb(253, 244, 243);
            exitBtn.ForeColor = Color.FromArgb(184, 51, 42);
            exitBtn.FlatStyle = FlatStyle.Flat;
            exitBtn.Location = new Point(22, 156);
            exitBtn.Size = new Size(324, 30);
            exitBtn.Click += delegate { form.Close(); };

            form.Controls.Add(titleLabel);
            form.Controls.Add(descLabel);
            form.Controls.Add(openAppBtn);
            form.Controls.Add(openBrowserBtn);
            form.Controls.Add(exitBtn);

            NotifyIcon tray = new NotifyIcon();
            tray.Text = "轻票汇 V1.1 本地离线服务";
            try { tray.Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch { tray.Icon = SystemIcons.Application; }
            tray.Visible = true;

            ContextMenu menu = new ContextMenu();
            menu.MenuItems.Add("打开轻票汇窗口", delegate { OpenAppWindow(_baseUrl); });
            menu.MenuItems.Add("用默认浏览器打开", delegate { OpenInDefaultBrowser(_baseUrl); });
            menu.MenuItems.Add("-");
            menu.MenuItems.Add("退出轻票汇服务", delegate { form.Close(); });
            tray.ContextMenu = menu;
            tray.DoubleClick += delegate { OpenAppWindow(_baseUrl); };

            form.WindowState = FormWindowState.Minimized;
            form.FormClosed += delegate
            {
                _running = false;
                tray.Visible = false;
                tray.Dispose();
            };

            Application.Run(form);
        }

        private static void StopServer()
        {
            _running = false;
            try
            {
                if (_listener != null) _listener.Stop();
            }
            catch { }
        }
    }
}
