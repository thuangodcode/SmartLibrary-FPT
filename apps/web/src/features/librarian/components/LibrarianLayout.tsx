import React, { useRef, useState } from 'react';
import {
  Bell,
  BookOpen,
  BookCopy,
  BookPlus,
  BookOpenCheck,
  PackageCheck,
  Bookmark,
  Boxes,
  ChartNoAxesCombined,
  ChevronDown,
  Clock3,
  FileCheck,
  LayoutDashboard,
  LogOut,
  MapPin,
  Menu,
  Sparkles,
  Store,
  RotateCcw,
  Users,
  Wallet,
  X,
  CircleHelp,
  MessagesSquare,
  History,
  ShoppingCart,
} from 'lucide-react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import smartLibraryLogo from '../../../assets/figma/auth-logo-fpt.png';
import { useAuthStore } from '../../auth/store/useAuthStore';
import { useToast } from '../../../components/ui/useToast';
import { InboxNotificationBell } from '../../../components/ui/InboxNotificationBell';
import { API_BASE_URL } from '../../../config';
import './LibrarianLayout.css';
import './LibrarianPageTypography.css';

const circulationChildren = [
  { label: 'Mượn sách', to: '/librarian/circulation/loans', icon: BookOpen, end: false },
  { label: 'Trả sách', to: '/librarian/circulation/return', icon: RotateCcw, end: false },
  { label: 'Quá hạn & Sự cố', to: '/librarian/circulation/overdue', icon: Clock3, end: false },
  { label: 'Phí phạt', to: '/librarian/circulation/fines', icon: Wallet, end: false },
  { label: 'Đặt chỗ', to: '/librarian/circulation/reservations', icon: Bookmark, end: false },
];

const supportChildren = [
  { label: 'Đơn tiếp nhận', to: '/librarian/support/requests', icon: CircleHelp, end: true },
  { label: 'Chat hỗ trợ', to: '/librarian/support/chat', icon: MessagesSquare, end: true },
];

const bookChildren = [
  { label: 'Danh mục đầu sách', to: '/librarian/books', icon: BookOpen, end: true },
  { label: 'Danh sách bản sao', to: '/librarian/books/copies?tab=copies', icon: BookCopy, end: true },
  { label: 'Quản lý kho', to: '/librarian/books/copies?tab=sorting', icon: Boxes, end: true },
  { label: 'Quản lý kệ sách', to: '/librarian/books/copies?tab=locations', icon: MapPin, end: true },
];

const acquisitionChildren = [
  { label: 'Tất cả phiếu nhập', to: '/librarian/books/acquisitions', icon: ShoppingCart, end: true },
  { label: 'Chờ duyệt', to: '/librarian/books/acquisitions?status=PendingApproval', icon: FileCheck, end: false },
  { label: 'Đang vận chuyển', to: '/librarian/books/acquisitions?status=InTransit', icon: Boxes, end: false },
  { label: 'Xác nhận giao hàng', to: '/librarian/books/acquisitions?status=Receiving', icon: PackageCheck, end: false },
  { label: 'Chờ bổ sung', to: '/librarian/books/acquisitions?status=WaitingSupplement', icon: PackageCheck, end: false },
  { label: 'Đã hoàn tất', to: '/librarian/books/acquisitions?status=Completed', icon: BookOpenCheck, end: false },
  { label: 'Nhà cung cấp', to: '/librarian/books/acquisition-suppliers', icon: Store, end: true },
];

const navigation = [
  { label: 'Tổng quan', to: '/librarian', icon: LayoutDashboard, end: true },
  { label: 'Quản lý nhập sách', to: '/librarian/books/acquisitions', icon: ShoppingCart, end: false, children: acquisitionChildren },
  { label: 'Quản lý dịch vụ', to: '/librarian/circulation', icon: RotateCcw, end: false, children: circulationChildren },
  { label: 'Quản lý sách', to: '/librarian/books', icon: BookOpen, end: false, children: bookChildren },
  { label: 'Duyệt người đọc', to: '/librarian/registrations', icon: FileCheck, end: false },
  { label: 'Độc giả', to: '/librarian/readers', icon: Users, end: false },
  { label: 'Hỗ trợ độc giả', to: '/librarian/support', icon: CircleHelp, end: false, children: supportChildren },
  { label: 'Tin tức & Thông báo', to: '/librarian/news', icon: Bell, end: false },
  { label: 'Thống kê & báo cáo', to: '/librarian/reports', icon: ChartNoAxesCombined, end: false },
  { label: 'Thiết lập AI nghiệp vụ', to: '/librarian/ai-settings', icon: Sparkles, end: false },
  { label: 'AI đề xuất sách nên nhập', to: '/librarian/ai-recommendations', icon: BookPlus, end: false },
  { label: 'Lịch sử tìm sách AI', to: '/librarian/ai-search-history', icon: History, end: false },
];



export const LibrarianLayout: React.FC = () => {
  const { t } = useTranslation();
  const translatedLabels: Record<string, string> = {
    'Tổng quan': 'shell.librarianOverview', 'Quản lý dịch vụ': 'shell.services', 'Quản lý sách': 'shell.books',
    'Duyệt người đọc': 'shell.approvals', 'Độc giả': 'shell.readers', 'Hỗ trợ độc giả': 'shell.readerSupport',
    'Tin tức & Thông báo': 'shell.news', 'Thống kê & báo cáo': 'shell.librarianReports', 'Thiết lập AI nghiệp vụ': 'shell.librarianAi',
    'AI đề xuất sách nên nhập': 'shell.aiBookAcquisition',
    'Mượn sách': 'shell.circulationLoans', 'Trả sách': 'shell.circulationReturn', 'Đặt chỗ': 'shell.reservations',
    'Quá hạn & Sự cố': 'shell.overdue', 'Phí phạt': 'shell.fines', 'Đơn tiếp nhận': 'shell.supportRequests',
    'Phản hồi đơn': 'shell.supportReplies', 'Chat hỗ trợ': 'shell.supportReplies', 'Hồ sơ cá nhân': 'shell.profile',
    'Danh mục đầu sách': 'shell.bookCatalog', 'Danh sách bản sao': 'shell.bookCopyList',
    'Quản lý kho': 'shell.bookWarehouse', 'Quản lý kệ sách': 'shell.bookShelves',
  };
  const translateLabel = (label: string) => translatedLabels[label] ? t(translatedLabels[label]) : label;
  const location = useLocation();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [railExpanded, setRailExpanded] = useState(false);
  const [circulationOpen, setCirculationOpen] = useState(true);
  const [booksOpen, setBooksOpen] = useState(() => location.pathname.startsWith('/librarian/books') && !location.pathname.includes('/acquisition'));
  const [acquisitionsOpen, setAcquisitionsOpen] = useState(() => location.pathname.includes('/acquisition'));
  const [supportOpen, setSupportOpen] = useState(() => location.pathname.startsWith('/librarian/support'));
  const [taskBadges, setTaskBadges] = useState<Record<string, number>>({});
  const profileMenuRef = useRef<HTMLDetailsElement>(null);
  const user = useAuthStore((state) => state.user);
  const accessToken = useAuthStore((state) => state.accessToken);
  const logout = useAuthStore((state) => state.logout);
  const { showToast } = useToast();
  const navigate = useNavigate();
  const hiddenModuleLabels: Record<string, string> = {
    '/librarian/loans': 'Mượn – Trả',
    '/librarian/fines': 'Quá hạn & Phí phạt',
  };
  const showTooltips = !railExpanded && !sidebarOpen;
  const sidebarClassName = [
    'lib-sidebar',
    sidebarOpen ? 'lib-sidebar-open' : '',
    railExpanded ? 'lib-sidebar--expanded' : 'lib-sidebar--collapsed',
  ].filter(Boolean).join(' ');

  const currentPage = location.pathname === '/librarian/profile'
    ? 'Hồ sơ cá nhân'
    : hiddenModuleLabels[location.pathname]
      ?? circulationChildren.find((item) => location.pathname.startsWith(item.to))?.label
      ?? supportChildren.find((item) => location.pathname.startsWith(item.to))?.label
      ?? navigation.find((item) =>
        item.end ? location.pathname === item.to
          : location.pathname.startsWith(item.to) && item.to !== '/librarian/circulation',
      )?.label
      ?? 'Tổng quan';

  React.useEffect(() => {
    let active = true;
    const fetchTaskBadges = async () => {
      try {
        const token = useAuthStore.getState().accessToken;
        const headers: Record<string, string> = {};
        if (token) headers['Authorization'] = `Bearer ${token}`;
        const [dashboardResponse, circulationResponse, acquisitionResponse, supportRequestsResponse, supportChatsResponse] = await Promise.all([
          fetch(`${API_BASE_URL}/api/v1/dashboard/stats`, { headers }),
          fetch(`${API_BASE_URL}/api/v1/circulation/stats`, { headers }),
          fetch(`${API_BASE_URL}/api/v1/acquisitions`, { headers }),
          fetch(`${API_BASE_URL}/api/v1/support/complaints`, { headers }),
          fetch(`${API_BASE_URL}/api/v1/support/chat/conversations`, { headers }),
        ]);
        const [dashboard, circulation, acquisitions, supportRequests, supportChats] = await Promise.all([
          dashboardResponse.json(), circulationResponse.json(), acquisitionResponse.json(),
          supportRequestsResponse.json(), supportChatsResponse.json(),
        ]);
        if (!active) return;
        const stats = circulation?.data;
        setTaskBadges({
          registrations: Number(dashboard?.data?.pendingRegistrations) || 0,
          circulationLoans: (Number(stats?.pending) || 0) + (Number(stats?.approved) || 0),
          circulationOverdue: Number(stats?.overdue) || 0,
          circulationIncidents: Number(stats?.pendingIncidents) || 0,
          acquisitions: Number(acquisitions?.data?.summary?.receivingCount) || 0,
          acquisitionReceiving: Array.isArray(acquisitions?.data?.items)
            ? acquisitions.data.items.filter((item: { status?: string }) => item.status === 'Receiving').length
            : 0,
          supportRequests: Array.isArray(supportRequests?.data)
            ? supportRequests.data.filter((item: { status?: string }) => item.status === 'Pending' || item.status === 'InProgress').length
            : 0,
          supportChats: Array.isArray(supportChats?.data)
            ? supportChats.data.reduce((sum: number, item: { unreadCount?: number }) => sum + (Number(item.unreadCount) || 0), 0)
            : 0,
        });
      } catch { /* silently ignore */ }
    };
    void fetchTaskBadges();
    const timer = window.setInterval(() => void fetchTaskBadges(), 30000);
    return () => { active = false; window.clearInterval(timer); };
  }, [accessToken]);

  const badgeFor = (to: string) => {
    const count = to === '/librarian/books/acquisitions?status=Receiving'
      ? taskBadges.acquisitionReceiving
      : to === '/librarian/books/acquisitions'
      ? taskBadges.acquisitions
      : to === '/librarian/circulation'
        ? (taskBadges.circulationLoans || 0) + (taskBadges.circulationOverdue || 0) + (taskBadges.circulationIncidents || 0)
        : to === '/librarian/support'
          ? (taskBadges.supportRequests || 0) + (taskBadges.supportChats || 0)
        : to === '/librarian/registrations'
          ? taskBadges.registrations
          : to === '/librarian/support/requests'
            ? taskBadges.supportRequests
            : to === '/librarian/support/chat'
              ? taskBadges.supportChats
          : to === '/librarian/circulation/loans'
            ? taskBadges.circulationLoans
            : to === '/librarian/circulation/overdue'
              ? (taskBadges.circulationOverdue || 0) + (taskBadges.circulationIncidents || 0)
              : 0;
    return count ? <span className={`lib-nav-badge${to.includes('overdue') ? ' lib-nav-badge--urgent' : ''}`} aria-label={`${count} việc cần xử lý`}>{count > 99 ? '99+' : count}</span> : null;
  };

  const handleLogout = () => {
    logout();
    showToast({ type: 'success', title: t('header.logoutSuccess'), message: t('header.logoutMessage') });
    navigate('/login');
  };

  return (
    <div className="lib-shell">
      {sidebarOpen && (
        <button
          className="lib-mobile-scrim"
          aria-label="Đóng menu"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      <aside
        className={sidebarClassName}
        onMouseEnter={() => setRailExpanded(true)}
        onMouseLeave={() => setRailExpanded(false)}
      >
        <div className="lib-brand-row">
          <Link to="/librarian" className="lib-brand" title="SmartLibrary">
            <img src={smartLibraryLogo} alt="" className="lib-brand-logo" />
            <span className="lib-brand-text">
              <strong>SmartLibrary</strong>
              <small>QUẢN TRỊ HỆ THỐNG</small>
            </span>
          </Link>
          <button
            type="button"
            className="lib-sidebar-close"
            aria-label="Đóng menu"
            onClick={() => setSidebarOpen(false)}
          >
            <X size={18} />
          </button>
        </div>

        <div className="lib-nav-caption">MENU CHÍNH</div>
        <nav className="lib-navigation" aria-label="Điều hướng thủ thư">
          {navigation.map((item) => {
            const { label, to, icon: Icon, end, children } = item;
            const displayLabel = translateLabel(label);
            const isSupportGroup = to === '/librarian/support';
            const isBookGroup = to === '/librarian/books';
            const isAcquisitionGroup = to === '/librarian/books/acquisitions';
            const groupOpen = isSupportGroup ? supportOpen : isBookGroup ? booksOpen : isAcquisitionGroup ? acquisitionsOpen : circulationOpen;
            const setGroupOpen = isSupportGroup ? setSupportOpen : isBookGroup ? setBooksOpen : isAcquisitionGroup ? setAcquisitionsOpen : setCirculationOpen;
            const groupActive = isBookGroup ? location.pathname.startsWith(to) && !location.pathname.includes('/acquisition') : location.pathname.startsWith(to);
            return children ? (
              <div className="lib-nav-group" key={to}>
                <button
                  type="button"
                  title={showTooltips ? displayLabel : undefined}
                  data-tooltip={displayLabel}
                  aria-expanded={groupOpen}
                  className={`lib-nav-link lib-nav-parent${groupActive ? ' lib-nav-link-active' : ''}`}
                  onClick={() => setGroupOpen((open) => !open)}
                >
                  <Icon size={20} strokeWidth={1.9} className="lib-nav-icon" />
                  <span className="lib-nav-label">{displayLabel}</span>
                  {badgeFor(to)}
                  <ChevronDown size={16} className={`lib-nav-chevron${groupOpen ? ' lib-nav-chevron-open' : ''}`} />
                </button>
                <div className={`lib-subnavigation${groupOpen ? ' lib-subnavigation-open' : ''}`}>
                  {children.map((child) => (
                    <NavLink
                      key={child.to}
                      to={child.to}
                      end={child.end}
                      title={showTooltips ? translateLabel(child.label) : undefined}
                      data-tooltip={translateLabel(child.label)}
                      onClick={() => setSidebarOpen(false)}
                      className={({ isActive }) => {
                        const isBookCatalogRoute = child.to === '/librarian/books' && location.pathname.startsWith('/librarian/books/categories');
                        const acquisitionStatus = child.to.match(/^\/librarian\/books\/acquisitions\?status=(.+)$/)?.[1] ?? '';
                        const selectedStatus = new URLSearchParams(location.search).get('status') ?? '';
                        const isAcquisitionChild = child.to.startsWith('/librarian/books/acquisitions');
                        const isAcquisitionActive = isAcquisitionChild && location.pathname === '/librarian/books/acquisitions' && acquisitionStatus === selectedStatus;
                        const copyTab = child.to.match(/^\/librarian\/books\/copies\?tab=(copies|sorting|locations)$/)?.[1];
                        const activeCopyTab = new URLSearchParams(location.search).get('tab') || 'copies';
                        const isActiveCopyTab = Boolean(copyTab) && location.pathname === '/librarian/books/copies' && copyTab === activeCopyTab;
                        return `lib-nav-link lib-nav-child${(isAcquisitionChild ? isAcquisitionActive : copyTab ? isActiveCopyTab : isActive) || isBookCatalogRoute ? ' lib-nav-link-active' : ''}`;
                      }}
                    >
                      <child.icon size={16} strokeWidth={1.9} className="lib-nav-icon" />
                      <span className="lib-nav-label">{translateLabel(child.label)}</span>
                      {badgeFor(child.to)}
                    </NavLink>
                  ))}
                </div>
              </div>
            ) : (
              <NavLink
                key={to}
                to={to}
                end={end}
                title={showTooltips ? displayLabel : undefined}
                data-tooltip={displayLabel}
                onClick={() => setSidebarOpen(false)}
                className={({ isActive }) => `lib-nav-link${isActive ? ' lib-nav-link-active' : ''}`}
              >
                <Icon size={20} strokeWidth={1.9} className="lib-nav-icon" />
                <span className="lib-nav-label">{displayLabel}</span>
                {badgeFor(to)}
              </NavLink>
            );
          })}
        </nav>

        <div className="lib-sidebar-bottom">
          <div className="lib-sidebar-help">
            <span className="lib-help-icon"><BookOpen size={18} /></span>
            <div className="lib-help-copy">
              <strong>SmartLibrary</strong>
              <p>{t('shell.libraryManagement')}</p>
            </div>
          </div>
        </div>
      </aside>

      <div className="lib-main">
        <header className="lib-topbar">
          <button
            type="button"
            className="lib-menu-button"
            aria-label={t('header.openMenu')}
            onClick={() => setSidebarOpen(true)}
          >
            <Menu size={21} />
          </button>
          <div className="lib-breadcrumb">
            <span>Thủ thư</span>
            <span className="lib-breadcrumb-separator">/</span>
            <strong>{translateLabel(currentPage)}</strong>
          </div>
          <div className="lib-topbar-actions">
            <InboxNotificationBell />
            <details className="lib-profile-menu" ref={profileMenuRef}>
              <summary className="lib-profile" aria-label={t('header.accountMenu')}>
                {user?.avatarUrl
                  ? <img className="lib-avatar lib-avatar-image" src={user.avatarUrl} alt="" />
                  : <div className="lib-avatar">{user?.fullName?.trim().charAt(0).toUpperCase() || 'T'}</div>}
                <div className="lib-profile-copy">
                  <strong>{user?.fullName || 'Thủ thư SmartLibrary'}</strong>
                  <span>{t('shell.libraryManagement')}</span>
                </div>
                <ChevronDown size={16} className="lib-profile-chevron" />
              </summary>
              <div className="lib-profile-dropdown">
                <Link to="/librarian/profile" onClick={() => { if (profileMenuRef.current) profileMenuRef.current.open = false; }}>
                  <Users size={16} /> {t('shell.profile')}
                </Link>
                <button type="button" onClick={handleLogout}>
                  <LogOut size={16} /> {t('header.logout')}
                </button>
              </div>
            </details>
          </div>
        </header>

        <main className="lib-content">
          <Outlet />
        </main>
      </div>
    </div>
  );
};
