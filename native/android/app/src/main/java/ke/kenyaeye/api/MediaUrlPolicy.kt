package ke.kenyaeye.api

import java.net.URL

/**
 * Pure URL trust policy for API and media requests.
 *
 * Authenticated media may only use the configured API origin. Public media may
 * use an external HTTPS CDN, but never an insecure or credential-bearing URL.
 */
internal object MediaUrlPolicy {
    private val debugHttpHosts = setOf("localhost", "127.0.0.1", "10.0.2.2")

    fun validateBaseUrl(value: String, debug: Boolean): String {
        if (value.isBlank() || value.length > 2_048) {
            throw IllegalArgumentException("Invalid API base URL")
        }

        val parsed = try {
            URL(value.trim().trimEnd('/'))
        } catch (error: Exception) {
            throw IllegalArgumentException("Invalid API base URL", error)
        }
        val localHttp = debug && parsed.protocol == "http:" &&
            parsed.host.lowercase() in debugHttpHosts

        if (parsed.protocol != "https:" && !localHttp) {
            throw IllegalArgumentException("API URL must use HTTPS")
        }
        if (
            parsed.host.isBlank() ||
            parsed.userInfo != null ||
            parsed.query != null ||
            parsed.ref != null ||
            parsed.port == 0 ||
            parsed.port > 65_535
        ) {
            throw IllegalArgumentException("API URL contains invalid authority or URL components")
        }

        return parsed.toString().trimEnd('/')
    }

    fun resolveMediaUrl(
        raw: String,
        baseUrl: String,
        authenticated: Boolean,
        debug: Boolean,
    ): String {
        if (raw.isBlank() || raw.length > 4_096) {
            throw IllegalArgumentException("Invalid media URL")
        }

        val normalized = validateBaseUrl(baseUrl, debug)
        try {
            val resolved = when {
                raw.startsWith("/api/") && normalized.endsWith("/api") ->
                    normalized.removeSuffix("/api") + raw
                raw.startsWith("/") -> normalized + raw
                else -> URL(URL("$normalized/"), raw).toString()
            }
            val parsed = URL(resolved)
            val configured = URL(normalized)
            val localHttp = debug && parsed.protocol == "http:" &&
                parsed.host.lowercase() in debugHttpHosts

            if (parsed.protocol != "https:" && !localHttp) {
                throw IllegalArgumentException("Insecure media URL rejected")
            }
            if (
                parsed.host.isBlank() ||
                parsed.userInfo != null ||
                parsed.ref != null ||
                parsed.port == 0 ||
                parsed.port > 65_535
            ) {
                throw IllegalArgumentException("Unsafe media URL rejected")
            }
            if (
                authenticated &&
                (
                    !parsed.protocol.equals(configured.protocol, ignoreCase = true) ||
                    !parsed.host.equals(configured.host, ignoreCase = true) ||
                    parsed.port != configured.port
                )
            ) {
                throw IllegalArgumentException("Authenticated media must use the configured API origin")
            }

            return parsed.toString()
        } catch (error: IllegalArgumentException) {
            throw error
        } catch (error: Exception) {
            throw IllegalArgumentException("Invalid media URL", error)
        }
    }
}
