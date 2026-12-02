package com.worktrac.backend.user.dto;

import com.worktrac.backend.config.NativeAppProperties;

// Rides on /me rather than a second endpoint, for the same two reasons `accounts` does (MeResponse):
// /me is what every app open already calls, and it is persisted in the auth snapshot -- so an app
// opened offline still knows the last minimum it was told, instead of forgetting it.
//
// Additive: a client that predates it ignores it, and a snapshot that predates it reads as "no
// minimum known", which shows no banner.
//
// aiConnections is the AI connector's on/off switch (app.ai-connect.enabled, and a signing key
// present), so the web app shows the "Connected AI apps" section only while the feature is on.
// Absent in an older snapshot reads as off, which shows nothing -- the safe direction.
public record ClientConfigDto(int minSupportedNativeBuild, String appStoreUrl, boolean aiConnections) {

    public static ClientConfigDto from(NativeAppProperties properties) {
        return from(properties, false);
    }

    public static ClientConfigDto from(NativeAppProperties properties, boolean aiConnections) {
        return new ClientConfigDto(properties.getMinSupportedBuild(), properties.getAppStoreUrl(), aiConnections);
    }
}
