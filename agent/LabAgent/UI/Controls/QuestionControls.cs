using System.Drawing.Drawing2D;
using System.Globalization;
using System.Runtime.InteropServices;
using LabAgent.Exam;
using LabAgent.Logging;

namespace LabAgent.UI.Controls;

/// <summary>
/// One answer option: a real <see cref="RadioButton"/> (grouping, Space key, accessibility) painted as a
/// full-width bordered row whose text wraps.
/// </summary>
internal sealed class OptionButton : RadioButton
{
    private bool _hover;

    public OptionButton(string letter, string text)
    {
        Letter = letter;
        Text = text;
        AutoSize = false;
        AutoCheck = true;
        UseMnemonic = false;
        Margin = Padding.Empty;
        Cursor = Cursors.Hand;
        SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint
               | ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
    }

    /// <summary>Value sent as <c>selected</c> (A–F).</summary>
    public string Letter { get; }

    private int TextLeft => LogicalToDeviceUnits(44);

    private int TextTop => LogicalToDeviceUnits(10);

    public int MeasureHeight(int width) => OptionPainter.MeasureHeight(this, width, TextLeft, TextTop);

    protected override void OnEnter(EventArgs e)
    {
        // RadioButton.OnEnter "clicks" (checks) the button whenever focus arrives without the mouse or
        // the Tab key - e.g. when the Kiosk is re-activated after a focus loss. In an exam that would
        // silently pick an answer, so base.OnEnter is intentionally NOT called: answers change only by
        // mouse click or the Space key.
        Invalidate();
    }

    protected override void OnLostFocus(EventArgs e)
    {
        base.OnLostFocus(e);
        Invalidate();
    }

    protected override void OnCheckedChanged(EventArgs e)
    {
        base.OnCheckedChanged(e);
        Invalidate();
    }

    protected override void OnMouseEnter(EventArgs eventargs)
    {
        base.OnMouseEnter(eventargs);
        _hover = true;
        Invalidate();
    }

    protected override void OnMouseLeave(EventArgs eventargs)
    {
        base.OnMouseLeave(eventargs);
        _hover = false;
        Invalidate();
    }

    protected override void OnPaintBackground(PaintEventArgs pevent)
    {
        // Everything is painted in OnPaint.
    }

    protected override void OnPaint(PaintEventArgs pevent)
        => OptionPainter.Paint(this, pevent.Graphics, Checked, _hover, square: false, TextLeft, TextTop, Focused && ShowFocusCues);
}

/// <summary>
/// v1.9: one option of a MULTIPLE question – a real <see cref="CheckBox"/> (Space key, accessibility) painted like
/// <see cref="OptionButton"/> but with a square box and a check mark.
/// </summary>
internal sealed class CheckOptionButton : CheckBox
{
    private bool _hover;

    public CheckOptionButton(string letter, string text)
    {
        Letter = letter;
        Text = text;
        AutoSize = false;
        AutoCheck = true;
        UseMnemonic = false;
        Margin = Padding.Empty;
        Cursor = Cursors.Hand;
        SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint
               | ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
    }

    /// <summary>Letter added to <c>selected</c> when checked.</summary>
    public string Letter { get; }

    private int TextLeft => LogicalToDeviceUnits(44);

    private int TextTop => LogicalToDeviceUnits(10);

    public int MeasureHeight(int width) => OptionPainter.MeasureHeight(this, width, TextLeft, TextTop);

    protected override void OnCheckedChanged(EventArgs e)
    {
        base.OnCheckedChanged(e);
        Invalidate();
    }

    protected override void OnGotFocus(EventArgs e)
    {
        base.OnGotFocus(e);
        Invalidate();
    }

    protected override void OnLostFocus(EventArgs e)
    {
        base.OnLostFocus(e);
        Invalidate();
    }

    protected override void OnMouseEnter(EventArgs eventargs)
    {
        base.OnMouseEnter(eventargs);
        _hover = true;
        Invalidate();
    }

    protected override void OnMouseLeave(EventArgs eventargs)
    {
        base.OnMouseLeave(eventargs);
        _hover = false;
        Invalidate();
    }

    protected override void OnPaintBackground(PaintEventArgs pevent)
    {
        // Everything is painted in OnPaint.
    }

    protected override void OnPaint(PaintEventArgs pevent)
        => OptionPainter.Paint(this, pevent.Graphics, Checked, _hover, square: true, TextLeft, TextTop, Focused && ShowFocusCues);
}

/// <summary>Shared painting of <see cref="OptionButton"/> (round mark) and <see cref="CheckOptionButton"/> (square mark).</summary>
internal static class OptionPainter
{
    public const TextFormatFlags TextFlags =
        TextFormatFlags.WordBreak | TextFormatFlags.NoPrefix | TextFormatFlags.TextBoxControl
        | TextFormatFlags.Left | TextFormatFlags.Top;

    public static int MeasureHeight(ButtonBase c, int width, int textLeft, int textTop)
    {
        int textWidth = Math.Max(1, width - textLeft - c.LogicalToDeviceUnits(14));
        Size text = TextRenderer.MeasureText(c.Text, c.Font, new Size(textWidth, int.MaxValue), TextFlags);
        return Math.Max(c.LogicalToDeviceUnits(42), text.Height + textTop * 2);
    }

    public static void Paint(ButtonBase c, Graphics g, bool isChecked, bool hover, bool square, int textLeft, int textTop, bool showFocus)
    {
        Rectangle client = c.ClientRectangle;
        bool hot = hover && c.Enabled;
        Color back = isChecked ? Theme.PrimarySubtle : hot ? Theme.SurfaceAlt : Theme.Surface;
        Color border = isChecked ? Theme.Primary : hot ? Theme.BorderStrong : Theme.Border;

        using (var backBrush = new SolidBrush(back))
        {
            g.FillRectangle(backBrush, client);
        }

        BorderPainter.Draw(g, client, BorderSides.All, border);
        if (isChecked)
        {
            BorderPainter.Draw(g, Rectangle.Inflate(client, -1, -1), BorderSides.All, border);
        }

        // Mark (circle / square), aligned with the first text line.
        int d = c.LogicalToDeviceUnits(16);
        int cy = textTop + c.Font.Height / 2;
        var mark = new Rectangle(c.LogicalToDeviceUnits(16), cy - d / 2, d, d);
        float penWidth = Math.Max(1f, c.LogicalToDeviceUnits(1));
        if (square)
        {
            using (var fill = new SolidBrush(isChecked ? Theme.Primary : Theme.Surface))
            {
                g.FillRectangle(fill, mark);
            }

            BorderPainter.Draw(g, mark, BorderSides.All, isChecked ? Theme.Primary : Theme.TextSecondary);
            if (isChecked)
            {
                g.SmoothingMode = SmoothingMode.AntiAlias;
                using var tick = new Pen(Color.White, Math.Max(2f, c.LogicalToDeviceUnits(2)));
                g.DrawLines(tick, new[]
                {
                    new PointF(mark.X + d * 0.22f, mark.Y + d * 0.52f),
                    new PointF(mark.X + d * 0.42f, mark.Y + d * 0.72f),
                    new PointF(mark.X + d * 0.78f, mark.Y + d * 0.30f),
                });
            }
        }
        else
        {
            g.SmoothingMode = SmoothingMode.AntiAlias;
            using (var fill = new SolidBrush(Theme.Surface))
            {
                g.FillEllipse(fill, mark);
            }

            using (var ring = new Pen(isChecked ? Theme.Primary : Theme.TextSecondary, penWidth))
            {
                g.DrawEllipse(ring, mark);
            }

            if (isChecked)
            {
                int dot = c.LogicalToDeviceUnits(8);
                using var dotBrush = new SolidBrush(Theme.Primary);
                g.FillEllipse(dotBrush, mark.X + (d - dot) / 2, mark.Y + (d - dot) / 2, dot, dot);
            }
        }

        g.SmoothingMode = SmoothingMode.None;

        var textRect = new Rectangle(textLeft, textTop, Math.Max(1, c.Width - textLeft - c.LogicalToDeviceUnits(14)), Math.Max(1, c.Height - textTop));
        TextRenderer.DrawText(g, c.Text, c.Font, textRect, c.Enabled ? Theme.Text : Theme.TextSecondary, TextFlags);

        if (showFocus)
        {
            ControlPaint.DrawFocusRectangle(g, Rectangle.Inflate(client, -3, -3));
        }
    }
}

/// <summary>
/// A question card: header ("Câu n" [+ "(x điểm)"] + answered state), wrapped question text, optional image and
/// hint are painted; answers are child controls chosen by <see cref="ExamQuestion.Kind"/> (v1.9):
/// SINGLE / TRUE_FALSE → <see cref="OptionButton"/>, MULTIPLE → <see cref="CheckOptionButton"/>,
/// SHORT → a single-line <see cref="TextBox"/>. Layout is manual (<see cref="LayoutFor"/>) so text wrapping
/// follows the list width exactly.
/// </summary>
internal sealed class QuestionBlock : Panel
{
    private const TextFormatFlags QuestionFlags =
        TextFormatFlags.WordBreak | TextFormatFlags.NoPrefix | TextFormatFlags.TextBoxControl
        | TextFormatFlags.Left | TextFormatFlags.Top;

    private const TextFormatFlags HeaderFlags =
        TextFormatFlags.SingleLine | TextFormatFlags.NoPrefix | TextFormatFlags.VerticalCenter;

    /// <summary>Max image height in logical (96 DPI) pixels.</summary>
    private const int ImageMaxHeight = 320;

    // Cached bitmap is capped so an exam with many images stays within the RAM budget (drawn scaled).
    private const int ImageCacheMaxWidth = 1280;
    private const int ImageCacheMaxHeight = 640;

    private readonly OptionButton[] _options = Array.Empty<OptionButton>();
    private readonly CheckOptionButton[] _checks = Array.Empty<CheckOptionButton>();
    private readonly TextBox? _textBox;
    private readonly string? _hint;
    private readonly string? _pointsText;
    private Bitmap? _image;
    private Rectangle _headerRect;
    private Rectangle _questionRect;
    private Rectangle _imageRect;
    private Rectangle _hintRect;
    private bool _isCurrent;
    private bool _suppressEvents;

    public QuestionBlock(int index, ExamQuestion question)
    {
        Index = index;
        Question = question;
        DoubleBuffered = true;
        ResizeRedraw = true;
        BackColor = Theme.Surface;
        ForeColor = Theme.Text;
        Font = Theme.BodyLarge;
        Margin = Padding.Empty;

        _pointsText = PointsLabel(question.EffectivePoints);

        switch (question.Kind)
        {
            case QuestionKind.Multiple:
                _hint = "Chọn tất cả đáp án đúng";
                _checks = new CheckOptionButton[question.Options.Count];
                for (int i = 0; i < _checks.Length; i++)
                {
                    var check = new CheckOptionButton(ExamQuestion.LetterFor(question.Options[i], i), question.Options[i]);
                    check.CheckedChanged += OnCheckCheckedChanged;
                    check.MouseDown += (_, _) => BlockActivated?.Invoke(this);
                    _checks[i] = check;
                    Controls.Add(check);
                }

                break;

            case QuestionKind.Short:
                _hint = "Nhập câu trả lời";
                _textBox = new TextBox
                {
                    MaxLength = ExamSession.MaxTextAnswerLength,
                    Font = Theme.BodyLarge,
                    BorderStyle = BorderStyle.FixedSingle,
                    PlaceholderText = $"Tối đa {ExamSession.MaxTextAnswerLength} ký tự",
                    Margin = Padding.Empty,
                };
                _textBox.TextChanged += OnTextChanged;
                _textBox.Enter += (_, _) => BlockActivated?.Invoke(this);
                Controls.Add(_textBox);
                break;

            default: // SINGLE, TRUE_FALSE
                _options = new OptionButton[question.Options.Count];
                for (int i = 0; i < _options.Length; i++)
                {
                    var option = new OptionButton(ExamQuestion.LetterFor(question.Options[i], i), question.Options[i]);
                    option.CheckedChanged += OnOptionCheckedChanged;
                    option.MouseDown += (_, _) => BlockActivated?.Invoke(this);
                    _options[i] = option;
                    Controls.Add(option);
                }

                break;
        }

        _image = LoadImage(question);
    }

    public event Action<QuestionBlock>? BlockActivated;

    /// <summary>
    /// The student changed the answer: a letter (SINGLE / TRUE_FALSE), the checked letters in display order
    /// (MULTIPLE, "" = none) or the typed text (SHORT, raw – <see cref="ExamSession"/> normalises it).
    /// </summary>
    public event Action<QuestionBlock, string>? AnswerSelected;

    public int Index { get; }

    public ExamQuestion Question { get; }

    public string? SelectedLetter => _options.FirstOrDefault(o => o.Checked)?.Letter;

    /// <summary>What the controls currently show as answered (header "Đã trả lời").</summary>
    public bool HasAnswer => Question.Kind switch
    {
        QuestionKind.Multiple => _checks.Any(c => c.Checked),
        QuestionKind.Short => !string.IsNullOrWhiteSpace(_textBox?.Text),
        _ => SelectedLetter != null,
    };

    public bool IsCurrent
    {
        get => _isCurrent;
        set
        {
            if (_isCurrent != value)
            {
                _isCurrent = value;
                Invalidate();
            }
        }
    }

    /// <summary>"(2 điểm)" / "(0,5 điểm)" when the weight is not 1; null otherwise.</summary>
    internal static string? PointsLabel(double points)
        => Math.Abs(points - 1d) < 1e-9
            ? null
            : $"({points.ToString("0.##", CultureInfo.GetCultureInfo("vi-VN"))} điểm)";

    /// <summary>
    /// Shows the stored answer (letter / letters / text, null = blank) without raising <see cref="AnswerSelected"/>.
    /// </summary>
    public void SetSelected(string? answer)
    {
        _suppressEvents = true;
        try
        {
            switch (Question.Kind)
            {
                case QuestionKind.Multiple:
                    foreach (CheckOptionButton check in _checks)
                    {
                        check.Checked = answer != null && answer.Contains(check.Letter, StringComparison.Ordinal);
                    }

                    break;

                case QuestionKind.Short:
                    // Không ghi đè khi chỉ khác khoảng trắng đầu/cuối (đang gõ) để con trỏ không nhảy.
                    if (_textBox != null && !string.Equals(_textBox.Text.Trim(), answer ?? string.Empty, StringComparison.Ordinal))
                    {
                        _textBox.Text = answer ?? string.Empty;
                    }

                    break;

                default:
                    OptionButton? match = answer == null ? null : _options.FirstOrDefault(o => o.Letter == answer);
                    foreach (OptionButton option in _options)
                    {
                        option.Checked = ReferenceEquals(option, match);
                    }

                    break;
            }
        }
        finally
        {
            _suppressEvents = false;
        }

        Invalidate();
    }

    /// <summary>Lays out the card for <paramref name="width"/> device pixels and sets its height.</summary>
    public void LayoutFor(int width)
    {
        int pad = LogicalToDeviceUnits(20);
        int w = Math.Max(LogicalToDeviceUnits(240), width);
        int textWidth = w - pad * 2;

        _headerRect = new Rectangle(pad, pad, textWidth, Theme.Heading3.Height);
        int y = _headerRect.Bottom + LogicalToDeviceUnits(8);

        Size question = TextRenderer.MeasureText(Question.Question, Theme.BodyLarge, new Size(textWidth, int.MaxValue), QuestionFlags);
        _questionRect = new Rectangle(pad, y, textWidth, question.Height);
        y = _questionRect.Bottom + LogicalToDeviceUnits(16);

        _imageRect = Rectangle.Empty;
        if (_image != null)
        {
            (int iw, int ih) = ExamImage.FitSize(_image.Width, _image.Height, textWidth, LogicalToDeviceUnits(ImageMaxHeight), DeviceDpi / 96d);
            _imageRect = new Rectangle(pad, y, iw, ih);
            y = _imageRect.Bottom + LogicalToDeviceUnits(16);
        }

        _hintRect = Rectangle.Empty;
        if (_hint != null)
        {
            _hintRect = new Rectangle(pad, y, textWidth, Theme.Small.Height);
            y = _hintRect.Bottom + LogicalToDeviceUnits(8);
        }

        int gap = LogicalToDeviceUnits(8);
        int count = 0;
        foreach (OptionButton option in _options)
        {
            int h = option.MeasureHeight(textWidth);
            option.SetBounds(pad, y, textWidth, h);
            y += h + gap;
            count++;
        }

        foreach (CheckOptionButton check in _checks)
        {
            int h = check.MeasureHeight(textWidth);
            check.SetBounds(pad, y, textWidth, h);
            y += h + gap;
            count++;
        }

        if (_textBox != null)
        {
            _textBox.SetBounds(pad, y, textWidth, _textBox.PreferredHeight);
            y += _textBox.Height + gap;
            count++;
        }

        if (count > 0)
        {
            y -= gap;
        }

        Size = new Size(w, y + pad);
        Invalidate();
    }

    protected override void OnMouseDown(MouseEventArgs e)
    {
        base.OnMouseDown(e);
        BlockActivated?.Invoke(this);
    }

    protected override void OnPaint(PaintEventArgs e)
    {
        base.OnPaint(e);
        Graphics g = e.Graphics;

        BorderPainter.Draw(g, ClientRectangle, BorderSides.All, _isCurrent ? Theme.Primary : Theme.Border);
        if (_isCurrent)
        {
            using var accent = new SolidBrush(Theme.Primary);
            g.FillRectangle(accent, 0, 0, LogicalToDeviceUnits(3), Height);
        }

        string title = $"Câu {Index + 1}";
        TextRenderer.DrawText(g, title, Theme.Heading3, _headerRect, Theme.Primary, HeaderFlags | TextFormatFlags.Left);
        if (_pointsText != null)
        {
            int titleWidth = TextRenderer.MeasureText(g, title, Theme.Heading3, _headerRect.Size, HeaderFlags).Width;
            int x = _headerRect.X + titleWidth + LogicalToDeviceUnits(4);
            var pointsRect = new Rectangle(x, _headerRect.Y, Math.Max(1, _headerRect.Right - x), _headerRect.Height);
            TextRenderer.DrawText(g, _pointsText, Theme.Small, pointsRect, Theme.TextSecondary, HeaderFlags | TextFormatFlags.Left);
        }

        bool answered = HasAnswer;
        TextRenderer.DrawText(g, answered ? "Đã trả lời" : "Chưa trả lời", Theme.Small, _headerRect,
            answered ? Theme.Success : Theme.TextSecondary, HeaderFlags | TextFormatFlags.Right);

        TextRenderer.DrawText(g, Question.Question, Theme.BodyLarge, _questionRect, Theme.Text, QuestionFlags);

        if (_image != null && !_imageRect.IsEmpty)
        {
            g.InterpolationMode = InterpolationMode.HighQualityBicubic;
            g.PixelOffsetMode = PixelOffsetMode.HighQuality;
            g.DrawImage(_image, _imageRect);
            g.InterpolationMode = InterpolationMode.Default;
            g.PixelOffsetMode = PixelOffsetMode.Default;
            BorderPainter.Draw(g, _imageRect, BorderSides.All, Theme.Border);
        }

        if (_hint != null && !_hintRect.IsEmpty)
        {
            TextRenderer.DrawText(g, _hint, Theme.Small, _hintRect, Theme.TextSecondary,
                TextFormatFlags.SingleLine | TextFormatFlags.NoPrefix | TextFormatFlags.Left | TextFormatFlags.EndEllipsis);
        }
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing)
        {
            _image?.Dispose();
            _image = null;
        }

        base.Dispose(disposing);
    }

    /// <summary>
    /// v1.9: decodes the question's data URL (png/jpeg, ≤ 512 KB, ≤ 4096 px per side) into a capped bitmap.
    /// Invalid / oversize → no image (logged at Debug); the question itself is still shown.
    /// </summary>
    private static Bitmap? LoadImage(ExamQuestion question)
    {
        if (question.Image == null)
        {
            return null;
        }

        if (!ExamImage.TryDecodeDataUrl(question.Image, out byte[] bytes, out string? error))
        {
            Log.Debug($"Exam question {question.Id}: image skipped ({error})");
            return null;
        }

        try
        {
            using var stream = new MemoryStream(bytes, writable: false);
            using Image source = Image.FromStream(stream, useEmbeddedColorManagement: false, validateImageData: false);
            if (source.Width > ExamImage.MaxPixelDimension || source.Height > ExamImage.MaxPixelDimension)
            {
                Log.Debug($"Exam question {question.Id}: image skipped ({source.Width}x{source.Height} px too large)");
                return null;
            }

            (int w, int h) = ExamImage.FitSize(source.Width, source.Height, ImageCacheMaxWidth, ImageCacheMaxHeight);
            var bitmap = new Bitmap(w, h, System.Drawing.Imaging.PixelFormat.Format32bppPArgb);
            try
            {
                using Graphics g = Graphics.FromImage(bitmap);
                g.Clear(Theme.Surface); // PNG trong suốt → nền thẻ câu hỏi
                g.InterpolationMode = InterpolationMode.HighQualityBicubic;
                g.PixelOffsetMode = PixelOffsetMode.HighQuality;
                g.DrawImage(source, new Rectangle(0, 0, w, h));
                return bitmap;
            }
            catch
            {
                bitmap.Dispose();
                throw;
            }
        }
        catch (Exception ex) when (ex is ArgumentException or ExternalException or OutOfMemoryException or InvalidOperationException)
        {
            Log.Debug($"Exam question {question.Id}: image skipped ({ex.GetType().Name}: {ex.Message})");
            return null;
        }
    }

    private void OnOptionCheckedChanged(object? sender, EventArgs e)
    {
        if (sender is not OptionButton { Checked: true } option)
        {
            return;
        }

        Invalidate();
        if (!_suppressEvents)
        {
            AnswerSelected?.Invoke(this, option.Letter);
        }
    }

    private void OnCheckCheckedChanged(object? sender, EventArgs e)
    {
        Invalidate();
        if (!_suppressEvents)
        {
            AnswerSelected?.Invoke(this, string.Concat(_checks.Where(c => c.Checked).Select(c => c.Letter)));
        }
    }

    private void OnTextChanged(object? sender, EventArgs e)
    {
        Invalidate(_headerRect);
        if (!_suppressEvents && _textBox != null)
        {
            AnswerSelected?.Invoke(this, _textBox.Text);
        }
    }
}

/// <summary>Grid of numbered squares: filled = answered, dark ring = current question.</summary>
internal sealed class QuestionNavigator : Control
{
    private const TextFormatFlags NumberFlags =
        TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.SingleLine | TextFormatFlags.NoPadding;

    private Func<int, bool> _isAnswered = _ => false;
    private int _count;
    private int _current = -1;
    private int _hover = -1;

    public QuestionNavigator()
    {
        SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint
               | ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
        SetStyle(ControlStyles.Selectable, false);
        TabStop = false;
        BackColor = Theme.Surface;
        Font = Theme.BodySemibold;
        Margin = Padding.Empty;
    }

    public event Action<int>? QuestionClicked;

    public int CurrentIndex
    {
        get => _current;
        set
        {
            if (_current != value)
            {
                _current = value;
                Invalidate();
            }
        }
    }

    private int Cell => LogicalToDeviceUnits(36);

    private int Gap => LogicalToDeviceUnits(6);

    private int Columns => Math.Max(1, (Width + Gap) / (Cell + Gap));

    public void Configure(int count, Func<int, bool> isAnswered)
    {
        _count = Math.Max(0, count);
        _isAnswered = isAnswered;
        UpdateHeight();
        Invalidate();
    }

    protected override void OnResize(EventArgs e)
    {
        base.OnResize(e);
        UpdateHeight();
    }

    private void UpdateHeight()
    {
        int rows = (_count + Columns - 1) / Columns;
        int height = rows == 0 ? 1 : rows * (Cell + Gap) - Gap;
        if (Height != height)
        {
            Height = height;
        }
    }

    private Rectangle CellRect(int index)
    {
        int cols = Columns;
        return new Rectangle(index % cols * (Cell + Gap), index / cols * (Cell + Gap), Cell, Cell);
    }

    private int HitTest(Point p)
    {
        for (int i = 0; i < _count; i++)
        {
            if (CellRect(i).Contains(p))
            {
                return i;
            }
        }

        return -1;
    }

    protected override void OnPaint(PaintEventArgs e)
    {
        base.OnPaint(e);
        Graphics g = e.Graphics;
        int ring = Math.Max(2, LogicalToDeviceUnits(2));

        for (int i = 0; i < _count; i++)
        {
            Rectangle r = CellRect(i);
            if (!r.IntersectsWith(e.ClipRectangle))
            {
                continue;
            }

            bool answered = _isAnswered(i);
            Color fill = answered ? Theme.Primary : Theme.Surface;
            Color text = answered ? Color.White : Theme.Text;
            Color border = answered ? Theme.Primary : i == _hover ? Theme.Primary : Theme.BorderStrong;

            using (var brush = new SolidBrush(fill))
            {
                g.FillRectangle(brush, r);
            }

            BorderPainter.Draw(g, r, BorderSides.All, border);
            if (i == _current)
            {
                for (int k = 0; k < ring; k++)
                {
                    BorderPainter.Draw(g, Rectangle.Inflate(r, -k, -k), BorderSides.All, Theme.Text);
                }
            }

            TextRenderer.DrawText(g, (i + 1).ToString(System.Globalization.CultureInfo.InvariantCulture), Font, r, text, NumberFlags);
        }
    }

    protected override void OnMouseMove(MouseEventArgs e)
    {
        base.OnMouseMove(e);
        int hit = HitTest(e.Location);
        if (hit != _hover)
        {
            _hover = hit;
            Cursor = hit >= 0 ? Cursors.Hand : Cursors.Default;
            Invalidate();
        }
    }

    protected override void OnMouseLeave(EventArgs e)
    {
        base.OnMouseLeave(e);
        if (_hover != -1)
        {
            _hover = -1;
            Invalidate();
        }
    }

    protected override void OnMouseClick(MouseEventArgs e)
    {
        base.OnMouseClick(e);
        if (e.Button == MouseButtons.Left)
        {
            int hit = HitTest(e.Location);
            if (hit >= 0)
            {
                QuestionClicked?.Invoke(hit);
            }
        }
    }
}

/// <summary>Legend under the navigator grid.</summary>
internal sealed class NavigatorLegend : Control
{
    public NavigatorLegend()
    {
        SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint
               | ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
        SetStyle(ControlStyles.Selectable, false);
        TabStop = false;
        Font = Theme.Small;
        ForeColor = Theme.TextSecondary;
        BackColor = Theme.Surface;
    }

    protected override void OnPaint(PaintEventArgs e)
    {
        base.OnPaint(e);
        Graphics g = e.Graphics;
        int swatch = LogicalToDeviceUnits(14);
        int line = Math.Max(swatch, Font.Height);
        int step = line + LogicalToDeviceUnits(6);
        int gap = LogicalToDeviceUnits(8);

        DrawItem(g, 0, swatch, line, gap, "Đã trả lời", Theme.Primary, Theme.Primary, 1);
        DrawItem(g, step, swatch, line, gap, "Chưa trả lời", Theme.Surface, Theme.BorderStrong, 1);
        DrawItem(g, step * 2, swatch, line, gap, "Câu đang xem", Theme.Surface, Theme.Text, Math.Max(2, LogicalToDeviceUnits(2)));
    }

    private void DrawItem(Graphics g, int y, int swatch, int line, int gap, string text, Color fill, Color border, int borderWidth)
    {
        var box = new Rectangle(0, y + (line - swatch) / 2, swatch, swatch);
        using (var brush = new SolidBrush(fill))
        {
            g.FillRectangle(brush, box);
        }

        for (int k = 0; k < borderWidth; k++)
        {
            BorderPainter.Draw(g, Rectangle.Inflate(box, -k, -k), BorderSides.All, border);
        }

        var textRect = new Rectangle(swatch + gap, y, Math.Max(1, Width - swatch - gap), line);
        TextRenderer.DrawText(g, text, Font, textRect, ForeColor,
            TextFormatFlags.Left | TextFormatFlags.VerticalCenter | TextFormatFlags.SingleLine | TextFormatFlags.NoPrefix);
    }
}
