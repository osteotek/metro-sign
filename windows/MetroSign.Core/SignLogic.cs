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
    /// <summary>Colour of palette index 1 (the text), as "#RRGGBB".</summary>
    public string TextColor { get; }
    /// <summary>Colour of palette index 2 (the line badge), as "#RRGGBB". Set by Configure.</summary>
    public string LineColor { get; private set; } = "#2FB5D2";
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
        TextColor = _engine.Evaluate("MetroSign.textColor").AsString();
        Configure(null, null);
    }

    /// <summary>
    /// Chooses the station. Unknown values fall back to the default. <paramref name="fixedCountdown"/>
    /// freezes the countdown for testing: "MM:SS", or "none" for the arrival screen.
    /// </summary>
    public void Configure(string? line, string? station, string? fixedCountdown = null)
    {
        _engine.SetValue("__line", line ?? "");
        _engine.SetValue("__station", station ?? "");
        _engine.SetValue("__fixed", fixedCountdown ?? "");
        var chosen = _engine.Evaluate("MetroSign.configure({ line: __line, station: __station, fixed: __fixed || undefined })").AsObject();
        Line = chosen.Get("line").AsString();
        Station = chosen.Get("station").AsString();
        LineColor = chosen.Get("color").AsString();
    }

    /// <summary>
    /// Reads the LED matrix for a moment in time into <paramref name="leds"/> (Width × Height palette
    /// indices: 0 off, 1 text, 2 line colour). Returns whether it changed.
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
