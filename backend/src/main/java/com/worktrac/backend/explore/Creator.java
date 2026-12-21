package com.worktrac.backend.explore;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

/**
 * Someone Explore shows routines from (V155). Today only Huddle's own row. {@code loginUserId} is the
 * per-environment "Huddle login": the login whose routines can appear in Explore, set by an admin on
 * the admin portal's Explore page. No default, and null hides Explore everywhere.
 */
@Entity
@Table(name = "creators")
public class Creator {

    public static final String HUDDLE = "huddle";

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "creator_key", nullable = false, length = 40, updatable = false)
    private String key;

    @Column(name = "display_name", nullable = false, length = 100)
    private String displayName;

    @Column(name = "login_user_id")
    private Long loginUserId;

    @Column(name = "photo_focus", nullable = false, length = 20)
    private String photoFocus = "50% 50%";

    protected Creator() {
    }

    public Long getId() {
        return id;
    }

    public String getKey() {
        return key;
    }

    public String getDisplayName() {
        return displayName;
    }

    public Long getLoginUserId() {
        return loginUserId;
    }

    public void setLoginUserId(Long loginUserId) {
        this.loginUserId = loginUserId;
    }

    public String getPhotoFocus() {
        return photoFocus;
    }
}
