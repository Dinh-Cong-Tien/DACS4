namespace LabAgent.Classroom;

/// <summary>
/// v1.19+: the teacher may send several files in a row. The message popup is single-instance (a new text replaces
/// the old one), so files saved within <see cref="Window"/> of each other are gathered into ONE notice:
/// "Đã nhận 3 file: a.pdf, b.docx, c.zip. …" instead of only the last file name staying visible.
/// Called on the UI thread only (no locking needed).
/// </summary>
public sealed class ReceivedFilesNotice
{
    public static readonly TimeSpan Window = TimeSpan.FromSeconds(30);
    private const int MaxNamesShown = 4;

    private readonly List<string> _names = new();
    private DateTime _lastUtc = DateTime.MinValue;

    public int Count => _names.Count;

    /// <summary>Records a saved file and returns the popup text covering every file of the current burst.</summary>
    public string Add(string fileName, DateTime nowUtc)
    {
        if (nowUtc - _lastUtc > Window)
        {
            _names.Clear();
        }

        _lastUtc = nowUtc;
        _names.Add(fileName);
        return Text();
    }

    public string Text()
    {
        string where = $"Desktop\\{FileReceiver.FolderName}";
        if (_names.Count == 1)
        {
            return $"Đã nhận file “{_names[0]}”. File được lưu tại {where}\\{_names[0]}.";
        }

        IEnumerable<string> shown = _names.Take(MaxNamesShown).Select(n => $"“{n}”");
        string more = _names.Count > MaxNamesShown ? $" và {_names.Count - MaxNamesShown} file khác" : string.Empty;
        return $"Đã nhận {_names.Count} file: {string.Join(", ", shown)}{more}. Các file được lưu trong thư mục {where}.";
    }
}
