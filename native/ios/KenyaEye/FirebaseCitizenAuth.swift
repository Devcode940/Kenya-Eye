import Foundation
import UIKit
import FirebaseCore
import FirebaseAuth
import GoogleSignIn

/** Firebase Google sign-in and ID-token refresh for the native iOS client. */
@MainActor
final class FirebaseCitizenAuth {
    private static let appNamePrefix = "kenya_eye_native_"

    private static func appName(for configuration: FirebaseClientConfiguration) -> String {
        let suffix = configuration.projectID.map { character in
            character.isLetter || character.isNumber ? String(character) : "_"
        }.joined()
        return appNamePrefix + suffix
    }

    private func app(for configuration: FirebaseClientConfiguration) throws -> FirebaseApp {
        guard configuration.isComplete else {
            throw APIError("Configure Firebase API key, App ID, project ID, GCM sender ID, and Google client ID in Account first")
        }
        let name = Self.appName(for: configuration)
        if let existing = FirebaseApp.app(name: name) { return existing }
        let options = FirebaseOptions(googleAppID: configuration.appID, gcmSenderID: configuration.gcmSenderID)
        options.apiKey = configuration.apiKey
        options.projectID = configuration.projectID
        options.clientID = configuration.clientID
        return FirebaseApp.configure(name: name, options: options)
    }

    /// Present Google's native sign-in flow and exchange its credential for a
    /// Firebase ID token. The API never receives the Google access token.
    func signInWithGoogle(configuration: FirebaseClientConfiguration) async throws -> String {
        guard configuration.isComplete else {
            throw APIError("Configure Firebase API key, App ID, project ID, GCM sender ID, and Google client ID in Account first")
        }
        guard let presentingViewController = Self.topViewController() else {
            throw APIError("Could not present Google sign-in from the current screen")
        }
        let auth = Auth.auth(app: try app(for: configuration))
        GIDSignIn.sharedInstance.configuration = GIDConfiguration(clientID: configuration.clientID)
        let signInResult: GIDSignInResult = try await withCheckedThrowingContinuation { continuation in
            GIDSignIn.sharedInstance.signIn(withPresenting: presentingViewController) { result, error in
                if let error {
                    continuation.resume(throwing: error)
                } else if let result {
                    continuation.resume(returning: result)
                } else {
                    continuation.resume(throwing: APIError("Google sign-in was cancelled"))
                }
            }
        }
        guard let googleIDToken = signInResult.user.idToken?.tokenString else {
            throw APIError("Google did not return an ID token")
        }
        let credential = GoogleAuthProvider.credential(
            withIDToken: googleIDToken,
            accessToken: signInResult.user.accessToken.tokenString
        )
        let authResult: AuthDataResult = try await withCheckedThrowingContinuation { continuation in
            auth.signIn(with: credential) { result, error in
                if let error {
                    continuation.resume(throwing: error)
                } else if let result {
                    continuation.resume(returning: result)
                } else {
                    continuation.resume(throwing: APIError("Firebase sign-in failed"))
                }
            }
        }
        guard authResult.user != nil else {
            throw APIError("Firebase did not return a signed-in user")
        }
        guard let token = try await idToken(configuration: configuration, forceRefresh: true) else {
            throw APIError("Firebase did not return an ID token")
        }
        return token
    }

    /** Return nil when there is no Firebase user; refresh when requested. */
    func idToken(
        configuration: FirebaseClientConfiguration,
        forceRefresh: Bool = false
    ) async throws -> String? {
        let auth = Auth.auth(app: try app(for: configuration))
        guard let user = auth.currentUser else { return nil }
        return try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<String?, Error>) in
            user.getIDTokenResult(forcingRefresh: forceRefresh) { result, error in
                if let error {
                    continuation.resume(throwing: error)
                } else {
                    continuation.resume(returning: result?.tokenString)
                }
            }
        }
    }

    func signOut(configuration: FirebaseClientConfiguration) {
        GIDSignIn.sharedInstance.signOut()
        guard configuration.isComplete,
              let app = FirebaseApp.app(name: Self.appName(for: configuration)) else { return }
        Auth.auth(app: app).signOut()
    }

    private static func topViewController() -> UIViewController? {
        guard let scene = UIApplication.shared.connectedScenes
            .compactMap({ $0 as? UIWindowScene })
            .first(where: { $0.activationState == .foregroundActive }) else { return nil }
        let root = scene.windows.first(where: { $0.isKeyWindow })?.rootViewController
            ?? scene.windows.first?.rootViewController
        guard let root else { return nil }
        return topViewController(root)
    }

    private static func topViewController(_ controller: UIViewController) -> UIViewController {
        if let presented = controller.presentedViewController {
            return topViewController(presented)
        }
        if let navigation = controller as? UINavigationController,
           let visible = navigation.visibleViewController {
            return topViewController(visible)
        }
        if let tab = controller as? UITabBarController,
           let selected = tab.selectedViewController {
            return topViewController(selected)
        }
        return controller
    }
}
