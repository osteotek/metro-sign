namespace MetroSign;

/// <summary>
/// The saver's settings: the station for every display or for one of them, the time between
/// trains, the languages, the brightness, and whether to follow the metro's hours and to show the
/// arrival message and the car-load row.
/// </summary>
internal sealed class SettingsForm : Form
{
    private readonly ComboBox _display = Combo(18);
    private readonly ComboBox _line = Combo(54);
    private readonly ComboBox _station = Combo(90);
    private readonly ComboBox _headway = Combo(126);
    private readonly ComboBox _languages = Combo(162);
    private readonly ComboBox _brightness = Combo(198);
    private readonly CheckBox _hours = new() { Text = "Follow the metro’s first and last trains", Left = 124, Top = 234, Width = 330 };
    private readonly CheckBox _arrival = new() { Text = "Show “Train arrived” while a train is at the platform", Left = 124, Top = 260, Width = 330 };
    private readonly CheckBox _cars = new() { Text = "Show how full the cars are", Left = 124, Top = 286, Width = 330 };

    private IReadOnlyList<(string Id, string Name, string[] Stations)> _lines = [];
    // The station chosen for each display; 0 stands for "all displays".
    private readonly Dictionary<int, (string Line, string Station)> _choices = [];
    private int _shown;
    private bool _filling;

    private static ComboBox Combo(int top) => new() { DropDownStyle = ComboBoxStyle.DropDownList, Left = 124, Top = top, Width = 330 };

    public SettingsForm()
    {
        Text = "Metro Sign";
        FormBorderStyle = FormBorderStyle.FixedDialog;
        MaximizeBox = false;
        MinimizeBox = false;
        ShowInTaskbar = false;
        StartPosition = FormStartPosition.CenterScreen;
        AutoScaleMode = AutoScaleMode.Dpi;
        ClientSize = new Size(474, 368);

        Label Caption(string text, int top) => new() { Text = text, Left = 14, Top = top, Width = 104, TextAlign = ContentAlignment.MiddleRight };
        var ok = new Button { Text = "OK", Left = 284, Top = 324, Width = 80, DialogResult = DialogResult.OK };
        var cancel = new Button { Text = "Cancel", Left = 374, Top = 324, Width = 80, DialogResult = DialogResult.Cancel };
        Controls.AddRange([
            Caption("Display:", 18), _display,
            Caption("Line:", 54), _line,
            Caption("Station:", 90), _station,
            Caption("Train every:", 126), _headway,
            Caption("Languages:", 162), _languages,
            Caption("Brightness:", 198), _brightness,
            _hours, _arrival, _cars, ok, cancel,
        ]);
        AcceptButton = ok;
        CancelButton = cancel;
        _display.SelectedIndexChanged += (_, _) => ShowChoice(_display.SelectedIndex);
        _line.SelectedIndexChanged += (_, _) => { ShowStations(); NoteChoice(); };
        _station.SelectedIndexChanged += (_, _) => NoteChoice();
        ok.Click += (_, _) => Save();
    }

    protected override void OnLoad(EventArgs e)
    {
        base.OnLoad(e);
        try
        {
            UseWaitCursor = true;
            var logic = new SignLogic();           // the station list lives in the shared script
            _lines = logic.Lines();
            var stored = Settings.Load();
            var displays = Math.Max(1, Screen.AllScreens.Length);

            // What is saved now: the shared station (or the default), and any display's own.
            var shared = SaverOptions.Read(stored, 0);
            _choices[0] = (shared.Line ?? logic.Line, shared.Station ?? logic.Station);
            for (var display = 1; display <= displays; display++)
            {
                if (stored.TryGetValue($"Line.{display}", out var line) && stored.TryGetValue($"Station.{display}", out var station))
                    _choices[display] = (line, station);
            }

            _filling = true;
            _display.Items.Add("All displays");
            for (var display = 1; display <= displays; display++) _display.Items.Add($"Display {display}");
            _display.Enabled = displays > 1;       // one display: there is only "all"
            foreach (var line in _lines) _line.Items.Add($"{line.Id} · {line.Name}");
            foreach (var (title, _) in SaverOptions.Headways) _headway.Items.Add(title);
            foreach (var (title, _) in SaverOptions.LanguageChoices) _languages.Items.Add(title);
            foreach (var percent in SaverOptions.BrightnessLevels) _brightness.Items.Add($"{percent}%");
            _headway.SelectedIndex = Math.Max(0, Array.FindIndex(SaverOptions.Headways, h => h.Seconds == shared.Headway));
            _brightness.SelectedIndex = Math.Max(0, Array.IndexOf(SaverOptions.BrightnessLevels, shared.Brightness));
            _hours.Checked = shared.Hours;
            _languages.SelectedIndex = Math.Max(0, Array.FindIndex(SaverOptions.LanguageChoices, c => c.Value == shared.Languages));
            _arrival.Checked = shared.ArrivalMessage;
            _cars.Checked = shared.Cars;
            _filling = false;
            _display.SelectedIndex = 0;            // shows the shared station
        }
        catch (Exception error)
        {
            Program.Log(error);
            MessageBox.Show(this, "The station list could not be loaded. Details are in %TEMP%\\MetroSign.log.", Text);
            Close();
        }
        finally
        {
            UseWaitCursor = false;
        }
    }

    /// <summary>Puts a display's station in the line and station lists (its own, or the shared one).</summary>
    private void ShowChoice(int display)
    {
        if (_filling || display < 0) return;
        _shown = display;
        var choice = _choices.TryGetValue(display, out var own) ? own : _choices[0];
        _filling = true;
        var index = _lines.ToList().FindIndex(l => l.Id == choice.Line);
        _line.SelectedIndex = index < 0 ? 0 : index;
        ShowStations();
        var station = _station.Items.IndexOf(choice.Station);
        _station.SelectedIndex = station < 0 ? 0 : station;
        _filling = false;
    }

    private void ShowStations()
    {
        var keep = _filling;
        _filling = true;
        _station.Items.Clear();
        if (_line.SelectedIndex >= 0)
        {
            _station.Items.AddRange(_lines[_line.SelectedIndex].Stations);
            _station.SelectedIndex = 0;
        }
        _filling = keep;
    }

    /// <summary>Remembers what the lists show as the choice for the display being edited.</summary>
    private void NoteChoice()
    {
        if (_filling || _line.SelectedIndex < 0 || _station.SelectedItem is not string station) return;
        _choices[_shown] = (_lines[_line.SelectedIndex].Id, station);
    }

    private void Save()
    {
        try
        {
            var options = new SaverOptions
            {
                Line = _choices[0].Line,
                Station = _choices[0].Station,
                Headway = SaverOptions.Headways[Math.Max(0, _headway.SelectedIndex)].Seconds,
                Languages = SaverOptions.LanguageChoices[Math.Max(0, _languages.SelectedIndex)].Value,
                Brightness = SaverOptions.BrightnessLevels[Math.Max(0, _brightness.SelectedIndex)],
                Hours = _hours.Checked,
                ArrivalMessage = _arrival.Checked,
                Cars = _cars.Checked,
            };
            Settings.Save(options.Write(_choices.Where(c => c.Key >= 1).ToDictionary(c => c.Key, c => c.Value)));
        }
        catch (Exception error)
        {
            Program.Log(error);
        }
    }
}
