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
        this.folder = folder.toAbsolutePath().normalize();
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
            Files.write(file(name), jpeg);
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    @Override
    public byte[] get(String name) {
        try {
            return Files.readAllBytes(file(name));
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    @Override
    public void delete(String name) {
        try {
            Files.deleteIfExists(file(name));
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    boolean holds(String name) {
        return Files.isRegularFile(file(name));
    }

    /** The name can come from an address somebody typed, so it may only lead to a file in the folder. */
    private Path file(String name) {
        Path file = folder.resolve(name).normalize();
        if (!file.startsWith(folder)) {
            throw new IllegalArgumentException("Not a photo's name: " + name);
        }
        return file;
    }

    @Override
    public String urlOf(String name) {
        return url + "/" + name;
    }
}
