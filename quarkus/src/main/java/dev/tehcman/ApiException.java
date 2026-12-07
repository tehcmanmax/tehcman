package dev.tehcman;

import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import jakarta.ws.rs.ext.ExceptionMapper;
import jakarta.ws.rs.ext.Provider;
import org.jboss.logging.Logger;

import java.util.Map;

public class ApiException extends RuntimeException {
    public final int status;
    public final String code;

    public ApiException(int status, String code, String message) {
        super(message != null ? message : code);
        this.status = status;
        this.code = code;
    }

    public static ApiException fail(int status, String code, String message) {
        throw new ApiException(status, code, message);
    }

    @Provider
    public static class Mapper implements ExceptionMapper<ApiException> {
        @Override
        public Response toResponse(ApiException e) {
            return Response.status(e.status)
                    .type(MediaType.APPLICATION_JSON)
                    .header("Cache-Control", "no-store")
                    .header("X-Content-Type-Options", "nosniff")
                    .entity(Map.of("error", e.code, "message", e.getMessage()))
                    .build();
        }
    }

    @Provider
    public static class FallbackMapper implements ExceptionMapper<Throwable> {
        private static final Logger LOG = Logger.getLogger(FallbackMapper.class);

        @Override
        public Response toResponse(Throwable e) {
            if (e instanceof jakarta.ws.rs.NotFoundException) {
                return Response.status(404).type(MediaType.APPLICATION_JSON).entity(Map.of("error", "not_found")).build();
            }
            if (e instanceof jakarta.ws.rs.WebApplicationException wae) {
                return wae.getResponse();
            }
            LOG.error("Unhandled API error", e);
            return Response.status(500)
                    .type(MediaType.APPLICATION_JSON)
                    .header("Cache-Control", "no-store")
                    .entity(Map.of("error", "server_error", "message", "Something broke on our side."))
                    .build();
        }
    }
}
