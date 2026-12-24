using System.Buffers.Binary;
using System.Diagnostics;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;

internal sealed record ExportResult(string? folder,List<string> saved,Dictionary<string,string> failed,
    bool warning,string? reportError=null);

// Each level is independent. A folder becomes visible under its final name
// only after every level has been attempted and its outcome recorded.
internal sealed record ExportJob(Dictionary<string,byte[]> files,int limit,int mips,bool approximate,
    Dictionary<string,string>? preparationErrors=null,Dictionary<string,double>? skinLoss=null)
{
    internal ExportResult Compile(string destination)
    {
        var failed=new Dictionary<string,string>(preparationErrors??new());
        if(files.Count+failed.Count is <1 or >128 || files.Keys.Any(failed.ContainsKey))
            throw new InvalidDataException("Select between one and 128 distinct variants.");
        var saved=new List<string>();
        var report=new List<string>{
            $"TexelDolphin / DolphinDotNet    max {limit} px    mips {mips} (0 = full chain)    diffuse approximation {approximate}",
            "Memory estimate excludes model metadata, instance and skin buffers. The default model budget is 8 MiB.",
            "Each file is a separate model or texture package."
        };
        bool warning=false;
        string stage=Path.Combine(destination,".texeldolphin-"+Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(stage);
        try
        {
            foreach(var (name,model) in files)
            {
                try
                {
                    if(!Regex.IsMatch(name,@"\A[A-Za-z0-9_-]+\.(dndmodel|dndtex)\z"))
                        throw new InvalidDataException("Invalid output name.");
                    var (package,budget,log)=name.EndsWith(".dndtex",StringComparison.Ordinal)
                        ?CompileTexture(model):CompileLevel(model);
                    WriteComplete(stage,name,package);
                    saved.Add(name);
                    warning |= budget>=8*1024*1024;
                    report.Add($"Saved   {name}   {package.Length:N0} bytes   package plus texture payload {budget:N0} bytes\n{log}");
                    if(skinLoss!=null&&skinLoss.TryGetValue(name,out double loss))
                        report.Add($"Skinning kept up to four bones per vertex. The largest share of weight discarded on one vertex was {loss:P2}.");
                }
                catch(Exception ex) when(ex is not OutOfMemoryException)
                {
                    failed[name]=ex.Message;
                }
            }
            if(saved.Count==0)return new(null,saved,failed,false);
            report.AddRange(failed.Select(item=>$"Failed   {item.Key}   {item.Value}"));
            string? reportError=null;
            try{WriteComplete(stage,"Export.txt",Encoding.UTF8.GetBytes(string.Join(Environment.NewLine,report)+Environment.NewLine));}
            catch(Exception ex) when(ex is IOException or UnauthorizedAccessException){reportError=ex.Message;}
            var folder=Path.Combine(destination,"TexelDolphin-"+DateTime.Now.ToString("yyyyMMdd-HHmmss")+"-"+Guid.NewGuid().ToString("N")[..4]);
            Directory.Move(stage,folder);
            return new(folder,saved,failed,warning,reportError);
        }
        finally
        {
            if(Directory.Exists(stage))Directory.Delete(stage,true);
        }
    }

    static void WriteComplete(string stage,string name,byte[] data)
    {
        var partial=Path.Combine(stage,Guid.NewGuid().ToString("N")+".tmp");
        try
        {
            File.WriteAllBytes(partial,data);
            File.Move(partial,Path.Combine(stage,name));
        }
        finally{File.Delete(partial);}
    }

    string RunCompiler(ProcessStartInfo info)
    {
        using var process=Process.Start(info) ?? throw new IOException("Cannot start the asset compiler.");
        var errors=process.StandardError.ReadToEndAsync();
        if(!process.WaitForExit(120000))
        {
            process.Kill(true);
            process.WaitForExit();
            throw new TimeoutException("Compilation timed out.");
        }
        string log=errors.GetAwaiter().GetResult().Trim();
        if(process.ExitCode!=0)
        {
            if(!approximate&&(log.Contains("normalTexture")||log.Contains("PBR material requires")))
                log+="\nBake the unsupported effects or enable Approximate PBR to use diffuse shading.";
            throw new InvalidDataException(log.Length>0?log:$"Compiler exited with code {process.ExitCode}.");
        }
        return log;
    }

    (byte[] package,long budget,string log) CompileTexture(byte[] png)
    {
        if(png.Length<33||png.Length>8*1024*1024||
            !png.AsSpan(0,8).SequenceEqual(new byte[]{137,80,78,71,13,10,26,10})||
            !png.AsSpan(12,4).SequenceEqual("IHDR"u8)||
            BinaryPrimitives.ReadUInt32BigEndian(png.AsSpan(16)) is <1 or >1024||
            BinaryPrimitives.ReadUInt32BigEndian(png.AsSpan(20)) is <1 or >1024)
            throw new InvalidDataException("Expected a GX-sized PNG.");
        var temp=Directory.CreateTempSubdirectory("texeldolphin-");
        try
        {
            string input=Path.Combine(temp.FullName,"input.png"),output=Path.Combine(temp.FullName,"output.dndtex");
            File.WriteAllBytes(input,png);
            var info=new ProcessStartInfo(Path.Combine(AppContext.BaseDirectory,"DolphinDotNet.Assets"+(OperatingSystem.IsWindows()?".exe":"")))
            {
                UseShellExecute=false,CreateNoWindow=true,RedirectStandardError=true,
                ArgumentList={"texture",input,output}
            };
            if(mips!=1)info.ArgumentList.Add("--mipmaps");
            string log=RunCompiler(info);
            byte[] data=File.ReadAllBytes(output);
            if(data.Length<32||!data.AsSpan(0,4).SequenceEqual("DNTX"u8)||
                BinaryPrimitives.ReadUInt32LittleEndian(data.AsSpan(20))!=data.Length-32)
                throw new InvalidDataException("Invalid DolphinDotNet texture header.");
            return (data,data.Length,log);
        }
        finally{temp.Delete(true);}
    }

    (byte[] package,long budget,string log) CompileLevel(byte[] model)
    {
        var eyes=CheckEmbedded(model,out bool needsGx,out byte[]? tints);
        // Keep compiler output isolated even when a previous process failed.
        var temp=Directory.CreateTempSubdirectory("texeldolphin-");
        try
        {
            string input=Path.Combine(temp.FullName,"input.glb"),output=Path.Combine(temp.FullName,"output.dndmodel");
            File.WriteAllBytes(input,model);
            var info=new ProcessStartInfo(Path.Combine(AppContext.BaseDirectory,"DolphinDotNet.Assets"+(OperatingSystem.IsWindows()?".exe":"")))
            {
                UseShellExecute=false,CreateNoWindow=true,RedirectStandardError=true,
                ArgumentList={"model",input,output,"--texture-limit",limit.ToString(),"--mip-levels",mips.ToString()}
            };
            if(approximate) info.ArgumentList.Add("--allow-material-approximation");
            else if(needsGx) info.ArgumentList.Add("--compile-gx-materials");
            string log=RunCompiler(info);
            if(needsGx&&!approximate)log="Native GX materials (DNMD v2)\n"+log;
            byte[] package=File.ReadAllBytes(output);
            int Word(int i)=>BinaryPrimitives.ReadInt32BigEndian(package.AsSpan(i,4));
            if(Word(0)!=0x444e444d||Word(8)!=package.Length||Word(12)!=6)throw new InvalidDataException("Invalid DolphinDotNet model header.");
            int section=Word(68),n=Word(section),pos=section+4;
            long budget=package.Length;
            for(int i=0;i<n;i++){
                int bytes=Word(pos+24);budget+=bytes;pos+=28+bytes;
            }
            if(eyes!=null)
            {
                if(package.Length+96>16*1024*1024)throw new InvalidDataException("Eye record exceeds the model limit.");
                int nodes=Word(Word(20));
                if(BinaryPrimitives.ReadUInt16BigEndian(eyes.AsSpan(30))>=nodes||
                    eyes[34]>0&&BinaryPrimitives.ReadUInt16BigEndian(eyes.AsSpan(32))>=nodes)
                    throw new InvalidDataException("Eye attachment joint missing in the compiled model.");
                int offset=package.Length;
                Array.Resize(ref package,offset+96);
                eyes.CopyTo(package,offset);
                BinaryPrimitives.WriteInt32BigEndian(package.AsSpan(8),package.Length);
                budget+=96;
            }
            if(tints!=null)
            {
                if(package.Length+128>16*1024*1024)throw new InvalidDataException("Tint record exceeds the model limit.");
                int offset=package.Length;
                Array.Resize(ref package,offset+128);
                tints.CopyTo(package,offset);
                BinaryPrimitives.WriteInt32BigEndian(package.AsSpan(8),package.Length);
                budget+=128;
            }
            return (package,budget,log);
        }
        finally{temp.Delete(true);}
    }

    static void ValidateTints(byte[] bytes)
    {
        static void Invalid()=>throw new InvalidDataException("Invalid approved tint record.");
        if(bytes.Length!=128||!bytes.AsSpan(0,4).SequenceEqual("TNT1"u8))Invalid();
        uint hash=2166136261;
        foreach(byte b in bytes.AsSpan(0,124))hash=unchecked((hash^b)*16777619);
        if(hash!=BinaryPrimitives.ReadUInt32BigEndian(bytes.AsSpan(124)))Invalid();
        for(int i=4;i<116;i+=16)
        {
            if(bytes.AsSpan(i,16).IndexOfAnyExcept((byte)0)<0)continue;
            if(bytes[i+3]==0||bytes[i+4]==0)Invalid();
            bool padding=false;
            foreach(byte c in bytes.AsSpan(i+4,12))
            {
                if(c==0)padding=true;
                else if(padding||c<32||c>126)Invalid();
            }
        }
        if(bytes.AsSpan(116,8).IndexOfAnyExcept((byte)0)>=0)Invalid();
    }

    static byte[]? CheckEmbedded(byte[] data,out bool needsGx,out byte[]? tints)
    {
        if(data.Length<24 || !data.AsSpan(0,4).SequenceEqual("glTF"u8))throw new InvalidDataException("Expected GLB.");
        int length=BinaryPrimitives.ReadInt32LittleEndian(data.AsSpan(12,4));
        using var doc=JsonDocument.Parse(data.AsMemory(20,length));
        // Inspect the actual exported level. Only secondary maps and emission
        // need the newer material records. Keep ordinary diffuse files on v1.
        needsGx=doc.RootElement.TryGetProperty("materials",out var materials)&&materials.EnumerateArray().Any(m=>
            m.TryGetProperty("emissiveTexture",out _)||m.TryGetProperty("occlusionTexture",out _)||
            m.TryGetProperty("emissiveFactor",out var color)&&color.EnumerateArray().Any(c=>c.GetSingle()>0));
        foreach(string key in new[]{"buffers","images"})
            if(doc.RootElement.TryGetProperty(key,out var refs))
                foreach(var item in refs.EnumerateArray())
                    if(item.TryGetProperty("uri",out _))throw new InvalidDataException("Export requires embedded buffers and images.");
        tints=null;
        if(!doc.RootElement.GetProperty("asset").TryGetProperty("extras",out var extras))return null;
        if(extras.TryGetProperty("dndTints",out var palette))
        {
            tints=palette.GetBytesFromBase64();
            ValidateTints(tints);
        }
        if(!extras.TryGetProperty("animalTownEyes",out var profile))return null;
        var bytes=profile.GetBytesFromBase64();
        if(bytes.Length!=96||!bytes.AsSpan(0,4).SequenceEqual("ATEY"u8)||bytes[4]!=1||bytes[6] is 0 or >22)
            throw new InvalidDataException("Invalid villager eye record.");
        uint hash=2166136261;
        foreach(byte b in bytes.AsSpan(0,92))hash=unchecked((hash^b)*16777619);
        if(hash!=BinaryPrimitives.ReadUInt32BigEndian(bytes.AsSpan(92)))throw new InvalidDataException("Damaged eye record.");
        return bytes;
    }
}
