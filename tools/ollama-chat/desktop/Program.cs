using System.Diagnostics;
using System.Net;
using System.Runtime.InteropServices;
using System.Text;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace OllamaChat;

static class Program
{
    // Fixed port: chat history lives in localStorage, which is tied to the page origin.
    public const int Port = 8766;
    public const string OllamaUrl = "http://127.0.0.1:11434";

    [STAThread]
    static void Main()
    {
        using var mutex = new Mutex(true, "OllamaChat.SingleInstance", out bool first);
        if (!first)
        {
            ActivateExistingWindow();
            return;
        }

        ApplicationConfiguration.Initialize();
        _ = Task.Run(Ollama.EnsureRunning);

        var server = new LocalServer(Port);
        server.Start();
        Application.Run(new MainForm());
        server.Stop();
    }

    static void ActivateExistingWindow()
    {
        var self = Process.GetCurrentProcess();
        foreach (var p in Process.GetProcessesByName(self.ProcessName))
        {
            if (p.Id == self.Id || p.MainWindowHandle == IntPtr.Zero) continue;
            Native.ShowWindow(p.MainWindowHandle, Native.SW_RESTORE);
            Native.SetForegroundWindow(p.MainWindowHandle);
        }
    }
}

class MainForm : Form
{
    readonly WebView2 web = new() { Dock = DockStyle.Fill };

    public MainForm()
    {
        Text = "Ollama Chat";
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        StartPosition = FormStartPosition.CenterScreen;
        Size = new Size(1180, 820);
        MinimumSize = new Size(520, 480);

        bool dark = Native.SystemUsesDarkTheme();
        var bg = dark ? Color.FromArgb(0x26, 0x26, 0x24) : Color.FromArgb(0xfa, 0xf9, 0xf5);
        BackColor = bg;
        web.DefaultBackgroundColor = bg;
        Controls.Add(web);

        HandleCreated += (_, _) => Native.SetDarkTitleBar(Handle, dark);
        Load += async (_, _) => await InitWebView();
    }

    async Task InitWebView()
    {
        string dataDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "OllamaChat");
        var env = await CoreWebView2Environment.CreateAsync(null, dataDir);
        await web.EnsureCoreWebView2Async(env);

        var core = web.CoreWebView2;
        core.Settings.IsStatusBarEnabled = false;
        core.Settings.IsZoomControlEnabled = true;
        core.DocumentTitleChanged += (_, _) => Text = core.DocumentTitle;
        // Give keyboard focus to the page so typing works right after the window opens
        core.NavigationCompleted += (_, _) => web.Focus();
        Activated += (_, _) => web.Focus();
        // Links (ollama.com etc.) open in the regular browser, not inside the app
        core.NewWindowRequested += (_, e) =>
        {
            e.Handled = true;
            OpenExternal(e.Uri);
        };
        core.NavigationStarting += (_, e) =>
        {
            if (!e.Uri.StartsWith($"http://localhost:{Program.Port}/"))
            {
                e.Cancel = true;
                OpenExternal(e.Uri);
            }
        };
        web.Source = new Uri($"http://localhost:{Program.Port}/");
    }

    static void OpenExternal(string uri)
    {
        if (uri.StartsWith("http://") || uri.StartsWith("https://"))
            Process.Start(new ProcessStartInfo(uri) { UseShellExecute = true });
    }
}

static class Ollama
{
    static readonly HttpClient http = new(new HttpClientHandler { UseProxy = false }) { Timeout = TimeSpan.FromSeconds(2) };

    static async Task<bool> IsUp()
    {
        try { return (await http.GetAsync(Program.OllamaUrl + "/api/version")).IsSuccessStatusCode; }
        catch { return false; }
    }

    public static async Task EnsureRunning()
    {
        if (await IsUp()) return;
        string exe = FindExe();
        if (exe == null) return;
        Process.Start(new ProcessStartInfo(exe, "serve") { CreateNoWindow = true, UseShellExecute = false, WindowStyle = ProcessWindowStyle.Hidden });
        for (int i = 0; i < 30 && !await IsUp(); i++) await Task.Delay(500);
    }

    static string FindExe()
    {
        string local = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), @"Programs\Ollama\ollama.exe");
        if (File.Exists(local)) return local;
        foreach (var dir in (Environment.GetEnvironmentVariable("PATH") ?? "").Split(';'))
        {
            try
            {
                string p = Path.Combine(dir.Trim(), "ollama.exe");
                if (File.Exists(p)) return p;
            }
            catch { }
        }
        return null;
    }
}

// Serves the chat page and proxies /api/* to Ollama with streaming, same as server.ps1.
class LocalServer
{
    readonly HttpListener listener = new();
    readonly byte[] page;

    public LocalServer(int port)
    {
        listener.Prefixes.Add($"http://localhost:{port}/");
        // index.html next to the exe wins, so the page can be tweaked without rebuilding
        string file = Path.Combine(AppContext.BaseDirectory, "index.html");
        if (File.Exists(file)) page = File.ReadAllBytes(file);
        else
        {
            using var s = typeof(LocalServer).Assembly.GetManifestResourceStream("index.html");
            using var ms = new MemoryStream();
            s.CopyTo(ms);
            page = ms.ToArray();
        }
    }

    public void Start()
    {
        listener.Start();
        new Thread(Loop) { IsBackground = true }.Start();
    }

    public void Stop()
    {
        try { listener.Stop(); } catch { }
    }

    void Loop()
    {
        while (listener.IsListening)
        {
            HttpListenerContext ctx;
            try { ctx = listener.GetContext(); }
            catch { return; }
            ThreadPool.QueueUserWorkItem(_ => Handle(ctx));
        }
    }

    void Handle(HttpListenerContext ctx)
    {
        var rq = ctx.Request;
        var rs = ctx.Response;
        try
        {
            string path = rq.Url.AbsolutePath;
            if (path.StartsWith("/api/")) Proxy(rq, rs);
            else if (path == "/" || path == "/index.html") Send(rs, 200, "text/html; charset=utf-8", page);
            else Send(rs, 404, "text/plain", Encoding.UTF8.GetBytes("Not found"));
        }
        catch
        {
            // Ollama unreachable, or the page aborted the stream (Stop button)
            try { Send(rs, 502, "application/json", Encoding.UTF8.GetBytes("{\"error\":\"ollama_unreachable\"}")); } catch { }
        }
        finally
        {
            try { rs.Close(); } catch { }
        }
    }

#pragma warning disable SYSLIB0014 // HttpWebRequest streams the response without buffering, which is what we need here
    static void Proxy(HttpListenerRequest rq, HttpListenerResponse rs)
    {
        var up = (HttpWebRequest)WebRequest.Create(Program.OllamaUrl + rq.Url.PathAndQuery);
        up.Method = rq.HttpMethod;
        up.Proxy = null;
        up.Timeout = Timeout.Infinite;
        up.ReadWriteTimeout = Timeout.Infinite;
        up.AllowReadStreamBuffering = false;
        if (rq.HasEntityBody)
        {
            up.ContentType = "application/json";
            using var s = up.GetRequestStream();
            rq.InputStream.CopyTo(s);
        }
        HttpWebResponse resp;
        try { resp = (HttpWebResponse)up.GetResponse(); }
        catch (WebException e) when (e.Response != null) { resp = (HttpWebResponse)e.Response; }

        using (resp)
        using (var src = resp.GetResponseStream())
        {
            rs.StatusCode = (int)resp.StatusCode;
            rs.ContentType = resp.ContentType;
            rs.SendChunked = true;
            var buf = new byte[16384];
            int n;
            while ((n = src.Read(buf, 0, buf.Length)) > 0)
            {
                rs.OutputStream.Write(buf, 0, n);
                rs.OutputStream.Flush();
            }
        }
    }
#pragma warning restore SYSLIB0014

    static void Send(HttpListenerResponse rs, int status, string type, byte[] body)
    {
        rs.StatusCode = status;
        rs.ContentType = type;
        rs.ContentLength64 = body.Length;
        rs.OutputStream.Write(body, 0, body.Length);
    }
}

static class Native
{
    public const int SW_RESTORE = 9;

    [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
    [DllImport("dwmapi.dll")] static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int value, int size);

    public static void SetDarkTitleBar(IntPtr hwnd, bool dark)
    {
        int v = dark ? 1 : 0;
        DwmSetWindowAttribute(hwnd, 20, ref v, sizeof(int)); // DWMWA_USE_IMMERSIVE_DARK_MODE
    }

    public static bool SystemUsesDarkTheme()
    {
        using var key = Microsoft.Win32.Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize");
        return key?.GetValue("AppsUseLightTheme") is int v && v == 0;
    }
}
