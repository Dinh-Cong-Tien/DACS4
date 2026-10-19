package com.lcms.agent.screen;

import java.awt.GraphicsEnvironment;
import java.awt.Rectangle;
import java.awt.RenderingHints;
import java.awt.Robot;
import java.awt.Toolkit;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.util.Base64;
import javax.imageio.IIOImage;
import javax.imageio.ImageIO;
import javax.imageio.ImageWriteParam;
import javax.imageio.ImageWriter;
import javax.imageio.stream.MemoryCacheImageOutputStream;

/** Chụp màn hình (java.awt.Robot), scale theo width, nén JPEG. Chỉ chụp khi Server yêu cầu VIEW_SCREEN. */
public final class ScreenCapturer {
    public record Frame(int width, int height, String base64Jpeg) { }

    private Robot robot;

    public boolean isAvailable() {
        if (GraphicsEnvironment.isHeadless()) return false;
        try {
            if (robot == null) robot = new Robot();
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    public Frame capture(int targetWidth, float quality) throws Exception {
        if (!isAvailable()) throw new IllegalStateException("Môi trường không có màn hình (headless)");
        Rectangle screen = new Rectangle(Toolkit.getDefaultToolkit().getScreenSize());
        BufferedImage shot = robot.createScreenCapture(screen);
        int w = Math.min(targetWidth, shot.getWidth());
        int h = Math.max(1, (int) Math.round(shot.getHeight() * (w / (double) shot.getWidth())));
        BufferedImage rgb = new BufferedImage(w, h, BufferedImage.TYPE_INT_RGB);
        var g = rgb.createGraphics();
        g.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_BILINEAR);
        g.drawImage(shot, 0, 0, w, h, null);
        g.dispose();
        return new Frame(w, h, Base64.getEncoder().encodeToString(jpeg(rgb, quality)));
    }

    static byte[] jpeg(BufferedImage img, float quality) throws Exception {
        ImageWriter writer = ImageIO.getImageWritersByFormatName("jpeg").next();
        ImageWriteParam param = writer.getDefaultWriteParam();
        param.setCompressionMode(ImageWriteParam.MODE_EXPLICIT);
        param.setCompressionQuality(Math.max(0.1f, Math.min(1f, quality)));
        ByteArrayOutputStream bos = new ByteArrayOutputStream();
        try (MemoryCacheImageOutputStream ios = new MemoryCacheImageOutputStream(bos)) {
            writer.setOutput(ios);
            writer.write(null, new IIOImage(img, null, null), param);
        } finally {
            writer.dispose();
        }
        return bos.toByteArray();
    }
}
