import SwiftUI

struct RatingsView: View {
    @EnvironmentObject private var state: AppState
    @EnvironmentObject private var api: ApiClient
    @State private var aggregate: [String: JSON]?
    @State private var reviews: [JSON] = []
    @State private var errorMessage: String?
    @State private var showForm = false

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
            Text("Published citizen opinions only. Pending and hidden reviews never enter public feeds or aggregates.")
                .font(.caption)
                .foregroundStyle(.secondary)
            if let errorMessage { Text(errorMessage).foregroundStyle(.red) }
            if let aggregate {
                Section("Published aggregate") {
                    NativeCard {
                        VStack(alignment: .leading, spacing: 8) {
                            Text("Reviews: \(aggregate["reviewCount"]?.intValue ?? 0) · dimension scores: \(aggregate["ratingCount"]?.intValue ?? 0)")
                            let overall = aggregate["overallAverage"]?.doubleValue.map { formatNumber($0) } ?? "N/A"
                            Text("Overall average: \(overall) / 5").fontWeight(.semibold)
                            ForEach(reviewDimensions.indices, id: \.self) { index in
                                let (id, label) = reviewDimensions[index]
                                let dimension = aggregate["dimensions"]?[id]
                                let average = dimension?["average"]?.doubleValue.map { formatNumber($0) } ?? "No scores"
                                Text("\(label): \(average) (\(dimension?["count"]?.intValue ?? 0) reviews)")
                                    .font(.caption)
                            }
                            Text("Averages are citizen scores, not official statistics.")
                                .font(.caption)
                                .foregroundStyle(.secondary)
                        }
                    }
                }
            }
            Section("Recent published reviews") {
                if reviews.isEmpty && errorMessage == nil { Text("No published reviews match this scope yet.") }
                ForEach(Array(reviews.enumerated()), id: \.offset) { _, review in
                    ReviewCard(review: review)
                }
            }
            Section {
                Button("Write a structured review") { showForm = true }
                if state.filterCounty != nil {
                    Button("Clear county filter") {
                        state.filterScope = "all"
                        state.filterCounty = nil
                        state.filterCountyCode = nil
                        Task { await load() }
                    }
                }
            }
        }
        .navigationTitle("Ratings & Reviews")
        .task(id: state.filterScope + "|" + (state.filterCounty ?? "")) { await load() }
        .refreshable { await load() }
        .sheet(isPresented: $showForm) { ReviewFormView() }
    }

    private func load() async {
        errorMessage = nil
        do {
            aggregate = try await api.getObject("/reviews/aggregate", query: query)
            let feed = try await api.getObject("/reviews", query: query)
            reviews = feed["items"]?.arrayValue ?? []
        } catch {
            errorMessage = error.localizedDescription
        }
    }
}

struct ReviewCard: View {
    let review: JSON

    var body: some View {
        NativeCard {
            VStack(alignment: .leading, spacing: 8) {
                Text(review["title"]?.stringValue ?? "Review")
                    .font(.headline)
                Text("\(review["countyName"]?.stringValue ?? "National") · \(review["author"]?.stringValue ?? "") · \(review["status"]?.stringValue ?? "")")
                    .font(.caption)
                    .foregroundStyle(.secondary)
                Text(review["body"]?.stringValue ?? "")
                ForEach(reviewDimensions.indices, id: \.self) { index in
                    let (id, label) = reviewDimensions[index]
                    if let score = review["ratings"]?[id]?.intValue {
                        Text("\(label): \(score)/5").font(.caption)
                    }
                }
                if let average = review["averageRating"]?.doubleValue {
                    Text("Average: \(formatNumber(average))/5").font(.caption)
                }
                if let media = review["media"]?.arrayValue {
                    ForEach(Array(media.enumerated()), id: \.offset) { _, item in
                        MediaView(item: item, isProtected: false)
                    }
                }
            }
        }
    }
}

struct ReviewFormView: View {
    @EnvironmentObject private var state: AppState
    @EnvironmentObject private var api: ApiClient
    @Environment(\.dismiss) private var dismiss
    @State private var counties: [JSON] = []
    @State private var scope = "national"
    @State private var county = "Nairobi City"
    @State private var title = ""
    @State private var draftText = ""
    @State private var serviceQuality = 0
    @State private var transparency = 0
    @State private var responsiveness = 0
    @State private var valueForMoney = 0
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
                Section("Scope") {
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
                Section("Dimension scores") {
                    Text("Optional individually; choose at least one. Each score is from 1 to 5.")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                    ratingPicker("Service quality", selection: $serviceQuality)
                    ratingPicker("Transparency", selection: $transparency)
                    ratingPicker("Responsiveness", selection: $responsiveness)
                    ratingPicker("Value for money", selection: $valueForMoney)
                }
                Section("Written review") {
                    TextField("Review title (required)", text: $title)
                    TextEditor(text: $draftText)
                        .frame(minHeight: 140)
                }
                Section("Optional media") {
                    Button("Add photos or videos (\(media.count)/3)") { showPicker = true }
                    Text("JPEG/PNG/WebP images · MP4/WebM videos · at most 3 files, 8 MiB each")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }
                Section {
                    if let errorMessage { Text(errorMessage).foregroundStyle(.red) }
                    if let submittedID {
                        Text("Submitted for moderation — reference \(submittedID). Pending reviews are not public yet.")
                            .foregroundStyle(.green)
                        Button("Done") { dismiss() }
                    } else {
                        Button(isSubmitting ? "Submitting…" : "Submit for moderation") {
                            Task { await submit() }
                        }
                        .disabled(isSubmitting)
                    }
                }
            }
            .navigationTitle("Write a review")
            .task { await loadCounties() }
            .sheet(isPresented: $showPicker) {
                DocumentPicker { urls in importMedia(urls) }
            }
        }
    }

    private func ratingPicker(_ title: String, selection: Binding<Int>) -> some View {
        Picker(title, selection: selection) {
            Text("Not rated").tag(0)
            ForEach(1...5, id: \.self) { value in
                Text("\(value)").tag(value)
            }
        }
        .pickerStyle(.segmented)
    }

    private func loadCounties() async {
        do {
            counties = try await api.getArray("/counties")
            if state.filterScope == "county" {
                scope = "county"
                if let filter = state.filterCounty { county = filter }
            }
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    private func importMedia(_ urls: [URL]) {
        do { media.append(contentsOf: try mediaUploads(from: urls, existingCount: media.count)) }
        catch { errorMessage = error.localizedDescription }
    }

    private func submit() async {
        errorMessage = nil
        let titleValue = title.trimmingCharacters(in: .whitespacesAndNewlines)
        let bodyValue = draftText.trimmingCharacters(in: .whitespacesAndNewlines)
        let values = [serviceQuality, transparency, responsiveness, valueForMoney]
        guard !titleValue.isEmpty, !bodyValue.isEmpty else {
            errorMessage = "Title and written review are required"
            return
        }
        guard values.contains(where: { $0 > 0 }) else {
            errorMessage = "Choose at least one dimension rating from 1 to 5"
            return
        }
        var fields = ["scope": scope, "title": titleValue, "body": bodyValue]
        if scope == "county" { fields["county"] = county }
        for (index, dimension) in reviewDimensions.enumerated() where values[index] > 0 {
            fields[dimension.0] = String(values[index])
        }
        isSubmitting = true
        defer { isSubmitting = false }
        do {
            let response = try await api.postMultipart("/reviews", fields: fields, media: media)
            submittedID = response["id"]?.stringValue
        } catch {
            errorMessage = error.localizedDescription
        }
    }
}
