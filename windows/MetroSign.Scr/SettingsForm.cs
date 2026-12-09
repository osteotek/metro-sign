using System.Text.Json;

namespace MetroSign;

/// <summary>
/// The saver's settings: which sign, its station for every display or for one of them, and the
/// sign's own options. Everything in it — the signs, their lines and stations, the options and
/// their choices — comes from the shared script (see dialog() in saver/entry.js); nothing here
/// is particular to a sign.
/// </summary>
internal sealed class SettingsForm : Form
{
    private const int Left0 = 124, FieldWidth = 340, RowHeight = 36, CheckHeight = 26;

    private readonly ComboBox _sign = Combo();
    private readonly ComboBox _display = Combo();
    private readonly ComboBox _group = Combo();
    private readonly ComboBox _station = Combo();
    private readonly Label _groupCaption = Caption("Line:");
    private readonly Button _ok = new() { Text = "OK", Width = 80, DialogResult = DialogResult.OK };
    private readonly Button _cancel = new() { Text = "Cancel", Width = 80, DialogResult = DialogResult.Cancel };
    private readonly List<Control> _optionControls = [];           // captions too, so they can be taken away again
    // Each option's control with the values it stands for: a list's choices in order, or a check box's off and on.
    private readonly List<(string Key, Control Control, string[] Values)> _options = [];

    private SignLogic? _logic;
    private Dictionary<string, string> _stored = [];
    private string[] _signIds = [];
    private string _shownSign = "";
    private (string Id, string[] Stations)[] _groups = [];
    // The station chosen for each display; 0 stands for "all displays".
    private readonly Dictionary<int, (string Group, string Station)> _choices = [];
    private int _shown;
    private bool _filling;
    private bool _worded;                     // the choices' labels follow the shared station's line

    private static ComboBox Combo() => new() { DropDownStyle = ComboBoxStyle.DropDownList, Left = Left0, Width = FieldWidth };
    private static Label Caption(string text) => new() { Text = text, Left = 14, Width = 104, TextAlign = ContentAlignment.MiddleRight };

    public SettingsForm()
    {
        Text = "Metro Sign";
        FormBorderStyle = FormBorderStyle.FixedDialog;
        MaximizeBox = false;
        MinimizeBox = false;
        ShowInTaskbar = false;
        StartPosition = FormStartPosition.CenterScreen;
        AutoScaleMode = AutoScaleMode.Dpi;
        ClientSize = new Size(484, 300);
        AcceptButton = _ok;
        CancelButton = _cancel;
        _sign.SelectedIndexChanged += (_, _) => { if (!_filling && _sign.SelectedIndex >= 0) ShowSign(_signIds[_sign.SelectedIndex]); };
        _display.SelectedIndexChanged += (_, _) => ShowChoice(_display.SelectedIndex);
        _group.SelectedIndexChanged += (_, _) => { ShowStations(); NoteChoice(); };
        _station.SelectedIndexChanged += (_, _) => NoteChoice();
        _ok.Click += (_, _) => Save();
    }

    protected override void OnLoad(EventArgs e)
    {
        base.OnLoad(e);
        try
        {
            UseWaitCursor = true;
            _logic = new SignLogic();              // the signs and their settings live in the shared script
            _stored = Settings.Load();
            ShowSign(null);
        }
        catch (Exception error)
        {
            Program.Log(error);
            MessageBox.Show(this, "The settings could not be loaded. Details are in %TEMP%\\MetroSign.log.", Text);
            Close();
        }
        finally
        {
            UseWaitCursor = false;
        }
    }

    /// <summary>Lays the dialog out for a sign (null: the stored one).</summary>
    private void ShowSign(string? sign)
    {
        if (_logic is null) return;
        var displays = Math.Max(1, Screen.AllScreens.Length);
        using var model = _logic.Dialog(_stored, displays, sign);
        var root = model.RootElement;
        static string Text(JsonElement e, string name) => e.GetProperty(name).GetString() ?? "";

        _filling = true;
        SuspendLayout();
        var first = Controls.Count == 0;
        if (first) Controls.AddRange([Caption("Sign:"), _sign, Caption("Display:"), _display, _groupCaption, _group, Caption("Station:"), _station, _ok, _cancel]);
        foreach (var control in _optionControls) { Controls.Remove(control); control.Dispose(); }
        _optionControls.Clear();
        _options.Clear();

        var signs = root.GetProperty("signs").EnumerateArray().ToArray();
        _signIds = signs.Select(s => Text(s, "id")).ToArray();
        _shownSign = Text(root, "sign");
        _worded = root.TryGetProperty("worded", out var worded) && worded.ValueKind == JsonValueKind.True;
        if (first)
        {
            // Filled once: this method also runs from the list's own change, when it must be left alone.
            _sign.Items.AddRange(signs.Select(s => (object)Text(s, "name")).ToArray());
            _sign.SelectedIndex = Math.Max(0, Array.IndexOf(_signIds, _shownSign));
        }

        _display.Items.Clear();
        _display.Items.Add("All displays");
        for (var display = 1; display <= displays; display++) _display.Items.Add($"Display {display}");
        _display.Enabled = displays > 1;           // one display: there is only "all"

        _groupCaption.Text = Text(root, "groupLabel") + ":";
        var groups = root.GetProperty("groups").EnumerateArray().ToArray();
        _groups = groups.Select(g => (Text(g, "id"), g.GetProperty("stations").EnumerateArray().Select(s => s.GetString() ?? "").ToArray())).ToArray();
        _group.Items.Clear();
        _group.Items.AddRange(groups.Select(g => (object)Text(g, "title")).ToArray());

        // What is stored now: the shared station (or the sign's default), and any display's own.
        _choices.Clear();
        var index = 0;
        foreach (var place in root.GetProperty("places").EnumerateArray())
        {
            if (place.ValueKind == JsonValueKind.Object) _choices[index] = (Text(place, "group"), Text(place, "station"));
            index++;
        }

        // The rows, top to bottom: the four above, then the sign's lists, then its check boxes.
        var top = 18;
        void Place(Control caption, Control field)
        {
            caption.Top = top;
            field.Top = top;
            top += RowHeight;
        }
        Place(Controls[0], _sign);
        Place(Controls[2], _display);
        Place(_groupCaption, _group);
        Place(Controls[6], _station);
        foreach (var option in root.GetProperty("options").EnumerateArray().Where(o => Text(o, "kind") == "choice"))
        {
            var choices = option.GetProperty("choices").EnumerateArray().ToArray();
            var values = choices.Select(c => Text(c, "value")).ToList();
            var list = Combo();
            list.Items.AddRange(choices.Select(c => (object)Text(c, "label")).ToArray());
            // A stored value that is not on the list (set by hand) is shown as itself.
            var value = Text(option, "value");
            if (!values.Contains(value))
            {
                values.Add(value);
                list.Items.Add(value);
            }
            list.SelectedIndex = values.IndexOf(value);
            var caption = Caption(Text(option, "label") + ":");
            Place(caption, list);
            _optionControls.AddRange([caption, list]);
            _options.Add((Text(option, "key"), list, values.ToArray()));
        }
        foreach (var option in root.GetProperty("options").EnumerateArray().Where(o => Text(o, "kind") == "text"))
        {
            // A line of text typed in (Berlin's running text): kept as it is, with no list of values.
            var box = new TextBox { Left = Left0, Width = FieldWidth, Text = Text(option, "value"), MaxLength = option.TryGetProperty("max", out var max) ? max.GetInt32() : 200 };
            var caption = Caption(Text(option, "label") + ":");
            Place(caption, box);
            _optionControls.AddRange([caption, box]);
            _options.Add((Text(option, "key"), box, []));
        }
        foreach (var option in root.GetProperty("options").EnumerateArray().Where(o => Text(o, "kind") == "check"))
        {
            var box = new CheckBox { Text = Text(option, "label"), Left = Left0, Top = top, Width = FieldWidth, Checked = Text(option, "value") == Text(option, "on") };
            top += CheckHeight;
            _optionControls.Add(box);
            _options.Add((Text(option, "key"), box, [Text(option, "off"), Text(option, "on")]));
        }
        if (root.TryGetProperty("credit", out var credit) && credit.GetString() is { Length: > 0 } line)
        {
            // Whose data the sign is made from, where its licence asks for that to be said.
            _optionControls.Add(new Label { Text = line, Left = 14, Top = top + 4, Width = Left0 + FieldWidth - 8, Height = 30, ForeColor = SystemColors.GrayText, Font = new Font(Font.FontFamily, 7.5f) });
            top += 36;
        }
        Controls.AddRange(_optionControls.ToArray());
        top += 14;
        (_ok.Left, _ok.Top, _cancel.Left, _cancel.Top) = (Left0 + FieldWidth - 170, top, Left0 + FieldWidth - 80, top);
        ClientSize = new Size(Left0 + FieldWidth + 20, top + 44);
        ResumeLayout();
        _filling = false;
        _display.SelectedIndex = -1;
        _display.SelectedIndex = 0;                // shows the shared station
    }

    /// <summary>Puts a display's station in the line and station lists (its own, or the shared one).</summary>
    private void ShowChoice(int display)
    {
        if (_filling || display < 0 || !_choices.TryGetValue(0, out var shared)) return;
        _shown = display;
        var choice = _choices.TryGetValue(display, out var own) ? own : shared;
        _filling = true;
        var index = Array.FindIndex(_groups, g => g.Id == choice.Group);
        _group.SelectedIndex = index < 0 ? 0 : index;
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
        if (_group.SelectedIndex >= 0)
        {
            _station.Items.AddRange(_groups[_group.SelectedIndex].Stations);
            _station.SelectedIndex = 0;
        }
        _filling = keep;
    }

    /// <summary>Remembers what the lists show as the choice for the display being edited.</summary>
    private void NoteChoice()
    {
        if (_filling || _group.SelectedIndex < 0 || _station.SelectedItem is not string station) return;
        _choices[_shown] = (_groups[_group.SelectedIndex].Id, station);
        if (_shown == 0) WordOptions();
    }

    /// <summary>
    /// A sign's choices can differ from station to station: other words (London's directions) or
    /// other choices (Berlin's platforms). Fills the lists already showing with the shared
    /// station's, keeping what was chosen where it is still on the list.
    /// </summary>
    private void WordOptions()
    {
        if (!_worded || _logic is null || !_choices.TryGetValue(0, out var shared)) return;
        try
        {
            var lists = _logic.Wording(_shownSign, shared.Group, shared.Station);
            for (var i = 0; i < _options.Count; i++)
            {
                var (key, control, values) = _options[i];
                if (control is not ComboBox list || !lists.TryGetValue(key, out var choices)) continue;
                var chosen = list.SelectedIndex >= 0 && list.SelectedIndex < values.Length ? values[list.SelectedIndex] : "";
                var next = choices.Select(choice => choice.Value).ToArray();
                list.Items.Clear();
                list.Items.AddRange(choices.Select(choice => (object)choice.Label).ToArray());
                list.SelectedIndex = Math.Max(0, Array.IndexOf(next, chosen));
                _options[i] = (key, control, next);
            }
        }
        catch (Exception error)
        {
            Program.Log(error);
        }
    }

    private void Save()
    {
        try
        {
            if (_logic is null || !_choices.TryGetValue(0, out var shared)) return;
            // The shared station first, then each display's own, or nothing where it has none.
            var places = new List<(string, string)?> { shared };
            for (var display = 1; display <= Math.Max(1, Screen.AllScreens.Length); display++)
                places.Add(_choices.TryGetValue(display, out var own) ? own : null);
            var values = new Dictionary<string, string>();
            foreach (var (key, control, list) in _options)
            {
                if (control is TextBox typed)
                {
                    values[key] = typed.Text;
                    continue;
                }
                var index = control is ComboBox combo ? combo.SelectedIndex : control is CheckBox { Checked: true } ? 1 : 0;
                if (index >= 0 && index < list.Length) values[key] = list[index];
            }
            // The script decides what is kept under which name.
            var (set, remove) = _logic.Storing(_shownSign, places, values);
            Settings.Save(set, remove);
        }
        catch (Exception error)
        {
            Program.Log(error);
        }
    }
}
