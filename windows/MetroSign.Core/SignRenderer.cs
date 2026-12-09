namespace MetroSign;

/// <summary>
/// Draws the sign into a plain array of pixels: the LED dots, their glow, and the housing.
/// It is a small software renderer rather than a drawing library so that it behaves the same
/// on every platform and can be checked without Windows. The housing is the sign's own
/// (see Housing), in LED pitches ("u"); the drawing follows the web page's styles.css.
/// </summary>
public sealed class SignRenderer
{
    /// <summary>Opaque pixels, 0xFFRRGGBB, Width × Height, top row first.</summary>
    public int[] Pixels { get; }
    public int Width { get; }
    public int Height { get; }

    private readonly Housing _housing;
    private readonly int _cols, _rows;
    private readonly int _pitch;                 // pixels per LED
    private readonly int _originX, _originY;     // top-left of the housing
    private readonly int _panelLeft, _panelTop;  // top-left of the LED matrix
    private readonly int[] _backdrop;            // everything except the LEDs
    private readonly int[] _overlay;             // premultiplied ARGB over the LED matrix: reflections
    private readonly byte[] _shown;              // LEDs as last drawn (255 = not drawn yet)
    private readonly bool[] _hasLed;             // whether the matrix has an LED there (see Housing.Windows)
    private (float X, float Y)[][]? _hands;      // the clock's hands as last drawn
    private readonly float[] _glow;              // blurred lit LEDs, premultiplied RGBA per LED
    private readonly float[] _glowScratch;
    private int[][] _sprites = [];               // one LED cell per palette index
    private int[] _palette = [];
    private float _glowStrength;
    private float[] _kernel = [];

    /// <summary>
    /// How many times larger than a window the sign must be drawn to have at least one pixel per
    /// LED: 1 for a screen, more for the little preview box, whose picture is then scaled down.
    /// </summary>
    public static int Oversample(int width, int height, Housing housing)
    {
        var factor = 1;
        while (factor < 8 && Math.Min(width * factor * 0.94f / housing.Width, height * factor * 0.9f / housing.Height) < 1) factor++;
        return factor;
    }

    /// <param name="palette">Colour of every palette index as "#RRGGBB"; index 0 is an unlit LED.</param>
    public SignRenderer(int width, int height, int cols, int rows, IReadOnlyList<string> palette, Housing housing)
    {
        _housing = housing;
        Width = Math.Max(1, width);
        Height = Math.Max(1, height);
        _cols = cols;
        _rows = rows;
        var fit = Math.Min(Width * 0.94f / housing.Width, Height * 0.9f / housing.Height);
        _pitch = Math.Max(1, (int)MathF.Floor(fit));   // whole pixels per LED keeps the dots crisp
        // Half a pixel goes down and right, as it does on the page and in the Mac saver.
        _originX = (int)MathF.Round((Width - housing.Width * _pitch) / 2, MidpointRounding.AwayFromZero);
        _originY = (int)MathF.Round((Height - housing.Height * _pitch) / 2, MidpointRounding.AwayFromZero);
        _panelLeft = _originX + (int)housing.PanelX * _pitch;
        _panelTop = _originY + (int)housing.PanelY * _pitch;

        Pixels = new int[Width * Height];
        _backdrop = new int[Width * Height];
        _overlay = new int[cols * _pitch * rows * _pitch];
        _shown = new byte[cols * rows];
        // Where the housing has windows, only the LEDs inside them exist; the rest of the matrix is its face.
        _hasLed = new bool[cols * rows];
        for (var i = 0; i < _hasLed.Length; i++)
        {
            float cx = i % cols + 0.5f, cy = i / cols + 0.5f;
            _hasLed[i] = housing.Windows is not { } windows || windows.Any(w => cx > w.X && cx < w.X + w.W && cy > w.Y && cy < w.Y + w.H);
        }
        _glow = new float[cols * rows * 4];
        _glowScratch = new float[cols * rows * 4];
        Array.Fill(_shown, (byte)255);

        SetColors(palette);
        BuildGlowKernel();
        DrawBackdrop();
        Array.Copy(_backdrop, Pixels, Pixels.Length);
    }

    /// <summary>Changes the palette; the next Update redraws every LED.</summary>
    public void SetColors(IReadOnlyList<string> palette)
    {
        _palette = palette.Select(c => ParseColor(c, 0xFFFFFF)).ToArray();
        _sprites = _palette.Select((rgb, index) => Sprite(index == 0 ? null : rgb)).ToArray();
        if (_sprites.Length == 0) _sprites = [Sprite(null)];
        Array.Fill(_shown, (byte)255);
    }

    /// <summary>
    /// Draws a new LED matrix (cols × rows palette indices). Returns the rectangle of Pixels that
    /// changed, as (x, y, width, height); width 0 means nothing did.
    /// </summary>
    public (int X, int Y, int Width, int Height) Update(ReadOnlySpan<byte> leds, (float X, float Y)[][]? hands = null)
    {
        var clock = DrawHands(hands);
        var matrix = UpdateMatrix(leds);
        if (clock.Width == 0) return matrix;
        if (matrix.Width == 0) return clock;
        int x0 = Math.Min(clock.X, matrix.X), y0 = Math.Min(clock.Y, matrix.Y);
        return (x0, y0, Math.Max(clock.X + clock.Width, matrix.X + matrix.Width) - x0, Math.Max(clock.Y + clock.Height, matrix.Y + matrix.Height) - y0);
    }

    /// <summary>
    /// The hands of the clock beside the sign, where there is one: the dial is put back as the
    /// housing has it and the hands drawn over it. Returns the dial's rectangle if they changed.
    /// </summary>
    private (int X, int Y, int Width, int Height) DrawHands((float X, float Y)[][]? hands)
    {
        if (_housing.Clock is not { } clock || hands is null || ReferenceEquals(hands, _hands)) return default;
        _hands = hands;
        float u = _pitch;
        int left = Math.Max(0, (int)MathF.Floor(_originX + (clock.Cx - clock.Radius) * u)), top = Math.Max(0, (int)MathF.Floor(_originY + (clock.Cy - clock.Radius) * u));
        int right = Math.Min(Width, (int)MathF.Ceiling(_originX + (clock.Cx + clock.Radius) * u)), bottom = Math.Min(Height, (int)MathF.Ceiling(_originY + (clock.Cy + clock.Radius) * u));
        for (var y = top; y < bottom; y++)
        {
            for (var x = left; x < right; x++)
            {
                var pixel = _backdrop[y * Width + x];
                float sx = (x + 0.5f - _originX) / u, sy = (y + 0.5f - _originY) / u;
                foreach (var hand in hands)
                {
                    var covered = hand.Length > 2 ? PolygonCoverage(sx, sy, hand, u) : 0;
                    if (covered > 0) pixel = unchecked((int)0xFF000000) | Over(pixel, clock.Ink, covered);
                }
                Pixels[y * Width + x] = pixel;
            }
        }
        return (left, top, right - left, bottom - top);
    }

    private (int X, int Y, int Width, int Height) UpdateMatrix(ReadOnlySpan<byte> leds)
    {
        if (leds.Length != _shown.Length) throw new ArgumentException("wrong number of LEDs", nameof(leds));
        int minC = int.MaxValue, minR = int.MaxValue, maxC = -1, maxR = -1;
        for (var i = 0; i < leds.Length; i++)
        {
            if (leds[i] == _shown[i]) continue;
            int c = i % _cols, r = i / _cols;
            if (c < minC) minC = c;
            if (c > maxC) maxC = c;
            if (r < minR) minR = r;
            if (r > maxR) maxR = r;
        }
        if (maxC < 0) return default;
        leds.CopyTo(_shown);
        BlurGlow();

        // The glow of a changed LED reaches a few LEDs around it.
        var reach = _kernel.Length / 2 + 1;
        minC = Math.Max(0, minC - reach);
        minR = Math.Max(0, minR - reach);
        maxC = Math.Min(_cols - 1, maxC + reach);
        maxR = Math.Min(_rows - 1, maxR + reach);
        ComposePanel(minC, minR, maxC, maxR);

        var x = _panelLeft + minC * _pitch;
        var y = _panelTop + minR * _pitch;
        var w = (maxC - minC + 1) * _pitch;
        var h = (maxR - minR + 1) * _pitch;
        // Part of the sign can lie outside a very small or oddly shaped window.
        var x0 = Math.Clamp(x, 0, Width);
        var y0 = Math.Clamp(y, 0, Height);
        return (x0, y0, Math.Clamp(x + w, 0, Width) - x0, Math.Clamp(y + h, 0, Height) - y0);
    }

    // ---------- LED matrix ----------

    /// <summary>One LED cell: the panel's black with a dot of the given colour (null: an unlit LED).</summary>
    private int[] Sprite(int? rgb)
    {
        var p = _pitch;
        var cell = new int[p * p];
        Array.Fill(cell, _housing.Back);
        if (p < 3)
        {
            if (rgb is { } solid) Array.Fill(cell, solid);
            return cell;
        }
        var gap = Math.Max(1, (int)Math.Round(p * (double)_housing.Gap, MidpointRounding.AwayFromZero));
        float size = p - gap, off = gap / 2, radius = size * _housing.Corner;
        var color = rgb ?? _housing.Unlit;
        var alpha = rgb is null ? _housing.UnlitAlpha : 1f;
        for (var y = 0; y < p; y++)
        {
            for (var x = 0; x < p; x++)
            {
                var coverage = Coverage(RoundRect(x + 0.5f, y + 0.5f, off, off, size, size, radius));
                if (coverage <= 0) continue;
                var px = Over(_housing.Back, color, coverage * alpha);
                if (rgb is not null && p >= 6)
                {
                    // A brighter core, as a lit LED die looks through its lens.
                    var d = MathF.Sqrt(Sq(x + 0.5f - p / 2f) + Sq(y + 0.5f - p / 2f)) / (size * 0.6f);
                    if (d < 1) px = Over(px, 0xFFFFFF, 0.55f * (1 - d) * coverage);
                }
                cell[y * p + x] = px;
            }
        }
        return cell;
    }

    private void BuildGlowKernel()
    {
        // Spread 1.3 LEDs, but never less than 5.2 pixels: tighter than that it cannot be seen.
        var sigma = Math.Max(1.3, 5.2 / _pitch);
        var radius = Math.Max(1, (int)Math.Ceiling(sigma * 3));
        _kernel = new float[radius * 2 + 1];
        double total = 0;
        for (var k = -radius; k <= radius; k++) total += Math.Exp(-k * k / (2 * sigma * sigma));
        for (var k = -radius; k <= radius; k++) _kernel[k + radius] = (float)(Math.Exp(-k * k / (2 * sigma * sigma)) / total);
        _glowStrength = _pitch < 4 ? 0.7f : 0.5f;
    }

    /// <summary>The glow: the lit LEDs as a tiny picture, blurred; later stretched over the panel.</summary>
    private void BlurGlow()
    {
        int n = _cols * _rows, radius = _kernel.Length / 2;
        Array.Clear(_glowScratch);
        for (var y = 0; y < _rows; y++)
        {
            for (var x = 0; x < _cols; x++)
            {
                var value = _shown[y * _cols + x];
                if (value == 0 || value >= _palette.Length) continue;
                var rgb = _palette[value];
                float r = ((rgb >> 16) & 255) / 255f, g = ((rgb >> 8) & 255) / 255f, b = (rgb & 255) / 255f;
                for (var k = -radius; k <= radius; k++)   // spread this LED along its row
                {
                    var xx = x + k;
                    if (xx < 0 || xx >= _cols) continue;
                    var w = _kernel[k + radius];
                    var d = (y * _cols + xx) * 4;
                    _glowScratch[d] += r * w;
                    _glowScratch[d + 1] += g * w;
                    _glowScratch[d + 2] += b * w;
                    _glowScratch[d + 3] += w;
                }
            }
        }
        for (var i = 0; i < n; i++)                         // then down the columns
        {
            int x = i % _cols, y = i / _cols;
            float r = 0, g = 0, b = 0, a = 0;
            for (var k = -radius; k <= radius; k++)
            {
                var yy = y + k;
                if (yy < 0 || yy >= _rows) continue;
                var w = _kernel[k + radius];
                var s = (yy * _cols + x) * 4;
                r += _glowScratch[s] * w;
                g += _glowScratch[s + 1] * w;
                b += _glowScratch[s + 2] * w;
                a += _glowScratch[s + 3] * w;
            }
            _glow[i * 4] = r;
            _glow[i * 4 + 1] = g;
            _glow[i * 4 + 2] = b;
            _glow[i * 4 + 3] = a;
        }
    }

    /// <summary>Redraws the LEDs in a block of the matrix: dots, then glow, then reflections.</summary>
    private void ComposePanel(int minC, int minR, int maxC, int maxR)
    {
        var p = _pitch;
        var panelW = _cols * p;
        for (var r = minR; r <= maxR; r++)
        {
            for (var py = 0; py < p; py++)
            {
                var y = _panelTop + r * p + py;
                if (y < 0 || y >= Height) continue;
                // Where this pixel row falls between LED rows, for sampling the glow.
                var gy = (r * p + py + 0.5f) / p - 0.5f;
                var gy0 = (int)MathF.Floor(gy);
                var fy = gy - gy0;
                int rowA = Math.Clamp(gy0, 0, _rows - 1), rowB = Math.Clamp(gy0 + 1, 0, _rows - 1);
                for (var c = minC; c <= maxC; c++)
                {
                    var value = _shown[r * _cols + c];
                    var sprite = _sprites[value < _sprites.Length ? value : 0];
                    var led = _hasLed[r * _cols + c];
                    for (var px = 0; px < p; px++)
                    {
                        var x = _panelLeft + c * p + px;
                        if (x < 0 || x >= Width) continue;
                        var pixel = led ? sprite[py * p + px] : _backdrop[y * Width + x];
                        float red = ((pixel >> 16) & 255) / 255f, green = ((pixel >> 8) & 255) / 255f, blue = (pixel & 255) / 255f;

                        // Glow, sampled smoothly between LEDs and blended as light ("screen").
                        var gx = (c * p + px + 0.5f) / p - 0.5f;
                        var gx0 = (int)MathF.Floor(gx);
                        var fx = gx - gx0;
                        int colA = Math.Clamp(gx0, 0, _cols - 1), colB = Math.Clamp(gx0 + 1, 0, _cols - 1);
                        int i00 = (rowA * _cols + colA) * 4, i10 = (rowA * _cols + colB) * 4, i01 = (rowB * _cols + colA) * 4, i11 = (rowB * _cols + colB) * 4;
                        float w00 = (1 - fx) * (1 - fy), w10 = fx * (1 - fy), w01 = (1 - fx) * fy, w11 = fx * fy;
                        var glowR = _glow[i00] * w00 + _glow[i10] * w10 + _glow[i01] * w01 + _glow[i11] * w11;
                        var glowG = _glow[i00 + 1] * w00 + _glow[i10 + 1] * w10 + _glow[i01 + 1] * w01 + _glow[i11 + 1] * w11;
                        var glowB = _glow[i00 + 2] * w00 + _glow[i10 + 2] * w10 + _glow[i01 + 2] * w01 + _glow[i11 + 2] * w11;
                        red += _glowStrength * glowR * (1 - red);
                        green += _glowStrength * glowG * (1 - green);
                        blue += _glowStrength * glowB * (1 - blue);

                        // Reflections on the glass in front of the LEDs.
                        var over = _overlay[(r * p + py) * panelW + c * p + px];
                        var keep = 1 - ((over >> 24) & 255) / 255f;
                        red = red * keep + ((over >> 16) & 255) / 255f;
                        green = green * keep + ((over >> 8) & 255) / 255f;
                        blue = blue * keep + (over & 255) / 255f;

                        Pixels[y * Width + x] = Pack(red, green, blue);
                    }
                }
            }
        }
    }

    // ---------- Housing ----------

    private void DrawBackdrop()
    {
        float u = _pitch, ox = _originX, oy = _originY;

        // Wall: lighter at the top centre, falling off to near black.
        Parallel.For(0, Height, y =>
        {
            for (var x = 0; x < Width; x++)
            {
                var t = MathF.Sqrt(Sq((x + 0.5f - Width / 2f) / (Width * 1.2f)) + Sq((y + 0.5f) / (Height * 0.9f)));
                _backdrop[y * Width + x] = unchecked((int)0xFF000000) | Gradient(t, WallStops);
            }
        });

        // The mount: a bracket arm running off to the left wall, or poles up to the ceiling.
        if (_housing.Arm is { } arm)
            Fill(0, oy + arm.Y * u, ox + 12 * u, arm.Height * u, 0, (x, y) => Gradient((y - (oy + arm.Y * u)) / (arm.Height * u), ArmStops), 1);
        if (_housing.Poles is { } poles)
        {
            // Each runs from the top of the screen to just behind the front's upper edge.
            foreach (var at in poles.X)
            {
                var left = ox + (at - poles.Width / 2) * u;
                Fill(left, 0, poles.Width * u, oy + (_housing.FrontY + 2) * u, 0, (x, y) => Gradient((x - left) / (poles.Width * u), ArmStops), 1);
            }
        }

        // The steel box behind the glass, with a soft shadow under it; its lower edge shows under the front.
        if (_housing.Box is { } box)
        {
            float bx = ox + box.X * u, by = oy + box.Y * u, bw = box.W * u, bh = box.H * u;
            var spread = 14 * u;
            for (var y = (int)(by - spread); y < by + bh + 6 * u + spread; y++)
            {
                for (var x = (int)(bx - spread); x < bx + bw + spread; x++)
                {
                    if (x < 0 || y < 0 || x >= Width || y >= Height) continue;
                    var d = RoundRect(x + 0.5f, y + 0.5f, bx, by + 6 * u, bw, bh, box.Radius * u);
                    var a = 0.45f * Sq(Math.Clamp(1 - d / spread, 0, 1));
                    if (a > 0) _backdrop[y * Width + x] = unchecked((int)0xFF000000) | Over(_backdrop[y * Width + x], 0x000000, a);
                }
            }
            Fill(bx, by, bw, bh, box.Radius * u, (x, y) => Gradient((y - by) / bh, BoxStops), 1);
        }

        float fx = ox + _housing.FrontX * u, fy = oy + _housing.FrontY * u, gw = _housing.FrontW * u, gh = _housing.FrontH * u, gr = _housing.Radius * u;
        if (_housing.FrontColor is { } paint)
        {
            // A painted metal face: a darker line under its lower edge, a darker rim, a darker band
            // along the top, and a dark-edged window wherever the matrix has LEDs.
            int Shade(float part) => Pack(((paint >> 16) & 255) / 255f * part, ((paint >> 8) & 255) / 255f * part, (paint & 255) / 255f * part) & 0xFFFFFF;
            Fill(fx, fy + u, gw, gh, gr, (_, _) => Shade(0.4f), 1);
            Fill(fx, fy, gw, gh, gr, (_, _) => Shade(0.55f), 1);
            int face = Shade(1), band = Shade(0.62f);
            Fill(fx + 0.5f * u, fy + 0.5f * u, gw - u, gh - u, gr - 0.5f * u, (_, y) => y < fy + 4 * u ? band : face, 1);
            foreach (var w in _housing.Windows ?? [])
                Fill(ox + (_housing.PanelX + w.X - 1) * u, oy + (_housing.PanelY + w.Y - 1) * u, (w.W + 2) * u, (w.H + 2) * u, 0, (_, _) => 0x0B0A09, 1);
            if (_housing.Clock is { } clock)
            {
                // The clock's box, painted like the display's; its dial and marks.
                float cx0 = ox + clock.X * u, cy0 = oy + clock.Y * u, cw = clock.W * u, ch = clock.H * u;
                Fill(cx0, cy0 + u, cw, ch, gr, (_, _) => Shade(0.4f), 1);
                Fill(cx0, cy0, cw, ch, gr, (_, _) => Shade(0.55f), 1);
                Fill(cx0 + 0.5f * u, cy0 + 0.5f * u, cw - u, ch - u, gr - 0.5f * u, (_, y) => y < cy0 + 4 * u ? band : face, 1);
                float r = clock.Radius * u;
                Fill(ox + clock.Cx * u - r, oy + clock.Cy * u - r, 2 * r, 2 * r, r, (_, _) => clock.Dial, 1);
                for (var y = Math.Max(0, (int)(oy + clock.Cy * u - r)); y < Math.Min(Height, (int)(oy + clock.Cy * u + r) + 1); y++)
                {
                    for (var x = Math.Max(0, (int)(ox + clock.Cx * u - r)); x < Math.Min(Width, (int)(ox + clock.Cx * u + r) + 1); x++)
                    {
                        float sx = (x + 0.5f - ox) / u, sy = (y + 0.5f - oy) / u;
                        if (Sq(sx - clock.Cx) + Sq(sy - clock.Cy) < Sq(clock.Radius * 0.55f)) continue;   // no marks near the centre
                        foreach (var mark in clock.Marks)
                        {
                            if (MathF.Abs(mark[0].X - sx) > clock.Radius * 0.4f || MathF.Abs(mark[0].Y - sy) > clock.Radius * 0.4f) continue;
                            var covered = PolygonCoverage(sx, sy, mark, u);
                            if (covered > 0) _backdrop[y * Width + x] = unchecked((int)0xFF000000) | Over(_backdrop[y * Width + x], clock.Ink, covered);
                        }
                    }
                }
            }
            foreach (var label in _housing.Labels) DrawLabel(label, ox, oy, u);
            DrawGlassOverlay();
            return;
        }
        // Glass front: a lighter line under its lower edge, a grey rim, then black.
        Fill(fx, fy + u, gw, gh, gr, (_, _) => 0x3A3C40, 1);
        Fill(fx, fy, gw, gh, gr, (_, _) => 0x1C1D20, 1);
        Fill(fx + 1.2f * u, fy + 1.2f * u, gw - 2.4f * u, gh - 2.4f * u, gr - 1.2f * u, (_, _) => 0x000000, 1);
        Fill(fx + 1.7f * u, fy + 1.7f * u, gw - 3.4f * u, gh - 3.4f * u, gr - 1.7f * u, (_, _) => 0x050506, 1);

        DrawGlassOverlay();
    }

    /// <summary>
    /// What lies on the glass: the two pictograms with the light sensor (where the sign has them),
    /// and the reflections of the ceiling. Coordinates here start at the front's own corner. Over the bezel it is painted straight into the backdrop; over the LED matrix it is
    /// kept aside, to be laid over the dots each time they change.
    /// </summary>
    private void DrawGlassOverlay()
    {
        float u = _pitch;
        int gw = (int)(_housing.FrontW * u), gh = (int)(_housing.FrontH * u), panelW = _cols * _pitch, panelH = _rows * _pitch;
        var (ceiling, glint) = (_housing.Ceiling, _housing.Glint);
        // The ceiling is brightest at its top left and fades down and a little to the right; the
        // glint is brightest along its middle.
        float cx = ceiling.Length > 0 ? ceiling.Min(p => p.X) : 0, cy = ceiling.Length > 0 ? ceiling.Min(p => p.Y) : 0;
        float ax = ceiling.Length > 0 ? (ceiling.Max(p => p.X) - cx) / 4 : 1, ay = ceiling.Length > 0 ? ceiling.Max(p => p.Y) - cy : 1;
        float glintLeft = glint.Length > 0 ? glint.Min(p => p.X) : 0, glintRight = glint.Length > 0 ? glint.Max(p => p.X) : 1;
        int frontLeft = _originX + (int)(_housing.FrontX * u), frontTop = _originY + (int)(_housing.FrontY * u);
        int panelDx = (int)(_housing.PanelX - _housing.FrontX) * _pitch, panelDy = (int)(_housing.PanelY - _housing.FrontY) * _pitch;
        var pins = PinOutlines(u);
        float icon = 8 * u, sensor = 2.6f * u, gap = 3.2f * u;
        var marksLeft = (gw - (icon * 2 + sensor + gap * 2)) / 2;
        var marksTop = gh - 3.5f * u - icon;
        var sensorX = marksLeft + icon + gap + sensor / 2;
        var sensorY = marksTop + icon / 2;
        var strokeHalf = 0.8f * icon / 24;

        // Rows are independent, and this is the slowest part of starting up: use every core.
        Parallel.For(0, gh, y =>
        {
            for (var x = 0; x < gw; x++)
            {
                float px = x + 0.5f, py = y + 0.5f;
                var inside = Coverage(RoundRect(px, py, 0, 0, gw, gh, _housing.Radius * u));
                if (inside <= 0) continue;
                float a = 0, r = 0, g = 0, b = 0;                       // premultiplied, in 0…1
                void Paint(int rgb, float alpha)
                {
                    alpha *= inside;
                    if (alpha <= 0) return;
                    r = r * (1 - alpha) + ((rgb >> 16) & 255) / 255f * alpha;
                    g = g * (1 - alpha) + ((rgb >> 8) & 255) / 255f * alpha;
                    b = b * (1 - alpha) + (rgb & 255) / 255f * alpha;
                    a = a * (1 - alpha) + alpha;
                }

                // Pictograms and the sensor between them.
                if (_housing.Pins && py > marksTop - u && py < marksTop + icon + u)
                {
                    for (var k = 0; k < 2; k++)
                    {
                        var left = marksLeft + k * (icon + gap + sensor + gap);
                        if (px < left - u || px > left + icon + u) continue;
                        var d = float.MaxValue;
                        foreach (var line in pins[k]) d = Math.Min(d, DistanceToPolyline(px - left, py - marksTop, line));
                        Paint(0x6D7076, Coverage(d - strokeHalf));
                    }
                    var ds = MathF.Sqrt(Sq(px - sensorX) + Sq(py - sensorY));
                    Paint(0x16171A, Coverage(ds - sensor / 2));
                    Paint(0xFFFFFF, 0.06f * Coverage(MathF.Abs(ds - sensor / 2) - 0.15f * u));
                }

                // Reflections, in LED pitches as in the page's SVG.
                float sx = px / u, sy = py / u;
                var lit = ceiling.Length > 2 && sy < cy + ay + 1 ? PolygonCoverage(sx, sy, ceiling, u) : 0;
                if (lit > 0)
                {
                    var t = Math.Clamp(((sx - cx) * ax + (sy - cy) * ay) / (ax * ax + ay * ay), 0, 1);
                    var alpha = t < 0.7f ? Lerp(0.11f, 0.04f, t / 0.7f) : Lerp(0.04f, 0.015f, (t - 0.7f) / 0.3f);
                    Paint(0xFFFFFF, alpha * lit);
                }
                foreach (var (x0, y0, x1, y1) in _housing.Seams)
                {
                    if (sy > y1 + 1 || sx < x1 - 1 || sx > x0 + 1) continue;
                    var d = DistanceToSegment(sx, sy, x0, y0, x1, y1) * u;
                    Paint(0x000000, 0.55f * Coverage(d - 0.3f * u));
                }
                var shine = glint.Length > 2 && sx > glintLeft - 1 && sx < glintRight + 1 ? PolygonCoverage(sx, sy, glint, u) : 0;
                if (shine > 0)
                {
                    var across = (sx - glintLeft) / (glintRight - glintLeft);
                    Paint(0xFFFFFF, 0.056f * (1 - MathF.Abs(across * 2 - 1)) * shine);
                }
                if (a <= 0) continue;

                int lx = x - panelDx, ly = y - panelDy;
                if (lx >= 0 && ly >= 0 && lx < panelW && ly < panelH)
                {
                    _overlay[ly * panelW + lx] = ((int)(a * 255 + 0.5f) << 24) | Pack(r, g, b) & 0xFFFFFF;
                    continue;
                }
                int wx = frontLeft + x, wy = frontTop + y;
                if (wx < 0 || wy < 0 || wx >= Width || wy >= Height) continue;
                var under = _backdrop[wy * Width + wx];
                _backdrop[wy * Width + wx] = Pack(
                    ((under >> 16) & 255) / 255f * (1 - a) + r,
                    ((under >> 8) & 255) / 255f * (1 - a) + g,
                    (under & 255) / 255f * (1 - a) + b);
            }
        });
    }

    private static readonly (float T, int Rgb)[] WallStops = [(0, 0x3B3D42), (0.45f, 0x232427), (1, 0x131416)];
    private static readonly (float T, int Rgb)[] ArmStops = [(0, 0x0D0D0E), (0.55f, 0x222326), (1, 0x0B0B0C)];
    private static readonly (float T, int Rgb)[] BoxStops = [(0, 0x17181A), (0.78f, 0x2C2E31), (0.9f, 0x55585C), (1, 0x1D1E20)];

    /// <summary>The two map-pin pictograms as polylines, in pixels within an 8-pitch square.</summary>
    private static (float X, float Y)[][][] PinOutlines(float u)
    {
        var scale = 8 * u / 24;
        var pin = new List<(float, float)>();
        void Cubic((float X, float Y) a, (float X, float Y) c1, (float X, float Y) c2, (float X, float Y) b)
        {
            for (var i = 0; i <= 16; i++)
            {
                float t = i / 16f, m = 1 - t;
                pin.Add(((m * m * m * a.X + 3 * m * m * t * c1.X + 3 * m * t * t * c2.X + t * t * t * b.X) * scale,
                         (m * m * m * a.Y + 3 * m * m * t * c1.Y + 3 * m * t * t * c2.Y + t * t * t * b.Y) * scale));
            }
        }
        Cubic((12, 22), (8, 17.4f), (5, 14), (5, 10.5f));
        for (var i = 0; i <= 24; i++)
        {
            var angle = MathF.PI + MathF.PI * i / 24;                 // over the top, left to right
            pin.Add(((12 + 7 * MathF.Cos(angle)) * scale, (10.5f + 7 * MathF.Sin(angle)) * scale));
        }
        Cubic((19, 10.5f), (19, 14), (16, 17.4f), (12, 22));
        (float, float)[] Circle(float radius) =>
            Enumerable.Range(0, 33).Select(i => ((12 + radius * MathF.Cos(i * MathF.Tau / 32)) * scale, (10.5f + radius * MathF.Sin(i * MathF.Tau / 32)) * scale)).ToArray();
        (float, float)[] letter = new[] { (8.3f, 13.5f), (9.8f, 8f), (12f, 11.6f), (14.2f, 8f), (15.7f, 13.5f) }.Select(p => (p.Item1 * scale, p.Item2 * scale)).ToArray();
        var outline = pin.ToArray();
        return [[outline, Circle(3.6f), Circle(1)], [outline, letter]];
    }

    // ---------- Small helpers ----------

    /// <summary>Paints a (rounded) rectangle into the backdrop with anti-aliased edges.</summary>
    /// <summary>
    /// A printed word: its picture stretched into its place, each pixel of the screen taking the
    /// share of the picture's lit pixels that falls on it.
    /// </summary>
    private void DrawLabel((float X, float Y, float W, float H, int Color, int PictureWidth, int PictureHeight, bool[] Bits) label, float ox, float oy, float u)
    {
        float left = ox + label.X * u, top = oy + label.Y * u, width = label.W * u, height = label.H * u;
        if (width <= 0 || height <= 0 || label.PictureWidth == 0 || label.PictureHeight == 0) return;
        float sx = label.PictureWidth / width, sy = label.PictureHeight / height;   // picture pixels per screen pixel
        for (var py = Math.Max(0, (int)MathF.Floor(top)); py < Math.Min(Height, (int)MathF.Ceiling(top + height)); py++)
        {
            for (var px = Math.Max(0, (int)MathF.Floor(left)); px < Math.Min(Width, (int)MathF.Ceiling(left + width)); px++)
            {
                // The part of the picture this pixel covers, sampled 4 × 4.
                var lit = 0;
                for (var j = 0; j < 4; j++)
                {
                    var y = (int)MathF.Floor((py + (j + 0.5f) / 4 - top) * sy);
                    if (y < 0 || y >= label.PictureHeight) continue;
                    for (var i = 0; i < 4; i++)
                    {
                        var x = (int)MathF.Floor((px + (i + 0.5f) / 4 - left) * sx);
                        if (x >= 0 && x < label.PictureWidth && label.Bits[y * label.PictureWidth + x]) lit++;
                    }
                }
                if (lit > 0) _backdrop[py * Width + px] = unchecked((int)0xFF000000) | Over(_backdrop[py * Width + px], label.Color, lit / 16f);
            }
        }
    }

    private void Fill(float x, float y, float w, float h, float radius, Func<float, float, int> color, float alpha)
    {
        for (var py = Math.Max(0, (int)MathF.Floor(y)); py < Math.Min(Height, (int)MathF.Ceiling(y + h)); py++)
        {
            for (var px = Math.Max(0, (int)MathF.Floor(x)); px < Math.Min(Width, (int)MathF.Ceiling(x + w)); px++)
            {
                var coverage = Coverage(RoundRect(px + 0.5f, py + 0.5f, x, y, w, h, Math.Max(0, radius)));
                if (coverage <= 0) continue;
                _backdrop[py * Width + px] = unchecked((int)0xFF000000) | Over(_backdrop[py * Width + px], color(px + 0.5f, py + 0.5f), coverage * alpha);
            }
        }
    }

    /// <summary>Signed distance from a point to a rounded rectangle's edge (negative inside).</summary>
    private static float RoundRect(float px, float py, float x, float y, float w, float h, float radius)
    {
        float qx = MathF.Abs(px - (x + w / 2)) - w / 2 + radius, qy = MathF.Abs(py - (y + h / 2)) - h / 2 + radius;
        return MathF.Sqrt(Sq(Math.Max(qx, 0)) + Sq(Math.Max(qy, 0))) + Math.Min(Math.Max(qx, qy), 0) - radius;
    }

    /// <summary>How much of a pixel a shape covers, given the signed distance of its centre to the edge.</summary>
    private static float Coverage(float distance) => Math.Clamp(0.5f - distance, 0, 1);

    private static float DistanceToSegment(float px, float py, float x0, float y0, float x1, float y1)
    {
        float dx = x1 - x0, dy = y1 - y0;
        var length = dx * dx + dy * dy;
        var t = length == 0 ? 0 : Math.Clamp(((px - x0) * dx + (py - y0) * dy) / length, 0, 1);
        return MathF.Sqrt(Sq(px - (x0 + t * dx)) + Sq(py - (y0 + t * dy)));
    }

    private static float DistanceToPolyline(float px, float py, (float X, float Y)[] points)
    {
        var d = float.MaxValue;
        for (var i = 0; i + 1 < points.Length; i++) d = Math.Min(d, DistanceToSegment(px, py, points[i].X, points[i].Y, points[i + 1].X, points[i + 1].Y));
        return d;
    }

    /// <summary>Coverage of a pixel by a polygon given in LED pitches; `u` converts distances to pixels.</summary>
    private static float PolygonCoverage(float sx, float sy, (float X, float Y)[] polygon, float u)
    {
        var inside = false;
        var distance = float.MaxValue;
        for (int i = 0, j = polygon.Length - 1; i < polygon.Length; j = i++)
        {
            var (xi, yi) = polygon[i];
            var (xj, yj) = polygon[j];
            if ((yi > sy) != (yj > sy) && sx < (xj - xi) * (sy - yi) / (yj - yi) + xi) inside = !inside;
            distance = Math.Min(distance, DistanceToSegment(sx, sy, xi, yi, xj, yj));
        }
        return Coverage((inside ? -distance : distance) * u);
    }

    private static int Gradient(float t, (float T, int Rgb)[] stops)
    {
        if (t <= stops[0].T) return stops[0].Rgb;
        for (var i = 1; i < stops.Length; i++)
        {
            if (t > stops[i].T) continue;
            var f = (t - stops[i - 1].T) / (stops[i].T - stops[i - 1].T);
            int a = stops[i - 1].Rgb, b = stops[i].Rgb;
            return Pack(Lerp(((a >> 16) & 255) / 255f, ((b >> 16) & 255) / 255f, f),
                        Lerp(((a >> 8) & 255) / 255f, ((b >> 8) & 255) / 255f, f),
                        Lerp((a & 255) / 255f, (b & 255) / 255f, f)) & 0xFFFFFF;
        }
        return stops[^1].Rgb;
    }

    /// <summary>`color` over `under` at the given opacity; returns 0xRRGGBB.</summary>
    private static int Over(int under, int color, float alpha)
    {
        alpha = Math.Clamp(alpha, 0, 1);
        return Pack(Lerp(((under >> 16) & 255) / 255f, ((color >> 16) & 255) / 255f, alpha),
                    Lerp(((under >> 8) & 255) / 255f, ((color >> 8) & 255) / 255f, alpha),
                    Lerp((under & 255) / 255f, (color & 255) / 255f, alpha)) & 0xFFFFFF;
    }

    private static int Pack(float r, float g, float b) =>
        unchecked((int)0xFF000000) | (Channel(r) << 16) | (Channel(g) << 8) | Channel(b);

    private static int Channel(float v) => (int)(Math.Clamp(v, 0, 1) * 255 + 0.5f);
    private static float Lerp(float a, float b, float t) => a + (b - a) * t;
    private static float Sq(float v) => v * v;

    private static int ParseColor(string hex, int fallback)
    {
        var digits = hex.StartsWith('#') ? hex[1..] : hex;
        return digits.Length == 6 && int.TryParse(digits, System.Globalization.NumberStyles.HexNumber, null, out var value) ? value : fallback;
    }
}
