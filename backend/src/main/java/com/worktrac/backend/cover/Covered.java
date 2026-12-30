package com.worktrac.backend.cover;

import java.util.UUID;

/** A routine's or a program's gallery row, as far as its cover goes. */
public interface Covered {

    /** Whose photo it is. */
    Long getCreatorId();

    /** Null for none. */
    UUID getCoverPhotoId();
}
