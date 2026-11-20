using System.Drawing.Drawing2D;

namespace LabAgent.UI.Controls;

internal enum GlyphKind
{
    Lock,
    Warning,
    Check,
}

/// <summary>
/// Small vector glyph drawn with GDI+ (no image files, no emoji fonts).
/// <c>color</c> is the shape, <c>innerColor</c> the cut-outs (keyhole, exclamation mark, tick).
/// </summary>
internal sealed class GlyphIcon : Control
{
    private readonly GlyphKind _kind;
    private readonly Color _color;
    private readonly Color _innerColor;

    public GlyphIcon(GlyphKind kind, Color color, Color innerColor, int logicalSize)
    {
        _kind = kind;
        _color = color;
        _innerColor = innerColor;
        SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint
               | ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
        SetStyle(ControlStyles.Selectable, false);
        TabStop = false;
        Size = new Size(logicalSize, logicalSize);
        Margin = Padding.Empty;
    }

    protected override void OnPaint(PaintEventArgs e)
    {
        base.OnPaint(e);
        float s = Math.Min(ClientSize.Width, ClientSize.Height);
        if (s <= 2)
        {
            return;
        }

        Graphics g = e.Graphics;
        g.SmoothingMode = SmoothingMode.AntiAlias;
        g.PixelOffsetMode = PixelOffsetMode.HighQuality;
        g.TranslateTransform((ClientSize.Width - s) / 2f, (ClientSize.Height - s) / 2f);

        using var shape = new SolidBrush(_color);
        using var inner = new SolidBrush(_innerColor);
        switch (_kind)
        {
            case GlyphKind.Lock:
                DrawLock(g, s, shape, inner);
                break;
            case GlyphKind.Warning:
                DrawWarning(g, s, shape, inner);
                break;
            case GlyphKind.Check:
                DrawCheck(g, s, shape);
                break;
        }

        g.ResetTransform();
    }

    private void DrawLock(Graphics g, float s, Brush shape, Brush inner)
    {
        using var pen = new Pen(_color, s * 0.085f);
        var shackle = new RectangleF(s * 0.30f, s * 0.08f, s * 0.40f, s * 0.40f);
        float bodyTop = s * 0.44f;
        float armTop = shackle.Top + shackle.Height / 2f;
        g.DrawArc(pen, shackle, 180f, 180f);
        g.DrawLine(pen, shackle.Left, armTop, shackle.Left, bodyTop + 1f);
        g.DrawLine(pen, shackle.Right, armTop, shackle.Right, bodyTop + 1f);

        var body = new RectangleF(s * 0.16f, bodyTop, s * 0.68f, s * 0.50f);
        g.FillRectangle(shape, body);

        float r = s * 0.07f;
        float cx = s * 0.5f;
        float cy = body.Top + body.Height * 0.40f;
        g.FillEllipse(inner, cx - r, cy - r, r * 2f, r * 2f);
        g.FillRectangle(inner, cx - s * 0.03f, cy, s * 0.06f, body.Height * 0.32f);
    }

    private static void DrawWarning(Graphics g, float s, Brush shape, Brush inner)
    {
        PointF[] triangle =
        {
            new(s * 0.50f, s * 0.05f),
            new(s * 0.97f, s * 0.90f),
            new(s * 0.03f, s * 0.90f),
        };
        g.FillPolygon(shape, triangle);
        g.FillRectangle(inner, s * 0.46f, s * 0.34f, s * 0.08f, s * 0.30f);
        g.FillEllipse(inner, s * 0.453f, s * 0.70f, s * 0.094f, s * 0.094f);
    }

    private void DrawCheck(Graphics g, float s, Brush shape)
    {
        g.FillEllipse(shape, 0f, 0f, s - 1f, s - 1f);
        using var pen = new Pen(_innerColor, s * 0.09f) { LineJoin = LineJoin.Miter };
        PointF[] tick =
        {
            new(s * 0.28f, s * 0.52f),
            new(s * 0.44f, s * 0.67f),
            new(s * 0.73f, s * 0.36f),
        };
        g.DrawLines(pen, tick);
    }
}
