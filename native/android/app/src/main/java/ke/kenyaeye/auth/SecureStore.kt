package ke.kenyaeye.auth

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * Stores bearer tokens in Android Keystore. Ordinary SharedPreferences contain
 * only the encrypted payload; the AES key never leaves the Keystore.
 */
class SecureStore(context: Context) {
    private val preferences = context.getSharedPreferences("kenya_eye_secure", Context.MODE_PRIVATE)
    private val keyStore = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
    private val keyAlias = "ke.kenyaeye.token-v1"
    private val ivSize = 12

    private fun key(): SecretKey {
        if (keyStore.containsAlias(keyAlias)) return keyStore.getKey(keyAlias, null) as SecretKey
        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        val specification = KeyGenParameterSpec.Builder(
            keyAlias,
            KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT,
        )
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .build()
        generator.init(specification)
        return generator.generateKey()
    }

    private fun encrypt(value: String): String {
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, key())
        val encrypted = cipher.doFinal(value.toByteArray(Charsets.UTF_8))
        val payload = cipher.iv + encrypted
        return Base64.encodeToString(payload, Base64.NO_WRAP)
    }

    private fun decrypt(value: String): String {
        val payload = Base64.decode(value, Base64.NO_WRAP)
        require(payload.size > ivSize) { "invalid encrypted token" }
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, payload.copyOfRange(0, ivSize)))
        return String(cipher.doFinal(payload.copyOfRange(ivSize, payload.size)), Charsets.UTF_8)
    }

    private fun read(key: String): String? {
        val encrypted = preferences.getString(key, null) ?: return null
        return try {
            decrypt(encrypted)
        } catch (_: Exception) {
            preferences.edit().remove(key).apply()
            null
        }
    }

    private fun write(key: String, value: String?) {
        preferences.edit().putString(key, value?.let { encrypt(it) }).apply()
    }

    fun saveCitizenTokens(accessToken: String, refreshToken: String?) {
        preferences.edit()
            .putString("citizen_access", encrypt(accessToken))
            .putString("citizen_refresh", refreshToken?.let { encrypt(it) })
            .apply()
    }

    fun citizenAccessToken(): String? = read("citizen_access")
    fun citizenRefreshToken(): String? = read("citizen_refresh")

    fun saveAdminToken(token: String) = write("admin_access", token)
    fun adminToken(): String? = read("admin_access")

    fun clearCitizen() {
        preferences.edit().remove("citizen_access").remove("citizen_refresh").apply()
    }

    fun clearAdmin() = preferences.edit().remove("admin_access").apply()
}
