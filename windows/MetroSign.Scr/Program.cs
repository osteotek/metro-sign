// Windows screen saver showing a metro platform sign (Moscow's countdown board, New York's countdown clock, …).
//
// Windows starts a screen saver (an .exe renamed .scr) with one of:
//   /s           run full screen
//   /p <HWND>    draw a preview inside the given window of the Screen Saver Settings dialog
//   /c[:<HWND>]  show the settings dialog (also what a plain double-click does)
//
// The sign itself (logic and drawing) is in MetroSign.Core and is tested off Windows; this
// file is the Windows-only plumbing around it.

using System.Runtime.InteropServices;

namespace MetroSign;

internal static class Program
{
    [STAThread]
    private static void Main(string[] args)
    {
        try
        {
            ApplicationConfiguration.Initialize();
            var (mode, handle) = ParseArguments(args);
            switch (mode)
            {
                case 's':
                    RunFullScreen();
                    break;
                case 'p' when handle != IntPtr.Zero:
                    Application.Run(new SignForm(handle));
                    break;
                case 'p':
                    break; // a preview with nowhere to draw
                default:
                    using (var dialog = new SettingsForm())
                    {
                        if (handle != IntPtr.Zero) dialog.ShowDialog(new WindowHandle(handle));
                        else dialog.ShowDialog();
                    }
                    break;
            }
        }
        catch (Exception error)
        {
            Log(error);
        }
    }

    /// <summary>Accepts "/s", "-s", "/p 1234", "/p:1234", "/c:1234" in any letter case.</summary>
    private static (char Mode, IntPtr Handle) ParseArguments(string[] args)
    {
        if (args.Length == 0) return ('c', IntPtr.Zero);
        var first = args[0].Trim().TrimStart('/', '-').ToLowerInvariant();
        if (first.Length == 0) return ('c', IntPtr.Zero);
        var number = first.Contains(':') ? first[(first.IndexOf(':') + 1)..] : args.Length > 1 ? args[1] : "";
        return (first[0], long.TryParse(number.Trim(), out var value) ? new IntPtr(value) : IntPtr.Zero);
    }

    private static void RunFullScreen()
    {
        // Displays are numbered 1, 2, … in Windows' own order; each can have its own station.
        var forms = Screen.AllScreens.Select((screen, index) => new SignForm(screen.Bounds, index + 1)).ToList();
        foreach (var form in forms)
        {
            form.FormClosed += (_, _) => Application.Exit(); // leaving one screen leaves them all
            form.Show();
        }
        forms.FirstOrDefault(form => form.Bounds.Contains(Cursor.Position))?.Activate(); // so key presses reach a window
        Cursor.Hide();
        Application.Run();
        Cursor.Show();
    }

    /// <summary>
    /// Screen savers have no console; problems go to %TEMP%\MetroSign.log, and the program then
    /// ends with exit code 1.
    /// </summary>
    internal static void Log(Exception error)
    {
        Environment.ExitCode = 1;
        try
        {
            File.AppendAllText(Path.Combine(Path.GetTempPath(), "MetroSign.log"), $"{DateTime.Now:u} {error}{Environment.NewLine}");
        }
        catch
        {
            // nowhere to report to
        }
    }

    /// <summary>Lets a dialog be owned by a window that belongs to another program.</summary>
    private sealed class WindowHandle(IntPtr handle) : IWin32Window
    {
        public IntPtr Handle { get; } = handle;
    }
}

/// <summary>
/// For the test that runs the saver on Windows (windows/MetroSign.ShellTest): environment
/// variables that freeze what the sign shows, so a picture of the screen can be checked, and
/// that say where its live data comes from.
/// </summary>
internal static class TestHooks
{
    /// <summary>METROSIGN_FIXED: the countdown to show, "MM:SS"; "none" for a train at the platform; "closed" for the hours with no trains.</summary>
    public static readonly string? Countdown =
        Environment.GetEnvironmentVariable("METROSIGN_FIXED") is { Length: > 0 } countdown ? countdown : null;

    /// <summary>METROSIGN_AT: the moment on the sign's clock, e.g. 2026-12-03T19:11:42Z.</summary>
    public static readonly DateTimeOffset? Moment =
        DateTimeOffset.TryParse(Environment.GetEnvironmentVariable("METROSIGN_AT"), System.Globalization.CultureInfo.InvariantCulture,
            System.Globalization.DateTimeStyles.AssumeUniversal, out var moment) ? moment : null;

    /// <summary>METROSIGN_FEED: an address to fetch live data from instead of the sign's own, so a test can stand in for it.</summary>
    public static readonly string? Feed =
        Environment.GetEnvironmentVariable("METROSIGN_FEED") is { Length: > 0 } feed ? feed : null;
}

/// <summary>The saver's settings, kept as text values under one key in HKEY_CURRENT_USER.</summary>
internal static class Settings
{
    private const string Key = @"Software\MetroSignSaver";

    /// <summary>Everything stored, by name (saver/entry.js says what the names mean).</summary>
    public static Dictionary<string, string> Load()
    {
        var stored = new Dictionary<string, string>();
        using var key = Microsoft.Win32.Registry.CurrentUser.OpenSubKey(Key);
        if (key is null) return stored;
        foreach (var name in key.GetValueNames())
        {
            if (key.GetValue(name) is { } value) stored[name] = Convert.ToString(value, System.Globalization.CultureInfo.InvariantCulture) ?? "";
        }
        return stored;
    }

    /// <summary>
    /// Stores these values and forgets those names; the rest stays (another sign's settings are
    /// kept for when it is chosen again).
    /// </summary>
    public static void Save(IReadOnlyDictionary<string, string> set, IEnumerable<string> remove)
    {
        using var key = Microsoft.Win32.Registry.CurrentUser.CreateSubKey(Key);
        foreach (var name in remove) key.DeleteValue(name, throwOnMissingValue: false);
        foreach (var (name, value) in set) key.SetValue(name, value);
    }
}

internal static partial class Native
{
    public const int GwlStyle = -16;
    public const long WsChild = 0x40000000, WsPopup = 0x80000000;

    [StructLayout(LayoutKind.Sequential)]
    public struct Rect
    {
        public int Left, Top, Right, Bottom;
    }

    [LibraryImport("user32.dll", SetLastError = true)]
    public static partial IntPtr SetParent(IntPtr child, IntPtr parent);

    [LibraryImport("user32.dll", EntryPoint = "GetWindowLongPtrW")]
    public static partial IntPtr GetWindowLongPtr(IntPtr window, int index);

    [LibraryImport("user32.dll", EntryPoint = "SetWindowLongPtrW")]
    public static partial IntPtr SetWindowLongPtr(IntPtr window, int index, IntPtr value);

    [LibraryImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    public static partial bool GetClientRect(IntPtr window, out Rect rect);

    [LibraryImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    public static partial bool MoveWindow(IntPtr window, int x, int y, int width, int height, [MarshalAs(UnmanagedType.Bool)] bool repaint);

    [LibraryImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    public static partial bool IsWindow(IntPtr window);
}
