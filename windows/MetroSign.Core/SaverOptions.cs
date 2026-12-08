namespace MetroSign;

/// <summary>What the saver shows. The defaults are the sign as it comes.</summary>
public sealed record SaverOptions
{
    public string? Line { get; init; }
    public string? Station { get; init; }
    /// <summary>Seconds between trains.</summary>
    public int Headway { get; init; } = 180;
    /// <summary>"ru,en", "ru" or "en".</summary>
    public string Languages { get; init; } = "ru,en";
    /// <summary>Show "Train arrived" while a train is at the platform; off blanks the digits, as on the real sign.</summary>
    public bool ArrivalMessage { get; init; } = true;
    /// <summary>Show the row that says how full each car is.</summary>
    public bool Cars { get; init; } = true;

    public static readonly (string Title, int Seconds)[] Headways =
        [("1.5 minutes", 90), ("2 minutes", 120), ("3 minutes", 180), ("4 minutes", 240), ("5 minutes", 300), ("8 minutes", 480)];

    public static readonly (string Title, string Value)[] LanguageChoices =
        [("Russian and English", "ru,en"), ("Russian", "ru"), ("English", "en")];

    // How the settings are stored, as name → text: on Windows, values under one registry key.
    // "Line" and "Station" are for every display; "Line.2" and "Station.2" override them on the
    // second display, and so on. The rest apply everywhere.

    /// <summary>The settings for one display (1, 2, …) out of the stored values.</summary>
    public static SaverOptions Read(IReadOnlyDictionary<string, string> stored, int display)
    {
        var own = stored.TryGetValue($"Line.{display}", out var line) & stored.TryGetValue($"Station.{display}", out var station);
        if (!own)
        {
            stored.TryGetValue("Line", out line);
            stored.TryGetValue("Station", out station);
        }
        return new SaverOptions
        {
            Line = line,
            Station = station,
            Headway = stored.TryGetValue("Headway", out var headway) && int.TryParse(headway, out var seconds) && seconds > 0 ? seconds : 180,
            Languages = stored.TryGetValue("Languages", out var languages) && LanguageChoices.Any(c => c.Value == languages) ? languages : "ru,en",
            ArrivalMessage = !(stored.TryGetValue("Arrival", out var arrival) && arrival == "blank"),
            Cars = !(stored.TryGetValue("Cars", out var cars) && cars == "0"),
        };
    }

    /// <summary>
    /// The values to store: these settings, the station for every display, and a station of its
    /// own for each display in <paramref name="perDisplay"/> that differs from it.
    /// </summary>
    public Dictionary<string, string> Write(IReadOnlyDictionary<int, (string Line, string Station)> perDisplay)
    {
        var stored = new Dictionary<string, string>
        {
            ["Headway"] = Headway.ToString(System.Globalization.CultureInfo.InvariantCulture),
            ["Languages"] = Languages,
            ["Arrival"] = ArrivalMessage ? "message" : "blank",
            ["Cars"] = Cars ? "1" : "0",
        };
        if (Line is not null && Station is not null)
        {
            stored["Line"] = Line;
            stored["Station"] = Station;
        }
        foreach (var (display, choice) in perDisplay)
        {
            if (display < 1 || (choice.Line == Line && choice.Station == Station)) continue;
            stored[$"Line.{display}"] = choice.Line;
            stored[$"Station.{display}"] = choice.Station;
        }
        return stored;
    }
}
