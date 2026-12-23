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
                        null, null, "none".equals(key) ? null : key)).toList());
    }

    @Test
    @DisplayName("up to four different drawings; icons, missing and malformed keys are left out")
    void picksDrawings() {
        assertThat(SharedRoutineImage.drawingKeys(routine("push-up", "none", "push-up", "icon-barbell", "../secret",
                "squat", "plank", "run", "walk"))).containsExactly("push-up", "squat", "plank", "run");
        assertThat(SharedRoutineImage.drawingKeys(routine("none", "icon-initials"))).isEmpty();
    }

    @Test
    @DisplayName("a real drawing decodes and lands on a 1200 x 630 JPEG, whatever the number of tiles")
    void drawsTheCard() throws Exception {
        File[] files = DRAWINGS.listFiles((dir, name) -> name.endsWith(".webp"));
        assertThat(files).isNotEmpty();
        BufferedImage drawing = SharedRoutineImage.decode(Files.readAllBytes(files[0].toPath()));
        for (int count = 1; count <= 4; count++) {
            byte[] jpeg = SharedRoutineImage.jpeg(SharedRoutineImage.draw(Collections.nCopies(count, drawing)));
            BufferedImage back = ImageIO.read(new ByteArrayInputStream(jpeg));
            assertThat(List.of(back.getWidth(), back.getHeight())).isEqualTo(List.of(1200, 630));
            // Well under the few hundred KB messaging apps stop reading at.
            assertThat(jpeg.length).isLessThan(250_000);
            // The corner is the cover; the tile row is not.
            assertThat(new Color(back.getRGB(4, 4)).getRed()).isLessThan(90);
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
