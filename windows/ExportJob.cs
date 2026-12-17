using System.Buffers.Binary;
using System.Diagnostics;
using System.Text.Json;
using System.Text.RegularExpressions;

// Keep conversion out of the UI process and publish only complete sets.
internal sealed record ExportJob(Dictionary<string,byte[]> files,int limit,int mips,bool approximate)
{
    internal string Compile(string destination)
    {
        if(files.Count is <1 or >128)throw new InvalidDataException("Select between one and 128 variants.");
        var temp=Directory.CreateTempSubdirectory("texeldolphin-");
        string stage=Path.Combine(destination,".texeldolphin-"+Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(stage);
        var report=new List<string>();
        var warning=false;
        try
        {
            foreach(var (name,model) in files)
            {
                if(!Regex.IsMatch(name,@"\A[A-Za-z0-9_-]+\.dndmodel\z"))
                    throw new InvalidDataException("Invalid output name.");
                CheckEmbedded(model);
                string input=Path.Combine(temp.FullName,"input.glb"),output=Path.Combine(temp.FullName,"output.dndmodel");
                File.WriteAllBytes(input,model);
                var info=new ProcessStartInfo(Path.Combine(AppContext.BaseDirectory,"DolphinDotNet.Assets"+(OperatingSystem.IsWindows()?".exe":"")))
                {
                    UseShellExecute=false,CreateNoWindow=true,RedirectStandardError=true,
                    ArgumentList={"model",input,output,"--texture-limit",limit.ToString(),"--mip-levels",mips.ToString()}
                };
                if(approximate) info.ArgumentList.Add("--allow-material-approximation");
                using var process=Process.Start(info) ?? throw new IOException("Cannot start the asset compiler.");
                var errors=process.StandardError.ReadToEndAsync();
                if(!process.WaitForExit(120000)){process.Kill(true);throw new TimeoutException("Compilation timed out.");}
                string log=errors.GetAwaiter().GetResult().Trim();
                if(process.ExitCode!=0) throw new InvalidDataException(name+" — "+log);
                byte[] package=File.ReadAllBytes(output);
                int Word(int i)=>BinaryPrimitives.ReadInt32BigEndian(package.AsSpan(i,4));
                if(Word(0)!=0x444e444d||Word(8)!=package.Length||Word(12)!=6)throw new InvalidDataException("Invalid DolphinDotNet model header.");
                int section=Word(68),n=Word(section),pos=section+4;
                long budget=package.Length;
                for(int i=0;i<n;i++){
                    int bytes=Word(pos+24);budget+=bytes;pos+=28+bytes;
                }
                warning |= budget>=8*1024*1024;
                report.Add($"{name}   {package.Length:N0} bytes   package plus texture payload {budget:N0} bytes\n{log}");
                File.WriteAllBytes(Path.Combine(stage,name),package);
            }
            File.WriteAllLines(Path.Combine(stage,"Export.txt"), new[]{
                $"TexelDolphin / DolphinDotNet    max {limit} px    mips {mips} (0 = full chain)    diffuse approximation {approximate}",
                "Memory estimate excludes model metadata, instance and skin buffers. The default model budget is 8 MiB.",
                "Select the desired LOD in game code. Each file is a separate model."
            }.Concat(report));
            var folder="TexelDolphin-"+DateTime.Now.ToString("yyyyMMdd-HHmmss")+"-"+Guid.NewGuid().ToString("N")[..4];
            Directory.Move(stage,Path.Combine(destination,folder));
            return "Saved in "+folder+(warning?". Warning: estimated memory exceeds the default 8 MiB model budget.":". See Export.txt for sizes.");
        }
        finally
        {
            temp.Delete(true);
            if(Directory.Exists(stage))Directory.Delete(stage,true);
        }
    }

    static void CheckEmbedded(byte[] data)
    {
        if(data.Length<24 || !data.AsSpan(0,4).SequenceEqual("glTF"u8))throw new InvalidDataException("Expected GLB.");
        int length=BinaryPrimitives.ReadInt32LittleEndian(data.AsSpan(12,4));
        using var doc=JsonDocument.Parse(data.AsMemory(20,length));
        foreach(string key in new[]{"buffers","images"})
            if(doc.RootElement.TryGetProperty(key,out var refs))
                foreach(var item in refs.EnumerateArray())
                    if(item.TryGetProperty("uri",out _))throw new InvalidDataException("Export requires embedded buffers and images.");
    }
}
