package com.worktrac.backend.cover;

import jakarta.persistence.Column;
import jakarta.persistence.Embeddable;

/**
 * Which part of a photo a place shows (V233): the point kept in view, 0 to 1 across and down the whole photo,
 * and how far it is zoomed, 1 being as small as still fills the shape. The app works the rest out for whatever
 * shape it draws (utils/coverPhoto.js), so nothing here knows how wide a card is.
 */
@Embeddable
public record Framing(@Column(name = "focus_x", nullable = false) double x,
                      @Column(name = "focus_y", nullable = false) double y,
                      @Column(name = "zoom", nullable = false) double zoom) {

    /** The framing every place uses that has none of its own. */
    public static final String ALL = "ALL";

    public static final double ZOOM_MAX = 3;

    /** As sent, brought inside what can be shown: a finger can end a hair outside the picture. */
    static Framing of(double x, double y, double zoom) {
        return new Framing(within(x, 0, 1, 0.5), within(y, 0, 1, 0.5), within(zoom, 1, ZOOM_MAX, 1));
    }

    private static double within(double value, double least, double most, double otherwise) {
        return Double.isFinite(value) ? Math.min(most, Math.max(least, value)) : otherwise;
    }
}
