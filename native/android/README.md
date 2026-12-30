# Kenya-Eye for Android

A fully native Kotlin application using Android platform widgets and `HttpURLConnection`. It talks directly to the existing Kenya-Eye NestJS API.

## Run

Open this directory in Android Studio and let Gradle sync, or run `gradle :app:assembleDebug` with Android SDK 35 and JDK 17 installed. The debug variant allows HTTP for emulator development; release builds require HTTPS.

The default API is `https://kenya-eye.vercel.app/api`. For an emulator running the repository API on the host machine, use `http://10.0.2.2:4000/api` in the Account screen or set `-PKENYA_EYE_API_BASE_URL=http://10.0.2.2:4000/api`.

## Firebase Google citizen sign-in

Native citizen authentication uses Google sign-up/sign-in through Firebase Auth. The app obtains a Firebase ID token and sends it to the API; the server verifies that token with Firebase Admin. Supabase password grants are not used by this native client. The existing web client's Supabase workflow remains supported by the server as a backward-compatible fallback.

Enable Google in Firebase Authentication and register an Android app in your Firebase project. Enter these public values in **Account & configuration**, or provide them as Gradle properties:

- `KENYA_EYE_FIREBASE_API_KEY`
- `KENYA_EYE_FIREBASE_APP_ID` — the Android Google App ID
- `KENYA_EYE_FIREBASE_PROJECT_ID`
- `KENYA_EYE_FIREBASE_CLIENT_ID` — the OAuth **web client ID**

For example:

```bash
gradle :app:assembleDebug \
  -PKENYA_EYE_FIREBASE_API_KEY=your-firebase-api-key \
  -PKENYA_EYE_FIREBASE_APP_ID=your-android-google-app-id \
  -PKENYA_EYE_FIREBASE_PROJECT_ID=your-project-id \
  -PKENYA_EYE_FIREBASE_CLIENT_ID=your-oauth-web-client-id
```

No Firebase values are committed by default. The app initializes Firebase with explicit public options, so a `google-services.json` file is not required. Never put a Firebase service-account private key in the app; configure that only on the server as documented in `.env.example`.

Firebase ID tokens are encrypted with an Android Keystore AES key and refreshed by Firebase Auth. API URLs and Firebase public configuration are kept separately in private preferences. Admin sign-in continues to use the existing admin-password endpoint and is independent of citizen Google sign-in.

## Source layout

- `api/ApiClient.kt` — JSON, multipart, Firebase token use/refresh, errors, and protected-media HTTP handling
- `auth/FirebaseCitizenAuth.kt` — Firebase initialization, Google sign-in, ID-token refresh, and sign-out
- `auth/SecureStore.kt` — Keystore-backed citizen/admin token storage
- `MainActivity.kt` — native screens for oversight, debt, ratings/reviews, Citizen Voice, media, account, and moderation
