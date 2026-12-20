import { lazy, Suspense } from 'react';
import PaidHivePage from './pages/PaidHivePage.jsx';
import HiveBillingPage from './pages/hive/HiveBillingPage.jsx';
import AdminMonetizationPage from './pages/AdminMonetizationPage.jsx';
import { Routes, Route, Navigate } from 'react-router-dom';
import LandingPage from './pages/LandingPage';
import ProductPage from './pages/ProductPage.jsx';
import SubscriptionsPage from './pages/SubscriptionsPage.jsx';
import SignUpPage from './pages/SignUpPage';
import LoginPage from './pages/LoginPage';
import ProfileSetupPage from './pages/ProfileSetupPage';
import OnboardingFlow from './pages/onboarding/OnboardingFlow.jsx';
import HomePage from './pages/HomePage';
import FindYourHivePage from './pages/FindYourHivePage';
import SearchResultsPage from './pages/SearchResultsPage';
import CategoryDeepDivePage from './pages/CategoryDeepDivePage';
import ChooseHivePathPage from './pages/ChooseHivePathPage';
import HiveDiscoveryPage from './pages/HiveDiscoveryPage';
import CreateHivePage from './pages/CreateHivePage';
import MyHivePage from './pages/MyHivePage';
import ProfilePage from './pages/ProfilePage';
import MemberProfilePage from './pages/MemberProfilePage';
import MessagesPage from './pages/MessagesPage';
import NetworkPage from './pages/NetworkPage';
import AccountSettingsPage from './pages/AccountSettingsPage';
import AdminReportsPage from './pages/AdminReportsPage';
import AdminNewsletterPage from './pages/AdminNewsletterPage';
import AdminFunnelPage from './pages/AdminFunnelPage';
import MemberWelcomePage from './pages/MemberWelcomePage';
import NotFoundPage from './pages/NotFoundPage';

import RequireAuth from './components/RequireAuth';
import MarketingLayout from './components/MarketingLayout';
import HiveDashboardLayout from './components/HiveDashboardLayout';
import HiveHomePage from './pages/hive/HiveHomePage';
import HiveMembersPage from './pages/hive/HiveMembersPage';
import HiveMediaPage from './pages/hive/HiveMediaPage';
import HiveRequestsPage from './pages/hive/HiveRequestsPage';
import HiveSettingsPage from './pages/hive/HiveSettingsPage';
import HiveAboutPage from './pages/hive/HiveAboutPage';
import HiveSoonPage from './pages/hive/HiveSoonPage';
import HiveChatPage from './pages/hive/HiveChatPage';
import HivePlansPage from './pages/hive/HivePlansPage';
import HiveOnboardingPage from './pages/HiveOnboardingPage';
import HiveManageOverviewPage from './pages/hive/HiveManageOverviewPage';
import HiveManageMembersPage from './pages/hive/HiveManageMembersPage';
import HiveManageRoomsPage from './pages/hive/HiveManageRoomsPage';
import HiveManageCollabPage from './pages/hive/HiveManageCollabPage';
import HiveManageReportsPage from './pages/hive/HiveManageReportsPage';
import HiveManageAppearancePage from './pages/hive/HiveManageAppearancePage';
import HiveManageToolsPage from './pages/hive/HiveManageToolsPage';
import HiveToolsHubPage from './pages/hive/HiveToolsHubPage';
import PlanDetailPage from './pages/hive/PlanDetailPage';
import ForgotPasswordPage from './pages/ForgotPasswordPage';
import ResetPasswordPage from './pages/ResetPasswordPage';
import VerifyEmailPage from './pages/VerifyEmailPage';
import GoodbyePage from './pages/GoodbyePage';
import ConfirmDetailsPage from './pages/ConfirmDetailsPage';
import JoinRedirectPage from './pages/JoinRedirectPage';
import WaitlistPage from './pages/WaitlistPage';
import YoureInPage from './pages/YoureInPage';
import AdminWaitlistPage from './pages/AdminWaitlistPage';
import AdminDashboardPage from './pages/AdminDashboardPage';
import HiveInvitePage from './pages/HiveInvitePage';
import InviteFriendsPage from './pages/InviteFriendsPage';

import AboutPage from './pages/marketing/AboutPage';
import MissionPage from './pages/marketing/MissionPage';
import CareersPage from './pages/marketing/CareersPage';
import BlogPage from './pages/marketing/BlogPage';
import PressPage from './pages/marketing/PressPage';
import SafetyPage from './pages/marketing/SafetyPage';
import PrivacyPage from './pages/marketing/PrivacyPage';
import TermsPage from './pages/marketing/TermsPage';
import ContactPage from './pages/marketing/ContactPage';
import DirectCallsProvider from './components/chat/DirectCallsProvider.jsx';

const HiveFindTimePage = lazy(() => import('./pages/hive/HiveFindTimePage.jsx'));
const HiveSplitCostsPage = lazy(() => import('./pages/hive/HiveSplitCostsPage.jsx'));
const HiveSignupsPage = lazy(() => import('./pages/hive/HiveSignupsPage.jsx'));
const HiveDocsPage = lazy(() => import('./pages/hive/HiveDocsPage.jsx'));
const HiveGoalsPage = lazy(() => import('./pages/hive/HiveGoalsPage.jsx'));
const HiveCoffeeChatsPage = lazy(() => import('./pages/hive/HiveCoffeeChatsPage.jsx'));
const HiveMentorshipPage = lazy(() => import('./pages/hive/HiveMentorshipPage.jsx'));
const HiveOpportunitiesPage = lazy(() => import('./pages/hive/HiveOpportunitiesPage.jsx'));
const HiveTasksPage = lazy(() => import('./pages/hive/HiveTasksPage.jsx'));
const HiveItineraryPage = lazy(() => import('./pages/hive/HiveItineraryPage.jsx'));
const HiveRidesPage = lazy(() => import('./pages/hive/HiveRidesPage.jsx'));
const HiveIdeasPage = lazy(() => import('./pages/hive/HiveIdeasPage.jsx'));
const HiveAnalyticsPage = lazy(() => import('./pages/hive/HiveAnalyticsPage.jsx'));

export default function App() {
  return (
    <DirectCallsProvider><Routes>
      {/* Public routes */}
      <Route path="/" element={<LandingPage />} />
      <Route path="/product" element={<ProductPage />} />
      <Route path="/subscriptions" element={<SubscriptionsPage />} />
      <Route path="/signup" element={<SignUpPage />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/forgot-password" element={<ForgotPasswordPage />} />
      <Route path="/reset-password" element={<ResetPasswordPage />} />
      <Route path="/verify-email" element={<VerifyEmailPage />} />
      <Route path="/goodbye" element={<GoodbyePage />} />
      <Route path="/join/:code" element={<JoinRedirectPage />} />
      <Route path="/i/:code" element={<HiveInvitePage />} />

      {/* Marketing routes */}
      <Route element={<MarketingLayout />}>
        <Route path="/about" element={<AboutPage />} />
        <Route path="/mission" element={<MissionPage />} />
        <Route path="/careers" element={<CareersPage />} />
        <Route path="/blog" element={<BlogPage />} />
        <Route path="/press" element={<PressPage />} />
        <Route path="/safety" element={<SafetyPage />} />
        <Route path="/privacy" element={<PrivacyPage />} />
        <Route path="/terms" element={<TermsPage />} />
        <Route path="/contact" element={<ContactPage />} />
      </Route>

      {/* Protected routes */}
      <Route element={<RequireAuth />}>
        <Route path="/confirm-details" element={<ConfirmDetailsPage />} />
        <Route path="/waitlist" element={<WaitlistPage />} />
        <Route path="/invite" element={<InviteFriendsPage />} />
        <Route path="/youre-in" element={<YoureInPage />} />
        <Route path="/onboarding" element={<OnboardingFlow />} />
        <Route path="/admin/waitlist" element={<AdminWaitlistPage />} />
        <Route path="/profile-setup" element={<ProfileSetupPage />} />
        <Route path="/profile/edit" element={<ProfileSetupPage />} />
        <Route path="/home" element={<HomePage />} />
        <Route path="/find-your-hive" element={<FindYourHivePage />} />
        <Route path="/search" element={<SearchResultsPage />} />
        <Route path="/category-deep-dive" element={<CategoryDeepDivePage />} />
        <Route path="/choose-path" element={<ChooseHivePathPage />} />
        <Route path="/hive-discovery" element={<HiveDiscoveryPage />} />
        <Route path="/create-hive" element={<CreateHivePage />} />
        <Route path="/my-hive" element={<MyHivePage />} />

        <Route path="/hive/:id" element={<HiveDashboardLayout />}>
          <Route index element={<HiveHomePage />} />
          {/* Feed was absorbed into Hive Home; the route stays so existing
              links and bookmarks keep resolving. */}
          <Route path="feed" element={<Navigate to=".." replace relative="path" />} />
          <Route path="members" element={<HiveMembersPage />} />
          <Route path="media" element={<HiveMediaPage />} />
          <Route path="requests" element={<HiveRequestsPage />} />
          <Route path="onboarding" element={<HiveOnboardingPage />} />
          <Route path="settings" element={<HiveSettingsPage />} />
          <Route path="about" element={<HiveAboutPage />} />
          <Route path="chat" element={<HiveChatPage />} />
          <Route path="chat/:channelId" element={<HiveChatPage />} />
          <Route path="events" element={<HivePlansPage />} />
          <Route path="events/:postId" element={<PlanDetailPage />} />
          <Route path="tools" element={<HiveToolsHubPage />} />
          <Route path="tools/find_time" element={<Suspense fallback={<p role="status">Loading Hive tool...</p>}><HiveFindTimePage /></Suspense>} />
          <Route path="tools/find_time/:pollId" element={<Suspense fallback={<p role="status">Loading Hive tool...</p>}><HiveFindTimePage /></Suspense>} />
          <Route path="tools/split_costs" element={<Suspense fallback={<p role="status">Loading Hive tool...</p>}><HiveSplitCostsPage /></Suspense>} />
          <Route path="tools/split_costs/:groupId" element={<Suspense fallback={<p role="status">Loading Hive tool...</p>}><HiveSplitCostsPage /></Suspense>} />
          <Route path="tools/signups" element={<Suspense fallback={<p role="status">Loading Hive tool...</p>}><HiveSignupsPage /></Suspense>} />
          <Route path="tools/signups/:listId" element={<Suspense fallback={<p role="status">Loading Hive tool...</p>}><HiveSignupsPage /></Suspense>} />
          <Route path="tools/docs" element={<Suspense fallback={<p role="status">Loading Hive tool...</p>}><HiveDocsPage /></Suspense>} />
          <Route path="tools/docs/:docId" element={<Suspense fallback={<p role="status">Loading Hive tool...</p>}><HiveDocsPage /></Suspense>} />
          <Route path="tools/goals" element={<Suspense fallback={<p role="status">Loading Hive tool...</p>}><HiveGoalsPage /></Suspense>} />
          <Route path="tools/coffee_chats" element={<Suspense fallback={<p role="status">Loading Hive tool...</p>}><HiveCoffeeChatsPage /></Suspense>} />
          <Route path="tools/mentorship" element={<Suspense fallback={<p role="status">Loading Hive tool...</p>}><HiveMentorshipPage /></Suspense>} />
          <Route path="tools/opportunities" element={<Suspense fallback={<p role="status">Loading Hive tool...</p>}><HiveOpportunitiesPage /></Suspense>} />
          <Route path="tools/tasks" element={<Suspense fallback={<p role="status">Loading Hive tool...</p>}><HiveTasksPage /></Suspense>} />
          <Route path="tools/itinerary" element={<Suspense fallback={<p role="status">Loading Hive tool...</p>}><HiveItineraryPage /></Suspense>} />
          <Route path="tools/itinerary/:tripId" element={<Suspense fallback={<p role="status">Loading Hive tool...</p>}><HiveItineraryPage /></Suspense>} />
          <Route path="tools/rides" element={<Suspense fallback={<p role="status">Loading Hive tool...</p>}><HiveRidesPage /></Suspense>} />
          <Route path="tools/ideas" element={<Suspense fallback={<p role="status">Loading Hive tool...</p>}><HiveIdeasPage /></Suspense>} />
          <Route path="overview" element={<HiveManageOverviewPage />} />
          <Route path="members-roles" element={<HiveManageMembersPage />} />
          <Route path="project-roles" element={<HiveManageCollabPage />} />
          <Route path="rooms" element={<HiveManageRoomsPage />} />
          <Route path="reports" element={<HiveManageReportsPage />} />
          <Route path="manage-tools" element={<HiveManageToolsPage />} />
          <Route path="appearance" element={<HiveManageAppearancePage />} />
          <Route path="analytics" element={<Suspense fallback={<p role="status">Loading Hive tool...</p>}><HiveAnalyticsPage /></Suspense>} />
          <Route path="roles" element={<HiveSoonPage feature="Roles & Permissions" />} />
          <Route path="integrations" element={<HiveSoonPage feature="Integrations" />} />
          <Route path="billing" element={<HiveBillingPage />} />
        </Route>

        <Route path="/profile" element={<ProfilePage />} />
        <Route path="/profile/:id" element={<MemberProfilePage />} />
        <Route path="/messages" element={<MessagesPage />} />
        <Route path="/messages/:conversationId" element={<MessagesPage />} />
        <Route path="/network" element={<NetworkPage />} />
        <Route path="/settings" element={<AccountSettingsPage />} />
        <Route path="/settings/:category" element={<AccountSettingsPage />} />
        <Route path="/paid-hive/:id" element={<PaidHivePage />} />
        <Route path="/admin/monetization" element={<AdminMonetizationPage />} />
        <Route path="/welcome/hive/:hiveId" element={<MemberWelcomePage />} />
        <Route path="/admin/reports" element={<AdminReportsPage />} />
        <Route path="/admin/newsletter" element={<AdminNewsletterPage />} />
        <Route path="/admin/funnel" element={<AdminFunnelPage />} />
        <Route path="/admin/dashboard" element={<AdminDashboardPage />} />
        <Route path="/admin" element={<Navigate to="/admin/dashboard" replace />} />
      </Route>

      <Route path="*" element={<NotFoundPage />} />
    </Routes></DirectCallsProvider>
  );
}
