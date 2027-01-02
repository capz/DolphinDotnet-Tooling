using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
using System.Text.Json;

internal static class Program
{
    [STAThread]
    static void Main()
    {
        ApplicationConfiguration.Initialize();
        Application.Run(new EditorWindow());
    }
}

internal sealed class EditorWindow : Form
{
    // Keep the original origin and profile together so existing WebView2 data stays accessible.
    const string EditorHost = "texeldolphin.local";
    const string EditorOrigin = "https://" + EditorHost;
    readonly WebView2 web = new() { Dock = DockStyle.Fill };
    bool writing;
    string? lastExport;

    public EditorWindow()
    {
        Text = "Texel GX";
        MinimumSize = new Size(960, 660);
        Size = new Size(1440, 960);
        StartPosition = FormStartPosition.CenterScreen;
        WindowState = FormWindowState.Maximized;
        BackColor = Color.FromArgb(32,32,41);
        Controls.Add(web);
        Shown += Start;
        FormClosing += (_, e) => { if(writing) e.Cancel=true; };
    }

    async void Start(object? sender, EventArgs e)
    {
        try
        {
            string profile = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"TexelDolphin","Browser");
            var env = await CoreWebView2Environment.CreateAsync(userDataFolder:profile);
            await web.EnsureCoreWebView2Async(env);
            var browser = web.CoreWebView2;
            browser.SetVirtualHostNameToFolderMapping(EditorHost, Path.Combine(AppContext.BaseDirectory, "web"), CoreWebView2HostResourceAccessKind.DenyCors);
            browser.Settings.AreDefaultContextMenusEnabled=false;
            browser.Settings.IsStatusBarEnabled=false;
            browser.NavigationStarting += (_,n) => n.Cancel = !n.Uri.StartsWith(EditorOrigin+"/", StringComparison.Ordinal);
            browser.NewWindowRequested += (_,n) => n.Handled=true;
            browser.WebMessageReceived += Export;
            browser.DownloadStarting += (_,d) => {
                // WebView2 serializes callbacks. Leave its event stack before
                // starting the modal Save As message loop.
                var deferral = d.GetDeferral();
                BeginInvoke(() =>
                {
                    using (deferral)
                    {
                        using var dialog = new SaveFileDialog { FileName=Path.GetFileName(d.ResultFilePath), OverwritePrompt=true };
                        if(dialog.ShowDialog(this)!=DialogResult.OK){d.Cancel=true;return;}
                        d.ResultFilePath=dialog.FileName;
                        d.Handled=true;
                    }
                });
            };
            browser.Navigate(EditorOrigin+"/index.html");
        }
        catch(Exception ex)
        {
            MessageBox.Show("Could not start Texel GX. Install the Microsoft Edge WebView2 Runtime and keep the extracted files together.\n\n"+ex.Message,Text);
            Close();
        }
    }

    void Reply(object result) => web.CoreWebView2.PostWebMessageAsJson(JsonSerializer.Serialize(result));

    // Leave the WebView callback before opening a native modal dialog.
    void Export(object? sender, CoreWebView2WebMessageReceivedEventArgs e)
    {
        if(writing || e.Source!=EditorOrigin+"/index.html") return;
        string json=e.WebMessageAsJson;
        writing=true;
        BeginInvoke(async () => {
            try
            {
                if(json==JsonSerializer.Serialize("openExportFolder"))
                {
                    // The WebView never supplies a path or an executable.
                    if(!Directory.Exists(lastExport))throw new DirectoryNotFoundException("The export folder is no longer available.");
                    using var explorer=System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(lastExport){UseShellExecute=true});
                    Reply(new{opened=true});
                    return;
                }
                lastExport=null;
                var job=JsonSerializer.Deserialize<ExportJob>(json) ?? throw new InvalidDataException("Invalid export.");
                using var dialog=new FolderBrowserDialog{Description="Choose a destination for the new export folder",UseDescriptionForTitle=true};
                if(dialog.ShowDialog(this)!=DialogResult.OK){Reply(new{message="Export cancelled"});return;}
                var destination=dialog.SelectedPath;
                var result=await Task.Run(()=>job.Compile(destination));
                lastExport=result.folder;
                Reply(result);
            }
            catch(Exception ex)
            {
                Reply(new{error=ex.Message});
            }
            finally{writing=false;}
        });
    }
}
