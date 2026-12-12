package dev.tehcman;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.DELETE;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.PUT;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.QueryParam;
import jakarta.ws.rs.container.ContainerRequestContext;
import jakarta.ws.rs.container.ContainerRequestFilter;
import jakarta.ws.rs.container.ContainerResponseContext;
import jakarta.ws.rs.container.ContainerResponseFilter;
import jakarta.ws.rs.core.Context;
import jakarta.ws.rs.core.Cookie;
import jakarta.ws.rs.core.HttpHeaders;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import jakarta.ws.rs.core.UriInfo;
import jakarta.ws.rs.ext.Provider;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.commonmark.Extension;
import org.commonmark.ext.autolink.AutolinkExtension;
import org.commonmark.ext.gfm.strikethrough.StrikethroughExtension;
import org.commonmark.ext.gfm.tables.TablesExtension;
import org.commonmark.parser.Parser;
import org.commonmark.renderer.html.HtmlRenderer;

import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Types;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import static dev.tehcman.ApiException.fail;

/**
 * Full Quarkus + PostgreSQL twin of the Cloudflare Worker API ({@code api/src/index.ts}).
 * Shares the exact same REST contract and passes the same contract test suite.
 */
@Path("/api")
@ApplicationScoped
@Produces(MediaType.APPLICATION_JSON)
public class ApiResource {
    private static final int SESSION_DAYS = 30;
    private static final Set<String> PRIVATE_SETTINGS = Set.of("schema_version", "seeded");
    private static final Set<String> KINDS = Set.of("experience", "education", "project", "skill", "language", "cert", "photo");
    private static final Pattern EMAIL = Pattern.compile("^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$");
    private static final Pattern SLUG = Pattern.compile("^[a-z0-9]+(-[a-z0-9]+)*$");
    private static final Pattern POST_THREAD = Pattern.compile("^post:([a-z0-9-]{1,80})$");
    private static final Pattern SETTING_KEY = Pattern.compile("^[a-z0-9_]{1,40}$");
    private static final String COMMENT_SELECT =
            "SELECT c.*, u.name AS user_name, u.role AS user_role FROM comments c LEFT JOIN users u ON u.id = c.user_id";
    private static final HttpClient HTTP = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build();

    @Inject Db db;
    @Inject ObjectMapper json;
    @Inject LobbySocket.LobbyState lobby;

    @ConfigProperty(name = "app.admin-emails", defaultValue = "")
    String adminEmailsRaw;

    @ConfigProperty(name = "app.admin-setup-code", defaultValue = "")
    String adminSetupCode;

    // ---------- CSRF origin guard + default headers ----------
    @Provider
    public static class SecurityFilter implements ContainerRequestFilter, ContainerResponseFilter {
        @ConfigProperty(name = "app.allowed-origins", defaultValue = "")
        String allowedOrigins;

        @Override
        public void filter(ContainerRequestContext ctx) {
            String m = ctx.getMethod();
            if ("GET".equals(m) || "HEAD".equals(m) || "OPTIONS".equals(m)) return;
            String origin = ctx.getHeaderString("Origin");
            String self = originOf(ctx.getHeaders(), ctx.getUriInfo());
            boolean allowed = origin != null && (origin.equals(self) ||
                    Arrays.stream(allowedOrigins.split(",")).map(String::trim).anyMatch(origin::equals));
            if (!allowed) throw new ApiException(403, "bad_origin", "Cross-site request blocked.");
        }

        @Override
        public void filter(ContainerRequestContext req, ContainerResponseContext res) {
            if (res.getHeaders().getFirst("Cache-Control") == null) res.getHeaders().putSingle("Cache-Control", "no-store");
            res.getHeaders().putSingle("X-Content-Type-Options", "nosniff");
        }
    }

    private static String originOf(Map<String, List<String>> hdrs, UriInfo uri) {
        String proto = firstHeader(hdrs, "X-Forwarded-Proto");
        URI base = uri.getRequestUri();
        if (proto == null || proto.isBlank()) proto = base.getScheme();
        String host = firstHeader(hdrs, "Host");
        if (host != null && !host.isBlank()) return proto + "://" + host;
        int port = base.getPort();
        boolean def = ("http".equals(proto) && port == 80) || ("https".equals(proto) && port == 443) || port < 0;
        return proto + "://" + base.getHost() + (def ? "" : ":" + port);
    }

    private static String firstHeader(Map<String, List<String>> hdrs, String name) {
        for (var e : hdrs.entrySet()) {
            if (e.getKey() != null && e.getKey().equalsIgnoreCase(name) && e.getValue() != null && !e.getValue().isEmpty()) {
                return e.getValue().get(0);
            }
        }
        return null;
    }

    // ---------- helpers ----------
    private static long now() { return System.currentTimeMillis(); }
    private static String uid() { return UUID.randomUUID().toString(); }

    private Db.User currentUser(HttpHeaders h) {
        Cookie c = h.getCookies().get("sid");
        return c == null ? null : db.loadUserBySession(c.getValue());
    }

    private Db.User requireUser(HttpHeaders h) {
        Db.User u = currentUser(h);
        if (u == null) throw fail(401, "login_required", "Log in first.");
        return u;
    }

    private Db.User requireAdmin(HttpHeaders h) {
        Db.User u = currentUser(h);
        if (u == null || !"admin".equals(u.role())) throw fail(403, "admin_only", "Admins only.");
        return u;
    }

    private static String clientIp(HttpHeaders h) {
        String cf = h.getHeaderString("CF-Connecting-IP");
        if (cf != null && !cf.isBlank()) return cf.trim();
        String xff = h.getHeaderString("X-Forwarded-For");
        if (xff != null && !xff.isBlank()) return xff.split(",")[0].trim();
        return "local";
    }

    private void rateLimit(Connection c, HttpHeaders h, String key, int limit, long windowMs) throws SQLException {
        String k = key + ":" + Auth.sha256(clientIp(h));
        long t = now();
        try (PreparedStatement ps = c.prepareStatement(
                """
                INSERT INTO rate (key, count, reset_at) VALUES (?, 1, ?)
                ON CONFLICT (key) DO UPDATE SET
                  count = CASE WHEN rate.reset_at < ? THEN 1 ELSE rate.count + 1 END,
                  reset_at = CASE WHEN rate.reset_at < ? THEN EXCLUDED.reset_at ELSE rate.reset_at END
                RETURNING count""")) {
            ps.setString(1, k);
            ps.setLong(2, t + windowMs);
            ps.setLong(3, t);
            ps.setLong(4, t);
            try (ResultSet rs = ps.executeQuery()) {
                if (rs.next() && rs.getInt(1) > limit) throw fail(429, "rate_limited", "Too many requests. Try again later.");
            }
        }
    }

    private JsonNode parseBody(String raw) {
        if (raw == null || raw.isBlank()) throw fail(400, "bad_json", "Expected a JSON body.");
        try {
            JsonNode n = json.readTree(raw);
            if (n == null || !n.isObject()) throw fail(400, "bad_json", "Expected a JSON body.");
            return n;
        } catch (ApiException e) {
            throw e;
        } catch (Exception e) {
            throw fail(400, "bad_json", "Expected a JSON body.");
        }
    }

    private static String str(JsonNode b, String prop, int min, int max, String field) {
        JsonNode n = b.get(prop);
        String s = (n != null && n.isTextual()) ? n.asText().trim() : "";
        if (s.length() < min) throw fail(400, "invalid", field + " is too short.");
        if (s.length() > max) throw fail(400, "invalid", field + " is too long.");
        return s;
    }

    private static String optStr(JsonNode b, String prop, int max) {
        JsonNode n = b.get(prop);
        if (n == null || !n.isTextual()) return null;
        String s = n.asText().trim();
        return s.length() > max ? s.substring(0, max) : s;
    }

    private static String sessionCookieHeader(String token, boolean secure, int maxAge) {
        StringBuilder sb = new StringBuilder("sid=").append(token)
                .append("; Path=/; HttpOnly; SameSite=Lax; Max-Age=").append(maxAge);
        if (secure) sb.append("; Secure");
        return sb.toString();
    }

    private static boolean isHttps(HttpHeaders h, UriInfo u) {
        String p = h.getHeaderString("X-Forwarded-Proto");
        return "https".equalsIgnoreCase(p) || "https".equalsIgnoreCase(u.getRequestUri().getScheme());
    }

    private String startSession(Connection c, String userId, HttpHeaders h, UriInfo u) throws SQLException {
        String token = Auth.newToken();
        try (PreparedStatement ps = c.prepareStatement("INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)")) {
            ps.setString(1, Auth.sha256(token));
            ps.setString(2, userId);
            ps.setLong(3, now() + SESSION_DAYS * 86_400_000L);
            ps.executeUpdate();
        }
        return sessionCookieHeader(token, isHttps(h, u), SESSION_DAYS * 86400);
    }

    private boolean isAdminEmail(String email) {
        return Arrays.stream(adminEmailsRaw.split(","))
                .map(s -> s.trim().toLowerCase())
                .filter(s -> !s.isEmpty())
                .anyMatch(email::equals);
    }

    private static Map<String, Object> userMap(String id, String email, String name, String role) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("id", id);
        m.put("email", email);
        m.put("name", name);
        m.put("role", role);
        return m;
    }

    private static int countQuery(Connection c, String sql, Object... args) throws SQLException {
        try (PreparedStatement ps = c.prepareStatement(sql)) {
            for (int i = 0; i < args.length; i++) ps.setObject(i + 1, args[i]);
            try (ResultSet rs = ps.executeQuery()) {
                return rs.next() ? rs.getInt(1) : 0;
            }
        }
    }

    private static Long nullableLong(ResultSet rs, String col) throws SQLException {
        long v = rs.getLong(col);
        return rs.wasNull() ? null : v;
    }

    // ---------- health ----------
    @GET @Path("/health")
    public Map<String, Object> health() {
        return Map.of("ok", true, "at", Instant.now().toString());
    }

    // ---------- auth ----------
    @POST @Path("/auth/register")
    public Response register(String raw, @Context HttpHeaders h, @Context UriInfo u) throws SQLException {
        JsonNode b = parseBody(raw);
        try (Connection c = db.open()) {
            rateLimit(c, h, "register", 5, 3_600_000L);
            String name = str(b, "name", 2, 40, "Name");
            String email = str(b, "email", 3, 120, "Email").toLowerCase();
            if (!EMAIL.matcher(email).matches()) throw fail(400, "invalid", "Email looks wrong.");
            String password = str(b, "password", 8, 200, "Password");
            String role = "user";
            if (isAdminEmail(email)) {
                String provided = b.hasNonNull("setupCode") ? b.get("setupCode").asText() : "";
                if (adminSetupCode.isEmpty() || !Auth.safeEqual(provided, adminSetupCode)) {
                    throw fail(403, "reserved", "This email is reserved.");
                }
                role = "admin";
            }
            if (countQuery(c, "SELECT COUNT(*) FROM users WHERE email = ?", email) > 0) {
                throw fail(409, "email_taken", "An account with this email exists. Log in instead.");
            }
            String id = uid();
            try (PreparedStatement ps = c.prepareStatement(
                    "INSERT INTO users (id, email, name, pw, role, created_at) VALUES (?, ?, ?, ?, ?, ?)")) {
                ps.setString(1, id);
                ps.setString(2, email);
                ps.setString(3, name);
                ps.setString(4, Auth.hashPassword(password));
                ps.setString(5, role);
                ps.setLong(6, now());
                ps.executeUpdate();
            } catch (SQLException e) {
                if ("23505".equals(e.getSQLState())) throw fail(409, "email_taken", "An account with this email exists. Log in instead.");
                throw e;
            }
            String cookie = startSession(c, id, h, u);
            return Response.status(201)
                    .header("Set-Cookie", cookie)
                    .entity(Map.of("user", userMap(id, email, name, role)))
                    .build();
        }
    }

    @POST @Path("/auth/login")
    public Response login(String raw, @Context HttpHeaders h, @Context UriInfo u) throws SQLException {
        JsonNode b = parseBody(raw);
        String email = str(b, "email", 3, 120, "Email").toLowerCase();
        String password = b.hasNonNull("password") ? b.get("password").asText() : "";
        try (Connection c = db.open()) {
            rateLimit(c, h, "login:" + email, 10, 900_000L);
            String id = null, name = null, role = null, pw = null;
            try (PreparedStatement ps = c.prepareStatement("SELECT id, name, role, pw FROM users WHERE email = ?")) {
                ps.setString(1, email);
                try (ResultSet rs = ps.executeQuery()) {
                    if (rs.next()) {
                        id = rs.getString("id");
                        name = rs.getString("name");
                        role = rs.getString("role");
                        pw = rs.getString("pw");
                    }
                }
            }
            boolean ok;
            if (pw != null) {
                ok = Auth.verifyPassword(password, pw);
            } else {
                Auth.hashPassword("x");
                ok = false;
            }
            if (id == null || !ok) throw fail(401, "bad_credentials", "Wrong email or password.");
            String cookie = startSession(c, id, h, u);
            return Response.ok(Map.of("user", userMap(id, email, name, role)))
                    .header("Set-Cookie", cookie)
                    .build();
        }
    }

    @POST @Path("/auth/logout")
    public Response logout(@Context HttpHeaders h, @Context UriInfo u) throws SQLException {
        Cookie sid = h.getCookies().get("sid");
        if (sid != null && !sid.getValue().isBlank()) {
            try (Connection c = db.open();
                 PreparedStatement ps = c.prepareStatement("DELETE FROM sessions WHERE id = ?")) {
                ps.setString(1, Auth.sha256(sid.getValue()));
                ps.executeUpdate();
            }
        }
        return Response.ok(Map.of("ok", true))
                .header("Set-Cookie", sessionCookieHeader("", isHttps(h, u), 0))
                .build();
    }

    @GET @Path("/auth/me")
    public Map<String, Object> me(@Context HttpHeaders h) throws SQLException {
        Db.User user = currentUser(h);
        Map<String, Object> out = new LinkedHashMap<>();
        if (user == null) {
            out.put("user", null);
            return out;
        }
        out.put("user", userMap(user.id(), user.email(), user.name(), user.role()));
        try (Connection c = db.open()) {
            Map<String, Integer> badges = new LinkedHashMap<>();
            if ("admin".equals(user.role())) {
                badges.put("messages", countQuery(c, "SELECT COUNT(*) FROM messages WHERE from_admin = 0 AND read_at IS NULL"));
                badges.put("pending", countQuery(c, "SELECT COUNT(*) FROM comments WHERE status = 'pending'"));
                badges.put("contacts", countQuery(c, "SELECT COUNT(*) FROM contacts WHERE handled = 0"));
            } else {
                badges.put("messages", countQuery(c, "SELECT COUNT(*) FROM messages WHERE user_id = ? AND from_admin = 1 AND read_at IS NULL", user.id()));
            }
            out.put("badges", badges);
        }
        return out;
    }

    // ---------- account ----------
    @PUT @Path("/account")
    public Map<String, Object> rename(String raw, @Context HttpHeaders h) throws SQLException {
        Db.User me = requireUser(h);
        String name = str(parseBody(raw), "name", 2, 40, "Name");
        try (Connection c = db.open();
             PreparedStatement ps = c.prepareStatement("UPDATE users SET name = ? WHERE id = ?")) {
            ps.setString(1, name);
            ps.setString(2, me.id());
            ps.executeUpdate();
        }
        return Map.of("user", userMap(me.id(), me.email(), name, me.role()));
    }

    @PUT @Path("/account/password")
    public Response changePassword(String raw, @Context HttpHeaders h, @Context UriInfo u) throws SQLException {
        Db.User me = requireUser(h);
        JsonNode b = parseBody(raw);
        try (Connection c = db.open()) {
            rateLimit(c, h, "pw", 10, 3_600_000L);
            String pw = null;
            try (PreparedStatement ps = c.prepareStatement("SELECT pw FROM users WHERE id = ?")) {
                ps.setString(1, me.id());
                try (ResultSet rs = ps.executeQuery()) { if (rs.next()) pw = rs.getString(1); }
            }
            String cur = b.hasNonNull("current") ? b.get("current").asText() : "";
            if (pw == null || !Auth.verifyPassword(cur, pw)) throw fail(401, "bad_credentials", "Current password is wrong.");
            String next = str(b, "next", 8, 200, "New password");
            c.setAutoCommit(false);
            try {
                try (PreparedStatement ps = c.prepareStatement("UPDATE users SET pw = ? WHERE id = ?")) {
                    ps.setString(1, Auth.hashPassword(next));
                    ps.setString(2, me.id());
                    ps.executeUpdate();
                }
                try (PreparedStatement ps = c.prepareStatement("DELETE FROM sessions WHERE user_id = ?")) {
                    ps.setString(1, me.id());
                    ps.executeUpdate();
                }
                String cookie = startSession(c, me.id(), h, u);
                c.commit();
                return Response.ok(Map.of("ok", true)).header("Set-Cookie", cookie).build();
            } catch (Exception e) {
                c.rollback();
                throw e;
            }
        }
    }

    @GET @Path("/account/export")
    public Response exportAccount(@Context HttpHeaders h) throws SQLException {
        Db.User me = requireUser(h);
        try (Connection c = db.open()) {
            Map<String, Object> user = new LinkedHashMap<>();
            try (PreparedStatement ps = c.prepareStatement("SELECT id, email, name, role, created_at FROM users WHERE id = ?")) {
                ps.setString(1, me.id());
                try (ResultSet rs = ps.executeQuery()) {
                    if (rs.next()) {
                        user.put("id", rs.getString("id"));
                        user.put("email", rs.getString("email"));
                        user.put("name", rs.getString("name"));
                        user.put("role", rs.getString("role"));
                        user.put("created_at", rs.getLong("created_at"));
                    }
                }
            }
            List<Map<String, Object>> comments = new ArrayList<>();
            try (PreparedStatement ps = c.prepareStatement("SELECT id, thread, body, status, created_at FROM comments WHERE user_id = ?")) {
                ps.setString(1, me.id());
                try (ResultSet rs = ps.executeQuery()) {
                    while (rs.next()) {
                        Map<String, Object> row = new LinkedHashMap<>();
                        row.put("id", rs.getString("id"));
                        row.put("thread", rs.getString("thread"));
                        row.put("body", rs.getString("body"));
                        row.put("status", rs.getString("status"));
                        row.put("created_at", rs.getLong("created_at"));
                        comments.add(row);
                    }
                }
            }
            List<Map<String, Object>> messages = new ArrayList<>();
            try (PreparedStatement ps = c.prepareStatement("SELECT id, from_admin, body, created_at FROM messages WHERE user_id = ?")) {
                ps.setString(1, me.id());
                try (ResultSet rs = ps.executeQuery()) {
                    while (rs.next()) {
                        Map<String, Object> row = new LinkedHashMap<>();
                        row.put("id", rs.getString("id"));
                        row.put("from_admin", rs.getInt("from_admin"));
                        row.put("body", rs.getString("body"));
                        row.put("created_at", rs.getLong("created_at"));
                        messages.add(row);
                    }
                }
            }
            Map<String, Object> payload = new LinkedHashMap<>();
            payload.put("exportedAt", Instant.now().toString());
            payload.put("user", user);
            payload.put("comments", comments);
            payload.put("messages", messages);
            return Response.ok(payload)
                    .header("Content-Disposition", "attachment; filename=\"tehcman-my-data.json\"")
                    .build();
        }
    }

    @DELETE @Path("/account")
    public Response deleteAccount(String raw, @Context HttpHeaders h, @Context UriInfo u) throws SQLException {
        Db.User me = requireUser(h);
        JsonNode b = parseBody(raw);
        try (Connection c = db.open()) {
            String pw = null;
            try (PreparedStatement ps = c.prepareStatement("SELECT pw FROM users WHERE id = ?")) {
                ps.setString(1, me.id());
                try (ResultSet rs = ps.executeQuery()) { if (rs.next()) pw = rs.getString(1); }
            }
            String given = b.hasNonNull("password") ? b.get("password").asText() : "";
            if (pw == null || !Auth.verifyPassword(given, pw)) throw fail(401, "bad_credentials", "Password is wrong.");
            if ("admin".equals(me.role())) throw fail(400, "admin_account", "The admin account cannot delete itself here.");
            deleteUserCascade(c, me.id(), false);
        }
        return Response.ok(Map.of("ok", true))
                .header("Set-Cookie", sessionCookieHeader("", isHttps(h, u), 0))
                .build();
    }

    private static void deleteUserCascade(Connection c, String id, boolean guardNonAdmin) throws SQLException {
        c.setAutoCommit(false);
        try {
            for (String tbl : List.of("comments", "messages", "sessions")) {
                try (PreparedStatement ps = c.prepareStatement("DELETE FROM " + tbl + " WHERE user_id = ?")) {
                    ps.setString(1, id);
                    ps.executeUpdate();
                }
            }
            String sql = guardNonAdmin ? "DELETE FROM users WHERE id = ? AND role != 'admin'" : "DELETE FROM users WHERE id = ?";
            try (PreparedStatement ps = c.prepareStatement(sql)) {
                ps.setString(1, id);
                ps.executeUpdate();
            }
            c.commit();
        } catch (Exception e) {
            c.rollback();
            throw e;
        } finally {
            c.setAutoCommit(true);
        }
    }

    // ---------- public content (CMS) ----------
    private static String weakEtag(String body) {
        int h1 = 0xdeadbeef;
        int h2 = 0x41c6ce57;
        for (int i = 0; i < body.length(); i++) {
            int ch = body.charAt(i);
            h1 = (h1 ^ ch) * 0x9e3779b1;
            h2 = (h2 ^ ch) * 0x5f356495;
        }
        h1 = (h1 ^ (h1 >>> 16)) * 0x85ebca6b ^ (h2 ^ (h2 >>> 13)) * 0xc2b2ae35;
        h2 = (h2 ^ (h2 >>> 16)) * 0x85ebca6b ^ (h1 ^ (h1 >>> 13)) * 0xc2b2ae35;
        return "W/\"" + Integer.toUnsignedString(h2, 36) + "-" + Integer.toUnsignedString(h1, 36) + "-" + Integer.toString(body.length(), 36) + "\"";
    }

    private static Response jsonWithEtag(HttpHeaders h, String payload, String cacheControl) {
        String etag = weakEtag(payload);
        String inm = h != null ? h.getHeaderString("If-None-Match") : null;
        if (inm != null && inm.equals(etag) && !cacheControl.contains("no-store")) {
            return Response.notModified(etag).header("Cache-Control", cacheControl).build();
        }
        return Response.ok(payload, MediaType.APPLICATION_JSON)
                .header("ETag", etag)
                .header("Cache-Control", cacheControl)
                .build();
    }

    @GET @Path("/content")
    public Response content(@Context HttpHeaders h) throws Exception {
        try (Connection c = db.open()) {
            Map<String, String> settings = new LinkedHashMap<>();
            try (PreparedStatement ps = c.prepareStatement("SELECT key, value FROM settings");
                 ResultSet rs = ps.executeQuery()) {
                while (rs.next()) {
                    String k = rs.getString("key");
                    if (!PRIVATE_SETTINGS.contains(k)) settings.put(k, rs.getString("value"));
                }
            }
            List<Map<String, Object>> items = new ArrayList<>();
            try (PreparedStatement ps = c.prepareStatement("SELECT id, kind, sort, data FROM items WHERE kind != 'beyond' ORDER BY kind, sort");
                 ResultSet rs = ps.executeQuery()) {
                while (rs.next()) {
                    Map<String, Object> row = new LinkedHashMap<>();
                    row.put("id", rs.getString("id"));
                    row.put("kind", rs.getString("kind"));
                    row.put("sort", rs.getInt("sort"));
                    row.put("data", json.readTree(rs.getString("data")));
                    items.add(row);
                }
            }
            boolean hasCv = countQuery(c, "SELECT COUNT(*) FROM files WHERE name = 'cv'") > 0;
            Map<String, Object> body = new LinkedHashMap<>();
            body.put("settings", settings);
            body.put("items", items);
            body.put("hasCv", hasCv);
            boolean hasSid = h != null && h.getCookies().get("sid") != null;
            return jsonWithEtag(h, json.writeValueAsString(body), hasSid ? "no-store" : "public, max-age=0, must-revalidate");
        }
    }

    @GET @Path("/cv")
    @Produces("application/pdf")
    public Response getCv() throws SQLException {
        try (Connection c = db.open();
             PreparedStatement ps = c.prepareStatement("SELECT mime, data FROM files WHERE name = 'cv'");
             ResultSet rs = ps.executeQuery()) {
            if (!rs.next()) throw fail(404, "not_found", "No CV uploaded.");
            return Response.ok(rs.getBytes("data"), rs.getString("mime"))
                    .header("Content-Disposition", "inline; filename=\"Max-CV.pdf\"")
                    .header("Cache-Control", "public, max-age=300")
                    .build();
        }
    }

    /** Gallery image; URLs carry ?v=<upload time>, so versioned URLs can be cached forever. */
    @GET @Path("/photos/{id}")
    @Produces(MediaType.WILDCARD)
    public Response getPhoto(@PathParam("id") String id, @QueryParam("s") String size, @QueryParam("v") String v) throws SQLException {
        try (Connection c = db.open();
             PreparedStatement ps = c.prepareStatement("SELECT mime, data FROM files WHERE name = ?")) {
            ps.setString(1, photoFile(id, "t".equals(size)));
            try (ResultSet rs = ps.executeQuery()) {
                if (!rs.next()) throw fail(404, "not_found", "No such photo.");
                return Response.ok(rs.getBytes("data"), rs.getString("mime"))
                        .header("Cache-Control", v != null && !v.isEmpty() ? "public, max-age=31536000, immutable" : "public, max-age=300")
                        .build();
            }
        }
    }

    @GET @Path("/github")
    public Response github(@Context HttpHeaders h) throws Exception {
        try (Connection c = db.open()) {
            String user = null;
            String cachedVal = null;
            long cachedExp = 0;
            try (PreparedStatement ps = c.prepareStatement(
                    "SELECT s.value AS gh_user, ca.value AS cached, ca.expires_at FROM settings s LEFT JOIN cache ca ON ca.key = 'gh:' || s.value WHERE s.key = 'github_user'");
                 ResultSet rs = ps.executeQuery()) {
                if (rs.next()) {
                    user = rs.getString("gh_user");
                    cachedVal = rs.getString("cached");
                    cachedExp = rs.getLong("expires_at");
                }
            }
            if (user == null || user.isBlank()) return Response.ok(Map.of("repos", List.of())).build();
            String key = "gh:" + user;
            if (cachedVal != null && cachedExp > now()) {
                return jsonWithEtag(h, cachedVal, "public, max-age=300, stale-while-revalidate=3600");
            }
            try {
                HttpRequest req = HttpRequest.newBuilder()
                        .uri(URI.create("https://api.github.com/users/" + URLEncoder.encode(user, StandardCharsets.UTF_8) + "/repos?sort=pushed&per_page=30"))
                        .header("User-Agent", "tehcman-site")
                        .header("Accept", "application/vnd.github+json")
                        .timeout(Duration.ofSeconds(6))
                        .GET().build();
                HttpResponse<String> res = HTTP.send(req, HttpResponse.BodyHandlers.ofString());
                if (res.statusCode() != 200) throw new IllegalStateException("GitHub " + res.statusCode());
                List<Map<String, Object>> repos = new ArrayList<>();
                for (JsonNode x : json.readTree(res.body())) {
                    if (x.path("fork").asBoolean() || x.path("archived").asBoolean()) continue;
                    Map<String, Object> r = new LinkedHashMap<>();
                    r.put("name", x.path("name").asText());
                    r.put("description", x.hasNonNull("description") ? x.get("description").asText() : null);
                    r.put("url", x.path("html_url").asText());
                    r.put("stars", x.path("stargazers_count").asInt());
                    r.put("language", x.hasNonNull("language") ? x.get("language").asText() : null);
                    r.put("pushedAt", x.path("pushed_at").asText());
                    repos.add(r);
                    if (repos.size() >= 8) break;
                }
                String value = json.writeValueAsString(Map.of("repos", repos, "fetchedAt", Instant.now().toString()));
                try (PreparedStatement ps = c.prepareStatement(
                        "INSERT INTO cache (key, value, expires_at) VALUES (?, ?, ?) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, expires_at = EXCLUDED.expires_at")) {
                    ps.setString(1, key);
                    ps.setString(2, value);
                    ps.setLong(3, now() + 6L * 3_600_000L);
                    ps.executeUpdate();
                }
                return jsonWithEtag(h, value, "public, max-age=300, stale-while-revalidate=3600");
            } catch (Exception e) {
                if (cachedVal != null) return jsonWithEtag(h, cachedVal, "public, max-age=60");
                return Response.ok(Map.of("repos", List.of(), "error", "github_unavailable")).build();
            }
        }
    }

    // ---------- RSS ----------
    private static String xmlEsc(String s) {
        if (s == null) return "";
        return s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace("\"", "&quot;").replace("'", "&apos;");
    }

    private static final List<Extension> MD_EXT =
            List.of(TablesExtension.create(), StrikethroughExtension.create(), AutolinkExtension.create());
    private static final Parser MD_PARSER = Parser.builder().extensions(MD_EXT).build();
    private static final HtmlRenderer MD_HTML = HtmlRenderer.builder().extensions(MD_EXT).build();

    /** Wrap in CDATA; a literal "]]>" inside is split across two sections. */
    private static String cdata(String s) {
        return "<![CDATA[" + s.replace("]]>", "]]]]><![CDATA[>") + "]]>";
    }

    /** Feed readers and importers have no base URL, so root-relative links/images must become absolute. */
    private static String absolutize(String html, String origin) {
        return html.replaceAll("(\\s(?:href|src))=([\"'])/(?!/)", "$1=$2" + java.util.regex.Matcher.quoteReplacement(origin) + "/");
    }

    /** German text when requested and present, otherwise English; never null. */
    private static String pick(boolean de, String en, String deText) {
        if (de && deText != null && !deText.isBlank()) return deText;
        return en != null ? en : "";
    }

    private static String rfc1123(long ms) {
        return DateTimeFormatter.RFC_1123_DATE_TIME.format(Instant.ofEpochMilli(ms).atOffset(ZoneOffset.UTC));
    }

    // Full-content RSS 2.0 feed for readers and importers (dev.to, Medium, Substack, WordPress, Feedly, ...).
    // ?lang=de serves the German version of each post, falling back to English where no translation exists.
    @GET @Path("/rss.xml")
    @Produces("application/rss+xml; charset=utf-8")
    public Response rss(@Context HttpHeaders h, @Context UriInfo u, @QueryParam("lang") String lang) throws SQLException {
        String origin = originOf(h.getRequestHeaders(), u);
        boolean de = "de".equals(lang);
        try (Connection c = db.open()) {
            Map<String, String> s = new java.util.HashMap<>();
            try (PreparedStatement ps = c.prepareStatement("SELECT key, value FROM settings WHERE key IN ('name', 'tagline', 'tagline_de')");
                 ResultSet rs = ps.executeQuery()) {
                while (rs.next()) s.put(rs.getString(1), rs.getString(2));
            }
            String siteName = s.getOrDefault("name", "");
            if (siteName.isBlank()) siteName = "Max";
            String tagline = pick(de, s.get("tagline"), s.get("tagline_de"));
            if (tagline.isBlank()) tagline = "Notes on building software.";
            String channelTitle = siteName + " — " + (de ? "Blog" : "Writing");
            StringBuilder items = new StringBuilder();
            long lastBuild = 0;
            try (PreparedStatement ps = c.prepareStatement(
                    "SELECT slug, title, title_de, summary, summary_de, body, body_de, tags, published_at, updated_at "
                            + "FROM posts WHERE status = 'published' ORDER BY published_at DESC LIMIT 30");
                 ResultSet rs = ps.executeQuery()) {
                while (rs.next()) {
                    String link = xmlEsc(origin + "/blog/" + rs.getString("slug"));
                    Long pub = nullableLong(rs, "published_at");
                    long updated = rs.getLong("updated_at");
                    lastBuild = Math.max(lastBuild, Math.max(updated, pub != null ? pub : 0));
                    String body = pick(de, rs.getString("body"), rs.getString("body_de"));
                    String html = absolutize(MD_HTML.render(MD_PARSER.parse(body)), origin);
                    items.append("    <item>\n")
                            .append("      <title>").append(xmlEsc(pick(de, rs.getString("title"), rs.getString("title_de")))).append("</title>\n")
                            .append("      <link>").append(link).append("</link>\n")
                            .append("      <guid isPermaLink=\"true\">").append(link).append("</guid>\n")
                            .append("      <pubDate>").append(rfc1123(pub != null ? pub : updated)).append("</pubDate>\n")
                            .append("      <dc:creator>").append(xmlEsc(siteName)).append("</dc:creator>\n");
                    String rawTags = rs.getString("tags");
                    if (rawTags != null) {
                        for (String t : rawTags.split(",")) {
                            if (!t.isBlank()) items.append("      <category>").append(xmlEsc(t.trim())).append("</category>\n");
                        }
                    }
                    items.append("      <description>").append(xmlEsc(pick(de, rs.getString("summary"), rs.getString("summary_de")))).append("</description>\n")
                            .append("      <content:encoded>").append(cdata(html)).append("</content:encoded>\n")
                            .append("    </item>\n");
                }
            }
            if (lastBuild == 0) lastBuild = System.currentTimeMillis();
            String self = origin + "/rss.xml" + (de ? "?lang=de" : "");
            String xml = "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n"
                    + "<rss version=\"2.0\" xmlns:atom=\"http://www.w3.org/2005/Atom\" xmlns:content=\"http://purl.org/rss/1.0/modules/content/\" xmlns:dc=\"http://purl.org/dc/elements/1.1/\">\n"
                    + "  <channel>\n"
                    + "    <title>" + xmlEsc(channelTitle) + "</title>\n"
                    + "    <link>" + xmlEsc(origin + "/blog") + "</link>\n"
                    + "    <atom:link href=\"" + xmlEsc(self) + "\" rel=\"self\" type=\"application/rss+xml\" />\n"
                    + "    <description>" + xmlEsc(tagline) + "</description>\n"
                    + "    <language>" + (de ? "de" : "en") + "</language>\n"
                    + "    <lastBuildDate>" + rfc1123(lastBuild) + "</lastBuildDate>\n"
                    + "    <generator>tehcman</generator>\n"
                    + items
                    + "  </channel>\n"
                    + "</rss>\n";
            return Response.ok(xml, "application/rss+xml; charset=utf-8")
                    .header("Cache-Control", "public, max-age=300")
                    .build();
        }
    }

    // ---------- posts ----------
    private static Map<String, Object> postOut(ResultSet rs, boolean full, boolean withCommentCount) throws SQLException {
        String rawTags = rs.getString("tags");
        List<String> tags = rawTags == null || rawTags.isBlank()
                ? List.of()
                : Arrays.stream(rawTags.split(",")).map(String::trim).filter(s -> !s.isEmpty()).toList();
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("id", rs.getString("id"));
        m.put("slug", rs.getString("slug"));
        m.put("title", rs.getString("title"));
        m.put("title_de", rs.getString("title_de"));
        m.put("summary", rs.getString("summary"));
        m.put("summary_de", rs.getString("summary_de"));
        m.put("tags", tags);
        m.put("status", rs.getString("status"));
        m.put("publishedAt", nullableLong(rs, "published_at"));
        m.put("updatedAt", rs.getLong("updated_at"));
        m.put("views", rs.getInt("views"));
        if (full) {
            m.put("body", rs.getString("body"));
            m.put("body_de", rs.getString("body_de"));
        }
        if (withCommentCount) m.put("comments", rs.getInt("comments"));
        return m;
    }

    @GET @Path("/posts")
    public Map<String, Object> posts() throws SQLException {
        List<Map<String, Object>> list = new ArrayList<>();
        try (Connection c = db.open();
             PreparedStatement ps = c.prepareStatement(
                     """
                     SELECT p.*, (SELECT COUNT(*) FROM comments cm WHERE cm.thread = 'post:' || p.slug AND cm.status = 'approved') AS comments
                     FROM posts p WHERE status = 'published' ORDER BY published_at DESC""");
             ResultSet rs = ps.executeQuery()) {
            while (rs.next()) list.add(postOut(rs, false, true));
        }
        return Map.of("posts", list);
    }

    @GET @Path("/posts/{slug}")
    public Map<String, Object> postBySlug(@PathParam("slug") String slug, @Context HttpHeaders h) throws SQLException {
        Db.User me = currentUser(h);
        try (Connection c = db.open();
             PreparedStatement ps = c.prepareStatement("SELECT * FROM posts WHERE slug = ?")) {
            ps.setString(1, slug);
            try (ResultSet rs = ps.executeQuery()) {
                if (!rs.next()) throw fail(404, "not_found", "Post not found.");
                if (!"published".equals(rs.getString("status")) && (me == null || !"admin".equals(me.role()))) {
                    throw fail(404, "not_found", "Post not found.");
                }
                return Map.of("post", postOut(rs, true, false));
            }
        }
    }

    @POST @Path("/posts/{slug}/view")
    public Map<String, Object> viewPost(@PathParam("slug") String slug, @Context HttpHeaders h) throws SQLException {
        String k = "view:" + slug + ":" + Auth.sha256(clientIp(h));
        long t = now();
        try (Connection c = db.open()) {
            boolean seen = countQuery(c, "SELECT COUNT(*) FROM rate WHERE key = ? AND reset_at > ?", k, t) > 0;
            if (!seen) {
                try (PreparedStatement up = c.prepareStatement("UPDATE posts SET views = views + 1 WHERE slug = ? AND status = 'published'")) {
                    up.setString(1, slug);
                    up.executeUpdate();
                }
                try (PreparedStatement rt = c.prepareStatement(
                        "INSERT INTO rate (key, count, reset_at) VALUES (?, 1, ?) ON CONFLICT (key) DO UPDATE SET reset_at = EXCLUDED.reset_at")) {
                    rt.setString(1, k);
                    rt.setLong(2, t + 6L * 3_600_000L);
                    rt.executeUpdate();
                }
            }
            int views = 0;
            try (PreparedStatement ps = c.prepareStatement("SELECT views FROM posts WHERE slug = ?")) {
                ps.setString(1, slug);
                try (ResultSet rs = ps.executeQuery()) { if (rs.next()) views = rs.getInt(1); }
            }
            return Map.of("views", views);
        }
    }

    // ---------- comments ----------
    private static Map<String, Object> commentOut(ResultSet rs, Db.User me) throws SQLException {
        String userId = rs.getString("user_id");
        String userName = rs.getString("user_name");
        String guestName = rs.getString("guest_name");
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("id", rs.getString("id"));
        m.put("thread", rs.getString("thread"));
        m.put("parentId", rs.getString("parent_id"));
        m.put("name", userName != null ? userName : (guestName != null ? guestName : "Guest"));
        m.put("verified", userId != null);
        m.put("isAdmin", "admin".equals(rs.getString("user_role")));
        m.put("isMine", me != null && me.id().equals(userId));
        m.put("body", rs.getString("body"));
        m.put("status", rs.getString("status"));
        m.put("createdAt", rs.getLong("created_at"));
        return m;
    }

    private static void validThread(Connection c, String thread) throws SQLException {
        if ("home".equals(thread)) return;
        Matcher m = POST_THREAD.matcher(thread);
        if (!m.matches()) throw fail(400, "invalid", "Unknown thread.");
        if (countQuery(c, "SELECT COUNT(*) FROM posts WHERE slug = ? AND status = 'published'", m.group(1)) == 0) {
            throw fail(404, "not_found", "Post not found.");
        }
    }

    @GET @Path("/comments")
    public Map<String, Object> getComments(@QueryParam("thread") String thread, @Context HttpHeaders h) throws SQLException {
        Db.User me = currentUser(h);
        List<Map<String, Object>> list = new ArrayList<>();
        try (Connection c = db.open();
             PreparedStatement ps = c.prepareStatement(COMMENT_SELECT +
                     " WHERE c.thread = ? AND (c.status = 'approved' OR (c.user_id IS NOT NULL AND c.user_id = ?)) ORDER BY c.created_at ASC LIMIT 500")) {
            ps.setString(1, thread != null ? thread : "");
            ps.setString(2, me != null ? me.id() : "");
            try (ResultSet rs = ps.executeQuery()) {
                while (rs.next()) list.add(commentOut(rs, me));
            }
        }
        return Map.of("comments", list);
    }

    @POST @Path("/comments")
    public Response addComment(String raw, @Context HttpHeaders h) throws SQLException {
        JsonNode b = parseBody(raw);
        Db.User me = currentUser(h);
        if (b.hasNonNull("website") && !b.get("website").asText("").isEmpty()) {
            Map<String, Object> fake = new LinkedHashMap<>();
            fake.put("comment", null);
            fake.put("status", "pending");
            return Response.status(201).entity(fake).build();
        }
        try (Connection c = db.open()) {
            rateLimit(c, h, me != null ? "comment:" + me.id() : "comment", me != null ? 20 : 5, 600_000L);
            String thread = str(b, "thread", 1, 100, "Thread");
            validThread(c, thread);
            String text = str(b, "body", 1, 2000, "Comment");
            String parentId = null;
            if (b.hasNonNull("parentId") && !b.get("parentId").asText("").isEmpty()) {
                try (PreparedStatement ps = c.prepareStatement("SELECT id, parent_id FROM comments WHERE id = ? AND thread = ?")) {
                    ps.setString(1, b.get("parentId").asText());
                    ps.setString(2, thread);
                    try (ResultSet rs = ps.executeQuery()) {
                        if (!rs.next()) throw fail(400, "invalid", "Reply target not found.");
                        String grand = rs.getString("parent_id");
                        parentId = grand != null ? grand : rs.getString("id");
                    }
                }
            }
            String guestName = me != null ? null : str(b, "name", 2, 40, "Name");
            String status = me != null ? "approved" : "pending";
            String id = uid();
            try (PreparedStatement ps = c.prepareStatement(
                    "INSERT INTO comments (id, thread, parent_id, user_id, guest_name, body, status, created_at, ip_hash) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")) {
                ps.setString(1, id);
                ps.setString(2, thread);
                ps.setString(3, parentId);
                ps.setString(4, me != null ? me.id() : null);
                ps.setString(5, guestName);
                ps.setString(6, text);
                ps.setString(7, status);
                ps.setLong(8, now());
                ps.setString(9, Auth.sha256(clientIp(h)));
                ps.executeUpdate();
            }
            try (PreparedStatement ps = c.prepareStatement(COMMENT_SELECT + " WHERE c.id = ?")) {
                ps.setString(1, id);
                try (ResultSet rs = ps.executeQuery()) {
                    rs.next();
                    return Response.status(201).entity(Map.of("comment", commentOut(rs, me), "status", status)).build();
                }
            }
        }
    }

    @DELETE @Path("/comments/{id}")
    public Map<String, Object> deleteComment(@PathParam("id") String id, @Context HttpHeaders h) throws SQLException {
        Db.User me = requireUser(h);
        try (Connection c = db.open()) {
            String owner;
            try (PreparedStatement ps = c.prepareStatement("SELECT user_id FROM comments WHERE id = ?")) {
                ps.setString(1, id);
                try (ResultSet rs = ps.executeQuery()) {
                    if (!rs.next()) throw fail(404, "not_found", "Comment not found.");
                    owner = rs.getString("user_id");
                }
            }
            if (!me.id().equals(owner) && !"admin".equals(me.role())) throw fail(403, "forbidden", "Not your comment.");
            try (PreparedStatement ps = c.prepareStatement("DELETE FROM comments WHERE id = ? OR parent_id = ?")) {
                ps.setString(1, id);
                ps.setString(2, id);
                ps.executeUpdate();
            }
            return Map.of("ok", true);
        }
    }

    // ---------- direct messages ----------
    private static Map<String, Object> msgOut(ResultSet rs) throws SQLException {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("id", rs.getString("id"));
        m.put("fromAdmin", rs.getInt("from_admin") != 0);
        m.put("body", rs.getString("body"));
        m.put("createdAt", rs.getLong("created_at"));
        m.put("readAt", nullableLong(rs, "read_at"));
        return m;
    }

    @GET @Path("/messages")
    public Map<String, Object> getMessages(@Context HttpHeaders h) throws SQLException {
        Db.User me = requireUser(h);
        List<Map<String, Object>> list = new ArrayList<>();
        try (Connection c = db.open()) {
            try (PreparedStatement ps = c.prepareStatement(
                    "SELECT id, from_admin, body, created_at, read_at FROM messages WHERE user_id = ? ORDER BY created_at ASC LIMIT 500")) {
                ps.setString(1, me.id());
                try (ResultSet rs = ps.executeQuery()) {
                    while (rs.next()) list.add(msgOut(rs));
                }
            }
            try (PreparedStatement up = c.prepareStatement(
                    "UPDATE messages SET read_at = ? WHERE user_id = ? AND from_admin = 1 AND read_at IS NULL")) {
                up.setLong(1, now());
                up.setString(2, me.id());
                up.executeUpdate();
            }
        }
        return Map.of("messages", list);
    }

    @POST @Path("/messages")
    public Response sendMessage(String raw, @Context HttpHeaders h) throws SQLException {
        Db.User me = requireUser(h);
        try (Connection c = db.open()) {
            rateLimit(c, h, "dm", 20, 3_600_000L);
            String text = str(parseBody(raw), "body", 1, 4000, "Message");
            String id = uid();
            long at = now();
            try (PreparedStatement ps = c.prepareStatement(
                    "INSERT INTO messages (id, user_id, from_admin, body, created_at) VALUES (?, ?, 0, ?, ?)")) {
                ps.setString(1, id);
                ps.setString(2, me.id());
                ps.setString(3, text);
                ps.setLong(4, at);
                ps.executeUpdate();
            }
            Map<String, Object> msg = new LinkedHashMap<>();
            msg.put("id", id);
            msg.put("fromAdmin", false);
            msg.put("body", text);
            msg.put("createdAt", at);
            msg.put("readAt", null);
            return Response.status(201).entity(Map.of("message", msg)).build();
        }
    }

    // ---------- contact form ----------
    @POST @Path("/contact")
    public Response contact(String raw, @Context HttpHeaders h) throws SQLException {
        JsonNode b = parseBody(raw);
        if (b.hasNonNull("website") && !b.get("website").asText("").isEmpty()) {
            return Response.status(201).entity(Map.of("ok", true)).build();
        }
        try (Connection c = db.open()) {
            rateLimit(c, h, "contact", 3, 3_600_000L);
            String name = str(b, "name", 2, 60, "Name");
            String email = str(b, "email", 3, 120, "Email");
            if (!EMAIL.matcher(email).matches()) throw fail(400, "invalid", "Email looks wrong.");
            String message = str(b, "message", 5, 4000, "Message");
            try (PreparedStatement ps = c.prepareStatement(
                    "INSERT INTO contacts (id, name, email, message, created_at) VALUES (?, ?, ?, ?, ?)")) {
                ps.setString(1, uid());
                ps.setString(2, name);
                ps.setString(3, email);
                ps.setString(4, message);
                ps.setLong(5, now());
                ps.executeUpdate();
            }
            return Response.status(201).entity(Map.of("ok", true)).build();
        }
    }

    // ---------- admin ----------
    @GET @Path("/admin/stats")
    public Map<String, Object> adminStats(@Context HttpHeaders h) throws SQLException {
        requireAdmin(h);
        try (Connection c = db.open()) {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("users", countQuery(c, "SELECT COUNT(*) FROM users"));
            m.put("posts", countQuery(c, "SELECT COUNT(*) FROM posts WHERE status = 'published'"));
            m.put("comments", countQuery(c, "SELECT COUNT(*) FROM comments WHERE status = 'approved'"));
            m.put("pending", countQuery(c, "SELECT COUNT(*) FROM comments WHERE status = 'pending'"));
            m.put("unreadMessages", countQuery(c, "SELECT COUNT(*) FROM messages WHERE from_admin = 0 AND read_at IS NULL"));
            m.put("openContacts", countQuery(c, "SELECT COUNT(*) FROM contacts WHERE handled = 0"));
            m.put("postViews", countQuery(c, "SELECT COALESCE(SUM(views), 0) FROM posts"));
            m.put("notes", countQuery(c, "SELECT COUNT(*) FROM notes"));
            m.put("online", lobby.online());
            return m;
        }
    }

    @GET @Path("/admin/posts")
    public Map<String, Object> adminPosts(@Context HttpHeaders h) throws SQLException {
        requireAdmin(h);
        List<Map<String, Object>> list = new ArrayList<>();
        try (Connection c = db.open();
             PreparedStatement ps = c.prepareStatement("SELECT * FROM posts ORDER BY COALESCE(published_at, updated_at) DESC");
             ResultSet rs = ps.executeQuery()) {
            while (rs.next()) list.add(postOut(rs, true, false));
        }
        return Map.of("posts", list);
    }

    private record PostFields(String slug, String title, String titleDe, String summary, String summaryDe,
                              String body, String bodyDe, String tags, String status) {}

    private static PostFields postFields(JsonNode b) {
        String slug = str(b, "slug", 1, 80, "Slug").toLowerCase();
        if (!SLUG.matcher(slug).matches()) throw fail(400, "invalid", "Slug: lowercase letters, digits and dashes.");
        String status = "published".equals(b.path("status").asText("")) ? "published" : "draft";
        String tags;
        JsonNode tn = b.get("tags");
        if (tn != null && tn.isArray()) {
            List<String> ts = new ArrayList<>();
            tn.forEach(x -> ts.add(x.asText("")));
            tags = String.join(",", ts);
        } else {
            tags = tn != null && !tn.isNull() ? tn.asText("") : "";
        }
        if (tags.length() > 200) tags = tags.substring(0, 200);
        String body = b.hasNonNull("body") && b.get("body").isTextual() ? b.get("body").asText() : "";
        if (body.length() > 100_000) body = body.substring(0, 100_000);
        return new PostFields(slug, str(b, "title", 1, 160, "Title"), optStr(b, "title_de", 160),
                optStr(b, "summary", 400), optStr(b, "summary_de", 400), body, optStr(b, "body_de", 100_000), tags, status);
    }

    @POST @Path("/admin/posts")
    public Response createPost(String raw, @Context HttpHeaders h) throws SQLException {
        requireAdmin(h);
        PostFields f = postFields(parseBody(raw));
        String id = uid();
        long t = now();
        try (Connection c = db.open()) {
            try (PreparedStatement ps = c.prepareStatement(
                    """
                    INSERT INTO posts (id, slug, title, title_de, summary, summary_de, body, body_de, tags, status, published_at, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""")) {
                ps.setString(1, id);
                ps.setString(2, f.slug());
                ps.setString(3, f.title());
                ps.setString(4, f.titleDe());
                ps.setString(5, f.summary());
                ps.setString(6, f.summaryDe());
                ps.setString(7, f.body());
                ps.setString(8, f.bodyDe());
                ps.setString(9, f.tags());
                ps.setString(10, f.status());
                if ("published".equals(f.status())) ps.setLong(11, t); else ps.setNull(11, Types.BIGINT);
                ps.setLong(12, t);
                ps.executeUpdate();
            } catch (SQLException e) {
                if ("23505".equals(e.getSQLState())) throw fail(409, "slug_taken", "That slug is taken.");
                throw e;
            }
            try (PreparedStatement ps = c.prepareStatement("SELECT * FROM posts WHERE id = ?")) {
                ps.setString(1, id);
                try (ResultSet rs = ps.executeQuery()) {
                    rs.next();
                    return Response.status(201).entity(Map.of("post", postOut(rs, true, false))).build();
                }
            }
        }
    }

    @PUT @Path("/admin/posts/{id}")
    public Map<String, Object> updatePost(@PathParam("id") String id, String raw, @Context HttpHeaders h) throws SQLException {
        requireAdmin(h);
        PostFields f = postFields(parseBody(raw));
        try (Connection c = db.open()) {
            String oldSlug;
            Long oldPub;
            try (PreparedStatement ps = c.prepareStatement("SELECT slug, published_at FROM posts WHERE id = ?")) {
                ps.setString(1, id);
                try (ResultSet rs = ps.executeQuery()) {
                    if (!rs.next()) throw fail(404, "not_found", "Post not found.");
                    oldSlug = rs.getString("slug");
                    oldPub = nullableLong(rs, "published_at");
                }
            }
            long t = now();
            Long pubAt = oldPub != null ? oldPub : ("published".equals(f.status()) ? t : null);
            c.setAutoCommit(false);
            try {
                try (PreparedStatement ps = c.prepareStatement(
                        """
                        UPDATE posts SET slug=?, title=?, title_de=?, summary=?, summary_de=?, body=?, body_de=?,
                               tags=?, status=?, published_at=?, updated_at=? WHERE id=?""")) {
                    ps.setString(1, f.slug());
                    ps.setString(2, f.title());
                    ps.setString(3, f.titleDe());
                    ps.setString(4, f.summary());
                    ps.setString(5, f.summaryDe());
                    ps.setString(6, f.body());
                    ps.setString(7, f.bodyDe());
                    ps.setString(8, f.tags());
                    ps.setString(9, f.status());
                    if (pubAt != null) ps.setLong(10, pubAt); else ps.setNull(10, Types.BIGINT);
                    ps.setLong(11, t);
                    ps.setString(12, id);
                    ps.executeUpdate();
                }
                if (!oldSlug.equals(f.slug())) {
                    try (PreparedStatement ps = c.prepareStatement("UPDATE comments SET thread = ? WHERE thread = ?")) {
                        ps.setString(1, "post:" + f.slug());
                        ps.setString(2, "post:" + oldSlug);
                        ps.executeUpdate();
                    }
                }
                c.commit();
            } catch (SQLException e) {
                c.rollback();
                if ("23505".equals(e.getSQLState())) throw fail(409, "slug_taken", "That slug is taken.");
                throw e;
            } finally {
                c.setAutoCommit(true);
            }
            try (PreparedStatement ps = c.prepareStatement("SELECT * FROM posts WHERE id = ?")) {
                ps.setString(1, id);
                try (ResultSet rs = ps.executeQuery()) {
                    rs.next();
                    return Map.of("post", postOut(rs, true, false));
                }
            }
        }
    }

    @DELETE @Path("/admin/posts/{id}")
    public Map<String, Object> deletePost(@PathParam("id") String id, @Context HttpHeaders h) throws SQLException {
        requireAdmin(h);
        try (Connection c = db.open()) {
            String slug;
            try (PreparedStatement ps = c.prepareStatement("SELECT slug FROM posts WHERE id = ?")) {
                ps.setString(1, id);
                try (ResultSet rs = ps.executeQuery()) {
                    if (!rs.next()) throw fail(404, "not_found", "Post not found.");
                    slug = rs.getString("slug");
                }
            }
            c.setAutoCommit(false);
            try {
                try (PreparedStatement ps = c.prepareStatement("DELETE FROM comments WHERE thread = ?")) {
                    ps.setString(1, "post:" + slug);
                    ps.executeUpdate();
                }
                try (PreparedStatement ps = c.prepareStatement("DELETE FROM posts WHERE id = ?")) {
                    ps.setString(1, id);
                    ps.executeUpdate();
                }
                c.commit();
            } catch (Exception e) {
                c.rollback();
                throw e;
            } finally {
                c.setAutoCommit(true);
            }
            return Map.of("ok", true);
        }
    }

    // personal notes (strictly admin-only)
    private static Map<String, Object> noteOut(ResultSet rs) throws SQLException {
        String rawTags = rs.getString("tags");
        List<String> tags = rawTags == null || rawTags.isBlank()
                ? List.of()
                : Arrays.stream(rawTags.split(",")).map(String::trim).filter(s -> !s.isEmpty()).toList();
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("id", rs.getString("id"));
        m.put("title", rs.getString("title"));
        m.put("body", rs.getString("body"));
        m.put("tags", tags);
        m.put("pinned", rs.getInt("pinned") != 0);
        m.put("createdAt", rs.getLong("created_at"));
        m.put("updatedAt", rs.getLong("updated_at"));
        return m;
    }

    private record NoteFields(String title, String body, String tags, int pinned) {}

    private static NoteFields noteFields(JsonNode b) {
        String tags;
        JsonNode tn = b.get("tags");
        if (tn != null && tn.isArray()) {
            List<String> ts = new ArrayList<>();
            tn.forEach(x -> ts.add(x.asText("")));
            tags = String.join(",", ts);
        } else {
            tags = tn != null && !tn.isNull() ? tn.asText("") : "";
        }
        if (tags.length() > 240) tags = tags.substring(0, 240);
        String body = b.hasNonNull("body") && b.get("body").isTextual() ? b.get("body").asText() : "";
        if (body.length() > 200_000) body = body.substring(0, 200_000);
        int pinned = b.path("pinned").asBoolean(false) ? 1 : 0;
        return new NoteFields(str(b, "title", 1, 200, "Title"), body, tags, pinned);
    }

    @GET @Path("/admin/notes")
    public Map<String, Object> adminNotes(@Context HttpHeaders h) throws SQLException {
        requireAdmin(h);
        List<Map<String, Object>> list = new ArrayList<>();
        try (Connection c = db.open();
             PreparedStatement ps = c.prepareStatement("SELECT * FROM notes ORDER BY pinned DESC, updated_at DESC LIMIT 500");
             ResultSet rs = ps.executeQuery()) {
            while (rs.next()) list.add(noteOut(rs));
        }
        return Map.of("notes", list);
    }

    @GET @Path("/admin/notes/{id}")
    public Map<String, Object> adminNoteById(@PathParam("id") String id, @Context HttpHeaders h) throws SQLException {
        requireAdmin(h);
        try (Connection c = db.open();
             PreparedStatement ps = c.prepareStatement("SELECT * FROM notes WHERE id = ?")) {
            ps.setString(1, id);
            try (ResultSet rs = ps.executeQuery()) {
                if (!rs.next()) throw fail(404, "not_found", "Note not found.");
                return Map.of("note", noteOut(rs));
            }
        }
    }

    @POST @Path("/admin/notes")
    public Response createNote(String raw, @Context HttpHeaders h) throws SQLException {
        requireAdmin(h);
        NoteFields f = noteFields(parseBody(raw));
        String id = uid();
        long t = now();
        try (Connection c = db.open()) {
            try (PreparedStatement ps = c.prepareStatement(
                    "INSERT INTO notes (id, title, body, tags, pinned, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)")) {
                ps.setString(1, id);
                ps.setString(2, f.title());
                ps.setString(3, f.body());
                ps.setString(4, f.tags());
                ps.setInt(5, f.pinned());
                ps.setLong(6, t);
                ps.setLong(7, t);
                ps.executeUpdate();
            }
            try (PreparedStatement ps = c.prepareStatement("SELECT * FROM notes WHERE id = ?")) {
                ps.setString(1, id);
                try (ResultSet rs = ps.executeQuery()) {
                    rs.next();
                    return Response.status(201).entity(Map.of("note", noteOut(rs))).build();
                }
            }
        }
    }

    @PUT @Path("/admin/notes/{id}")
    public Map<String, Object> updateNote(@PathParam("id") String id, String raw, @Context HttpHeaders h) throws SQLException {
        requireAdmin(h);
        NoteFields f = noteFields(parseBody(raw));
        long t = now();
        try (Connection c = db.open()) {
            try (PreparedStatement ps = c.prepareStatement(
                    "UPDATE notes SET title=?, body=?, tags=?, pinned=?, updated_at=? WHERE id=?")) {
                ps.setString(1, f.title());
                ps.setString(2, f.body());
                ps.setString(3, f.tags());
                ps.setInt(4, f.pinned());
                ps.setLong(5, t);
                ps.setString(6, id);
                if (ps.executeUpdate() == 0) throw fail(404, "not_found", "Note not found.");
            }
            try (PreparedStatement ps = c.prepareStatement("SELECT * FROM notes WHERE id = ?")) {
                ps.setString(1, id);
                try (ResultSet rs = ps.executeQuery()) {
                    rs.next();
                    return Map.of("note", noteOut(rs));
                }
            }
        }
    }

    @DELETE @Path("/admin/notes/{id}")
    public Map<String, Object> deleteNote(@PathParam("id") String id, @Context HttpHeaders h) throws SQLException {
        requireAdmin(h);
        try (Connection c = db.open();
             PreparedStatement ps = c.prepareStatement("DELETE FROM notes WHERE id = ?")) {
            ps.setString(1, id);
            if (ps.executeUpdate() == 0) throw fail(404, "not_found", "Note not found.");
        }
        return Map.of("ok", true);
    }

    @GET @Path("/admin/comments")
    public Map<String, Object> adminComments(@QueryParam("status") String status, @Context HttpHeaders h) throws SQLException {
        Db.User me = requireAdmin(h);
        String sql = COMMENT_SELECT + ("pending".equals(status) ? " WHERE c.status = 'pending'" : "") + " ORDER BY c.created_at DESC LIMIT 300";
        List<Map<String, Object>> list = new ArrayList<>();
        try (Connection c = db.open(); PreparedStatement ps = c.prepareStatement(sql); ResultSet rs = ps.executeQuery()) {
            while (rs.next()) list.add(commentOut(rs, me));
        }
        return Map.of("comments", list);
    }

    @POST @Path("/admin/comments/{id}/approve")
    public Map<String, Object> approveComment(@PathParam("id") String id, @Context HttpHeaders h) throws SQLException {
        requireAdmin(h);
        try (Connection c = db.open();
             PreparedStatement ps = c.prepareStatement("UPDATE comments SET status = 'approved' WHERE id = ?")) {
            ps.setString(1, id);
            if (ps.executeUpdate() == 0) throw fail(404, "not_found", "Comment not found.");
        }
        return Map.of("ok", true);
    }

    @GET @Path("/admin/inbox")
    public Map<String, Object> adminInbox(@Context HttpHeaders h) throws SQLException {
        requireAdmin(h);
        List<Map<String, Object>> list = new ArrayList<>();
        try (Connection c = db.open();
             PreparedStatement ps = c.prepareStatement(
                     """
                     SELECT u.id, u.name, u.email,
                       (SELECT body FROM messages WHERE user_id = u.id ORDER BY created_at DESC LIMIT 1) AS last_body,
                       (SELECT MAX(created_at) FROM messages WHERE user_id = u.id) AS last_at,
                       (SELECT COUNT(*) FROM messages WHERE user_id = u.id AND from_admin = 0 AND read_at IS NULL) AS unread
                     FROM users u WHERE EXISTS (SELECT 1 FROM messages WHERE user_id = u.id) ORDER BY last_at DESC""");
             ResultSet rs = ps.executeQuery()) {
            while (rs.next()) {
                Map<String, Object> m = new LinkedHashMap<>();
                m.put("userId", rs.getString("id"));
                m.put("name", rs.getString("name"));
                m.put("email", rs.getString("email"));
                m.put("lastBody", rs.getString("last_body"));
                m.put("lastAt", rs.getLong("last_at"));
                m.put("unread", rs.getInt("unread"));
                list.add(m);
            }
        }
        return Map.of("conversations", list);
    }

    @GET @Path("/admin/inbox/{userId}")
    public Map<String, Object> adminConversation(@PathParam("userId") String userId, @Context HttpHeaders h) throws SQLException {
        requireAdmin(h);
        try (Connection c = db.open()) {
            Map<String, Object> user = new LinkedHashMap<>();
            try (PreparedStatement ps = c.prepareStatement("SELECT id, name, email FROM users WHERE id = ?")) {
                ps.setString(1, userId);
                try (ResultSet rs = ps.executeQuery()) {
                    if (!rs.next()) throw fail(404, "not_found", "User not found.");
                    user.put("id", rs.getString("id"));
                    user.put("name", rs.getString("name"));
                    user.put("email", rs.getString("email"));
                }
            }
            List<Map<String, Object>> msgs = new ArrayList<>();
            try (PreparedStatement ps = c.prepareStatement(
                    "SELECT id, from_admin, body, created_at, read_at FROM messages WHERE user_id = ? ORDER BY created_at ASC")) {
                ps.setString(1, userId);
                try (ResultSet rs = ps.executeQuery()) {
                    while (rs.next()) msgs.add(msgOut(rs));
                }
            }
            try (PreparedStatement up = c.prepareStatement(
                    "UPDATE messages SET read_at = ? WHERE user_id = ? AND from_admin = 0 AND read_at IS NULL")) {
                up.setLong(1, now());
                up.setString(2, userId);
                up.executeUpdate();
            }
            return Map.of("user", user, "messages", msgs);
        }
    }

    @POST @Path("/admin/inbox/{userId}")
    public Response adminReply(@PathParam("userId") String userId, String raw, @Context HttpHeaders h) throws SQLException {
        requireAdmin(h);
        try (Connection c = db.open()) {
            if (countQuery(c, "SELECT COUNT(*) FROM users WHERE id = ?", userId) == 0) {
                throw fail(404, "not_found", "User not found.");
            }
            String text = str(parseBody(raw), "body", 1, 4000, "Message");
            String id = uid();
            long at = now();
            try (PreparedStatement ps = c.prepareStatement(
                    "INSERT INTO messages (id, user_id, from_admin, body, created_at) VALUES (?, ?, 1, ?, ?)")) {
                ps.setString(1, id);
                ps.setString(2, userId);
                ps.setString(3, text);
                ps.setLong(4, at);
                ps.executeUpdate();
            }
            Map<String, Object> msg = new LinkedHashMap<>();
            msg.put("id", id);
            msg.put("fromAdmin", true);
            msg.put("body", text);
            msg.put("createdAt", at);
            msg.put("readAt", null);
            return Response.status(201).entity(Map.of("message", msg)).build();
        }
    }

    @GET @Path("/admin/contacts")
    public Map<String, Object> adminContacts(@Context HttpHeaders h) throws SQLException {
        requireAdmin(h);
        List<Map<String, Object>> list = new ArrayList<>();
        try (Connection c = db.open();
             PreparedStatement ps = c.prepareStatement("SELECT * FROM contacts ORDER BY created_at DESC LIMIT 300");
             ResultSet rs = ps.executeQuery()) {
            while (rs.next()) {
                Map<String, Object> m = new LinkedHashMap<>();
                m.put("id", rs.getString("id"));
                m.put("name", rs.getString("name"));
                m.put("email", rs.getString("email"));
                m.put("message", rs.getString("message"));
                m.put("createdAt", rs.getLong("created_at"));
                m.put("handled", rs.getInt("handled") != 0);
                list.add(m);
            }
        }
        return Map.of("contacts", list);
    }

    @PUT @Path("/admin/contacts/{id}")
    public Map<String, Object> markContact(@PathParam("id") String id, String raw, @Context HttpHeaders h) throws SQLException {
        requireAdmin(h);
        boolean handled = parseBody(raw).path("handled").asBoolean(false);
        try (Connection c = db.open();
             PreparedStatement ps = c.prepareStatement("UPDATE contacts SET handled = ? WHERE id = ?")) {
            ps.setInt(1, handled ? 1 : 0);
            ps.setString(2, id);
            ps.executeUpdate();
        }
        return Map.of("ok", true);
    }

    @DELETE @Path("/admin/contacts/{id}")
    public Map<String, Object> deleteContact(@PathParam("id") String id, @Context HttpHeaders h) throws SQLException {
        requireAdmin(h);
        try (Connection c = db.open();
             PreparedStatement ps = c.prepareStatement("DELETE FROM contacts WHERE id = ?")) {
            ps.setString(1, id);
            ps.executeUpdate();
        }
        return Map.of("ok", true);
    }

    @GET @Path("/admin/users")
    public Map<String, Object> adminUsers(@Context HttpHeaders h) throws SQLException {
        requireAdmin(h);
        List<Map<String, Object>> list = new ArrayList<>();
        try (Connection c = db.open();
             PreparedStatement ps = c.prepareStatement("SELECT id, email, name, role, created_at, last_seen FROM users ORDER BY created_at DESC LIMIT 500");
             ResultSet rs = ps.executeQuery()) {
            while (rs.next()) {
                Map<String, Object> m = new LinkedHashMap<>();
                m.put("id", rs.getString("id"));
                m.put("email", rs.getString("email"));
                m.put("name", rs.getString("name"));
                m.put("role", rs.getString("role"));
                m.put("createdAt", rs.getLong("created_at"));
                m.put("lastSeen", nullableLong(rs, "last_seen"));
                list.add(m);
            }
        }
        return Map.of("users", list);
    }

    @DELETE @Path("/admin/users/{id}")
    public Map<String, Object> deleteUser(@PathParam("id") String id, @Context HttpHeaders h) throws SQLException {
        Db.User me = requireAdmin(h);
        if (id.equals(me.id())) throw fail(400, "invalid", "You cannot delete yourself.");
        try (Connection c = db.open()) {
            deleteUserCascade(c, id, true);
        }
        return Map.of("ok", true);
    }

    @PUT @Path("/admin/settings")
    public Map<String, Object> saveSettings(String raw, @Context HttpHeaders h) throws SQLException {
        requireAdmin(h);
        JsonNode b = parseBody(raw);
        int updated = 0;
        try (Connection c = db.open();
             PreparedStatement ps = c.prepareStatement(
                     "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value")) {
            var it = b.fields();
            while (it.hasNext()) {
                var e = it.next();
                String k = e.getKey();
                if (!SETTING_KEY.matcher(k).matches() || PRIVATE_SETTINGS.contains(k)) continue;
                String v = e.getValue().isNull() ? "" : e.getValue().asText("");
                if (v.length() > 20_000) v = v.substring(0, 20_000);
                ps.setString(1, k);
                ps.setString(2, v);
                ps.addBatch();
                updated++;
            }
            if (updated > 0) ps.executeBatch();
        }
        return Map.of("ok", true, "updated", updated);
    }

    @POST @Path("/admin/items")
    public Response addItem(String raw, @Context HttpHeaders h) throws Exception {
        requireAdmin(h);
        JsonNode b = parseBody(raw);
        String kind = b.path("kind").asText("");
        if (!KINDS.contains(kind)) throw fail(400, "invalid", "Unknown kind.");
        JsonNode dataNode = b.get("data");
        if (dataNode == null || !dataNode.isObject()) throw fail(400, "invalid", "data must be an object.");
        String data = json.writeValueAsString(dataNode);
        if (data.length() > 20_000) throw fail(400, "invalid", "Item too large.");
        String id = uid();
        try (Connection c = db.open()) {
            int sort = b.has("sort") && b.get("sort").isNumber()
                    ? b.get("sort").asInt()
                    : countQuery(c, "SELECT COALESCE(MAX(sort), 0) + 1 FROM items");
            try (PreparedStatement ps = c.prepareStatement("INSERT INTO items (id, kind, sort, data) VALUES (?, ?, ?, ?)")) {
                ps.setString(1, id);
                ps.setString(2, kind);
                ps.setInt(3, sort);
                ps.setString(4, data);
                ps.executeUpdate();
            }
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("id", id);
            item.put("kind", kind);
            item.put("sort", sort);
            item.put("data", dataNode);
            return Response.status(201).entity(Map.of("item", item)).build();
        }
    }

    @PUT @Path("/admin/items/{id}")
    public Map<String, Object> saveItem(@PathParam("id") String id, String raw, @Context HttpHeaders h) throws Exception {
        requireAdmin(h);
        JsonNode b = parseBody(raw);
        JsonNode dataNode = b.get("data");
        if (dataNode == null || !dataNode.isObject()) throw fail(400, "invalid", "data must be an object.");
        String data = json.writeValueAsString(dataNode);
        if (data.length() > 20_000) throw fail(400, "invalid", "Item too large.");
        try (Connection c = db.open();
             PreparedStatement ps = c.prepareStatement("UPDATE items SET data = ?, sort = COALESCE(?, sort) WHERE id = ?")) {
            ps.setString(1, data);
            if (b.has("sort") && b.get("sort").isNumber()) ps.setInt(2, b.get("sort").asInt()); else ps.setNull(2, Types.INTEGER);
            ps.setString(3, id);
            if (ps.executeUpdate() == 0) throw fail(404, "not_found", "Item not found.");
        }
        return Map.of("ok", true);
    }

    @DELETE @Path("/admin/items/{id}")
    public Map<String, Object> deleteItem(@PathParam("id") String id, @Context HttpHeaders h) throws SQLException {
        requireAdmin(h);
        try (Connection c = db.open()) {
            try (PreparedStatement ps = c.prepareStatement("DELETE FROM items WHERE id = ?")) {
                ps.setString(1, id);
                ps.executeUpdate();
            }
            // Photo items own two image files; drop them with the item.
            try (PreparedStatement ps = c.prepareStatement("DELETE FROM files WHERE name IN (?, ?)")) {
                ps.setString(1, photoFile(id, false));
                ps.setString(2, photoFile(id, true));
                ps.executeUpdate();
            }
        }
        return Map.of("ok", true);
    }

    // Gallery photos: metadata is a `photo` item, the image bytes live in `files`.
    private static final int PHOTO_FULL_MAX = 1_500_000;
    private static final int PHOTO_THUMB_MAX = 400_000;

    private static String photoFile(String id, boolean thumb) {
        return "photo:" + id + (thumb ? ":t" : "");
    }

    private static String imageMime(byte[] b) {
        if (b.length < 12) return null;
        if ((b[0] & 0xff) == 0xff && (b[1] & 0xff) == 0xd8 && (b[2] & 0xff) == 0xff) return "image/jpeg";
        if ((b[0] & 0xff) == 0x89 && b[1] == 'P' && b[2] == 'N' && b[3] == 'G') return "image/png";
        if ("RIFF".equals(new String(b, 0, 4, StandardCharsets.US_ASCII)) && "WEBP".equals(new String(b, 8, 4, StandardCharsets.US_ASCII))) return "image/webp";
        return null;
    }

    @PUT @Path("/admin/photos/{id}")
    @Consumes(MediaType.WILDCARD)
    public Map<String, Object> uploadPhoto(@PathParam("id") String id, @QueryParam("s") String size, byte[] buf, @Context HttpHeaders h) throws SQLException {
        requireAdmin(h);
        boolean thumb = "t".equals(size);
        int max = thumb ? PHOTO_THUMB_MAX : PHOTO_FULL_MAX;
        if (buf == null || buf.length < 100 || buf.length > max) throw fail(400, "invalid", "Image must be under " + (max / 1000) + " KB.");
        String mime = imageMime(buf);
        if (mime == null) throw fail(400, "invalid", "Only JPEG, PNG or WebP images.");
        try (Connection c = db.open()) {
            try (PreparedStatement ps = c.prepareStatement("SELECT 1 FROM items WHERE id = ? AND kind = 'photo'")) {
                ps.setString(1, id);
                try (ResultSet rs = ps.executeQuery()) {
                    if (!rs.next()) throw fail(404, "not_found", "Photo not found.");
                }
            }
            try (PreparedStatement ps = c.prepareStatement(
                    "INSERT INTO files (name, mime, data, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT (name) DO UPDATE SET mime = EXCLUDED.mime, data = EXCLUDED.data, updated_at = EXCLUDED.updated_at")) {
                ps.setString(1, photoFile(id, thumb));
                ps.setString(2, mime);
                ps.setBytes(3, buf);
                ps.setLong(4, now());
                ps.executeUpdate();
            }
        }
        return Map.of("ok", true);
    }

    @PUT @Path("/admin/cv")
    @Consumes(MediaType.WILDCARD)
    public Map<String, Object> uploadCv(byte[] buf, @Context HttpHeaders h) throws SQLException {
        requireAdmin(h);
        if (buf == null || buf.length < 100 || buf.length > 1_500_000) throw fail(400, "invalid", "PDF must be under 1.5 MB.");
        if (!"%PDF-".equals(new String(buf, 0, 5, StandardCharsets.US_ASCII))) throw fail(400, "invalid", "Only PDF files.");
        try (Connection c = db.open();
             PreparedStatement ps = c.prepareStatement(
                     "INSERT INTO files (name, mime, data, updated_at) VALUES ('cv', 'application/pdf', ?, ?) ON CONFLICT (name) DO UPDATE SET data = EXCLUDED.data, updated_at = EXCLUDED.updated_at")) {
            ps.setBytes(1, buf);
            ps.setLong(2, now());
            ps.executeUpdate();
        }
        return Map.of("ok", true);
    }

    @DELETE @Path("/admin/cv")
    public Map<String, Object> deleteCv(@Context HttpHeaders h) throws SQLException {
        requireAdmin(h);
        try (Connection c = db.open();
             PreparedStatement ps = c.prepareStatement("DELETE FROM files WHERE name = 'cv'")) {
            ps.executeUpdate();
        }
        return Map.of("ok", true);
    }

    @POST @Path("/admin/live/clear")
    public Map<String, Object> clearChat(@Context HttpHeaders h) {
        requireAdmin(h);
        lobby.clear();
        return Map.of("ok", true);
    }

    @DELETE @Path("/admin/live/{id}")
    public Map<String, Object> deleteChat(@PathParam("id") String id, @Context HttpHeaders h) {
        requireAdmin(h);
        lobby.delete(id);
        return Map.of("ok", true);
    }
}
