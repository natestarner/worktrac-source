package com.worktrac.backend.routine;

import com.github.benmanes.caffeine.cache.Cache;
import com.github.benmanes.caffeine.cache.Caffeine;
import com.twelvemonkeys.imageio.plugins.webp.WebPImageReaderSpi;
import java.awt.Color;
import java.awt.GradientPaint;
import java.awt.Graphics2D;
import java.awt.Rectangle;
import java.awt.RenderingHints;
import java.awt.TexturePaint;
import java.awt.geom.Ellipse2D;
import java.awt.geom.RoundRectangle2D;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.List;
import java.util.Objects;
import java.util.Optional;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.Semaphore;
import java.util.regex.Pattern;
import javax.imageio.IIOImage;
import javax.imageio.ImageIO;
import javax.imageio.ImageReader;
import javax.imageio.ImageWriteParam;
import javax.imageio.ImageWriter;
import javax.imageio.stream.ImageInputStream;
import javax.imageio.stream.ImageOutputStream;
import javax.imageio.stream.MemoryCacheImageInputStream;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

/**
 * The picture on a shared routine's link preview: its first drawings on cream tiles over the dark cover
 * the shared page has, with the Huddle mark. The routine's name is the card's own title, so there are no
 * words here, which the runtime image (alpine, no fonts) couldn't draw anyway.
 *
 * <p>The drawings are the web app's own files, read from this environment's app, so there is one set of
 * them. A finished picture is kept in memory by the drawings it shows. The image is built on the request,
 * two at a time: a third caller gets the plain picture rather than a queue on a small server.
 */
@Component
public class SharedRoutineImage {

    private static final Logger log = LoggerFactory.getLogger(SharedRoutineImage.class);

    static final int WIDTH = 1200;
    static final int HEIGHT = 630;
    private static final int MAX_DRAWINGS = 4;
    private static final int MAX_DRAWING_BYTES = 1_000_000;

    // index.css: --brand-card-top / --brand-card-bottom and --exercise-art-ground.
    private static final Color COVER_TOP = new Color(0x4A4642);
    private static final Color COVER_BOTTOM = new Color(0x2F2D2B);
    private static final Color TILE = new Color(0xF2EDE1);

    // The mark's circles (frontend huddleMarkGeometry.js): cx, cy, r, colour, in paint order.
    private static final int[][] MARK = {
            {34, 36, 34, 0xE8734A}, {92, 29, 29, 0xF2A65A}, {32, 82, 25, 0xF2EDE1}, {84, 80, 19, 0xB5542D}};
    private static final double MARK_WIDTH = 121;

    // As exerciseImage.js#drawingKeyOf: a plain key names a file; a simple icon ("icon-...") has none.
    private static final Pattern DRAWING_KEY = Pattern.compile("^(?!icon-)[a-z0-9]+(?:-[a-z0-9]+)*$");

    private final RoutineLinks links;
    // HTTP/1.1: over plain http the default asks to upgrade to HTTP/2, and a local Vite never answers that.
    private final HttpClient http = HttpClient.newBuilder().version(HttpClient.Version.HTTP_1_1)
            .connectTimeout(Duration.ofSeconds(2)).build();
    private final Cache<List<String>, byte[]> made =
            Caffeine.newBuilder().maximumSize(50).expireAfterWrite(Duration.ofHours(24)).build();
    private final Semaphore building = new Semaphore(2);

    public SharedRoutineImage(RoutineLinks links) {
        this.links = links;
    }

    /** The routine's picture as a JPEG, or empty when there is none to make: use {@link #plain()}. */
    public Optional<byte[]> of(SharedRoutineDto routine) {
        List<String> keys = drawingKeys(routine);
        if (keys.isEmpty()) {
            return Optional.empty();
        }
        byte[] cached = made.getIfPresent(keys);
        if (cached != null) {
            return Optional.of(cached);
        }
        if (!building.tryAcquire()) {
            return Optional.empty();
        }
        try {
            List<BufferedImage> drawings = read(keys);
            if (drawings.isEmpty()) {
                log.warn("No drawing could be read from {} for a shared routine's preview", links.webOrigin());
                return Optional.empty();
            }
            byte[] jpeg = jpeg(draw(drawings));
            // Kept only when whole, so one slow file doesn't leave a routine short a drawing all day.
            if (drawings.size() == keys.size()) {
                made.put(keys, jpeg);
            }
            return Optional.of(jpeg);
        } catch (IOException | RuntimeException e) {
            log.warn("Could not make a shared routine's preview picture", e);
            return Optional.empty();
        } finally {
            building.release();
        }
    }

    /** Huddle's own share image, on this environment's app. */
    public URI plain() {
        return URI.create(links.webOrigin() + "/og-image.png");
    }

    static List<String> drawingKeys(SharedRoutineDto routine) {
        return routine.exercises().stream()
                .map(SharedRoutineDto.Step::imageKey)
                .filter(key -> key != null && key.length() <= 100 && DRAWING_KEY.matcher(key).matches())
                .distinct()
                .limit(MAX_DRAWINGS)
                .toList();
    }

    private List<BufferedImage> read(List<String> keys) {
        List<CompletableFuture<BufferedImage>> reads = keys.stream().map(this::read).toList();
        return reads.stream().map(CompletableFuture::join).filter(Objects::nonNull).toList();
    }

    private CompletableFuture<BufferedImage> read(String key) {
        HttpRequest request = HttpRequest
                .newBuilder(URI.create(links.webOrigin() + "/exercise-images-512/" + key + ".webp"))
                .timeout(Duration.ofSeconds(2))
                .build();
        return http.sendAsync(request, HttpResponse.BodyHandlers.ofByteArray())
                .thenApply(SharedRoutineImage::decode)
                .exceptionally(e -> null);
    }

    // Not only a 200: the web app answers an unknown path with its own page.
    private static BufferedImage decode(HttpResponse<byte[]> response) {
        if (response.statusCode() != 200 || response.body().length > MAX_DRAWING_BYTES) {
            return null;
        }
        try {
            return decode(response.body());
        } catch (IOException | RuntimeException e) {
            return null;
        }
    }

    // The WebP reader by name, not ImageIO.read: ImageIO finds its plugins through the calling thread's
    // class loader, and in the packaged jar this thread's can't see inside it, so every drawing came back
    // null on a deployed server and nowhere else.
    static BufferedImage decode(byte[] webp) throws IOException {
        ImageReader reader = new WebPImageReaderSpi().createReaderInstance(null);
        try (ImageInputStream in = new MemoryCacheImageInputStream(new ByteArrayInputStream(webp))) {
            reader.setInput(in);
            return reader.read(0);
        } finally {
            reader.dispose();
        }
    }

    static BufferedImage draw(List<BufferedImage> drawings) {
        BufferedImage image = new BufferedImage(WIDTH, HEIGHT, BufferedImage.TYPE_INT_RGB);
        Graphics2D g = image.createGraphics();
        try {
            g.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON);
            g.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_BICUBIC);
            g.setRenderingHint(RenderingHints.KEY_STROKE_CONTROL, RenderingHints.VALUE_STROKE_PURE);
            g.setPaint(new GradientPaint(0, 0, COVER_TOP, 0, HEIGHT, COVER_BOTTOM));
            g.fillRect(0, 0, WIDTH, HEIGHT);

            int count = drawings.size();
            int gap = 24;
            int tile = count >= 4 ? 252 : 320;
            int left = (WIDTH - count * tile - (count - 1) * gap) / 2;
            int markHeight = 72;
            int markGap = 48;
            int top = (HEIGHT - tile - markGap - markHeight) / 2;
            for (int i = 0; i < count; i++) {
                tile(g, drawings.get(i), left + i * (tile + gap), top, tile);
            }
            double scale = markHeight / 107.0;
            mark(g, (WIDTH - MARK_WIDTH * scale) / 2, top + tile + markGap, scale);
        } finally {
            g.dispose();
        }
        return image;
    }

    private static void tile(Graphics2D g, BufferedImage drawing, int x, int y, int size) {
        // Drawn on its own tile first and used as the fill, so the corners are smooth: a clip's aren't.
        BufferedImage tile = new BufferedImage(size, size, BufferedImage.TYPE_INT_RGB);
        Graphics2D t = tile.createGraphics();
        t.setRenderingHints(g.getRenderingHints());
        t.setColor(TILE);
        t.fillRect(0, 0, size, size);
        t.drawImage(drawing, 0, 0, size, size, null);
        t.dispose();
        g.setPaint(new TexturePaint(tile, new Rectangle(x, y, size, size)));
        g.fill(new RoundRectangle2D.Double(x, y, size, size, 56, 56));
    }

    private static void mark(Graphics2D g, double x, double y, double scale) {
        for (int[] circle : MARK) {
            g.setColor(new Color(circle[3]));
            double r = circle[2] * scale;
            g.fill(new Ellipse2D.Double(x + circle[0] * scale - r, y + circle[1] * scale - r, 2 * r, 2 * r));
        }
    }

    static byte[] jpeg(BufferedImage image) throws IOException {
        ImageWriter writer = ImageIO.getImageWritersByFormatName("jpeg").next();
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        try (ImageOutputStream stream = ImageIO.createImageOutputStream(out)) {
            ImageWriteParam param = writer.getDefaultWriteParam();
            param.setCompressionMode(ImageWriteParam.MODE_EXPLICIT);
            param.setCompressionQuality(0.9f);
            writer.setOutput(stream);
            writer.write(null, new IIOImage(image, null, null), param);
        } finally {
            writer.dispose();
        }
        return out.toByteArray();
    }
}
