package com.worktrac.backend.routine;

import java.awt.geom.AffineTransform;
import java.awt.geom.Path2D;
import java.io.IOException;
import java.io.InputStream;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Map;

/**
 * Words as shapes, for {@link SharedRoutineImage}: the server image (alpine) has no fonts, so the few
 * characters a card uses ship as outlines in {@code share/card-outlines.tsv}. A character that isn't
 * there is an error here, not a blank on somebody's card.
 */
final class CardText {

    static final String HEAVY = "heavy";
    static final String BOLD = "bold";

    private record Glyph(double advance, Path2D outline) {
    }

    private static final Map<String, Glyph> GLYPHS = load();

    private CardText() {
    }

    /** The text at (0, 0) on its baseline, {@code size} high. {@code tracking} is in ems. */
    static Path2D of(String weight, String text, double size, double tracking) {
        Path2D line = new Path2D.Double();
        double x = 0;
        for (char c : text.toCharArray()) {
            Glyph glyph = glyph(weight, c == ' ' ? "space" : String.valueOf(c));
            line.append(glyph.outline().getPathIterator(AffineTransform.getTranslateInstance(x, 0)), false);
            x += glyph.advance() + tracking * 1000;
        }
        line.transform(AffineTransform.getScaleInstance(size / 1000, size / 1000));
        return line;
    }

    /** "Huddle" as the logo writes it, on its baseline, in the logo file's own units. */
    static Path2D wordmark() {
        return new Path2D.Double(glyph("word", "Huddle").outline());
    }

    private static Glyph glyph(String weight, String name) {
        Glyph glyph = GLYPHS.get(weight + name);
        if (glyph == null) {
            throw new IllegalArgumentException("No " + weight + " outline for '" + name + "'");
        }
        return glyph;
    }

    private static Map<String, Glyph> load() {
        try (InputStream in = CardText.class.getResourceAsStream("/share/card-outlines.tsv")) {
            Map<String, Glyph> glyphs = new HashMap<>();
            for (String line : new String(in.readAllBytes(), StandardCharsets.UTF_8).split("\n")) {
                if (line.isBlank() || line.startsWith("#")) {
                    continue;
                }
                String[] parts = line.strip().split("\t");
                Path2D outline = parts.length > 3 ? path(parts[3].split(" ")) : new Path2D.Double();
                glyphs.put(parts[0] + parts[1], new Glyph(Double.parseDouble(parts[2]), outline));
            }
            return Map.copyOf(glyphs);
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    // An SVG path of absolute commands. A command's letter may cover several sets of numbers.
    private static Path2D path(String[] tokens) {
        Path2D path = new Path2D.Double(Path2D.WIND_NON_ZERO);
        char command = 'Z';
        double[] n = new double[6];
        int i = 0;
        while (i < tokens.length) {
            if (Character.isLetter(tokens[i].charAt(0))) {
                command = tokens[i++].charAt(0);
                if (command == 'Z') {
                    path.closePath();
                    continue;
                }
            }
            int count = switch (command) {
                case 'H', 'V' -> 1;
                case 'M', 'L' -> 2;
                case 'Q' -> 4;
                case 'C' -> 6;
                default -> throw new IllegalArgumentException("Unexpected path command " + command);
            };
            for (int k = 0; k < count; k++) {
                n[k] = Double.parseDouble(tokens[i++]);
            }
            switch (command) {
                case 'M' -> path.moveTo(n[0], n[1]);
                case 'L' -> path.lineTo(n[0], n[1]);
                case 'H' -> path.lineTo(n[0], path.getCurrentPoint().getY());
                case 'V' -> path.lineTo(path.getCurrentPoint().getX(), n[0]);
                case 'Q' -> path.quadTo(n[0], n[1], n[2], n[3]);
                default -> path.curveTo(n[0], n[1], n[2], n[3], n[4], n[5]);
            }
        }
        return path;
    }
}
