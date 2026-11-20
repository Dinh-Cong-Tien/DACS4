using System.Drawing.Drawing2D;
using LabAgent.Exam;

namespace LabAgent.UI.Controls;

/// <summary>
/// One answer option: a real <see cref="RadioButton"/> (grouping, Space key, accessibility) painted as a
/// full-width bordered row whose text wraps.
/// </summary>
internal sealed class OptionButton : RadioButton
{
    private const TextFormatFlags TextFlags =
        TextFormatFlags.WordBreak | TextFormatFlags.NoPrefix | TextFormatFlags.TextBoxControl
        | TextFormatFlags.Left | TextFormatFlags.Top;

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

    public int MeasureHeight(int width)
    {
        int textWidth = Math.Max(1, width - TextLeft - LogicalToDeviceUnits(14));
        Size text = TextRenderer.MeasureText(Text, Font, new Size(textWidth, int.MaxValue), TextFlags);
        return Math.Max(LogicalToDeviceUnits(42), text.Height + TextTop * 2);
    }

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
    {
        Graphics g = pevent.Graphics;
        bool hot = _hover && Enabled;
        Color back = Checked ? Theme.PrimarySubtle : hot ? Theme.SurfaceAlt : Theme.Surface;
        Color border = Checked ? Theme.Primary : hot ? Theme.BorderStrong : Theme.Border;

        using (var backBrush = new SolidBrush(back))
        {
            g.FillRectangle(backBrush, ClientRectangle);
        }

        BorderPainter.Draw(g, ClientRectangle, BorderSides.All, border);
        if (Checked)
        {
            BorderPainter.Draw(g, Rectangle.Inflate(ClientRectangle, -1, -1), BorderSides.All, border);
        }

        // Radio circle, aligned with the first text line.
        int d = LogicalToDeviceUnits(16);
        int cy = TextTop + Font.Height / 2;
        var circle = new Rectangle(LogicalToDeviceUnits(16), cy - d / 2, d, d);
        g.SmoothingMode = SmoothingMode.AntiAlias;
        using (var fill = new SolidBrush(Theme.Surface))
        {
            g.FillEllipse(fill, circle);
        }

        using (var ring = new Pen(Checked ? Theme.Primary : Theme.TextSecondary, Math.Max(1f, LogicalToDeviceUnits(1))))
        {
            g.DrawEllipse(ring, circle);
        }

        if (Checked)
        {
            int dot = LogicalToDeviceUnits(8);
            using var dotBrush = new SolidBrush(Theme.Primary);
            g.FillEllipse(dotBrush, circle.X + (d - dot) / 2, circle.Y + (d - dot) / 2, dot, dot);
        }

        g.SmoothingMode = SmoothingMode.None;

        var textRect = new Rectangle(TextLeft, TextTop, Math.Max(1, Width - TextLeft - LogicalToDeviceUnits(14)), Math.Max(1, Height - TextTop));
        TextRenderer.DrawText(g, Text, Font, textRect, Enabled ? Theme.Text : Theme.TextSecondary, TextFlags);

        if (Focused && ShowFocusCues)
        {
            ControlPaint.DrawFocusRectangle(g, Rectangle.Inflate(ClientRectangle, -3, -3));
        }
    }
}

/// <summary>
/// A question card: header ("Câu n" + answered state) and wrapped question text are painted;
/// options are <see cref="OptionButton"/> children. Layout is manual (<see cref="LayoutFor"/>) so
/// text wrapping follows the list width exactly.
/// </summary>
internal sealed class QuestionBlock : Panel
{
    private const TextFormatFlags QuestionFlags =
        TextFormatFlags.WordBreak | TextFormatFlags.NoPrefix | TextFormatFlags.TextBoxControl
        | TextFormatFlags.Left | TextFormatFlags.Top;

    private const TextFormatFlags HeaderFlags =
        TextFormatFlags.SingleLine | TextFormatFlags.NoPrefix | TextFormatFlags.VerticalCenter;

    private readonly OptionButton[] _options;
    private Rectangle _headerRect;
    private Rectangle _questionRect;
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

        _options = new OptionButton[question.Options.Count];
        for (int i = 0; i < _options.Length; i++)
        {
            var option = new OptionButton(ExamQuestion.LetterFor(question.Options[i], i), question.Options[i]);
            option.CheckedChanged += OnOptionCheckedChanged;
            option.MouseDown += (_, _) => BlockActivated?.Invoke(this);
            _options[i] = option;
            Controls.Add(option);
        }
    }

    public event Action<QuestionBlock>? BlockActivated;

    public event Action<QuestionBlock, string>? AnswerSelected;

    public int Index { get; }

    public ExamQuestion Question { get; }

    public string? SelectedLetter => _options.FirstOrDefault(o => o.Checked)?.Letter;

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

    /// <summary>Shows <paramref name="letter"/> as selected without raising <see cref="AnswerSelected"/>.</summary>
    public void SetSelected(string? letter)
    {
        _suppressEvents = true;
        try
        {
            OptionButton? match = letter == null ? null : _options.FirstOrDefault(o => o.Letter == letter);
            foreach (OptionButton option in _options)
            {
                option.Checked = ReferenceEquals(option, match);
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

        int gap = LogicalToDeviceUnits(8);
        foreach (OptionButton option in _options)
        {
            int h = option.MeasureHeight(textWidth);
            option.SetBounds(pad, y, textWidth, h);
            y += h + gap;
        }

        if (_options.Length > 0)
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

        TextRenderer.DrawText(g, $"Câu {Index + 1}", Theme.Heading3, _headerRect, Theme.Primary, HeaderFlags | TextFormatFlags.Left);

        bool answered = SelectedLetter != null;
        TextRenderer.DrawText(g, answered ? "Đã trả lời" : "Chưa trả lời", Theme.Small, _headerRect,
            answered ? Theme.Success : Theme.TextSecondary, HeaderFlags | TextFormatFlags.Right);

        TextRenderer.DrawText(g, Question.Question, Theme.BodyLarge, _questionRect, Theme.Text, QuestionFlags);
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
