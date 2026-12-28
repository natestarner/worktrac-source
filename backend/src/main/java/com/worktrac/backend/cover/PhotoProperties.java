package com.worktrac.backend.cover;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;

/**
 * Where uploaded photos are kept ({@code app.photos}). In a deployed environment, an Azure storage account
 * ({@code connection-string}); locally and in tests, a folder ({@code folder}) this server hands out itself.
 * With neither, nobody can add a photo and nothing else changes.
 */
@Component
@ConfigurationProperties(prefix = "app.photos")
public class PhotoProperties {

    private String connectionString = "";
    private String container = "photos";
    private String folder = "";
    private String folderUrl = "";

    public String getConnectionString() {
        return connectionString;
    }

    public void setConnectionString(String connectionString) {
        this.connectionString = connectionString;
    }

    public String getContainer() {
        return container;
    }

    public void setContainer(String container) {
        this.container = container;
    }

    public String getFolder() {
        return folder;
    }

    public void setFolder(String folder) {
        this.folder = folder;
    }

    public String getFolderUrl() {
        return folderUrl;
    }

    public void setFolderUrl(String folderUrl) {
        this.folderUrl = folderUrl;
    }
}
