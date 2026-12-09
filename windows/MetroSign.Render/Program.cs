// Renders a sign to PNG files with the same logic and renderer the Windows screen saver uses,
// so both can be checked on any machine.
//
//   dotnet run --project windows/MetroSign.Render -c Release -- OUT.png [WIDTH HEIGHT [FIXED [TIME]]]
//
// FIXED freezes the sign ("02:48", "none" for a train at the platform, "closed" for the hours
// with no trains, "run" to leave it running);
// TIME is the moment shown, e.g. 2026-12-03T19:11:42Z. With SOAK=N in the environment it then
// steps N thirtieths of a second and reports timings. SETTINGS holds stored settings as
// "Name=value;Name=value" (the names the saver keeps in the registry, e.g. "Sign=nyc;Nyc.station=South Ferry")
// and DISPLAY the display number to render for. With LIVE=1, and settings that ask for live data, it
// fetches that data once first, as the saver does, and says what the sign made of it.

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
logic.Configure(stored, display, fixedCountdown);
if (Environment.GetEnvironmentVariable("LIVE") == "1")
{
    if (logic.LiveUrls.Count == 0) Console.WriteLine("live: these settings ask for none");
    else
    {
        var bodies = await LiveFetcher.FetchAsync(logic.LiveUrls);
        var note = bodies is null ? "could not be fetched" : logic.Feed(bodies, now);
        Console.WriteLine($"live: {string.Join(", ", logic.LiveUrls)} every {logic.LiveInterval} s: {(bodies is null ? note : $"{bodies.Sum(b => b.Length)} bytes, {(note.Length == 0 ? "taken by the sign" : note)}")}");
    }
}
clock.Restart();
var renderer = new SignRenderer(width, height, logic.Width, logic.Height, logic.Palette, logic.Housing);
var housingMs = clock.ElapsedMilliseconds;
var leds = new byte[logic.Width * logic.Height];
logic.Frame(now, leds);
clock.Restart();
var dirty = renderer.Update(leds, logic.Hands);
Console.WriteLine($"{width} × {height}: logic {logicMs} ms, housing {housingMs} ms, first frame {clock.ElapsedMilliseconds} ms, changed area {dirty.Width} × {dirty.Height}; {logic.Sign} {logic.Line} {logic.Station}; {logic.Width} × {logic.Height} LEDs; {logic.Palette.Count} colours");
// A settings dialog's choices survive being stored and read back: the shared station, a
// display's own, and every option as the dialog shows it.
using (var shown = logic.Dialog(stored, 2))
{
    var sign = shown.RootElement.GetProperty("sign").GetString()!;
    var groups = shown.RootElement.GetProperty("groups");
    var other = groups[0].GetProperty("stations")[1].GetString()!;
    var places = new List<(string, string)?> { (logic.Line, logic.Station), null, (groups[0].GetProperty("id").GetString()!, other) };
    var values = shown.RootElement.GetProperty("options").EnumerateArray().ToDictionary(o => o.GetProperty("key").GetString()!, o => o.GetProperty("value").GetString()!);
    var (set, remove) = logic.Storing(sign, places, values);
    if (remove.Any(set.ContainsKey)) throw new InvalidOperationException("a name is both stored and forgotten");
    var (line, station) = (logic.Line, logic.Station);
    logic.Configure(set, 2);
    if (logic.Station != other) throw new InvalidOperationException($"display 2 shows {logic.Station}, not its own {other}");
    logic.Configure(set, 1, fixedCountdown);
    if (logic.Sign != sign || logic.Line != line || logic.Station != station) throw new InvalidOperationException($"settings changed when stored and read back: {sign} {line} {station} → {logic.Sign} {logic.Line} {logic.Station}");
    using var again = logic.Dialog(set, 2);
    var back = again.RootElement.GetProperty("options").EnumerateArray().ToDictionary(o => o.GetProperty("key").GetString()!, o => o.GetProperty("value").GetString()!);
    if (!values.OrderBy(v => v.Key).SequenceEqual(back.OrderBy(v => v.Key))) throw new InvalidOperationException("options changed when stored and read back");
    logic.Configure(stored, display, fixedCountdown);
}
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
        var area = renderer.Update(leds, logic.Hands);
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
