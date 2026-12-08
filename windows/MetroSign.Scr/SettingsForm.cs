namespace MetroSign;

/// <summary>The saver's settings: which line and station the sign shows.</summary>
internal sealed class SettingsForm : Form
{
    private readonly ComboBox _line = new() { DropDownStyle = ComboBoxStyle.DropDownList, Left = 90, Top = 18, Width = 330 };
    private readonly ComboBox _station = new() { DropDownStyle = ComboBoxStyle.DropDownList, Left = 90, Top = 54, Width = 330 };
    private IReadOnlyList<(string Id, string Name, string[] Stations)> _lines = [];

    public SettingsForm()
    {
        Text = "Metro Sign";
        FormBorderStyle = FormBorderStyle.FixedDialog;
        MaximizeBox = false;
        MinimizeBox = false;
        ShowInTaskbar = false;
        StartPosition = FormStartPosition.CenterScreen;
        AutoScaleMode = AutoScaleMode.Dpi;
        ClientSize = new Size(440, 140);

        var ok = new Button { Text = "OK", Left = 250, Top = 98, Width = 80, DialogResult = DialogResult.OK };
        var cancel = new Button { Text = "Cancel", Left = 340, Top = 98, Width = 80, DialogResult = DialogResult.Cancel };
        Controls.AddRange([
            new Label { Text = "Line:", Left = 14, Top = 21, Width = 70, TextAlign = ContentAlignment.MiddleRight },
            _line,
            new Label { Text = "Station:", Left = 14, Top = 57, Width = 70, TextAlign = ContentAlignment.MiddleRight },
            _station,
            ok,
            cancel,
        ]);
        AcceptButton = ok;
        CancelButton = cancel;
        _line.SelectedIndexChanged += (_, _) => ShowStations();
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
            var (savedLine, savedStation) = Settings.Load();
            foreach (var line in _lines) _line.Items.Add($"{line.Id} · {line.Name}");
            var index = _lines.ToList().FindIndex(l => l.Id == (savedLine ?? logic.Line));
            _line.SelectedIndex = index < 0 ? 0 : index;
            var station = _station.Items.IndexOf(savedStation ?? logic.Station);
            if (station >= 0) _station.SelectedIndex = station;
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

    private void ShowStations()
    {
        _station.Items.Clear();
        if (_line.SelectedIndex < 0) return;
        _station.Items.AddRange(_lines[_line.SelectedIndex].Stations);
        _station.SelectedIndex = 0;
    }

    private void Save()
    {
        if (_line.SelectedIndex < 0 || _station.SelectedItem is not string station) return;
        try
        {
            Settings.Save(_lines[_line.SelectedIndex].Id, station);
        }
        catch (Exception error)
        {
            Program.Log(error);
        }
    }
}
