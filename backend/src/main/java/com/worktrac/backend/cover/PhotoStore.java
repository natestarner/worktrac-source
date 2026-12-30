package com.worktrac.backend.cover;

/**
 * Where uploaded photos are kept, each a JPEG under a name nobody can guess and that is never used twice, so
 * anything may cache one for good. Anyone who has a photo's address can open it, as with any picture on the web.
 */
interface PhotoStore {

    /** False where no storage is set up, and then nobody is offered to add a photo. */
    boolean isOn();

    void put(String name, byte[] jpeg);

    byte[] get(String name);

    /** Gone already is fine. */
    void delete(String name);

    String urlOf(String name);
}
