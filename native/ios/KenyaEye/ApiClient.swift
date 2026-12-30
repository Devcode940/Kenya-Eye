import Foundation
import Combine

struct MediaUpload {
    let fileURL: URL
    let mimeType: String
}

enum Auth: Equatable {
    case none
    case citizen
    case admin
}

struct APIError: LocalizedError {
    let message: String
    let status: Int?

    init(_ message: String, status: Int? = nil) {
        self.message = message
        self.status = status
    }

    var errorDescription: String? { message }
}

@MainActor
final class ApiClient: ObservableObject {
    @Published var baseURL: String {
        didSet { UserDefaults.standard.set(baseURL, forKey: "kenya_eye_api_base_url") }
    }
    @Published var firebaseAPIKey: String {
        didSet { UserDefaults.standard.set(firebaseAPIKey, forKey: FirebaseConfigurationKeys.apiKey) }
    }
    @Published var firebaseAppID: String {
        didSet { UserDefaults.standard.set(firebaseAppID, forKey: FirebaseConfigurationKeys.appID) }
    }
    @Published var firebaseProjectID: String {
        didSet { UserDefaults.standard.set(firebaseProjectID, forKey: FirebaseConfigurationKeys.projectID) }
    }
    @Published var firebaseGCMSenderID: String {
        didSet { UserDefaults.standard.set(firebaseGCMSenderID, forKey: FirebaseConfigurationKeys.gcmSenderID) }
    }
    @Published var firebaseClientID: String {
        didSet { UserDefaults.standard.set(firebaseClientID, forKey: FirebaseConfigurationKeys.clientID) }
    }

    let keychain = KeychainStore()
    let firebaseAuth = FirebaseCitizenAuth()
    private let decoder = JSONDecoder()
    private let session = URLSession.shared

    init() {
        let defaults = UserDefaults.standard
        let info = Bundle.main.infoDictionary ?? [:]
        baseURL = defaults.string(forKey: "kenya_eye_api_base_url")
            ?? info["KenyaEyeAPIBaseURL"] as? String
            ?? "https://kenya-eye.vercel.app/api"
        let firebase = FirebaseClientConfiguration.load()
        firebaseAPIKey = firebase.apiKey
        firebaseAppID = firebase.appID
        firebaseProjectID = firebase.projectID
        firebaseGCMSenderID = firebase.gcmSenderID
        firebaseClientID = firebase.clientID
    }

    func getObject(_ path: String, query: [String: String] = [:], auth: Auth = .none) async throws -> [String: JSON] {
        let data = try await request(path, method: "GET", query: query, auth: auth)
        return try decodeObject(data)
    }

    func getArray(_ path: String, query: [String: String] = [:], auth: Auth = .none) async throws -> [JSON] {
        let data = try await request(path, method: "GET", query: query, auth: auth)
        return try decodeArray(data)
    }

    func postJSON(_ path: String, fields: [String: String], auth: Auth = .citizen) async throws -> [String: JSON] {
        let body = try JSONSerialization.data(withJSONObject: fields)
        let data = try await request(path, method: "POST", body: body, contentType: "application/json", auth: auth)
        return try decodeObject(data)
    }

    func patchJSON(_ path: String, fields: [String: String], auth: Auth = .admin) async throws -> [String: JSON] {
        let body = try JSONSerialization.data(withJSONObject: fields)
        let data = try await request(path, method: "PATCH", body: body, contentType: "application/json", auth: auth)
        return try decodeObject(data)
    }

    func postMultipart(
        _ path: String,
        fields: [String: String],
        media: [MediaUpload],
        auth: Auth = .citizen
    ) async throws -> [String: JSON] {
        let boundary = "----KenyaEye\(UUID().uuidString)"
        var body = Data()
        for (name, value) in fields {
            append("--\(boundary)\r\n", to: &body)
            append("Content-Disposition: form-data; name=\"\(name)\"\r\n\r\n", to: &body)
            append(value, to: &body)
            append("\r\n", to: &body)
        }
        for item in media {
            let safeName = item.fileURL.lastPathComponent.replacingOccurrences(of: "\"", with: "")
            append("--\(boundary)\r\n", to: &body)
            append("Content-Disposition: form-data; name=\"media\"; filename=\"\(safeName)\"\r\n", to: &body)
            append("Content-Type: \(item.mimeType)\r\n\r\n", to: &body)
            body.append(try Data(contentsOf: item.fileURL))
            append("\r\n", to: &body)
        }
        append("--\(boundary)--\r\n", to: &body)
        let data = try await request(
            path,
            method: "POST",
            body: body,
            contentType: "multipart/form-data; boundary=\(boundary)",
            auth: auth
        )
        return try decodeObject(data)
    }

    func adminLogin(password: String) async throws {
        let response = try await postJSON("/auth/admin-login", fields: ["password": password], auth: .none)
        guard let token = response["token"]?.stringValue, !token.isEmpty else {
            throw APIError("The server did not return an admin token")
        }
        keychain.save("admin_access", value: token)
    }

    var firebaseConfiguration: FirebaseClientConfiguration {
        FirebaseClientConfiguration(
            apiKey: firebaseAPIKey.trimmingCharacters(in: .whitespacesAndNewlines),
            appID: firebaseAppID.trimmingCharacters(in: .whitespacesAndNewlines),
            projectID: firebaseProjectID.trimmingCharacters(in: .whitespacesAndNewlines),
            gcmSenderID: firebaseGCMSenderID.trimmingCharacters(in: .whitespacesAndNewlines),
            clientID: firebaseClientID.trimmingCharacters(in: .whitespacesAndNewlines)
        )
    }

    func signInWithGoogle() async throws {
        let token = try await firebaseAuth.signInWithGoogle(configuration: firebaseConfiguration)
        keychain.save("citizen_access", value: token)
        keychain.delete("citizen_refresh")
    }

    func clearCitizenSession() {
        firebaseAuth.signOut(configuration: firebaseConfiguration)
        keychain.delete("citizen_access")
        keychain.delete("citizen_refresh")
    }

    func clearAdminSession() { keychain.delete("admin_access") }
    func hasCitizenSession() -> Bool {
        firebaseConfiguration.isComplete && (keychain.read("citizen_access").map { !$0.isEmpty } ?? false)
    }
    func hasAdminSession() -> Bool { keychain.read("admin_access").map { !$0.isEmpty } ?? false }

    /** Download public or protected media to a local file for native image/video views. */
    func download(_ urlString: String, auth: Auth = .none, to destination: URL) async throws {
        let token = try await token(for: auth)
        var request = URLRequest(url: try resolveMediaURL(urlString))
        request.timeoutInterval = 60
        request.setValue("application/octet-stream", forHTTPHeaderField: "Accept")
        if let token { request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization") }
        let temporary: URL
        let response: URLResponse
        do {
            (temporary, response) = try await session.download(for: request)
        } catch {
            throw APIError("Could not download media. Check your connection.")
        }
        guard let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
            let status = (response as? HTTPURLResponse)?.statusCode
            throw APIError("Media request failed (\(status ?? 0))", status: status)
        }
        if FileManager.default.fileExists(atPath: destination.path) {
            try FileManager.default.removeItem(at: destination)
        }
        try FileManager.default.moveItem(at: temporary, to: destination)
    }

    private func request(
        _ path: String,
        method: String,
        query: [String: String] = [:],
        body: Data? = nil,
        contentType: String? = nil,
        auth: Auth = .none,
        retryRefresh: Bool = true
    ) async throws -> Data {
        let token = try await token(for: auth)
        var request = URLRequest(url: try apiURL(path, query: query))
        request.httpMethod = method
        request.timeoutInterval = 45
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        if let token { request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization") }
        if let contentType { request.setValue(contentType, forHTTPHeaderField: "Content-Type") }
        request.httpBody = body
        let data: Data
        let response: URLResponse
        do {
            (data, response) = try await session.data(for: request)
        } catch {
            throw APIError("Cannot reach the API server. Check the API URL and your connection.")
        }
        guard let http = response as? HTTPURLResponse else { throw APIError("Invalid API response") }
        if http.statusCode == 401 && auth == .citizen && retryRefresh && await refreshCitizenToken() {
            return try await request(path, method: method, query: query, body: body, contentType: contentType, auth: auth, retryRefresh: false)
        }
        guard (200..<300).contains(http.statusCode) else {
            throw APIError(errorMessage(data, status: http.statusCode), status: http.statusCode)
        }
        return data
    }

    private func token(for auth: Auth) async throws -> String? {
        switch auth {
        case .none: return nil
        case .citizen:
            guard firebaseConfiguration.isComplete else {
                throw APIError("Configure Firebase API key, App ID, project ID, GCM sender ID, and Google client ID in Account first")
            }
            if let stored = keychain.read("citizen_access"), !stored.isEmpty { return stored }
            do {
                if let token = try await firebaseAuth.idToken(configuration: firebaseConfiguration) {
                    keychain.save("citizen_access", value: token)
                    return token
                }
            } catch {
                // The sign-in required error below is safer than sending an
                // unverified token or exposing Firebase's internal error.
            }
            throw APIError("Citizen sign-in required", status: 401)
        case .admin:
            let token = keychain.read("admin_access")
            if token?.isEmpty == false { return token }
            throw APIError("Admin sign-in required", status: 401)
        }
    }

    @discardableResult
    private func refreshCitizenToken() async -> Bool {
        guard firebaseConfiguration.isComplete else { return false }
        do {
            guard let token = try await firebaseAuth.idToken(
                configuration: firebaseConfiguration,
                forceRefresh: true
            ) else { return false }
            keychain.save("citizen_access", value: token)
            keychain.delete("citizen_refresh")
            return true
        } catch {
            return false
        }
    }

    private func apiURL(_ path: String, query: [String: String]) throws -> URL {
        let normalized = baseURL.trimmingCharacters(in: .whitespacesAndNewlines).hasSuffix("/")
            ? String(baseURL.trimmingCharacters(in: .whitespacesAndNewlines).dropLast())
            : baseURL.trimmingCharacters(in: .whitespacesAndNewlines)
        guard var components = URLComponents(string: normalized + path) else { throw APIError("Invalid API URL") }
        if !query.isEmpty {
            components.queryItems = query.map { URLQueryItem(name: $0.key, value: $0.value) }
        }
        guard let url = components.url else { throw APIError("Invalid API URL") }
        return url
    }

    private func resolveMediaURL(_ value: String) throws -> URL {
        if let url = URL(string: value), url.scheme != nil { return url }
        let normalized = baseURL.trimmingCharacters(in: .whitespacesAndNewlines).hasSuffix("/")
            ? String(baseURL.trimmingCharacters(in: .whitespacesAndNewlines).dropLast())
            : baseURL.trimmingCharacters(in: .whitespacesAndNewlines)
        let candidate: String
        if value.hasPrefix("/api/") && normalized.hasSuffix("/api") {
            candidate = String(normalized.dropLast(4)) + value
        } else if value.hasPrefix("/") {
            candidate = normalized + value
        } else {
            candidate = normalized + "/" + value
        }
        guard let url = URL(string: candidate) else { throw APIError("Invalid media URL") }
        return url
    }

    private func decodeObject(_ data: Data) throws -> [String: JSON] {
        guard case .object(let object) = try decoder.decode(JSON.self, from: data) else {
            throw APIError("Unexpected API response")
        }
        return object
    }

    private func decodeArray(_ data: Data) throws -> [JSON] {
        guard case .array(let array) = try decoder.decode(JSON.self, from: data) else {
            throw APIError("Unexpected API response")
        }
        return array
    }

    private func errorMessage(_ data: Data, status: Int) -> String {
        guard let object = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
            return "Request failed (\(status))"
        }
        if let message = object["message"] as? String { return message }
        if let messages = object["message"] as? [Any] { return messages.map { String(describing: $0) }.joined(separator: ", ") }
        if let message = object["error"] as? String { return message }
        return "Request failed (\(status))"
    }

    private func append(_ value: String, to data: inout Data) {
        data.append(Data(value.utf8))
    }
}
