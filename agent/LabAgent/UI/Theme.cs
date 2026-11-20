using LabAgent.UI.Controls;

namespace LabAgent.UI;

internal enum ButtonKind
{
    Primary,
    Secondary,
    Danger,
}

[Flags]
internal enum BorderSides
{
    None = 0,
    Top = 1,
    Right = 2,
    Bottom = 4,
    Left = 8,
    All = Top | Right | Bottom | Left,
}

/// <summary>
/// Shared palette, fonts and small control factories for every student-facing screen.
/// Layout values passed to the factories are logical pixels at 96 DPI; forms use
/// <c>AutoScaleMode.Dpi</c> so WinForms scales them for the actual monitor.
/// The fonts are app-lifetime singletons (never disposed while the process runs).
/// </summary>
internal static class Theme
{
    // ---- Light (exam / dialogs) ----
    public static readonly Color Background = Color.FromArgb(0xF4, 0xF5, 0xF7);
    public static readonly Color Surface = Color.White;
    public static readonly Color SurfaceAlt = Color.FromArgb(0xF6, 0xF8, 0xFA);
    public static readonly Color SurfacePressed = Color.FromArgb(0xEB, 0xEE, 0xF1);
    public static readonly Color Border = Color.FromArgb(0xD9, 0xDC, 0xE1);
    public static readonly Color BorderStrong = Color.FromArgb(0xAE, 0xB4, 0xBC);
    public static readonly Color Text = Color.FromArgb(0x1F, 0x23, 0x28);
    public static readonly Color TextSecondary = Color.FromArgb(0x59, 0x63, 0x6E);
    public static readonly Color Primary = Color.FromArgb(0x1F, 0x5F, 0xAE);
    public static readonly Color PrimaryHover = Color.FromArgb(0x1A, 0x52, 0x97);
    public static readonly Color PrimaryPressed = Color.FromArgb(0x16, 0x46, 0x80);
    public static readonly Color PrimarySubtle = Color.FromArgb(0xEA, 0xF1, 0xFA);
    public static readonly Color PrimaryOnDark = Color.FromArgb(0xD3, 0xE2, 0xF4);
    public static readonly Color Success = Color.FromArgb(0x1A, 0x7F, 0x37);
    public static readonly Color Warning = Color.FromArgb(0x9A, 0x67, 0x00);
    public static readonly Color Danger = Color.FromArgb(0xCF, 0x22, 0x2E);
    public static readonly Color DangerHover = Color.FromArgb(0xB3, 0x1D, 0x28);
    public static readonly Color DangerPressed = Color.FromArgb(0x9A, 0x19, 0x22);
    public static readonly Color DangerOnRed = Color.FromArgb(0xFF, 0xE4, 0xE6);

    // ---- Dark (lock screen) ----
    public static readonly Color LockBackground = Color.FromArgb(0x11, 0x14, 0x18);
    public static readonly Color LockDivider = Color.FromArgb(0x2A, 0x2F, 0x36);
    public static readonly Color LockText = Color.FromArgb(0xF0, 0xF3, 0xF6);
    public static readonly Color LockTextSecondary = Color.FromArgb(0xB4, 0xBC, 0xC5);
    public static readonly Color LockTextMuted = Color.FromArgb(0x76, 0x80, 0x8B);

    // ---- Fonts ----
    private const string Sans = "Segoe UI";
    private const string SansSemibold = "Segoe UI Semibold";
    private const string SansLight = "Segoe UI Light";
    private const string MonoFamily = "Consolas";

    public static readonly Font Small = new(Sans, 9f);
    public static readonly Font SmallSemibold = new(SansSemibold, 9f);
    public static readonly Font Body = new(Sans, 10f);
    public static readonly Font BodySemibold = new(SansSemibold, 10f);
    public static readonly Font BodyLarge = new(Sans, 11f);
    public static readonly Font Lead = new(Sans, 13f);
    public static readonly Font Heading3 = new(SansSemibold, 12f);
    public static readonly Font Heading2 = new(SansSemibold, 14f);
    public static readonly Font Heading1 = new(SansSemibold, 20f);
    public static readonly Font Display = new(SansSemibold, 32f);
    public static readonly Font Clock = new(SansLight, 40f);
    public static readonly Font Mono = new(MonoFamily, 10f);
    public static readonly Font MonoTimer = new(MonoFamily, 22f, FontStyle.Bold);

    // ---- Factories ----

    public static Label MakeLabel(string text, Font font, Color color) => new()
    {
        Text = text,
        Font = font,
        ForeColor = color,
        AutoSize = true,
        UseMnemonic = false,
        Margin = Padding.Empty,
    };

    /// <summary>AutoSize label that wraps at <paramref name="maxWidth"/> logical pixels.</summary>
    public static Label MakeWrappingLabel(string text, Font font, Color color, int maxWidth)
    {
        var label = MakeLabel(text, font, color);
        label.MaximumSize = new Size(maxWidth, 0);
        return label;
    }

    public static Button MakeButton(string text, ButtonKind kind)
    {
        var button = new Button
        {
            Text = text,
            AutoSize = true,
            AutoSizeMode = AutoSizeMode.GrowAndShrink,
            MinimumSize = new Size(112, 36),
            Padding = new Padding(14, 0, 14, 0),
            Margin = Padding.Empty,
            FlatStyle = FlatStyle.Flat,
            Font = BodySemibold,
            Cursor = Cursors.Hand,
            UseVisualStyleBackColor = false,
            UseMnemonic = false,
            TextAlign = ContentAlignment.MiddleCenter,
        };
        button.FlatAppearance.BorderSize = 1;
        ApplyButtonColors(button, kind);
        button.EnabledChanged += (_, _) => ApplyButtonColors(button, kind);
        return button;
    }

    private static void ApplyButtonColors(Button button, ButtonKind kind)
    {
        var (back, border, fore, hover, down) = kind switch
        {
            ButtonKind.Primary => (Primary, Primary, Color.White, PrimaryHover, PrimaryPressed),
            ButtonKind.Danger => (Danger, Danger, Color.White, DangerHover, DangerPressed),
            _ => (Surface, BorderStrong, Text, SurfaceAlt, SurfacePressed),
        };
        if (!button.Enabled)
        {
            (back, border, fore, hover, down) = (SurfaceAlt, Border, TextSecondary, SurfaceAlt, SurfaceAlt);
        }

        button.BackColor = back;
        button.ForeColor = fore;
        button.FlatAppearance.BorderColor = border;
        button.FlatAppearance.MouseOverBackColor = hover;
        button.FlatAppearance.MouseDownBackColor = down;
    }

    /// <summary>White card: 1px border, single stretching column, rows added with <see cref="AddRow"/>.</summary>
    public static BorderedTable MakeCard(int minWidth, Padding padding)
    {
        var card = new BorderedTable(BorderSides.All, Border)
        {
            AutoSize = true,
            AutoSizeMode = AutoSizeMode.GrowAndShrink,
            BackColor = Surface,
            ColumnCount = 1,
            Padding = padding,
            Margin = Padding.Empty,
            MinimumSize = new Size(minWidth, 0),
        };
        card.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100f));
        return card;
    }

    /// <summary>Appends <paramref name="control"/> as a new AutoSize row of a one-column table.</summary>
    public static void AddRow(TableLayoutPanel table, Control control)
    {
        int row = table.RowCount;
        table.RowCount = row + 1;
        table.RowStyles.Add(new RowStyle(SizeType.AutoSize));
        table.Controls.Add(control, 0, row);
    }

    /// <summary>1px horizontal rule that stretches across a table column.</summary>
    public static Control MakeDivider(Color color, Padding margin) => new Panel
    {
        Size = new Size(1, 1),
        BackColor = color,
        Anchor = AnchorStyles.Left | AnchorStyles.Right,
        Margin = margin,
    };
}

internal static class BorderPainter
{
    public static void Draw(Graphics g, Rectangle bounds, BorderSides sides, Color color)
    {
        if (sides == BorderSides.None || bounds.Width <= 0 || bounds.Height <= 0)
        {
            return;
        }

        using var pen = new Pen(color);
        int right = bounds.Right - 1;
        int bottom = bounds.Bottom - 1;
        if ((sides & BorderSides.Top) != 0) g.DrawLine(pen, bounds.Left, bounds.Top, right, bounds.Top);
        if ((sides & BorderSides.Bottom) != 0) g.DrawLine(pen, bounds.Left, bottom, right, bottom);
        if ((sides & BorderSides.Left) != 0) g.DrawLine(pen, bounds.Left, bounds.Top, bounds.Left, bottom);
        if ((sides & BorderSides.Right) != 0) g.DrawLine(pen, right, bounds.Top, right, bottom);
    }
}
