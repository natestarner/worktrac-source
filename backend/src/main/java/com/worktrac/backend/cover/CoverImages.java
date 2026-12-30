package com.worktrac.backend.cover;

import com.worktrac.backend.common.ServiceUnavailableException;
import com.worktrac.backend.routine.SharedRoutineImage;
import java.awt.Graphics2D;
import java.awt.RenderingHints;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;
import javax.imageio.ImageIO;
import javax.imageio.ImageReader;
import javax.imageio.stream.MemoryCacheImageInputStream;
import org.springframework.stereotype.Component;

/**
 * Turns an upload into the two files Huddle keeps, both written fresh from the picture's own pixels: nothing
 * else in the file (where it was taken, which phone) is kept, and nothing that only pretends to be a picture
 * gets through. The whole picture stays in both; framing never cuts it ({@link Framing}).
 *
 * <p>The app sends a JPEG no longer than {@link #LONGEST} on a side, whatever was chosen. The size is read before the picture is
 * opened, and one is opened at a time: at that size each takes some 27 MB, on a server with half a CPU.
 */
@Component
public class CoverImages {

    static final int LONGEST = 3000;
    static final int WIDTH_MIN = 1200;
    static final int HEIGHT_MIN = 800;
    static final int LARGE_WIDTH = 2000;
    static final int SMALL_WIDTH = 600;

    /** @param width the large file's */
    record Files(byte[] large, byte[] small, int width, int height) {
    }

    private final Semaphore opening = new Semaphore(1);

    Files filesOf(byte[] upload) {
        if (upload.length < 3 || (upload[0] & 0xFF) != 0xFF || (upload[1] & 0xFF) != 0xD8 || (upload[2] & 0xFF) != 0xFF) {
            throw unreadable();
        }
        if (!turn()) {
            throw new ServiceUnavailableException("Huddle is busy with another photo. Try again in a moment.");
        }
        try {
            BufferedImage whole = open(upload);
            BufferedImage large = asWideAs(whole, LARGE_WIDTH);
            BufferedImage small = asWideAs(large, SMALL_WIDTH);
            return new Files(SharedRoutineImage.jpeg(large), SharedRoutineImage.jpeg(small), large.getWidth(), large.getHeight());
        } catch (IOException | RuntimeException e) {
            throw e instanceof IllegalArgumentException said && said.getCause() == null ? said : unreadable();
        } finally {
            opening.release();
        }
    }

    private boolean turn() {
        try {
            return opening.tryAcquire(8, TimeUnit.SECONDS);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return false;
        }
    }

    private static BufferedImage open(byte[] upload) throws IOException {
        ImageReader reader = ImageIO.getImageReadersByFormatName("jpeg").next();
        try (MemoryCacheImageInputStream in = new MemoryCacheImageInputStream(new ByteArrayInputStream(upload))) {
            reader.setInput(in, true, true);
            int width = reader.getWidth(0);
            int height = reader.getHeight(0);
            if (width > LONGEST || height > LONGEST) {
                throw new IllegalArgumentException("That photo is too large. Choose a smaller one.");
            }
            if (width < WIDTH_MIN || height < HEIGHT_MIN) {
                throw new IllegalArgumentException("That photo is too small. It needs to be at least "
                        + WIDTH_MIN + " by " + HEIGHT_MIN + " pixels.");
            }
            return reader.read(0);
        } finally {
            reader.dispose();
        }
    }

    // Halved until the last step is under 2x, or fine lines turn to steps. Never made larger than it is.
    private static BufferedImage asWideAs(BufferedImage from, int width) {
        BufferedImage image = from;
        while (image.getWidth() > 2 * width) {
            image = resized(image, image.getWidth() / 2, image.getHeight() / 2);
        }
        int to = Math.min(width, image.getWidth());
        return resized(image, to, Math.max(1, (int) Math.round((double) from.getHeight() * to / from.getWidth())));
    }

    private static BufferedImage resized(BufferedImage from, int width, int height) {
        BufferedImage to = new BufferedImage(width, height, BufferedImage.TYPE_INT_RGB);
        Graphics2D g = to.createGraphics();
        g.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_BILINEAR);
        g.drawImage(from, 0, 0, width, height, null);
        g.dispose();
        return to;
    }

    private static IllegalArgumentException unreadable() {
        return new IllegalArgumentException("We couldn't open that photo. Try another one.");
    }
}
