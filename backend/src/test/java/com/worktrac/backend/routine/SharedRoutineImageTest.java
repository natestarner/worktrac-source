package com.worktrac.backend.routine;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import javax.imageio.ImageIO;
import java.awt.Color;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.File;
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
        BufferedImage drawing = ImageIO.read(files[0]);
        assertThat(drawing).as("ImageIO reads WebP (imageio-webp is on the classpath)").isNotNull();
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
}
