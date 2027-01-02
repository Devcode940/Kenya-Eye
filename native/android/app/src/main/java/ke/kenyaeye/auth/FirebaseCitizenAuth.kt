package ke.kenyaeye.auth

import android.app.Activity
import android.content.Context
import android.content.Intent
import com.google.android.gms.auth.api.signin.GoogleSignIn
import com.google.android.gms.auth.api.signin.GoogleSignInOptions
import com.google.android.gms.common.api.ApiException
import com.google.android.gms.tasks.Tasks
import com.google.firebase.FirebaseApp
import com.google.firebase.FirebaseOptions
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.auth.GoogleAuthProvider
import ke.kenyaeye.BuildConfig

/**
 * Firebase Google sign-in for native citizens. The configuration values are
 * public client values from the Firebase console, not server credentials.
 * The backend verifies the resulting Firebase ID token before attribution.
 */
class FirebaseCitizenAuth(context: Context, private val secureStore: SecureStore) {
    private val appContext = context.applicationContext
    private val preferences = appContext.getSharedPreferences("kenya_eye_config", Context.MODE_PRIVATE)

    var apiKey: String
        get() = preferences.getString("firebase_api_key", BuildConfig.FIREBASE_API_KEY)?.trim() ?: ""
        set(value) {
            preferences.edit().putString("firebase_api_key", value.trim()).apply()
        }

    var appId: String
        get() = preferences.getString("firebase_app_id", BuildConfig.FIREBASE_APP_ID)?.trim() ?: ""
        set(value) {
            preferences.edit().putString("firebase_app_id", value.trim()).apply()
        }

    var projectId: String
        get() = preferences.getString("firebase_project_id", BuildConfig.FIREBASE_PROJECT_ID)?.trim() ?: ""
        set(value) {
            preferences.edit().putString("firebase_project_id", value.trim()).apply()
        }

    /** Android uses the OAuth web client ID; iOS uses its iOS client ID. */
    var clientId: String
        get() = preferences.getString("firebase_client_id", BuildConfig.FIREBASE_CLIENT_ID)?.trim() ?: ""
        set(value) {
            preferences.edit().putString("firebase_client_id", value.trim()).apply()
        }

    private data class Configuration(
        val apiKey: String,
        val appId: String,
        val projectId: String,
        val clientId: String,
    ) {
        val isComplete: Boolean
            get() = apiKey.isNotEmpty() && appId.isNotEmpty() && projectId.isNotEmpty() && clientId.isNotEmpty()
    }

    private fun configuration(): Configuration? {
        val value = Configuration(apiKey, appId, projectId, clientId)
        return value.takeIf { it.isComplete }
    }

    private fun requireConfiguration(): Configuration = configuration()
        ?: throw IllegalStateException(
            "Configure Firebase API key, App ID, project ID, and Google client ID in Account first",
        )

    private fun appName(configuration: Configuration): String =
        "kenya_eye_native_" + configuration.projectId.map { if (it.isLetterOrDigit()) it else '_' }.joinToString("")

    private fun firebaseAuth(configuration: Configuration): FirebaseAuth {
        val name = appName(configuration)
        val app = FirebaseApp.getApps(appContext).firstOrNull { it.name == name }
            ?: run {
                val options = FirebaseOptions.Builder()
                    .setApplicationId(configuration.appId)
                    .setApiKey(configuration.apiKey)
                    .setProjectId(configuration.projectId)
                    .build()
                FirebaseApp.initializeApp(appContext, options, name)
                    ?: throw IllegalStateException("Could not initialize Firebase")
            }
        return FirebaseAuth.getInstance(app)
    }

    private fun googleOptions(configuration: Configuration): GoogleSignInOptions =
        GoogleSignInOptions.Builder(GoogleSignInOptions.DEFAULT_SIGN_IN)
            .requestIdToken(configuration.clientId)
            .requestEmail()
            .build()

    /** Launch Google's native sign-in UI; the result is completed below. */
    fun signInIntent(activity: Activity): Intent {
        val configuration = requireConfiguration()
        firebaseAuth(configuration)
        return GoogleSignIn.getClient(activity, googleOptions(configuration)).signInIntent
    }

    /** Called on the API executor after Google returns from its activity. */
    fun completeGoogleSignIn(data: Intent?): String {
        val configuration = requireConfiguration()
        val resultIntent = data
            ?: throw IllegalStateException("Google sign-in result was empty")
        val account = try {
            GoogleSignIn.getSignedInAccountFromIntent(resultIntent).getResult(ApiException::class.java)
        } catch (error: ApiException) {
            throw IllegalStateException("Google sign-in was cancelled or failed: ${error.message}", error)
        }
        val googleIdToken = account.idToken
            ?: throw IllegalStateException("Google did not return an ID token")
        val credential = GoogleAuthProvider.getCredential(googleIdToken, null)
        val result = Tasks.await(firebaseAuth(configuration).signInWithCredential(credential))
        val user = result.user ?: throw IllegalStateException("Firebase did not return a signed-in user")
        val idToken = Tasks.await(user.getIdToken(true)).token
            ?: throw IllegalStateException("Firebase did not return an ID token")
        secureStore.saveCitizenTokens(idToken, null)
        return idToken
    }

    /** Return a cached token, or ask Firebase to refresh it on a background thread. */
    fun citizenToken(): String? {
        val configuration = configuration() ?: return null
        val auth = try {
            firebaseAuth(configuration)
        } catch (_: Exception) {
            return null
        }
        val user = auth.currentUser ?: return secureStore.citizenAccessToken()
        return try {
            val token = Tasks.await(user.getIdToken(false)).token
            if (!token.isNullOrBlank()) {
                secureStore.saveCitizenTokens(token, null)
                token
            } else {
                secureStore.citizenAccessToken()
            }
        } catch (_: Exception) {
            secureStore.citizenAccessToken()
        }
    }

    /** Force a Firebase refresh after the API rejects an expired ID token. */
    fun refreshCitizenToken(): Boolean {
        val configuration = configuration() ?: return false
        val user = try {
            firebaseAuth(configuration).currentUser
        } catch (_: Exception) {
            null
        } ?: return false
        return try {
            val token = Tasks.await(user.getIdToken(true)).token
            if (token.isNullOrBlank()) return false
            secureStore.saveCitizenTokens(token, null)
            true
        } catch (_: Exception) {
            false
        }
    }

    fun hasCitizenSession(): Boolean {
        if (configuration() == null) return false
        return !secureStore.citizenAccessToken().isNullOrBlank() ||
            try {
                firebaseAuth(requireConfiguration()).currentUser != null
            } catch (_: Exception) {
                false
            }
    }

    fun clearCitizenSession() {
        try {
            configuration()?.let { firebaseAuth(it).signOut() }
        } catch (_: Exception) {
            // Local sign-out must still clear the stored bearer token.
        }
        try {
            GoogleSignIn.getClient(appContext, googleOptions(requireConfiguration())).signOut()
        } catch (_: Exception) {
            // Google's local session may already be absent.
        }
        secureStore.clearCitizen()
    }
}
