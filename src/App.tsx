import { AuthProvider } from "./lib/auth";
import { LanguageProvider } from "./lib/i18n";
import { RouterProvider, useRouter } from "./lib/router";
import { ThemeProvider } from "./lib/theme";
import { Layout } from "./components/Layout";
import { AssistantProvider } from "./components/Assistant";
import { HomePage } from "./pages/Home";
import { CountiesPage } from "./pages/Counties";
import { CountyPage, RepPage } from "./pages/County";
import { ComparePage, FinanceCountyPage, FinancePage } from "./pages/Finance";
import { RepsPage } from "./pages/Reps";
import { SenatePage } from "./pages/Senate";
import { AdminPage, AIPage, FeedbackPage, OversightPage, SearchPage, StatsPage, WhistleblowerPage } from "./pages/Civic";
import { VoicePage } from "./pages/Voice";
import { RatingsPage } from "./pages/Ratings";
import { SupporterPage } from "./pages/Supporter";
import { ElectionDetailPage, ElectionsPage } from "./pages/Elections";

function Screen() {
  const { route } = useRouter();
  switch (route.page) {
    case "counties":
      return <CountiesPage />;
    case "county":
      return <CountyPage code={route.params.code} />;
    case "finance":
      return <FinancePage />;
    case "finance-county":
      return <FinanceCountyPage name={route.params.name} />;
    case "senate":
      return <SenatePage />;
    case "reps":
      return <RepsPage />;
    case "rep":
      return <RepPage id={route.params.id} />;
    case "compare":
      return <ComparePage />;
    case "search":
      return <SearchPage />;
    case "stats":
      return <StatsPage />;
    case "feedback":
      return <FeedbackPage />;
    case "voice":
      return <VoicePage />;
    case "ratings":
      return <RatingsPage />;
    case "supporter":
      return <SupporterPage />;
    case "whistleblower":
      return <WhistleblowerPage />;
    case "ai":
      return <AIPage />;
    case "admin":
      return <AdminPage />;
    case "oversight":
      return <OversightPage section={route.params.section} />;
    case "elections":
      return <ElectionsPage />;
    case "election":
      return <ElectionDetailPage id={route.params.id} />;
    default:
      return <HomePage />;
  }
}

export default function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <LanguageProvider>
          <RouterProvider>
            <AssistantProvider>
              <Layout>
                <Screen />
              </Layout>
            </AssistantProvider>
          </RouterProvider>
        </LanguageProvider>
      </AuthProvider>
    </ThemeProvider>
  );
}
