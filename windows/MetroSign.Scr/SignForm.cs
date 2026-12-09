using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;

namespace MetroSign;

/// <summary>
/// One window showing the sign: a whole screen when the saver runs, or the little preview
/// inside the Screen Saver Settings dialog.
/// </summary>
internal sealed class SignForm : Form
{
    private readonly bool _preview;
    private readonly IntPtr _previewParent;
    private readonly System.Windows.Forms.Timer _timer = new() { Interval = 33 };
    private readonly System.Windows.Forms.Timer _parentWatch = new() { Interval = 500 };
    private readonly Rectangle _screen;
    private readonly int _display = 1; // which display's settings to show; the preview acts as the first

    private SignLogic? _logic;
    private SignRenderer? _renderer;
    private byte[] _leds = [];
    private Bitmap? _bitmap;
    private GCHandle _pixels;
    private long _lastSecond = -1;
    private Point? _mouseStart;
    private readonly CancellationTokenSource _closing = new(); // ends the fetching of live data

    /// <summary>Full screen on one monitor; any key or mouse movement closes it.</summary>
    public SignForm(Rectangle screen, int display)
    {
        _screen = screen;
        _display = display;
        Initialise();
        StartPosition = FormStartPosition.Manual;
        Bounds = screen;
        TopMost = true;
    }

    /// <summary>A child of the settings dialog's preview box; it closes with that window.</summary>
    public SignForm(IntPtr previewParent)
    {
        _preview = true;
        _previewParent = previewParent;
        Initialise();
        StartPosition = FormStartPosition.Manual;
        Location = Point.Empty;
    }

    private void Initialise()
    {
        Text = "Metro Sign";
        FormBorderStyle = FormBorderStyle.None;
        ShowInTaskbar = false;
        BackColor = Color.Black;
        AutoScaleMode = AutoScaleMode.None;
        // The window is painted entirely from the sign's own pixels: no background erase, no flicker.
        SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.UserPaint | ControlStyles.Opaque, true);
        _timer.Tick += (_, _) => Step();
        // If the settings dialog goes away its preview box takes this window with it, without the
        // usual closing events; notice, and end the program rather than linger unseen.
        _parentWatch.Tick += (_, _) =>
        {
            if (!Native.IsWindow(_previewParent) || IsDisposed || !IsHandleCreated) Application.Exit();
        };
    }

    /// <summary>
    /// Windows offers a new size when a window lands on a monitor with different scaling. This
    /// window is sized in real pixels to cover its screen, so the offer is declined.
    /// </summary>
    protected override void OnDpiChanged(DpiChangedEventArgs e)
    {
        e.Cancel = true;
        base.OnDpiChanged(e);
    }

    /// <summary>
    /// The preview becomes a child of the box in Windows' dialog and fills it. This has to wait
    /// until Windows Forms has finished creating the window: its last step gives a form an owner,
    /// which for a window that is already a child would move it out of the box again.
    /// </summary>
    protected override void CreateHandle()
    {
        base.CreateHandle();
        if (!_preview) return;
        var style = Native.GetWindowLongPtr(Handle, Native.GwlStyle).ToInt64();
        Native.SetWindowLongPtr(Handle, Native.GwlStyle, new IntPtr((style | Native.WsChild) & ~Native.WsPopup));
        if (Native.SetParent(Handle, _previewParent) == IntPtr.Zero)
            throw new System.ComponentModel.Win32Exception(Marshal.GetLastPInvokeError(), "The preview could not be placed in its box");
        if (Native.GetClientRect(_previewParent, out var box)) Native.MoveWindow(Handle, 0, 0, box.Right - box.Left, box.Bottom - box.Top, true);
        _parentWatch.Start();
    }

    protected override void OnShown(EventArgs e)
    {
        base.OnShown(e);
        if (!_preview && Bounds != _screen) Bounds = _screen; // in case anything resized it on the way up
        var size = ClientSize;
        // Starting the JavaScript engine and drawing the housing take a second or two: do it off the
        // UI thread, with the window black meanwhile.
        Task.Run(() =>
        {
            try
            {
                var logic = new SignLogic();
                logic.Configure(Settings.Load(), _display, TestHooks.Countdown);
                // A window too small for one pixel per LED (the preview box) is drawn larger and scaled down.
                var factor = SignRenderer.Oversample(size.Width, size.Height, logic.Housing);
                var renderer = new SignRenderer(size.Width * factor, size.Height * factor, logic.Width, logic.Height, logic.Palette, logic.Housing);
                BeginInvoke(() => Start(logic, renderer));
            }
            catch (Exception error)
            {
                Program.Log(error);
                try { BeginInvoke(Close); } catch { /* the window is already gone */ }
            }
        });
    }

    private void Start(SignLogic logic, SignRenderer renderer)
    {
        if (IsDisposed) return;
        _logic = logic;
        _renderer = renderer;
        _leds = new byte[logic.Width * logic.Height];
        // Wrap the renderer's pixels in a bitmap without copying them (0xFFRRGGBB is GDI's 32-bit RGB).
        _pixels = GCHandle.Alloc(renderer.Pixels, GCHandleType.Pinned);
        _bitmap = new Bitmap(renderer.Width, renderer.Height, renderer.Width * 4, PixelFormat.Format32bppRgb, _pixels.AddrOfPinnedObject());
        Step();
        Invalidate();
        _timer.Start();
        if (logic.LiveUrls.Count > 0)
            _ = FetchLive(TestHooks.Feed is { } feed ? logic.LiveUrls.Select(_ => feed).ToArray() : logic.LiveUrls, logic.LiveInterval);
    }

    /// <summary>
    /// Live data, where the settings ask for it: fetched off the UI thread every so often and
    /// handed to the sign on it. Nothing here can stop the saver: without an answer the sign
    /// simply goes on with simulated trains.
    /// </summary>
    private async Task FetchLive(IReadOnlyList<string> urls, int interval)
    {
        var cancel = _closing.Token;
        try
        {
            while (!cancel.IsCancellationRequested)
            {
                var bodies = await Task.Run(() => LiveFetcher.FetchAsync(urls, cancel), cancel);
                if (bodies is not null && !IsDisposed && _logic is not null)
                {
                    _logic.Feed(bodies, TestHooks.Moment ?? DateTimeOffset.UtcNow); // back on the UI thread here
                    _lastSecond = -1;                            // draw it at the next tick
                }
                await Task.Delay(TimeSpan.FromSeconds(interval), cancel);
            }
        }
        catch (OperationCanceledException)
        {
            // the saver is closing
        }
        catch (Exception error)
        {
            Program.Log(error);
        }
    }

    /// <summary>Called 30 times a second; the sign changes once a second except while the train strip slides.</summary>
    private void Step()
    {
        if (_logic is null || _renderer is null) return;
        if (_preview && !Native.IsWindow(_previewParent))
        {
            Close();
            return;
        }
        try
        {
            var now = TestHooks.Moment ?? DateTimeOffset.UtcNow;
            var second = now.ToUnixTimeSeconds();
            if (!_logic.Sliding && second == _lastSecond) return;
            _lastSecond = second;
            if (!_logic.Frame(now, _leds)) return;
            var changed = _renderer.Update(_leds, _logic.Hands);
            if (changed.Width <= 0 || changed.Height <= 0) return;
            if (_renderer.Width == ClientSize.Width && _renderer.Height == ClientSize.Height)
                Invalidate(new Rectangle(changed.X, changed.Y, changed.Width, changed.Height));
            else
                Invalidate(); // scaled down: repaint it all
        }
        catch (Exception error)
        {
            _timer.Stop();
            Program.Log(error);
            Close();
        }
    }

    protected override void OnPaint(PaintEventArgs e)
    {
        if (_bitmap is null || _renderer is null)
        {
            e.Graphics.Clear(Color.Black);
            return;
        }
        if (_renderer.Width == ClientSize.Width && _renderer.Height == ClientSize.Height)
        {
            e.Graphics.CompositingMode = CompositingMode.SourceCopy;
            e.Graphics.InterpolationMode = InterpolationMode.NearestNeighbor;
            e.Graphics.PixelOffsetMode = PixelOffsetMode.Half;
            e.Graphics.DrawImage(_bitmap, e.ClipRectangle, e.ClipRectangle, GraphicsUnit.Pixel);
        }
        else
        {
            e.Graphics.InterpolationMode = InterpolationMode.HighQualityBilinear;
            e.Graphics.DrawImage(_bitmap, ClientRectangle);
        }
    }

    // ----- Leaving: any key, click, or real mouse movement (not in the preview) -----

    protected override void OnKeyDown(KeyEventArgs e)
    {
        base.OnKeyDown(e);
        if (!_preview) Close();
    }

    protected override void OnMouseDown(MouseEventArgs e)
    {
        base.OnMouseDown(e);
        if (!_preview) Close();
    }

    protected override void OnMouseMove(MouseEventArgs e)
    {
        base.OnMouseMove(e);
        if (_preview) return;
        // Windows sends a mouse-move when the window appears; only a real movement counts.
        _mouseStart ??= e.Location;
        if (Math.Abs(e.X - _mouseStart.Value.X) > 8 || Math.Abs(e.Y - _mouseStart.Value.Y) > 8) Close();
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing)
        {
            _closing.Cancel();
            _timer.Dispose();
            _parentWatch.Dispose();
            _bitmap?.Dispose();
        }
        if (_pixels.IsAllocated) _pixels.Free();
        base.Dispose(disposing);
    }
}
