package com.worktrac.backend.routine;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import com.twelvemonkeys.imageio.plugins.webp.WebPImageReaderSpi;

import javax.imageio.ImageIO;
import javax.imageio.spi.IIORegistry;
import java.awt.Color;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.File;
import java.nio.file.Files;
import java.util.Collections;
import java.util.List;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;

/** The picture on a shared link's preview. */
class SharedRoutineImageTest {

    // The web app's own drawings, read from the sibling folder as other tests read shared files.
    private static final File DRAWINGS = new File("../frontend/public/exercise-images-512");

    private static SharedRoutineDto routine(String... imageKeys) {
        return new SharedRoutineDto("abcdefghij", "Zorp", "timed", 1, null, false, "Pat S.", null,
                Stream.of(imageKeys).map(key -> new SharedRoutineDto.Step("Zorp Press", "reps", "main", null, null,
                        null, null, "none".equals(key) ? null : key, List.of(), List.of(), true, null, null, null, null)).toList(), List.of(), false, List.of(), null);
    }

    @Test
    @DisplayName("up to four different drawings; icons, missing and malformed keys are left out")
    void picksDrawings() {
        assertThat(SharedRoutineImage.drawingKeys(List.of(routine("push-up", "none", "push-up", "icon-barbell", "../secret",
                "squat", "plank", "run", "walk")))).containsExactly("push-up", "squat", "plank", "run");
        assertThat(SharedRoutineImage.drawingKeys(List.of(routine("none", "icon-initials")))).isEmpty();
    }

    private static BufferedImage picture(int drawings, SharedRoutineImage.Words words) throws Exception {
        File[] files = DRAWINGS.listFiles((dir, name) -> name.endsWith(".webp"));
        BufferedImage drawing = SharedRoutineImage.decode(Files.readAllBytes(files[0].toPath()));
        byte[] jpeg = SharedRoutineImage.jpeg(SharedRoutineImage.draw(Collections.nCopies(drawings, drawing), words));
        // Well under the few hundred KB messaging apps stop reading at.
        assertThat(jpeg.length).isLessThan(250_000);
        return ImageIO.read(new ByteArrayInputStream(jpeg));
    }

    private static BufferedImage picture(int drawings, SharedRoutineImage.Facts facts) throws Exception {
        return picture(drawings, facts.words());
    }

    // JPEG moves a colour a little.
    private static boolean near(int rgb, int expected) {
        Color a = new Color(rgb);
        Color b = new Color(expected);
        return Math.abs(a.getRed() - b.getRed()) + Math.abs(a.getGreen() - b.getGreen())
                + Math.abs(a.getBlue() - b.getBlue()) < 24;
    }

    @Test
    @DisplayName("the picture is the whole Huddle mark, in its own colours, with any number of drawings")
    void drawsTheMark() throws Exception {
        for (int drawings = 0; drawings <= 4; drawings++) {
            BufferedImage image = picture(drawings, new SharedRoutineImage.Facts(24, 6, 3));
            assertThat(List.of(image.getWidth(), image.getHeight())).isEqualTo(List.of(1200, 630));
            double scale = (630 - 72) / 107.0;
            double left = 1200 - 36 - 121 * scale;
            for (SharedRoutineImage.Circle c : SharedRoutineImage.MARK) {
                // Just inside the right edge, which no drawing reaches and no other circle covers.
                double angle = c.colour() == 0xE8734A ? Math.PI : 0;
                int x = (int) (left + (c.cx() + Math.cos(angle) * (c.r() - 1)) * scale);
                int y = (int) (36 + c.cy() * scale);
                assertThat(near(image.getRGB(x, y), c.colour())).as("circle %x, %d drawings", c.colour(), drawings).isTrue();
            }
            for (int x = 0; x < 1200; x++) {
                assertThat(near(image.getRGB(x, 629), 0x14100E) && near(image.getRGB(x, 0), 0x14100E)).isTrue();
            }
        }
    }

    @Test
    @DisplayName("the cream circle is never empty while the routine has a drawing")
    void fillsTheCreamCircle() throws Exception {
        double scale = (630 - 72) / 107.0;
        SharedRoutineImage.Circle cream = SharedRoutineImage.MARK.get(2);
        int left = (int) (1200 - 36 - 121 * scale + (cream.cx() - 15) * scale);
        int top = (int) (36 + (cream.cy() - 15) * scale);
        for (int drawings = 0; drawings <= 4; drawings++) {
            BufferedImage image = picture(drawings, new SharedRoutineImage.Facts(24, 6, 3));
            int drawn = 0;
            for (int i = 0; i < 30 * scale; i++) {
                for (int j = 0; j < 30 * scale; j++) {
                    drawn += near(image.getRGB(left + i, top + j), 0xF2EDE1) ? 0 : 1;
                }
            }
            assertThat(drawn > 500).as("%d drawings, %d pixels drawn", drawings, drawn).isEqualTo(drawings > 0);
        }
    }

    @Test
    @DisplayName("every number has an outline, and none runs into the mark")
    void wordsFit() throws Exception {
        for (SharedRoutineImage.Facts facts : List.of(new SharedRoutineImage.Facts(999, 999, 999),
                new SharedRoutineImage.Facts(null, 888, null), new SharedRoutineImage.Facts(1234567890, 1, 1),
                new SharedRoutineImage.Facts(45, 67, 80), new SharedRoutineImage.Facts(null, null, null))) {
            BufferedImage image = picture(0, facts);
            for (int y = 0; y < 630; y++) {
                assertThat(near(image.getRGB(515, y), 0x14100E)).as("%s at y %d", facts, y).isTrue();
            }
        }
        assertThat(new SharedRoutineImage.Facts(0, -1, 1)).isEqualTo(new SharedRoutineImage.Facts(null, null, null));
    }

    // A letter with no outline is an error, and the link then shows the plain Huddle picture instead.
    @Test
    @DisplayName("a program's picture says its weeks and workouts, whether there is one or many")
    void drawsAProgramsWords() throws Exception {
        for (int[] size : new int[][]{{1, 1}, {4, 12}, {52, 364}}) {
            BufferedImage image = picture(0, SharedRoutineImage.Words.ofProgram(size[0], size[1]));
            for (int y = 0; y < 630; y++) {
                assertThat(near(image.getRGB(515, y), 0x14100E)).as("%d weeks at y %d", size[0], y).isTrue();
            }
        }
    }

    @Test
    @DisplayName("a drawing decodes when ImageIO has no WebP plugin registered, as in the packaged jar")
    void decodesWithoutThePlugin() throws Exception {
        File[] files = DRAWINGS.listFiles((dir, name) -> name.endsWith(".webp"));
        IIORegistry registry = IIORegistry.getDefaultInstance();
        WebPImageReaderSpi plugin = registry.getServiceProviderByClass(WebPImageReaderSpi.class);
        if (plugin != null) {
            registry.deregisterServiceProvider(plugin);
        }
        try {
            assertThat(ImageIO.read(files[0])).as("ImageIO alone").isNull();
            assertThat(SharedRoutineImage.decode(Files.readAllBytes(files[0].toPath())).getWidth()).isEqualTo(512);
        } finally {
            if (plugin != null) {
                registry.registerServiceProvider(plugin);
            }
        }
    }
}
