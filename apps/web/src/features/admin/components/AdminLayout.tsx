import { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  Bot,
  ChartNoAxesCombined,
  ChevronDown,
  ChevronRight,
  CircleDollarSign,
  FileText,
  LayoutDashboard,
  LogOut,
  Menu,
  PanelLeft,
  ClipboardList,
  BookOpenCheck,
  Boxes,
  ShieldCheck,
  ShoppingCart,
  UsersRound,
  X,
} from 'lucide-react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import smartLibraryLogo from '../../../assets/figma/auth-logo-fpt.png';
import { useAuthStore } from '../../auth/store/useAuthStore';
import { useToast } from '../../../components/ui/useToast';
import { InboxNotificationBell } from '../../../components/ui/InboxNotificationBell';
import './AdminLayout.css';
import './AdminPageTypography.css';

const navigation = [
  { label: 'Tổng quan', to: '/admin', icon: LayoutDashboard, end: true },
  { label: 'Quản lý người dùng', to: '/admin/users', icon: UsersRound, end: false },
  { label: 'Quản lý quy định', to: '/admin/regulations', icon: ShieldCheck, end: false },
  { label: 'Quản lý chính sách', to: '/admin/policies', icon: FileText, end: false },
  { label: 'Thống kê & báo cáo', to: '/admin/reports', icon: ChartNoAxesCombined, end: false },
  { label: 'Quản lý nhập sách', to: '/admin/acquisitions', icon: ShoppingCart, end: false },
  { label: 'Cấu hình AI', to: '/admin/ai-settings', icon: Bot, end: false },
];

const reportNavigation = [
  { label: 'Hoạt động thư viện', to: '/admin/reports/activity', icon: BookOpenCheck },
  { label: 'Tài chính', to: '/admin/reports/finance', icon: CircleDollarSign },
  { label: 'Kho sách', to: '/admin/collection', icon: Boxes },
  { label: 'Theo dõi giao việc', to: '/admin/reports/assignments', icon: ClipboardList },
  { label: 'Thư viện báo cáo', to: '/admin/reports/library', icon: FileText },
  { label: 'Quản lý mẫu báo cáo', to: '/admin/reports/templates', icon: FileText },
];

const acquisitionNavigation = [
  { label: 'Tất cả phiếu nhập', to: '/admin/acquisitions', icon: ShoppingCart, status: '' },
  { label: 'Chờ duyệt', to: '/admin/acquisitions?status=PendingApproval', icon: FileText, status: 'PendingApproval' },
  { label: 'Đang vận chuyển', to: '/admin/acquisitions?status=InTransit', icon: Boxes, status: 'InTransit' },
  { label: 'Đang xác nhận giao hàng', to: '/admin/acquisitions?status=Receiving', icon: ClipboardList, status: 'Receiving' },
  { label: 'Chờ bổ sung', to: '/admin/acquisitions?status=WaitingSupplement', icon: ClipboardList, status: 'WaitingSupplement' },
  { label: 'Đã hoàn tất', to: '/admin/acquisitions?status=Completed', icon: BookOpenCheck, status: 'Completed' },
];

export const AdminLayout: React.FC = () => {
  const { t } = useTranslation();
  const translatedLabels: Record<string, string> = {
    'Tổng quan': 'shell.adminOverview', 'Quản lý người dùng': 'shell.users', 'Quản lý chính sách': 'shell.policies',
    'Quản lý quy định': 'shell.regulations', 'Thống kê & báo cáo': 'shell.reports', 'Cấu hình AI': 'shell.aiSettings',
    'Theo dõi giao việc': 'shell.reportAssignments', 'Hoạt động thư viện': 'shell.reportActivity', 'Tài chính': 'shell.reportFinance',
    'Kho sách': 'shell.reportCollection', 'Thư viện báo cáo': 'shell.reportLibrary',
    'Quản lý mẫu báo cáo': 'shell.reportTemplates',
  };
  const translateLabel = (label: string) => translatedLabels[label] ? t(translatedLabels[label]) : label;
  const [mobileOpen, setMobileOpen] = useState(false);
  const [railExpanded, setRailExpanded] = useState(false);
  const [hoverCapable, setHoverCapable] = useState(true);
  const location = useLocation();
  const [acquisitionMenuOpen, setAcquisitionMenuOpen] = useState(() => location.pathname.startsWith('/admin/acquisitions'));
  const [reportsMenuOpen, setReportsMenuOpen] = useState(false);
  const profileMenuRef = useRef<HTMLDetailsElement>(null);
  const user = useAuthStore((state) => state.user);
  const logout = useAuthStore((state) => state.logout);
  const { showToast } = useToast();
  const navigate = useNavigate();

  const isItemActive = (to: string, end?: boolean) => {
    if (to === '/admin/reports') {
      return (
        location.pathname === '/admin/reports'
        || location.pathname.startsWith('/admin/reports/')
      );
    }
    if (to === '/admin/acquisitions') return location.pathname.startsWith(to);
    return end ? location.pathname === to : location.pathname.startsWith(to);
  };

  useEffect(() => {
    const mq = window.matchMedia('(hover: hover) and (pointer: fine)');
    const sync = () => setHoverCapable(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  const handleLogout = () => {
    logout();
    showToast({ type: 'success', title: t('header.logoutSuccess'), message: t('header.logoutMessage') });
    navigate('/login');
  };

  const collapsed = !railExpanded;
  const showTooltips = collapsed && !mobileOpen;

  const sidebarClassName = [
    'admin-sidebar',
    mobileOpen ? 'admin-sidebar-open' : '',
    railExpanded ? 'admin-sidebar--expanded' : 'admin-sidebar--collapsed',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className="admin-shell">
      {mobileOpen && (
        <button
          type="button"
          className="admin-mobile-scrim"
          aria-label="Đóng menu"
          onClick={() => setMobileOpen(false)}
        />
      )}

      <aside
        className={sidebarClassName}
        onMouseEnter={() => setRailExpanded(true)}
        onMouseLeave={() => setRailExpanded(false)}
      >
        <div className="admin-brand-row">
          <Link to="/admin" className="admin-brand" title="SmartLibrary">
            <img src={smartLibraryLogo} alt="" className="admin-brand-logo" />
            <span className="admin-brand-text">
              <strong>SmartLibrary</strong>
              <small>QUẢN TRỊ HỆ THỐNG</small>
            </span>
          </Link>
          <button
            type="button"
            className="admin-sidebar-close"
            aria-label="Đóng menu"
            onClick={() => setMobileOpen(false)}
          >
            <X size={18} />
          </button>
        </div>

        {!hoverCapable && (
          <button
            type="button"
            className="admin-rail-toggle"
            aria-label={railExpanded ? 'Thu gọn menu' : 'Mở rộng menu'}
            aria-expanded={railExpanded}
            onClick={() => setRailExpanded((v) => !v)}
          >
            {railExpanded ? <PanelLeft size={18} /> : <ChevronRight size={18} />}
            <span className="admin-rail-toggle-label">{railExpanded ? 'Thu gọn' : 'Mở rộng'}</span>
          </button>
        )}

        <div className="admin-nav-caption">MENU CHÍNH</div>
        <nav className="admin-navigation" aria-label="Điều hướng quản trị">
          {navigation.map(({ label, to, icon: Icon, end }) => {
            const active = isItemActive(to, end);
            return <div className="admin-nav-group" key={to}>
              {to === '/admin/reports' || to === '/admin/acquisitions' ? (
                <button
                  type="button"
                  title={showTooltips ? translateLabel(label) : undefined}
                  data-tooltip={translateLabel(label)}
                  aria-expanded={to === '/admin/reports' ? reportsMenuOpen : acquisitionMenuOpen}
                  aria-controls={to === '/admin/reports' ? 'admin-report-subnavigation' : 'admin-acquisition-subnavigation'}
                  onClick={() => to === '/admin/reports' ? setReportsMenuOpen((open) => !open) : setAcquisitionMenuOpen((open) => !open)}
                  className={`admin-nav-link admin-nav-toggle${active ? ' admin-nav-link-active' : ''}`}
                >
                  <Icon size={20} strokeWidth={1.9} className="admin-nav-icon" />
                  <span className="admin-nav-label">{translateLabel(label)}</span>
                  <ChevronDown size={16} className={`admin-nav-chevron${(to === '/admin/reports' ? reportsMenuOpen : acquisitionMenuOpen) ? ' admin-nav-chevron-open' : ''}`} />
                </button>
              ) : (
                <NavLink
                  to={to}
                  end={end}
                  title={showTooltips ? label : undefined}
                  data-tooltip={translateLabel(label)}
                  onClick={() => setMobileOpen(false)}
                  className={`admin-nav-link${active ? ' admin-nav-link-active' : ''}`}
                >
                  <Icon size={20} strokeWidth={1.9} className="admin-nav-icon" />
                  <span className="admin-nav-label">{translateLabel(label)}</span>
                </NavLink>
              )}
              {to === '/admin/reports' && <div id="admin-report-subnavigation" className={`admin-subnavigation${reportsMenuOpen ? ' admin-subnavigation-open' : ''}`} aria-label={translateLabel('Thống kê & báo cáo')}>
                {reportNavigation.map(({ label: reportLabel, to: reportTo, icon: ReportIcon }) => (
                  <NavLink
                    key={reportTo}
                    to={reportTo}
                    title={showTooltips ? reportLabel : undefined}
                    data-tooltip={translateLabel(reportLabel)}
                    onClick={() => setMobileOpen(false)}
                    className={({ isActive: reportActive }) => `admin-subnav-link${reportActive ? ' admin-subnav-link-active' : ''}`}
                  >
                    <ReportIcon size={16} strokeWidth={1.9} className="admin-subnav-icon" />
                    <span className="admin-nav-label">{translateLabel(reportLabel)}</span>
                  </NavLink>
                ))}
              </div>}
              {to === '/admin/acquisitions' && <div id="admin-acquisition-subnavigation" className={`admin-subnavigation${acquisitionMenuOpen ? ' admin-subnavigation-open' : ''}`} aria-label="Quản lý nhập sách">
                {acquisitionNavigation.map(({ label: childLabel, to: childTo, icon: ChildIcon, status: childStatus }) => <NavLink key={childTo} to={childTo} title={showTooltips ? childLabel : undefined} data-tooltip={childLabel} onClick={() => setMobileOpen(false)} className={`admin-subnav-link${(new URLSearchParams(location.search).get('status') || '') === childStatus && location.pathname.startsWith('/admin/acquisitions') ? ' admin-subnav-link-active' : ''}`}><ChildIcon size={16} strokeWidth={1.9} className="admin-subnav-icon" /><span className="admin-nav-label">{childLabel}</span></NavLink>)}
              </div>}
            </div>;
          })}
        </nav>

        <div className="admin-sidebar-bottom">
          <div className="admin-sidebar-help">
            <span className="admin-help-icon"><BookOpen size={18} /></span>
            <div className="admin-help-copy">
              <strong>SmartLibrary</strong>
              <p>{t('shell.libraryManagement')}</p>
            </div>
          </div>
        </div>
      </aside>

      <div className="admin-main">
        <header className="admin-topbar">
          <button
            type="button"
            className="admin-menu-button"
            aria-label={t('header.openMenu')}
            onClick={() => setMobileOpen(true)}
          >
            <Menu size={21} />
          </button>
          <div className="admin-topbar-actions">
            <InboxNotificationBell />
            <span className="admin-topbar-divider" />
            <details className="admin-profile-menu" ref={profileMenuRef}>
              <summary className="admin-profile" aria-label={t('header.accountMenu')}>
              {user?.avatarUrl
                ? <img className="admin-avatar admin-avatar-image" src={user.avatarUrl} alt="" />
                : <div className="admin-avatar">{user?.fullName?.trim().charAt(0).toUpperCase() || 'A'}</div>}
              <div className="admin-profile-copy">
                <strong>{user?.fullName || t('shell.administrator')}</strong>
                <span>{t('shell.administrator')}</span>
              </div>
              <ChevronDown size={16} className="admin-profile-chevron" />
              </summary>
              <div className="admin-profile-dropdown">
                <Link to="/admin/profile" onClick={() => { if (profileMenuRef.current) profileMenuRef.current.open = false; }}>
                  <UsersRound size={16} /> {t('shell.profile')}
                </Link>
                <button type="button" onClick={handleLogout}>
                  <LogOut size={16} /> {t('header.logout')}
                </button>
              </div>
            </details>
          </div>
        </header>

        <main className="admin-content">
          <Outlet />
        </main>
      </div>
    </div>
  );
};
