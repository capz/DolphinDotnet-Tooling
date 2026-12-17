using System.Text.Json;
foreach (var file in args.Skip(1))
{
    var job=JsonSerializer.Deserialize<ExportJob>(File.ReadAllText(file));
    Console.WriteLine(JsonSerializer.Serialize(job!.Compile(args[0])));
}
