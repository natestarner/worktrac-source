package com.worktrac.backend.cover;

import com.azure.core.util.BinaryData;
import com.azure.core.util.Context;
import com.azure.storage.blob.BlobContainerClient;
import com.azure.storage.blob.BlobServiceClientBuilder;
import com.azure.storage.blob.models.BlobHttpHeaders;
import com.azure.storage.blob.options.BlobParallelUploadOptions;
import com.azure.storage.common.policy.RequestRetryOptions;
import com.azure.storage.common.policy.RetryPolicyType;
import java.time.Duration;

/**
 * The storage account in Azure (worktrac-deploy's infra/backend.bicep makes it, its container and its key). The
 * container lets anyone read a file they have the address of, and list none.
 */
class AzurePhotoStore implements PhotoStore {

    // The app gives an upload a minute, and there are two files.
    private static final Duration TIMEOUT = Duration.ofSeconds(20);

    private final BlobContainerClient container;

    AzurePhotoStore(String connectionString, String container) {
        this.container = new BlobServiceClientBuilder()
                .connectionString(connectionString)
                .retryOptions(new RequestRetryOptions(RetryPolicyType.EXPONENTIAL, 2, TIMEOUT, null, null, null))
                .buildClient()
                .getBlobContainerClient(container);
    }

    @Override
    public boolean isOn() {
        return true;
    }

    @Override
    public void put(String name, byte[] jpeg) {
        container.getBlobClient(name).uploadWithResponse(
                new BlobParallelUploadOptions(BinaryData.fromBytes(jpeg)).setHeaders(new BlobHttpHeaders()
                        .setContentType("image/jpeg").setCacheControl("public, max-age=31536000, immutable")),
                TIMEOUT, Context.NONE);
    }

    @Override
    public byte[] get(String name) {
        return container.getBlobClient(name).downloadContent().toBytes();
    }

    @Override
    public void delete(String name) {
        container.getBlobClient(name).deleteIfExists();
    }

    @Override
    public String urlOf(String name) {
        return container.getBlobContainerUrl() + "/" + name;
    }
}
