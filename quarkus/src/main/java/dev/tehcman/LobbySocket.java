package dev.tehcman;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.quarkus.websockets.next.CloseReason;
import io.quarkus.websockets.next.OnClose;
import io.quarkus.websockets.next.OnError;
import io.quarkus.websockets.next.OnOpen;
import io.quarkus.websockets.next.OnTextMessage;
import io.quarkus.websockets.next.OpenConnections;
import io.quarkus.websockets.next.WebSocket;
import io.quarkus.websockets.next.WebSocketConnection;
import io.smallrye.common.annotation.Blocking;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import org.eclipse.microprofile.config.inject.ConfigProperty;

import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Deque;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;

/**
 * Shared live room matching the Cloudflare Durable Object lobby protocol:
 * welcome, join, leave, cursor (same page), page, rename, chat (rate-limited), deleted, cleared, ping/pong.
 */
@WebSocket(path = "/api/live")
public class LobbySocket {
    @Inject LobbyState state;
    @Inject Db db;
    @Inject WebSocketConnection conn;

    @ConfigProperty(name = "app.allowed-origins", defaultValue = "")
    String allowedOrigins;

    @OnOpen
    @Blocking
    void onOpen() {
        String origin = conn.handshakeRequest().header("Origin");
        if (origin != null && !origin.isBlank() && !isAllowedOrigin(origin)) {
            conn.close(new CloseReason(1008, "bad_origin")).subscribe().with(v -> {}, e -> {});
            return;
        }
        String sid = extractCookie(conn.handshakeRequest().header("Cookie"), "sid");
        Db.User user = db.loadUserBySession(sid);
        String page = extractQuery(conn.handshakeRequest().query(), "page");
        state.join(conn, user, page);
    }

    @OnTextMessage
    void onMessage(String raw) {
        state.handle(conn, raw);
    }

    @OnClose
    void onClose() {
        state.leave(conn);
    }

    @OnError
    void onError(Throwable ignored) {
        state.leave(conn);
    }

    private boolean isAllowedOrigin(String origin) {
        String scheme = conn.handshakeRequest().header("X-Forwarded-Proto");
        if (scheme == null || scheme.isBlank()) scheme = conn.handshakeRequest().scheme();
        if ("ws".equals(scheme)) scheme = "http";
        if ("wss".equals(scheme)) scheme = "https";
        String host = conn.handshakeRequest().header("Host");
        if (host == null || host.isBlank()) host = conn.handshakeRequest().host();
        if (origin.equals(scheme + "://" + host)) return true;
        return Arrays.stream(allowedOrigins.split(",")).map(String::trim).anyMatch(origin::equals);
    }

    private static String extractCookie(String header, String name) {
        if (header == null) return null;
        for (String part : header.split(";")) {
            int eq = part.indexOf('=');
            if (eq > 0 && part.substring(0, eq).trim().equals(name)) {
                return part.substring(eq + 1).trim();
            }
        }
        return null;
    }

    private static String extractQuery(String query, String key) {
        if (query == null || query.isBlank()) return "/";
        for (String pair : query.split("&")) {
            int eq = pair.indexOf('=');
            if (eq > 0 && pair.substring(0, eq).equals(key)) {
                try {
                    return URLDecoder.decode(pair.substring(eq + 1), StandardCharsets.UTF_8);
                } catch (Exception e) {
                    return "/";
                }
            }
        }
        return "/";
    }

    @ApplicationScoped
    public static class LobbyState {
        private static final String[] COLORS = {"#f97316", "#22c55e", "#06b6d4", "#a855f7", "#ec4899", "#eab308", "#3b82f6", "#ef4444", "#14b8a6", "#84cc16"};
        private static final String[] ANIMALS = {"Otter", "Lynx", "Heron", "Ibex", "Marmot", "Fox", "Owl", "Panda", "Koala", "Gecko", "Bison", "Puffin", "Yak", "Llama"};
        private static final int HISTORY = 50;
        private static final int MAX_PEERS = 200;

        @Inject ObjectMapper json;
        @Inject OpenConnections connections;

        private final Map<String, Peer> peers = new ConcurrentHashMap<>();
        private final List<Map<String, Object>> history = new CopyOnWriteArrayList<>();

        static final class Peer {
            final String connId;
            final String id;
            volatile String name;
            final String color;
            final boolean auth;
            final boolean admin;
            volatile String page;
            final Deque<Long> chats = new ArrayDeque<>();

            Peer(String connId, String id, String name, String color, boolean auth, boolean admin, String page) {
                this.connId = connId;
                this.id = id;
                this.name = name;
                this.color = color;
                this.auth = auth;
                this.admin = admin;
                this.page = page;
            }

            Map<String, Object> pub() {
                Map<String, Object> m = new LinkedHashMap<>();
                m.put("id", id);
                m.put("name", name);
                m.put("color", color);
                m.put("auth", auth);
                m.put("admin", admin);
                m.put("page", page);
                return m;
            }
        }

        private static String clean(String s, int max) {
            if (s == null) return "";
            String cleaned = s.replaceAll("[\\u0000-\\u001f\\u007f\\u200b-\\u200f\\u202a-\\u202e]", " ").trim();
            return cleaned.length() > max ? cleaned.substring(0, max) : cleaned;
        }

        public int online() {
            return peers.size();
        }

        public void clear() {
            history.clear();
            broadcast(Map.of("t", "cleared"), null, null);
        }

        public void delete(String id) {
            history.removeIf(m -> id.equals(m.get("id")));
            broadcast(Map.of("t", "deleted", "id", id), null, null);
        }

        void join(WebSocketConnection conn, Db.User user, String rawPage) {
            if (peers.size() >= MAX_PEERS) {
                conn.close(new CloseReason(1013, "room_full")).subscribe().with(v -> {}, e -> {});
                return;
            }
            String id = UUID.randomUUID().toString().substring(0, 8);
            long n = Long.parseLong(id, 16);
            boolean auth = user != null;
            String name = auth ? clean(user.name(), 24) : ANIMALS[(int) (n % ANIMALS.length)] + " " + id.substring(0, 3);
            if (name.isEmpty()) name = "Visitor";
            String page = clean(rawPage, 120);
            if (page.isEmpty()) page = "/";
            Peer peer = new Peer(conn.id(), id, name, COLORS[(int) (n % COLORS.length)], auth, auth && "admin".equals(user.role()), page);

            List<Map<String, Object>> others = new ArrayList<>();
            for (Peer p : peers.values()) others.add(p.pub());
            peers.put(conn.id(), peer);

            Map<String, Object> welcome = new LinkedHashMap<>();
            welcome.put("t", "welcome");
            welcome.put("me", peer.pub());
            welcome.put("peers", others);
            welcome.put("history", List.copyOf(history));
            send(conn, welcome);
            broadcast(Map.of("t", "join", "peer", peer.pub()), conn.id(), null);
        }

        void handle(WebSocketConnection conn, String raw) {
            if (raw == null || raw.length() > 2000) return;
            Peer p = peers.get(conn.id());
            if (p == null) return;
            JsonNode m;
            try {
                m = json.readTree(raw);
            } catch (Exception e) {
                return;
            }
            String t = m.path("t").asText("");
            switch (t) {
                case "cursor" -> {
                    if (!m.path("x").isNumber() || !m.path("y").isNumber()) return;
                    double x = m.get("x").asDouble();
                    double y = m.get("y").asDouble();
                    if (!Double.isFinite(x) || !Double.isFinite(y)) return;
                    Map<String, Object> out = new LinkedHashMap<>();
                    out.put("t", "cursor");
                    out.put("id", p.id);
                    out.put("x", Math.round(x * 1e4) / 1e4);
                    out.put("y", Math.round(y));
                    broadcast(out, conn.id(), p.page);
                }
                case "page" -> {
                    String np = clean(m.path("page").asText("/"), 120);
                    p.page = np.isEmpty() ? "/" : np;
                    broadcast(Map.of("t", "page", "id", p.id, "page", p.page), conn.id(), null);
                }
                case "name" -> {
                    if (p.auth) return;
                    String nm = clean(m.path("name").asText(""), 24);
                    if (nm.isEmpty()) return;
                    p.name = nm;
                    broadcast(Map.of("t", "rename", "id", p.id, "name", nm), null, null);
                }
                case "chat" -> {
                    String text = clean(m.path("text").asText(""), 280);
                    if (text.isEmpty()) return;
                    long now = System.currentTimeMillis();
                    synchronized (p.chats) {
                        while (!p.chats.isEmpty() && now - p.chats.peekFirst() >= 30_000L) p.chats.pollFirst();
                        if (p.chats.size() >= 5) {
                            send(conn, Map.of("t", "error", "code", "slow_down"));
                            return;
                        }
                        p.chats.addLast(now);
                    }
                    Map<String, Object> msg = new LinkedHashMap<>();
                    msg.put("id", UUID.randomUUID().toString().substring(0, 12));
                    msg.put("peer", p.id);
                    msg.put("name", p.name);
                    msg.put("color", p.color);
                    msg.put("auth", p.auth);
                    msg.put("admin", p.admin);
                    msg.put("text", text);
                    msg.put("at", now);
                    synchronized (history) {
                        history.add(msg);
                        while (history.size() > HISTORY) history.remove(0);
                    }
                    broadcast(Map.of("t", "chat", "msg", msg), null, null);
                }
                case "ping" -> send(conn, Map.of("t", "pong"));
                default -> {}
            }
        }

        void leave(WebSocketConnection conn) {
            Peer removed = peers.remove(conn.id());
            if (removed != null) broadcast(Map.of("t", "leave", "id", removed.id), conn.id(), null);
        }

        private void send(WebSocketConnection c, Object payload) {
            try {
                c.sendText(json.writeValueAsString(payload)).subscribe().with(v -> {}, e -> {});
            } catch (Exception ignored) {}
        }

        private void broadcast(Object payload, String exceptConnId, String page) {
            String data;
            try {
                data = json.writeValueAsString(payload);
            } catch (Exception e) {
                return;
            }
            for (Peer p : peers.values()) {
                if (exceptConnId != null && exceptConnId.equals(p.connId)) continue;
                if (page != null && !page.equals(p.page)) continue;
                connections.findByConnectionId(p.connId).ifPresent(c -> c.sendText(data).subscribe().with(v -> {}, e -> {}));
            }
        }
    }
}
