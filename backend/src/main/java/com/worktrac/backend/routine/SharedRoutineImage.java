package com.worktrac.backend.routine;

import com.github.benmanes.caffeine.cache.Cache;
import com.github.benmanes.caffeine.cache.Caffeine;
import com.twelvemonkeys.imageio.plugins.webp.WebPImageReaderSpi;
import java.awt.BasicStroke;
import java.awt.Color;
import java.awt.Graphics2D;
import java.awt.Rectangle;
import java.awt.RenderingHints;
import java.awt.Shape;
import java.awt.geom.AffineTransform;
import java.awt.geom.Ellipse2D;
import java.awt.geom.Path2D;
import java.awt.geom.Rectangle2D;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.ArrayList;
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
 * The picture on a shared routine's link preview (Nate, Dec 24, 2026): the Huddle mark, large, with the
 * routine's first drawings standing in its circles, and its length beside it. The circles have the
 * logo's own places, sizes and overlaps, all in frame. One that holds a drawing is cream inside with the
 * logo's colour as its outline; one that doesn't is filled with that colour, so it reads as the logo
 * with four exercises, one, or none. The routine's name is left out because every app prints it under
 * the picture.
 *
 * <p>The drawings are the web app's own files, read from this environment's app, so there is one set of
 * them. A finished picture is kept in memory by what it shows. The image is built on the request, two
 * at a time: a third caller gets the plain picture rather than a queue on a small server.
 */
@Component
public class SharedRoutineImage {

    private static final Logger log = LoggerFactory.getLogger(SharedRoutineImage.class);

    static final int WIDTH = 1200;
    static final int HEIGHT = 630;
    private static final int MAX_DRAWING_BYTES = 1_000_000;

    private static final int MARGIN = 36;
    // How much of the cream a figure's corners reach, and the width of a circle's outline, in pixels.
    private static final double FIGURE_FILL = 0.95;
    private static final double OUTLINE = 15;

    // docs/brand: the dark surface, and the words on it.
    private static final Color GROUND = new Color(0x14100E);
    private static final int CREAM = 0xF2EDE1;
    private static final Color INK = new Color(CREAM);
    private static final Color HIGHLIGHT = new Color(0xF2A65A);
    // The brand's line around the cream circle where it lies on something light.
    private static final Color HAIRLINE = new Color(0xBDB6AF);

    // A circle of the mark (frontend huddleMarkGeometry.js), in paint order, which is also the order the
    // drawings fill them. The last three say where a drawing may stand: the whole circle, except in the
    // orange one, which the cream one covers the foot of.
    record Circle(double cx, double cy, double r, int colour, double standX, double standY, double standR) {

        Circle(double cx, double cy, double r, int colour) {
            this(cx, cy, r, colour, cx, cy, r);
        }
    }

    static final List<Circle> MARK = List.of(
            new Circle(34, 36, 34, 0xE8734A, 34, 31.5, 30),
            new Circle(92, 29, 29, 0xF2A65A),
            new Circle(32, 82, 25, CREAM),
            new Circle(84, 80, 19, 0xB5542D));
    // Which circles hold one, two, three or four drawings, in the routine's order. The cream one always
    // does: empty, it looks like something is missing, where the others look like the logo (Nate, Dec 24, 2026).
    static final List<List<Integer>> HOLDERS = List.of(
            List.of(), List.of(2), List.of(0, 2), List.of(0, 1, 2), List.of(0, 1, 2, 3));
    private static final double MARK_WIDTH = 121;
    private static final double MARK_HEIGHT = 107;

    // As exerciseImage.js#drawingKeyOf: a plain key names a file; a simple icon ("icon-...") has none.
    private static final Pattern DRAWING_KEY = Pattern.compile("^(?!icon-)[a-z0-9]+(?:-[a-z0-9]+)*$");

    /**
     * The numbers on the picture, any of them null. The web app's function works them out, because the
     * app's own code is where a routine's length is worked out, and passes them in the picture's address.
     */
    public record Facts(Integer minutes, Integer exercises, Integer rounds) {

        public Facts {
            minutes = shown(minutes);
            exercises = shown(exercises);
            rounds = rounds != null && rounds == 1 ? null : shown(rounds);
        }

        private static Integer shown(Integer n) {
            return n != null && n >= 1 && n <= 999 ? n : null;
        }

        // The length, or the number of exercises when nothing in the routine is timed, and what is left in one
        // line under it.
        Words words() {
            List<String> under = new ArrayList<>();
            if (minutes != null && exercises != null) {
                under.add(counted(exercises, "exercise"));
            }
            if (rounds != null) {
                under.add(counted(rounds, "round"));
            }
            Integer number = minutes != null ? minutes : exercises;
            return number == null ? null : new Words(String.valueOf(number),
                    minutes != null ? "min" : number == 1 ? "exercise" : "exercises", String.join(" · ", under));
        }
    }

    /** What the picture says: one large number with its unit, and a line under it ("" for none). */
    public record Words(String number, String unit, String under) {

        /** A program's: how many weeks it is, and how many workouts. */
        public static Words ofProgram(int weeks, int workouts) {
            return new Words(String.valueOf(weeks), weeks == 1 ? "week" : "weeks", counted(workouts, "workout"));
        }
    }

    private record Picture(List<String> drawings, Words words) {
    }

    private final RoutineLinks links;
    // HTTP/1.1: over plain http the default asks to upgrade to HTTP/2, and a local Vite never answers that.
    private final HttpClient http = HttpClient.newBuilder().version(HttpClient.Version.HTTP_1_1)
            .connectTimeout(Duration.ofSeconds(2)).build();
    private final Cache<Picture, byte[]> made =
            Caffeine.newBuilder().maximumSize(50).expireAfterWrite(Duration.ofHours(24)).build();
    private final Semaphore building = new Semaphore(2);

    public SharedRoutineImage(RoutineLinks links) {
        this.links = links;
    }

    /** The routine's picture as a JPEG, or empty when it can't be made just now: use {@link #plain()}. */
    public Optional<byte[]> of(SharedRoutineDto routine, Facts facts) {
        return of(List.of(routine), facts.words());
    }

    /** The same with the first drawings of several routines, a program's, in their order. */
    public Optional<byte[]> of(List<SharedRoutineDto> routines, Words words) {
        List<String> keys = drawingKeys(routines);
        Picture picture = new Picture(keys, words);
        byte[] cached = made.getIfPresent(picture);
        if (cached != null) {
            return Optional.of(cached);
        }
        if (!building.tryAcquire()) {
            return Optional.empty();
        }
        try {
            List<BufferedImage> drawings = read(keys);
            if (drawings.isEmpty() && !keys.isEmpty()) {
                log.warn("No drawing could be read from {} for a shared routine's preview", links.webOrigin());
            }
            byte[] jpeg = jpeg(draw(drawings, words));
            // Kept only when whole, so one slow file doesn't leave a routine short a drawing all day.
            if (drawings.size() == keys.size()) {
                made.put(picture, jpeg);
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

    static List<String> drawingKeys(List<SharedRoutineDto> routines) {
        return routines.stream()
                .flatMap(routine -> routine.exercises().stream())
                .map(SharedRoutineDto.Step::imageKey)
                .filter(key -> key != null && key.length() <= 100 && DRAWING_KEY.matcher(key).matches())
                .distinct()
                .limit(MARK.size())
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

    static BufferedImage draw(List<BufferedImage> drawings, Words words) {
        BufferedImage image = new BufferedImage(WIDTH, HEIGHT, BufferedImage.TYPE_INT_RGB);
        Graphics2D g = image.createGraphics();
        try {
            g.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON);
            g.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_BILINEAR);
            g.setRenderingHint(RenderingHints.KEY_STROKE_CONTROL, RenderingHints.VALUE_STROKE_PURE);
            g.setColor(GROUND);
            g.fillRect(0, 0, WIDTH, HEIGHT);

            double scale = (HEIGHT - 2.0 * MARGIN) / MARK_HEIGHT;
            double left = WIDTH - MARGIN - MARK_WIDTH * scale;
            mark(g, drawings, left, MARGIN, scale);
            words(g, words, left - 24);
        } finally {
            g.dispose();
        }
        return image;
    }

    private static void mark(Graphics2D g, List<BufferedImage> drawings, double x, double y, double scale) {
        List<Integer> holders = HOLDERS.get(Math.min(drawings.size(), MARK.size()));
        Shape under = null;
        for (int i = 0; i < MARK.size(); i++) {
            Circle c = MARK.get(i);
            Shape whole = circle(x + c.cx() * scale, y + c.cy() * scale, c.r() * scale);
            boolean held = holders.contains(i);
            g.setColor(new Color(c.colour()));
            g.fill(whole);
            if (held) {
                g.setColor(INK);
                g.fill(circle(x + c.cx() * scale, y + c.cy() * scale, c.r() * scale - OUTLINE));
            }
            // The cream circle over the orange one's cream: without a line its top edge would vanish.
            if (c.colour() == CREAM && under != null) {
                Shape clip = g.getClip();
                g.clip(under);
                g.setColor(HAIRLINE);
                g.setStroke(new BasicStroke(3));
                g.draw(circle(x + c.cx() * scale, y + c.cy() * scale, c.r() * scale - 1.5));
                g.setClip(clip);
            }
            if (i == 0 && held) {
                under = circle(x + c.cx() * scale, y + c.cy() * scale, c.r() * scale - OUTLINE);
            }
        }
        for (int i = 0; i < holders.size(); i++) {
            Circle c = MARK.get(holders.get(i));
            stand(g, drawings.get(i), x + c.standX() * scale, y + c.standY() * scale, c.standR() * scale - OUTLINE);
        }
    }

    private static Shape circle(double cx, double cy, double r) {
        return new Ellipse2D.Double(cx - r, cy - r, 2 * r, 2 * r);
    }

    // The figure, trimmed of its empty edges, as large as fits in the circle: a standing one is tall, a
    // plank wide.
    private static void stand(Graphics2D g, BufferedImage drawing, double cx, double cy, double r) {
        Rectangle figure = figureIn(drawing);
        double scale = 2 * r * FIGURE_FILL / Math.hypot(figure.width, figure.height);
        BufferedImage scaled = scaled(drawing.getSubimage(figure.x, figure.y, figure.width, figure.height),
                (int) Math.round(figure.width * scale), (int) Math.round(figure.height * scale));
        g.drawImage(scaled, AffineTransform.getTranslateInstance(
                cx - scaled.getWidth() / 2.0, cy - scaled.getHeight() / 2.0), null);
    }

    private static Rectangle figureIn(BufferedImage drawing) {
        int left = drawing.getWidth();
        int top = drawing.getHeight();
        int right = -1;
        int bottom = -1;
        for (int y = 0; y < drawing.getHeight(); y++) {
            for (int x = 0; x < drawing.getWidth(); x++) {
                if (drawing.getRGB(x, y) >>> 24 > 40) {
                    left = Math.min(left, x);
                    right = Math.max(right, x);
                    top = Math.min(top, y);
                    bottom = Math.max(bottom, y);
                }
            }
        }
        return right < 0 ? new Rectangle(drawing.getWidth(), drawing.getHeight())
                : new Rectangle(left, top, right - left + 1, bottom - top + 1);
    }

    // Halved until the last step is under 2x, so thin lines survive: one big step skips pixels.
    private static BufferedImage scaled(BufferedImage from, int width, int height) {
        BufferedImage image = from;
        while (image.getWidth() > 2 * width && image.getHeight() > 2 * height) {
            image = resized(image, image.getWidth() / 2, image.getHeight() / 2);
        }
        return resized(image, width, height);
    }

    private static BufferedImage resized(BufferedImage from, int width, int height) {
        BufferedImage to = new BufferedImage(width, height, BufferedImage.TYPE_INT_ARGB_PRE);
        Graphics2D g = to.createGraphics();
        g.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_BILINEAR);
        g.drawImage(from, 0, 0, width, height, null);
        g.dispose();
        return to;
    }

    // The logo as its lockup file draws it (huddle-lockup-horizontal-ondark.svg): the mark, then the name.
    private static void logo(Graphics2D g, double left, double top) {
        double unit = 0.47;
        mark(g, List.of(), left, top, 0.96 * unit);
        AffineTransform place = AffineTransform.getTranslateInstance(
                left + (171.27 - 35.60) * unit, top + (131.16 - 48.64) * unit);
        place.scale(1.06 * unit, 1.06 * unit);
        Shape name = place.createTransformedShape(CardText.wordmark());
        g.setColor(INK);
        g.fill(name);
        g.setStroke(new BasicStroke((float) (1.3 * 1.06 * unit), BasicStroke.CAP_BUTT, BasicStroke.JOIN_ROUND));
        g.draw(name);
    }

    // Left of the mark: the logo at the top, then the number and the line under it.
    private static void words(Graphics2D g, Words words, double right) {
        double left = 64;
        logo(g, left, 56);
        if (words == null) {
            return;
        }

        double baseline = HEIGHT - 66;
        if (!words.under().isEmpty()) {
            Path2D line = CardText.of(CardText.BOLD, words.under(), 43, -0.01);
            shrinkTo(line, right - left);
            fill(g, line, left, baseline, INK);
            baseline -= 78;
        }
        Path2D big = CardText.of(CardText.HEAVY, words.number(), 210, -0.04);
        Path2D small = CardText.of(CardText.BOLD, words.unit(), 64, -0.02);
        double numberWidth = big.getBounds2D().getMaxX();
        small.transform(AffineTransform.getTranslateInstance(numberWidth + 14, 0));
        // "12 exercises" is wider than the space beside the mark, so the pair shrinks together.
        double fit = Math.min(1, (right - left) / small.getBounds2D().getMaxX());
        AffineTransform shrink = AffineTransform.getScaleInstance(fit, fit);
        big.transform(shrink);
        small.transform(shrink);
        double edge = big.getBounds2D().getX();
        fill(g, big, left - edge, baseline, INK);
        fill(g, small, left - edge, baseline, HIGHLIGHT);
    }

    private static void shrinkTo(Path2D shape, double width) {
        double fit = Math.min(1, width / shape.getBounds2D().getMaxX());
        shape.transform(AffineTransform.getScaleInstance(fit, fit));
    }

    private static String counted(int n, String word) {
        return n + " " + word + (n == 1 ? "" : "s");
    }

    private static void fill(Graphics2D g, Path2D shape, double x, double y, Color colour) {
        g.setColor(colour);
        g.fill(AffineTransform.getTranslateInstance(x, y).createTransformedShape(shape));
    }

    /** A picture as a JPEG with nothing in it but its pixels. */
    public static byte[] jpeg(BufferedImage image) throws IOException {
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
