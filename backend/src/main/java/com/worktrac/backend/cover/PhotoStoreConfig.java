package com.worktrac.backend.cover;

import java.nio.file.Path;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

@Configuration
class PhotoStoreConfig {

    @Bean
    PhotoStore photoStore(PhotoProperties properties) {
        if (!properties.getConnectionString().isBlank()) {
            return new AzurePhotoStore(properties.getConnectionString(), properties.getContainer());
        }
        if (!properties.getFolder().isBlank()) {
            return new FolderPhotoStore(Path.of(properties.getFolder()), properties.getFolderUrl());
        }
        return new NoPhotoStore();
    }

    private static final class NoPhotoStore implements PhotoStore {

        @Override
        public boolean isOn() {
            return false;
        }

        @Override
        public void put(String name, byte[] jpeg) {
            throw new IllegalStateException("No photo storage is set up here (app.photos)");
        }

        @Override
        public byte[] get(String name) {
            throw new IllegalStateException("No photo storage is set up here (app.photos)");
        }

        @Override
        public void delete(String name) {
            // Nothing is kept here.
        }

        @Override
        public String urlOf(String name) {
            throw new IllegalStateException("No photo storage is set up here (app.photos)");
        }
    }
}
