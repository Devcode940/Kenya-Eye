import SwiftUI

struct AdminView: View {
    @EnvironmentObject private var api: ApiClient
    @State private var adminSignedIn = false
    @State private var password = ""
    @State private var reviews: [JSON]?
    @State private var posts: [JSON]?
    @State private var comments: [JSON]?
    @State private var chat: [JSON]?
    @State private var errorMessage: String?

    var body: some View {
        List {
            if !adminSignedIn {
                Section("Admin sign-in") {
                    Text("Use the existing Kenya-Eye admin password. Moderation routes remain protected by the API.")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                    SecureField("Admin password", text: $password)
                    Button("Sign in") { Task { await login() } }
                    if let errorMessage { Text(errorMessage).foregroundStyle(.red) }
                }
            } else {
                Section {
                    Button("Sign out of admin") {
                        api.clearAdminSession()
                        adminSignedIn = false
                        reviews = nil
                        posts = nil
                        comments = nil
                        chat = nil
                    }
                }
                if let errorMessage { Text(errorMessage).foregroundStyle(.red) }
                Section("Structured reviews") {
                    if let reviews, !reviews.isEmpty {
                        ForEach(Array(reviews.enumerated()), id: \.offset) { _, review in
                            AdminModerationRow(
                                row: review,
                                path: "/reviews/admin/reviews/\(review["id"]?.stringValue ?? "")",
                                showPending: true,
                                onUpdated: { await load() }
                            )
                        }
                    } else {
                        Text("No structured reviews in the moderation queue.")
                    }
                }
                Section("Citizen Voice posts") {
                    if let posts, !posts.isEmpty {
                        ForEach(Array(posts.enumerated()), id: \.offset) { _, post in
                            AdminModerationRow(
                                row: post,
                                path: "/voice/posts/\(post["id"]?.stringValue ?? "")",
                                showPending: false,
                                onUpdated: { await load() }
                            )
                        }
                    } else {
                        Text("No Voice posts in the moderation queue.")
                    }
                }
                Section("Comments") {
                    if let comments, !comments.isEmpty {
                        ForEach(Array(comments.enumerated()), id: \.offset) { _, comment in
                            AdminModerationRow(
                                row: comment,
                                path: "/voice/comments/\(comment["id"]?.stringValue ?? "")",
                                showPending: false,
                                onUpdated: { await load() }
                            )
                        }
                    } else {
                        Text("No comments in the moderation queue.")
                    }
                }
                Section("Chat") {
                    if let chat, !chat.isEmpty {
                        ForEach(Array(chat.enumerated()), id: \.offset) { _, message in
                            AdminModerationRow(
                                row: message,
                                path: "/voice/chat/\(message["id"]?.stringValue ?? "")",
                                showPending: false,
                                onUpdated: { await load() }
                            )
                        }
                    } else {
                        Text("No chat messages in the moderation queue.")
                    }
                }
            }
        }
        .navigationTitle("Admin moderation")
        .task {
            adminSignedIn = api.hasAdminSession()
            if adminSignedIn { await load() }
        }
    }

    private func login() async {
        do {
            try await api.adminLogin(password: password)
            password = ""
            adminSignedIn = true
            errorMessage = nil
            await load()
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    private func load() async {
        errorMessage = nil
        var failures: [String] = []
        do { reviews = try await api.getArray("/reviews/admin/reviews", auth: .admin) }
        catch { failures.append("Reviews: \(error.localizedDescription)") }
        do { posts = try await api.getArray("/voice/admin/posts", auth: .admin) }
        catch { failures.append("Posts: \(error.localizedDescription)") }
        do { comments = try await api.getArray("/voice/admin/comments", auth: .admin) }
        catch { failures.append("Comments: \(error.localizedDescription)") }
        do { chat = try await api.getArray("/voice/admin/chat", auth: .admin) }
        catch { failures.append("Chat: \(error.localizedDescription)") }
        if !failures.isEmpty { errorMessage = failures.joined(separator: "\n") }
    }
}

private struct AdminModerationRow: View {
    let row: JSON
    let path: String
    let showPending: Bool
    let onUpdated: () async -> Void
    @EnvironmentObject private var api: ApiClient
    @State private var errorMessage: String?
    @State private var isUpdating = false

    var body: some View {
        NativeCard {
            VStack(alignment: .leading, spacing: 8) {
                if let title = row["title"]?.stringValue {
                    Text(title).font(.headline)
                }
                JSONView(value: row)
                if let media = row["media"]?.arrayValue {
                    ForEach(Array(media.enumerated()), id: \.offset) { _, item in
                        MediaView(item: item, isProtected: true)
                    }
                }
                if let errorMessage { Text(errorMessage).foregroundStyle(.red).font(.caption) }
                HStack(spacing: 12) {
                    if row["status"]?.stringValue != "published" {
                        Button("Publish") { Task { await update("published") } }
                            .disabled(isUpdating)
                    }
                    if row["status"]?.stringValue != "hidden" {
                        Button("Hide", role: .destructive) { Task { await update("hidden") } }
                            .disabled(isUpdating)
                    }
                    if showPending && row["status"]?.stringValue != "pending" {
                        Button("Return to pending") { Task { await update("pending") } }
                            .disabled(isUpdating)
                    }
                }
                if isUpdating { ProgressView("Updating…") }
            }
        }
    }

    private func update(_ status: String) async {
        isUpdating = true
        defer { isUpdating = false }
        do {
            _ = try await api.patchJSON(path, fields: ["status": status])
            await onUpdated()
        } catch {
            errorMessage = error.localizedDescription
        }
    }
}

struct AccountView: View {
    @EnvironmentObject private var api: ApiClient
    @State private var apiURL = ""
    @State private var firebaseAPIKey = ""
    @State private var firebaseAppID = ""
    @State private var firebaseProjectID = ""
    @State private var firebaseGCMSenderID = ""
    @State private var firebaseClientID = ""
    @State private var adminPassword = ""
    @State private var statusMessage: String?
    @State private var errorMessage: String?
    @State private var isWorking = false

    var body: some View {
        Form {
            Section("API and public Firebase configuration") {
                TextField("API base URL", text: $apiURL)
                TextField("Firebase API key (public)", text: $firebaseAPIKey)
                TextField("Firebase App ID (Google App ID)", text: $firebaseAppID)
                TextField("Firebase project ID", text: $firebaseProjectID)
                TextField("Firebase project number (GCM sender ID)", text: $firebaseGCMSenderID)
                TextField("Google OAuth client ID", text: $firebaseClientID)
                Text("On iOS, use the iOS OAuth client ID and add its reversed client ID as a URL scheme. These are public client values, not service-account credentials.")
                    .font(.caption)
                    .foregroundStyle(.secondary)
                Button("Save configuration") {
                    api.baseURL = apiURL
                    api.firebaseAPIKey = firebaseAPIKey
                    api.firebaseAppID = firebaseAppID
                    api.firebaseProjectID = firebaseProjectID
                    api.firebaseGCMSenderID = firebaseGCMSenderID
                    api.firebaseClientID = firebaseClientID
                    statusMessage = "Configuration saved"
                    errorMessage = nil
                }
            }
            Section("Citizen sign-in") {
                Text(api.hasCitizenSession() ? "Citizen session available" : "No citizen session — public browsing still works")
                    .font(.caption)
                    .foregroundStyle(.secondary)
                Text("Sign up or sign in with Google using Firebase. The backend verifies the Firebase ID token before attributing contributions.")
                    .font(.caption)
                    .foregroundStyle(.secondary)
                Button(isWorking ? "Working…" : "Sign in with Google") { Task { await citizenLogin() } }
                    .disabled(isWorking)
                Button("Sign out citizen") {
                    api.clearCitizenSession()
                    statusMessage = "Citizen session cleared"
                }
            }
            Section("Admin sign-in") {
                Text(api.hasAdminSession() ? "Admin session available" : "No admin session")
                    .font(.caption)
                    .foregroundStyle(.secondary)
                SecureField("Admin password", text: $adminPassword)
                Button(isWorking ? "Working…" : "Sign in admin") { Task { await adminLogin() } }
                    .disabled(isWorking)
                Button("Sign out admin") {
                    api.clearAdminSession()
                    statusMessage = "Admin session cleared"
                }
            }
            Section {
                if let statusMessage { Text(statusMessage).foregroundStyle(.green) }
                if let errorMessage { Text(errorMessage).foregroundStyle(.red) }
                Text("Firebase ID tokens are stored in Keychain. The admin password is not saved. Firebase client values are public configuration; the backend owns attribution.")
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }
        }
        .navigationTitle("Account")
        .task {
            apiURL = api.baseURL
            firebaseAPIKey = api.firebaseAPIKey
            firebaseAppID = api.firebaseAppID
            firebaseProjectID = api.firebaseProjectID
            firebaseGCMSenderID = api.firebaseGCMSenderID
            firebaseClientID = api.firebaseClientID
        }
    }

    private func citizenLogin() async {
        isWorking = true
        defer { isWorking = false }
        do {
            try await api.signInWithGoogle()
            statusMessage = "Citizen signed in with Google"
            errorMessage = nil
        } catch { errorMessage = error.localizedDescription }
    }

    private func adminLogin() async {
        isWorking = true
        defer { isWorking = false }
        do {
            try await api.adminLogin(password: adminPassword)
            adminPassword = ""
            statusMessage = "Admin signed in"
            errorMessage = nil
        } catch { errorMessage = error.localizedDescription }
    }
}
