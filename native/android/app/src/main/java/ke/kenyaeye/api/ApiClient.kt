package ke.kenyaeye.api

import android.app.Activity
import android.content.Context
import android.content.Intent
import ke.kenyaeye.BuildConfig
import ke.kenyaeye.auth.FirebaseCitizenAuth
import ke.kenyaeye.auth.SecureStore
import org.json.JSONArray
import org.json.JSONObject
import java.io.DataOutputStream
import java.io.File
import java.io.FileInputStream
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.nio.file.AtomicMoveNotSupportedException
import java.nio.file.Files
import java.nio.file.StandardCopyOption

/** A local media file ready to be streamed as a multipart form field. */
data class MediaUpload(val file: File, val mimeType: String)

enum class Auth { NONE, CITIZEN, ADMIN }

class ApiException(message: String, val status: Int? = null) : Exception(message)

/**
 * Native HTTP client for the existing Kenya-Eye API. Paths are relative to the
 * configured /api base URL; media URLs returned by the API are resolved too.
 */
class ApiClient(context: Context, private val secureStore: SecureStore) {
    private val appContext = context.applicationContext
    private val preferences = appContext.getSharedPreferences("kenya_eye_config", Context.MODE_PRIVATE)
    private val firebaseAuth = FirebaseCitizenAuth(appContext, secureStore)

    var baseUrl: String
        get() {
            val stored = preferences.getString("api_base_url", BuildConfig.API_BASE_URL)
                ?: BuildConfig.API_BASE_URL
            return runCatching { validateBaseUrl(stored) }
                .getOrElse { validateBaseUrl(BuildConfig.API_BASE_URL) }
        }
        set(value) {
            preferences.edit().putString("api_base_url", validateBaseUrl(value)).apply()
        }

    var firebaseApiKey: String
        get() = firebaseAuth.apiKey
        set(value) { firebaseAuth.apiKey = value }

    var firebaseAppId: String
        get() = firebaseAuth.appId
        set(value) { firebaseAuth.appId = value }

    var firebaseProjectId: String
        get() = firebaseAuth.projectId
        set(value) { firebaseAuth.projectId = value }

    /** OAuth web client ID on Android; the iOS client ID is used on Apple platforms. */
    var firebaseClientId: String
        get() = firebaseAuth.clientId
        set(value) { firebaseAuth.clientId = value }

    fun googleSignInIntent(activity: Activity): Intent = firebaseAuth.signInIntent(activity)

    fun completeGoogleSignIn(data: Intent?): String = firebaseAuth.completeGoogleSignIn(data)

    fun getObject(path: String, query: Map<String, String> = emptyMap(), auth: Auth = Auth.NONE): JSONObject =
        request(path, "GET", query = query, auth = auth) as? JSONObject
            ?: throw ApiException("Unexpected API response")

    fun getArray(path: String, query: Map<String, String> = emptyMap(), auth: Auth = Auth.NONE): JSONArray =
        request(path, "GET", query = query, auth = auth) as? JSONArray
            ?: throw ApiException("Unexpected API response")

    fun postJson(path: String, body: JSONObject, auth: Auth = Auth.CITIZEN): JSONObject =
        request(path, "POST", json = body, auth = auth) as? JSONObject
            ?: throw ApiException("Unexpected API response")

    fun patchJson(path: String, body: JSONObject, auth: Auth = Auth.ADMIN): JSONObject =
        request(path, "PATCH", json = body, auth = auth) as? JSONObject
            ?: throw ApiException("Unexpected API response")

    fun postMultipart(
        path: String,
        fields: Map<String, String>,
        media: List<MediaUpload>,
        auth: Auth = Auth.CITIZEN,
    ): JSONObject = postMultipart(path, fields, media, auth, retryRefresh = true)

    private fun postMultipart(
        path: String,
        fields: Map<String, String>,
        media: List<MediaUpload>,
        auth: Auth,
        retryRefresh: Boolean,
    ): JSONObject {
        val token = tokenFor(auth)
        if (auth != Auth.NONE && token.isNullOrBlank()) {
            val message = if (auth == Auth.ADMIN) "Admin sign-in required" else "Citizen sign-in required"
            throw ApiException(message, 401)
        }
        val boundary = "----KenyaEye${System.currentTimeMillis()}"
        val connection = open(apiUrl(path), "POST")
        try {
            connection.setRequestProperty("Accept", "application/json")
            connection.setRequestProperty("Content-Type", "multipart/form-data; boundary=$boundary")
            if (token != null) connection.setRequestProperty("Authorization", "Bearer $token")
            connection.doOutput = true
            connection.setChunkedStreamingMode(8192)
            DataOutputStream(connection.outputStream).use { output ->
                for ((name, value) in fields) {
                    output.writeBoundary(boundary)
                    output.writeText("Content-Disposition: form-data; name=\"$name\"\r\n\r\n")
                    output.writeText(value)
                    output.writeText("\r\n")
                }
                for (item in media) {
                    if (!item.file.isFile || item.file.length() == 0L) {
                        throw ApiException("Empty media file: ${item.file.name}")
                    }
                    val safeName = item.file.name.replace("\"", "").replace("\r", "").replace("\n", "")
                    output.writeBoundary(boundary)
                    output.writeText("Content-Disposition: form-data; name=\"media\"; filename=\"$safeName\"\r\n")
                    output.writeText("Content-Type: ${item.mimeType}\r\n\r\n")
                    FileInputStream(item.file).use { input ->
                        val buffer = ByteArray(16 * 1024)
                        while (true) {
                            val count = input.read(buffer)
                            if (count < 0) break
                            output.write(buffer, 0, count)
                        }
                    }
                    output.writeText("\r\n")
                }
                output.writeText("--$boundary--\r\n")
                output.flush()
            }
            val status = connection.responseCode
            if (status == 401 && auth == Auth.CITIZEN && retryRefresh && refreshCitizenToken()) {
                return postMultipart(path, fields, media, auth, retryRefresh = false)
            }
            return parseResponse(connection) as? JSONObject
                ?: throw ApiException("Unexpected API response")
        } catch (error: ApiException) {
            throw error
        } catch (error: Exception) {
            throw ApiException("Could not upload media. Check your connection and try again.")
        } finally {
            connection.disconnect()
        }
    }

    /** Downloads public or admin-protected media using the appropriate bearer token. */
    fun download(url: String, auth: Auth = Auth.NONE): ByteArray {
        val token = requiredToken(auth)
        val connection = open(resolveMediaUrl(url, auth), "GET")
        try {
            if (token != null) connection.setRequestProperty("Authorization", "Bearer $token")
            val status = connection.responseCode
            val bytes = readBytes(
                if (status >= 400) connection.errorStream else connection.inputStream,
                if (status in 200..299) MAX_IN_MEMORY_MEDIA_BYTES else MAX_ERROR_BYTES,
            )
            if (status !in 200..299) throw ApiException("Media request failed ($status)", status)
            return bytes
        } catch (error: ApiException) {
            throw error
        } catch (_: Exception) {
            throw ApiException("Could not download media. Check your connection.")
        } finally {
            connection.disconnect()
        }
    }

    /** Stream a media response to a cache file instead of holding a video in memory. */
    fun downloadToFile(url: String, destination: File, auth: Auth = Auth.NONE) {
        val token = requiredToken(auth)
        val connection = open(resolveMediaUrl(url, auth), "GET")
        var temporary: File? = null
        try {
            if (token != null) connection.setRequestProperty("Authorization", "Bearer $token")
            val status = connection.responseCode
            if (status !in 200..299) {
                val bytes = readBytes(connection.errorStream, MAX_ERROR_BYTES)
                throw ApiException(errorMessage(bytes, status), status)
            }
            if (connection.contentLengthLong > MAX_FILE_MEDIA_BYTES) {
                throw ApiException("Media file exceeds the permitted download size")
            }
            val parent = destination.absoluteFile.parentFile
                ?: throw ApiException("Invalid media destination")
            if (!parent.exists() && !parent.mkdirs()) {
                throw ApiException("Could not create media cache directory")
            }
            val tempFile = File.createTempFile("kenya-eye-", ".part", parent)
            temporary = tempFile
            connection.inputStream.use { input ->
                tempFile.outputStream().use { output ->
                    val buffer = ByteArray(16 * 1024)
                    var total = 0L
                    while (true) {
                        val count = input.read(buffer)
                        if (count < 0) break
                        total += count
                        if (total > MAX_FILE_MEDIA_BYTES) {
                            throw ApiException("Media file exceeds the permitted download size")
                        }
                        output.write(buffer, 0, count)
                    }
                }
            }
            try {
                Files.move(
                    tempFile.toPath(), destination.toPath(),
                    StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE,
                )
            } catch (_: AtomicMoveNotSupportedException) {
                Files.move(tempFile.toPath(), destination.toPath(), StandardCopyOption.REPLACE_EXISTING)
            }
            temporary = null
        } catch (error: ApiException) {
            throw error
        } catch (_: Exception) {
            throw ApiException("Could not download media. Check your connection.")
        } finally {
            temporary?.delete()
            connection.disconnect()
        }
    }

    fun adminLogin(password: String): String {
        val response = request(
            "/auth/admin-login",
            "POST",
            json = JSONObject().put("password", password),
            auth = Auth.NONE,
        ) as? JSONObject ?: throw ApiException("Unexpected sign-in response")
        val token = response.optString("token")
        if (token.isBlank()) throw ApiException("The server did not return an admin token")
        secureStore.saveAdminToken(token)
        return token
    }

    fun clearCitizenSession() = firebaseAuth.clearCitizenSession()
    fun clearAdminSession() = secureStore.clearAdmin()
    fun hasCitizenSession(): Boolean = firebaseAuth.hasCitizenSession()
    fun hasAdminSession(): Boolean = !secureStore.adminToken().isNullOrBlank()

    private fun tokenFor(auth: Auth): String? = when (auth) {
        Auth.NONE -> null
        Auth.CITIZEN -> firebaseAuth.citizenToken()
        Auth.ADMIN -> secureStore.adminToken()
    }

    private fun request(
        path: String,
        method: String,
        query: Map<String, String> = emptyMap(),
        json: JSONObject? = null,
        auth: Auth = Auth.NONE,
        retryRefresh: Boolean = true,
    ): Any {
        val token = tokenFor(auth)
        if (auth != Auth.NONE && token.isNullOrBlank()) {
            val message = if (auth == Auth.ADMIN) "Admin sign-in required" else "Citizen sign-in required"
            throw ApiException(message, 401)
        }
        val connection = open(apiUrl(path, query), method)
        try {
            connection.setRequestProperty("Accept", "application/json")
            if (token != null) connection.setRequestProperty("Authorization", "Bearer $token")
            if (json != null) {
                val bytes = json.toString().toByteArray(Charsets.UTF_8)
                connection.doOutput = true
                connection.setRequestProperty("Content-Type", "application/json")
                connection.setFixedLengthStreamingMode(bytes.size)
                connection.outputStream.use { it.write(bytes) }
            }
            val status = connection.responseCode
            if (status == 401 && auth == Auth.CITIZEN && retryRefresh && refreshCitizenToken()) {
                return request(path, method, query, json, auth, retryRefresh = false)
            }
            val bytes = readBytes(if (status >= 400) connection.errorStream else connection.inputStream)
            if (status !in 200..299) throw ApiException(errorMessage(bytes, status), status)
            if (bytes.isEmpty()) return JSONObject()
            val text = String(bytes, Charsets.UTF_8).trim()
            return when {
                text.startsWith("[") -> JSONArray(text)
                text.startsWith("{") -> JSONObject(text)
                else -> throw ApiException("The API returned an invalid response")
            }
        } catch (error: ApiException) {
            throw error
        } catch (_: Exception) {
            throw ApiException("Cannot reach the API server. Check the API URL and your connection.")
        } finally {
            connection.disconnect()
        }
    }

    private fun refreshCitizenToken(): Boolean = firebaseAuth.refreshCitizenToken()

    private fun open(url: String, method: String): HttpURLConnection {
        val connection = URL(url).openConnection() as HttpURLConnection
        connection.requestMethod = method
        connection.connectTimeout = 20_000
        connection.readTimeout = 45_000
        // Never forward Authorization through an implicit redirect.
        connection.instanceFollowRedirects = false
        return connection
    }

    private fun apiUrl(path: String, query: Map<String, String> = emptyMap()): String {
        val suffix = query.entries.joinToString("&") { (key, value) -> "${encode(key)}=${encode(value)}" }
        return baseUrl + path + if (suffix.isEmpty()) "" else "?$suffix"
    }

    private fun validateBaseUrl(value: String): String {
        require(value.isNotBlank() && value.length <= 2_048) { "Invalid API base URL" }
        val parsed = URL(value.trim().trimEnd('/'))
        val localHttp = BuildConfig.DEBUG && parsed.protocol == "http:" &&
            parsed.host.lowercase() in setOf("localhost", "127.0.0.1")
        require(parsed.protocol == "https:" || localHttp) { "API URL must use HTTPS" }
        require(parsed.userInfo == null && parsed.query == null && parsed.ref == null) {
            "API URL must not contain credentials, query parameters or fragments"
        }
        return parsed.toString().trimEnd('/')
    }

    private fun resolveMediaUrl(raw: String, auth: Auth): String {
        try {
            if (raw.isBlank() || raw.length > 4_096) {
                throw ApiException("Invalid media URL")
            }
            val normalized = baseUrl
            val resolved = when {
                raw.startsWith("/api/") && normalized.endsWith("/api") -> normalized.removeSuffix("/api") + raw
                raw.startsWith("/") -> normalized + raw
                else -> URL(URL("$normalized/"), raw).toString()
            }
            val parsed = URL(resolved)
            val configured = URL(normalized)
            val localHttp = BuildConfig.DEBUG && parsed.protocol == "http:" &&
                parsed.host.lowercase() in setOf("localhost", "127.0.0.1")
            if (parsed.protocol != "https:" && !localHttp) {
                throw ApiException("Insecure media URL rejected")
            }
            if (parsed.userInfo != null || parsed.ref != null || parsed.host.isBlank()) {
                throw ApiException("Unsafe media URL rejected")
            }
            if (auth != Auth.NONE && (
                !parsed.protocol.equals(configured.protocol, ignoreCase = true) ||
                    !parsed.host.equals(configured.host, ignoreCase = true) ||
                    parsed.port != configured.port
            )) {
                throw ApiException("Authenticated media must use the configured API origin")
            }
            return parsed.toString()
        } catch (error: ApiException) {
            throw error
        } catch (_: Exception) {
            throw ApiException("Invalid media URL")
        }
    }

    private fun requiredToken(auth: Auth): String? {
        if (auth == Auth.NONE) return null
        return tokenFor(auth)?.takeIf { it.isNotBlank() }
            ?: throw ApiException(if (auth == Auth.ADMIN) "Admin sign-in required" else "Citizen sign-in required", 401)
    }

    private fun parseResponse(connection: HttpURLConnection): Any {
        val status = connection.responseCode
        val bytes = readBytes(if (status >= 400) connection.errorStream else connection.inputStream)
        if (status !in 200..299) throw ApiException(errorMessage(bytes, status), status)
        if (bytes.isEmpty()) return JSONObject()
        val text = String(bytes, Charsets.UTF_8).trim()
        return if (text.startsWith("[")) JSONArray(text) else JSONObject(text)
    }

    private fun errorMessage(bytes: ByteArray, status: Int): String {
        val fallback = "Request failed ($status)"
        if (bytes.isEmpty()) return fallback
        return try {
            val body = JSONObject(String(bytes, Charsets.UTF_8))
            when (val message = body.opt("message") ?: body.opt("error")) {
                is JSONArray -> (0 until message.length()).joinToString(", ") { message.get(it).toString() }
                null -> fallback
                else -> message.toString()
            }
        } catch (_: Exception) {
            fallback
        }
    }

    private fun readBytes(
        stream: java.io.InputStream?,
        maxBytes: Long = MAX_RESPONSE_BYTES,
    ): ByteArray {
        if (stream == null) return ByteArray(0)
        return stream.use { input ->
            val output = java.io.ByteArrayOutputStream()
            val buffer = ByteArray(8 * 1024)
            var total = 0L
            while (true) {
                val count = input.read(buffer)
                if (count < 0) break
                total += count
                if (total > maxBytes) throw ApiException("Response exceeds the permitted size")
                output.write(buffer, 0, count)
            }
            output.toByteArray()
        }
    }

    private companion object {
        const val MAX_RESPONSE_BYTES = 2L * 1024 * 1024
        const val MAX_ERROR_BYTES = 64L * 1024
        const val MAX_IN_MEMORY_MEDIA_BYTES = 50L * 1024 * 1024
        const val MAX_FILE_MEDIA_BYTES = 512L * 1024 * 1024
    }

    private fun encode(value: String): String = URLEncoder.encode(value, "UTF-8").replace("+", "%20")

    private fun DataOutputStream.writeBoundary(boundary: String) {
        writeText("--$boundary\r\n")
    }

    private fun DataOutputStream.writeText(value: String) {
        write(value.toByteArray(Charsets.UTF_8))
    }
}
