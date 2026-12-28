package com.worktrac.backend.cover;

import java.util.Map;

/**
 * A cover photo as every screen reads it: the whole picture at two sizes, its shape, and how to frame it. A
 * place uses its own entry in {@code framings}, or {@link Framing#ALL} when it has none.
 *
 * @param small  600 pixels wide, for a card
 * @param large  up to 2000 pixels wide, for the top of a page
 */
public record CoverDto(String small, String large, int width, int height, Map<String, Framing> framings) {
}
