package com.worktrac.backend.cover;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.file.Files;
import java.nio.file.Path;

/** Local development's and the tests' storage: a folder, handed out by {@link FolderPhotoController}. */
class FolderPhotoStore implements PhotoStore {

    private final Path folder;
    private final String url;

    FolderPhotoStore(Path folder, String url) {
        this.folder = folder;
        this.url = url;
    }

    @Override
    public boolean isOn() {
        return true;
    }

    @Override
    public void put(String name, byte[] jpeg) {
        try {
            Files.createDirectories(folder);
            Files.write(folder.resolve(name), jpeg);
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    @Override
    public byte[] get(String name) {
        try {
            return Files.readAllBytes(folder.resolve(name));
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    @Override
    public void delete(String name) {
        try {
            Files.deleteIfExists(folder.resolve(name));
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    boolean holds(String name) {
        return Files.isRegularFile(folder.resolve(name));
    }

    @Override
    public String urlOf(String name) {
        return url + "/" + name;
    }
}
