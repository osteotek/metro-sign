using System.Globalization;
using System.Reflection;
using Jint;
using Jint.Native;

namespace MetroSign;

/// <summary>
/// The sign's fonts, layout and train simulation: the web page's own JavaScript (metro-sign.js,
/// bundled from ../../src) run in the Jint interpreter.
/// </summary>
public sealed class SignLogic
{
    private static readonly TimeSpan Moscow = TimeSpan.FromHours(3); // no daylight saving since 2014

    private readonly Engine _engine = new();

    public int Width { get; }
    public int Height { get; }
    /// <summary>
    /// The colour of every palette index the frames use, as "#RRGGBB" ("" for index 0, an unlit
    /// LED): the text, the line badge, then the car-load colours. Set by Configure.
    /// </summary>
    public IReadOnlyList<string> Palette { get; private set; } = [];
    public string Line { get; private set; } = "";
    public string Station { get; private set; } = "";
    /// <summary>True while the train strip is moving: ask for frames often, not once a second.</summary>
    public bool Sliding { get; private set; }

    public SignLogic()
    {
        using var stream = Assembly.GetExecutingAssembly().GetManifestResourceStream("metro-sign.js")
            ?? throw new InvalidOperationException("metro-sign.js is not embedded in the assembly");
        using var reader = new StreamReader(stream);
        _engine.Execute(reader.ReadToEnd());
        Width = (int)_engine.Evaluate("MetroSign.width").AsNumber();
        Height = (int)_engine.Evaluate("MetroSign.height").AsNumber();
        Configure(new SaverOptions());
    }

    /// <summary>
    /// Applies the settings. Unknown lines or stations fall back to the default.
    /// <paramref name="fixedCountdown"/> freezes the sign for testing: "MM:SS", "closed", or "none" for
    /// the arrival screen.
    /// </summary>
    public void Configure(SaverOptions options, string? fixedCountdown = null)
    {
        _engine.SetValue("__line", options.Line ?? "");
        _engine.SetValue("__station", options.Station ?? "");
        _engine.SetValue("__headway", options.Headway);
        _engine.SetValue("__hours", options.Hours);
        _engine.SetValue("__brightness", options.Brightness);
        _engine.SetValue("__languages", options.Languages);
        _engine.SetValue("__arrival", options.ArrivalMessage ? "message" : "blank");
        _engine.SetValue("__cars", options.Cars);
        _engine.SetValue("__fixed", fixedCountdown ?? "");
        var chosen = _engine.Evaluate(
            "MetroSign.configure({ line: __line, station: __station, headway: __headway, hours: __hours, brightness: __brightness, languages: __languages, " +
            "arrival: __arrival, cars: __cars, fixed: __fixed || undefined })").AsObject();
        Line = chosen.Get("line").AsString();
        Station = chosen.Get("station").AsString();
        Palette = chosen.Get("palette").AsArray().Select(c => c.AsString()).ToArray();
    }

    /// <summary>
    /// Reads the LED matrix for a moment in time into <paramref name="leds"/> (Width × Height palette
    /// indices into Palette, 0 being off). Returns whether it changed.
    /// </summary>
    public bool Frame(DateTimeOffset now, byte[] leds)
    {
        // Jint has no time zone data, so the Moscow date and time are worked out here.
        var local = now.ToOffset(Moscow);
        _engine.SetValue("__now", (double)now.ToUnixTimeMilliseconds());
        _engine.SetValue("__date", local.ToString("dd.MM.yyyy", CultureInfo.InvariantCulture));
        _engine.SetValue("__time", local.ToString("HH:mm", CultureInfo.InvariantCulture));
        var result = _engine.Evaluate("MetroSign.frame(__now, __date, __time)").AsObject();
        Sliding = result.Get("sliding").AsBoolean();
        var data = result.Get("data").AsUint8Array();
        if (data.Length != leds.Length) throw new InvalidOperationException($"expected {leds.Length} LEDs, got {data.Length}");
        if (data.AsSpan().SequenceEqual(leds)) return false;
        data.CopyTo(leds, 0);
        return true;
    }

    /// <summary>Every line with its stations (Russian names), for the settings dialog.</summary>
    public IReadOnlyList<(string Id, string Name, string[] Stations)> Lines()
    {
        var lines = new List<(string, string, string[])>();
        foreach (var item in _engine.Evaluate("MetroSign.lines()").AsArray())
        {
            var line = item.AsObject();
            var stations = line.Get("stations").AsArray().Select(s => s.AsString()).ToArray();
            lines.Add((line.Get("id").AsString(), line.Get("name").AsString(), stations));
        }
        return lines;
    }
}
