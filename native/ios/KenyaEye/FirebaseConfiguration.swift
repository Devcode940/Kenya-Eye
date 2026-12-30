import Foundation

/** Public Firebase client values; never a Firebase service-account private key. */
struct FirebaseClientConfiguration {
    let apiKey: String
    let appID: String
    let projectID: String
    let gcmSenderID: String
    /// Android uses the OAuth web client ID; iOS uses the iOS client ID.
    let clientID: String

    var isComplete: Bool {
        !apiKey.isEmpty && !appID.isEmpty && !projectID.isEmpty && !gcmSenderID.isEmpty && !clientID.isEmpty
    }

    static func load() -> FirebaseClientConfiguration {
        let defaults = UserDefaults.standard
        let info = Bundle.main.infoDictionary ?? [:]
        func value(defaultsKey: String, infoKey: String) -> String {
            defaults.string(forKey: defaultsKey)
                ?? info[infoKey] as? String
                ?? ""
        }
        return FirebaseClientConfiguration(
            apiKey: value(defaultsKey: FirebaseConfigurationKeys.apiKey, infoKey: FirebaseConfigurationKeys.infoAPIKey),
            appID: value(defaultsKey: FirebaseConfigurationKeys.appID, infoKey: FirebaseConfigurationKeys.infoAppID),
            projectID: value(defaultsKey: FirebaseConfigurationKeys.projectID, infoKey: FirebaseConfigurationKeys.infoProjectID),
            gcmSenderID: value(defaultsKey: FirebaseConfigurationKeys.gcmSenderID, infoKey: FirebaseConfigurationKeys.infoGCMSenderID),
            clientID: value(defaultsKey: FirebaseConfigurationKeys.clientID, infoKey: FirebaseConfigurationKeys.infoClientID)
        )
    }
}

enum FirebaseConfigurationKeys {
    static let apiKey = "kenya_eye_firebase_api_key"
    static let appID = "kenya_eye_firebase_app_id"
    static let projectID = "kenya_eye_firebase_project_id"
    static let gcmSenderID = "kenya_eye_firebase_gcm_sender_id"
    static let clientID = "kenya_eye_firebase_client_id"

    static let infoAPIKey = "KenyaEyeFirebaseAPIKey"
    static let infoAppID = "KenyaEyeFirebaseAppID"
    static let infoProjectID = "KenyaEyeFirebaseProjectID"
    static let infoGCMSenderID = "KenyaEyeFirebaseGCMSenderID"
    static let infoClientID = "KenyaEyeFirebaseClientID"
}
