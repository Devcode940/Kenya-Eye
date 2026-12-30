# Kenya-Eye for iOS

A fully native Swift + SwiftUI application. It uses `URLSession`, Keychain, SwiftUI, UIKit document picking, and AVKit; it does not contain a web view or React Native/Flutter runtime.

## Run

Open `KenyaEye.xcodeproj` in Xcode 16 or later, select a development team, and run on iOS 17+ simulator or device. Firebase Auth, Firebase Core, and Google Sign-In are referenced through Swift Package Manager; resolve packages in Xcode before building.

The default API is `https://kenya-eye.vercel.app/api`. For the iOS simulator's host API, use `http://localhost:4000/api` in the Account screen or set `KenyaEyeAPIBaseURL` in `KenyaEye/Info.plist`. Local networking is enabled for development; use HTTPS in production.

## Firebase Google citizen sign-in

Native citizen authentication uses Google sign-up/sign-in through Firebase Auth, not Supabase's password grant. The app exchanges Google's credential for a Firebase ID token, stores that token in Keychain, and sends it to the API. The server verifies the token with Firebase Admin. The existing web client's Supabase workflow remains a server-side backward-compatible fallback; admin password authentication is separate.

Enable Google in Firebase Authentication and register the iOS app in your Firebase project. Enter these public values in **Account**, or set them in `KenyaEye/Info.plist`:

- `KenyaEyeFirebaseAPIKey`
- `KenyaEyeFirebaseAppID` — the iOS Google App ID
- `KenyaEyeFirebaseProjectID`
- `KenyaEyeFirebaseGCMSenderID` — the Firebase project number
- `KenyaEyeFirebaseClientID` — the **iOS OAuth client ID**

No Firebase values are committed by default. The app initializes a named Firebase app with explicit public options, so a `GoogleService-Info.plist` file is not required. Never put a Firebase service-account private key in the app; configure that only on the server as documented in `.env.example`.

For Google's redirect callback, set the Xcode target build setting `FIREBASE_REVERSED_CLIENT_ID` to the iOS client's reversed client ID (the `REVERSED_CLIENT_ID` value from your Google configuration). `Info.plist` uses this setting for its URL scheme, and `KenyaEyeApp.swift` forwards the callback to Google Sign-In. Do not invent or commit this value.

Firebase ID tokens are stored in Keychain and refreshed by Firebase Auth. The admin JWT is also stored in Keychain; the admin password is not saved.

## Source layout

- `ApiClient.swift` — JSON, multipart, Firebase token use/refresh, errors, and authenticated media downloads
- `FirebaseCitizenAuth.swift` — Firebase initialization, Google sign-in, ID-token refresh, and sign-out
- `FirebaseConfiguration.swift` — public client configuration keys and loading
- `KeychainStore.swift` — Keychain token persistence
- `JSON.swift` — response decoding and provenance-preserving native views
- `Media.swift` — document picking and native image/video rendering
- `OversightScreens.swift`, `ReviewsScreens.swift`, `VoiceScreens.swift`, and `AdminAccountScreens.swift` — native workflows and moderation
