using System.Text.Json;
foreach (var file in args.Skip(1))
{
    var job=JsonSerializer.Deserialize<ExportJob>(File.ReadAllText(file));
    Console.WriteLine(job!.Compile(args[0]));
}
