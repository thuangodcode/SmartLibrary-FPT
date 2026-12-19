import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bookmark, QrCode, RefreshCw } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { API_BASE_URL } from '../../../config';
import { parseApiResponse } from '../../../lib/api';

interface Reservation {
  id: string;
  bookId: string;
  readerName?: string;
  readerEmail?: string;
  readerCode?: string | null;
  bookTitle: string;
  bookCode?: string;
  bookAuthors?: string | null;
  qrCode?: string;
  status: string;
  reservedAt: string;
  queuedAt?: string;
  queuePosition?: number | null;
  missCount?: number;
  expiresAt?: string | null;
  cancelReason?: string | null;
  notes?: string | null;
}

interface ReservationSummary {
  openCount: number;
  maxOpen: number;
  holdHours: number;
  blockedUntil?: string | null;
}

function reservationStatusLabel(status: string): string {
  switch (status) {
    case 'pending_approval': return 'Chờ thủ thư duyệt';
    case 'pending': return 'Đang chờ sách';
    case 'ready': return 'Sẵn sàng nhận (48 giờ)';
    case 'completed':
    case 'fulfilled': return 'Đã chuyển sang mượn';
    case 'cancelled': return 'Đã hủy';
    case 'expired': return 'Hết hạn nhận';
    default: return status;
  }
}
const time = (value: string) => new Date(value).toLocaleString('vi-VN', {
  timeZone: 'Asia/Ho_Chi_Minh', dateStyle: 'medium', timeStyle: 'short',
});

export default function ReaderReservations({ token, revision }: { token: string | null; revision: number }) {
  const [items, setItems] = useState<Reservation[]>([]);
  const [summary, setSummary] = useState<ReservationSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [tick, setTick] = useState(0);
  const [cancelling, setCancelling] = useState<Reservation | null>(null);
  const [qrItem, setQrItem] = useState<Reservation | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    const load = async () => {
      setLoading(true); setError('');
      if (!token) { setLoading(false); setItems([]); setSummary(null); return; }
      try {
        const [listRes, summaryRes] = await Promise.all([
          fetch(`${API_BASE_URL}/api/v1/me/circulation/reservations`, { headers: { Authorization: `Bearer ${token}` } }),
          fetch(`${API_BASE_URL}/api/v1/me/circulation/reservations/summary`, { headers: { Authorization: `Bearer ${token}` } }),
        ]);
        const listResult = await parseApiResponse<{ success: boolean; data?: Reservation[]; error?: string }>(listRes);
        if (!listRes.ok || !listResult?.success || !listResult.data) {
          throw new Error(listResult?.error || 'Không tải được đặt trước.');
        }
        const summaryResult = await parseApiResponse<{ success: boolean; data?: ReservationSummary }>(summaryRes);
        if (active) {
          setItems(listResult.data);
          setSummary(summaryRes.ok && summaryResult?.success && summaryResult.data ? summaryResult.data : null);
        }
      } catch (caught: unknown) {
        if (active) setError(caught instanceof Error ? caught.message : 'Không tải được đặt trước.');
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => { active = false; };
  }, [token, revision, tick]);
  const cancel = async () => {
    if (!cancelling || busy) return;
    setBusy(true); setError('');
    try {
      const isReady = cancelling.status.toLowerCase() === 'ready';
      const response = await fetch(`${API_BASE_URL}/api/v1/me/circulation/reservations/${cancelling.id}/cancel`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          reason: isReady
            ? 'Độc giả chủ động từ chối nhận sách đặt trước.'
            : 'Độc giả chủ động hủy yêu cầu đặt trước.',
        }),
      });
      const result = await parseApiResponse<{ success: boolean; error?: string }>(response);
      if (!response.ok || !result?.success) throw new Error(result?.error || 'Không thể hủy đặt trước.');
      setCancelling(null); setTick(value => value + 1);
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Không thể hủy đặt trước.'); }
    finally { setBusy(false); }
  };
  return <section className="history-list" aria-label="Đặt trước của tôi">
    {summary && (
      <div className="history-record" style={{ gridColumn: '1 / -1' }}>
        <div className="history-record-cover"><Bookmark size={22} /></div>
        <div className="history-record-main">
          <div className="history-record-title">
            <strong>Hạn mức đặt trước: {summary.openCount} / {summary.maxOpen} đầu sách</strong>
          </div>
          <span>Thời hạn giữ sách cố định: {summary.holdHours} giờ kể từ lúc sách sẵn sàng. Bỏ lỡ lần 1 chuyển xuống cuối hàng đợi; bỏ lỡ lần 2 tự động hủy và tạm khóa đặt trước 7 ngày.</span>
          {summary.blockedUntil && (
            <span className="history-record-warning">
              Quyền đặt trước đang bị tạm khóa đến {time(summary.blockedUntil)} (bạn vẫn có thể mượn sách trực tiếp tại thư viện).
            </span>
          )}
        </div>
      </div>
    )}
    {error && <div className="history-alert" role="alert">{error}<button type="button" className="history-renew-button" onClick={() => setTick(value => value + 1)}><RefreshCw size={14} /> Thử lại</button></div>}
    {loading ? <div className="history-empty" role="status">Đang tải đặt trước...</div> : !error && !items.length ? <div className="history-empty"><Bookmark size={22} />Bạn chưa có đặt trước.</div> : items.map(item => {
      const status = item.status.toLowerCase();
      const active = ['pending_approval', 'pending', 'ready'].includes(status);
      const isReady = status === 'ready';
      return <article className="history-record" key={item.id}>
        <div className="history-record-cover"><Bookmark size={24} /></div>
        <div className="history-record-main">
          <div className="history-record-title">
            <strong>{item.bookTitle}</strong>
            {item.bookCode && <span> · Mã sách: {item.bookCode}</span>}
          </div>
          {item.bookAuthors && <span>Tác giả: {item.bookAuthors}</span>}
          <span>
            {reservationStatusLabel(status)}
            {status === 'pending' && item.queuePosition ? ` · Vị trí #${item.queuePosition} trong hàng đợi` : ''}
          </span>
          <span>Đặt lúc: {time(item.reservedAt)}</span>
          {status === 'pending_approval' && <span>Yêu cầu đang chờ thủ thư duyệt (chưa tính thời hạn 48 giờ).</span>}
          {isReady && item.expiresAt && <span className="history-record-warning">Sách được giữ riêng trong 48 giờ · Đưa mã QR cho thủ thư hoặc gửi yêu cầu mượn trước {time(item.expiresAt)}</span>}
          {(item.missCount ?? 0) === 1 && active && (
            <span className="history-record-warning">Đã lỡ lượt nhận 1 lần. Nếu tiếp tục quá hạn lần 2, yêu cầu sẽ tự động hủy và tạm khóa đặt trước 7 ngày.</span>
          )}
          {status === 'cancelled' && item.cancelReason && <span>Lý do hủy: {item.cancelReason}</span>}
        </div>
        <div className="history-record-actions">
          {isReady && (
            <button type="button" className="history-renew-button" onClick={() => setQrItem(item)}>
              <QrCode size={14} /> Mã QR nhận sách
            </button>
          )}
          <Link className="history-renew-button" to={`/books/${item.bookId}`}>{isReady ? 'Nhận sách ngay' : 'Xem sách'}</Link>
          {active && (
            <button type="button" className="history-renew-button" disabled={busy} onClick={() => setCancelling(item)}>
              {isReady ? 'Từ chối nhận' : 'Hủy đặt trước'}
            </button>
          )}
        </div>
      </article>;
    })}
    {qrItem && (
      <div
        className="history-payment-backdrop"
        onMouseDown={(event) => {
          if (event.target === event.currentTarget) setQrItem(null);
        }}
      >
        <section className="history-payment-dialog" role="dialog" aria-modal="true" aria-labelledby="reader-res-qr-title">
          <h2 id="reader-res-qr-title">Mã QR đặt trước sách</h2>
          <p><strong>{qrItem.bookTitle}</strong>{qrItem.bookCode ? ` (${qrItem.bookCode})` : ''}</p>
          <div style={{ display: 'grid', justifyItems: 'center', gap: 8, padding: 14, background: '#fff', borderRadius: 10 }}>
            <QRCodeSVG value={qrItem.qrCode || `SMARTLIB:RES:${qrItem.id}`} size={196} level="M" marginSize={4} />
            <code style={{ fontSize: 11, color: '#475569' }}>{qrItem.qrCode || `SMARTLIB:RES:${qrItem.id}`}</code>
          </div>
          {qrItem.readerName && (
            <p>Độc giả: <strong>{qrItem.readerName}</strong>{qrItem.readerCode ? ` (${qrItem.readerCode})` : ''}</p>
          )}
          <p>Đặt lúc: {time(qrItem.reservedAt)}</p>
          {qrItem.expiresAt && <p>Hạn nhận sách 48h: {time(qrItem.expiresAt)}</p>}
          <p>Đưa mã QR này cho thủ thư tại quầy để xác nhận nhận sách khi sách đã sẵn sàng.</p>
          <button type="button" className="history-pay-button" onClick={() => setQrItem(null)}>Đóng</button>
        </section>
      </div>
    )}
    {cancelling && <div className="history-payment-backdrop"><section className="history-payment-dialog" role="dialog" aria-modal="true" aria-labelledby="cancel-reservation-title">
      <h2 id="cancel-reservation-title">
        {cancelling.status.toLowerCase() === 'ready' ? 'Từ chối nhận sách đặt trước?' : 'Hủy đặt trước?'}
      </h2>
      <p>{cancelling.bookTitle}</p>
      <p>
        {cancelling.status.toLowerCase() === 'ready'
          ? 'Bạn sẽ rời hàng đợi và quyền ưu tiên nhận sách (48 giờ) sẽ được chuyển ngay cho sinh viên tiếp theo.'
          : 'Bạn sẽ rời hàng chờ của cuốn sách này ngay lập tức.'}
      </p>
      {error && <p role="alert">{error}</p>}
      <button type="button" className="history-renew-button" disabled={busy} onClick={() => setCancelling(null)}>Giữ đặt trước</button>
      <button type="button" className="history-pay-button" disabled={busy} onClick={() => void cancel()}>
        {busy ? 'Đang xử lý...' : cancelling.status.toLowerCase() === 'ready' ? 'Xác nhận từ chối' : 'Xác nhận hủy'}
      </button>
    </section></div>}
  </section>;
}
