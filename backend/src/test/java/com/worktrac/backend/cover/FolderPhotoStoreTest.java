package com.worktrac.backend.cover;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.nio.file.Files;
import java.nio.file.Path;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

class FolderPhotoStoreTest {

    @TempDir
    Path home;

    @Test
    void aNameOnlyReachesFilesInTheFolder() throws Exception {
        Files.writeString(home.resolve("secret.jpg"), "secret");
        FolderPhotoStore store = new FolderPhotoStore(home.resolve("photos"), "/photos");
        store.put("a.jpg", new byte[] {1});

        assertThat(store.get("a.jpg")).containsExactly(1);
        assertThatThrownBy(() -> store.get("../secret.jpg")).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> store.delete("../secret.jpg")).isInstanceOf(IllegalArgumentException.class);
        assertThat(home.resolve("secret.jpg")).exists();
    }
}
