using System.Globalization;
using System.Text.Json;

namespace MetroSign;

/// <summary>
/// The box around a sign's LED matrix, in LED pitches, as the sign's own module describes it
/// (src/signs/*/index.js). The renderer draws whatever it says; nothing here belongs to one sign.
/// </summary>
public sealed class Housing
{
    public float Width = 284, Height = 134;                       // the whole footprint, for fitting it to the screen
    public float PanelX = 14, PanelY = 13;                        // the LED matrix
    public float FrontX, FrontY, FrontW = 284, FrontH = 124, Radius = 21;   // the glass front
    public (float X, float Y, float W, float H, float Radius)? Box;         // the steel box behind it
    public (float Y, float Height)? Arm;                          // a bracket arm to the wall on the left
    public (float[] X, float Width)? Poles;                       // poles up to the ceiling
    public bool Pins;                                             // the two pictograms under the screen
    public (float X, float Y)[] Ceiling = [], Glint = [];         // reflections, from the front's corner
    public (float X0, float Y0, float X1, float Y1)[] Seams = [];
    public float Gap = 0.2f, Corner = 0.28f, UnlitAlpha = 0.35f;  // the LED dots
    public int Unlit = 0x111216, Back = 0x040405;
    public int? FrontColor;                                       // a painted metal face instead of black glass
    public (float X, float Y, float W, float H)[]? Windows;       // where the matrix has LEDs, in LEDs; null: everywhere
    /// <summary>Words printed on the box: where each goes, its colour, and its picture of one bit a pixel.</summary>
    public (float X, float Y, float W, float H, int Color, int PictureWidth, int PictureHeight, bool[] Bits)[] Labels = [];
    /// <summary>An analogue clock in a box of its own beside the display: see src/core/analog-clock.js.</summary>
    public (float X, float Y, float W, float H, float Cx, float Cy, float Radius, int Dial, int Ink, (float X, float Y)[][] Marks)? Clock;

    public static Housing Parse(JsonElement e)
    {
        static float N(JsonElement e, string name) => e.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.Number ? v.GetSingle() : 0;
        static JsonElement? Object(JsonElement e, string name) => e.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.Object ? v : null;
        static IEnumerable<float[]> Rows(JsonElement e, string name) =>
            e.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.Array
                ? v.EnumerateArray().Select(row => row.EnumerateArray().Select(n => n.GetSingle()).ToArray())
                : [];
        static int Hex(JsonElement e, string name, int fallback) =>
            e.TryGetProperty(name, out var v) && v.GetString() is { Length: 7 } text
            && int.TryParse(text.AsSpan(1), NumberStyles.HexNumber, CultureInfo.InvariantCulture, out var rgb) ? rgb : fallback;

        var h = new Housing { Width = N(e, "width"), Height = N(e, "height") };
        if (Object(e, "panel") is { } panel) (h.PanelX, h.PanelY) = (N(panel, "x"), N(panel, "y"));
        if (Object(e, "front") is { } front) (h.FrontX, h.FrontY, h.FrontW, h.FrontH, h.Radius) = (N(front, "x"), N(front, "y"), N(front, "width"), N(front, "height"), N(front, "radius"));
        if (Object(e, "front") is { } painted && painted.TryGetProperty("color", out var paint) && paint.ValueKind == JsonValueKind.String) h.FrontColor = Hex(painted, "color", 0);
        if (e.TryGetProperty("windows", out var windows) && windows.ValueKind == JsonValueKind.Array)
            h.Windows = windows.EnumerateArray().Select(w => (N(w, "x"), N(w, "y"), N(w, "width"), N(w, "height"))).ToArray();
        if (Object(e, "clock") is { } clock && Object(clock, "box") is { } clockBox)
        {
            (float X, float Y)[][] bars = clock.TryGetProperty("marks", out var list) && list.ValueKind == JsonValueKind.Array
                ? list.EnumerateArray().Select(bar => bar.EnumerateArray().Select(p => (p[0].GetSingle(), p[1].GetSingle())).ToArray()).ToArray()
                : [];
            h.Clock = (N(clockBox, "x"), N(clockBox, "y"), N(clockBox, "width"), N(clockBox, "height"), N(clock, "cx"), N(clock, "cy"), N(clock, "radius"), Hex(clock, "dial", 0xFFFFFF), Hex(clock, "ink", 0), bars);
        }
        if (e.TryGetProperty("labels", out var labels) && labels.ValueKind == JsonValueKind.Array)
        {
            h.Labels = labels.EnumerateArray().Where(l => l.TryGetProperty("picture", out _)).Select(l =>
            {
                // The picture is kept as runs: see src/core/picture.js.
                var picture = l.GetProperty("picture");
                int w = (int)N(picture, "width"), ph = (int)N(picture, "height");
                var bits = new bool[Math.Max(0, w * ph)];
                var rows = (picture.GetProperty("runs").GetString() ?? "").Split(',');
                for (var y = 0; y < Math.Min(ph, rows.Length); y++)
                {
                    int x = 0;
                    var lit = false;
                    foreach (var run in rows[y].Split(' ', StringSplitOptions.RemoveEmptyEntries))
                    {
                        var count = int.Parse(run, CultureInfo.InvariantCulture);
                        if (lit) for (var i = x; i < Math.Min(w, x + count); i++) bits[y * w + i] = true;
                        x += count;
                        lit = !lit;
                    }
                }
                return (N(l, "x"), N(l, "y"), N(l, "width"), N(l, "height"), Hex(l, "color", 0xFFFFFF), w, ph, bits);
            }).ToArray();
        }
        if (Object(e, "box") is { } box) h.Box = (N(box, "x"), N(box, "y"), N(box, "width"), N(box, "height"), N(box, "radius"));
        if (Object(e, "mount") is { } mount)
        {
            var kind = mount.TryGetProperty("kind", out var k) ? k.GetString() : null;
            if (kind == "arm") h.Arm = (N(mount, "y"), N(mount, "height"));
            if (kind == "poles") h.Poles = (mount.GetProperty("x").EnumerateArray().Select(x => x.GetSingle()).ToArray(), N(mount, "width"));
        }
        h.Pins = e.TryGetProperty("marks", out var marks) && marks.ValueKind == JsonValueKind.String && marks.GetString() == "pins";
        if (Object(e, "reflection") is { } reflection)
        {
            h.Ceiling = Rows(reflection, "ceiling").Where(p => p.Length >= 2).Select(p => (p[0], p[1])).ToArray();
            h.Glint = Rows(reflection, "glint").Where(p => p.Length >= 2).Select(p => (p[0], p[1])).ToArray();
            h.Seams = Rows(reflection, "seams").Where(p => p.Length >= 4).Select(p => (p[0], p[1], p[2], p[3])).ToArray();
        }
        if (Object(e, "led") is { } led)
        {
            (h.Gap, h.Corner, h.UnlitAlpha) = (N(led, "gap"), N(led, "corner"), N(led, "unlitAlpha"));
            h.Unlit = Hex(led, "unlit", h.Unlit);
            h.Back = Hex(led, "back", h.Back);
        }
        return h;
    }
}
