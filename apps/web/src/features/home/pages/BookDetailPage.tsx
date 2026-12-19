import { useEffect, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, ArrowLeft, ArrowRight, BookOpen, CalendarDays, CheckCircle2, Clock3, Globe2, MapPin, MessageSquareText, Star, UserRound, X } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { API_BASE_URL } from '../../../config';
import { parseApiResponse } from '../../../lib/api';
import { useToast } from '../../../components/ui/useToast';
import { useAuthStore } from '../../auth/store/useAuthStore';
import { BookCover } from '../components/BookCover';
import FavoriteBookButton from '../components/FavoriteBookButton';
import HomeFooter from '../components/HomeFooter';
import HomeNavbar from '../components/HomeNavbar';
import { useBookAvailability, useBookReviews, useHomeBook, useMyActiveLoans, type BookAvailability, type BookReview } from '../hooks/useHomeData';
import './HomePage.css';
import './BookDetailPage.css';
import '../components/FavoriteBookButton.css';

interface ApiEnvelope<T> {
  success?: boolean;
  data?: T;
  error?: string;
  meta?: { message?: string };
}

interface ReviewDraft {
  reviewId: string;
  rating: number;
  comment: string;
}

interface PickupSlot {
  pickupAt: string;
  remainingCapacity: number;
  capacity: number;
  sessionKey: string;
}

interface PickupSession {
  key: string;
  name: string;
  startTime: string;
  endTime: string;
}

interface PickupSchedule {
  daysAhead: number;
  sessions: PickupSession[];
  slots: PickupSlot[];
}

interface MyBookReservation {
  id: string;
  bookId: string;
  qrCode?: string;
  status: string;
  queuePosition?: number | null;
  missCount?: number;
  expiresAt: string | null;
  cancelReason?: string | null;
}

interface ReservationSummary {
  openCount: number;
  maxOpen: number;
  holdHours: number;
  blockedUntil?: string | null;
}

const pickupLocalDate = (pickupAt: string) => {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(new Date(pickupAt));
  return `${parts.find((part) => part.type === 'year')?.value}-${parts.find((part) => part.type === 'month')?.value}-${parts.find((part) => part.type === 'day')?.value}`;
};

function getReservationButtonLabel(params: {
  isMutating: boolean;
  hasPendingApproval: boolean;
  hasPending: boolean;
  queuePosition?: number | null;
  isBlocked: boolean;
  reachedLimit: boolean;
  summary?: ReservationSummary | null;
}): string {
  if (params.isMutating) return 'Đang đặt trước…';
  if (params.hasPendingApproval) return 'Đã gửi · chờ thủ thư duyệt';
  if (params.hasPending) {
    return params.queuePosition ? `Đang chờ · Vị trí #${params.queuePosition}` : 'Đã đặt trước · đang chờ';
  }
  if (params.isBlocked) return 'Đang tạm khóa đặt trước';
  if (params.reachedLimit && params.summary) {
    return `Đã đạt giới hạn (${params.summary.openCount}/${params.summary.maxOpen})`;
  }
  if (params.summary) {
    return `Đặt trước sách (${params.summary.openCount}/${params.summary.maxOpen})`;
  }
  return 'Đặt trước sách';
}

function getUnavailableBookStatusLabel(availability?: BookAvailability): string {
  if (!availability || availability.totalCopies <= 0) {
    return 'Chưa có sách trong thư viện · Bạn có thể đặt trước (chờ thủ thư duyệt)';
  }
  const { totalCopies, borrowedCopies = 0, inWarehouseCopies = 0, reservedCopies = 0 } = availability;
  if (inWarehouseCopies > 0 && borrowedCopies === 0 && reservedCopies === 0) {
    return `Đang ở kho, chưa lên kệ · ${totalCopies} cuốn trong thư viện`;
  }
  if (reservedCopies > 0) {
    return `Đang giữ cho người đặt trước · ${totalCopies} cuốn trong thư viện`;
  }
  if (borrowedCopies > 0) {
    return `Đang được mượn · ${totalCopies} cuốn trong thư viện`;
  }
  if (inWarehouseCopies > 0) {
    return `Đang ở kho, chưa lên kệ · ${totalCopies} cuốn trong thư viện`;
  }
  return `Hiện chưa có sách sẵn sàng · ${totalCopies} cuốn trong thư viện`;
}

function BookReservationStatusNotes({
  reservation,
  summary,
  isBlocked,
}: {
  reservation?: MyBookReservation;
  summary?: ReservationSummary | null;
  isBlocked: boolean;
}) {
  const status = reservation?.status.toLowerCase();
  return (
    <>
      {status === 'pending_approval' && (
        <div className="book-detail-reservation-banner is-approval" role="status">
          <Clock3 size={18} className="book-detail-reservation-banner__icon" aria-hidden="true" />
          <div className="book-detail-reservation-banner__content">
            <strong>Đang chờ thủ thư duyệt đặt trước</strong>
            <p>Thời hạn 48 giờ giữ sách sẽ chỉ bắt đầu tính khi sách đã sẵn sàng.</p>
          </div>
        </div>
      )}
      {status === 'pending' && (
        <div className="book-detail-reservation-banner is-pending" role="status">
          <Clock3 size={18} className="book-detail-reservation-banner__icon" aria-hidden="true" />
          <div className="book-detail-reservation-banner__content">
            <strong>
              {reservation?.queuePosition
                ? `Đã đặt trước · Vị trí #${reservation.queuePosition} trong hàng đợi`
                : 'Đã đặt trước · Đang trong hàng đợi'}
            </strong>
            <p>Khi sách sẵn sàng, bạn sẽ có 48 giờ để đến thư viện nhận sách.</p>
            {(reservation?.missCount ?? 0) === 1 && (
              <p className="book-detail-reservation-banner__warn">
                Lưu ý: Bạn đã lỡ lượt 1 lần — nếu bỏ lỡ lần 2 yêu cầu sẽ tự động hủy và tạm khóa đặt trước 7 ngày.
              </p>
            )}
          </div>
        </div>
      )}
      {status === 'ready' && reservation?.expiresAt && (
        <div className="book-detail-reservation-banner is-ready" role="status">
          <CheckCircle2 size={18} className="book-detail-reservation-banner__icon" aria-hidden="true" />
          <div className="book-detail-reservation-banner__content">
            <strong>Sách đã sẵn sàng để nhận</strong>
            <p>
              Bản sao đang được giữ riêng cho bạn trong 48 giờ đến{' '}
              {new Date(reservation.expiresAt).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}. Đưa mã QR bên cạnh cho thủ thư tại quầy để nhận sách, hoặc bấm “Từ chối nhận sách” nếu không thể nhận.
            </p>
          </div>
          <div className="book-detail-reservation-banner__qr" title={reservation.qrCode || `SMARTLIB:RES:${reservation.id}`}>
            <QRCodeSVG
              value={reservation.qrCode || `SMARTLIB:RES:${reservation.id}`}
              size={96}
              level="M"
              marginSize={2}
            />
            <span>QR nhận sách</span>
          </div>
        </div>
      )}
      {isBlocked && summary?.blockedUntil && (
        <div className="book-detail-reservation-banner is-blocked" role="alert">
          <AlertTriangle size={18} className="book-detail-reservation-banner__icon" aria-hidden="true" />
          <div className="book-detail-reservation-banner__content">
            <strong>Quyền đặt trước đang bị tạm khóa</strong>
            <p>
              Tạm khóa đến {new Date(summary.blockedUntil).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })} do không nhận sách đặt trước 2 lần. Bạn vẫn có thể mượn sách trực tiếp khi có bản sao trên kệ.
            </p>
          </div>
        </div>
      )}
    </>
  );
}

const BookDetailPage = () => {
  const { bookId = '' } = useParams<{ bookId: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const user = useAuthStore((state) => state.user);
  const accessToken = useAuthStore((state) => state.accessToken);
  const { showToast } = useToast();
  const isReader = user?.role === 'Reader';
  const bookQuery = useHomeBook(bookId);
  const availabilityQuery = useBookAvailability(bookId);
  const { data: myActiveLoans = [] } = useMyActiveLoans();
  const myActiveLoanForBook = myActiveLoans.find((loan) => loan.bookId === bookId);
  const hasActiveLoanForBook = Boolean(myActiveLoanForBook);
  const reviewsQuery = useBookReviews(bookId, accessToken);
  const reservationQuery = useQuery({
    queryKey: ['my-book-reservations', accessToken],
    enabled: isReader && Boolean(accessToken),
    staleTime: 15_000,
    queryFn: async ({ signal }) => {
      const response = await fetch(`${API_BASE_URL}/api/v1/me/circulation/reservations`, {
        headers: { Authorization: `Bearer ${accessToken}` },
        signal,
      });
      const result = await parseApiResponse<ApiEnvelope<MyBookReservation[]>>(response);
      if (!response.ok || !result?.success || !Array.isArray(result.data)) {
        throw new Error(result?.error || 'Không tải được đặt trước của bạn.');
      }
      return result.data;
    },
  });
  const reservationSummaryQuery = useQuery({
    queryKey: ['my-reservation-summary', accessToken],
    enabled: isReader && Boolean(accessToken),
    staleTime: 15_000,
    queryFn: async ({ signal }) => {
      const response = await fetch(`${API_BASE_URL}/api/v1/me/circulation/reservations/summary`, {
        headers: { Authorization: `Bearer ${accessToken}` },
        signal,
      });
      const result = await parseApiResponse<ApiEnvelope<ReservationSummary>>(response);
      if (!response.ok || !result?.success || !result.data) {
        return null;
      }
      return result.data;
    },
  });
  const [draft, setDraft] = useState<ReviewDraft>({ reviewId: '', rating: 5, comment: '' });
  const [pickupSlots, setPickupSlots] = useState<PickupSlot[]>([]);
  const [pickupSessions, setPickupSessions] = useState<PickupSession[]>([]);
  const [pickupDaysAhead, setPickupDaysAhead] = useState(2);
  const [pickupSlotsVersion, setPickupSlotsVersion] = useState(0);
  const [selectedPickupAt, setSelectedPickupAt] = useState('');
  const [pickupModalOpen, setPickupModalOpen] = useState(false);
  const [borrowSuccessOpen, setBorrowSuccessOpen] = useState(false);
  const [pickupSlotsError, setPickupSlotsError] = useState<string | null>(null);
  const [loadingPickupSlots, setLoadingPickupSlots] = useState(false);
  const book = bookQuery.data;
  const [bookFieldLabels, setBookFieldLabels] = useState<Record<string, string>>({});
  const reviews = reviewsQuery.data ?? [];
  const myReview = reviews.find((review) => review.isMine);
  const draftSource = myReview?.id ?? 'new';
  const draftRating = draft.reviewId === draftSource ? draft.rating : myReview?.rating ?? 5;
  const draftComment = draft.reviewId === draftSource ? draft.comment : myReview?.comment ?? '';
  const averageRating = reviews.length
    ? reviews.reduce((sum, review) => sum + review.rating, 0) / reviews.length
    : book?.averageRating ?? 0;
  const myReservation = reservationQuery.data?.find(
    (item) => item.bookId === bookId && ['pending_approval', 'pending', 'ready'].includes(item.status.toLowerCase()),
  );
  const hasPendingApprovalReservation = myReservation?.status.toLowerCase() === 'pending_approval';
  const hasPendingReservation = myReservation?.status.toLowerCase() === 'pending';
  const hasReadyReservation = myReservation?.status.toLowerCase() === 'ready';
  const reservationSummary = reservationSummaryQuery.data;
  const isReservationBlocked = Boolean(
    reservationSummary?.blockedUntil && new Date(reservationSummary.blockedUntil).getTime() > Date.now(),
  );
  const hasReachedReservationLimit = Boolean(
    reservationSummary && reservationSummary.openCount >= reservationSummary.maxOpen,
  );
  const pickupDates = Array.from(new Set(pickupSlots.map((slot) => pickupLocalDate(slot.pickupAt))));
  const selectedPickupDate = selectedPickupAt ? pickupLocalDate(selectedPickupAt) : '';

  useEffect(() => {
    const loadFieldLabels = async () => {
      try {
        const response = await fetch(`${API_BASE_URL}/api/v1/books/field-config`);
        const result = await parseApiResponse<ApiEnvelope<{ fields: Array<{ key: string; label: string; visible: boolean }> }>>(response);
        if (response.ok && result?.success && Array.isArray(result.data?.fields)) {
          setBookFieldLabels(Object.fromEntries(result.data.fields.map((field) => [field.key, field.visible ? field.label : ''])));
        }
      } catch { /* book details remain available if field labels cannot load */ }
    };
    void loadFieldLabels();
  }, []);

  useEffect(() => {
    const handleReservationReady = (event: Event) => {
      const payload = (event as CustomEvent<{ bookId?: string }>).detail;
      if (payload?.bookId !== bookId) return;
      setPickupSlotsVersion((version) => version + 1);
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: ['my-book-reservations', accessToken] }),
        queryClient.invalidateQueries({ queryKey: ['public-book-availability', bookId] }),
      ]);
    };
    window.addEventListener('reader-reservation-ready', handleReservationReady);
    return () => window.removeEventListener('reader-reservation-ready', handleReservationReady);
  }, [accessToken, bookId, queryClient]);

  useEffect(() => {
    if (!isReader || !accessToken) return undefined;
    const controller = new AbortController();
    const loadPickupSlots = async () => {
      setLoadingPickupSlots(true);
      setPickupSlotsError(null);
      setPickupSlots([]);
      setSelectedPickupAt('');
      try {
        const response = await fetch(`${API_BASE_URL}/api/v1/me/circulation/pickup-slots`, {
          headers: { Authorization: ['Bearer', accessToken].join(' ') },
          signal: controller.signal,
        });
        const result = await parseApiResponse<ApiEnvelope<PickupSchedule>>(response);
        if (!response.ok || !result?.success || !Array.isArray(result.data?.slots) || !Array.isArray(result.data?.sessions)) {
          throw new Error(result?.error || 'Không tải được lịch nhận sách.');
        }
        setPickupSlots(result.data.slots);
        setPickupSessions(result.data.sessions);
        setPickupDaysAhead(result.data.daysAhead);
        setSelectedPickupAt((current) => result.data?.slots.some((slot) => slot.pickupAt === current)
          ? current
          : result.data?.slots[0]?.pickupAt ?? '');
      } catch (caught) {
        if (!controller.signal.aborted) {
          setPickupSlotsError(caught instanceof Error ? caught.message : 'Không tải được lịch nhận sách.');
        }
      } finally {
        if (!controller.signal.aborted) setLoadingPickupSlots(false);
      }
    };
    void loadPickupSlots();
    return () => controller.abort();
  }, [accessToken, isReader, pickupSlotsVersion]);

  const invalidateBookData = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['public-book-reviews', bookId] }),
      queryClient.invalidateQueries({ queryKey: ['public-book-detail', bookId] }),
      queryClient.invalidateQueries({ queryKey: ['public-home-books'] }),
    ]);
  };

  useEffect(() => {
    if (!borrowSuccessOpen && !pickupModalOpen) return;
    const previousOverflow = document.body.style.overflow;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { setBorrowSuccessOpen(false); setPickupModalOpen(false); }
    };
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', closeOnEscape);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', closeOnEscape);
    };
  }, [borrowSuccessOpen, pickupModalOpen]);

  const borrowMutation = useMutation({
    mutationFn: async (pickupAt: string) => {
      if (!accessToken) throw new Error('Vui lòng đăng nhập bằng tài khoản độc giả để mượn sách.');
      const response = await fetch(`${API_BASE_URL}/api/v1/me/circulation/book-requests`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
        body: JSON.stringify({ bookId, pickupAt }),
      });
      const result = await parseApiResponse<ApiEnvelope<unknown>>(response);
      if (!response.ok || !result?.success) {
        throw new Error(result?.error || `Không gửi được yêu cầu mượn (HTTP ${response.status}).`);
      }
    },
    onSuccess: async () => {
      setBorrowSuccessOpen(true);
      await queryClient.invalidateQueries({ queryKey: ['public-book-availability', bookId] });
      await queryClient.invalidateQueries({ queryKey: ['my-active-loans', accessToken] });
      await queryClient.invalidateQueries({ queryKey: ['my-book-reservations', accessToken] });
      await queryClient.invalidateQueries({ queryKey: ['my-reservation-summary', accessToken] });
      setPickupSlotsVersion((v) => v + 1);
    },
    onError: (error) => showToast({ type: 'error', title: 'Không thể mượn sách', message: error.message }),
  });

  const reservationMutation = useMutation({
    mutationFn: async () => {
      if (!accessToken) throw new Error('Vui lòng đăng nhập bằng tài khoản độc giả để đặt trước sách.');
      const response = await fetch(`${API_BASE_URL}/api/v1/me/circulation/book-reservations`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
        body: JSON.stringify({ bookId }),
      });
      const result = await parseApiResponse<ApiEnvelope<unknown>>(response);
      if (!response.ok || !result?.success) {
        throw new Error(result?.error || `Không đặt trước được sách (HTTP ${response.status}).`);
      }
      return result;
    },
    onSuccess: async (result) => {
      showToast({
        type: 'success',
        title: 'Đã đặt trước sách',
        message: result.meta?.message || 'Bạn sẽ nhận thông báo khi có bản sao sẵn sàng.',
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['my-book-reservations', accessToken] }),
        queryClient.invalidateQueries({ queryKey: ['my-reservation-summary', accessToken] }),
      ]);
    },
    onError: (error) => showToast({ type: 'error', title: 'Không thể đặt trước sách', message: error.message }),
  });

  const declineReservationMutation = useMutation({
    mutationFn: async (reservationId: string) => {
      if (!accessToken) throw new Error('Vui lòng đăng nhập bằng tài khoản độc giả.');
      const response = await fetch(`${API_BASE_URL}/api/v1/me/circulation/reservations/${encodeURIComponent(reservationId)}/cancel`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
        body: JSON.stringify({ reason: 'Độc giả chủ động từ chối nhận sách đặt trước.' }),
      });
      const result = await parseApiResponse<ApiEnvelope<unknown>>(response);
      if (!response.ok || !result?.success) {
        throw new Error(result?.error || `Không thể từ chối nhận sách (HTTP ${response.status}).`);
      }
      return result;
    },
    onSuccess: async () => {
      showToast({
        type: 'success',
        title: 'Đã từ chối nhận sách',
        message: 'Quyền ưu tiên nhận sách đã được chuyển ngay cho sinh viên tiếp theo.',
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['my-book-reservations', accessToken] }),
        queryClient.invalidateQueries({ queryKey: ['my-reservation-summary', accessToken] }),
        queryClient.invalidateQueries({ queryKey: ['public-book-availability', bookId] }),
      ]);
    },
    onError: (error) => showToast({ type: 'error', title: 'Không thể xử lý yêu cầu', message: error.message }),
  });

  const reviewMutation = useMutation({
    mutationFn: async (payload: { method: 'POST' | 'PUT'; reviewId?: string; rating: number; comment: string }) => {
      if (!accessToken) throw new Error('Vui lòng đăng nhập bằng tài khoản độc giả để đánh giá.');
      const url = payload.reviewId
        ? `${API_BASE_URL}/api/v1/books/${encodeURIComponent(bookId)}/reviews/${encodeURIComponent(payload.reviewId)}`
        : `${API_BASE_URL}/api/v1/books/${encodeURIComponent(bookId)}/reviews`;
      const response = await fetch(url, {
        method: payload.method,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
        body: JSON.stringify({ rating: payload.rating, comment: payload.comment }),
      });
      const result = await parseApiResponse<ApiEnvelope<BookReview>>(response);
      if (!response.ok || !result?.success) {
        throw new Error(result?.error || `Không lưu được đánh giá (HTTP ${response.status}).`);
      }
      return result.data;
    },
    onSuccess: async (_review, variables) => {
      showToast({
        type: 'success',
        title: variables.method === 'POST' ? 'Đã gửi đánh giá' : 'Đã cập nhật đánh giá',
        message: 'Cảm ơn bạn đã chia sẻ cảm nhận về cuốn sách.',
      });
      await invalidateBookData();
    },
    onError: (error) => showToast({ type: 'error', title: 'Không thể lưu đánh giá', message: error.message }),
  });

  const deleteReviewMutation = useMutation({
    mutationFn: async (reviewId: string) => {
      if (!accessToken) throw new Error('Vui lòng đăng nhập lại để quản lý đánh giá.');
      const response = await fetch(
        `${API_BASE_URL}/api/v1/books/${encodeURIComponent(bookId)}/reviews/${encodeURIComponent(reviewId)}`,
        { method: 'DELETE', headers: { Authorization: `Bearer ${accessToken}` } },
      );
      if (!response.ok) {
        const result = await parseApiResponse<ApiEnvelope<unknown>>(response);
        throw new Error(result?.error || `Không xóa được đánh giá (HTTP ${response.status}).`);
      }
    },
    onSuccess: async () => {
      setDraft({ reviewId: 'new', rating: 5, comment: '' });
      showToast({ type: 'success', title: 'Đã xóa đánh giá', message: 'Đánh giá của bạn đã được gỡ khỏi sách.' });
      await invalidateBookData();
    },
    onError: (error) => showToast({ type: 'error', title: 'Không thể xóa đánh giá', message: error.message }),
  });

  const submitReview = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!isReader) return;
    reviewMutation.mutate({
      method: myReview ? 'PUT' : 'POST',
      reviewId: myReview?.id,
      rating: draftRating,
      comment: draftComment.trim(),
    });
  };

  if (bookQuery.isPending) {
    return (
      <div className="annual-home annual-book-detail-page">
        <HomeNavbar activeSection="catalog" />
        <main className="book-detail-loading" aria-label="Đang tải thông tin sách">
          <div className="book-detail-cover-skeleton" />
          <div className="book-detail-copy-skeleton"><span /><span /><span /><span /></div>
        </main>
        <HomeFooter />
      </div>
    );
  }

  if (bookQuery.isError || !book) {
    return (
      <div className="annual-home annual-book-detail-page">
        <HomeNavbar activeSection="catalog" />
        <main className="book-detail-message" role="alert">
          <h1>Không tải được thông tin sách</h1>
          <p>{bookQuery.error?.message || 'Không tìm thấy đầu sách này.'}</p>
          <Link to="/books"><ArrowLeft size={16} /> Trở về khám phá sách</Link>
        </main>
        <HomeFooter />
      </div>
    );
  }

  return (
    <div className="annual-home annual-book-detail-page">
      <HomeNavbar activeSection="catalog" />
      <main className="book-detail-main">
        <Link className="book-detail-back" to="/books"><ArrowLeft size={16} /> Khám phá sách</Link>

        <section className="book-detail-overview" aria-label="Thông tin sách">
          <div className="book-detail-visual">
            <BookCover
              title={book.title}
              author={book.authorNames.join(', ') || 'Chưa cập nhật tác giả'}
              category={book.categoryNames.join(' · ') || 'Chưa phân loại'}
              coverImageUrl={book.coverImageUrl}
              size="lg"
              className="book-detail-cover"
            />
            <div className="book-detail-cover-caption"><BookOpen size={15} /> Bộ sưu tập SmartLibrary</div>
          </div>

          <div className="book-detail-information">
            <h1>{book.title}</h1>
            <div className="book-detail-category">{book.categoryNames.join(' · ') || 'Tài liệu thư viện'}</div>
            <p className="book-detail-author"><UserRound size={17} /> {book.authorNames.join(', ') || 'Chưa cập nhật tác giả'}</p>
            <div className="book-detail-rating-summary">
              <span className="book-detail-stars" aria-label={`Đánh giá trung bình ${averageRating.toFixed(1)} trên 5`}>
                {Array.from({ length: 5 }, (_, index) => (
                  <Star key={index} size={17} fill={index < Math.round(averageRating) ? 'currentColor' : 'none'} />
                ))}
              </span>
              <strong>{averageRating ? averageRating.toFixed(1) : 'Chưa có đánh giá'}</strong>
              <span>{reviews.length} đánh giá</span>
            </div>

            <div className="book-detail-copy-status" aria-live="polite">
              {availabilityQuery.isPending ? (
                <span>Đang kiểm tra bản sao…</span>
              ) : availabilityQuery.isError ? (
                <span className="is-unavailable">Không kiểm tra được trạng thái bản sao. {availabilityQuery.error.message}</span>
              ) : hasActiveLoanForBook ? (
                <span className="is-available">
                  <CheckCircle2 size={17} />
                  {myActiveLoanForBook?.status.toLowerCase() === 'pending' || myActiveLoanForBook?.status.toLowerCase() === 'approved'
                    ? ' Bạn đã gửi yêu cầu mượn cuốn sách này'
                    : ' Bạn đang mượn cuốn sách này'}
                </span>
              ) : availabilityQuery.data?.canBorrow ? (
                <span className="is-available"><CheckCircle2 size={17} /> Sẵn sàng cho mượn · {availabilityQuery.data.availableCopies} bản</span>
              ) : hasReadyReservation ? (
                <span className="is-available"><CheckCircle2 size={17} /> Bản sao đã sẵn sàng cho bạn</span>
              ) : (
                <span className="is-unavailable">{getUnavailableBookStatusLabel(availabilityQuery.data)}</span>
              )}
            </div>

            {isReader ? (
              <>
                <FavoriteBookButton bookId={book.id} title={book.title} variant="detail" />
                {!hasActiveLoanForBook && (availabilityQuery.data?.canBorrow || hasReadyReservation) && (
                  <>
                    <label className="book-detail-pickup-label">Ngày đến nhận sách</label>
                    <button type="button" className="book-detail-pickup-trigger" onClick={() => setPickupModalOpen(true)} disabled={loadingPickupSlots || pickupSlots.length === 0}>
                      <CalendarDays size={18} />
                      <span>{selectedPickupAt ? `${new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(selectedPickupAt))} · ${(() => { const session = pickupSessions.find((item) => item.key === pickupSlots.find((slot) => slot.pickupAt === selectedPickupAt)?.sessionKey); return session ? `${session.name} (${session.startTime}–${session.endTime})` : ''; })()}` : loadingPickupSlots ? 'Đang tải ngày nhận…' : 'Chọn ngày và buổi nhận'}</span>
                      <ArrowRight size={17} />
                    </button>
                    {pickupSlotsError && <div className="book-detail-pickup-error" role="alert">
                      <p>Không tải được lịch nhận sách. Vui lòng thử lại.</p>
                      <button type="button" className="book-detail-pickup-trigger" onClick={() => setPickupSlotsVersion((version) => version + 1)}>Tải lại lịch nhận</button>
                    </div>}
                    <p className="book-detail-pickup-note">Có thể đặt lịch nhận trước tối đa {pickupDaysAhead} ngày. Thời gian từng buổi do thư viện cấu hình. Nếu không đến nhận trong vòng 30 phút sau khi kết thúc buổi đã chọn, yêu cầu sẽ tự hủy.</p>
                  </>
                )}
                <div className="book-detail-circulation-actions">
                  {!hasActiveLoanForBook && (availabilityQuery.data?.canBorrow || hasReadyReservation) && (
                    <button
                      type="button"
                      className="book-detail-borrow"
                      disabled={
                        availabilityQuery.isPending
                        || availabilityQuery.isError
                        || borrowMutation.isPending
                        || !selectedPickupAt
                      }
                      onClick={() => borrowMutation.mutate(selectedPickupAt)}
                    >
                      {borrowMutation.isPending ? 'Đang gửi yêu cầu…' : 'Mượn sách'}
                    </button>
                  )}
                  {!availabilityQuery.data?.canBorrow
                    && !hasReadyReservation
                    && !hasPendingApprovalReservation
                    && !hasPendingReservation
                    && !hasActiveLoanForBook
                    && !availabilityQuery.isPending
                    && !availabilityQuery.isError && (
                    <button
                      type="button"
                      className="book-detail-reserve"
                      disabled={
                        isReservationBlocked
                        || hasReachedReservationLimit
                        || reservationMutation.isPending
                        || reservationQuery.isPending
                      }
                      onClick={() => reservationMutation.mutate()}
                    >
                      {getReservationButtonLabel({
                        isMutating: reservationMutation.isPending,
                        hasPendingApproval: hasPendingApprovalReservation,
                        hasPending: hasPendingReservation,
                        queuePosition: myReservation?.queuePosition,
                        isBlocked: isReservationBlocked,
                        reachedLimit: hasReachedReservationLimit,
                        summary: reservationSummary,
                      })}
                    </button>
                  )}
                  {hasReadyReservation && myReservation && !hasActiveLoanForBook && (
                    <button
                      type="button"
                      className="book-detail-reserve"
                      disabled={declineReservationMutation.isPending}
                      onClick={() => declineReservationMutation.mutate(myReservation.id)}
                    >
                      {declineReservationMutation.isPending ? 'Đang chuyển lượt…' : 'Từ chối nhận sách'}
                    </button>
                  )}
                </div>
                <BookReservationStatusNotes
                  reservation={myReservation}
                  summary={reservationSummary}
                  isBlocked={isReservationBlocked}
                />
                {reservationQuery.isError && <p className="book-detail-pickup-error" role="alert">{reservationQuery.error.message}</p>}
              </>
            ) : user ? (
              <p className="book-detail-role-note">Tính năng mượn sách dành cho tài khoản độc giả.</p>
            ) : (
              <button type="button" className="book-detail-borrow" onClick={() => navigate(`/login?redirect=${encodeURIComponent(`${location.pathname}${location.search}${location.hash}`)}`)}>Đăng nhập để mượn sách</button>
            )}

            <dl className="book-detail-facts">
              {bookFieldLabels.code !== '' && <div><dt><BookOpen size={16} /> {bookFieldLabels.code || 'Mã sách'}</dt><dd>{book.code || 'Chưa cập nhật'}</dd></div>}
              {bookFieldLabels.author !== '' && <div><dt><UserRound size={16} /> {bookFieldLabels.author || 'Tác giả'}</dt><dd>{book.authorNames.join(', ') || 'Chưa cập nhật'}</dd></div>}
              {bookFieldLabels.year !== '' && <div><dt><CalendarDays size={16} /> {bookFieldLabels.year || 'Năm xuất bản'}</dt><dd>{book.publishedYear || 'Chưa cập nhật'}</dd></div>}
              {bookFieldLabels.language !== '' && <div><dt><Globe2 size={16} /> {bookFieldLabels.language || 'Ngôn ngữ'}</dt><dd>{book.language || 'Chưa cập nhật'}</dd></div>}
              {bookFieldLabels.isbn !== '' && <div><dt><BookOpen size={16} /> {bookFieldLabels.isbn || 'ISBN'}</dt><dd>{book.isbn || 'Chưa cập nhật'}</dd></div>}
              <div><dt><CheckCircle2 size={16} /> Tổng bản sao</dt><dd>{availabilityQuery.data?.totalCopies ?? book.totalCopies}</dd></div>
              {bookFieldLabels.location !== '' && book.copyLocations !== undefined && (
                <div className="book-detail-fact-location">
                  <dt><MapPin size={16} /> {bookFieldLabels.location || 'Vị trí kệ'}</dt>
                  <dd>{book.copyLocations[0] || 'Chưa xếp kệ'}</dd>
                </div>
              )}
              {Object.entries(book.customFields ?? {}).filter((entry) => Boolean(entry[1]?.trim()) && bookFieldLabels[entry[0]] !== '').map(([key, value]) => (
                <div className="book-detail-custom-fact" key={key}>
                  <dt>{bookFieldLabels[key] || 'Thông tin bổ sung'}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        <section className="book-reviews-section" aria-labelledby="book-reviews-heading">
          <div className="book-reviews-heading">
            <div>
              <h2 id="book-reviews-heading">Đánh giá từ độc giả</h2>
              <p>Chia sẻ cảm nhận để giúp cộng đồng tìm thấy tài liệu phù hợp.</p>
            </div>
            <div className="book-reviews-score">
              <strong>{averageRating ? averageRating.toFixed(1) : '—'}</strong>
              <span>{reviews.length} đánh giá</span>
            </div>
          </div>

          {isReader && (
            <form className="book-review-form" onSubmit={submitReview}>
              <h3>{myReview ? 'Cập nhật đánh giá của bạn' : 'Viết đánh giá'}</h3>
              <label className="book-review-rating-label">Mức độ hài lòng</label>
              <div className="book-review-star-picker" role="radiogroup" aria-label="Chọn số sao">
                {Array.from({ length: 5 }, (_, index) => {
                  const value = index + 1;
                  return (
                    <button
                      type="button"
                      key={value}
                      role="radio"
                      aria-checked={draftRating === value}
                      aria-label={`${value} sao`}
                      onClick={() => setDraft({ reviewId: draftSource, rating: value, comment: draftComment })}
                    >
                      <Star size={27} fill={value <= draftRating ? 'currentColor' : 'none'} />
                    </button>
                  );
                })}
                <span>{draftRating} / 5</span>
              </div>
              <label htmlFor="book-review-comment">Nhận xét của bạn <span>(không bắt buộc)</span></label>
              <textarea
                id="book-review-comment"
                maxLength={2000}
                rows={4}
                placeholder="Cuốn sách này có hữu ích với bạn không?"
                value={draftComment}
                onChange={(event) => setDraft({ reviewId: draftSource, rating: draftRating, comment: event.target.value })}
              />
              <div className="book-review-form-footer">
                <span>{draftComment.length}/2000 ký tự</span>
                <div>
                  {myReview && (
                    <button type="button" className="book-review-delete" disabled={deleteReviewMutation.isPending} onClick={() => deleteReviewMutation.mutate(myReview.id)}>
                      Xóa đánh giá
                    </button>
                  )}
                  <button type="submit" disabled={reviewMutation.isPending}>
                    {reviewMutation.isPending ? 'Đang lưu…' : myReview ? 'Lưu thay đổi' : 'Gửi đánh giá'}
                  </button>
                </div>
              </div>
            </form>
          )}

          {!isReader && !user && (
            <p className="book-review-signin"><Link to={`/login?redirect=${encodeURIComponent(`${location.pathname}${location.search}${location.hash}`)}`}>Đăng nhập với vai trò độc giả</Link> để đánh giá và bình luận.</p>
          )}
          {!isReader && user && <p className="book-review-signin">Đánh giá và bình luận dành cho tài khoản độc giả.</p>}

          {reviewsQuery.isPending ? (
            <div className="book-review-loading">Đang tải đánh giá…</div>
          ) : reviewsQuery.isError ? (
            <div className="book-review-error" role="alert">Không tải được đánh giá. {reviewsQuery.error.message}</div>
          ) : reviews.length ? (
            <div className="book-review-list">
              {reviews.map((review) => (
                <article className="book-review-item" key={review.id}>
                  <div className="book-review-avatar" aria-hidden="true">{review.readerName.trim().charAt(0).toLocaleUpperCase('vi')}</div>
                  <div className="book-review-content">
                    <div className="book-review-author">
                      <strong>{review.readerName}</strong>
                      {review.isMine && <span>Đánh giá của bạn</span>}
                      <time dateTime={review.updatedAt}>{new Date(review.updatedAt).toLocaleDateString('vi-VN')}</time>
                    </div>
                    <div className="book-review-item-stars" aria-label={`${review.rating} trên 5 sao`}>
                      {Array.from({ length: 5 }, (_, index) => (
                        <Star key={index} size={14} fill={index < review.rating ? 'currentColor' : 'none'} />
                      ))}
                    </div>
                    {review.comment && <p>{review.comment}</p>}
                    {review.isMine && <button type="button" onClick={() => setDraft({ reviewId: review.id, rating: review.rating, comment: review.comment ?? '' })}>Chỉnh sửa đánh giá</button>}
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <div className="book-review-empty"><MessageSquareText size={22} /><span>Chưa có đánh giá. Hãy là người đầu tiên chia sẻ cảm nhận.</span></div>
          )}
        </section>
      </main>
      <HomeFooter />
      {pickupModalOpen && (
        <div className="book-pickup-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setPickupModalOpen(false); }}>
          <section className="book-pickup-dialog" role="dialog" aria-modal="true" aria-labelledby="book-pickup-title" data-ui="dialog">
            <button type="button" className="book-pickup-close" onClick={() => setPickupModalOpen(false)} aria-label="Đóng"><X size={20} /></button>
            <span className="book-pickup-eyebrow">LỊCH NHẬN SÁCH</span>
            <h2 id="book-pickup-title">Chọn ngày và buổi nhận</h2>
            <p className="book-pickup-step">1. Chọn ngày có thể đến nhận sách</p>
            <div className="book-pickup-date-grid">
              {pickupDates.map((date) => {
                const dateSlots = pickupSlots.filter((slot) => {
                  return pickupLocalDate(slot.pickupAt) === date;
                });
                const parsed = new Date(`${date}T12:00:00+07:00`);
                const hasAvailableSession = dateSlots.some((slot) => slot.remainingCapacity > 0);
                return <button type="button" key={date} disabled={!hasAvailableSession} className={`book-pickup-date${selectedPickupDate === date ? ' is-selected' : ''}`} onClick={() => setSelectedPickupAt(dateSlots.find((slot) => slot.remainingCapacity > 0)?.pickupAt ?? '')}>
                  <span>{new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', weekday: 'short' }).format(parsed)}</span>
                  <strong>{new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit' }).format(parsed)}</strong>
                  <small>{new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', month: 'short' }).format(parsed)}</small>
                </button>;
              })}
              {!pickupDates.length && <p className="book-detail-pickup-error">{loadingPickupSlots ? 'Đang tải lịch nhận…' : 'Hiện không còn ngày nhận khả dụng.'}</p>}
            </div>
            {selectedPickupDate && <>
              <p className="book-pickup-step">2. Chọn buổi nhận</p>
              <div className="book-pickup-session-grid">
                {pickupSessions.map((session) => {
                  const slot = pickupSlots.find((item) => {
                    return pickupLocalDate(item.pickupAt) === selectedPickupDate && item.sessionKey === session.key;
                  });
                  const isAvailable = Boolean(slot && slot.remainingCapacity > 0);
                  const selected = selectedPickupAt === slot?.pickupAt;
                  return <button type="button" key={session.key} disabled={!isAvailable} className={`book-pickup-session${selected ? ' is-selected' : ''}`} onClick={() => isAvailable && slot && setSelectedPickupAt(slot.pickupAt)}>
                    <strong>{session.name}</strong>
                    <span>{session.startTime}–{session.endTime}</span>
                  </button>;
                })}
              </div>
            </>}
            <div className="book-pickup-footer">
              <span>{selectedPickupAt ? 'Đã chọn lịch nhận sách' : 'Vui lòng chọn ngày và buổi nhận'}</span>
              <button type="button" disabled={!selectedPickupAt} onClick={() => setPickupModalOpen(false)}>Xác nhận lịch</button>
            </div>
          </section>
        </div>
      )}
      {borrowSuccessOpen && (
        <div className="book-borrow-success-backdrop" role="presentation" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setBorrowSuccessOpen(false);
        }}>
          <section className="book-borrow-success" role="dialog" aria-modal="true" aria-labelledby="borrow-success-title" aria-describedby="borrow-success-description" data-ui="dialog">
            <button type="button" className="book-borrow-success-close" onClick={() => setBorrowSuccessOpen(false)} aria-label="Đóng thông báo">
              <X size={19} />
            </button>
            <div className="book-borrow-success-mark" aria-hidden="true"><CheckCircle2 size={34} /></div>
            <h2 id="borrow-success-title">Đã gửi yêu cầu mượn sách</h2>
            <p id="borrow-success-description">Yêu cầu của bạn đã được gửi thành công. Thư viện sẽ thông báo khi thủ thư tiếp nhận.</p>
            <div className="book-borrow-success-actions">
              <button type="button" onClick={() => setBorrowSuccessOpen(false)}>Ở lại trang này</button>
              <button type="button" autoFocus onClick={() => navigate('/books')}>Tiếp tục khám phá sách <ArrowRight size={17} /></button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
};

export default BookDetailPage;
