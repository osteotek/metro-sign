using System.Reflection;
using System.Text;
using System.Text.Json;
using Jint;

namespace MetroSign;

/// <summary>
/// The signs themselves — fonts, layout, trains, settings, the shape of the housing: the web
/// page's own JavaScript (metro-sign.js, bundled from ../../src and ../../saver/entry.js) run
/// in the Jint interpreter. Nothing in this project knows about any one sign.
///
/// Settings are names and text values. The script decides what they mean; its names start
/// with a small letter ("line", "nyc.station"), and on Windows they are kept with a capital
/// ("Line", "Nyc.station"), as earlier versions kept them.
/// </summary>
public sealed class SignLogic
{
    private readonly Engine _engine = new();

    public int Width { get; private set; }
    public int Height { get; private set; }
    /// <summary>The box around the LED matrix, for the renderer.</summary>
    public Housing Housing { get; private set; } = new();
    /// <summary>The colour of every palette index the frames use, as "#RRGGBB" ("" for index 0, an unlit LED).</summary>
    public IReadOnlyList<string> Palette { get; private set; } = [];
    public string Sign { get; private set; } = "";
    public string Line { get; private set; } = "";
    public string Station { get; private set; } = "";
    /// <summary>True while something on the sign is moving: ask for frames often, not once a second.</summary>
    public bool Sliding { get; private set; }
    /// <summary>The hands of the clock beside the sign, where its housing has one: polygons in LED pitches from the housing's corner.</summary>
    public (float X, float Y)[][] Hands { get; private set; } = [];
    private string _clockKey = "";
    /// <summary>
    /// Live data, where the settings ask for it and the sign has it: the addresses to fetch every
    /// LiveInterval seconds (see LiveFetcher) and hand to Feed. Empty otherwise.
    /// </summary>
    public IReadOnlyList<string> LiveUrls { get; private set; } = [];
    public int LiveInterval { get; private set; } = 30;

    public SignLogic()
    {
        using var stream = Assembly.GetExecutingAssembly().GetManifestResourceStream("metro-sign.js")
            ?? throw new InvalidOperationException("metro-sign.js is not embedded in the assembly");
        using var reader = new StreamReader(stream);
        _engine.Execute(reader.ReadToEnd());
        Configure(new Dictionary<string, string>());
    }

    /// <summary>
    /// Shows what the stored settings ask for on a display (1, 2, …). Anything unknown falls back
    /// to the sign's default. <paramref name="fixedCountdown"/> freezes the sign for testing:
    /// "MM:SS", "none" for a train at the platform, "closed" for the hours with no trains.
    /// </summary>
    public void Configure(IReadOnlyDictionary<string, string> stored, int display = 1, string? fixedCountdown = null)
    {
        _engine.SetValue("__stored", ToScript(stored));
        _engine.SetValue("__display", display);
        _engine.SetValue("__fixed", fixedCountdown ?? "");
        using var chosen = JsonDocument.Parse(_engine.Evaluate("JSON.stringify(MetroSign.configure(JSON.parse(__stored), __display, __fixed))").AsString());
        var root = chosen.RootElement;
        Sign = root.GetProperty("sign").GetString() ?? "";
        Line = root.GetProperty("line").GetString() ?? "";
        Station = root.GetProperty("station").GetString() ?? "";
        Width = root.GetProperty("width").GetInt32();
        Height = root.GetProperty("height").GetInt32();
        Housing = Housing.Parse(root.GetProperty("housing"));
        Palette = root.GetProperty("palette").EnumerateArray().Select(c => c.GetString() ?? "").ToArray();
        LiveUrls = [];
        if (root.TryGetProperty("live", out var live) && live.ValueKind == JsonValueKind.Object)
        {
            LiveUrls = live.GetProperty("urls").EnumerateArray().Select(u => u.GetString() ?? "").ToArray();
            LiveInterval = Math.Max(10, live.GetProperty("interval").GetInt32());
        }
    }

    /// <summary>
    /// Hands the sign what was fetched from LiveUrls, in the same order. Returns "" if the sign took
    /// it, or why not; either way the sign goes on.
    /// </summary>
    public string Feed(IReadOnlyList<byte[]> bodies, DateTimeOffset now)
    {
        using var buffer = new MemoryStream();
        using (var json = new Utf8JsonWriter(buffer))
        {
            json.WriteStartArray();
            foreach (var body in bodies) json.WriteBase64StringValue(body);
            json.WriteEndArray();
        }
        _engine.SetValue("__bodies", Encoding.UTF8.GetString(buffer.ToArray()));
        _engine.SetValue("__now", (double)now.ToUnixTimeMilliseconds());
        return _engine.Evaluate("MetroSign.feed(JSON.parse(__bodies), __now)").AsString();
    }

    /// <summary>
    /// Reads the LED matrix for a moment in time into <paramref name="leds"/> (Width × Height palette
    /// indices into Palette, 0 being off). Returns whether it changed.
    /// </summary>
    public bool Frame(DateTimeOffset now, byte[] leds)
    {
        _engine.SetValue("__now", (double)now.ToUnixTimeMilliseconds());
        var result = _engine.Evaluate("MetroSign.frame(__now)").AsObject();
        Sliding = result.Get("sliding").AsBoolean();
        var data = result.Get("data").AsUint8Array();
        if (data.Length != leds.Length) throw new InvalidOperationException($"expected {leds.Length} LEDs, got {data.Length}");
        // A clock's hands count as a change too, when they have moved.
        var moved = false;
        var clock = result.Get("clock");
        if (clock.IsObject() && clock.AsObject().Get("key").ToString() is var key && key != _clockKey)
        {
            _clockKey = key;
            _engine.SetValue("__clock", clock);
            using var hands = JsonDocument.Parse(_engine.Evaluate("JSON.stringify(__clock.hands)").AsString());
            Hands = hands.RootElement.EnumerateArray().Select(hand => hand.EnumerateArray().Select(p => (p[0].GetSingle(), p[1].GetSingle())).ToArray()).ToArray();
            moved = true;
        }
        if (data.AsSpan().SequenceEqual(leds)) return moved;
        data.CopyTo(leds, 0);
        return true;
    }

    /// <summary>
    /// What a settings dialog shows for a sign (the stored one unless <paramref name="sign"/> names
    /// another): see dialog() in saver/entry.js for the shape.
    /// </summary>
    public JsonDocument Dialog(IReadOnlyDictionary<string, string> stored, int displays, string? sign = null)
    {
        _engine.SetValue("__stored", ToScript(stored));
        _engine.SetValue("__displays", displays);
        _engine.SetValue("__sign", sign ?? "");
        return JsonDocument.Parse(_engine.Evaluate("JSON.stringify(MetroSign.dialog(JSON.parse(__stored), __displays, __sign || undefined))").AsString());
    }

    /// <summary>
    /// A sign's choices as they are for a station, by option key, each a list of values with their
    /// labels: see wording() in saver/entry.js.
    /// </summary>
    public Dictionary<string, List<(string Value, string Label)>> Wording(string sign, string group, string station)
    {
        _engine.SetValue("__sign", sign);
        _engine.SetValue("__group", group);
        _engine.SetValue("__station", station);
        using var lists = JsonDocument.Parse(_engine.Evaluate("JSON.stringify(MetroSign.wording(__sign, __group, __station))").AsString());
        return lists.RootElement.EnumerateObject().ToDictionary(
            option => option.Name,
            option => option.Value.EnumerateArray().Select(choice => (choice.GetProperty("value").GetString() ?? "", choice.GetProperty("label").GetString() ?? "")).ToList());
    }

    /// <summary>
    /// What to keep after a dialog is accepted: the names to store with their values, and the
    /// names to forget. <paramref name="places"/> is the shared station first, then each
    /// display's own (null where it has none).
    /// </summary>
    public (Dictionary<string, string> Set, List<string> Remove) Storing(string sign, IReadOnlyList<(string Group, string Station)?> places, IReadOnlyDictionary<string, string> values)
    {
        using var buffer = new MemoryStream();
        using (var json = new Utf8JsonWriter(buffer))
        {
            json.WriteStartArray();
            foreach (var place in places)
            {
                if (place is not { } own) { json.WriteNullValue(); continue; }
                json.WriteStartObject();
                json.WriteString("group", own.Group);
                json.WriteString("station", own.Station);
                json.WriteEndObject();
            }
            json.WriteEndArray();
        }
        _engine.SetValue("__sign", sign);
        _engine.SetValue("__places", Encoding.UTF8.GetString(buffer.ToArray()));
        _engine.SetValue("__values", Json(values));
        using var kept = JsonDocument.Parse(_engine.Evaluate("JSON.stringify(MetroSign.storing(__sign, JSON.parse(__places), JSON.parse(__values)))").AsString());
        var set = kept.RootElement.GetProperty("set").EnumerateObject().ToDictionary(p => StoredName(p.Name), p => p.Value.GetString() ?? "");
        var remove = kept.RootElement.GetProperty("remove").EnumerateArray().Select(n => StoredName(n.GetString() ?? "")).ToList();
        return (set, remove);
    }

    /// <summary>A script's name as Windows keeps it: with a capital first letter.</summary>
    public static string StoredName(string name) => name.Length == 0 ? name : char.ToUpperInvariant(name[0]) + name[1..];

    /// <summary>Stored values as JSON for the script, under the script's own names.</summary>
    private static string ToScript(IReadOnlyDictionary<string, string> stored) =>
        Json(stored.Where(pair => pair.Key.Length > 0).ToDictionary(pair => char.ToLowerInvariant(pair.Key[0]) + pair.Key[1..], pair => pair.Value));

    private static string Json(IReadOnlyDictionary<string, string> values)
    {
        using var buffer = new MemoryStream();
        using (var json = new Utf8JsonWriter(buffer))
        {
            json.WriteStartObject();
            foreach (var (name, value) in values) json.WriteString(name, value);
            json.WriteEndObject();
        }
        return Encoding.UTF8.GetString(buffer.ToArray());
    }
}
