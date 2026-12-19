import { useCallback, useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowUpRight, BellRing, Clock3, X } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { useLocation, useNavigate } from 'react-router-dom';
import { API_BASE_URL } from '../../../config';
import { parseApiResponse } from '../../../lib/api';
import { useToast } from '../../../components/ui/useToast';
import { useAuthStore } from '../../auth/store/useAuthStore';
import { useHomeBook, useMyBookReservations } from '../hooks/useHomeData';
import { BookCover } from './BookCover';
import './ReservationReadyModal.css';

const DISMISSED_KEY = 'smartlibrary:reservation-ready-modal:dismissed';

function getDismissedIds(): string[] {
  try {
    const raw = window.sessionStorage.getItem(DISMISSED_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveDismissedId(id: string): string[] {
  const next = Array.from(new Set([...getDismissedIds(), id]));
  try {
    window.sessionStorage.setItem(DISMISSED_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage errors in restricted browsing modes.
  }
  return next;
}

function formatCountdown(expiresAt: string | null | undefined, nowMs: number): string {
  if (!expiresAt) return 'Đang giữ sách trong 48 giờ';
  const diffMs = new Date(expiresAt).getTime() - nowMs;
  if (!Number.isFinite(diffMs) || diffMs <= 0) return 'Sắp hết hạn nhận sách';
  const totalSeconds = Math.floor(diffMs / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return `Còn ${hours} giờ ${String(minutes).padStart(2, '0')} phút ${String(seconds).padStart(2, '0')} giây`;
}

const ReservationReadyModal: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { showToast } = useToast();
  const user = useAuthStore((state) => state.user);
  const accessToken = useAuthStore((state) => state.accessToken);
  const isReader = user?.role === 'Reader';
  const isStaffPage = location.pathname.startsWith('/librarian') || location.pathname.startsWith('/admin');

  const [dismissedIds, setDismissedIds] = useState<string[]>(() => getDismissedIds());
  const [nowMs, setNowMs] = useState(() => Date.now());

  const { data: reservations = [] } = useMyBookReservations();
  const readyReservation = isReader && !isStaffPage
    ? reservations.find(
        (item) => item.status.toLowerCase() === 'ready' && !dismissedIds.includes(`ready:${item.id}`),
      )
    : undefined;
  const missedRequeuedReservation = !readyReservation && isReader && !isStaffPage
    ? reservations.find(
        (item) => item.status.toLowerCase() === 'pending'
          && (item.missCount ?? 0) >= 1
          && !dismissedIds.includes(`missed:${item.id}:${item.missCount ?? 1}`),
      )
    : undefined;

  const activeReservation = readyReservation ?? missedRequeuedReservation;
  const isMissedMode = !readyReservation && Boolean(missedRequeuedReservation);
  const activeDismissKey = readyReservation
    ? `ready:${readyReservation.id}`
    : missedRequeuedReservation
      ? `missed:${missedRequeuedReservation.id}:${missedRequeuedReservation.missCount ?? 1}`
      : '';

  const bookQuery = useHomeBook(activeReservation?.bookId ?? '');

  const dismiss = useCallback(() => {
    if (!activeDismissKey) return;
    setDismissedIds(saveDismissedId(activeDismissKey));
  }, [activeDismissKey]);

  useEffect(() => {
    if (!readyReservation) return undefined;
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [readyReservation]);

  useEffect(() => {
    if (!activeReservation) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') dismiss();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeReservation, dismiss]);

  const declineMutation = useMutation({
    mutationFn: async (reservationId: string) => {
      const response = await fetch(`${API_BASE_URL}/api/v1/me/circulation/reservations/${encodeURIComponent(reservationId)}/cancel`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ reason: 'Độc giả từ chối nhận sách đặt trước.' }),
      });
      const result = await parseApiResponse<{ success?: boolean; error?: string; meta?: { message?: string } }>(response);
      if (!response.ok || !result?.success) {
        throw new Error(result?.error || 'Không thể từ chối nhận sách.');
      }
      return result.meta?.message || 'Đã từ chối nhận sách và chuyển lượt cho người tiếp theo.';
    },
    onSuccess: async (message) => {
      if (activeDismissKey) {
        setDismissedIds(saveDismissedId(activeDismissKey));
      }
      showToast({
        type: 'success',
        title: 'Đã từ chối nhận sách',
        message,
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['my-book-reservations', accessToken] }),
        queryClient.invalidateQueries({ queryKey: ['my-reservation-summary', accessToken] }),
        queryClient.invalidateQueries({ queryKey: ['public-book-availability'] }),
      ]);
    },
    onError: (error: Error) => {
      showToast({
        type: 'error',
        title: 'Không thể từ chối nhận sách',
        message: error.message,
      });
    },
  });

  if (!activeReservation) return null;

  const book = bookQuery.data;
  const bookTitle = book?.title || activeReservation.bookTitle || 'Sách đặt trước của bạn';
  const authorText = book?.authorNames?.length ? book.authorNames.join(', ') : 'Đang cập nhật tác giả';
  const categoryText = book?.categoryNames?.length ? book.categoryNames.join(' · ') : 'Thư viện SmartLibrary';
  const deadlineText = activeReservation.expiresAt
    ? new Date(activeReservation.expiresAt).toLocaleString('vi-VN', {
        timeZone: 'Asia/Ho_Chi_Minh',
        hour: '2-digit',
        minute: '2-digit',
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
      })
    : 'Trong vòng 48 giờ';

  const openBookDetail = () => {
    dismiss();
    navigate(`/books/${activeReservation.bookId}`);
  };

  return (
    <div
      className="res-ready-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) dismiss();
      }}
    >
      <section className="res-ready-dialog" role="dialog" aria-modal="true" aria-labelledby="res-ready-title">
        <button type="button" className="res-ready-close" onClick={dismiss} aria-label="Đóng thông báo">
          <X size={19} />
        </button>

        <div className="res-ready-grid">
          <div className="res-ready-cover-wrap">
            <BookCover
              title={bookTitle}
              author={authorText}
              category={categoryText}
              coverImageUrl={book?.coverImageUrl}
              coverGradient="from-slate-700 to-indigo-950"
              className="res-ready-cover"
              size="md"
            />
          </div>

          <div className="res-ready-content">
            <span className="res-ready-badge">
              <BellRing size={14} /> {isMissedMode ? 'Đã quá hạn nhận 48 giờ (lần 1)' : 'Sách đặt trước đã sẵn sàng'}
            </span>
            <span className="res-ready-kicker">
              {isMissedMode ? 'SMARTLIBRARY · ĐÃ CHUYỂN XUỐNG CUỐI HÀNG ĐỢI' : 'SMARTLIBRARY · GIỮ SÁCH 48 GIỜ'}
            </span>
            <h2 id="res-ready-title" className="res-ready-title">{bookTitle}</h2>
            <p className="res-ready-meta">
              {authorText}
              {book?.code ? ` · Mã sách: ${book.code}` : ''}
            </p>

            <div className="res-ready-timer-box">
              {isMissedMode ? (
                <>
                  <div className="res-ready-timer-row">
                    <Clock3 size={16} />
                    <strong>
                      Bạn đã bỏ lỡ lượt nhận sách lần 1
                      {activeReservation.queuePosition ? ` · Vị trí mới: #${activeReservation.queuePosition}` : ''}
                    </strong>
                  </div>
                  <p className="res-ready-deadline">
                    Yêu cầu của bạn đã được chuyển xuống cuối hàng đợi. Lưu ý: nếu bỏ lỡ lần 2, đặt trước sẽ tự động hủy và tạm khóa quyền đặt trước 7 ngày.
                  </p>
                </>
              ) : (
                <div className="res-ready-ready-row">
                  <div className="res-ready-ready-info">
                    <div className="res-ready-timer-row">
                      <Clock3 size={16} />
                      <strong>{formatCountdown(activeReservation.expiresAt, nowMs)}</strong>
                    </div>
                    <p className="res-ready-deadline">Hạn nhận sách: đến {deadlineText}</p>
                    <p className="res-ready-qr-hint">
                      Đưa mã QR này cho thủ thư tại quầy để xác nhận và nhận sách.
                    </p>
                  </div>
                  <div className="res-ready-qr-card" title={activeReservation.qrCode || `SMARTLIB:RES:${activeReservation.id}`}>
                    <QRCodeSVG
                      value={activeReservation.qrCode || `SMARTLIB:RES:${activeReservation.id}`}
                      size={112}
                      level="M"
                      marginSize={2}
                    />
                    <span>QR nhận sách</span>
                  </div>
                </div>
              )}
            </div>

            <div className="res-ready-actions">
              <button type="button" className="res-ready-btn-primary" onClick={openBookDetail}>
                {isMissedMode ? 'Xem chi tiết sách' : 'Đến mượn sách'} <ArrowUpRight size={17} />
              </button>
              <button
                type="button"
                className="res-ready-btn-decline"
                disabled={declineMutation.isPending}
                onClick={() => declineMutation.mutate(activeReservation.id)}
              >
                {declineMutation.isPending ? 'Đang xử lý…' : 'Từ chối nhận sách'}
              </button>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};

export default ReservationReadyModal;
