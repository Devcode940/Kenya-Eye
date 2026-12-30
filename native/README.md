# Kenya-Eye native applications

This directory contains two independent, fully native clients for the existing Kenya-Eye API:

- `android/` — Kotlin + Android platform UI (no React Native, Flutter, or WebView)
- `ios/` — Swift + SwiftUI (no React Native, Flutter, or WebView)

Both clients reuse the same backend, database, source citations, moderation rules, and public-data contract as the web application. They do not bundle or estimate county figures.

## Core native workflows

- Public statistics, all 47 counties, county details, and sourced public-debt records
- Published structured ratings/reviews and per-dimension aggregates
- Authenticated structured reviews with national/county scope, dimension scores, and optional media
- Citizen Voice proofs, complaints, comments, and national/county chat
- Authenticated media upload and protected admin previews
- Admin sign-in and moderation for reviews, Voice posts, comments, and chat

## Configuration

The default API base URL is `https://kenya-eye.vercel.app/api`. Each app has an in-app **Account** screen for changing the API URL and entering Firebase's public client configuration without rebuilding.

For a local API, use the platform-appropriate address:

- Android emulator: `http://10.0.2.2:4000/api`
- iOS simulator: `http://localhost:4000/api`
- Physical device: an HTTPS reachable API URL (or an appropriately configured local network exception)

The debug Android manifest permits cleartext traffic for local development. Release Android builds do not. iOS local networking is enabled for simulator development; production should use HTTPS.

### Citizen authentication — Firebase Google sign-in

Native citizen sign-up/sign-in uses **Google through Firebase**, not Supabase's password grant. The app exchanges Google's credential for a Firebase ID token and sends that token as the Bearer token to `/api`. The backend verifies the ID token with Firebase Admin before attributing a review, Voice post, comment, chat message, or media upload. Firebase ID tokens are refreshed by the native SDK when needed.

Enable the **Google** provider in Firebase Authentication and register the Android and iOS apps in the same Firebase project. Supply the values from that project; this repository contains no Firebase project credentials or service-account private key.

The native Account screen requests these public client values:

- Firebase API key
- Firebase App ID (the Google App ID, such as the Android/iOS app registration value)
- Firebase project ID
- Google OAuth client ID — the **web client ID on Android** and the **iOS client ID on iOS**
- Firebase project number (GCM sender ID) on iOS, required by `FirebaseOptions`

These values are client-public configuration, not secrets. Do not enter a Firebase service-account private key in either app. The server reads service-account credentials only from server environment variables.

The existing web client remains on Supabase Auth. The server accepts Firebase ID tokens and retains Supabase verification as a backward-compatible fallback for that web workflow. Admin password authentication is separate and unchanged.

For the server, configure either `FIREBASE_SERVICE_ACCOUNT` (JSON) or `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, and `FIREBASE_PRIVATE_KEY`. See `.env.example`. `FIREBASE_CHECK_REVOKED=true` can additionally check revocation on every verification.

Android uses a Keystore-backed AES key for encrypted private-preference storage; iOS uses Keychain. Plaintext tokens are not written to source files.

## Building

### Android

Open `native/android` in Android Studio with an Android SDK, or install Gradle and run:

```bash
cd native/android
gradle :app:assembleDebug
```

The app includes Firebase Auth and Google Sign-In dependencies. Optional build-time public configuration can be supplied as Gradle properties:

```bash
gradle :app:assembleDebug \
  -PKENYA_EYE_API_BASE_URL=https://kenya-eye.vercel.app/api \
  -PKENYA_EYE_FIREBASE_API_KEY=your-firebase-api-key \
  -PKENYA_EYE_FIREBASE_APP_ID=your-android-google-app-id \
  -PKENYA_EYE_FIREBASE_PROJECT_ID=your-project-id \
  -PKENYA_EYE_FIREBASE_CLIENT_ID=your-oauth-web-client-id
```

The same values can be entered in Account instead. No `google-services.json` file is required because the app initializes Firebase with these explicit public options.

### iOS

Open `native/ios/KenyaEye.xcodeproj` in Xcode 16 or later, select a development team, and run on an iOS 17+ simulator or device. The project references Firebase Auth, Firebase Core, and Google Sign-In through Swift Package Manager; let Xcode resolve packages before building.

```bash
cd native/ios
xcodebuild -project KenyaEye.xcodeproj -scheme KenyaEye \
  -destination 'platform=iOS Simulator,name=iPhone 16' \
  -resolvePackageDependencies
xcodebuild -project KenyaEye.xcodeproj -scheme KenyaEye \
  -destination 'platform=iOS Simulator,name=iPhone 16' build
```

The API and Firebase values can also be supplied in `KenyaEye/Info.plist` under `KenyaEyeAPIBaseURL`, `KenyaEyeFirebaseAPIKey`, `KenyaEyeFirebaseAppID`, `KenyaEyeFirebaseProjectID`, `KenyaEyeFirebaseGCMSenderID`, and `KenyaEyeFirebaseClientID`.

For Google's redirect back to the app, set the Xcode build setting `FIREBASE_REVERSED_CLIENT_ID` to the iOS OAuth client's **reversed client ID** (the `REVERSED_CLIENT_ID` value from your Google configuration). `Info.plist` already references that build setting, and `KenyaEyeApp` forwards the callback to Google Sign-In. Do not invent or commit this value.

## Media contract

Both clients use the existing multipart field name `media`. Accepted server formats are JPEG, PNG, WebP, MP4, and WebM; the server validates magic bytes and enforces the same file count/size limits as the web app. Service proofs require at least one file. Structured review media is optional. Pending and hidden admin media is downloaded with the admin Bearer token rather than exposed through an unauthenticated URL.

## Scope note

This is a native port of the core oversight and citizen-participation workflows, not a second data pipeline. Official records and citizen contributions remain visibly separate. Missing official values remain missing; the apps never infer county exposure, borrowing flows, or other unpublished figures.
