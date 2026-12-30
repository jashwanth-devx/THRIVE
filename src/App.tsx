import { Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { PublicLayout } from './components/layout/PublicLayout';
import { AppLayout } from './components/layout/AppLayout';
import { useAuth } from './context/AuthContext';
import { HomePage } from './pages/public/Home';
import { PublicLeaderboardPage } from './pages/public/PublicLeaderboard';
import { PublicProfilePage } from './pages/public/PublicProfile';
import { AboutPage, ContactPage, PrivacyPage, TermsPage } from './pages/public/LegalPages';
import {
  ForgotPasswordPage,
  InvitePage,
  LoginPage,
  NotFoundPage,
  RegisterPage,
  ResetPasswordPage,
  SuspendedPage,
  UnauthorizedPage,
} from './pages/auth/AuthPages';
import { OverviewPage } from './pages/app/Overview';
import { DashboardPage } from './pages/app/Dashboard';
import { LeaderboardPage } from './pages/app/LeaderboardPage';
import { ActivityPage } from './pages/app/Activity';
import { FinancesPage } from './pages/app/Finances';
import { TransactionsPage } from './pages/app/Transactions';
import { TransactionDetailPage } from './pages/app/TransactionDetail';
import { ProjectsPage } from './pages/app/Projects';
import { ProjectDetailPage } from './pages/app/ProjectDetail';
import { GoalsPage } from './pages/app/Goals';
import { AchievementsPage } from './pages/app/Achievements';
import { AnalyticsPage } from './pages/app/Analytics';
import { CommunityPage, NotificationsPage, ProfilePage, SettingsPage } from './pages/app/CommunityPages';
import { AdminPage } from './pages/app/Admin';
import { EarningsPage, ExpensesPage } from './pages/app/FinancePages';
import { TransactionNewPage } from './pages/app/TransactionNewPage';

function FullPageLoader() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 px-4">
      <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-white/10 bg-gradient-to-br from-zinc-100 via-white to-zinc-300 text-black shadow-[0_12px_32px_-10px_rgba(255,255,255,0.8)]">
        <Loader2 size={22} className="animate-spin" aria-hidden="true" />
      </div>
      <div className="text-center">
        <p className="font-display text-[15px] font-bold tracking-[0.18em] text-[var(--text)]">THRIVE</p>
        <p className="mt-1 text-[12px] text-[var(--muted)]">Checking your session...</p>
      </div>
    </div>
  );
}

function RequireAuth() {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <FullPageLoader />;
  if (!user) {
    return <Navigate to="/login" replace state={{ from: `${location.pathname}${location.search}` }} />;
  }
  if (user.status !== 'active') return <SuspendedPage />;
  return <Outlet />;
}

function RequireAdmin() {
  const { user } = useAuth();
  if (!user || (user.role !== 'owner' && user.role !== 'admin')) return <UnauthorizedPage />;
  return <Outlet />;
}

export default function App() {
  return (
    <Routes>
      {/* Public site */}
      <Route element={<PublicLayout />}>
        <Route path="/" element={<HomePage />} />
        <Route path="/leaderboard" element={<PublicLeaderboardPage />} />
        <Route path="/m/:username" element={<PublicProfilePage />} />
        <Route path="/about" element={<AboutPage />} />
        <Route path="/privacy" element={<PrivacyPage />} />
        <Route path="/terms" element={<TermsPage />} />
        <Route path="/contact" element={<ContactPage />} />
      </Route>

      {/* Authentication and invitation-only onboarding */}
      <Route path="/login" element={<LoginPage />} />
      <Route path="/register" element={<RegisterPage />} />
      <Route path="/invite/:token" element={<InvitePage />} />
      <Route path="/forgot-password" element={<ForgotPasswordPage />} />
      <Route path="/reset-password/:token" element={<ResetPasswordPage />} />
      <Route path="/unauthorized" element={<UnauthorizedPage />} />
      <Route path="/suspended" element={<SuspendedPage />} />

      {/* Private workspace */}
      <Route element={<RequireAuth />}>
        <Route path="/app" element={<AppLayout />}>
          <Route index element={<Navigate to="/app/overview" replace />} />
          <Route path="overview" element={<OverviewPage />} />
          <Route path="dashboard" element={<DashboardPage />} />
          <Route path="leaderboard" element={<LeaderboardPage />} />
          <Route path="activity" element={<ActivityPage />} />
          <Route path="finances" element={<FinancesPage />} />
          <Route path="earnings" element={<EarningsPage />} />
          <Route path="expenses" element={<ExpensesPage />} />
          <Route path="transactions/new" element={<TransactionNewPage />} />
          <Route path="transactions" element={<TransactionsPage />} />
          <Route path="transactions/:id" element={<TransactionDetailPage />} />
          <Route path="projects" element={<ProjectsPage />} />
          <Route path="projects/:id" element={<ProjectDetailPage />} />
          <Route path="goals" element={<GoalsPage />} />
          <Route path="achievements" element={<AchievementsPage />} />
          <Route path="analytics" element={<AnalyticsPage />} />
          <Route path="community" element={<CommunityPage />} />
          <Route path="notifications" element={<NotificationsPage />} />
          <Route path="profile" element={<ProfilePage />} />
          <Route path="settings" element={<SettingsPage />} />
          <Route element={<RequireAdmin />}>
            <Route path="admin" element={<AdminPage />} />
          </Route>
        </Route>
      </Route>

      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}
