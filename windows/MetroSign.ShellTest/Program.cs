// Runs the built screen saver on Windows the ways Windows starts it, and checks what happens:
//
//   /s    covers the screen, shows the sign the renderer draws, leaves on a key or a mouse movement
//   (no arguments) and /c    the settings dialog: choices are saved on OK, shown again, kept on Cancel
//   /p <HWND>    draws the sign inside another program's window and ends when that window goes
//
//   dotnet run --project windows/MetroSign.ShellTest -c Release -- PATH\MetroSign.scr [OUTDIR]
//
// Pictures of the screen go to OUTDIR. The saver's stored settings are cleared for the run and
// put back afterwards. Needs a desktop to draw on; the exit code is the number of failed checks.

using System.Diagnostics;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Net;
using System.Net.Sockets;
using System.Runtime.InteropServices;
using System.Text;
using MetroSign;
using Microsoft.Win32;

const string RegistryKey = @"Software\MetroSignSaver";
const string Moment = "2026-12-03T19:11:42Z"; // the sign's clock during the run
const string CarsBox = "Show how full the cars are";
const string ArrivalBox = "Show “Train arrived”";
const string HoursBox = "Follow the metro";
const string Chosen = "Arrival=blank; Brightness=50; Cars=1; Headway=300; Hours=0; Languages=en; Line=1; Sign=moscow; Station=Сокольники";
// Another sign keeps its settings under its own names, beside the first one's.
const string ChosenNewYork = "Arrival=blank; Brightness=50; Cars=1; Headway=300; Hours=0; Languages=en; Line=1; Nyc.arriving=0; Nyc.brightness=100; Nyc.direction=S; Nyc.layout=platform; Nyc.line=1; Nyc.live=0; Nyc.station=South Ferry; Sign=nyc; Station=Сокольники";
// A third sign's, chosen after New York's live arrivals were switched on for the check before it.
const string ChosenLondon = "Arrival=blank; Brightness=50; Cars=1; Headway=300; Hours=0; Languages=en; Line=1; London.brightness=100; London.direction=inbound; London.kind=two; London.line=northern; London.live=0; London.station=Camden Town; Nyc.arriving=0; Nyc.brightness=100; Nyc.direction=N; Nyc.layout=platform; Nyc.line=6; Nyc.live=1; Nyc.station=Bleecker St; Sign=london; Station=Сокольники";
// A fourth sign's, chosen after London's live arrivals were switched on for the check before it.
const string ChosenBerlin = "Arrival=blank; Berlin.brightness=100; Berlin.clock=right; Berlin.display=small; Berlin.line=U8; Berlin.live=0; Berlin.station=Alexanderplatz; Berlin.text=Guten Tag; Berlin.track=2; Brightness=50; Cars=1; Headway=300; Hours=0; Languages=en; Line=1; London.brightness=100; London.direction=inbound; London.kind=two; London.line=northern; London.live=1; London.station=Camden Town; Nyc.arriving=0; Nyc.brightness=100; Nyc.direction=N; Nyc.layout=platform; Nyc.line=6; Nyc.live=1; Nyc.station=Bleecker St; Sign=berlin; Station=Сокольники";

if (args.Length < 1)
{
    Console.Error.WriteLine(@"usage: MetroSign.ShellTest PATH\MetroSign.scr [OUTDIR]");
    return 2;
}
if (!OperatingSystem.IsWindows())
{
    Console.Error.WriteLine("this test drives the screen saver's windows, so it only runs on Windows");
    return 2;
}
Console.OutputEncoding = Encoding.UTF8;
Application.SetHighDpiMode(HighDpiMode.PerMonitorV2); // sizes and positions in real pixels
var saver = Path.GetFullPath(args[0]);
var outDir = Directory.CreateDirectory(args.Length > 1 ? args[1] : Path.Combine(Path.GetTempPath(), "metro-sign-shell")).FullName;
var logFile = Path.Combine(Path.GetTempPath(), "MetroSign.log");
var screen = Screen.PrimaryScreen!.Bounds;
Console.WriteLine($"{saver}: {new FileInfo(saver).Length} bytes; screen {screen.Width} × {screen.Height}; pictures in {outDir}");

var failures = 0;
var own = Stored(); // this PC's own settings
try
{
    Store([]);
    File.Delete(logFile);

    Check("full screen with nothing stored: the default sign, leaves on a key", () =>
    {
        Expect(Stored().Count == 0, "settings were stored before any were chosen");
        FullScreen("full-screen-default", "02:48", (window, _) => Native.PostMessage(window, Native.WmKeyDown, 0x20, 0)); // the space bar
    });

    Check("settings, opened with no arguments: choices are saved on OK", () =>
    {
        using var process = Start("");
        var dialog = Dialog(process);
        var combos = Combos(dialog);
        Expect(Selected(combos[0]).StartsWith("Moscow"), $"the sign list shows \"{Selected(combos[0])}\"");
        Select(combos[2], Items(combos[2]).FindIndex(line => line.StartsWith("1 ·")), "line 1");
        Select(combos[3], Items(combos[3]).IndexOf("Сокольники"), "Сокольники");
        Select(combos[4], Items(combos[4]).IndexOf("5 minutes"), "5 minutes");
        Select(combos[5], Items(combos[5]).IndexOf("English"), "English");
        Select(combos[6], Items(combos[6]).IndexOf("50%"), "50%");
        Click(dialog, CarsBox);
        Click(dialog, ArrivalBox);
        Click(dialog, HoursBox);
        Thread.Sleep(500);
        using (var picture = Capture(RectOf(dialog))) picture.Save(Path.Combine(outDir, "settings.png"), ImageFormat.Png);
        Click(dialog, "OK");
        ExpectExit(process);
        ExpectStored(Chosen);
    });

    Check("settings, opened with /c: shows what is stored, and Cancel keeps it", () =>
    {
        using var process = Start("/c");
        var dialog = Dialog(process);
        var shown = string.Join("; ", Combos(dialog).Skip(2).Select(Selected));
        Expect(shown.StartsWith("1 ·") && shown.EndsWith("; Сокольники; 5 minutes; English; 50%"), $"the dialog shows \"{shown}\"");
        Click(dialog, CarsBox);
        Click(dialog, "Cancel");
        ExpectExit(process);
        ExpectStored(Chosen);
    });

    Check("full screen with those settings: that station, dimmed, with the car row; leaves on a mouse movement", () =>
    {
        using var usual = Reference([], "01:34", screen.Size);
        using var chosen = Reference(Stored(), "01:34", screen.Size);
        Expect(Difference(usual, chosen) > 1, "the stored settings make no difference to the picture");
        FullScreen("full-screen-stored", "01:34", (window, process) =>
        {
            Native.GetCursorPos(out var cursor);
            var corner = RectOf(window).Location;
            Native.PostMessage(window, Native.WmMouseMove, 0, Point(cursor.X - corner.X + 3, cursor.Y - corner.Y + 3));
            Thread.Sleep(700);
            Expect(!process.HasExited, "a mouse wobble of three pixels closed the saver");
            Native.PostMessage(window, Native.WmMouseMove, 0, Point(cursor.X - corner.X + 60, cursor.Y - corner.Y + 60));
        });
    });

    Check("preview: draws inside another window, ignores keys and clicks, ends with that window", () =>
    {
        using var host = new Host(new Size(152, 112)); // the size of the box in Windows' own dialog
        using var process = Start($"/p {host.Handle}", "02:48");
        try
        {
            var child = WaitForWindow(() => Children(host.Handle).FirstOrDefault(c => Owner(c) == process.Id && Native.IsWindowVisible(c)),
                "a window inside the preview box", process);
            Native.GetClientRect(host.Handle, out var client);
            var corner = new Native.Spot();
            Native.ClientToScreen(host.Handle, ref corner);
            var box = new Rectangle(corner.X, corner.Y, client.Right, client.Bottom);
            Expect(RectOf(child) == box, $"the preview is at {RectOf(child)}, the box at {box}");
            using var reference = Reference(Stored(), "02:48", box.Size);
            // Scaled down by Windows on the way to the screen, so not pixel for pixel.
            ExpectPicture("preview", box, reference, 4, process);
            Native.PostMessage(child, Native.WmKeyDown, 0x20, 0);
            Native.PostMessage(child, Native.WmLeftButtonDown, 1, Point(10, 10));
            Thread.Sleep(700);
            Expect(!process.HasExited, "a key press or a click closed the preview");
            host.Close();
            ExpectExit(process);
        }
        finally
        {
            Stop(process);
        }
    });

    Check("settings: choosing another sign shows its own stations and settings, and saves them beside the first one's", () =>
    {
        using var process = Start("");
        var dialog = Dialog(process);
        var combos = Combos(dialog);
        Select(combos[0], Items(combos[0]).FindIndex(sign => sign.StartsWith("New York")), "the New York sign");
        // The dialog lays itself out again: other lines and stations, other settings and check boxes.
        var clock = Stopwatch.StartNew();
        // New York has one list more than Moscow: simulated or live arrivals, which stays on simulated here.
        while (clock.Elapsed.TotalSeconds < 10 && !Items(Combos(dialog, 8)[3]).Contains("Bleecker St")) Thread.Sleep(100);
        combos = Combos(dialog, 8);
        Expect(Selected(combos[4]).StartsWith("Simulated"), $"arrivals are \"{Selected(combos[4])}\" before anything is chosen");
        Expect(Selected(combos[0]).StartsWith("New York"), $"the sign list shows \"{Selected(combos[0])}\"");
        Expect(Children(dialog).All(c => !Text(c).StartsWith(CarsBox, StringComparison.Ordinal)), "the Moscow sign's check boxes are still there");
        Select(combos[2], Items(combos[2]).FindIndex(line => line.StartsWith("1 ·")), "line 1");
        Select(combos[3], Items(combos[3]).IndexOf("South Ferry"), "South Ferry");
        Select(combos[5], Items(combos[5]).FindIndex(way => way.StartsWith("Downtown")), "Downtown");
        using (var picture = Capture(RectOf(dialog))) picture.Save(Path.Combine(outDir, "settings-new-york.png"), ImageFormat.Png);
        Click(dialog, "OK");
        ExpectExit(process);
        ExpectStored(ChosenNewYork);
    });

    Check("full screen with the New York sign: another size of sign, in its own housing", () =>
    {
        using var moscow = Reference(new Dictionary<string, string>(Stored()) { ["Sign"] = "moscow" }, "02:48", screen.Size);
        using var newYork = Reference(Stored(), "02:48", screen.Size);
        Expect(Difference(moscow, newYork) > 1, "the two signs look the same");
        FullScreen("full-screen-new-york", "02:48", (window, _) => Native.PostMessage(window, Native.WmKeyDown, 0x20, 0));
    });

    Check("full screen with live arrivals: the saver fetches the feed itself and shows its trains", () =>
    {
        // A feed of its own making stands in for the MTA's: three trains for Bleecker St, uptown.
        var moment = DateTimeOffset.Parse(Moment, System.Globalization.CultureInfo.InvariantCulture).ToUnixTimeSeconds();
        var body = Feed(moment, [("6", [("636N", moment + 60), ("637N", moment + 150), ("601N", moment + 3000)]),
                                 ("5", [("637N", moment + 400), ("501N", moment + 2500)]),
                                 ("6X", [("640N", moment + 100), ("637N", moment + 700), ("601N", moment + 2900)])]);
        var stored = new Dictionary<string, string>(Stored()) { ["Nyc.line"] = "6", ["Nyc.station"] = "Bleecker St", ["Nyc.direction"] = "N", ["Nyc.live"] = "1" };
        Store(stored);
        using var server = new FeedServer(body);
        using var expected = Reference(stored, null, screen.Size, body);
        using var process = Start("/s", feed: server.Url);
        try
        {
            WaitForWindow(() => Windows(process.Id).FirstOrDefault(w => RectOf(w) == screen), "a window covering the screen", process);
            // Until the feed arrives the sign shows made-up trains; the picture matches only once it has.
            ExpectPicture("full-screen-live", screen, expected, 1, process);
            Expect(server.Requests >= 1, "the saver never asked for the feed");
            Native.PostMessage(Windows(process.Id).First(w => RectOf(w) == screen), Native.WmKeyDown, 0x20, 0);
            ExpectExit(process);
        }
        finally
        {
            Stop(process);
        }
        Console.WriteLine($"      the saver asked for the feed {server.Requests} time(s)");
    });

    Check("settings: the London sign's direction is worded for its line, and again when another line is chosen", () =>
    {
        using var process = Start("");
        var dialog = Dialog(process);
        var combos = Combos(dialog, 8);
        Select(combos[0], Items(combos[0]).FindIndex(sign => sign.StartsWith("London")), "the London sign");
        // London's lists: arrivals, trains (the direction), the kind of indicator, brightness.
        var clock = Stopwatch.StartNew();
        while (clock.Elapsed.TotalSeconds < 10 && !Items(Combos(dialog, 8)[3]).Contains("Mile End")) Thread.Sleep(100);
        combos = Combos(dialog, 8);
        Expect(Selected(combos[2]) == "Central" && Selected(combos[3]) == "Mile End", $"the dialog opens at \"{Selected(combos[2])}\", \"{Selected(combos[3])}\"");
        Expect(Selected(combos[4]).StartsWith("Simulated"), $"arrivals are \"{Selected(combos[4])}\" before anything is chosen");
        Expect(Items(combos[4]).Any(item => item.Contains("Powered by TfL Open Data")), "the live choice does not carry TfL's attribution");
        Expect(Children(dialog).Any(c => Text(c).StartsWith("Powered by TfL Open Data. Contains OS data", StringComparison.Ordinal)), "the dialog does not credit TfL's data");
        Expect(Selected(combos[5]).StartsWith("Eastbound, towards"), $"on the Central line the direction reads \"{Selected(combos[5])}\"");
        Select(combos[2], Items(combos[2]).IndexOf("Northern"), "the Northern line");
        clock.Restart();
        while (clock.Elapsed.TotalSeconds < 5 && !Items(combos[5])[0].StartsWith("Northbound")) Thread.Sleep(100);
        Expect(Items(combos[5])[0].StartsWith("Northbound, towards") && Items(combos[5])[1].StartsWith("Southbound, towards"), $"on the Northern line the directions read \"{string.Join("\", \"", Items(combos[5]))}\"");
        Select(combos[3], Items(combos[3]).IndexOf("Camden Town"), "Camden Town");
        Select(combos[5], 1, "southbound");
        Expect(Selected(combos[5]).StartsWith("Southbound"), $"the direction chosen reads \"{Selected(combos[5])}\"");
        Select(combos[6], Items(combos[6]).FindIndex(kind => kind.StartsWith("Two rows (")), "the two-row indicator");
        using (var picture = Capture(RectOf(dialog))) picture.Save(Path.Combine(outDir, "settings-london.png"), ImageFormat.Png);
        Click(dialog, "OK");
        ExpectExit(process);
        ExpectStored(ChosenLondon);
    });

    Check("full screen with the London sign: a painted box with a window for the rows and one for the clock", () =>
    {
        using var newYork = Reference(new Dictionary<string, string>(Stored()) { ["Sign"] = "nyc" }, "02:48", screen.Size);
        using var london = Reference(Stored(), "02:48", screen.Size);
        Expect(Difference(newYork, london) > 1, "the two signs look the same");
        FullScreen("full-screen-london", "02:48", (window, _) => Native.PostMessage(window, Native.WmKeyDown, 0x20, 0));
    });

    Check("full screen with London's live arrivals: the saver asks for them itself and shows TfL's trains", () =>
    {
        // An answer of its own making stands in for TfL's: three trains south from Camden Town, one north, one ending there.
        var moment = DateTimeOffset.Parse(Moment, System.Globalization.CultureInfo.InvariantCulture);
        string Train(string id, string direction, string platform, string towards, int seconds, string destination = "940GZZLUMDN") =>
            $"{{\"vehicleId\":\"{id}\",\"lineId\":\"northern\",\"direction\":\"{direction}\",\"platformName\":\"{platform}\",\"towards\":\"{towards}\",\"destinationNaptanId\":\"{destination}\",\"timeToStation\":{seconds},\"expectedArrival\":\"{moment.AddSeconds(seconds):yyyy-MM-ddTHH:mm:ssZ}\"}}";
        var body = Encoding.UTF8.GetBytes("[" + string.Join(",",
            Train("031", "inbound", "Southbound - Platform 2", "Morden via Bank", 400),
            Train("012", "inbound", "Southbound - Platform 4", "Battersea via CX", 95),
            Train("044", "outbound", "Northbound - Platform 1", "Edgware", 30),
            Train("025", "inbound", "Southbound - Platform 4", "Check Front of Train", 700),
            Train("051", "inbound", "Southbound - Platform 2", "Camden Town", 200, "940GZZLUCTN")) + "]");
        var stored = new Dictionary<string, string>(Stored()) { ["London.live"] = "1" };
        Store(stored);
        using var server = new FeedServer(body);
        using var expected = Reference(stored, null, screen.Size, body);
        using var process = Start("/s", feed: server.Url);
        try
        {
            WaitForWindow(() => Windows(process.Id).FirstOrDefault(w => RectOf(w) == screen), "a window covering the screen", process);
            // Until the answer arrives the sign shows made-up trains, which differ from these only in a few
            // letters and figures: the picture has to match closely to count.
            ExpectPicture("full-screen-london-live", screen, expected, 0.05, process);
            Expect(server.Requests >= 1, "the saver never asked for the arrivals");
            Native.PostMessage(Windows(process.Id).First(w => RectOf(w) == screen), Native.WmKeyDown, 0x20, 0);
            ExpectExit(process);
        }
        finally
        {
            Stop(process);
        }
        Console.WriteLine($"      the saver asked for the arrivals {server.Requests} time(s)");
    });

    Check("settings: the Berlin sign's platforms follow its station, and its running text is typed in", () =>
    {
        using var process = Start("");
        var dialog = Dialog(process);
        var combos = Combos(dialog, 8);
        Select(combos[0], Items(combos[0]).FindIndex(sign => sign.StartsWith("Berlin")), "the Berlin sign");
        // Berlin's lists: departures, platform, size, clock, brightness; and a box for the running text.
        var clock = Stopwatch.StartNew();
        while (clock.Elapsed.TotalSeconds < 10 && !Items(Combos(dialog, 9)[3]).Contains("Friedrichsfelde")) Thread.Sleep(100);
        combos = Combos(dialog, 9);
        Expect(Selected(combos[2]).StartsWith("U5 ·") && Selected(combos[3]) == "Friedrichsfelde", $"the dialog opens at \"{Selected(combos[2])}\", \"{Selected(combos[3])}\"");
        Expect(Items(combos[4]).Any(item => item.Contains("unofficial")), "the live choice does not say its source is unofficial");
        Expect(Items(combos[5]).Count == 2 && Selected(combos[5]) == "Gleis 1, towards Hauptbahnhof", $"at Friedrichsfelde the platforms read \"{string.Join("\", \"", Items(combos[5]))}\"");
        Expect(Children(dialog).Any(c => Text(c).StartsWith("Timetable data: VBB", StringComparison.Ordinal)), "the dialog does not credit VBB's data");
        Select(combos[2], Items(combos[2]).FindIndex(line => line.StartsWith("U8 ·")), "line U8");
        Select(combos[3], Items(combos[3]).IndexOf("Hermannstraße"), "Hermannstraße");
        clock.Restart();
        while (clock.Elapsed.TotalSeconds < 5 && Items(combos[5]).Count != 1) Thread.Sleep(100);
        Expect(Items(combos[5]).Count == 1 && Items(combos[5])[0] == "Gleis 2, towards Wittenau", $"at the end of the line the platforms read \"{string.Join("\", \"", Items(combos[5]))}\"");
        Select(combos[3], Items(combos[3]).IndexOf("Alexanderplatz"), "Alexanderplatz");
        clock.Restart();
        while (clock.Elapsed.TotalSeconds < 5 && Items(combos[5]).Count != 2) Thread.Sleep(100);
        Expect(Items(combos[5]).Count == 2 && Selected(combos[5]).StartsWith("Gleis 2"), $"back at a through station: \"{string.Join("\", \"", Items(combos[5]))}\", chosen \"{Selected(combos[5])}\"");
        Select(combos[7], Items(combos[7]).IndexOf("On the right"), "the clock on the right");
        var box = Children(dialog).FirstOrDefault(c => ClassOf(c).Contains("EDIT", StringComparison.OrdinalIgnoreCase) && Native.IsWindowVisible(c));
        Expect(box != IntPtr.Zero, "the dialog has no box for the running text");
        Native.SendMessage(box, Native.WmSetText, 0, new StringBuilder("Guten Tag"));
        using (var picture = Capture(RectOf(dialog))) picture.Save(Path.Combine(outDir, "settings-berlin.png"), ImageFormat.Png);
        Click(dialog, "OK");
        ExpectExit(process);
        ExpectStored(ChosenBerlin);
    });

    Check("full screen with the Berlin sign: its box with the printed words, the clock beside it, a running text", () =>
    {
        using var london = Reference(new Dictionary<string, string>(Stored()) { ["Sign"] = "london" }, "02:48", screen.Size);
        using var berlin = Reference(Stored(), "02:48", screen.Size);
        Expect(Difference(london, berlin) > 1, "the two signs look the same");
        FullScreen("full-screen-berlin", "02:48", (window, _) => Native.PostMessage(window, Native.WmKeyDown, 0x20, 0));
    });

    Check("the clock beside the Berlin sign: a minute later its hands have moved and nothing else has", () =>
    {
        // Drawn with the saver's own logic and renderer, a frozen train and no running text.
        var logic = new SignLogic();
        logic.Configure(new Dictionary<string, string>(Stored()) { ["Berlin.text"] = "" }, 1, "02:48");
        var renderer = new SignRenderer(screen.Width, screen.Height, logic.Width, logic.Height, logic.Palette, logic.Housing);
        var leds = new byte[logic.Width * logic.Height];
        var moment = DateTimeOffset.Parse(Moment, System.Globalization.CultureInfo.InvariantCulture);
        logic.Frame(moment, leds);
        renderer.Update(leds, logic.Hands);
        var before = (int[])renderer.Pixels.Clone();
        Expect(!logic.Frame(moment.AddSeconds(10), leds), "something changed within the same minute");
        Expect(logic.Frame(moment.AddSeconds(60), leds), "nothing changed a minute later");
        var dirty = renderer.Update(leds, logic.Hands);
        int moved = 0, elsewhere = 0;
        for (var i = 0; i < before.Length; i++)
        {
            if (before[i] == renderer.Pixels[i]) continue;
            int x = i % renderer.Width, y = i / renderer.Width;
            if (x >= dirty.X && x < dirty.X + dirty.Width && y >= dirty.Y && y < dirty.Y + dirty.Height) moved++;
            else elsewhere++;
        }
        Expect(moved > 0 && elsewhere == 0 && dirty.Width > 0 && dirty.Width < screen.Width / 3, $"{moved} pixels changed inside the dial's {dirty.Width} × {dirty.Height}, {elsewhere} outside it");
        Console.WriteLine($"      {moved} pixels of the dial changed, none outside it");
    });

    Check("full screen with Berlin's live departures: the saver asks for them itself and shows the answer's trains", () =>
    {
        var moment = DateTimeOffset.Parse(Moment, System.Globalization.CultureInfo.InvariantCulture);
        string Departure(string line, string direction, string platform, int seconds) =>
            $"{{\"when\":\"{moment.AddSeconds(seconds).ToOffset(TimeSpan.FromHours(1)):yyyy-MM-ddTHH:mm:sszzz}\",\"line\":{{\"name\":\"{line}\"}},\"direction\":\"{direction}\",\"platform\":\"{platform}\"}}";
        var body = Encoding.UTF8.GetBytes("{\"departures\":[" + string.Join(",",
            Departure("U8", "Paracelsus-Bad", "2 (U8)", 520),
            Departure("U8", "Wittenau", "2 (U8)", 110),
            Departure("U8", "Hermannstraße", "1 (U8)", 40),
            Departure("U5", "Hönow", "2 (U5)", 60)) + "]}");
        var stored = new Dictionary<string, string>(Stored()) { ["Berlin.live"] = "1", ["Berlin.text"] = "" };
        Store(stored);
        using var server = new FeedServer(body);
        using var expected = Reference(stored, null, screen.Size, body);
        using var process = Start("/s", feed: server.Url);
        try
        {
            WaitForWindow(() => Windows(process.Id).FirstOrDefault(w => RectOf(w) == screen), "a window covering the screen", process);
            ExpectPicture("full-screen-berlin-live", screen, expected, 0.05, process);
            Expect(server.Requests >= 1, "the saver never asked for the departures");
            Native.PostMessage(Windows(process.Id).First(w => RectOf(w) == screen), Native.WmKeyDown, 0x20, 0);
            ExpectExit(process);
        }
        finally
        {
            Stop(process);
        }
        Console.WriteLine($"      the saver asked for the departures {server.Requests} time(s)");
    });

    Check("nothing went wrong on the way: no MetroSign.log", () =>
        Expect(!File.Exists(logFile), File.Exists(logFile) ? "the saver logged:\n" + File.ReadAllText(logFile) : ""));
}
finally
{
    Store(own);
}
Console.WriteLine(failures == 0 ? "all checks passed" : $"{failures} failed");
return failures;

// ----- The checks' parts -----

void Check(string name, Action check)
{
    try
    {
        check();
        Console.WriteLine($"ok    {name}");
    }
    catch (Exception error)
    {
        failures++;
        Console.WriteLine($"FAIL  {name}\n      {error.Message.Replace("\n", "\n      ")}");
        try
        {
            using var picture = Capture(screen);
            picture.Save(Path.Combine(outDir, $"failed-{failures}.png"), ImageFormat.Png);
        }
        catch (Exception noPicture)
        {
            Console.WriteLine($"      (no picture of the screen: {noPicture.Message})");
        }
    }
}

/// <summary>
/// Starts the saver; with a countdown, the sign is frozen at that countdown and at Moment; with a
/// feed, its clock stands at Moment and its live data comes from that address.
/// </summary>
Process Start(string arguments, string? countdown = null, string? feed = null)
{
    var info = new ProcessStartInfo(saver, arguments) { UseShellExecute = false };
    if (countdown is not null)
    {
        info.Environment["METROSIGN_FIXED"] = countdown;
        info.Environment["METROSIGN_AT"] = Moment;
    }
    if (feed is not null)
    {
        info.Environment["METROSIGN_FEED"] = feed;
        info.Environment["METROSIGN_AT"] = Moment;
    }
    return Process.Start(info) ?? throw new InvalidOperationException("the saver did not start");
}

/// <summary>Runs /s, waits for the screen to show the sign for the stored settings, then leaves.</summary>
void FullScreen(string name, string countdown, Action<IntPtr, Process> leave)
{
    using var process = Start("/s", countdown);
    try
    {
        var window = WaitForWindow(() => Windows(process.Id).FirstOrDefault(w => RectOf(w) == screen), "a window covering the screen", process);
        Expect((Native.GetWindowLongPtr(window, Native.GwlExStyle).ToInt64() & Native.WsExTopmost) != 0, "the window is not above all others");
        using var reference = Reference(Stored(), countdown, screen.Size);
        ExpectPicture(name, screen, reference, 1, process);
        leave(window, process);
        ExpectExit(process);
    }
    finally
    {
        Stop(process);
    }
}

/// <summary>Waits until that part of the screen looks like the reference, and keeps the picture.</summary>
void ExpectPicture(string name, Rectangle area, Bitmap reference, double limit, Process process)
{
    var clock = Stopwatch.StartNew();
    double difference;
    while (true)
    {
        using var seen = Capture(area);
        difference = Difference(seen, reference);
        if (difference <= limit || clock.Elapsed.TotalSeconds > 30 || process.HasExited)
        {
            seen.Save(Path.Combine(outDir, $"{name}.png"), ImageFormat.Png);
            break;
        }
        Thread.Sleep(250);
    }
    Console.WriteLine($"      {name}: differs from the renderer's picture by {difference:F2} per channel (limit {limit}) after {clock.Elapsed.TotalSeconds:F1} s");
    if (difference <= limit) return;
    reference.Save(Path.Combine(outDir, $"{name}-expected.png"), ImageFormat.Png);
    throw new InvalidOperationException(process.HasExited
        ? $"the saver ended (exit code {process.ExitCode}) before showing the sign"
        : $"the screen does not show the sign: it differs by {difference:F2} per channel, limit {limit}");
}

/// <summary>The settings dialog, once it is up with its lists filled.</summary>
IntPtr Dialog(Process process)
{
    var dialog = WaitForWindow(() => Windows(process.Id).FirstOrDefault(w => Text(w) == "Metro Sign" && Children(w).Count >= 10), "the settings dialog", process);
    Native.SetWindowPos(dialog, new IntPtr(-1), 0, 0, 0, 0, 0x0001 | 0x0002 | 0x0010); // on top, for the picture; no move, no resize, no activation
    return dialog;
}

/// <summary>
/// The dialog's lists, top to bottom: sign, display, line, station, then the sign's own (for the
/// Moscow sign: time between trains, languages, brightness; for New York: arrivals, direction, layout, brightness;
/// for London: arrivals, direction, kind of indicator, brightness; for Berlin: departures, platform, size, clock, brightness).
/// </summary>
List<IntPtr> Combos(IntPtr dialog, int expected = 7)
{
    var combos = Children(dialog).Where(c => ClassOf(c).Contains("COMBOBOX", StringComparison.OrdinalIgnoreCase) && Native.IsWindowVisible(c)).OrderBy(c => RectOf(c).Top).ToList();
    Expect(combos.Count == expected, $"the dialog has {combos.Count} lists, not {expected}");
    return combos;
}

void ExpectStored(string expected)
{
    var stored = string.Join("; ", Stored().OrderBy(pair => pair.Key, StringComparer.Ordinal).Select(pair => $"{pair.Key}={pair.Value}"));
    Expect(stored == expected, $"stored settings are \"{stored}\", expected \"{expected}\"");
}

void ExpectExit(Process process)
{
    if (!process.WaitForExit(10_000)) throw new InvalidOperationException("the saver is still running 10 s after it should have ended");
    Expect(process.ExitCode == 0, $"the saver ended with exit code {process.ExitCode}");
}

static void Stop(Process process)
{
    try
    {
        if (!process.HasExited) process.Kill();
    }
    catch
    {
        // already gone
    }
}

static void Expect(bool condition, string otherwise)
{
    if (!condition) throw new InvalidOperationException(otherwise);
}

static IntPtr WaitForWindow(Func<IntPtr> find, string what, Process process)
{
    var clock = Stopwatch.StartNew();
    while (clock.Elapsed.TotalSeconds < 30)
    {
        var window = find();
        if (window != IntPtr.Zero) return window;
        if (process.HasExited) throw new InvalidOperationException($"the saver ended (exit code {process.ExitCode}) without showing {what}");
        Thread.Sleep(200);
    }
    // Say what it did put up: a message box about a missing runtime, for one.
    var seen = Windows(process.Id, hidden: true).Select(w =>
        $"\n  {ClassOf(w)} \"{Text(w)}\" {RectOf(w)}{(Native.IsWindowVisible(w) ? "" : " hidden")}, parent {Native.GetParent(w)} [{string.Join(" | ", Children(w).Select(Text).Where(t => t.Length > 0))}]");
    throw new InvalidOperationException($"no sign of {what} after 30 s; the saver {(process.HasExited ? "has ended" : process.Responding ? "is running" : "is not responding")}; its windows: {string.Join("", seen.DefaultIfEmpty("none"))}");
}

// ----- Pictures -----

/// <summary>What the renderer draws for these settings in a window of this size.</summary>
static Bitmap Reference(Dictionary<string, string> stored, string? countdown, Size size, byte[]? live = null)
{
    var logic = new SignLogic();
    logic.Configure(stored, 1, countdown);
    if (live is not null)
    {
        Expect(logic.LiveUrls.Count == 1, $"the settings ask for {logic.LiveUrls.Count} feeds, not one");
        var note = logic.Feed([live], DateTimeOffset.Parse(Moment, System.Globalization.CultureInfo.InvariantCulture));
        Expect(note.Length == 0, $"the sign refused the feed: {note}");
    }
    var factor = SignRenderer.Oversample(size.Width, size.Height, logic.Housing);
    var renderer = new SignRenderer(size.Width * factor, size.Height * factor, logic.Width, logic.Height, logic.Palette, logic.Housing);
    var leds = new byte[logic.Width * logic.Height];
    logic.Frame(DateTimeOffset.Parse(Moment, System.Globalization.CultureInfo.InvariantCulture), leds);
    renderer.Update(leds, logic.Hands);
    var drawn = new Bitmap(renderer.Width, renderer.Height, PixelFormat.Format32bppRgb);
    var data = drawn.LockBits(new Rectangle(0, 0, drawn.Width, drawn.Height), ImageLockMode.WriteOnly, PixelFormat.Format32bppRgb);
    Marshal.Copy(renderer.Pixels, 0, data.Scan0, renderer.Pixels.Length);
    drawn.UnlockBits(data);
    if (factor == 1) return drawn;
    // A small window gets the larger picture scaled down, the way the saver paints it.
    var scaled = new Bitmap(size.Width, size.Height, PixelFormat.Format32bppRgb);
    using (var graphics = Graphics.FromImage(scaled))
    {
        graphics.InterpolationMode = InterpolationMode.HighQualityBilinear;
        graphics.DrawImage(drawn, new Rectangle(0, 0, size.Width, size.Height));
    }
    drawn.Dispose();
    return scaled;
}

static Bitmap Capture(Rectangle area)
{
    var picture = new Bitmap(area.Width, area.Height, PixelFormat.Format32bppRgb);
    using var graphics = Graphics.FromImage(picture);
    graphics.CopyFromScreen(area.Location, System.Drawing.Point.Empty, area.Size);
    return picture;
}

/// <summary>Mean difference per colour channel, 0–255, between two pictures of the same size.</summary>
static double Difference(Bitmap a, Bitmap b)
{
    if (a.Size != b.Size) return 255;
    int[] first = PixelsOf(a), second = PixelsOf(b);
    long total = 0;
    for (var i = 0; i < first.Length; i++)
    {
        int p = first[i], q = second[i];
        total += Math.Abs(((p >> 16) & 255) - ((q >> 16) & 255)) + Math.Abs(((p >> 8) & 255) - ((q >> 8) & 255)) + Math.Abs((p & 255) - (q & 255));
    }
    return total / (first.Length * 3.0);
}

static int[] PixelsOf(Bitmap picture)
{
    var pixels = new int[picture.Width * picture.Height];
    var data = picture.LockBits(new Rectangle(0, 0, picture.Width, picture.Height), ImageLockMode.ReadOnly, PixelFormat.Format32bppRgb);
    Marshal.Copy(data.Scan0, pixels, 0, pixels.Length);
    picture.UnlockBits(data);
    return pixels;
}

// ----- Other programs' windows -----

/// <summary>A program's windows, wherever they are: on the desktop or inside another program's window.</summary>
static List<IntPtr> Windows(int process, bool hidden = false)
{
    var found = new List<IntPtr>();
    Native.EnumWindows((window, _) =>
    {
        foreach (var each in Children(window).Prepend(window))
        {
            if (Owner(each) == process && (hidden || Native.IsWindowVisible(each)) && !found.Contains(each)) found.Add(each);
        }
        return true;
    }, IntPtr.Zero);
    return found;
}

static List<IntPtr> Children(IntPtr parent)
{
    var found = new List<IntPtr>();
    Native.EnumChildWindows(parent, (window, _) =>
    {
        found.Add(window);
        return true;
    }, IntPtr.Zero);
    return found;
}

static int Owner(IntPtr window)
{
    Native.GetWindowThreadProcessId(window, out var process);
    return (int)process;
}

static Rectangle RectOf(IntPtr window)
{
    Native.GetWindowRect(window, out var rect);
    return Rectangle.FromLTRB(rect.Left, rect.Top, rect.Right, rect.Bottom);
}

static string Text(IntPtr window)
{
    var text = new StringBuilder(512);
    Native.SendMessage(window, Native.WmGetText, text.Capacity, text);
    return text.ToString();
}

static string ClassOf(IntPtr window)
{
    var name = new StringBuilder(256);
    Native.GetClassName(window, name, name.Capacity);
    return name.ToString();
}

static List<string> Items(IntPtr combo)
{
    var items = new List<string>();
    var count = (int)Native.SendMessage(combo, Native.CbGetCount, 0, 0);
    for (var i = 0; i < count; i++)
    {
        var text = new StringBuilder(512);
        Native.SendMessage(combo, Native.CbGetLbText, i, text);
        items.Add(text.ToString());
    }
    return items;
}

static string Selected(IntPtr combo)
{
    var index = (int)Native.SendMessage(combo, Native.CbGetCurSel, 0, 0);
    return index < 0 ? "" : Items(combo)[index];
}

/// <summary>Picks an item the way a person does: the list changes, then tells its dialog.</summary>
static void Select(IntPtr combo, int index, string what)
{
    Expect(index >= 0, $"\"{what}\" is not in the list: {string.Join(", ", Items(combo).Take(12))}");
    Native.SendMessage(combo, Native.CbSetCurSel, index, 0);
    var command = (Native.CbnSelChange << 16) | (Native.GetDlgCtrlID(combo) & 0xFFFF);
    Native.SendMessage(Native.GetParent(combo), Native.WmCommand, command, combo);
}

/// <summary>Presses the button or check box whose label starts with this text.</summary>
static void Click(IntPtr dialog, string label)
{
    var button = Children(dialog).FirstOrDefault(c => Text(c).StartsWith(label, StringComparison.Ordinal));
    Expect(button != IntPtr.Zero, $"the dialog has no \"{label}\": {string.Join(" | ", Children(dialog).Select(Text).Where(t => t.Length > 0))}");
    Native.SendMessage(button, Native.BmClick, 0, 0);
}

/// <summary>A position inside a window, as mouse messages carry it.</summary>
static nint Point(int x, int y) => (nint)(((y & 0xFFFF) << 16) | (x & 0xFFFF));

// ----- The saver's stored settings -----

static Dictionary<string, string> Stored()
{
    var stored = new Dictionary<string, string>();
    using var key = Registry.CurrentUser.OpenSubKey(RegistryKey);
    if (key is null) return stored;
    foreach (var name in key.GetValueNames()) stored[name] = Convert.ToString(key.GetValue(name), System.Globalization.CultureInfo.InvariantCulture) ?? "";
    return stored;
}

static void Store(Dictionary<string, string> values)
{
    Registry.CurrentUser.DeleteSubKeyTree(RegistryKey, throwOnMissingSubKey: false);
    if (values.Count == 0) return;
    using var key = Registry.CurrentUser.CreateSubKey(RegistryKey);
    foreach (var (name, value) in values) key.SetValue(name, value);
}

/// <summary>
/// A GTFS-realtime feed as bytes: when it was made, and each train's route with its coming stops
/// and the time it is due at each (see src/signs/nyc-irt/feed.js for the layout).
/// </summary>
static byte[] Feed(long timestamp, (string Route, (string Stop, long Time)[] Stops)[] trips)
{
    static byte[] Varint(long value)
    {
        var bytes = new List<byte>();
        for (var v = (ulong)value; ; v >>= 7)
        {
            if (v < 128) { bytes.Add((byte)v); return [.. bytes]; }
            bytes.Add((byte)((v & 127) | 128));
        }
    }
    static byte[] Field(int number, int wire, byte[] body) =>
        [.. Varint(number * 8 + wire), .. (wire == 2 ? Varint(body.Length) : []), .. body];
    static byte[] Text(string text) => Encoding.ASCII.GetBytes(text);
    var feed = new List<byte>(Field(1, 2, [.. Field(1, 2, Text("1.0")), .. Field(3, 0, Varint(timestamp))]));
    for (var i = 0; i < trips.Length; i++)
    {
        var update = new List<byte>(Field(1, 2, [.. Field(1, 2, Text($"trip{i}")), .. Field(5, 2, Text(trips[i].Route))]));
        foreach (var (stop, time) in trips[i].Stops)
            update.AddRange(Field(2, 2, [.. Field(2, 2, Field(2, 0, Varint(time))), .. Field(4, 2, Text(stop))]));
        feed.AddRange(Field(2, 2, [.. Field(1, 2, Text(i.ToString())), .. Field(3, 2, [.. update])]));
    }
    return [.. feed];
}

/// <summary>A web server on this machine that answers every request with one body: the feed the saver is pointed at.</summary>
internal sealed class FeedServer : IDisposable
{
    private readonly TcpListener _listener = new(IPAddress.Loopback, 0);
    private readonly byte[] _body;
    private int _requests;

    public int Requests => Volatile.Read(ref _requests);
    public string Url => $"http://127.0.0.1:{((IPEndPoint)_listener.LocalEndpoint).Port}/feed";

    public FeedServer(byte[] body)
    {
        _body = body;
        _listener.Start();
        new Thread(Serve) { IsBackground = true }.Start();
    }

    private void Serve()
    {
        try
        {
            while (true)
            {
                using var client = _listener.AcceptTcpClient();
                using var stream = client.GetStream();
                // Read the request as far as the blank line that ends its headers.
                var seen = new List<byte>();
                var one = new byte[1];
                while (stream.Read(one, 0, 1) == 1)
                {
                    seen.Add(one[0]);
                    if (seen.Count >= 4 && seen[^4] == 13 && seen[^3] == 10 && seen[^2] == 13 && seen[^1] == 10) break;
                }
                var head = Encoding.ASCII.GetBytes($"HTTP/1.1 200 OK\r\nContent-Type: application/octet-stream\r\nContent-Length: {_body.Length}\r\nConnection: close\r\n\r\n");
                stream.Write(head);
                stream.Write(_body);
                Interlocked.Increment(ref _requests);
            }
        }
        catch (Exception error) when (error is SocketException or ObjectDisposedException or IOException or InvalidOperationException)
        {
            // stopped
        }
    }

    public void Dispose() => _listener.Stop();
}

/// <summary>A small window of this program's, standing in for the preview box of Windows' dialog.</summary>
internal sealed class Host : IDisposable
{
    private readonly Thread _thread;
    private Form? _form;

    public IntPtr Handle { get; private set; }

    public Host(Size size)
    {
        using var ready = new ManualResetEventSlim();
        // Its own thread, handling messages all along: the saver's window becomes this one's child.
        _thread = new Thread(() =>
        {
            _form = new Form
            {
                Text = "Preview box",
                FormBorderStyle = FormBorderStyle.None,
                StartPosition = FormStartPosition.Manual,
                Location = new Point(80, 80),
                AutoScaleMode = AutoScaleMode.None,
                ClientSize = size,
                TopMost = true,
                ShowInTaskbar = false,
                BackColor = Color.DimGray,
            };
            _form.Shown += (_, _) =>
            {
                Handle = _form.Handle;
                ready.Set();
            };
            Application.Run(_form);
        }) { IsBackground = true };
        _thread.SetApartmentState(ApartmentState.STA);
        _thread.Start();
        if (!ready.Wait(15_000)) throw new InvalidOperationException("the preview box did not open");
    }

    public void Close()
    {
        if (_form is { IsHandleCreated: true, IsDisposed: false } form) form.Invoke(form.Close);
        _thread.Join(5_000);
    }

    public void Dispose() => Close();
}

internal static class Native
{
    public const int WmSetText = 0x000C, WmGetText = 0x000D, WmKeyDown = 0x0100, WmCommand = 0x0111, WmMouseMove = 0x0200, WmLeftButtonDown = 0x0201;
    public const int CbGetCount = 0x0146, CbGetCurSel = 0x0147, CbGetLbText = 0x0148, CbSetCurSel = 0x014E, CbnSelChange = 1;
    public const int BmClick = 0x00F5;
    public const int GwlExStyle = -20;
    public const long WsExTopmost = 0x00000008;

    public delegate bool EachWindow(IntPtr window, IntPtr unused);

    [StructLayout(LayoutKind.Sequential)]
    public struct Rect
    {
        public int Left, Top, Right, Bottom;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct Spot
    {
        public int X, Y;
    }

    [DllImport("user32.dll")]
    public static extern bool EnumWindows(EachWindow each, IntPtr unused);

    [DllImport("user32.dll")]
    public static extern bool EnumChildWindows(IntPtr parent, EachWindow each, IntPtr unused);

    [DllImport("user32.dll")]
    public static extern uint GetWindowThreadProcessId(IntPtr window, out uint process);

    [DllImport("user32.dll")]
    public static extern bool IsWindowVisible(IntPtr window);

    [DllImport("user32.dll")]
    public static extern bool GetWindowRect(IntPtr window, out Rect rect);

    [DllImport("user32.dll")]
    public static extern bool GetClientRect(IntPtr window, out Rect rect);

    [DllImport("user32.dll")]
    public static extern bool ClientToScreen(IntPtr window, ref Spot spot);

    [DllImport("user32.dll")]
    public static extern bool GetCursorPos(out Spot spot);

    [DllImport("user32.dll", EntryPoint = "GetWindowLongPtrW")]
    public static extern IntPtr GetWindowLongPtr(IntPtr window, int index);

    [DllImport("user32.dll")]
    public static extern IntPtr GetParent(IntPtr window);

    [DllImport("user32.dll")]
    public static extern int GetDlgCtrlID(IntPtr window);

    [DllImport("user32.dll")]
    public static extern bool SetWindowPos(IntPtr window, IntPtr after, int x, int y, int width, int height, uint flags);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern int GetClassName(IntPtr window, StringBuilder name, int capacity);

    [DllImport("user32.dll", EntryPoint = "SendMessageW")]
    public static extern IntPtr SendMessage(IntPtr window, int message, nint first, nint second);

    [DllImport("user32.dll", EntryPoint = "SendMessageW", CharSet = CharSet.Unicode)]
    public static extern IntPtr SendMessage(IntPtr window, int message, nint first, StringBuilder text);

    [DllImport("user32.dll", EntryPoint = "PostMessageW")]
    public static extern bool PostMessage(IntPtr window, int message, nint first, nint second);
}
