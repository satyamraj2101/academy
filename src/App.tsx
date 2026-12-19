import { useState, useEffect, useLayoutEffect, lazy, Suspense, type ComponentType } from 'react';
import { useNavigate, useLocation, Routes, Route, Link, Navigate, matchPath } from 'react-router-dom';
import { motion, AnimatePresence } from 'motion/react';
import { ActivePage } from './types';
import { Dialog, DialogBackdrop, DialogPanel } from '@headlessui/react';
import { useTheme } from './hooks/useTheme';
import { HapticButton, playPremiumHapticSound, hapticSettings } from './components/HapticButton';
import { AcademyProvider, useAcademy } from './academy/context';
import { AuthDialogProvider, AuthRoute, useAuthDialog } from './academy/AuthDialog';
import { CookieConsentBanner, getStoredCookieConsent } from './components/CookieConsent';
import { AccountMenu } from './components/AccountMenu';
import { SpotLogoLight, SpotLogoDark } from './components/SpotLogo';
import { ProtectedRoute } from './components/ProtectedRoute';
import { NotificationBell } from './components/NotificationBell';
import { EnquiryForm } from './components/EnquiryForm';

// Routes that render their own full-page chrome and must never get the
// marketing header/footer — declared once here so adding a new distraction-free
// page can't silently "forget" to opt out (previously a substring-match on the URL).
const BARE_LAYOUT_ROUTES = [
  '/course-player/:courseId/lesson/:lessonId',
  '/quiz-player/:id',
  '/checkout/:id',
  '/admin/*',
];

import {
  Menu, X, Volume2, VolumeX, Sun, Moon, User, Home, BookOpen, LayoutDashboard, Award, LifeBuoy, Search
} from 'lucide-react';

const AcademyHomeComponent = lazy(() => routeModules.home().then(m => ({ default: m.AcademyHomeComponent })));
const CoursesComponent = lazy(() => routeModules.courses().then(m => ({ default: m.CoursesComponent })));
const CourseDetailComponent = lazy(() => routeModules.courseDetail().then(m => ({ default: m.CourseDetailComponent })));
const CoursePlayerComponent = lazy(() => routeModules.coursePlayer().then(m => ({ default: m.CoursePlayerComponent })));
const PreviewLessonComponent = lazy(() => routeModules.previewLesson().then(m => ({ default: m.PreviewLessonComponent })));
const QuizPlayerComponent = lazy(() => routeModules.quizPlayer().then(m => ({ default: m.QuizPlayerComponent })));
const CertificationsComponent = lazy(() => routeModules.certifications().then(m => ({ default: m.CertificationsComponent })));
const DashboardComponent = lazy(() => routeModules.dashboard().then(m => ({ default: m.DashboardComponent })));
const LeaderboardComponent = lazy(() => routeModules.leaderboard().then(m => ({ default: m.LeaderboardComponent })));
const PracticeLobbyComponent = lazy(() => routeModules.practice().then(m => ({ default: m.PracticeLobbyComponent })));
const RedlineDeskComponent = lazy(() => routeModules.redlineDesk().then(m => ({ default: m.RedlineDeskComponent })));
const PeerReviewsComponent = lazy(() => routeModules.peerReviews().then(m => ({ default: m.PeerReviewsComponent })));
const WalletComponent = lazy(() => import('./pages/academy/Wallet').then(m => ({ default: m.WalletComponent })));
const CourseReviewComponent = lazy(() => import('./pages/academy/CourseReview').then(m => ({ default: m.CourseReviewComponent })));
// Instructors author courses, so that area is part of the studio build only.
const InstructorDashboardComponent = (__TARGET__ === 'studio' ? lazy(() => import('./pages/instructor/InstructorDashboard').then(m => ({ default: m.InstructorDashboardComponent }))) : null) as unknown as ComponentType;
const InstructorCourseBuilderComponent = (__TARGET__ === 'studio' ? lazy(() => import('./pages/instructor/InstructorCourseBuilder').then(m => ({ default: m.InstructorCourseBuilderComponent }))) : null) as unknown as ComponentType;
const InstructorGradingComponent = (__TARGET__ === 'studio' ? lazy(() => import('./pages/instructor/InstructorGrading').then(m => ({ default: m.InstructorGradingComponent }))) : null) as unknown as ComponentType;
const SettingsComponent = lazy(() => routeModules.settings().then(m => ({ default: m.SettingsComponent })));
const SupportComponent = lazy(() => routeModules.support().then(m => ({ default: m.SupportComponent })));
const CheckoutComponent = lazy(() => routeModules.checkout());
const NotFoundComponent = lazy(() => import('./pages/NotFound').then(m => ({ default: m.NotFoundComponent })));
const AdminAppComponent = lazy(() => import('./admin/AdminApp').then(m => ({ default: m.AdminApp })));
import { CommandPalette } from './components/CommandPalette';
import { RouteSkeleton, AvatarBone } from './components/skeletons';
import { RouteProgress } from './components/RouteProgress';
import { routeModules, installPrefetchOnIntent } from './lib/routeLoaders';

function AppLayout() {
  const navigate = useNavigate();
  const location = useLocation();
  const { user, loading: authUnknown, logout } = useAcademy();

  // Which nav item to highlight. A course page counts as Courses; a page that isn't in the nav (settings, the 404 page)
  // highlights nothing, instead of falling back to Home.
  const getActivePageFromPath = (pathname: string): ActivePage | null => {
    const normalizedPath = pathname !== '/' && pathname.endsWith('/') ? pathname.slice(0, -1) : pathname;
    const map: Record<string, ActivePage> = {
      '/': 'academy',
      '/courses': 'courses',
      '/certifications': 'certifications',
      '/login': 'login',
      '/signup': 'signup',
      '/reset-password': 'academy',
      '/help': 'help',
      '/dashboard': 'dashboard',
    };
    if (map[normalizedPath]) return map[normalizedPath];
    if (normalizedPath.startsWith('/courses/')) return 'courses';
    // Everything a signed-in learner reaches from the dashboard keeps the Dashboard tab lit.
    if (['/leaderboard', '/peer-reviews', '/settings', '/practice'].includes(normalizedPath) || normalizedPath.startsWith('/practice/')) return 'dashboard';
    return null;
  };

  const activePage = getActivePageFromPath(location.pathname);
  const searchFocused = new URLSearchParams(location.search).get('focus') === 'search';

  useLayoutEffect(() => {
    window.scrollTo(0, 0);
  }, [location.pathname]);

  // Hover, focus or touch on any link starts loading that page's code and data before the click lands.
  useEffect(() => installPrefetchOnIntent(), []);

  const { theme: themeMode, toggleTheme } = useTheme();
  const { openAuth } = useAuthDialog();
  const [soundEnabled, setSoundEnabled] = useState<boolean>(true);
  const [mobileMenuOpen, setMobileMenuOpen] = useState<boolean>(false);
  const [cookieConsent, setCookieConsent] = useState<'accepted' | 'declined' | null>(() => getStoredCookieConsent());

  // Central proposal-modal state — every page's "Schedule Free Assessment" CTA
  // (via <BottomCTA>) calls this. It used to be wired per-page but the handler
  // had gone missing entirely, so every one of those buttons (including the
  // homepage's own primary CTA) threw and crashed the whole app on click.
  const [proposalModalOpen, setProposalModalOpen] = useState(false);
  const [proposalService, setProposalService] = useState('');
  const openProposalModal = (service?: string) => {
    setProposalService(service || '');
    setProposalModalOpen(true);
  };

  const [scrolled, setScrolled] = useState<boolean>(false);
  const [scrollY, setScrollY] = useState<number>(0);
  const [scrollPercentage, setScrollPercentage] = useState<number>(0);

  useEffect(() => {
    hapticSettings.soundEnabled = soundEnabled;
  }, [soundEnabled]);

  useEffect(() => {
    const handleScrollDynamics = () => {
      const position = window.scrollY;
      setScrollY(position);
      setScrolled(position > 15);
      const winScroll = document.body.scrollTop || document.documentElement.scrollTop;
      const height = document.documentElement.scrollHeight - document.documentElement.clientHeight;
      setScrollPercentage(height > 0 ? (winScroll / height) * 100 : 0);
    };
    window.addEventListener('scroll', handleScrollDynamics);
    return () => window.removeEventListener('scroll', handleScrollDynamics);
  }, []);

  const handlePageNavigation = (page: ActivePage | string) => {
    playPremiumHapticSound('click');
    navigate(page === 'academy' || page === 'home' ? '/' : `/${page}`);
    setMobileMenuOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleLogout = () => {
    playPremiumHapticSound('click');
    logout();
    navigate('/');
    setMobileMenuOpen(false);
  };

  const getThemeClasses = () => {
    // The student view paints its backdrop on <body> (see index.css), so its root stays transparent; admin keeps the flat fill.
    const bg = isAdminRoute ? (themeMode === 'dark' ? 'bg-surface-950' : 'bg-slate-50') : 'bg-transparent';
    return themeMode === 'dark' ? `${bg} text-slate-100 dark` : `${bg} text-slate-900`;
  };

  // Skip header/footer on routes that render their own full-page chrome (see BARE_LAYOUT_ROUTES above)
  const isBareLayout = BARE_LAYOUT_ROUTES.some(pattern => matchPath(pattern, location.pathname));
  // The login/signup screens put a dark panel under the fixed header; a see-through header turned that into a muddy grey bar.
  const isAuthSplit = location.pathname === '/login' || location.pathname === '/signup';
  // The student view has its own theme (see .academy-ui in index.css); the admin app keeps the shared one.
  const isAdminRoute = location.pathname.startsWith('/admin');
  // Dialogs and menus render in a portal under <body>, outside the wrapper, so the theme class also goes on <body>.
  useEffect(() => {
    document.body.classList.toggle('academy-ui', !isAdminRoute);
    return () => document.body.classList.remove('academy-ui');
  }, [isAdminRoute]);



  return (
    <div className={`min-h-screen font-sans flex flex-col justify-between ${isAdminRoute ? '' : 'academy-ui'} ${getThemeClasses()}`}>
      {isAdminRoute && (
        <div className="fixed inset-0 overflow-hidden pointer-events-none z-0">
          <div className="absolute -top-1/4 -left-1/4 w-[70vw] h-[70vw] rounded-full bg-indigo-500/[0.04] dark:bg-indigo-500/[0.07] filter blur-[100px]" />
          <div className="absolute -bottom-1/4 -right-1/4 w-[60vw] h-[60vw] rounded-full bg-sky-500/[0.05] dark:bg-sky-500/[0.06] filter blur-[100px]" />
          <div className="absolute inset-0 bg-noise mix-blend-overlay"></div>
        </div>
      )}

      <RouteProgress />
      <a href="#main" className="skip-link">Skip to content</a>

      {!isBareLayout && (
        <div className="fixed top-0 z-50 w-full flex flex-col">
          <header className={`glass-bar w-full transition-[padding] duration-200 ${scrolled && !isAuthSplit ? 'py-1.5 md:py-2' : 'py-1.5 md:py-3'}`}>
            <div className="page-frame flex items-center justify-between z-10 relative">
              <HapticButton onClick={() => handlePageNavigation('/')} className="flex items-center gap-2">
                <SpotLogoLight className="h-8 md:h-10 w-auto block dark:hidden" />
                <SpotLogoDark className="h-8 md:h-10 w-auto hidden dark:block" />
                <span className="ml-2 hidden border-l border-line pl-3 text-sm text-muted lg:inline">Academy</span>
              </HapticButton>

              <div className="hidden md:flex items-center gap-3 lg:gap-6">
                <nav className="flex items-center gap-1 whitespace-nowrap">
                  {user && (
                    <Link to="/dashboard" aria-current={activePage === 'dashboard' ? 'page' : undefined} className={`nav-pill ${activePage === 'dashboard' ? 'nav-pill--on' : ''}`}>My learning</Link>
                  )}
                  <Link to="/courses" aria-current={activePage === 'courses' ? 'page' : undefined} className={`nav-pill ${activePage === 'courses' ? 'nav-pill--on' : ''}`}>Catalogue</Link>
                  <Link to="/certifications" aria-current={activePage === 'certifications' ? 'page' : undefined} className={`nav-pill ${activePage === 'certifications' ? 'nav-pill--on' : ''}`}>Certifications</Link>
                  <Link to="/help" aria-current={activePage === 'help' ? 'page' : undefined} className={`nav-pill ${activePage === 'help' ? 'nav-pill--on' : ''}`}>Help</Link>
                  
                  <div className="w-px h-4 bg-line mx-1 lg:mx-2" />
                  
                  {authUnknown ? (
                    <AvatarBone className="mx-3 h-8 w-8" />
                  ) : user ? (
                    <>
                      <NotificationBell />
                      <AccountMenu user={user} onLogout={handleLogout} />
                    </>
                  ) : (
                    <>
                      <HapticButton onClick={() => openAuth('signin')} className="px-3 py-1.5 text-sm text-muted hover:text-ink transition-colors">Sign in</HapticButton>
                      <HapticButton onClick={() => openAuth('signup')} className="px-4 py-2 bg-primary hover:bg-primary-hover text-on-primary text-sm font-medium rounded-control transition-colors">Sign up</HapticButton>
                    </>
                  )}
                </nav>

                <div className="flex items-center gap-2">
                  <HapticButton onClick={toggleTheme} aria-label={themeMode === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'} className="p-2 border border-line rounded-control hover:bg-surface-2 text-ink transition-colors cursor-pointer">
                    {themeMode === 'dark' ? <Moon className="w-4 h-4 text-slate-400" strokeWidth={1.5} /> : <Sun className="w-4 h-4 text-muted" strokeWidth={1.5} />}
                  </HapticButton>
                </div>
              </div>

              {/* Mobile menu trigger is handled by the bottom bar now, but we keep the theme toggle visible on top */}
              <div className="md:hidden flex items-center gap-2">
                <HapticButton onClick={toggleTheme} aria-label={themeMode === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'} className="p-2.5 text-ink">
                  {themeMode === 'dark' ? <Moon className="w-5 h-5 text-slate-400" strokeWidth={1.5} /> : <Sun className="w-5 h-5 text-muted" strokeWidth={1.5} />}
                </HapticButton>
              </div>
            </div>
          </header>
          
          <AnimatePresence>
            <Dialog open={mobileMenuOpen} onClose={() => setMobileMenuOpen(false)} className="relative z-[60] md:hidden">
              <DialogBackdrop className="fixed inset-0 bg-black/40" />
              <div className="fixed inset-0 flex justify-end">
                <DialogPanel className="relative flex w-full max-w-xs flex-col overflow-y-auto border-l border-line bg-raised shadow-floating h-full">
                  <div className="flex items-center justify-between p-4 border-b border-line">
                    <span className="font-medium text-ink">Menu</span>
                    <button type="button" onClick={() => setMobileMenuOpen(false)} className="p-2 text-muted rounded-full hover:bg-surface-2">
                      <X className="h-6 w-6" aria-hidden="true" />
                    </button>
                  </div>
                  <div className="p-4 space-y-4">
                    {user && (
                      <div className="pb-4 mb-4 border-b border-line flex items-center gap-3">
                        <div className="w-10 h-10 rounded-full bg-surface-2 text-primary flex items-center justify-center font-semibold">
                          {user.fullName ? user.fullName.charAt(0).toUpperCase() : <User className="w-5 h-5" />}
                        </div>
                        <div>
                          <p className="font-medium text-sm text-ink">{user.fullName}</p>
                          <p className="text-xs text-muted">{user.email}</p>
                        </div>
                      </div>
                    )}
                    {user && (
                      <HapticButton onClick={() => handlePageNavigation('dashboard')} className="w-full p-3 bg-surface-2 text-sm font-medium text-ink rounded-control text-left flex items-center gap-3"><LayoutDashboard className="w-5 h-5 text-muted" strokeWidth={1.5} /> My learning</HapticButton>
                    )}
                    <HapticButton onClick={() => handlePageNavigation('courses')} className="w-full p-3 bg-surface-2 text-sm font-medium text-ink rounded-control text-left flex items-center gap-3"><BookOpen className="w-5 h-5 text-muted" strokeWidth={1.5} /> Catalogue</HapticButton>
                    <HapticButton onClick={() => handlePageNavigation('certifications')} className="w-full p-3 bg-surface-2 text-sm font-medium text-ink rounded-control text-left flex items-center gap-3"><Award className="w-5 h-5 text-muted" strokeWidth={1.5} /> Certifications</HapticButton>
                    <HapticButton onClick={() => handlePageNavigation('help')} className="w-full p-3 bg-surface-2 text-sm font-medium text-ink rounded-control text-left flex items-center gap-3"><LifeBuoy className="w-5 h-5 text-muted" strokeWidth={1.5} /> Help and contact</HapticButton>
                    {user && <HapticButton onClick={() => handlePageNavigation('wallet')} className="w-full p-3 bg-surface-2 text-sm font-medium text-ink rounded-control text-left flex items-center gap-3"><User className="w-5 h-5 text-slate-500" strokeWidth={1.5} /> Wallet and referrals</HapticButton>}
                    
                    {user ? (
                      <>
                        <HapticButton onClick={handleLogout} className="w-full p-3 text-sm font-medium text-muted rounded-control text-left flex items-center gap-3 mt-8 border border-strong">Sign out</HapticButton>
                      </>
                    ) : (
                      <>
                        <HapticButton onClick={() => { setMobileMenuOpen(false); openAuth('signin'); }} className="w-full p-3 bg-surface-2 text-sm font-medium text-ink rounded-control text-left flex items-center gap-3 mt-4">Sign in</HapticButton>
                        <HapticButton onClick={() => { setMobileMenuOpen(false); openAuth('signup'); }} className="w-full p-3 bg-primary text-sm font-medium text-on-primary rounded-control text-left flex items-center gap-3">Create account</HapticButton>
                      </>
                    )}
                  </div>
                </DialogPanel>
              </div>
            </Dialog>
          </AnimatePresence>
        </div>
      )}

      <main id="main" tabIndex={-1} className="flex-grow w-full z-10 relative outline-none">
        <AnimatePresence mode="wait">
          <motion.div key={location.pathname.startsWith('/admin') ? 'admin' : (activePage ?? location.pathname)} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }}>
            <Suspense fallback={<RouteSkeleton />}>
              <Routes location={location}>
                <Route path="/" element={<AcademyHomeComponent onNavigate={handlePageNavigation} onOpenProposalModal={openProposalModal} />} />
                <Route path="/courses" element={<CoursesComponent onOpenProposalModal={openProposalModal} />} />
                <Route path="/courses/:id" element={<CourseDetailComponent />} />
                <Route path="/courses/:id/review" element={<ProtectedRoute><CourseReviewComponent /></ProtectedRoute>} />
                <Route path="/wallet" element={<ProtectedRoute><WalletComponent /></ProtectedRoute>} />
                <Route path="/preview/:lessonId" element={<PreviewLessonComponent />} />
                <Route path="/course-player/:courseId/lesson/:lessonId" element={<ProtectedRoute><CoursePlayerComponent /></ProtectedRoute>} />
                <Route path="/quiz-player/:id" element={<ProtectedRoute><QuizPlayerComponent /></ProtectedRoute>} />
                <Route path="/certifications" element={<CertificationsComponent />} />
                <Route path="/help" element={<SupportComponent onOpenProposalModal={openProposalModal} />} />
                <Route path="/support" element={<Navigate to="/help" replace />} />
                <Route path="/contact" element={<Navigate to="/help#contact" replace />} />
                <Route path="/login" element={<AuthRoute mode="signin"><AcademyHomeComponent onNavigate={handlePageNavigation} onOpenProposalModal={openProposalModal} /></AuthRoute>} />
                <Route path="/signup" element={<AuthRoute mode="signup"><AcademyHomeComponent onNavigate={handlePageNavigation} onOpenProposalModal={openProposalModal} /></AuthRoute>} />
                <Route path="/reset-password" element={<AuthRoute mode="reset"><AcademyHomeComponent onNavigate={handlePageNavigation} onOpenProposalModal={openProposalModal} /></AuthRoute>} />
                <Route path="/dashboard" element={<ProtectedRoute><DashboardComponent /></ProtectedRoute>} />
                <Route path="/leaderboard" element={<ProtectedRoute><LeaderboardComponent /></ProtectedRoute>} />
                <Route path="/practice" element={<PracticeLobbyComponent />} />
                <Route path="/practice/:missionId" element={<ProtectedRoute><RedlineDeskComponent /></ProtectedRoute>} />
                <Route path="/peer-reviews" element={<ProtectedRoute><PeerReviewsComponent /></ProtectedRoute>} />
                {__TARGET__ === 'studio' && (
                  <>
                    <Route path="/instructor" element={<ProtectedRoute><InstructorDashboardComponent /></ProtectedRoute>} />
                    <Route path="/instructor/courses/:id" element={<ProtectedRoute><InstructorCourseBuilderComponent /></ProtectedRoute>} />
                    <Route path="/instructor/grading" element={<ProtectedRoute><InstructorGradingComponent /></ProtectedRoute>} />
                  </>
                )}
                <Route path="/settings" element={<ProtectedRoute><SettingsComponent onOpenProposalModal={openProposalModal} /></ProtectedRoute>} />
                <Route path="/checkout/:id" element={<ProtectedRoute><CheckoutComponent /></ProtectedRoute>} />
                <Route path="/admin/*" element={<AdminAppComponent />} />
                <Route path="*" element={<NotFoundComponent />} />
              </Routes>
            </Suspense>
          </motion.div>
        </AnimatePresence>
      </main>

      {!isBareLayout && (
        <nav aria-label="Main" className="md:hidden fixed bottom-0 left-0 right-0 bg-surface/90 backdrop-blur-md border-t border-line pb-safe z-50 flex items-center justify-around px-2 pt-2 pb-2">
          {/* Four labelled items. While we do not yet know who is signed in, "Me" is a placeholder, never "Sign in":
              the Me item opens the menu, where sign in, sign out, certifications and help live. */}
          {([
            { id: 'home', to: '/', label: 'Home', Icon: Home, on: activePage === 'academy' },
            { id: 'learn', to: user ? '/dashboard' : '/courses', label: 'Learn', Icon: BookOpen, on: user ? activePage === 'dashboard' || (activePage === 'courses' && !searchFocused) : activePage === 'courses' && !searchFocused },
            { id: 'search', to: '/courses?focus=search', label: 'Search', Icon: Search, on: activePage === 'courses' && searchFocused },
          ]).map(({ id, to, label, Icon, on }) => (
            <Link key={id} to={to} aria-current={on ? 'page' : undefined} onClick={() => { playPremiumHapticSound('click'); setMobileMenuOpen(false); }} className={`flex min-h-[44px] min-w-[64px] flex-col items-center p-2 rounded-control transition-colors ${on ? 'text-primary' : 'text-muted hover:text-ink'}`}>
              <Icon className="w-5 h-5 mb-1" strokeWidth={on ? 2 : 1.5} aria-hidden="true" />
              <span className="text-xs font-medium">{label}</span>
            </Link>
          ))}
          {authUnknown ? (
            <div className="flex min-h-[44px] min-w-[64px] flex-col items-center p-2" aria-hidden="true">
              <AvatarBone className="mb-1 h-5 w-5" />
              <span className="h-3 w-6 rounded bg-slate-200 motion-safe:animate-pulse dark:bg-slate-800" />
            </div>
          ) : (
            <button type="button" onClick={() => setMobileMenuOpen(true)} aria-haspopup="dialog" className={`flex min-h-[44px] min-w-[64px] flex-col items-center p-2 rounded-control transition-colors ${mobileMenuOpen ? 'text-primary' : 'text-muted hover:text-ink'}`}>
              <User className="w-5 h-5 mb-1" strokeWidth={1.5} aria-hidden="true" />
              <span className="text-xs font-medium">Me</span>
            </button>
          )}
        </nav>
      )}

      {/* Proposal / free-assessment modal — opened from BottomCTA on every page */}
      <Dialog open={proposalModalOpen} onClose={() => setProposalModalOpen(false)} className="relative z-[60]">
        <DialogBackdrop className="fixed inset-0 bg-slate-950/70 backdrop-blur-sm" />
        <div className="fixed inset-0 flex items-end sm:items-center justify-center sm:p-4 overflow-y-auto">
          <DialogPanel className="relative w-full sm:max-w-2xl bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-card shadow-floating max-h-[92vh] overflow-y-auto">
            <button
              onClick={() => setProposalModalOpen(false)}
              className="absolute top-4 right-4 z-10 p-2 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 hover:text-slate-900 dark:hover:text-white transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
            <div className="p-6 sm:p-10">
              <EnquiryForm
                lang="en"
                isInModal
                preselectedService={proposalService}
                onSuccess={() => setProposalModalOpen(false)}
              />
            </div>
          </DialogPanel>
        </div>
      </Dialog>

      {!isBareLayout && (
        <footer className={`z-10 mt-10 w-full border-t border-slate-200 bg-slate-50 pb-24 pt-12 dark:border-slate-800 dark:bg-slate-950 md:pb-10 ${isAdminRoute ? '' : 'site-footer dark'}`}>
          <div className="page-frame">
            <div className="grid gap-10 sm:grid-cols-2 lg:grid-cols-[1.4fr_1fr_1fr_1fr]">
              <div className="max-w-xs">
                <SpotLogoDark className="hidden h-8 w-auto dark:block" />
                <SpotLogoLight className="block h-8 w-auto dark:hidden" />
                <p className="mt-4 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                  Practical courses on contracts and the technology that runs them, from the CLM team at SpotCLM.
                </p>
              </div>
              <nav aria-label="Learn">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Learn</h2>
                <ul className="mt-3 space-y-1 text-sm">
                  <li><Link to="/courses" className="inline-block py-1.5 text-slate-600 transition-colors hover:text-slate-900 dark:text-slate-400 dark:hover:text-white">Courses</Link></li>
                  <li><Link to="/certifications" className="inline-block py-1.5 text-slate-600 transition-colors hover:text-slate-900 dark:text-slate-400 dark:hover:text-white">Certifications</Link></li>
                  <li><Link to="/certifications#verify" className="inline-block py-1.5 text-slate-600 transition-colors hover:text-slate-900 dark:text-slate-400 dark:hover:text-white">Verify a certificate</Link></li>
                </ul>
              </nav>
              <nav aria-label="SpotCLM">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-white">SpotCLM</h2>
                <ul className="mt-3 space-y-1 text-sm">
                  <li><a href="https://www.spotclm.com" target="_blank" rel="noopener noreferrer" className="inline-block py-1.5 text-slate-600 transition-colors hover:text-slate-900 dark:text-slate-400 dark:hover:text-white">CLM consulting</a></li>
                  <li><a href="https://www.linkedin.com/company/spotclm" target="_blank" rel="noopener noreferrer" className="inline-block py-1.5 text-slate-600 transition-colors hover:text-slate-900 dark:text-slate-400 dark:hover:text-white">LinkedIn</a></li>
                </ul>
              </nav>
              <nav aria-label="Help">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Help</h2>
                <ul className="mt-3 space-y-1 text-sm">
                  <li><Link to="/help" className="inline-block py-1.5 text-slate-600 transition-colors hover:text-slate-900 dark:text-slate-400 dark:hover:text-white">Help and contact</Link></li>
                  <li><a href="mailto:info@spotclm.com" className="inline-block py-1.5 text-slate-600 transition-colors hover:text-slate-900 dark:text-slate-400 dark:hover:text-white">info@spotclm.com</a></li>
                </ul>
              </nav>
            </div>
            <p className="mt-10 border-t border-slate-200 pt-6 text-xs text-slate-500 dark:border-slate-800">© {new Date().getFullYear()} SpotCLM. All rights reserved.</p>
          </div>
        </footer>
      )}
      
      {!isBareLayout && <CookieConsentBanner onDecision={setCookieConsent} />}
    </div>
  );
}

export default function App() {
  return (
    <AcademyProvider>
      <AuthDialogProvider>
        <AppLayout />
        <CommandPalette />
      </AuthDialogProvider>
    </AcademyProvider>
  );
}
