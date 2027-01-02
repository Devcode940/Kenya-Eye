package ke.kenyaeye.api

import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test

class MediaUrlPolicyTest {
    private val api = "https://api.kenyaeye.example/api"

    @Test
    fun acceptsHttpsApiBaseUrl() {
        assertEquals(api, MediaUrlPolicy.validateBaseUrl(api, debug = false))
    }

    @Test
    fun rejectsHttpApiBaseUrlOutsideDebug() {
        assertThrows(IllegalArgumentException::class.java) {
            MediaUrlPolicy.validateBaseUrl("http://api.kenyaeye.example/api", debug = false)
        }
    }

    @Test
    fun allowsKnownLocalHttpHostsOnlyInDebug() {
        assertEquals(
            "http://10.0.2.2:3000/api",
            MediaUrlPolicy.validateBaseUrl("http://10.0.2.2:3000/api", debug = true),
        )
        assertThrows(IllegalArgumentException::class.java) {
            MediaUrlPolicy.validateBaseUrl("http://10.0.2.2:3000/api", debug = false)
        }
        assertThrows(IllegalArgumentException::class.java) {
            MediaUrlPolicy.validateBaseUrl("http://192.168.1.5:3000/api", debug = true)
        }
    }

    @Test
    fun rejectsCredentialsQueriesAndFragmentsInApiBaseUrl() {
        listOf(
            "https://user:password@api.kenyaeye.example/api",
            "https://api.kenyaeye.example/api?token=secret",
            "https://api.kenyaeye.example/api#fragment",
        ).forEach { value ->
            assertThrows(IllegalArgumentException::class.java) {
                MediaUrlPolicy.validateBaseUrl(value, debug = false)
            }
        }
    }

    @Test
    fun preservesApiPrefixForRootRelativeMediaPaths() {
        assertEquals(
            "https://api.kenyaeye.example/api/uploads/proof.png",
            MediaUrlPolicy.resolveMediaUrl("/uploads/proof.png", api, authenticated = false, debug = false),
        )
        assertEquals(
            "https://api.kenyaeye.example/api/uploads/proof.png",
            MediaUrlPolicy.resolveMediaUrl("/api/uploads/proof.png", api, authenticated = true, debug = false),
        )
    }

    @Test
    fun permitsExternalHttpsCdnForUnauthenticatedMedia() {
        assertEquals(
            "https://cdn.example.org/media/video.mp4?signature=abc",
            MediaUrlPolicy.resolveMediaUrl(
                "https://cdn.example.org/media/video.mp4?signature=abc",
                api,
                authenticated = false,
                debug = false,
            ),
        )
    }

    @Test
    fun rejectsExternalOriginsForAuthenticatedMedia() {
        assertThrows(IllegalArgumentException::class.java) {
            MediaUrlPolicy.resolveMediaUrl(
                "https://attacker.example/collect",
                api,
                authenticated = true,
                debug = false,
            )
        }
    }

    @Test
    fun rejectsSameHostWithDifferentPortForAuthenticatedMedia() {
        assertThrows(IllegalArgumentException::class.java) {
            MediaUrlPolicy.resolveMediaUrl(
                "https://api.kenyaeye.example:8443/media",
                api,
                authenticated = true,
                debug = false,
            )
        }
    }

    @Test
    fun rejectsInsecureExternalMediaAndCredentialBearingUrls() {
        listOf(
            "http://cdn.example.org/media.png",
            "https://user:pass@cdn.example.org/media.png",
            "https://cdn.example.org/media.png#fragment",
        ).forEach { value ->
            assertThrows(IllegalArgumentException::class.java) {
                MediaUrlPolicy.resolveMediaUrl(value, api, authenticated = false, debug = false)
            }
        }
    }
}
