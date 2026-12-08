// Renders the sign to PNG files with the same logic and renderer the Windows screen saver uses,
// so both can be checked on any machine.
//
//   dotnet run --project windows/MetroSign.Render -c Release -- OUT.png [WIDTH HEIGHT [FIXED [TIME]]]
//
// FIXED freezes the sign ("02:48", "none" for the arrival screen, "closed" for the hours with no
// trains, "run" to leave it running);
// TIME is the moment shown, e.g. 2026-12-03T19:11:42Z. With SOAK=N in the environment it then
// steps N thirtieths of a second and reports timings. SETTINGS holds stored settings as
// "Name=value;Name=value" (the names the saver keeps in the registry) and DISPLAY the display
// number to render for.

using System.Buffers.Binary;
using System.Diagnostics;
using System.IO.Compression;
using MetroSign;

if (args.Length < 1)
{
    Console.Error.WriteLine("usage: MetroSign.Render OUT.png [WIDTH HEIGHT [FIXED [TIME]]]");
    return 2;
}
var width = args.Length > 1 ? int.Parse(args[1]) : 1920;
var height = args.Length > 2 ? int.Parse(args[2]) : 1080;
var fixedCountdown = args.Length > 3 && args[3] != "run" ? args[3] : null;
var now = args.Length > 4 ? DateTimeOffset.Parse(args[4]) : DateTimeOffset.UtcNow;

var clock = Stopwatch.StartNew();
var logic = new SignLogic();
var logicMs = clock.ElapsedMilliseconds;
var stored = (Environment.GetEnvironmentVariable("SETTINGS") ?? "")
    .Split(';', StringSplitOptions.RemoveEmptyEntries)
    .Select(pair => pair.Split('=', 2))
    .Where(pair => pair.Length == 2)
    .ToDictionary(pair => pair[0].Trim(), pair => pair[1].Trim());
var display = int.TryParse(Environment.GetEnvironmentVariable("DISPLAY"), out var number) ? number : 1;
var options = SaverOptions.Read(stored, display);
logic.Configure(options, fixedCountdown);
clock.Restart();
var renderer = new SignRenderer(width, height, logic.Width, logic.Height, logic.Palette);
var housingMs = clock.ElapsedMilliseconds;
var leds = new byte[logic.Width * logic.Height];
logic.Frame(now, leds);
clock.Restart();
var dirty = renderer.Update(leds);
Console.WriteLine($"{width} × {height}: logic {logicMs} ms, housing {housingMs} ms, first frame {clock.ElapsedMilliseconds} ms, changed area {dirty.Width} × {dirty.Height}; {logic.Line} {logic.Station}; {logic.Palette.Count} colours");
// Settings survive being stored and read back, for the shared station and a display's own.
var again = SaverOptions.Read(options.Write(new Dictionary<int, (string, string)> { [display] = (logic.Line, logic.Station), [display + 1] = ("1", "Сокольники") }), display);
if (again != options with { Line = options.Line ?? again.Line, Station = options.Station ?? again.Station }) throw new InvalidOperationException($"settings changed when stored and read back: {options} → {again}");
WritePng(args[0], renderer.Pixels, renderer.Width, renderer.Height);

if (int.TryParse(Environment.GetEnvironmentVariable("SOAK"), out var steps) && steps > 0)
{
    int redraws = 0, run = 0, longest = 0;
    long logicTicks = 0, drawTicks = 0, pixels = 0;
    var second = -1L;
    for (var i = 0; i < steps; i++)
    {
        var t = now.AddSeconds(i / 30.0);
        if (!logic.Sliding && t.ToUnixTimeSeconds() == second) { run = 0; continue; }
        second = t.ToUnixTimeSeconds();
        clock.Restart();
        var changed = logic.Frame(t, leds);
        logicTicks += clock.ElapsedTicks;
        if (!changed) { run = 0; continue; }
        clock.Restart();
        var area = renderer.Update(leds);
        drawTicks += clock.ElapsedTicks;
        pixels += (long)area.Width * area.Height;
        redraws++;
        longest = Math.Max(longest, ++run);
    }
    double ms(long ticks) => ticks * 1000.0 / Stopwatch.Frequency;
    Console.WriteLine($"soak: {steps / 30} s of sign time; {redraws} redraws; longest run {longest} frames; per redraw: logic {ms(logicTicks) / Math.Max(1, redraws):F1} ms, drawing {ms(drawTicks) / Math.Max(1, redraws):F1} ms over {pixels / Math.Max(1, redraws) / 1000} thousand pixels");
}
return 0;

static void WritePng(string path, int[] argb, int width, int height)
{
    using var file = File.Create(path);
    file.Write([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]);
    Span<byte> header = stackalloc byte[13];
    BinaryPrimitives.WriteInt32BigEndian(header, width);
    BinaryPrimitives.WriteInt32BigEndian(header[4..], height);
    header[8] = 8;
    header[9] = 2; // RGB
    Chunk(file, "IHDR", header);
    using var packed = new MemoryStream();
    using (var zlib = new ZLibStream(packed, CompressionLevel.Fastest, leaveOpen: true))
    {
        var row = new byte[1 + width * 3];
        for (var y = 0; y < height; y++)
        {
            for (var x = 0; x < width; x++)
            {
                var p = argb[y * width + x];
                row[1 + x * 3] = (byte)(p >> 16);
                row[2 + x * 3] = (byte)(p >> 8);
                row[3 + x * 3] = (byte)p;
            }
            zlib.Write(row);
        }
    }
    Chunk(file, "IDAT", packed.ToArray());
    Chunk(file, "IEND", []);
}

static void Chunk(Stream output, string type, ReadOnlySpan<byte> data)
{
    Span<byte> word = stackalloc byte[4];
    BinaryPrimitives.WriteInt32BigEndian(word, data.Length);
    output.Write(word);
    var body = new byte[4 + data.Length];
    System.Text.Encoding.ASCII.GetBytes(type, body);
    data.CopyTo(body.AsSpan(4));
    output.Write(body);
    var crc = 0xFFFFFFFFu;
    foreach (var b in body)
    {
        crc ^= b;
        for (var k = 0; k < 8; k++) crc = (crc & 1) != 0 ? 0xEDB88320u ^ (crc >> 1) : crc >> 1;
    }
    BinaryPrimitives.WriteUInt32BigEndian(word, ~crc);
    output.Write(word);
}
