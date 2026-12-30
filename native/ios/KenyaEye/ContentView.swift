import SwiftUI

@MainActor
final class AppState: ObservableObject {
    @Published var selectedTab = 0
    @Published var filterScope = "all"
    @Published var filterCounty: String?
    @Published var filterCountyCode: Int?
}

struct ContentView: View {
    @StateObject private var state = AppState()
    @StateObject private var api = ApiClient()

    var body: some View {
        TabView(selection: $state.selectedTab) {
            NavigationStack { HomeView() }
                .tabItem { Label("Home", systemImage: "house") }
                .tag(0)
            NavigationStack { CountiesView() }
                .tabItem { Label("Counties", systemImage: "map") }
                .tag(1)
            NavigationStack { DebtView() }
                .tabItem { Label("Debt", systemImage: "banknote") }
                .tag(2)
            NavigationStack { RatingsView() }
                .tabItem { Label("Ratings", systemImage: "star") }
                .tag(3)
            NavigationStack { VoiceView() }
                .tabItem { Label("Voice", systemImage: "megaphone") }
                .tag(4)
            NavigationStack { MoreView() }
                .tabItem { Label("More", systemImage: "ellipsis.circle") }
                .tag(5)
        }
        .environmentObject(state)
        .environmentObject(api)
    }
}

struct MoreView: View {
    var body: some View {
        List {
            NavigationLink("Admin moderation") { AdminView() }
            NavigationLink("Account & configuration") { AccountView() }
        }
        .navigationTitle("More")
    }
}
