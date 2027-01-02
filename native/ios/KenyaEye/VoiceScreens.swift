import SwiftUI

struct VoiceView: View {
    @EnvironmentObject private var state: AppState
    @EnvironmentObject private var api: ApiClient
    @State private var posts: [JSON] = []
    @State private var errorMessage: String?
    @State private var showForm = false
    @State private var showChat = false
    @State private var chatChannel = "national"

    private var query: [String: String] {
        var result = ["limit": "30"]
        if state.filterScope == "national" || state.filterScope == "county" {
            result["scope"] = state.filterScope
        }
        if state.filterScope == "county", let county = state.filterCounty {
            result["county"] = county
        }
        return result
    }

    var body: some View {
        List {
            Text("Citizen-submitted proofs and complaints, separate from structured reviews and official data.")
                .font(.caption)
                .foregroundStyle(.secondary)
            if let errorMessage { Text(errorMessage).foregroundStyle(.red) }
            Section("Recent posts") {
                if posts.isEmpty && errorMessage == nil { Text("No published Citizen Voice posts match this scope yet.") }
                ForEach(Array(posts.enumerated()), id: \.offset) { _, post in
                    VoicePostCard(post: post)
                }
            }
            Section {
                Button("New proof or complaint") { showForm = true }
                Button("National chat") {
                    chatChannel = "national"
                    showChat = true
                }
                if let county = state.filterCounty, let code = state.filterCountyCode {
                    Button("Chat for \(county)") {
                        chatChannel = "county:\(code)"
                        showChat = true
                    }
                    Button("Clear county filter") {
                        state.filterScope = "all"
                        state.filterCounty = nil
                        state.filterCountyCode = nil
                        Task { await load() }
                    }
                }
            }
        }
        .navigationTitle("Citizen Voice")
        .task(id: state.filterScope + "|" + (state.filterCounty ?? "")) { await load() }
        .refreshable { await load() }
        .sheet(isPresented: $showForm) { VoiceFormView() }
        .sheet(isPresented: $showChat) { ChatView(channel: chatChannel) }
    }

    private func load() async {
        errorMessage = nil
        do {
            let feed = try await api.getObject("/voice/posts", query: query)
            posts = feed["items"]?.arrayValue ?? []
        } catch {
            errorMessage = error.localizedDescription
        }
    }
}

struct VoicePostCard: View {
    let post: JSON

    var body: some View {
        NavigationLink {
            PostDetailView(postID: post["id"]?.stringValue ?? "")
        } label: {
            NativeCard {
                VStack(alignment: .leading, spacing: 8) {
                    Text(post["title"]?.stringValue ?? "Post")
                        .font(.headline)
                    Text("\(post["kind"]?.stringValue ?? "") · \(post["countyName"]?.stringValue ?? "National") · \(post["author"]?.stringValue ?? "")")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                    Text(post["body"]?.stringValue ?? "")
                    if let media = post["media"]?.arrayValue {
                        ForEach(Array(media.enumerated()), id: \.offset) { _, item in
                            MediaView(item: item, isProtected: false)
                        }
                    }
                    Text("Open post and comments").font(.caption).foregroundStyle(.accentColor)
                }
            }
        }
    }
}

struct PostDetailView: View {
    let postID: String
    @EnvironmentObject private var api: ApiClient
    @State private var post: [String: JSON]?
    @State private var comments: [JSON] = []
    @State private var draftText = ""
    @State private var parentID: String?
    @State private var errorMessage: String?

    var body: some View {
        List {
            if let errorMessage { Text(errorMessage).foregroundStyle(.red) }
            if let post {
                Section("Post") {
                    NativeCard {
                        VStack(alignment: .leading, spacing: 8) {
                            Text(post["title"]?.stringValue ?? "Post").font(.headline)
                            Text("\(post["kind"]?.stringValue ?? "") · \(post["countyName"]?.stringValue ?? "National") · \(post["author"]?.stringValue ?? "")")
                                .font(.caption)
                            Text(post["body"]?.stringValue ?? "")
                            if let media = post["media"]?.arrayValue {
                                ForEach(Array(media.enumerated()), id: \.offset) { _, item in
                                    MediaView(item: item, isProtected: false)
                                }
                            }
                        }
                    }
                }
                Section("Comments") {
                    if comments.isEmpty { Text("No published comments yet.") }
                    ForEach(Array(comments.enumerated()), id: \.offset) { _, comment in
                        CommentView(comment: comment) { parentID = $0 }
                    }
                }
                Section("Write a comment") {
                    if let parentID { Text("Replying to \(parentID)").font(.caption).foregroundStyle(.secondary) }
                    TextField("Comment (required)", text: $draftText, axis: .vertical)
                    Button("Post comment") { Task { await submitComment() } }
                }
            } else if errorMessage == nil {
                ProgressView("Loading post…")
            }
        }
        .navigationTitle("Citizen Voice")
        .task { await load() }
    }

    private func load() async {
        do {
            post = try await api.getObject("/voice/posts/\(postID)")
            comments = post?["comments"]?.arrayValue ?? []
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    private func submitComment() async {
        let value = draftText.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !value.isEmpty else { errorMessage = "Comment cannot be empty"; return }
        var fields = ["body": value]
        if let parentID { fields["parentId"] = parentID }
        do {
            _ = try await api.postJSON("/voice/posts/\(postID)/comments", fields: fields)
            draftText = ""
            self.parentID = nil
            await load()
        } catch {
            errorMessage = error.localizedDescription
        }
    }
}

private struct CommentView: View {
    let comment: JSON
    let onReply: (String) -> Void

    var body: some View {
        NativeCard {
            VStack(alignment: .leading, spacing: 6) {
                Text("\(comment["author"]?.stringValue ?? "") · \(comment["createdAt"]?.stringValue ?? "")")
                    .font(.caption)
                    .fontWeight(.semibold)
                Text(comment["body"]?.stringValue ?? "")
                Button("Reply") { onReply(comment["id"]?.stringValue ?? "") }
                if let replies = comment["replies"]?.arrayValue {
                    ForEach(Array(replies.enumerated()), id: \.offset) { _, reply in
                        CommentView(comment: reply, onReply: onReply)
                    }
                }
            }
        }
    }
}

struct VoiceFormView: View {
    @EnvironmentObject private var state: AppState
    @EnvironmentObject private var api: ApiClient
    @Environment(\.dismiss) private var dismiss
    @State private var counties: [JSON] = []
    @State private var kind = 0
    @State private var scope = "national"
    @State private var county = "Nairobi City"
    @State private var title = ""
    @State private var draftText = ""
    @State private var media: [MediaUpload] = []
    @State private var showPicker = false
    @State private var isSubmitting = false
    @State private var errorMessage: String?
    @State private var submittedID: String?

    private var countyNames: [String] {
        let names = counties.compactMap { $0["name"]?.stringValue }
        return names.isEmpty ? ["Nairobi City"] : names
    }

    var body: some View {
        NavigationStack {
            Form {
                Section("Post type and scope") {
                    Picker("Type", selection: $kind) {
                        Text("Service proof").tag(0)
                        Text("Complaint").tag(1)
                    }
                    Picker("Scope", selection: $scope) {
                        Text("National").tag("national")
                        Text("County").tag("county")
                    }
                    if scope == "county" {
                        Picker("County", selection: $county) {
                            ForEach(countyNames, id: \.self) { Text($0) }
                        }
                    }
                }
                Section("Description") {
                    TextField("Title (required)", text: $title)
                    TextEditor(text: $draftText).frame(minHeight: 140)
                }
                Section("Media") {
                    Button("Add photos or videos (\(media.count)/3)") { showPicker = true }
                    Text("Service proofs require an image or video. Complaints may include media. At most 3 files, 8 MiB each.")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }
                Section {
                    if let errorMessage { Text(errorMessage).foregroundStyle(.red) }
                    if let submittedID {
                        Text("Post published — reference \(submittedID)").foregroundStyle(.green)
                        Button("Done") { dismiss() }
                    } else {
                        Button(isSubmitting ? "Publishing…" : "Publish post") { Task { await submit() } }
                            .disabled(isSubmitting)
                    }
                }
            }
            .navigationTitle("New Citizen Voice post")
            .task { await loadCounties() }
            .sheet(isPresented: $showPicker) {
                DocumentPicker { urls in importMedia(urls) }
            }
        }
    }

    private func loadCounties() async {
        do {
            counties = try await api.getArray("/counties")
            if state.filterScope == "county" {
                scope = "county"
                if let filter = state.filterCounty { county = filter }
            }
        } catch { errorMessage = error.localizedDescription }
    }

    private func importMedia(_ urls: [URL]) {
        do { media.append(contentsOf: try mediaUploads(from: urls, existingCount: media.count)) }
        catch { errorMessage = error.localizedDescription }
    }

    private func submit() async {
        errorMessage = nil
        let titleValue = title.trimmingCharacters(in: .whitespacesAndNewlines)
        let bodyValue = draftText.trimmingCharacters(in: .whitespacesAndNewlines)
        let postKind = kind == 0 ? "service_proof" : "complaint"
        guard !titleValue.isEmpty, !bodyValue.isEmpty else {
            errorMessage = "Title and description are required"
            return
        }
        if postKind == "service_proof" && media.isEmpty {
            errorMessage = "A service proof requires at least one image or video"
            return
        }
        var fields = ["kind": postKind, "scope": scope, "title": titleValue, "body": bodyValue]
        if scope == "county" { fields["county"] = county }
        isSubmitting = true
        defer { isSubmitting = false }
        do {
            let response = try await api.postMultipart("/voice/posts", fields: fields, media: media)
            submittedID = response["id"]?.stringValue
        } catch { errorMessage = error.localizedDescription }
    }
}

struct ChatView: View {
    let channel: String
    @EnvironmentObject private var api: ApiClient
    @Environment(\.dismiss) private var dismiss
    @State private var messages: [JSON] = []
    @State private var draftText = ""
    @State private var errorMessage: String?

    var body: some View {
        NavigationStack {
            List {
                if let errorMessage { Text(errorMessage).foregroundStyle(.red) }
                ForEach(Array(messages.enumerated()), id: \.offset) { _, message in
                    NativeCard {
                        VStack(alignment: .leading, spacing: 5) {
                            Text("\(message["author"]?.stringValue ?? "") · \(message["createdAt"]?.stringValue ?? "")")
                                .font(.caption)
                                .fontWeight(.semibold)
                            Text(message["body"]?.stringValue ?? "")
                        }
                    }
                }
                Section("New message") {
                    TextField("Message (required)", text: $draftText, axis: .vertical)
                    Button("Send message") { Task { await send() } }
                    Button("Done") { dismiss() }
                }
            }
            .navigationTitle("Chat · \(channel)")
            .task { await load() }
        }
    }

    private func load() async {
        do { messages = try await api.getArray("/voice/chat", query: ["channel": channel, "limit": "50"]) }
        catch { errorMessage = error.localizedDescription }
    }

    private func send() async {
        let value = draftText.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !value.isEmpty else { errorMessage = "Message cannot be empty"; return }
        do {
            _ = try await api.postJSON("/voice/chat", fields: ["channel": channel, "body": value])
            draftText = ""
            await load()
        } catch { errorMessage = error.localizedDescription }
    }
}
