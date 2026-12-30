import SwiftUI
import UIKit
import Foundation

struct NativeCard<Content: View>: View {
    let content: Content
    init(@ViewBuilder content: () -> Content) { self.content = content() }
    var body: some View {
        content
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding()
            .background(Color(uiColor: .systemBackground))
            .clipShape(RoundedRectangle(cornerRadius: 12))
            .overlay(RoundedRectangle(cornerRadius: 12).stroke(Color.secondary.opacity(0.2)))
    }
}

struct HomeView: View {
    @EnvironmentObject private var state: AppState
    @EnvironmentObject private var api: ApiClient
    @State private var stats: [String: JSON]?
    @State private var errorMessage: String?

    var body: some View {
        List {
            Section("Kenya-Eye") {
                Text("Native citizen oversight for Kenya's 47 counties. Official records and citizen contributions remain separate; missing published values are never estimated.")
                if let stats {
                    NativeCard { JSONView(value: .object(stats)) }
                } else if let errorMessage {
                    Text(errorMessage).foregroundStyle(.red)
                } else {
                    ProgressView("Loading public statistics…")
                }
            }
            Section("Explore") {
                Button("Browse all counties") { state.selectedTab = 1 }
                Button("National public debt") { state.selectedTab = 2 }
                Button("Ratings & reviews") { state.selectedTab = 3 }
                Button("Citizen Voice") { state.selectedTab = 4 }
            }
            Section("Data principles") {
                Text("Official OAG, CoB, CoG, KNBS, Parliament, and Treasury records are separate from proofs, complaints, reviews, comments, and chat.")
                Text("National debt is not county exposure. Stock records are not borrowing flows; no county allocation or stock-delta flow is inferred.")
            }
        }
        .navigationTitle("Kenya-Eye")
        .task { await load() }
    }

    private func load() async {
        do { stats = try await api.getObject("/public-stats") }
        catch { errorMessage = error.localizedDescription }
    }
}

struct CountiesView: View {
    @EnvironmentObject private var api: ApiClient
    @State private var counties: [JSON] = []
    @State private var errorMessage: String?

    var body: some View {
        List {
            if let errorMessage { Text(errorMessage).foregroundStyle(.red) }
            ForEach(Array(counties.enumerated()), id: \.offset) { _, county in
                let code = county["code"]?.intValue ?? 0
                let name = county["name"]?.stringValue ?? "County \(code)"
                NavigationLink {
                    CountyDetailView(code: code)
                } label: {
                    VStack(alignment: .leading, spacing: 4) {
                        Text("County \(String(format: "%03d", code)) · \(name)")
                            .font(.headline)
                        Text("\(county["region"]?.stringValue ?? "") · seat: \(county["county_seat"]?.stringValue ?? "N/A")")
                            .font(.caption)
                            .foregroundStyle(.secondary)
                    }
                }
            }
        }
        .navigationTitle("Counties")
        .task { await load() }
    }

    private func load() async {
        do { counties = try await api.getArray("/counties") }
        catch { errorMessage = error.localizedDescription }
    }
}

struct CountyDetailView: View {
    let code: Int
    @EnvironmentObject private var state: AppState
    @EnvironmentObject private var api: ApiClient
    @State private var county: [String: JSON]?
    @State private var finance: [JSON]?
    @State private var errorMessage: String?

    private var name: String { county?["name"]?.stringValue ?? "County \(code)" }

    var body: some View {
        List {
            if let errorMessage { Text(errorMessage).foregroundStyle(.red) }
            if let county {
                Section("County record") { JSONView(value: .object(county)) }
            }
            Section("Finance snapshots") {
                if let finance, !finance.isEmpty {
                    ForEach(Array(finance.enumerated()), id: \.offset) { _, row in
                        NativeCard { JSONView(value: row) }
                    }
                } else {
                    Text("No published finance snapshot for this county — N/A, not estimated.")
                }
            }
            Section("Citizen tools") {
                Button("Ratings & reviews for \(name)") {
                    state.filterScope = "county"
                    state.filterCounty = name
                    state.filterCountyCode = code
                    state.selectedTab = 3
                }
                Button("Citizen Voice for \(name)") {
                    state.filterScope = "county"
                    state.filterCounty = name
                    state.filterCountyCode = code
                    state.selectedTab = 4
                }
            }
        }
        .navigationTitle(name)
        .task { await load() }
    }

    private func load() async {
        do {
            county = try await api.getObject("/counties/\(code)")
        } catch {
            errorMessage = error.localizedDescription
            return
        }
        if !name.isEmpty {
            do {
                let result = try await api.getObject("/finance", query: ["county": name])
                finance = result["counties"]?.arrayValue
            } catch {
                finance = nil
            }
        }
    }
}

struct DebtView: View {
    @EnvironmentObject private var api: ApiClient
    @State private var rows: [JSON] = []
    @State private var errorMessage: String?
    @State private var isLoading = true

    var body: some View {
        List {
            Text("National Treasury stock records only. This is national context, not county exposure or a borrowing flow. Missing periods remain absent.")
                .font(.caption)
                .foregroundStyle(.secondary)
            if let errorMessage { Text(errorMessage).foregroundStyle(.red) }
            if isLoading {
                ProgressView("Loading published debt…")
            } else if rows.isEmpty && errorMessage == nil {
                Text("No published debt stock snapshot is available — N/A, not estimated.")
            }
            ForEach(Array(rows.enumerated()), id: \.offset) { _, row in
                NativeCard {
                    VStack(alignment: .leading, spacing: 6) {
                        Text(row["label"]?.stringValue ?? "National debt stock")
                            .font(.headline)
                        Text("As of \(row["asOf"]?.stringValue ?? "N/A")")
                        if let amount = row["amountB"]?.doubleValue {
                            Text("KSh \(formatNumber(amount)) billion").fontWeight(.semibold)
                        }
                        if let share = row["sharePct"]?.doubleValue {
                            Text("Published share: \(formatNumber(share))%")
                        }
                        Text(row["source"]?.stringValue ?? "")
                            .font(.caption)
                        Text("Reported \(row["sourceReportDate"]?.stringValue ?? "N/A") · updated \(row["lastUpdated"]?.stringValue ?? "N/A")")
                            .font(.caption)
                            .foregroundStyle(.secondary)
                        if let source = row["sourceUrl"]?.stringValue, let url = URL(string: source) {
                            Link("Open official source", destination: url)
                        }
                    }
                }
            }
        }
        .navigationTitle("Public debt")
        .task { await load() }
    }

    private func load() async {
        isLoading = true
        errorMessage = nil
        defer { isLoading = false }
        do { rows = try await api.getArray("/public-debt", query: ["kind": "stock"]) }
        catch { errorMessage = error.localizedDescription }
    }
}
