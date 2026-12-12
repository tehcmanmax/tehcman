package dev.tehcman;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.agroal.api.AgroalDataSource;
import io.quarkus.runtime.StartupEvent;
import io.quarkus.scheduler.Scheduled;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.enterprise.event.Observes;
import jakarta.inject.Inject;

import java.io.InputStream;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * PostgreSQL schema migration, initial CMS seed, session lookup and scheduled housekeeping.
 */
@ApplicationScoped
public class Db {
    public static final String SCHEMA_VERSION = "3";

    private static final List<String> SCHEMA = List.of(
            """
            CREATE TABLE IF NOT EXISTS users (
              id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, name TEXT NOT NULL, pw TEXT NOT NULL,
              role TEXT NOT NULL DEFAULT 'user', created_at BIGINT NOT NULL, last_seen BIGINT
            )""",
            """
            CREATE TABLE IF NOT EXISTS sessions (
              id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at BIGINT NOT NULL
            )""",
            "CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id)",
            """
            CREATE TABLE IF NOT EXISTS posts (
              id TEXT PRIMARY KEY, slug TEXT NOT NULL UNIQUE, title TEXT NOT NULL, title_de TEXT,
              summary TEXT, summary_de TEXT, body TEXT NOT NULL DEFAULT '', body_de TEXT,
              tags TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'draft',
              published_at BIGINT, updated_at BIGINT NOT NULL, views INTEGER NOT NULL DEFAULT 0
            )""",
            """
            CREATE TABLE IF NOT EXISTS comments (
              id TEXT PRIMARY KEY, thread TEXT NOT NULL, parent_id TEXT,
              user_id TEXT REFERENCES users(id) ON DELETE CASCADE, guest_name TEXT,
              body TEXT NOT NULL, status TEXT NOT NULL, created_at BIGINT NOT NULL, ip_hash TEXT
            )""",
            "CREATE INDEX IF NOT EXISTS comments_thread ON comments(thread, status, created_at)",
            """
            CREATE TABLE IF NOT EXISTS messages (
              id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
              from_admin INTEGER NOT NULL, body TEXT NOT NULL, created_at BIGINT NOT NULL, read_at BIGINT
            )""",
            "CREATE INDEX IF NOT EXISTS messages_user ON messages(user_id, created_at)",
            """
            CREATE TABLE IF NOT EXISTS contacts (
              id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL, message TEXT NOT NULL,
              created_at BIGINT NOT NULL, handled INTEGER NOT NULL DEFAULT 0
            )""",
            """
            CREATE TABLE IF NOT EXISTS items (
              id TEXT PRIMARY KEY, kind TEXT NOT NULL, sort INTEGER NOT NULL DEFAULT 0, data TEXT NOT NULL
            )""",
            "CREATE INDEX IF NOT EXISTS items_kind ON items(kind, sort)",
            "CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)",
            "CREATE TABLE IF NOT EXISTS page_views (path TEXT PRIMARY KEY, count INTEGER NOT NULL DEFAULT 0)",
            "CREATE TABLE IF NOT EXISTS rate (key TEXT PRIMARY KEY, count INTEGER NOT NULL, reset_at BIGINT NOT NULL)",
            "CREATE TABLE IF NOT EXISTS files (name TEXT PRIMARY KEY, mime TEXT NOT NULL, data BYTEA NOT NULL, updated_at BIGINT NOT NULL)",
            "CREATE TABLE IF NOT EXISTS cache (key TEXT PRIMARY KEY, value TEXT NOT NULL, expires_at BIGINT NOT NULL)",
            """
            CREATE TABLE IF NOT EXISTS notes (
              id TEXT PRIMARY KEY, title TEXT NOT NULL, body TEXT NOT NULL DEFAULT '',
              tags TEXT NOT NULL DEFAULT '', pinned INTEGER NOT NULL DEFAULT 0,
              created_at BIGINT NOT NULL, updated_at BIGINT NOT NULL
            )""",
            "CREATE INDEX IF NOT EXISTS notes_order ON notes(pinned DESC, updated_at DESC)"
    );

    public record User(String id, String email, String name, String role) {}

    @Inject AgroalDataSource ds;
    @Inject ObjectMapper json;

    public Connection open() throws SQLException {
        return ds.getConnection();
    }

    void onStart(@Observes StartupEvent ev) {
        migrate();
    }

    public synchronized void migrate() {
        try (Connection c = ds.getConnection()) {
            c.setAutoCommit(false);
            try {
                try (Statement st = c.createStatement()) {
                    for (String sql : SCHEMA) st.execute(sql);
                }
                boolean seeded;
                try (PreparedStatement ps = c.prepareStatement("SELECT 1 FROM settings WHERE key = 'seeded'");
                     ResultSet rs = ps.executeQuery()) {
                    seeded = rs.next();
                }
                if (!seeded) seed(c);
                try (PreparedStatement ps = c.prepareStatement("DELETE FROM items WHERE kind = 'beyond'")) {
                    ps.executeUpdate();
                }
                try (PreparedStatement ps = c.prepareStatement(
                        "INSERT INTO settings (key, value) VALUES ('schema_version', ?) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value")) {
                    ps.setString(1, SCHEMA_VERSION);
                    ps.executeUpdate();
                }
                c.commit();
            } catch (Exception e) {
                c.rollback();
                throw e;
            }
        } catch (Exception e) {
            throw new IllegalStateException("Database migration failed", e);
        }
    }

    private void seed(Connection c) throws Exception {
        long now = System.currentTimeMillis();
        try (InputStream in = Thread.currentThread().getContextClassLoader().getResourceAsStream("seed.json")) {
            if (in == null) throw new IllegalStateException("Missing seed.json resource");
            JsonNode root = json.readTree(in);
            try (PreparedStatement ps = c.prepareStatement("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO NOTHING")) {
                Iterator<Map.Entry<String, JsonNode>> it = root.get("settings").fields();
                while (it.hasNext()) {
                    var e = it.next();
                    ps.setString(1, e.getKey());
                    ps.setString(2, e.getValue().asText());
                    ps.addBatch();
                }
                ps.executeBatch();
            }
            try (PreparedStatement ps = c.prepareStatement("INSERT INTO items (id, kind, sort, data) VALUES (?, ?, ?, ?)")) {
                int i = 0;
                for (JsonNode item : root.get("items")) {
                    ps.setString(1, UUID.randomUUID().toString());
                    ps.setString(2, item.get("kind").asText());
                    ps.setInt(3, i++);
                    ps.setString(4, json.writeValueAsString(item.get("data")));
                    ps.addBatch();
                }
                ps.executeBatch();
            }
            try (PreparedStatement ps = c.prepareStatement(
                    """
                    INSERT INTO posts (id, slug, title, title_de, summary, summary_de, body, body_de, tags, status, published_at, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'published', ?, ?) ON CONFLICT (slug) DO NOTHING""")) {
                for (JsonNode p : root.get("posts")) {
                    ps.setString(1, UUID.randomUUID().toString());
                    ps.setString(2, p.get("slug").asText());
                    ps.setString(3, p.get("title").asText());
                    ps.setString(4, p.path("title_de").asText(null));
                    ps.setString(5, p.path("summary").asText(null));
                    ps.setString(6, p.path("summary_de").asText(null));
                    ps.setString(7, p.get("body").asText());
                    ps.setString(8, p.path("body_de").asText(null));
                    ps.setString(9, p.path("tags").asText(""));
                    ps.setLong(10, now);
                    ps.setLong(11, now);
                    ps.addBatch();
                }
                ps.executeBatch();
            }
            try (PreparedStatement ps = c.prepareStatement("INSERT INTO settings (key, value) VALUES ('seeded', '1') ON CONFLICT (key) DO NOTHING")) {
                ps.executeUpdate();
            }
        }
    }

    public User loadUserBySession(String token) {
        if (token == null || token.isBlank()) return null;
        long now = System.currentTimeMillis();
        try (Connection c = ds.getConnection();
             PreparedStatement ps = c.prepareStatement(
                     """
                     SELECT u.id, u.email, u.name, u.role, u.last_seen
                     FROM sessions s JOIN users u ON u.id = s.user_id
                     WHERE s.id = ? AND s.expires_at > ?""")) {
            ps.setString(1, Auth.sha256(token));
            ps.setLong(2, now);
            try (ResultSet rs = ps.executeQuery()) {
                if (!rs.next()) return null;
                User u = new User(rs.getString("id"), rs.getString("email"), rs.getString("name"), rs.getString("role"));
                long lastSeen = rs.getLong("last_seen");
                if (rs.wasNull() || now - lastSeen > 3_600_000L) {
                    try (PreparedStatement up = c.prepareStatement("UPDATE users SET last_seen = ? WHERE id = ?")) {
                        up.setLong(1, now);
                        up.setString(2, u.id());
                        up.executeUpdate();
                    }
                }
                return u;
            }
        } catch (SQLException e) {
            return null;
        }
    }

    @Scheduled(cron = "0 23 4 * * ?")
    void housekeeping() {
        long t = System.currentTimeMillis();
        try (Connection c = ds.getConnection()) {
            try (PreparedStatement ps = c.prepareStatement("DELETE FROM sessions WHERE expires_at < ?")) {
                ps.setLong(1, t);
                ps.executeUpdate();
            }
            try (PreparedStatement ps = c.prepareStatement("DELETE FROM rate WHERE reset_at < ?")) {
                ps.setLong(1, t);
                ps.executeUpdate();
            }
            try (PreparedStatement ps = c.prepareStatement("DELETE FROM cache WHERE expires_at < ?")) {
                ps.setLong(1, t - 7L * 86_400_000L);
                ps.executeUpdate();
            }
        } catch (SQLException ignored) {}
    }
}
