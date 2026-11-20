namespace LabAgent.UI.Controls;

/// <summary>TableLayoutPanel that paints a 1px border on the chosen sides.</summary>
internal class BorderedTable : TableLayoutPanel
{
    private readonly BorderSides _sides;
    private readonly Color _borderColor;

    public BorderedTable(BorderSides sides, Color borderColor)
    {
        _sides = sides;
        _borderColor = borderColor;
        DoubleBuffered = true;
        ResizeRedraw = true;
    }

    protected override void OnPaint(PaintEventArgs e)
    {
        base.OnPaint(e);
        BorderPainter.Draw(e.Graphics, ClientRectangle, _sides, _borderColor);
    }
}

/// <summary>
/// Panel that keeps a single child centred (slightly above the optical middle).
/// The child is positioned manually, so it should keep the default Top|Left anchor.
/// </summary>
internal class CenterHost : Panel
{
    private Control? _content;

    public CenterHost()
    {
        DoubleBuffered = true;
        Margin = Padding.Empty;
    }

    public void SetContent(Control content)
    {
        if (_content != null)
        {
            _content.SizeChanged -= OnContentSizeChanged;
            Controls.Remove(_content);
        }

        _content = content;
        content.Anchor = AnchorStyles.Top | AnchorStyles.Left;
        Controls.Add(content);
        content.SizeChanged += OnContentSizeChanged;
        PerformLayout();
    }

    private void OnContentSizeChanged(object? sender, EventArgs e) => PerformLayout();

    protected override void OnLayout(LayoutEventArgs levent)
    {
        base.OnLayout(levent);
        if (_content == null)
        {
            return;
        }

        Size client = ClientSize;
        Size size = _content.Size;
        int x = Math.Max(0, (client.Width - size.Width) / 2);
        int y = Math.Max(0, (client.Height - size.Height) / 2 - client.Height / 20);
        var location = new Point(x, y);
        if (_content.Location != location)
        {
            _content.Location = location;
        }
    }
}

/// <summary>
/// In-form modal layer (docs/04 §3: no MessageBox / second window inside the Kiosk).
/// Paints a dimmed snapshot of what is underneath, then the centred card on top.
/// </summary>
internal sealed class ModalLayer : CenterHost
{
    private static readonly Color Scrim = Color.FromArgb(150, 0x11, 0x14, 0x18);
    private Bitmap? _backdrop;

    public ModalLayer()
    {
        // Used when no snapshot is available.
        BackColor = Color.FromArgb(0x6E, 0x76, 0x81);
    }

    /// <summary>Takes ownership of <paramref name="backdrop"/>; disposes the previous one.</summary>
    public void SetBackdrop(Bitmap? backdrop)
    {
        _backdrop?.Dispose();
        _backdrop = backdrop;
        Invalidate();
    }

    protected override void OnPaintBackground(PaintEventArgs e)
    {
        if (_backdrop == null)
        {
            base.OnPaintBackground(e);
            return;
        }

        // Explicit destination rectangle: draws 1:1 regardless of the bitmap's DPI metadata.
        e.Graphics.DrawImage(_backdrop, new Rectangle(0, 0, _backdrop.Width, _backdrop.Height));
        using var scrim = new SolidBrush(Scrim);
        e.Graphics.FillRectangle(scrim, ClientRectangle);
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing)
        {
            _backdrop?.Dispose();
            _backdrop = null;
        }

        base.Dispose(disposing);
    }
}

/// <summary>FlowLayoutPanel used for the question list.</summary>
internal sealed class QuestionListPanel : FlowLayoutPanel
{
    public QuestionListPanel()
    {
        DoubleBuffered = true;
    }

    /// <summary>
    /// WinForms scrolls the focused child into view whenever focus moves (including when the form is
    /// re-activated after a focus loss). That makes the list jump back to an old question, so only
    /// follow focus when the student is navigating with the keyboard.
    /// </summary>
    protected override Point ScrollToControl(Control activeControl)
    {
        return NativeMethods.IsKeyboardNavigationKeyDown()
            ? base.ScrollToControl(activeControl)
            : DisplayRectangle.Location;
    }
}
