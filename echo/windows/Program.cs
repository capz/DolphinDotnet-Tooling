using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
using System.Text.Json;
using Microsoft.Win32;

internal static class Program
{
    [STAThread]
    static void Main(string[] args)
    {
        ApplicationConfiguration.Initialize();
        bool smoke = args.Contains("--smoke");
        if (!smoke) RegisterAdx();
        var paths = args.Where(p => Path.GetExtension(p).Equals(".adx", StringComparison.OrdinalIgnoreCase))
            .Select(p => Path.GetFullPath(p)).ToArray();
        Application.Run(new EditorWindow(smoke, paths));
    }

    // Echo ships as a portable executable. Refresh its path on normal launches.
    // Leave Windows UserChoice and other Open With handlers alone.
    static void RegisterAdx()
    {
        try
        {
            const string id = "DolphinDotNet.Echo.ADX";
            using var classes = Registry.CurrentUser.CreateSubKey(@"Software\Classes");
            using var type = classes.CreateSubKey(id);
            type.SetValue("", "CRI ADX audio");
            using var open = type.CreateSubKey(@"shell\open\command");
            open.SetValue("", $"\"{Application.ExecutablePath}\" \"%1\"");
            using var extension = classes.CreateSubKey(".adx");
            using var handlers = extension.CreateSubKey("OpenWithProgids");
            handlers.SetValue(id, Array.Empty<byte>(), RegistryValueKind.None);
            using var current = Registry.ClassesRoot.OpenSubKey(".adx");
            if (current?.GetValue("") is null)
                extension.SetValue("", id);
        }
        catch (Exception e) when (e is UnauthorizedAccessException or IOException or System.Security.SecurityException)
        {
            System.Diagnostics.Trace.WriteLine(e);
        }
    }
}

internal sealed class EditorWindow : Form
{
    const string Host = "echo.local";
    const string Page = "https://" + Host + "/index.html";
    const string Input = "https://input.echo.invalid/";
    readonly WebView2 web = new() { Dock = DockStyle.Fill };
    readonly Dictionary<string, string> files = new();
    readonly bool smoke;
    bool dirty;
    int writing;

    readonly string[] startup;
    public EditorWindow(bool smoke, string[] startup)
    {
        this.smoke = smoke;
        this.startup = startup;
        Text = "Echo";
        MinimumSize = new Size(960, 660);
        Size = new Size(1440, 960);
        StartPosition = FormStartPosition.CenterScreen;
        WindowState = FormWindowState.Maximized;
        BackColor = Color.FromArgb(32, 32, 41);
        Controls.Add(web);
        Shown += Start;
        FormClosing += (_, e) =>
        {
            e.Cancel = writing > 0 || (dirty && MessageBox.Show(this, "Discard unsaved edits?", Text,
                MessageBoxButtons.YesNo, MessageBoxIcon.Warning) != DialogResult.Yes);
        };
    }

    async void Start(object? sender, EventArgs args)
    {
        try
        {
            string profile = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "Echo", "Browser");
            var env = await CoreWebView2Environment.CreateAsync(userDataFolder: profile);
            await web.EnsureCoreWebView2Async(env);
            var browser = web.CoreWebView2;
            browser.SetVirtualHostNameToFolderMapping(Host, Path.Combine(AppContext.BaseDirectory, "web"),
                CoreWebView2HostResourceAccessKind.DenyCors);
            browser.Settings.AreDefaultContextMenusEnabled = false;
            browser.Settings.IsStatusBarEnabled = false;
            browser.Settings.AreBrowserAcceleratorKeysEnabled = false;
            browser.NavigationStarting += (_, e) => e.Cancel = e.Uri != Page;
            browser.NewWindowRequested += (_, e) => e.Handled = true;
            browser.WebMessageReceived += (_, e) =>
            {
                if (e.Source != Page) return;
                switch (e.WebMessageAsJson)
                {
                    case "\"open\"": BeginInvoke(OpenFiles); break;
                    case "\"dirty\"": dirty = true; break;
                    case "\"clean\"": dirty = false; break;
                    case "\"ready\"" when smoke:
                        var url = Input + "smoke";
                        files[url] = Path.Combine(AppContext.BaseDirectory, "web", "index.html");
                        Reply(new { probe = url });
                        break;
                    case "\"ready\"" when startup.Length > 0:
                        SendFiles(startup);
                        break;
                    case "\"tested\"" when smoke:
                        if (startup.Length == 0) BeginInvoke(Close);
                        else SendFiles(startup);
                        break;
                    case "\"opened\"" when smoke: BeginInvoke(Close); break;
                }
            };
            browser.AddWebResourceRequestedFilter(Input + "*", CoreWebView2WebResourceContext.All);
            browser.WebResourceRequested += (_, e) =>
            {
                // Serve each explicitly selected file once without IPC-sized base64 strings.
                if (files.Remove(e.Request.Uri, out var path))
                {
                    try
                    {
                        e.Response = env.CreateWebResourceResponse(File.OpenRead(path), 200, "OK",
                            "Content-Type: application/octet-stream\r\nCache-Control: no-store\r\nAccess-Control-Allow-Origin: https://" + Host);
                        return;
                    }
                    catch (IOException) { }
                    catch (UnauthorizedAccessException) { }
                }
                e.Response = env.CreateWebResourceResponse(null, 404, "File unavailable", "");
            };
            browser.DownloadStarting += Save;
            browser.Navigate(Page);
        }
        catch (Exception ex)
        {
            Environment.ExitCode = 1;
            if (!smoke) MessageBox.Show("Could not start Echo. Install Microsoft Edge WebView2 Runtime.\n\n" + ex.Message, Text);
            Close();
        }
    }

    void Reply(object result) => web.CoreWebView2.PostWebMessageAsJson(JsonSerializer.Serialize(result));

    static string Ext(string path) => Path.GetExtension(path).ToLowerInvariant();

    // Only resolve same-folder audio basenames, never paths provided by a project.
    static HashSet<string> Resolve(string[] selected)
    {
        var paths = new HashSet<string>(selected, StringComparer.OrdinalIgnoreCase);
        void Include(string source, string? name, string extensions)
        {
            if (string.IsNullOrEmpty(name) || name.IndexOfAny(Path.GetInvalidFileNameChars()) >= 0 ||
                !extensions.Split(' ').Contains(Ext(name))) return;
            var path = Path.Combine(Path.GetDirectoryName(source)!, name);
            if (File.Exists(path) && !File.GetAttributes(path).HasFlag(FileAttributes.ReparsePoint)) paths.Add(path);
        }
        foreach (var project in selected.Where(p => Ext(p) is ".echoproj" or ".sonarproj"))
        {
            if (new FileInfo(project).Length > 16 << 20) throw new InvalidDataException("Project exceeds 16 MiB.");
            using var json = JsonDocument.Parse(File.ReadAllBytes(project));
            var root = json.RootElement;
            Include(project, root.GetProperty("source").GetString(),
                ".wav .dsp .adx .afc .hps .ssm .ast .wsys .aaf .rws .afs .acb .awb .sbh .rit .shd .dtk .awd .atm .dndsound .raw .pcm .pcm8 .pcm16 .adpcm .mp3 .ogg .flac .m4a");
            if (root.TryGetProperty("sources", out var sources))
                foreach (var item in sources.EnumerateArray())
                    Include(project, item.GetProperty("name").GetString(), ".wav .adx");
            if (root.TryGetProperty("input", out var input) && input.TryGetProperty("companion", out var companion))
                Include(project, companion.GetString(), ".awb .aw .sbb");
        }
        foreach (var path in paths.ToArray())
        {
            var name = Path.GetFileName(path);
            switch (Ext(path))
            {
                case ".acb": Include(path, Path.ChangeExtension(name, ".awb"), ".awb"); break;
                case ".wsys": case ".aaf": Include(path, Path.ChangeExtension(name, ".aw"), ".aw"); break;
                case ".sbh": case ".rit": case ".shd": Include(path, Path.ChangeExtension(name, ".sbb"), ".sbb"); break;
                case ".adx": case ".wav":
                    Include(path, name + ".loops.json", ".json");
                    Include(path, Path.ChangeExtension(name, ".loops.json"), ".json");
                    break;
            }
        }
        return paths;
    }

    void OpenFiles()
    {
        using var dialog = new OpenFileDialog { Multiselect = true, Title = "Open an Echo project, bank or audio" };
        if (dialog.ShowDialog(this) != DialogResult.OK) return;
        SendFiles(dialog.FileNames);
    }

    void SendFiles(string[] selected)
    {
        try
        {
            files.Clear();
            var items = new List<object>();
            foreach (var path in Resolve(selected))
            {
                if (new FileInfo(path).Length > 256L << 20) throw new InvalidDataException("File exceeds 256 MiB.");
                string url = Input + Guid.NewGuid().ToString("N");
                files.Add(url, path);
                items.Add(new { name = Path.GetFileName(path), url });
            }
            Reply(new { files = items });
        }
        catch (Exception ex) { Reply(new { error = ex.Message }); }
    }

    void Save(object? sender, CoreWebView2DownloadStartingEventArgs e)
    {
        var deferral = e.GetDeferral();
        // Leave the WebView event stack before entering a native modal dialog.
        BeginInvoke(() =>
        {
            using (deferral)
            {
                var name = Path.GetFileName(e.ResultFilePath);
                using var dialog = new SaveFileDialog { FileName = name, DefaultExt = Ext(name).TrimStart('.') };
                if (dialog.ShowDialog(this) != DialogResult.OK) { e.Cancel = true; return; }
                var saved = Path.GetFileName(dialog.FileName);
                e.ResultFilePath = dialog.FileName;
                e.Handled = true;
                var download = e.DownloadOperation;
                writing++;
                download.StateChanged += OnStateChanged;
                void OnStateChanged(object? sender, object args)
                {
                    if (download.State == CoreWebView2DownloadState.InProgress) return;
                    download.StateChanged -= OnStateChanged;
                    writing--;
                    if (download.State == CoreWebView2DownloadState.Completed)
                        Reply(new { saved, project = Ext(name) == ".echoproj" });
                    else Reply(new { error = "Save interrupted." });
                }
            }
        });
    }
}
