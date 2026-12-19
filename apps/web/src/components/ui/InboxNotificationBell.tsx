import { useCallback, useEffect, useRef, useState } from 'react';
import { HubConnectionBuilder, HubConnectionState, LogLevel } from '@microsoft/signalr';
import { Bell, Check, ChevronLeft, ChevronRight, LoaderCircle } from 'lucide-react';
import { Link } from 'react-router-dom';
import { API_BASE_URL } from '../../config';
import { recoverRealtimeSession, useAuthStore } from '../../features/auth/store/useAuthStore';
import { listInboxNoticePage, markAllInboxNoticesRead, markInboxNoticeRead, type InboxNotice } from '../../features/librarian/notificationsApi';
import './InboxNotificationBell.css';

const timeAgo = (value: string) => {
  const seconds = Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 1000));
  if (seconds < 60) return 'Vừa xong';
  if (seconds < 3600) return `${Math.floor(seconds / 60)} phút trước`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)} giờ trước`;
  if (seconds < 604800) return `${Math.floor(seconds / 86400)} ngày trước`;
  return new Date(value).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });
};

export const InboxNotificationBell: React.FC<{ realtime?: boolean }> = ({ realtime = true }) => {
  const token = useAuthStore((state) => state.accessToken);
  const [items, setItems] = useState<InboxNotice[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [unread, setUnread] = useState(0);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const rootRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    if (!token) { setItems([]); setUnread(0); setLoading(false); return; }
    try {
      const result = await listInboxNoticePage(token, page, 8);
      setItems(result.items);
      setTotalPages(Math.max(1, result.totalPages));
      setUnread(result.unreadCount);
      setError('');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Không tải được thông báo.');
    } finally {
      setLoading(false);
    }
  }, [page, token]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const timer = window.setInterval(() => void load(), 60_000);
    return () => window.clearInterval(timer);
  }, [load]);

  useEffect(() => {
    const refresh = () => { void load(); };
    window.addEventListener('smartlibrary:notifications-refresh', refresh);
    return () => window.removeEventListener('smartlibrary:notifications-refresh', refresh);
  }, [load]);

  useEffect(() => {
    if (!token || !realtime) return undefined;
    let active = true;
    const retryTimers: number[] = [];
    const hub = new HubConnectionBuilder()
      .withUrl(`${API_BASE_URL}/hubs/notifications`, { accessTokenFactory: () => useAuthStore.getState().getAccessToken() })
      .withAutomaticReconnect()
      .configureLogging(LogLevel.Warning)
      .build();
    hub.on('NotificationCreated', (notice: InboxNotice) => {
      if (!active) return;
      if (!notice.isRead) setUnread((count) => count + 1);
      if (page === 1) setItems((current) => [notice, ...current.filter((item) => item.id !== notice.id)].slice(0, 8));
    });
    hub.onreconnected(() => { void load(); });
    const start = async (attempt = 0) => {
      try {
        await hub.start();
        if (!active) await hub.stop();
      } catch (caught) {
        if (!active) return;
        if (await recoverRealtimeSession(caught)) return;
        if (hub.state === HubConnectionState.Disconnected) {
          retryTimers.push(window.setTimeout(() => void start(attempt + 1), Math.min(30_000, 4_000 * (attempt + 1))));
        }
      }
    };
    void start();
    return () => {
      active = false;
      retryTimers.forEach((timer) => window.clearTimeout(timer));
      if (hub.state !== HubConnectionState.Disconnected) void hub.stop();
    };
  }, [load, page, realtime, token]);

  useEffect(() => {
    if (!open) return undefined;
    const close = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);

  const markRead = async (notice: InboxNotice) => {
    if (notice.isRead || !token) return;
    setBusyId(notice.id);
    try {
      await markInboxNoticeRead(token, notice.id);
      setItems((current) => current.map((item) => item.id === notice.id ? { ...item, isRead: true } : item));
      setUnread((count) => Math.max(0, count - 1));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Không thể cập nhật thông báo.');
    } finally { setBusyId(null); }
  };

  const markAllRead = async () => {
    if (!token || unread === 0) return;
    setBusyId('all');
    try {
      await markAllInboxNoticesRead(token);
      setItems((current) => current.map((item) => ({ ...item, isRead: true })));
      setUnread(0);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Không thể cập nhật thông báo.');
    } finally { setBusyId(null); }
  };

  const renderNotice = (notice: InboxNotice) => {
    const body = <>
      <span className="sl-notice-status" aria-hidden="true" />
      <span className="sl-notice-content">
        <strong>{notice.title}</strong>
        <span>{notice.message}</span>
        <small><time dateTime={notice.createdAt} title={new Date(notice.createdAt).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}>{timeAgo(notice.createdAt)}</time><i>·</i>{new Date(notice.createdAt).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</small>
      </span>
      {!notice.isRead && <button type="button" className="sl-notice-read" aria-label="Đánh dấu đã đọc" title="Đánh dấu đã đọc" disabled={busyId === notice.id} onClick={(event) => { event.preventDefault(); event.stopPropagation(); void markRead(notice); }}>{busyId === notice.id ? <LoaderCircle size={15} /> : <Check size={15} />}</button>}
    </>;
    return notice.href
      ? <Link key={notice.id} to={notice.href} className={`sl-notice${notice.isRead ? '' : ' is-unread'}`} onClick={() => { void markRead(notice); setOpen(false); }}>{body}</Link>
      : <article key={notice.id} className={`sl-notice${notice.isRead ? '' : ' is-unread'}`}>{body}</article>;
  };

  return <div className="sl-notifications" ref={rootRef}>
    <button type="button" className={`sl-notifications-trigger${open ? ' is-open' : ''}`} aria-label={`Thông báo${unread ? `, ${unread} chưa đọc` : ''}`} aria-expanded={open} onClick={() => setOpen((value) => !value)}>
      <Bell size={19} strokeWidth={1.9} />
      {unread > 0 && <span className="sl-notifications-count">{unread > 99 ? '99+' : unread}</span>}
    </button>
    {open && <section className="sl-notifications-popover" aria-label="Thông báo">
      <header><div><strong>Thông báo</strong><span>{unread ? `${unread} thông báo chưa đọc` : 'Cập nhật mới nhất'}</span></div><button type="button" disabled={unread === 0 || busyId === 'all'} onClick={() => void markAllRead()}>{busyId === 'all' ? 'Đang lưu…' : 'Đọc tất cả'}</button></header>
      {error && <p className="sl-notifications-error" role="alert">{error}</p>}
      <div className="sl-notifications-list">{loading && !items.length
        ? <p className="sl-notifications-empty"><LoaderCircle size={17} /> Đang tải thông báo…</p>
        : !items.length
          ? <p className="sl-notifications-empty">Bạn chưa có thông báo nào.</p>
          : items.map(renderNotice)}</div>
      {totalPages > 1 && <footer><button type="button" aria-label="Trang trước" disabled={page <= 1} onClick={() => setPage((value) => value - 1)}><ChevronLeft size={16} /></button><span>Trang {page} / {totalPages}</span><button type="button" aria-label="Trang sau" disabled={page >= totalPages} onClick={() => setPage((value) => value + 1)}><ChevronRight size={16} /></button></footer>}
    </section>}
  </div>;
};

