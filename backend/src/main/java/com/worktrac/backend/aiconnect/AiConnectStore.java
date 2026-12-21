package com.worktrac.backend.aiconnect;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.Collection;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Repository;

/**
 * Every read and write of the AI connector's six tables (V121-V126).
 *
 * <p>Plain SQL rather than JPA entities, because what matters here is that each state change is
 * ONE atomic statement: redeeming a code and rotating a refresh token are {@code UPDATE ... WHERE
 * still-unused ... OUTPUT}, so exactly one presenter wins on however many replicas, without a read
 * first that another replica could race.
 *
 * <p>Instants are passed and read as UTC {@code LocalDateTime}s, never {@code java.sql.Timestamp}
 * (which the JVM's zone would shift) -- the same rule as HistoryMonths.
 */
@Repository
public class AiConnectStore {

    private final NamedParameterJdbcTemplate jdbc;

    public AiConnectStore(NamedParameterJdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    // ── Rows ──────────────────────────────────────────────────────────────────────────────────

    public record ClientRow(String clientId, String clientName, String redirectUrisJson, Instant createdAt) {
    }

    public record RequestRow(long id, String clientId, String redirectUri, String state, String codeChallenge,
                             String scope, Instant expiresAt, Instant decidedAt, Long connectionId,
                             Instant codeExpiresAt, Instant codeUsedAt) {
    }

    public record ConnectionRow(long id, long accountId, long userId, String clientId, String clientName,
                                String clientKind, String scope, String timeZone, int tokenVersion,
                                Instant createdAt, Instant lastUsedAt, Instant revokedAt, String revokedReason) {

        public boolean active() {
            return revokedAt == null;
        }
    }

    public record RefreshRow(long connectionId, Instant usedAt, Instant expiresAt) {
    }

    // ── Clients ───────────────────────────────────────────────────────────────────────────────

    public void insertClient(String clientId, String clientName, String redirectUrisJson, Instant now) {
        jdbc.update("INSERT INTO ai_oauth_clients (client_id, client_name, redirect_uris, created_at) "
                        + "VALUES (:clientId, :name, :uris, :now)",
                new MapSqlParameterSource("clientId", clientId).addValue("name", clientName)
                        .addValue("uris", redirectUrisJson).addValue("now", utc(now)));
    }

    public Optional<ClientRow> findClient(String clientId) {
        return jdbc.query("SELECT client_id, client_name, redirect_uris, created_at FROM ai_oauth_clients "
                        + "WHERE client_id = :clientId",
                new MapSqlParameterSource("clientId", clientId),
                (rs, i) -> new ClientRow(rs.getString(1), rs.getString(2), rs.getString(3), instant(rs, 4)))
                .stream().findFirst();
    }

    // ── Authorization requests and codes ──────────────────────────────────────────────────────

    public void insertRequest(byte[] keyHash, String clientId, String redirectUri, String state,
                              String codeChallenge, String scope, Instant now, Instant expiresAt) {
        jdbc.update("INSERT INTO ai_authorization_requests (request_key_hash, client_id, redirect_uri, state, "
                        + "code_challenge, scope, created_at, expires_at) VALUES (:hash, :clientId, :redirect, "
                        + ":state, :challenge, :scope, :now, :expires)",
                new MapSqlParameterSource("hash", keyHash).addValue("clientId", clientId)
                        .addValue("redirect", redirectUri).addValue("state", state)
                        .addValue("challenge", codeChallenge).addValue("scope", scope)
                        .addValue("now", utc(now)).addValue("expires", utc(expiresAt)));
    }

    private static final String REQUEST_COLUMNS = "id, client_id, redirect_uri, state, code_challenge, scope, "
            + "expires_at, decided_at, connection_id, code_expires_at, code_used_at";

    public Optional<RequestRow> findRequestByKey(byte[] keyHash) {
        return jdbc.query("SELECT " + REQUEST_COLUMNS + " FROM ai_authorization_requests "
                        + "WHERE request_key_hash = :hash",
                new MapSqlParameterSource("hash", keyHash), AiConnectStore::requestRow).stream().findFirst();
    }

    /**
     * Claims an undecided, unexpired request for the approve or deny that is acting on it. One
     * statement, so a double-tapped Allow on two replicas decides it once.
     */
    public boolean decideRequest(long id, Instant now) {
        return jdbc.update("UPDATE ai_authorization_requests SET decided_at = :now "
                        + "WHERE id = :id AND decided_at IS NULL AND expires_at > :now",
                new MapSqlParameterSource("id", id).addValue("now", utc(now))) == 1;
    }

    public void attachCode(long requestId, long connectionId, byte[] codeHash, Instant codeExpiresAt) {
        jdbc.update("UPDATE ai_authorization_requests SET connection_id = :connectionId, code_hash = :code, "
                        + "code_expires_at = :expires WHERE id = :id",
                new MapSqlParameterSource("id", requestId).addValue("connectionId", connectionId)
                        .addValue("code", codeHash).addValue("expires", utc(codeExpiresAt)));
    }

    /**
     * Redeems a one-time code: marks it used and returns its request, or empty if it is unknown,
     * already used or expired. The UPDATE's own WHERE is the single-use guarantee.
     */
    public Optional<RequestRow> redeemCode(byte[] codeHash, Instant now) {
        return jdbc.query("UPDATE ai_authorization_requests SET code_used_at = :now "
                        + "OUTPUT INSERTED.id, INSERTED.client_id, INSERTED.redirect_uri, INSERTED.state, "
                        + "INSERTED.code_challenge, INSERTED.scope, INSERTED.expires_at, INSERTED.decided_at, "
                        + "INSERTED.connection_id, INSERTED.code_expires_at, INSERTED.code_used_at "
                        + "WHERE code_hash = :code AND code_used_at IS NULL AND code_expires_at > :now",
                new MapSqlParameterSource("code", codeHash).addValue("now", utc(now)),
                AiConnectStore::requestRow).stream().findFirst();
    }

    /** A code's request whatever its state -- to recognise a code presented a second time. */
    public Optional<RequestRow> findRequestByCode(byte[] codeHash) {
        return jdbc.query("SELECT " + REQUEST_COLUMNS + " FROM ai_authorization_requests WHERE code_hash = :code",
                new MapSqlParameterSource("code", codeHash), AiConnectStore::requestRow).stream().findFirst();
    }

    // ── Connections ───────────────────────────────────────────────────────────────────────────

    public long insertConnection(long accountId, long userId, String clientId, String clientName, String clientKind,
                                 String scope, String timeZone, int tokenVersion, Instant now) {
        Long id = jdbc.queryForObject("INSERT INTO ai_connections (account_id, user_id, client_id, client_name, "
                        + "client_kind, scope, time_zone, token_version, created_at) OUTPUT INSERTED.id "
                        + "VALUES (:accountId, :userId, :clientId, :name, :kind, :scope, :zone, :tv, :now)",
                new MapSqlParameterSource("accountId", accountId).addValue("userId", userId)
                        .addValue("clientId", clientId).addValue("name", clientName).addValue("kind", clientKind)
                        .addValue("scope", scope).addValue("zone", timeZone).addValue("tv", tokenVersion)
                        .addValue("now", utc(now)),
                Long.class);
        return id;
    }

    public void insertConnectionPeople(long connectionId, Collection<Long> personIds) {
        for (Long personId : personIds) {
            jdbc.update("INSERT INTO ai_connection_people (connection_id, person_id) VALUES (:c, :p)",
                    new MapSqlParameterSource("c", connectionId).addValue("p", personId));
        }
    }

    private static final String CONNECTION_COLUMNS = "id, account_id, user_id, client_id, client_name, client_kind, "
            + "scope, time_zone, token_version, created_at, last_used_at, revoked_at, revoked_reason";

    public Optional<ConnectionRow> findConnection(long id) {
        return jdbc.query("SELECT " + CONNECTION_COLUMNS + " FROM ai_connections WHERE id = :id",
                new MapSqlParameterSource("id", id), AiConnectStore::connectionRow).stream().findFirst();
    }

    /** Every connection in a household that has not ended, newest first. */
    public List<ConnectionRow> activeConnectionsInAccount(long accountId) {
        return jdbc.query("SELECT " + CONNECTION_COLUMNS + " FROM ai_connections "
                        + "WHERE account_id = :accountId AND revoked_at IS NULL ORDER BY created_at DESC, id DESC",
                new MapSqlParameterSource("accountId", accountId), AiConnectStore::connectionRow);
    }

    public List<Long> connectionPersonIds(long connectionId) {
        return jdbc.queryForList("SELECT person_id FROM ai_connection_people WHERE connection_id = :c",
                new MapSqlParameterSource("c", connectionId), Long.class);
    }

    /** connection id -> its granted person ids, for a set of connections in one round trip. */
    public Map<Long, List<Long>> connectionPeople(Collection<Long> connectionIds) {
        Map<Long, List<Long>> result = new HashMap<>();
        if (connectionIds.isEmpty()) return result;
        jdbc.query("SELECT connection_id, person_id FROM ai_connection_people WHERE connection_id IN (:ids)",
                new MapSqlParameterSource("ids", connectionIds),
                rs -> {
                    result.computeIfAbsent(rs.getLong(1), k -> new java.util.ArrayList<>()).add(rs.getLong(2));
                });
        return result;
    }

    /** Ends a connection. Idempotent: an already-ended one keeps its first reason. */
    public boolean revokeConnection(long id, String reason, Instant now) {
        return jdbc.update("UPDATE ai_connections SET revoked_at = :now, revoked_reason = :reason "
                        + "WHERE id = :id AND revoked_at IS NULL",
                new MapSqlParameterSource("id", id).addValue("reason", reason).addValue("now", utc(now))) == 1;
    }

    public void touchLastUsed(long connectionId, Instant at) {
        jdbc.update("UPDATE ai_connections SET last_used_at = :at WHERE id = :id "
                        + "AND (last_used_at IS NULL OR last_used_at < :at)",
                new MapSqlParameterSource("id", connectionId).addValue("at", utc(at)));
    }

    /** Household deletion (AccountDeletionService): every connection row and, by cascade, its children. */
    public void deleteForAccount(long accountId) {
        jdbc.update("DELETE FROM ai_connections WHERE account_id = :accountId",
                new MapSqlParameterSource("accountId", accountId));
    }

    /**
     * A deleted login (LoginDeletionService): every connection it made, in any household, and by
     * cascade its grants, tokens and usage. A login removed from a household keeps its dead
     * connection rows there (AiCallerFilter refuses them), so this cannot be scoped to one account.
     */
    public void deleteForUser(long userId) {
        jdbc.update("DELETE FROM ai_connections WHERE user_id = :userId",
                new MapSqlParameterSource("userId", userId));
    }

    /** Test-data cleanup's bulk form of {@link #deleteForAccount}. */
    public void deleteForAccounts(Collection<Long> accountIds) {
        if (accountIds.isEmpty()) return;
        jdbc.update("DELETE FROM ai_connections WHERE account_id IN (:ids)",
                new MapSqlParameterSource("ids", accountIds));
    }

    // ── Refresh tokens ────────────────────────────────────────────────────────────────────────

    public void insertRefreshToken(long connectionId, byte[] tokenHash, Instant now, Instant expiresAt) {
        jdbc.update("INSERT INTO ai_refresh_tokens (connection_id, token_hash, created_at, expires_at) "
                        + "VALUES (:c, :hash, :now, :expires)",
                new MapSqlParameterSource("c", connectionId).addValue("hash", tokenHash)
                        .addValue("now", utc(now)).addValue("expires", utc(expiresAt)));
    }

    /** Uses a refresh token: marks it used and returns its connection, if it was unused and unexpired. */
    public Optional<Long> useRefreshToken(byte[] tokenHash, Instant now) {
        return jdbc.query("UPDATE ai_refresh_tokens SET used_at = :now OUTPUT INSERTED.connection_id "
                        + "WHERE token_hash = :hash AND used_at IS NULL AND expires_at > :now",
                new MapSqlParameterSource("hash", tokenHash).addValue("now", utc(now)),
                (rs, i) -> rs.getLong(1)).stream().findFirst();
    }

    /**
     * Whether any refresh token this connection was issued at or after {@code rotatedAt} has been
     * used -- i.e. whether the token a used one was swapped for has been used since. A rotation
     * stamps the old token's used_at and the new token's created_at with the same instant.
     */
    public boolean replacementWasUsed(long connectionId, byte[] presentedHash, Instant rotatedAt) {
        Integer used = jdbc.queryForObject("SELECT COUNT(*) FROM ai_refresh_tokens WHERE connection_id = :c "
                        + "AND token_hash <> :hash AND created_at >= :rotatedAt AND used_at IS NOT NULL",
                new MapSqlParameterSource("c", connectionId).addValue("hash", presentedHash)
                        .addValue("rotatedAt", utc(rotatedAt)), Integer.class);
        return used != null && used > 0;
    }

    public Optional<RefreshRow> findRefreshToken(byte[] tokenHash) {
        return jdbc.query("SELECT connection_id, used_at, expires_at FROM ai_refresh_tokens WHERE token_hash = :hash",
                new MapSqlParameterSource("hash", tokenHash),
                (rs, i) -> new RefreshRow(rs.getLong(1), instant(rs, 2), instant(rs, 3))).stream().findFirst();
    }

    // ── Usage ─────────────────────────────────────────────────────────────────────────────────

    /** Adds one replica's counts. Additive, so any number of replicas can flush into the same row. */
    public void addUsage(long connectionId, long accountId, LocalDate day, int calls, int refused) {
        jdbc.update("MERGE ai_usage_daily WITH (HOLDLOCK) AS t "
                        + "USING (SELECT :c AS connection_id, :d AS usage_date) AS s "
                        + "ON t.connection_id = s.connection_id AND t.usage_date = s.usage_date "
                        + "WHEN MATCHED THEN UPDATE SET calls = t.calls + :calls, refused = t.refused + :refused "
                        + "WHEN NOT MATCHED THEN INSERT (connection_id, account_id, usage_date, calls, refused) "
                        + "VALUES (:c, :a, :d, :calls, :refused);",
                new MapSqlParameterSource("c", connectionId).addValue("a", accountId).addValue("d", day)
                        .addValue("calls", calls).addValue("refused", refused));
    }

    /** A household's calls on one UTC day, across every connection and replica (flushed counts). */
    public int householdCallsOn(long accountId, LocalDate day) {
        Integer total = jdbc.queryForObject("SELECT COALESCE(SUM(calls), 0) FROM ai_usage_daily "
                        + "WHERE account_id = :a AND usage_date = :d",
                new MapSqlParameterSource("a", accountId).addValue("d", day), Integer.class);
        return total == null ? 0 : total;
    }

    public record UsageTotals(int today, int thisMonth) {
    }

    /** connection id -> calls today and since the first of the month (UTC), for the Settings list. */
    public Map<Long, UsageTotals> usageTotals(Collection<Long> connectionIds, LocalDate today) {
        Map<Long, UsageTotals> result = new HashMap<>();
        if (connectionIds.isEmpty()) return result;
        jdbc.query("SELECT connection_id, "
                        + "SUM(CASE WHEN usage_date = :today THEN calls ELSE 0 END), SUM(calls) "
                        + "FROM ai_usage_daily WHERE connection_id IN (:ids) AND usage_date >= :monthStart "
                        + "GROUP BY connection_id",
                new MapSqlParameterSource("ids", connectionIds).addValue("today", today)
                        .addValue("monthStart", today.withDayOfMonth(1)),
                rs -> {
                    result.put(rs.getLong(1), new UsageTotals(rs.getInt(2), rs.getInt(3)));
                });
        return result;
    }

    // ── Clean-up (AiConnectCleanup) ───────────────────────────────────────────────────────────

    public int deleteRequestsCreatedBefore(Instant cutoff) {
        return jdbc.update("DELETE FROM ai_authorization_requests WHERE created_at < :cutoff",
                new MapSqlParameterSource("cutoff", utc(cutoff)));
    }

    /** Registrations nobody ever connected through, older than the cutoff. */
    public int deleteUnusedClientsCreatedBefore(Instant cutoff) {
        return jdbc.update("DELETE FROM ai_oauth_clients WHERE created_at < :cutoff AND NOT EXISTS "
                        + "(SELECT 1 FROM ai_connections c WHERE c.client_id = ai_oauth_clients.client_id "
                        + "AND c.revoked_at IS NULL)",
                new MapSqlParameterSource("cutoff", utc(cutoff)));
    }

    public int deleteRefreshTokensExpiredBefore(Instant cutoff) {
        return jdbc.update("DELETE FROM ai_refresh_tokens WHERE expires_at < :cutoff "
                        + "OR (used_at IS NOT NULL AND used_at < :cutoff)",
                new MapSqlParameterSource("cutoff", utc(cutoff)));
    }

    /** Ended connections older than the cutoff, with their grants, tokens and counts (cascade). */
    public int deleteConnectionsRevokedBefore(Instant cutoff) {
        return jdbc.update("DELETE FROM ai_connections WHERE revoked_at IS NOT NULL AND revoked_at < :cutoff",
                new MapSqlParameterSource("cutoff", utc(cutoff)));
    }

    /**
     * Ends connections whose login is no longer in the household (revoked, or left). Every call they
     * make is already refused (AiCallerFilter resolves no AccountAccess); this makes the row say so,
     * so it stops being listed and its tokens stop being refreshable.
     */
    public int revokeConnectionsWithoutMembership(Instant now) {
        return jdbc.update("UPDATE ai_connections SET revoked_at = :now, revoked_reason = 'login_removed' "
                        + "WHERE revoked_at IS NULL AND NOT EXISTS (SELECT 1 FROM account_memberships m "
                        + "WHERE m.account_id = ai_connections.account_id AND m.user_id = ai_connections.user_id)",
                new MapSqlParameterSource("now", utc(now)));
    }

    public int deleteUsageBefore(LocalDate cutoff) {
        return jdbc.update("DELETE FROM ai_usage_daily WHERE usage_date < :cutoff",
                new MapSqlParameterSource("cutoff", cutoff));
    }

    // ── Mapping ───────────────────────────────────────────────────────────────────────────────

    private static RequestRow requestRow(ResultSet rs, int i) throws SQLException {
        return new RequestRow(rs.getLong(1), rs.getString(2), rs.getString(3), rs.getString(4), rs.getString(5),
                rs.getString(6), instant(rs, 7), instant(rs, 8), rs.getObject(9, Long.class),
                instant(rs, 10), instant(rs, 11));
    }

    private static ConnectionRow connectionRow(ResultSet rs, int i) throws SQLException {
        return new ConnectionRow(rs.getLong(1), rs.getLong(2), rs.getLong(3), rs.getString(4), rs.getString(5),
                rs.getString(6), rs.getString(7), rs.getString(8), rs.getInt(9), instant(rs, 10), instant(rs, 11),
                instant(rs, 12), rs.getString(13));
    }

    private static Instant instant(ResultSet rs, int column) throws SQLException {
        LocalDateTime value = rs.getObject(column, LocalDateTime.class);
        return value == null ? null : value.toInstant(ZoneOffset.UTC);
    }

    private static LocalDateTime utc(Instant instant) {
        return instant == null ? null : LocalDateTime.ofInstant(instant, ZoneOffset.UTC);
    }
}
