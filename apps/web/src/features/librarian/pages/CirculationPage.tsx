import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { QRCodeCanvas } from 'qrcode.react';
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { HubConnectionBuilder, LogLevel } from '@microsoft/signalr';
import {
  BookOpen,
  Bookmark,
  BellRing,
  Check,
  Clock3,
  Eye,
  LoaderCircle,
  Mail,
  QrCode,
  RefreshCw,
  RotateCcw,
  Search,
  UserRound,
  Wallet,
  X,
} from 'lucide-react';
import { API_BASE_URL } from '../../../config';
import { parseApiResponse } from '../../../lib/api';
import TablePagination from '../../../components/ui/TablePagination';
import { paginateItems } from '../../../lib/paginateItems';
import { useToast } from '../../../components/ui/useToast';
import { AnimatedCalendar } from '../../../components/ui/AnimatedCalendar';
import { LibrarianBackButton } from '../components/LibrarianBackButton';
import { ReservationInviteQrDialog } from '../components/ReservationInviteQrDialog';
import { recoverRealtimeSession, useAuthStore } from '../../auth/store/useAuthStore';
import {
  STATUS_LABELS,
  TABS,
  errorMessage,
  formatDate,
  formatDateTime,
  formatDelta,
  formatMoney,
  initials,
  isCirculationTab,
  reservationLabel,
  tabPath,
  useCirculationAuth,
  type ApiResult,
  type CirculationActivity,
  type CirculationFine,
  type CirculationIncident,
  type CirculationLoan,
  type CirculationReservation,
  type CirculationStats,
  type CirculationTab,
} from './circulationShared';
import './CirculationPage.css';

const TAB_ICONS = {
  loans: BookOpen,
  return: RotateCcw,
  reservations: Bookmark,
  overdue: Clock3,
  fines: Wallet,
} as const;

interface LoanList {
  items: CirculationLoan[];
  totalCount: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

interface DueReminderSettings {
  isEnabled: boolean;
  reminderDays: number;
  updatedAt: string;
}

function dateOnly(value: Date): string {
  return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`;
}

function pickupLocalTime(value: string): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).format(new Date(value));
}

function dayStart(value: string | null | undefined): number | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

interface ReturnResult extends CirculationLoan {
  incidentOpened?: boolean;
  incidentId?: string | null;
}

function policyIncidentFactor(stats: CirculationStats | null, severity: string): number {
  if (!stats) return 0;
  const factor = severity === 'Light'
    ? stats.lightDamageCompensationFactor
    : severity === 'Severe'
      ? stats.severeDamageCompensationFactor
      : severity === 'Lost'
        ? stats.lostBookCompensationFactor
        : 0;
  return Number.isFinite(factor) && factor > 0 ? factor : 0;
}

function policyIncidentFee(stats: CirculationStats | null, severity: string, bookPrice?: number | null): number {
  const factor = policyIncidentFactor(stats, severity);
  if (!factor || !Number.isFinite(bookPrice) || (bookPrice ?? 0) <= 0) return 0;
  return Math.round((bookPrice ?? 0) * factor);
}

const RETURN_INCIDENT_CONDITIONS = ['Light', 'Severe', 'Damaged', 'Lost'];

interface ReservationOption {
  id: string;
  label: string;
  detail: string;
  studentId?: string | null;
  email?: string;
  code?: string;
  coverImageUrl?: string | null;
  sampleBarcode?: string | null;
  availableCopies?: number;
  canReserve?: boolean;
}

function mapReaderOption(item: {
  id: string;
  fullName?: string;
  studentId?: string | null;
  email?: string;
}): ReservationOption {
  return {
    id: item.id,
    label: item.fullName || '',
    detail: [item.studentId, item.email].filter(Boolean).join(' · '),
    studentId: item.studentId,
    email: item.email,
  };
}

function mapBookOption(item: {
  id: string;
  title?: string;
  code?: string;
  availableCopies?: number;
  sampleBarcode?: string | null;
  coverImageUrl?: string | null;
  canReserve?: boolean;
}): ReservationOption {
  return {
    id: item.id,
    label: item.title || '',
    detail: [
      item.code,
      item.availableCopies !== undefined
        ? item.availableCopies > 0
          ? `${item.availableCopies} bản sẵn sàng · nên mượn`
          : item.canReserve
            ? 'Hết bản · có thể đặt trước'
            : 'Chưa lên kệ · không đặt trước'
        : null,
    ].filter(Boolean).join(' · '),
    code: item.code,
    coverImageUrl: item.coverImageUrl,
    sampleBarcode: item.sampleBarcode,
    availableCopies: item.availableCopies,
    canReserve: item.canReserve,
  };
}

function canAddBookToCart(book: ReservationOption): string | null {
  if ((book.availableCopies ?? 0) > 0) {
    return 'Sách còn bản trên kệ — hãy lập phiếu mượn, không đặt trước.';
  }
  if (book.canReserve === false) {
    return 'Sách chưa lên kệ hoặc chưa lưu thông — không mở đặt trước.';
  }
  return null;
}

function ReservationPairSummary({
  reader,
  book,
}: {
  reader: { name: string; studentId?: string | null; readerType?: string | null; email?: string | null; hasUnpaidFines?: boolean; hasOverdueLoans?: boolean };
  book: { title: string; code?: string | null; coverImageUrl?: string | null; availableCopies?: number };
}) {
  return (
    <div className="circ-reservation-pair">
      <article className="circ-reservation-pair__side is-reader">
        <span className="circ-reservation-pair__avatar" aria-hidden="true">{initials(reader.name)}</span>
        <div>
          <small>Độc giả</small>
          <strong>{reader.name}</strong>
          <span>
            {[reader.studentId, reader.readerType || (reader.email ? null : 'Độc giả'), reader.email]
              .filter(Boolean)
              .join(' · ')}
            {reader.hasUnpaidFines ? ' · còn phí' : ''}
            {reader.hasOverdueLoans ? ' · quá hạn' : ''}
          </span>
        </div>
      </article>
      <article className="circ-reservation-pair__side is-book">
        {book.coverImageUrl
          ? <img className="circ-reservation-pair__cover" src={book.coverImageUrl} alt="" loading="lazy" />
          : <span className="circ-reservation-pair__cover is-empty"><BookOpen size={18} aria-hidden="true" /></span>}
        <div>
          <small>Sách đặt trước</small>
          <strong>{book.title}</strong>
          <span>
            {[book.code, typeof book.availableCopies === 'number' ? `Kệ trống: ${book.availableCopies}` : null]
              .filter(Boolean)
              .join(' · ')}
          </span>
        </div>
      </article>
    </div>
  );
}

function ReservationAutocomplete({
  label,
  value,
  selected,
  placeholder,
  endpoint,
  onChange,
  onSelect,
  onClear,
}: {
  label: string;
  value: string;
  selected: ReservationOption | null;
  placeholder: string;
  endpoint: 'reader' | 'book';
  onChange: (value: string) => void;
  onSelect: (option: ReservationOption) => void;
  onClear: () => void;
}) {
  const [result, setResult] = useState<{
    query: string;
    options: ReservationOption[];
    error: string | null;
  }>({ query: '', options: [], error: null });
  const [focused, setFocused] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const inputRef = useRef<HTMLInputElement>(null);
  const listboxId = useId();
  const headers = useCirculationAuth();
  const query = value.trim();

  useEffect(() => {
    if (!query) return undefined;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const path = endpoint === 'reader'
            ? '/api/v1/circulation/reservation-reader-options'
            : '/api/v1/circulation/reservation-book-options';
          const response = await fetch(`${API_BASE_URL}${path}?search=${encodeURIComponent(query)}`, {
            headers,
            signal: controller.signal,
          });
          if (response.status === 404) {
            throw new Error('API gợi ý chưa có trên máy chủ. Hãy cập nhật và khởi động lại backend.');
          }
          const result = await parseApiResponse<ApiResult<Array<{
            id: string;
            fullName?: string;
            studentId?: string | null;
            email?: string;
            title?: string;
            code?: string;
            availableCopies?: number;
            sampleBarcode?: string | null;
            coverImageUrl?: string | null;
            canReserve?: boolean;
          }>>>(response);
          if (!response.ok || !result?.success || !result.data) {
            throw new Error(result?.error || 'Không tải được danh sách gợi ý.');
          }
          setResult({
            query,
            options: result.data.map((item) => endpoint === 'reader'
              ? mapReaderOption(item)
              : mapBookOption(item)),
            error: null,
          });
        } catch (caught) {
          if (controller.signal.aborted) return;
          setResult({
            query,
            options: [],
            error: errorMessage(caught, 'Không tải được danh sách gợi ý.'),
          });
        }
      })();
    }, 180);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [endpoint, headers, query]);

  const isCurrentResult = result.query === query;
  const suggestions = isCurrentResult ? result.options : [];
  const isSearching = Boolean(query) && !isCurrentResult;
  const showFeedback = focused && Boolean(query);
  const FieldIcon = endpoint === 'reader' ? UserRound : BookOpen;

  const selectOption = (option: ReservationOption) => {
    onSelect(option);
    setFocused(false);
    setActiveIndex(-1);
  };

  return (
    <div
      className="circ-autocomplete"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocused(false);
      }}
    >
      {selected ? (
        <div className="circ-selected-option">
          <div className="circ-selected-option__icon"><Check size={18} /></div>
          <div className="circ-selected-option__content">
            <span>Đã chọn {label.toLowerCase()}</span>
            <strong>{selected.label}</strong>
            {selected.detail && <small>{selected.detail}</small>}
          </div>
          <button
            type="button"
            className="circ-selected-option__clear"
            onClick={() => {
              onClear();
              window.requestAnimationFrame(() => inputRef.current?.focus());
            }}
          >
            <X size={15} />
            Đổi
          </button>
        </div>
      ) : (
        <>
          <label className="circ-field" htmlFor={listboxId}>
            <span className="circ-reservation-label">
              {label}
            </span>
            <span className="circ-autocomplete-control">
              <FieldIcon size={18} aria-hidden="true" />
              <input
                ref={inputRef}
                id={listboxId}
                value={value}
                placeholder={placeholder}
                autoComplete="off"
                role="combobox"
                aria-expanded={showFeedback && (suggestions.length > 0 || isSearching)}
                aria-autocomplete="list"
                aria-controls={`${listboxId}-options`}
                aria-activedescendant={activeIndex >= 0 ? `${listboxId}-option-${activeIndex}` : undefined}
                onFocus={() => setFocused(true)}
                onChange={(event) => {
                  setActiveIndex(-1);
                  onChange(event.target.value);
                }}
                onKeyDown={(event) => {
                  if (event.key === 'ArrowDown' && suggestions.length) {
                    event.preventDefault();
                    setActiveIndex((index) => Math.min(index + 1, suggestions.length - 1));
                  } else if (event.key === 'ArrowUp' && suggestions.length) {
                    event.preventDefault();
                    setActiveIndex((index) => Math.max(index - 1, 0));
                  } else if (event.key === 'Enter' && activeIndex >= 0) {
                    event.preventDefault();
                    const option = suggestions[activeIndex];
                    if (option) selectOption(option);
                  } else if (event.key === 'Escape') {
                    setFocused(false);
                    setActiveIndex(-1);
                  }
                }}
              />
              {isSearching && <LoaderCircle className="spin" size={17} aria-label="Đang tìm" />}
            </span>
          </label>
          {showFeedback && (
            <div className="circ-autocomplete-options" role="listbox" id={`${listboxId}-options`}>
              {isSearching ? (
                <p className="circ-autocomplete-feedback">
                  <LoaderCircle className="spin" size={16} /> Đang tìm trong thư viện...
                </p>
              ) : result.error ? (
                <p className="circ-autocomplete-feedback is-error" role="alert">{result.error}</p>
              ) : suggestions.length ? (
                suggestions.map((option, index) => (
                  <button
                    type="button"
                    role="option"
                    id={`${listboxId}-option-${index}`}
                    aria-selected={index === activeIndex}
                    key={option.id}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => selectOption(option)}
                  >
                    {endpoint === 'book' && (option.coverImageUrl
                      ? <img className="circ-book-option-cover" src={option.coverImageUrl} alt="" loading="lazy" />
                      : <span className="circ-book-option-cover circ-book-option-cover--empty"><BookOpen size={18} aria-hidden="true" /></span>)}
                    <span className="circ-book-option-copy">
                      <strong>{option.label}</strong>
                      {option.detail && <small>{option.detail}</small>}
                    </span>
                  </button>
                ))
              ) : (
                <p className="circ-autocomplete-feedback">Không tìm thấy kết quả phù hợp.</p>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}

function DebouncedSearchInput({
  value,
  onSearch,
}: {
  value: string;
  onSearch: (value: string) => void;
}) {
  const [input, setInput] = useState(value);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (input !== value) onSearch(input);
    }, 400);
    return () => window.clearTimeout(timer);
  }, [input, onSearch, value]);

  return (
    <input
      value={input}
      placeholder="Tìm theo mã phiếu, tên sách, mã độc giả..."
      onChange={(event) => setInput(event.target.value)}
    />
  );
}

function Chrome({ tab, stats, loading }: { tab: CirculationTab; stats: CirculationStats | null; loading?: boolean }) {
  const navigate = useNavigate();
  const current = TABS.find((item) => item.id === tab)!;
  const HeroIcon = TAB_ICONS[tab];
  const statTargets: Record<CirculationTab, CirculationTab> = {
    loans: 'loans',
    return: 'return',
    reservations: 'reservations',
    overdue: 'overdue',
    fines: 'fines',
  };
  const statLabels = ['Đang mượn', 'Đã trả', 'Quá hạn', 'Tổng phí đã thu'];
  const openStat = (target: CirculationTab) => {
    if (target === 'loans') {
      navigate(`${tabPath(target)}?view=list`);
      return;
    }
    if (target === 'return') {
      navigate(`${tabPath('loans')}?view=list&status=Returned`);
      return;
    }
    navigate(tabPath(target));
  };
  return (
    <>
      <nav className="circ-crumb" aria-label="Breadcrumb">
        <span>Trang chủ</span>
        <span>/</span>
        <span>Quản lý dịch vụ</span>
        <span>/</span>
        <strong>{current.crumb}</strong>
      </nav>
      <header className="circ-hero">
        <div>
          <div className="lib-circ-eyebrow">
            <HeroIcon size={14} />
            <span>KHÔNG GIAN THỦ THƯ • QUẢN LÝ DỊCH VỤ</span>
          </div>
          <h1>{current.label}</h1>
          <p>{current.description}</p>
        </div>
      </header>
      <section className="circ-stats" aria-label="Chỉ số mượn trả">
        <article className="circ-stat circ-stat--borrow" role="link" tabIndex={0} aria-label={`${statLabels[0]}: mở danh sách mượn sách`} onClick={() => openStat(statTargets.loans)} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); openStat(statTargets.loans); } }}>
          <span><BookOpen size={18} /></span>
          <div>
            <small>Đang mượn</small>
            <strong>{loading ? '—' : <>{stats?.borrowed ?? 0}<small className="circ-stat__unit"> cuốn sách</small></>}</strong>
            <em>{stats ? formatDelta(stats.borrowedDelta) : 'Đang tải...'}</em>
          </div>
        </article>
        <article className="circ-stat circ-stat--return" role="link" tabIndex={0} aria-label={`${statLabels[1]}: mở trang trả sách`} onClick={() => openStat(statTargets.return)} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); openStat(statTargets.return); } }}>
          <span><RotateCcw size={18} /></span>
          <div>
            <small>Đã trả</small>
            <strong>{loading ? '—' : <>{stats?.returned ?? 0}<small className="circ-stat__unit"> cuốn sách</small></>}</strong>
            <em>{stats ? formatDelta(stats.returnedDelta) : 'Đang tải...'}</em>
          </div>
        </article>
        <article className="circ-stat circ-stat--overdue" role="link" tabIndex={0} aria-label={`${statLabels[2]}: mở danh sách quá hạn`} onClick={() => openStat(statTargets.overdue)} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); openStat(statTargets.overdue); } }}>
          <span><Clock3 size={18} /></span>
          <div>
            <small>Quá hạn</small>
            <strong>{loading ? '—' : <>{stats?.overdue ?? 0}<small className="circ-stat__unit"> cuốn sách</small></>}</strong>
            <em>{stats ? (stats.overdueDelta === 0 ? 'Không đổi so với tuần trước' : formatDelta(stats.overdueDelta)) : 'Đang tải...'}</em>
          </div>
        </article>
        <article className="circ-stat circ-stat--fine" role="link" tabIndex={0} aria-label={`${statLabels[3]}: mở danh sách phí phạt`} onClick={() => openStat(statTargets.fines)} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); openStat(statTargets.fines); } }}>
          <span><Wallet size={18} /></span>
          <div>
            <small>Tổng phí đã thu</small>
            <strong>{loading ? '—' : formatMoney(stats?.totalFines)}</strong>
            <em>{stats ? formatDelta(stats.totalFinesDelta) : 'Đang tải...'}</em>
          </div>
          {stats?.penalties && stats.serviceFees && <div className="circ-fee-breakdown" aria-label="Chi tiết phí">
            <div className="circ-fee-breakdown__heading">Chi tiết thu phí</div>
            <div className="circ-fee-breakdown__row"><span>Phạt / bồi thường</span><strong>{formatMoney(stats.penalties.paid)}</strong><small>Còn nợ <b>{formatMoney(stats.penalties.pending)}</b></small></div>
            <div className="circ-fee-breakdown__row"><span>Phí dịch vụ</span><strong>{formatMoney(stats.serviceFees.paid)}</strong><small>Còn nợ <b>{formatMoney(stats.serviceFees.pending)}</b></small></div>
            <div className="circ-fee-breakdown__waived"><span>Đã miễn</span><strong>{formatMoney(stats.penalties.waived + stats.serviceFees.waived)}</strong></div>
          </div>}
        </article>
      </section>
    </>
  );
}

function WorkflowTabs({
  label,
  value,
  tabs,
  onChange,
}: {
  label: string;
  value: string;
  tabs: Array<{ value: string; label: string; count?: number }>;
  onChange: (value: string) => void;
}) {
  return (
    <div className="circ-workflow-tabs" role="tablist" aria-label={label}>
      {tabs.map((tab) => (
        <button
          key={tab.value}
          id={`circ-tab-${tab.value}`}
          type="button"
          role="tab"
          aria-selected={value === tab.value}
          aria-controls={`circ-panel-${tab.value}`}
          className={value === tab.value ? 'is-active' : ''}
          onClick={() => onChange(tab.value)}
        >
          {tab.label}
          {tab.count !== undefined && <span>{tab.count}</span>}
        </button>
      ))}
    </div>
  );
}

function CirculationConfirmDialog({
  eyebrow,
  title,
  message,
  confirmLabel,
  busy,
  onConfirm,
  onCancel,
}: {
  eyebrow: string;
  title: string;
  message: string;
  confirmLabel: string;
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <div className="circ-payment-backdrop" role="presentation" onClick={onCancel}>
      <section
        className="circ-payment-dialog circ-confirm-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="circ-confirm-title"
        onClick={(event) => event.stopPropagation()}
      >
        <p>{eyebrow}</p>
        <h2 id="circ-confirm-title">{title}</h2>
        <span>{message}</span>
        <div className="circ-payment-options circ-confirm-actions">
          <button type="button" className="circ-btn circ-btn--primary" disabled={busy} onClick={onConfirm}>
            {busy && <LoaderCircle className="spin" size={14} />}
            {confirmLabel}
          </button>
          <button type="button" className="circ-btn" disabled={busy} onClick={onCancel}>Hủy</button>
        </div>
      </section>
    </div>
  );
}

function LoansView() {
  const headers = useCirculationAuth();
  const accessToken = useAuthStore((state) => state.accessToken);
  const { showToast } = useToast();
  const [params, setParams] = useSearchParams();
  const [stats, setStats] = useState<CirculationStats | null>(null);
  const [list, setList] = useState<LoanList | null>(null);
  const [pending, setPending] = useState<CirculationLoan[]>([]);
  const [pendingSearch, setPendingSearch] = useState('');
  const [requestsPage, setRequestsPage] = useState(1);
  const requestsPageSize = 10;
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [detail, setDetail] = useState<CirculationLoan | null>(null);
  const [rejecting, setRejecting] = useState<CirculationLoan | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [renewConfirm, setRenewConfirm] = useState(false);
  const [loansView, setLoansView] = useState<'pending' | 'accepted' | 'list' | 'due'>(() => {
    const requestedView = params.get('view');
    return requestedView === 'accepted' || requestedView === 'list' || requestedView === 'due' ? requestedView : 'pending';
  });
  const [dueLoans, setDueLoans] = useState<CirculationLoan[]>([]);
  const [dueLoading, setDueLoading] = useState(false);
  const [dueError, setDueError] = useState<string | null>(null);
  const [dueRange, setDueRange] = useState<Date[]>([]);
  const [dueHorizon, setDueHorizon] = useState<4 | 2>(4);
  const [reminderSettings, setReminderSettings] = useState<DueReminderSettings>({ isEnabled: false, reminderDays: 4, updatedAt: '' });
  const [reminderSaving, setReminderSaving] = useState(false);
  const [reminderMessage, setReminderMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const search = params.get('q') ?? '';
  const requestedStatus = params.get('status') ?? '';
  const borrowedFrom = params.get('borrowedFrom') ?? '';
  const borrowedTo = params.get('borrowedTo') ?? '';
  const page = Number(params.get('page') ?? '1') || 1;
  const setFilter = useCallback((key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value && value !== 'All') next.set(key, value);
    else next.delete(key);
    if (key !== 'page') next.delete('page');
    setParams(next);
  }, [params, setParams]);

  const load = useCallback(async () => {
    try {
      const query = new URLSearchParams({ page: String(page), pageSize: '20' });
      // Default to all statuses; status cards and the filter can narrow it.
      if (requestedStatus && requestedStatus !== 'All') query.set('status', requestedStatus);
      if (search.trim()) query.set('search', search.trim());
      if (borrowedFrom) query.set('borrowedFrom', borrowedFrom);
      if (borrowedTo) query.set('borrowedTo', borrowedTo);
      const listRes = await fetch(`${API_BASE_URL}/api/v1/circulation/loans?${query}`, { headers });
      const listJson = await parseApiResponse<ApiResult<LoanList>>(listRes);
      if (!listRes.ok || !listJson?.success || !listJson.data) throw new Error(listJson?.error || 'Không tải được danh sách mượn.');
      setError(null);
      setList(listJson.data);
    } catch (err) {
      const message = errorMessage(err, 'Lỗi tải dữ liệu.');
      setError(message);
      showToast({ type: 'error', title: 'Không tải được danh sách mượn', message });
    } finally {
      setLoading(false);
    }
  }, [borrowedFrom, borrowedTo, headers, page, requestedStatus, search, showToast]);

  const loadDashboard = useCallback(async () => {
    try {
      const [statsRes, pendingRes] = await Promise.all([
        fetch(`${API_BASE_URL}/api/v1/circulation/stats`, { headers }),
        fetch(`${API_BASE_URL}/api/v1/circulation/pending`, { headers }),
      ]);
      const [statsJson, pendingJson] = await Promise.all([
        parseApiResponse<ApiResult<CirculationStats>>(statsRes),
        parseApiResponse<ApiResult<CirculationLoan[]>>(pendingRes),
      ]);
      if (statsRes.ok && statsJson?.success) setStats(statsJson.data ?? null);
      if (pendingRes.ok && pendingJson?.success) setPending(pendingJson.data ?? []);
    } catch (err) {
      const message = errorMessage(err, 'Không tải được thông tin tổng quan.');
      setError(message);
      showToast({ type: 'error', title: 'Không tải được thông tin tổng quan', message });
    }
  }, [headers, showToast]);

  useEffect(() => { void Promise.resolve().then(load); }, [load]);

  useEffect(() => { void Promise.resolve().then(loadDashboard); }, [loadDashboard]);

  useEffect(() => {
    let active = true;
    void fetch(`${API_BASE_URL}/api/v1/circulation/due-reminder-settings`, { headers })
      .then((response) => parseApiResponse<ApiResult<DueReminderSettings>>(response))
      .then((result) => {
        if (active && result?.success && result.data) setReminderSettings(result.data);
      })
      .catch(() => undefined);
    return () => { active = false; };
  }, [headers]);

  useEffect(() => {
    if (loansView !== 'due') return undefined;
    let active = true;
    const query = new URLSearchParams();
    if (dueRange.length === 1) {
      query.set('from', dateOnly(dueRange[0]));
      query.set('to', dateOnly(dueRange[0]));
    } else if (dueRange.length > 1) {
      query.set('from', dateOnly(dueRange[0]));
      query.set('to', dateOnly(dueRange[1]));
    }
    void fetch(`${API_BASE_URL}/api/v1/circulation/loans/due-soon${query.size ? `?${query}` : ''}`, { headers })
      .then(async (response) => {
        const result = await parseApiResponse<ApiResult<CirculationLoan[]>>(response);
        if (!response.ok || !result?.success) throw new Error(result?.error || 'Không tải được sách sắp đến hạn.');
        if (active) {
          setDueLoans(result.data ?? []);
          setDueError(null);
        }
      })
      .catch((reason: unknown) => {
        if (active) setDueError(errorMessage(reason, 'Không tải được sách sắp đến hạn.'));
      })
      .finally(() => { if (active) setDueLoading(false); });
    return () => { active = false; };
  }, [dueRange, headers, loansView]);

  const saveReminderSettings = async () => {
    setReminderSaving(true);
    setReminderMessage(null);
    try {
      const response = await fetch(`${API_BASE_URL}/api/v1/circulation/due-reminder-settings`, {
        method: 'PUT',
        headers,
        body: JSON.stringify(reminderSettings),
      });
      const result = await parseApiResponse<ApiResult<DueReminderSettings>>(response);
      if (!response.ok || !result?.success || !result.data) throw new Error(result?.error || 'Không lưu được cấu hình nhắc hạn.');
      setReminderSettings(result.data);
      setReminderMessage(result.meta?.message || 'Đã lưu cấu hình nhắc hạn trả sách.');
    } catch (reason) {
      setDueError(errorMessage(reason, 'Không lưu được cấu hình nhắc hạn.'));
    } finally {
      setReminderSaving(false);
    }
  };

  const refreshRef = useRef(() => {
    void load();
    void loadDashboard();
  });
  useEffect(() => {
    refreshRef.current = () => {
      void load();
      void loadDashboard();
    };
  }, [load, loadDashboard]);

  useEffect(() => {
    if (!accessToken) return undefined;
    let active = true;
    const hub = new HubConnectionBuilder()
      .withUrl(`${API_BASE_URL}/hubs/notifications`, { accessTokenFactory: () => useAuthStore.getState().getAccessToken() })
      .withAutomaticReconnect()
      .configureLogging(LogLevel.Warning)
      .build();
    hub.on('BorrowRequestUpdated', () => {
      if (active) refreshRef.current();
    });
    hub.onreconnected(() => {
      if (active) refreshRef.current();
    });
    void hub.start().catch(async (caught: unknown) => {
      if (active && await recoverRealtimeSession(caught)) return;
      if (active) {
        const message = errorMessage(caught, 'Không kết nối được cập nhật mượn sách thời gian thực.');
        setError(message);
        showToast({ type: 'error', title: 'Lỗi kết nối realtime', message });
      }
    });
    return () => {
      active = false;
      void hub.stop();
    };
  }, [accessToken, showToast]);

  const post = async (url: string, body?: object) => {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch(`${API_BASE_URL}${url}`, {
        method: 'POST',
        headers,
        body: body ? JSON.stringify(body) : undefined,
      });
      const json = await parseApiResponse<ApiResult<unknown>>(res);
      if (!res.ok || !json?.success) throw new Error(json?.error || 'Thao tác thất bại.');
      const message = json.meta?.message || 'Đã cập nhật.';
      setMessage(message);
      showToast({ type: 'success', title: 'Thao tác thành công', message });
      await load();
      await loadDashboard();
      setRejecting(null);
      setRenewConfirm(false);
      if (detail && url.endsWith('/renew')) {
        const detailRes = await fetch(`${API_BASE_URL}/api/v1/circulation/loans/${detail.id}`, { headers });
        const detailJson = await parseApiResponse<ApiResult<CirculationLoan>>(detailRes);
        if (detailRes.ok && detailJson?.data) setDetail(detailJson.data);
        else setDetail(null);
      }
    } catch (err) {
      const message = errorMessage(err, 'Thao tác thất bại.');
      setError(message);
      showToast({ type: 'error', title: 'Thao tác thất bại', message });
    } finally {
      setBusy(false);
    }
  };

  const pendingRequests = pending.filter((item) => item.status === 'Pending');
  const acceptedRequests = pending.filter((item) => item.status === 'Approved');
  const visibleRequests = loansView === 'accepted' ? acceptedRequests : pendingRequests;
  const pendingTerm = pendingSearch.trim().toLocaleLowerCase('vi');
  const filteredRequests = visibleRequests.filter((item) => [
    item.readerName,
    item.readerEmail,
    item.studentId,
    item.bookTitle,
    item.barcode,
    item.code,
  ].some((value) => value?.toLocaleLowerCase('vi').includes(pendingTerm)));
  const requestsPageCount = Math.max(1, Math.ceil(filteredRequests.length / requestsPageSize));
  const visibleRequestRows = paginateItems(filteredRequests, Math.min(requestsPage, requestsPageCount), requestsPageSize);
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  const dueVisibleLoans = dueLoans.filter((loan) => {
    const dueDay = dayStart(loan.dueDate);
    if (dueDay === null) return false;
    const daysRemaining = Math.ceil((dueDay - todayStart.getTime()) / 86_400_000);
    return daysRemaining >= 0 && (dueRange.length > 0 || daysRemaining <= dueHorizon);
  });
  const dueMilestones = ([4, 2] as const).map((days) => ({
    days,
    count: dueLoans.filter((loan) => {
      const dueDay = dayStart(loan.dueDate);
      return dueDay !== null && dueDay >= todayStart.getTime() && dueDay <= todayStart.getTime() + days * 86_400_000;
    }).length,
  }));

  return (
    <section className="circ-page circ-page--loans">
      <Chrome tab="loans" stats={stats} loading={loading} />
      {message && <p className="circ-banner is-ok">{message}</p>}
      {error && <p className="circ-banner is-err">{error}</p>}

      <WorkflowTabs
        label="Nội dung mượn sách"
        value={loansView}
        onChange={(value) => {
          const nextView = value as 'pending' | 'accepted' | 'list' | 'due';
          if (nextView === 'due') setDueLoading(true);
          setLoansView(nextView);
        }}
        tabs={[
          { value: 'pending', label: 'Yêu cầu chờ xử lý', count: pendingRequests.length },
          { value: 'accepted', label: 'Đã tiếp nhận', count: acceptedRequests.length },
          { value: 'list', label: 'Danh sách mượn sách', count: list?.totalCount ?? 0 },
          { value: 'due', label: 'Sắp đến hạn', count: dueLoans.filter((l) => { const d = dayStart(l.dueDate); if (!d) return false; const r = Math.ceil((d - todayStart.getTime()) / 86400000); return r >= 0 && r <= 4; }).length },
        ]}
      />

      {loansView === 'due' ? (
        <section className="circ-due-workspace" id="circ-panel-due" role="tabpanel" aria-labelledby="circ-tab-due" tabIndex={0}>
          <div className="circ-due-heading">
            <div>
              <span className="circ-eyebrow">THEO DÕI HẠN TRẢ</span>
              <h2>Sách gần đến hạn</h2>
              <p>Chủ động theo dõi lịch trả và nhắc độc giả trước ngày đến hạn.</p>
            </div>
            <AnimatedCalendar
              mode="range"
              value={dueRange}
              onChange={(range) => { setDueLoading(true); setDueRange(range); }}
              placeholder="Chọn khoảng ngày đến hạn"
              ariaLabel="Lọc sách theo khoảng ngày đến hạn"
            />
          </div>

          <div className="circ-due-milestones" aria-label="Các mốc thời gian đến hạn">
            {dueMilestones.map(({ days, count }) => (
              <button
                key={days}
                type="button"
                className={dueHorizon === days ? 'is-active' : ''}
                onClick={() => setDueHorizon(days)}
              >
                <span>Trong {days} ngày</span>
                <strong>{count}</strong>
                <small>{count === 1 ? 'phiếu mượn' : 'phiếu mượn'}</small>
              </button>
            ))}
          </div>

          <div className="circ-reminder-settings">
            <span className="circ-reminder-settings__icon"><Mail size={19} /></span>
            <div className="circ-reminder-settings__copy">
              <strong>Nhắc hạn trả qua email</strong>
              <p>{reminderSettings.isEnabled
                ? `Hệ thống sẽ tự gửi email trước hạn ${reminderSettings.reminderDays} ngày.`
                : 'Đang tắt. Bật để hệ thống tự gửi email nhắc độc giả.'}</p>
            </div>
            <label className="circ-reminder-days">
              <span>Nhắc trước</span>
              <select
                value={reminderSettings.reminderDays}
                onChange={(event) => setReminderSettings((current) => ({ ...current, reminderDays: Number(event.target.value) }))}
              >
                <option value={4}>4 ngày</option>
                <option value={2}>2 ngày</option>
                <option value={7}>7 ngày</option>
                <option value={14}>14 ngày</option>
              </select>
            </label>
            <label className="circ-reminder-toggle">
              <input
                type="checkbox"
                checked={reminderSettings.isEnabled}
                onChange={(event) => setReminderSettings((current) => ({ ...current, isEnabled: event.target.checked }))}
              />
              <span>Bật tự động</span>
            </label>
            <button type="button" className="circ-btn circ-btn--primary" disabled={reminderSaving} onClick={() => void saveReminderSettings()}>
              {reminderSaving ? <LoaderCircle className="spin" size={15} /> : <BellRing size={15} />}
              {reminderSaving ? 'Đang lưu...' : 'Lưu cấu hình'}
            </button>
          </div>
          {reminderMessage && <p className="circ-banner is-ok">{reminderMessage}</p>}
          {dueError && <p className="circ-banner is-err">{dueError}</p>}

          <div className="circ-card circ-due-list-card">
            <div className="circ-card-head">
              <div>
                <h2>Danh sách cần theo dõi</h2>
                <p>{dueRange.length ? 'Kết quả trong khoảng ngày đã chọn.' : `Các phiếu đến hạn trong ${dueHorizon} ngày tới.`}</p>
              </div>
              <span className="circ-count">{dueVisibleLoans.length} phiếu</span>
            </div>
            {dueLoading ? (
              <p className="circ-empty"><LoaderCircle className="spin" size={17} /> Đang tải lịch đến hạn...</p>
            ) : !dueVisibleLoans.length ? (
              <p className="circ-empty">Không có sách đến hạn trong mốc thời gian này.</p>
            ) : (
              <div className="circ-due-list">
                {dueVisibleLoans.map((loan) => {
                  const dueDay = dayStart(loan.dueDate) ?? todayStart.getTime();
                  const daysLeft = Math.max(0, Math.ceil((dueDay - todayStart.getTime()) / 86_400_000));
                  return (
                    <article className="circ-due-row" key={loan.id}>
                      <div className="circ-due-row__cover">
                        {loan.coverImageUrl
                          ? <img src={loan.coverImageUrl} alt={`Bìa sách ${loan.bookTitle}`} loading="lazy" />
                          : <BookOpen size={22} aria-hidden="true" />}
                      </div>
                      <div className="circ-due-row__book">
                        <strong>{loan.bookTitle}</strong>
                        <span>{loan.code} · Mã bản sao: {loan.barcode}</span>
                      </div>
                      <div className="circ-due-row__reader">
                        <strong>{loan.readerName}</strong>
                        <span>{loan.readerEmail || 'Chưa có email độc giả'}</span>
                      </div>
                      <div className={`circ-due-row__date${daysLeft <= 3 ? ' is-soon' : ''}`}>
                        <span>{daysLeft === 0 ? 'Đến hạn hôm nay' : `Còn ${daysLeft} ngày`}</span>
                        <strong>{formatDateTime(loan.dueDate)}</strong>
                      </div>
                      <button type="button" className="circ-btn" onClick={() => { setDetail(loan); setRenewConfirm(false); }}>
                        <Eye size={14} /> Xem phiếu
                      </button>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      ) : loansView === 'pending' || loansView === 'accepted' ? (
      <section className="circ-card circ-pending-card" id={`circ-panel-${loansView}`} role="tabpanel" aria-labelledby={`circ-tab-${loansView}`} tabIndex={0}>
        <div className="circ-card-head">
          <div>
            <h2>{loansView === 'accepted' ? 'Đã tiếp nhận' : 'Yêu cầu chờ xử lý'}</h2>
            <p className="circ-card-subtitle">{loansView === 'accepted' ? 'Các yêu cầu đã được thủ thư tiếp nhận, chờ giao sách tại quầy.' : 'Tiếp nhận yêu cầu và xác nhận giao sách tại quầy.'}</p>
          </div>
          <div className="circ-pending-tools">
            <span className="circ-count">{filteredRequests.length} / {visibleRequests.length} yêu cầu</span>
            {loansView === 'pending' && <Link className="circ-btn circ-btn--primary" to="/librarian/circulation/direct-borrow">Mượn tại quầy</Link>}
          </div>
        </div>
        <div className="circ-pending-search">
          <DebouncedSearchInput
            value={pendingSearch}
            onSearch={setPendingSearch}
          />
        </div>
        {loading && !visibleRequests.length ? (
          <p className="circ-empty"><LoaderCircle className="spin" size={16} /> Đang tải yêu cầu...</p>
        ) : !filteredRequests.length ? (
          <p className="circ-empty">{pendingSearch.trim() ? 'Không tìm thấy yêu cầu phù hợp.' : loansView === 'accepted' ? 'Chưa có yêu cầu nào được tiếp nhận.' : 'Không có yêu cầu chờ xử lý.'}</p>
        ) : (
          <div className="circ-table-wrap circ-request-table-wrap">
            <table className="circ-table circ-request-table">
              <thead>
                <tr>
                  <th>Độc giả</th>
                  <th>Sách / bản sao</th>
                  <th>Lịch nhận</th>
                  <th>Tiếp nhận</th>
                  <th>Trạng thái</th>
                  <th>Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {visibleRequestRows.map((item) => (
                  <tr key={item.id}>
                    <td>
                      <span className="circ-reader">
                        <span className="circ-avatar">{initials(item.readerName)}</span>
                        <span className="circ-request-reader-info">
                          <strong>{item.readerName}</strong>
                          <small>{item.studentId || item.readerEmail || 'Chưa có mã độc giả'}</small>
                        </span>
                      </span>
                    </td>
                    <td className="circ-request-book-cell">
                      <strong>{item.bookTitle}</strong>
                      <small>Mã bản sao: {item.barcode}</small>
                    </td>
                    <td>
                      {item.pickupAt ? (
                        <>
                          <span className="pickup-session-badge">
                            {(() => {
                              const time = pickupLocalTime(item.pickupAt);
                              const morningStart = stats?.pickupMorningStartTime ?? '08:00';
                              const morningEnd = stats?.pickupMorningEndTime ?? '12:00';
                              const afternoonStart = stats?.pickupAfternoonStartTime ?? '13:00';
                              const afternoonEnd = stats?.pickupAfternoonEndTime ?? '17:00';
                              const morning = time >= morningStart && time < morningEnd;
                              return morning
                                ? `Sáng (${morningStart} – ${morningEnd})`
                                : `Chiều (${afternoonStart} – ${afternoonEnd})`;
                            })()}
                          </span>
                          <div style={{ marginTop: '2px', fontSize: '11px', color: '#64748b' }}>
                            {formatDate(item.pickupAt)}
                          </div>
                        </>
                      ) : '—'}
                    </td>
                    <td>
                      {item.status === 'Approved' ? (
                        <span className="circ-request-accepted-info">
                          <strong>{item.librarianName || 'Thủ thư'}</strong>
                          <small>{formatDateTime(item.acceptedAt)}</small>
                        </span>
                      ) : <span className="circ-request-pending-info">Chưa tiếp nhận</span>}
                    </td>
                    <td>
                      <span className={`circ-badge is-${item.status.toLowerCase()}`}>
                        {STATUS_LABELS[item.status] ?? item.status}
                      </span>
                    </td>
                    <td>
                      <div className="circ-request-actions">
                        {item.status === 'Pending' ? (
                          <button type="button" className="circ-btn circ-btn--primary" disabled={busy} onClick={() => void post(`/api/v1/circulation/loans/${item.id}/approve`)}>Tiếp nhận</button>
                        ) : (
                          <button type="button" className="circ-btn circ-btn--primary" disabled={busy} onClick={() => void post(`/api/v1/circulation/loans/${item.id}/checkout`)}>Giao sách</button>
                        )}
                        <button type="button" className="circ-btn circ-btn--quiet" disabled={busy} onClick={() => { setRejecting(item); setRejectReason(''); }}>Từ chối</button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <TablePagination page={requestsPage} pageSize={requestsPageSize} totalItems={filteredRequests.length} onPageChange={setRequestsPage} label="yêu cầu" />
          </div>
        )}
      </section>

      ) : <div className="circ-layout circ-layout--loans" id="circ-panel-list" role="tabpanel" aria-labelledby="circ-tab-list" tabIndex={0}>
        <div className="circ-main">
          <div className="circ-card">
            <div className="circ-card-head">
              <h2>{requestedStatus === 'Returned' ? 'Danh sách sách đã trả' : 'Danh sách mượn sách'}</h2>
              <div className="circ-toolbar">
                <label className="circ-date-filter">Trạng thái
                  <select value={requestedStatus || 'All'} onChange={(event) => setFilter('status', event.target.value)}>
                    <option value="Borrowed">Đang mượn</option>
                    <option value="Returned">Đã trả</option>
                    <option value="Overdue">Quá hạn</option>
                    <option value="All">Tất cả</option>
                  </select>
                </label>
                <DebouncedSearchInput key={search} value={search} onSearch={(value) => setFilter('q', value)} />
                <label className="circ-date-filter">Từ ngày
                  <input type="date" value={borrowedFrom} max={borrowedTo || undefined}
                    onChange={(event) => setFilter('borrowedFrom', event.target.value)} />
                </label>
                <label className="circ-date-filter">Đến ngày
                  <input type="date" value={borrowedTo} min={borrowedFrom || undefined}
                    onChange={(event) => setFilter('borrowedTo', event.target.value)} />
                </label>
              </div>
            </div>
            {loading && !list ? (
              <p className="circ-empty"><LoaderCircle className="spin" size={18} /> Đang tải danh sách...</p>
            ) : !list?.items.length ? (
              <p className="circ-empty">Chưa có phiếu mượn phù hợp.</p>
            ) : (
              <div className="circ-table-wrap">
                <table className="circ-table">
                  <thead>
                    <tr>
                      <th>Mã phiếu</th><th>Ngày mượn</th><th>Hạn trả</th><th>Độc giả</th><th>Sách</th><th>Trạng thái</th><th>Thao tác</th>
                    </tr>
                  </thead>
                  <tbody>
                    {list.items.map((loan) => (
                      <tr key={loan.id}>
                        <td>{loan.code}</td>
                        <td>{formatDate(loan.borrowDate)}</td>
                        <td>{formatDateTime(loan.dueDate)}</td>
                        <td>
                          <span className="circ-reader">
                            <span className="circ-avatar">{initials(loan.readerName)}</span>
                            {loan.readerName}
                          </span>
                        </td>
                        <td className="circ-book">{loan.bookTitle}</td>
                        <td>
                          <span className={`circ-badge is-${loan.displayStatus.toLowerCase()}`}>
                            {STATUS_LABELS[loan.displayStatus] ?? loan.displayStatus}
                          </span>
                        </td>
                        <td>
                          <div className="circ-actions">
                            <button type="button" className="circ-btn" onClick={() => { setDetail(loan); setRenewConfirm(false); }}><Eye size={14} /> Xem</button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {list && list.totalCount > 0 && (
              <div className="circ-pager">
                <span>Hiển thị {(list.page - 1) * list.pageSize + 1} – {Math.min(list.page * list.pageSize, list.totalCount)} / {list.totalCount} phiếu</span>
                <div className="circ-pages">
                  {Array.from({ length: list.totalPages }, (_, i) => i + 1)
                    .filter((p) => list.totalPages <= 5 || p === 1 || p === list.totalPages || Math.abs(p - page) <= 1)
                    .map((p, index, arr) => (
                      <span key={p}>
                        {index > 0 && arr[index - 1] !== p - 1 ? <em>…</em> : null}
                        <button type="button" className={`circ-page-btn${p === page ? ' is-active' : ''}`} onClick={() => setFilter('page', String(p))}>{p}</button>
                      </span>
                    ))}
                </div>
              </div>
            )}
          </div>

        </div>
      </div>}

      {rejecting && (
        <div className="circ-modal">
          <section className="circ-card circ-loan-detail-modal" role="dialog" aria-modal="true" aria-labelledby="reject-loan-title">
            <h2 id="reject-loan-title">Từ chối yêu cầu mượn</h2>
            <p>{rejecting.bookTitle} · {rejecting.readerName}</p>
            <label className="circ-field">Lý do từ chối
              <textarea autoFocus maxLength={2000} rows={4} value={rejectReason} onChange={event => setRejectReason(event.target.value)} placeholder="Lý do này sẽ được gửi cho độc giả." disabled={busy} />
            </label>
            {error && <p role="alert" className="circ-alert">{error}</p>}
            <div className="circ-actions">
              <button type="button" className="circ-btn" disabled={busy} onClick={() => setRejecting(null)}>Quay lại</button>
              <button type="button" className="circ-btn circ-btn--primary" disabled={busy || !rejectReason.trim()} onClick={() => void post(`/api/v1/circulation/loans/${rejecting.id}/reject`, { notes: rejectReason.trim() })}>{busy ? 'Đang xử lý...' : 'Xác nhận từ chối'}</button>
            </div>
          </section>
        </div>
      )}

      {detail && (
        <div className="circ-modal" role="presentation" onClick={() => setDetail(null)}>
          <section className="circ-card circ-loan-detail-modal" role="dialog" aria-modal="true" aria-labelledby="loan-detail-title" onClick={(event) => event.stopPropagation()}>
            <button type="button" className="circ-loan-detail-close" aria-label="Đóng chi tiết" onClick={() => setDetail(null)}><X size={19} /></button>
            <div className="circ-loan-detail-hero">
              <div className="circ-loan-detail-cover">
                {detail.coverImageUrl
                  ? <img src={detail.coverImageUrl} alt={`Bìa sách ${detail.bookTitle}`} />
                  : <BookOpen size={34} aria-hidden="true" />}
              </div>
              <div className="circ-loan-detail-title">
                <span className="circ-eyebrow">CHI TIẾT PHIẾU MƯỢN</span>
                <h2 id="loan-detail-title">{detail.bookTitle}</h2>
                <p>{detail.code} <span>·</span> Bản sao {detail.barcode}</p>
                <span className={`circ-badge is-${detail.displayStatus.toLowerCase()}`}>
                  {STATUS_LABELS[detail.displayStatus] ?? detail.displayStatus}
                  {detail.overdueDays > 0 ? ` · Trễ ${detail.overdueDays} ngày` : ''}
                </span>
              </div>
            </div>
            <div className="circ-loan-detail-grid">
              <div><span>Độc giả</span><strong>{detail.readerName}</strong></div>
              <div><span>Email</span><strong>{detail.readerEmail || 'Chưa có email'}</strong></div>
              <div><span>Phiếu mượn</span><strong>{STATUS_LABELS[detail.displayStatus] || detail.status}</strong></div>
              <div><span>Bản sao hiện tại</span><strong>{({ LightDamaged: 'Hư nhẹ · còn sử dụng được', Damaged: 'Hư hỏng · chưa đủ điều kiện sử dụng', Lost: 'Thất lạc · chưa tìm thấy', New: 'Mới', Good: 'Tốt', Fair: 'Cũ, còn sử dụng được' } as Record<string, string>)[detail.copyCondition || ''] || 'Chưa xác định'}</strong></div>
              <div><span>Khoản phí</span><strong>{detail.hasOpenFine ? 'Còn khoản chưa thanh toán' : detail.hasFine ? 'Đã thanh toán hoặc miễn' : 'Chưa lập khoản phí'}</strong></div>
              <div><span>Ngày mượn</span><strong>{formatDateTime(detail.borrowDate)}</strong></div>
              <div><span>Hạn trả</span><strong>{formatDateTime(detail.dueDate)}</strong></div>
              {detail.returnDate && <div><span>Ngày ghi nhận trả</span><strong>{formatDateTime(detail.returnDate)}</strong></div>}
              <div><span>Số lần gia hạn</span><strong>{detail.renewalCount ?? 0}</strong></div>
            </div>
            {['Borrowed', 'Overdue'].includes(detail.status) && detail.canRenew === false && detail.renewalUnavailableReason && <p className="circ-hint">{detail.renewalUnavailableReason}</p>}
            {renewConfirm && <div className="circ-alert" role="status"><p>Gia hạn “{detail.bookTitle}” cho {detail.readerName}? Hệ thống sẽ kiểm tra lại chính sách khi xác nhận.</p><button type="button" className="circ-btn circ-btn--primary" disabled={busy} onClick={() => void post(`/api/v1/circulation/loans/${detail.id}/renew`)}>{busy ? 'Đang gia hạn...' : 'Xác nhận gia hạn'}</button><button type="button" className="circ-btn" disabled={busy} onClick={() => setRenewConfirm(false)}>Quay lại</button></div>}
            {error && <p role="alert" className="circ-alert">{error}</p>}
            <div className="circ-loan-detail-actions">
              {detail.canRenew && ['Borrowed', 'Overdue'].includes(detail.status) && !renewConfirm && <button type="button" className="circ-btn" disabled={busy} onClick={() => setRenewConfirm(true)}><RefreshCw size={16} /> Gia hạn</button>}
              {['Borrowed', 'Overdue'].includes(detail.status) && (
                <Link className="circ-btn circ-btn--primary" to={`${tabPath('return')}?barcode=${encodeURIComponent(detail.barcode)}`}>Trả sách</Link>
              )}
              <button type="button" className="circ-btn" onClick={() => setDetail(null)}>Đóng</button>
            </div>
          </section>
        </div>
      )}
    </section>
  );
}

export function DirectCheckoutPage() {
  const headers = useCirculationAuth();
  const navigate = useNavigate();
  const { showToast } = useToast();
  const [readerOption, setReaderOption] = useState<ReservationOption | null>(null);
  const [readerSearch, setReaderSearch] = useState('');
  const [bookOption, setBookOption] = useState<ReservationOption | null>(null);
  const [bookSearch, setBookSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [borrowDays, setBorrowDays] = useState<number | null>(null);

  useEffect(() => {
    void (async () => {
      try {
        const response = await fetch(`${API_BASE_URL}/api/v1/circulation/stats`, { headers });
        const result = await parseApiResponse<ApiResult<CirculationStats>>(response);
        if (response.ok && result?.success) {
          setBorrowDays(result.data?.borrowDays ?? 0);
        }
      } catch {
        setBorrowDays(null);
      }
    })();
  }, [headers]);

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const finalReaderKey = readerOption?.studentId || readerOption?.email || readerOption?.id || readerSearch.trim();
    if (!finalReaderKey) {
      setError('Vui lòng chọn hoặc nhập mã thẻ / thông tin độc giả.');
      return;
    }
    const finalBarcode = bookOption?.sampleBarcode || '';
    const finalBookId = bookOption?.id;

    if (!finalBarcode && !finalBookId && !bookSearch.trim()) {
      setError('Vui lòng chọn hoặc nhập tên đầu sách cần mượn.');
      return;
    }

    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const response = await fetch(`${API_BASE_URL}/api/v1/circulation/checkout`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          readerKey: finalReaderKey,
          barcode: finalBarcode || bookSearch.trim(),
          bookId: finalBookId,
        }),
      });
      const result = await parseApiResponse<ApiResult<unknown>>(response);
      if (!response.ok || !result?.success) {
        throw new Error(result?.error || 'Không thể hoàn tất mượn sách.');
      }
      const msg = result.meta?.message || 'Đã lập phiếu mượn thành công.';
      setMessage(msg);
      showToast({ type: 'success', title: 'Mượn sách thành công', message: msg });
      setReaderOption(null);
      setReaderSearch('');
      setBookOption(null);
      setBookSearch('');
    } catch (caught) {
      const msg = errorMessage(caught, 'Không thể hoàn tất mượn sách.');
      setError(msg);
      showToast({ type: 'error', title: 'Không thể mượn sách', message: msg });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="circ-page circ-page--direct-checkout">
      <LibrarianBackButton label="Quay lại danh sách" to="/librarian/circulation/loans" />
      <nav className="circ-crumb" aria-label="Breadcrumb">
        <Link to="/librarian/circulation/loans">Mượn sách</Link>
        <span>/</span>
        <strong>Mượn tại quầy</strong>
      </nav>
      <header className="circ-direct-heading">
        <div>
          <h1>Mượn sách tại quầy</h1>
          <p>Lập phiếu mượn trực tiếp sau khi xác minh độc giả và bản sao sách.</p>
        </div>
      </header>
      {message && (
        <div className="circ-banner is-ok">
          <p>{message}</p>
          <div style={{ display: 'flex', gap: '8px', marginTop: '6px' }}>
            <button type="button" className="circ-btn" onClick={() => setMessage(null)}>Tiếp tục mượn sách</button>
            <button type="button" className="circ-btn circ-btn--primary" onClick={() => navigate('/librarian/circulation/loans')}>Xem danh sách mượn</button>
          </div>
        </div>
      )}
      {error && <p className="circ-banner is-err">{error}</p>}
      <form className="circ-card circ-direct-form" onSubmit={(event) => void submit(event)}>
        <ReservationAutocomplete
          label="Mã thẻ hoặc thông tin độc giả"
          placeholder="Nhập mã thẻ, email, họ tên hoặc MSSV (ví dụ SE1...)"
          endpoint="reader"
          value={readerSearch}
          selected={readerOption}
          onChange={setReaderSearch}
          onSelect={(opt) => {
            setReaderOption(opt);
            setReaderSearch(opt.label);
          }}
          onClear={() => {
            setReaderOption(null);
            setReaderSearch('');
          }}
        />

        <ReservationAutocomplete
          label="Tên đầu sách"
          placeholder="Nhập tên đầu sách, mã sách hoặc quét mã vạch bản sao..."
          endpoint="book"
          value={bookSearch}
          selected={bookOption}
          onChange={setBookSearch}
          onSelect={(opt) => {
            setBookOption(opt);
            setBookSearch(opt.label);
          }}
          onClear={() => {
            setBookOption(null);
            setBookSearch('');
          }}
        />

        <p className="circ-checkout-hint">
          {borrowDays && borrowDays > 0
            ? `Thời hạn mượn theo chính sách Admin: ${borrowDays} ngày. Hệ thống tự tính ngày đến hạn khi xác nhận.`
            : 'Thời hạn mượn và ngày đến hạn do Backend lấy từ chính sách Admin. Thủ thư không nhập số ngày riêng.'}
        </p>
        <button
          type="submit"
          className="circ-btn circ-btn--primary"
          disabled={busy || (!readerOption && !readerSearch.trim()) || (!bookOption && !bookSearch.trim())}
        >
          {busy ? <LoaderCircle className="spin" size={14} /> : null}
          {busy ? 'Đang xử lý...' : 'Xác nhận mượn sách'}
        </button>
      </form>
    </section>
  );
}

function ReturnView() {
  const headers = useCirculationAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { showToast } = useToast();
  const [stats, setStats] = useState<CirculationStats | null>(null);
  const [activity, setActivity] = useState<CirculationActivity[]>([]);
  const [activityPage, setActivityPage] = useState(1);
  const activityPageSize = 10;
  const [selectedReader, setSelectedReader] = useState<ReservationOption | null>(null);
  const [readerSearch, setReaderSearch] = useState('');
  const [activeLoans, setActiveLoans] = useState<CirculationLoan[]>([]);
  const [loadingLoans, setLoadingLoans] = useState(false);
  const [loansError, setLoansError] = useState<string | null>(null);
  const [conditions, setConditions] = useState<Record<string, string>>({});
  const [returningBarcode, setReturningBarcode] = useState<string | null>(null);
  const [returnMode, setReturnMode] = useState<'reader' | 'barcode' | 'activity'>(params.get('barcode') || params.get('mode') === 'barcode' ? 'barcode' : 'reader');
  const [manualBarcode, setManualBarcode] = useState(params.get('barcode') ?? '');
  const [manualCondition, setManualCondition] = useState('Good');
  const [manualPaidNow, setManualPaidNow] = useState(false);
  const [paidNowState, setPaidNowState] = useState<Record<string, boolean>>({});
  const [returnNotes, setReturnNotes] = useState<Record<string, string>>({});
  const [manualNotes, setManualNotes] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [statsRes, activityRes] = await Promise.all([
        fetch(`${API_BASE_URL}/api/v1/circulation/stats`, { headers }),
        fetch(`${API_BASE_URL}/api/v1/circulation/activity`, { headers }),
      ]);
      const statsJson = await parseApiResponse<ApiResult<CirculationStats>>(statsRes);
      const activityJson = await parseApiResponse<ApiResult<CirculationActivity[]>>(activityRes);
      if (!statsRes.ok || !statsJson?.success) throw new Error(statsJson?.error || 'Không tải được thống kê.');
      if (!activityRes.ok || !activityJson?.success) throw new Error(activityJson?.error || 'Không tải được giao dịch.');
      setStats(statsJson?.data ?? null);
      setActivity(activityJson?.data ?? []);
      setError(null);
    } catch (err) {
      const message = errorMessage(err, 'Không tải được dữ liệu trả sách.');
      setError(message);
      showToast({ type: 'error', title: 'Không tải được dữ liệu trả sách', message });
    } finally {
      setLoading(false);
    }
  }, [headers, showToast]);

  const fetchReaderLoans = useCallback(async (readerId: string) => {
    setLoadingLoans(true);
    setLoansError(null);
    try {
      const res = await fetch(`${API_BASE_URL}/api/v1/circulation/reader-active-loans?readerKey=${encodeURIComponent(readerId)}`, { headers });
      const json = await parseApiResponse<ApiResult<CirculationLoan[]>>(res);
      if (!res.ok || !json?.success) throw new Error(json?.error || 'Không tải được danh sách sách đang mượn.');
      setActiveLoans(json.data || []);
    } catch (err) {
      setLoansError(errorMessage(err, 'Không tải được danh sách sách đang mượn.'));
    } finally {
      setLoadingLoans(false);
    }
  }, [headers]);

  useEffect(() => { void Promise.resolve().then(load); }, [load]);

  const handleReaderSelect = (reader: ReservationOption) => {
    setSelectedReader(reader);
    setActiveLoans([]);
    setConditions({});
    setReturnNotes({});
    setPaidNowState({});
    setLoansError(null);
    void fetchReaderLoans(reader.id);
  };

  const handleReaderClear = () => {
    setSelectedReader(null);
    setActiveLoans([]);
    setConditions({});
    setReturnNotes({});
    setPaidNowState({});
    setLoansError(null);
  };

  const returnBook = async (barcode: string, condition: string, notes: string, loanId?: string, paidNow = false) => {
    if (RETURN_INCIDENT_CONDITIONS.includes(condition) && !notes.trim()) {
      showToast({ type: 'error', title: 'Thiếu mô tả tình trạng', message: 'Ghi rõ hư hỏng hoặc lý do thất lạc trước khi nhận trả.' });
      return;
    }
    setBusy(true);
    setReturningBarcode(barcode);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch(`${API_BASE_URL}/api/v1/circulation/return`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ barcode, condition, notes: notes.trim(), loanId, paidNow: paidNow && !RETURN_INCIDENT_CONDITIONS.includes(condition) }),
      });
      const json = await parseApiResponse<ApiResult<ReturnResult>>(res);
      if (!res.ok || !json?.success) throw new Error(json?.error || 'Thao tác trả sách thất bại.');
      const msg = json.meta?.message || 'Đã ghi nhận trả sách thành công.';
      if (condition !== 'Good' && json.data?.incidentId) {
        showToast({ type: 'success', title: 'Đã ghi nhận tình trạng sách', message: 'Đang mở hồ sơ sự cố để thủ thư xác minh.' });
        navigate(`/librarian/circulation/incidents/${json.data.incidentId}`);
        return;
      }
      setMessage(msg);
      showToast({ type: 'success', title: 'Trả sách thành công', message: msg });
      await load();
      if (selectedReader) {
        await fetchReaderLoans(selectedReader.id);
      }
      setManualBarcode(''); setManualNotes(''); setManualPaidNow(false);
    } catch (err) {
      const msg = errorMessage(err, 'Thao tác trả sách thất bại.');
      setError(msg);
      showToast({ type: 'error', title: 'Thao tác thất bại', message: msg });
    } finally {
      setBusy(false);
      setReturningBarcode(null);
    }
  };

  return (
    <section className="circ-page">
      <Chrome tab="return" stats={stats} loading={loading} />
      <div className="circ-toolbar-end">
        <span />
        <button type="button" className="circ-btn" disabled={loading || busy} onClick={() => void load()}>
          {loading ? <LoaderCircle className="spin" size={14} /> : <RefreshCw size={14} />}
          {loading ? 'Đang tải...' : 'Làm mới'}
        </button>
      </div>
      {message && <p className="circ-banner is-ok">{message}</p>}
      {error && <p className="circ-banner is-err">{error}</p>}

      <WorkflowTabs
        label="Nội dung trả sách"
        value={returnMode}
        onChange={(value) => setReturnMode(value as 'reader' | 'barcode' | 'activity')}
        tabs={[
          { value: 'reader', label: 'Trả theo độc giả' },
          { value: 'barcode', label: 'Trả nhanh theo mã vạch' },
          { value: 'activity', label: 'Giao dịch gần đây', count: activity.length },
        ]}
      />

      {returnMode === 'activity' ? (
      <section className="circ-card" id="circ-panel-activity" role="tabpanel" aria-labelledby="circ-tab-activity" tabIndex={0}>
        <h2>Giao dịch gần đây</h2>
        {loading ? (
          <p className="circ-empty"><LoaderCircle className="spin" size={16} /> Đang tải giao dịch...</p>
        ) : !activity.length ? <p className="circ-empty">Chưa có giao dịch gần đây.</p> : (
          <div className="circ-table-wrap">
            <table className="circ-table">
              <thead><tr><th>Thời gian</th><th>Loại</th><th>Mã vạch</th><th>Độc giả</th></tr></thead>
              <tbody>
                {paginateItems(activity, activityPage, activityPageSize).map((item) => (
                  <tr key={item.id}>
                    <td>{formatDateTime(item.at)}</td>
                    <td><span className={`circ-badge is-${item.kind.toLowerCase()}`}>{item.kind === 'Returned' ? 'Trả' : 'Mượn'}</span></td>
                    <td>{item.barcode}</td>
                    <td>{item.readerName}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <TablePagination page={activityPage} pageSize={activityPageSize} totalItems={activity.length} onPageChange={setActivityPage} label="giao dịch" />
          </div>
        )}
      </section>
      ) : <div className="circ-card circ-return-panel" id={`circ-panel-${returnMode}`} role="tabpanel" aria-labelledby={`circ-tab-${returnMode}`} tabIndex={0}>
        <div className="circ-return-section-header">
          <div>
            <h2>Trả sách</h2>
            <p>Ghi nhận trả sách và kiểm tra tình trạng bản sao, đối chiếu tính toán phí phạt quá hạn hoặc bồi thường.</p>
          </div>
        </div>

        {returnMode === 'reader' ? (
          <>
            {/* Chọn độc giả; tình trạng được xác nhận riêng cho từng cuốn sách bên dưới. */}
            <div className="circ-return-reader-grid circ-return-reader-grid--reader">
              <div className="circ-return-reader-search">
                <ReservationAutocomplete
                  label="Nhập tên độc giả, mã thẻ hoặc MSSV"
                  placeholder="Tìm theo họ tên, mã sinh viên (ví dụ SE1...), email..."
                  endpoint="reader"
                  value={readerSearch}
                  selected={selectedReader}
                  onChange={setReaderSearch}
                  onSelect={(opt) => {
                    handleReaderSelect(opt);
                    setReaderSearch(opt.label);
                  }}
                  onClear={() => {
                    handleReaderClear();
                    setReaderSearch('');
                  }}
                />
              </div>

            </div>

            {/* Khối quy tắc tính phạt */}
            <div className="circ-return-policy-box">
              <div className="circ-policy-item">
                <strong>Quy định phạt quá hạn:</strong>
                <span>Trễ hạn tính phạt {stats?.suggestedFinePerDay ? `${formatMoney(stats.suggestedFinePerDay)}/ngày` : 'theo chính sách thư viện'}.</span>
              </div>
              <div className="circ-policy-item">
                <strong>Sự cố Hư hỏng & Thất lạc:</strong>
                <span>Sách hư hỏng hoặc mất sẽ tự động lập hồ sơ chuyển qua mục <strong>Quá hạn & Sự cố</strong> để xác nhận bồi thường.</span>
              </div>
            </div>

            {/* Danh sách sách độc giả đang mượn */}
            {selectedReader && (
              <div className="circ-reader-loans-panel">
                <div className="circ-reader-loans-header">
                  <h3>
                    <BookOpen size={16} />
                    Sách đang mượn ({activeLoans.length})
                  </h3>
                  <span>Độc giả: <strong>{selectedReader.label}</strong> {selectedReader.detail && `· ${selectedReader.detail}`}</span>
                </div>

                {loadingLoans ? (
                  <p className="circ-empty"><LoaderCircle className="spin" size={16} /> Đang kiểm tra sách độc giả đang mượn...</p>
                ) : loansError ? (
                  <p className="circ-banner is-err">{loansError}</p>
                ) : activeLoans.length === 0 ? (
                  <div className="circ-no-loans-box">
                    <Check size={18} />
                    <div>
                      <strong>Độc giả hiện không có sách nào đang mượn.</strong>
                      <p>Tất cả sách trước đó đã được hoàn trả đầy đủ vào thư viện.</p>
                    </div>
                  </div>
                ) : (
                  <div className="circ-active-loans-grid">
                    {activeLoans.map((loan) => {
                      const cond = conditions[loan.id] || 'Good';
                      const isProcessing = busy && returningBarcode === loan.barcode;
                      return (
                        <article className="circ-active-loan-card" key={loan.id}>
                          <div className="circ-loan-card-info">
                            <h4>{loan.bookTitle}</h4>
                            <div className="circ-loan-card-meta">
                              <span>Mã vạch: <strong>{loan.barcode}</strong></span>
                              <span>Mượn: {formatDate(loan.borrowDate)}</span>
                              <span>Hạn trả: <strong>{formatDateTime(loan.dueDate)}</strong></span>
                            </div>
                            <div className="circ-loan-card-status">
                              <span className={`circ-badge is-${loan.status.toLowerCase()}`}>
                                {loan.status === 'Overdue' ? `Quá hạn ${loan.overdueDays} ngày` : 'Đang mượn'}
                              </span>
                              {loan.overdueDays > 0 && loan.createdFineAmount ? (
                                <span className="circ-fine-tag">Phí quá hạn: {formatMoney(loan.createdFineAmount)}</span>
                              ) : null}
                            </div>
                          </div>

                          <div className="circ-loan-card-action">
                            <label className="circ-condition-select">
                              <span>Tình trạng khi trả:</span>
                              <select
                                value={cond}
                                disabled={busy}
                                onChange={(e) => setConditions((prev) => ({ ...prev, [loan.id]: e.target.value }))}
                              >
                                <option value="Good">Bình thường (đạt tiêu chuẩn)</option>
                                <option value="Light">Hư hỏng nhẹ</option>
                                <option value="Severe">Hư hỏng nặng</option>
                                <option value="Lost">Thất lạc (mất sách)</option>
                              </select>
                            </label>
                            <label className="circ-field">Mô tả tình trạng / ghi chú<textarea rows={2} maxLength={2000} disabled={busy} value={returnNotes[loan.id] || ''} onChange={event => setReturnNotes(previous => ({ ...previous, [loan.id]: event.target.value }))} placeholder={RETURN_INCIDENT_CONDITIONS.includes(cond) ? 'Bắt buộc: mô tả hư hỏng hoặc lý do thất lạc' : 'Ghi chú nhận trả (nếu có)'} /></label>
                            <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.825rem', color: '#4b5563', cursor: 'pointer' }}>
                              <input
                                type="checkbox"
                                disabled={busy || RETURN_INCIDENT_CONDITIONS.includes(cond)}
                                checked={!RETURN_INCIDENT_CONDITIONS.includes(cond) && (paidNowState[loan.id] ?? false)}
                                onChange={(e) => setPaidNowState(prev => ({ ...prev, [loan.id]: e.target.checked }))}
                              />
                              <span>Tôi đã nhận tiền mặt cho phí quá hạn (không gồm bồi thường)</span>
                            </label>
                            <button
                              type="button"
                              className="circ-btn circ-btn--primary"
                              disabled={busy}
                              onClick={() => void returnBook(loan.barcode, cond, returnNotes[loan.id] || '', loan.id, paidNowState[loan.id] ?? false)}
                            >
                              {isProcessing ? <LoaderCircle className="spin" size={14} /> : <RotateCcw size={14} />}
                              {isProcessing ? 'Đang ghi nhận...' : 'Ghi nhận trả sách'}
                            </button>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </>
        ) : (
          /* Trả nhanh theo mã vạch bản sao */
          <form
            className="circ-barcode-return-form"
            onSubmit={(e) => {
              e.preventDefault();
              if (manualBarcode.trim()) void returnBook(manualBarcode.trim(), manualCondition, manualNotes, undefined, manualPaidNow);
            }}
          >
            <div className="circ-return-reader-grid">
              <label className="circ-field">
                <span>Mã vạch sách cần trả</span>
                <input
                  value={manualBarcode}
                  onChange={(e) => setManualBarcode(e.target.value)}
                  placeholder="Quét hoặc nhập mã bản sao (ví dụ py01-01)"
                  autoFocus
                />
              </label>
              <label className="circ-field circ-return-condition-field">
                <span>Tình trạng khi trả</span>
                <select value={manualCondition} onChange={(e) => setManualCondition(e.target.value)}>
                  <option value="Good">Bình thường (đạt tiêu chuẩn)</option>
                  <option value="Light">Hư hỏng nhẹ</option>
                  <option value="Severe">Hư hỏng nặng</option>
                  <option value="Lost">Thất lạc (mất sách)</option>
                </select>
              </label></div>

            <div className="circ-return-policy-box">
              <div className="circ-policy-item">
                <strong>Quy định phạt quá hạn:</strong>
                <span>Trễ hạn tính phạt {stats?.suggestedFinePerDay ? `${formatMoney(stats.suggestedFinePerDay)}/ngày` : 'theo chính sách thư viện'}.</span>
              </div>
              <div className="circ-policy-item">
                <strong>Sự cố Hư hỏng & Thất lạc:</strong>
                <span>Sách hư hỏng hoặc mất sẽ tự động lập hồ sơ chuyển qua mục <strong>Quá hạn & Sự cố</strong> để xác nhận bồi thường.</span>
              </div>
            </div>

            <label className="circ-field">Mô tả tình trạng / ghi chú<textarea rows={3} maxLength={2000} value={manualNotes} onChange={event => setManualNotes(event.target.value)} placeholder="Bắt buộc khi báo hỏng hoặc thất lạc" /></label>
            <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.875rem', color: '#4b5563', cursor: 'pointer', marginBottom: '1rem' }}>
              <input
                type="checkbox"
                disabled={busy || RETURN_INCIDENT_CONDITIONS.includes(manualCondition)}
                checked={!RETURN_INCIDENT_CONDITIONS.includes(manualCondition) && manualPaidNow}
                onChange={(e) => setManualPaidNow(e.target.checked)}
              />
              <span>Tôi đã nhận tiền mặt cho phí quá hạn (không gồm bồi thường)</span>
            </label>
            <div className="circ-return-actions-row">
              <button
                type="submit"
                className="circ-btn circ-btn--primary"
                disabled={busy || !manualBarcode.trim()}
              >
                {busy ? <LoaderCircle className="spin" size={14} /> : <RotateCcw size={14} />}
                {busy ? 'Đang ghi nhận...' : 'Ghi nhận trả sách'}
              </button>
            </div>
          </form>
        )}
      </div>}
    </section>
  );
}

function ReservationsView() {
  const headers = useCirculationAuth();
  const { showToast } = useToast();
  const [stats, setStats] = useState<CirculationStats | null>(null);
  const [reservations, setReservations] = useState<CirculationReservation[]>([]);
  const [readerSearch, setReaderSearch] = useState('');
  const [readerOption, setReaderOption] = useState<ReservationOption | null>(null);
  const [bookSearch, setBookSearch] = useState('');
  const [cartBooks, setCartBooks] = useState<ReservationOption[]>([]);
  const [reservationSearch, setReservationSearch] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [reservationView, setReservationView] = useState<'create' | 'queue'>('create');
  const [cancelling, setCancelling] = useState<CirculationReservation | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [qrReservation, setQrReservation] = useState<CirculationReservation | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [statsRes, reservationRes] = await Promise.all([
        fetch(`${API_BASE_URL}/api/v1/circulation/stats`, { headers }),
        fetch(`${API_BASE_URL}/api/v1/circulation/reservations`, { headers }),
      ]);
      const [statsJson, reservationJson] = await Promise.all([
        parseApiResponse<ApiResult<CirculationStats>>(statsRes),
        parseApiResponse<ApiResult<CirculationReservation[]>>(reservationRes),
      ]);
      if (!statsRes.ok || !statsJson?.success) throw new Error(statsJson?.error || 'Không tải được thống kê.');
      if (!reservationRes.ok || !reservationJson?.success) throw new Error(reservationJson?.error || 'Không tải được đặt chỗ.');
      setStats(statsJson.data ?? null);
      setReservations(reservationJson.data ?? []);
      setError(null);
    } catch (caught) {
      const message = errorMessage(caught, 'Không tải được dữ liệu đặt chỗ.');
      setError(message);
      showToast({ type: 'error', title: 'Không tải được dữ liệu đặt chỗ', message });
    } finally {
      setLoading(false);
    }
  }, [headers, showToast]);

  useEffect(() => { void Promise.resolve().then(load); }, [load]);

  const filteredReservations = reservations.filter((item) => {
    const query = reservationSearch.trim().toLocaleLowerCase();
    return !query
      || item.readerName.toLocaleLowerCase().includes(query)
      || item.bookTitle.toLocaleLowerCase().includes(query)
      || (item.studentId?.toLocaleLowerCase().includes(query) ?? false)
      || (item.bookCode?.toLocaleLowerCase().includes(query) ?? false);
  });

  const clearCreateForm = useCallback(() => {
    setReaderOption(null);
    setReaderSearch('');
    setBookSearch('');
    setCartBooks([]);
  }, []);

  const addBookToCart = useCallback((book: ReservationOption, readerSelected = true) => {
    if (!readerSelected) {
      const message = 'Chọn độc giả trước khi thêm sách.';
      setError(message);
      showToast({ type: 'error', title: 'Thiếu độc giả', message });
      return false;
    }
    const blockReason = canAddBookToCart(book);
    if (blockReason) {
      setError(blockReason);
      showToast({ type: 'error', title: 'Không thêm được sách', message: blockReason });
      return false;
    }
    if (cartBooks.some((item) => item.id === book.id)) {
      const message = 'Sách này đã có trong danh sách đặt trước.';
      setError(message);
      showToast({ type: 'error', title: 'Trùng sách', message });
      return false;
    }
    setCartBooks((current) => [...current, book]);
    setBookSearch('');
    setError(null);
    return true;
  }, [cartBooks, showToast]);

  const post = async (url: string, body?: object, options?: { reload?: boolean; toast?: boolean }) => {
    const reload = options?.reload !== false;
    const toast = options?.toast !== false;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const response = await fetch(`${API_BASE_URL}${url}`, {
        method: 'POST',
        headers,
        body: body ? JSON.stringify(body) : undefined,
      });
      const result = await parseApiResponse<ApiResult<unknown>>(response);
      if (!response.ok || !result?.success) throw new Error(result?.error || 'Thao tác thất bại.');
      const successMessage = result.meta?.message || 'Đã cập nhật.';
      setMessage(successMessage);
      if (toast) showToast({ type: 'success', title: 'Cập nhật thành công', message: successMessage });
      if (reload) await load();
      return true;
    } catch (caught) {
      const message = errorMessage(caught, 'Thao tác thất bại.');
      setError(message);
      if (toast) showToast({ type: 'error', title: 'Thao tác thất bại', message });
      return false;
    } finally {
      setBusy(false);
    }
  };

  const createReservations = async () => {
    if (!readerOption || !cartBooks.length) {
      setError('Chọn độc giả và thêm ít nhất một sách trước khi tạo đặt chỗ.');
      return;
    }
    setBusy(true);
    setError(null);
    setMessage(null);
    const createdTitles: string[] = [];
    const failed: string[] = [];
    try {
      for (const book of cartBooks) {
        const response = await fetch(`${API_BASE_URL}/api/v1/circulation/reservations/by-book`, {
          method: 'POST',
          headers,
          body: JSON.stringify({ readerId: readerOption.id, bookId: book.id }),
        });
        const result = await parseApiResponse<ApiResult<unknown>>(response);
        if (!response.ok || !result?.success) {
          failed.push(`${book.label}: ${result?.error || 'Thất bại'}`);
          continue;
        }
        createdTitles.push(book.label);
      }
      if (!createdTitles.length) {
        throw new Error(failed[0] || 'Không tạo được đặt chỗ nào.');
      }
      const successMessage = failed.length
        ? `Đã tạo ${createdTitles.length}/${cartBooks.length} đặt chỗ. Một số sách lỗi: ${failed.join('; ')}`
        : `Đã tạo ${createdTitles.length} đặt chỗ cho ${readerOption.label}.`;
      setMessage(successMessage);
      showToast({
        type: failed.length ? 'error' : 'success',
        title: failed.length ? 'Tạo một phần thành công' : 'Tạo đặt chỗ thành công',
        message: successMessage,
      });
      clearCreateForm();
      await load();
      if (!failed.length) setReservationView('queue');
    } catch (caught) {
      const message = errorMessage(caught, 'Không tạo được đặt chỗ.');
      setError(message);
      showToast({ type: 'error', title: 'Thao tác thất bại', message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="circ-page circ-page--reservations">
      <Chrome tab="reservations" stats={stats} loading={loading} />
      {message && <p className="circ-banner is-ok">{message}</p>}
      {error && <p className="circ-banner is-err">{error}</p>}
      <WorkflowTabs
        label="Nội dung đặt chỗ"
        value={reservationView}
        onChange={(value) => setReservationView(value as 'create' | 'queue')}
        tabs={[
          { value: 'create', label: 'Tạo đặt chỗ' },
          { value: 'queue', label: 'Danh sách đặt chỗ', count: reservations.length },
        ]}
      />
      {reservationView === 'create' ? (
      <section className="circ-card circ-reservation-create" id="circ-panel-create" role="tabpanel" aria-labelledby="circ-tab-create" tabIndex={0}>
        <div className="circ-reservation-intro">
          <span className="circ-reservation-intro__icon"><Bookmark size={21} /></span>
          <div>
            <span className="circ-reservation-eyebrow">QUẦY NHANH</span>
            <h2>Tạo đặt chỗ tại quầy</h2>
            <p>Chọn độc giả, thêm một hoặc nhiều đầu sách đang hết, rồi tạo đặt trước trong một lần.</p>
          </div>
        </div>
        <div className="circ-reservation-batch">
          <div className="circ-reservation-form circ-reservation-form--batch">
            <ReservationAutocomplete
              label="Độc giả"
              value={readerSearch}
              selected={readerOption}
              placeholder="Nhập tên hoặc mã sinh viên"
              endpoint="reader"
              onChange={(value) => {
                setReaderSearch(value);
                setError(null);
              }}
              onSelect={(option) => {
                setReaderOption(option);
                setReaderSearch('');
                setCartBooks([]);
                setError(null);
              }}
              onClear={() => {
                setReaderOption(null);
                setCartBooks([]);
              }}
            />
            <div className="circ-reservation-batch-book">
              <ReservationAutocomplete
                label="Thêm sách"
                value={bookSearch}
                selected={null}
                placeholder={readerOption ? 'Nhập tên sách hoặc mã đầu sách' : 'Chọn độc giả trước'}
                endpoint="book"
                onChange={(value) => {
                  setBookSearch(value);
                  setError(null);
                }}
                onSelect={(option) => {
                  addBookToCart(option, Boolean(readerOption));
                }}
                onClear={() => setBookSearch('')}
              />
              {!readerOption && <p className="circ-hint">Chọn độc giả trước khi thêm sách.</p>}
            </div>
          </div>

          <div className="circ-reservation-cart">
            <div className="circ-reservation-cart__head">
              <strong>Sách sẽ đặt trước</strong>
              <span>
                {readerOption
                  ? `${readerOption.label}${readerOption.studentId ? ` · ${readerOption.studentId}` : ''}`
                  : 'Chưa chọn độc giả'}
              </span>
            </div>
            {!cartBooks.length ? (
              <p className="circ-empty circ-reservation-cart__empty">Chưa có sách</p>
            ) : (
              <ul className="circ-reservation-cart__list">
                {cartBooks.map((book) => (
                  <li key={book.id}>
                    <div>
                      <strong>{book.label}</strong>
                      <small>{[book.code, book.detail].filter(Boolean).join(' · ')}</small>
                    </div>
                    <button
                      type="button"
                      className="circ-btn circ-reserve-cancel"
                      disabled={busy}
                      onClick={() => setCartBooks((current) => current.filter((item) => item.id !== book.id))}
                    >
                      Xóa
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="circ-reservation-submit">
            <p className="circ-hint">Có thể đặt nhiều sách cho một độc giả. Online và quầy dùng chung hàng chờ.</p>
            <div className="circ-reservation-submit__actions">
              <button type="button" className="circ-btn" disabled={busy || (!readerOption && !cartBooks.length)} onClick={clearCreateForm}>
                Làm mới
              </button>
              <button
                type="button"
                className="circ-btn circ-btn--primary"
                disabled={busy || !readerOption || !cartBooks.length}
                onClick={() => void createReservations()}
              >
                {busy ? <LoaderCircle className="spin" size={16} /> : <Bookmark size={16} />}
                {busy
                  ? 'Đang tạo...'
                  : cartBooks.length > 1
                    ? `Tạo đặt chỗ (${cartBooks.length})`
                    : 'Tạo đặt chỗ'}
              </button>
            </div>
          </div>
        </div>
      </section>
      ) : (
      <section className="circ-card circ-reservation-queue" id="circ-panel-queue" role="tabpanel" aria-labelledby="circ-tab-queue" tabIndex={0}>
        <div className="circ-card-head">
          <div>
            <h2>Duyệt đặt trước</h2>
            <p>Mỗi dòng gồm độc giả và sách đặt trước (online hoặc tại quầy). Duyệt mời khi đã có bản trên kệ.</p>
          </div>
          <button type="button" className="circ-btn" disabled={loading || busy} onClick={() => void load()}>
            {loading ? <LoaderCircle className="spin" size={14} /> : <RefreshCw size={14} />}
            {loading ? 'Đang tải...' : 'Làm mới'}
          </button>
        </div>
        <div className="circ-reservation-toolbar">
          <label className="circ-reservation-search">
            <Search size={17} aria-hidden="true" />
            <input
              value={reservationSearch}
              onChange={(event) => setReservationSearch(event.target.value)}
              placeholder="Tìm theo độc giả, MSSV hoặc đầu sách..."
              aria-label="Tìm đặt chỗ theo độc giả hoặc đầu sách"
            />
          </label>
          <span>
            {filteredReservations.filter((item) => item.canInvite).length} chờ duyệt mời · {filteredReservations.length} / {reservations.length} yêu cầu
          </span>
        </div>
        {loading ? (
          <p className="circ-empty"><LoaderCircle className="spin" size={16} /> Đang tải đặt chỗ...</p>
        ) : !reservations.length ? (
          <p className="circ-empty">Không có đặt chỗ đang mở.</p>
        ) : !filteredReservations.length ? (
          <p className="circ-empty">Không có đặt chỗ nào khớp với từ khóa tìm kiếm.</p>
        ) : (
          <div className="circ-reservation-list">
            <div className="circ-reserve-list-head" aria-hidden="true">
              <span>Độc giả</span>
              <span>Sách đặt trước</span>
              <span>Trạng thái</span>
              <span>Mã QR</span>
              <span>Duyệt</span>
              <span>Hủy</span>
            </div>
            {filteredReservations.map((item) => {
              const pending = item.status.toLowerCase() === 'pending';
              const inviteBlockedReason = !item.canInvite
                ? (typeof item.availableCopies === 'number' && item.availableCopies <= 0
                  ? 'Chưa có bản trên kệ trống. Hãy trả sách và đưa lên kệ trước khi duyệt mời.'
                  : 'Chỉ duyệt mời được người đứng đầu hàng chờ (#1) của đầu sách này.')
                : undefined;
              return (
              <article className={`circ-reserve-row${item.canInvite ? ' is-invite' : ''}`} key={item.id}>
                <div className="circ-reserve-col circ-reserve-col--reader">
                  <span className="circ-reserve-col__label">Độc giả</span>
                  <div className="circ-reserve-col__body">
                    <span className="circ-reservation-pair__avatar" aria-hidden="true">{initials(item.readerName)}</span>
                    <div>
                      <strong>{item.readerName}</strong>
                      <span>
                        {[item.studentId, item.readerType || 'Độc giả'].filter(Boolean).join(' · ')}
                        {item.hasUnpaidFines ? ' · còn phí' : ''}
                        {item.hasOverdueLoans ? ' · quá hạn' : ''}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="circ-reserve-col circ-reserve-col--book">
                  <span className="circ-reserve-col__label">Sách đặt trước</span>
                  <div className="circ-reserve-col__body">
                    <span className="circ-reservation-pair__cover is-empty" aria-hidden="true"><BookOpen size={18} /></span>
                    <div>
                      <strong>{item.bookTitle}</strong>
                      <span>
                        {[
                          item.bookCode,
                          typeof item.availableCopies === 'number'
                            ? (item.availableCopies > 0 ? `Kệ trống: ${item.availableCopies}` : 'Chưa có trên kệ')
                            : null,
                        ].filter(Boolean).join(' · ')}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="circ-reserve-col circ-reserve-col--status">
                  <span className="circ-reserve-col__label">Trạng thái</span>
                  <span className={`circ-badge is-${item.status.toLowerCase()}`}>
                    {reservationLabel(item.status)}
                    {item.queuePosition ? ` · #${item.queuePosition}` : ''}
                  </span>
                  <small className="circ-reserve-expiry">
                    Đặt lúc: {formatDateTime(item.reservedAt)}
                    {item.expiresAt ? ` · Hết hạn giữ: ${formatDateTime(item.expiresAt)}` : ''}
                  </small>
                </div>

                <div className="circ-reserve-col circ-reserve-col--qr">
                  <span className="circ-reserve-col__label">Mã QR</span>
                  {pending && item.canInvite ? (
                    <button
                      type="button"
                      className="circ-btn circ-reserve-qr-btn"
                      disabled={busy}
                      onClick={() => setQrReservation(item)}
                    >
                      <QrCode size={16} />
                      Hiện QR
                    </button>
                  ) : (
                    <span className="circ-reserve-qr-empty">Chưa sẵn sàng</span>
                  )}
                </div>

                <div className="circ-reserve-col circ-reserve-col--invite">
                  <span className="circ-reserve-col__label">Duyệt</span>
                  {pending ? (
                    <button
                      type="button"
                      className="circ-btn circ-btn--primary"
                      disabled={busy || !item.canInvite}
                      title={inviteBlockedReason}
                      onClick={() => void post(`/api/v1/circulation/reservations/${item.id}/invite`)}
                    >
                      Duyệt mời
                    </button>
                  ) : (
                    <span className="circ-reserve-qr-empty">—</span>
                  )}
                </div>

                <div className="circ-reserve-col circ-reserve-col--cancel">
                  <span className="circ-reserve-col__label">Hủy</span>
                  <button
                    type="button"
                    className="circ-btn circ-reserve-cancel"
                    disabled={busy}
                    onClick={() => {
                      setCancelling(item);
                      setCancelReason('');
                      setError(null);
                    }}
                  >
                    Hủy đặt
                  </button>
                </div>

                {pending && !item.canInvite && inviteBlockedReason && (
                  <small className="circ-reserve-invite-hint">{inviteBlockedReason}</small>
                )}
              </article>
              );
            })}
          </div>
        )}
      </section>
      )}
      <ReservationInviteQrDialog
        item={qrReservation}
        busy={busy}
        onClose={() => setQrReservation(null)}
        onInvite={(item) => {
          void post(`/api/v1/circulation/reservations/${item.id}/invite`).then((ok) => {
            if (ok) setQrReservation(null);
          });
        }}
      />
      {cancelling && (
        <div className="circ-modal">
          <section className="circ-card circ-loan-detail-modal" role="dialog" aria-modal="true" aria-labelledby="cancel-reservation-title">
            <h2 id="cancel-reservation-title">Hủy đặt trước</h2>
            <ReservationPairSummary
              reader={{
                name: cancelling.readerName,
                studentId: cancelling.studentId,
                readerType: cancelling.readerType,
              }}
              book={{
                title: cancelling.bookTitle,
                code: cancelling.bookCode,
                availableCopies: cancelling.availableCopies,
              }}
            />
            <label className="circ-field">Lý do hủy
              <textarea
                autoFocus
                maxLength={2000}
                rows={4}
                value={cancelReason}
                onChange={(event) => setCancelReason(event.target.value)}
                placeholder="Lý do này sẽ được gửi cho độc giả."
                disabled={busy}
              />
            </label>
            {error && <p role="alert" className="circ-alert">{error}</p>}
            <div className="circ-actions">
              <button
                type="button"
                className="circ-btn"
                disabled={busy}
                onClick={() => {
                  setCancelling(null);
                  setCancelReason('');
                }}
              >
                Quay lại
              </button>
              <button
                type="button"
                className="circ-btn circ-btn--primary"
                disabled={busy || !cancelReason.trim()}
                onClick={() => {
                  void post(`/api/v1/circulation/reservations/${cancelling.id}/cancel`, {
                    reason: cancelReason.trim(),
                  }).then((ok) => {
                    if (!ok) return;
                    setCancelling(null);
                    setCancelReason('');
                  });
                }}
              >
                {busy ? 'Đang hủy...' : 'Xác nhận hủy'}
              </button>
            </div>
          </section>
        </div>
      )}
    </section>
  );
}

function OverdueView() {
  const headers = useCirculationAuth();
  const { showToast } = useToast();
  const [stats, setStats] = useState<CirculationStats | null>(null);
  const [items, setItems] = useState<CirculationLoan[]>([]);
  const [incidents, setIncidents] = useState<CirculationIncident[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [overdueLoadFailed, setOverdueLoadFailed] = useState(false);
  const [incidentLoadFailed, setIncidentLoadFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [overdueStatus, setOverdueStatus] = useState('All');
  const [incidentStatus, setIncidentStatus] = useState('All');
  const [overdueDates, setOverdueDates] = useState<Date[]>([]);
  const [incidentDates, setIncidentDates] = useState<Date[]>([]);
  const [overdueView, setOverdueView] = useState<'overdue' | 'incidents'>('overdue');
  const [overduePage, setOverduePage] = useState(1);
  const [incidentsPage, setIncidentsPage] = useState(1);
  const overduePageSize = 10;

  const inDateRange = (value: string | null | undefined, dates: Date[]) => {
    if (!dates.length) return true;
    if (!value) return false;
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return false;
    const day = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
    const start = dates[0] ? new Date(dates[0].getFullYear(), dates[0].getMonth(), dates[0].getDate()).getTime() : -Infinity;
    const endDate = dates[1] ?? dates[0];
    const end = endDate ? new Date(endDate.getFullYear(), endDate.getMonth(), endDate.getDate()).getTime() : Infinity;
    return day >= start && day <= end;
  };
  const visibleOverdue = items.filter((loan) => {
    const statusMatch = overdueStatus === 'All'
      || (overdueStatus === 'Unrecorded' && !loan.hasFine && !loan.hasOpenFine)
      || (overdueStatus === 'Unpaid' && loan.hasOpenFine)
      || (overdueStatus === 'Paid' && loan.hasFine && !loan.hasOpenFine);
    return statusMatch && inDateRange(loan.dueDate, overdueDates);
  });
  const visibleIncidents = incidents.filter((item) =>
    (incidentStatus === 'All' || item.status === incidentStatus) && inDateRange(item.createdAt, incidentDates));
  const overduePageCount = Math.max(1, Math.ceil(visibleOverdue.length / overduePageSize));
  const incidentsPageCount = Math.max(1, Math.ceil(visibleIncidents.length / overduePageSize));

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [statsRes, overdueRes, incidentRes] = await Promise.all([
        fetch(`${API_BASE_URL}/api/v1/circulation/stats`, { headers }),
        fetch(`${API_BASE_URL}/api/v1/circulation/overdue`, { headers }),
        fetch(`${API_BASE_URL}/api/v1/circulation/incidents`, { headers }),
      ]);
      const statsJson = await parseApiResponse<ApiResult<CirculationStats>>(statsRes);
      const overdueJson = await parseApiResponse<ApiResult<CirculationLoan[]>>(overdueRes);
      const incidentJson = await parseApiResponse<ApiResult<CirculationIncident[]>>(incidentRes);
      const errors: string[] = [];
      if (statsRes.ok && statsJson?.success && statsJson.data) {
        setStats(statsJson.data ?? null);
      } else {
        setStats(null);
        errors.push(statsJson?.error || 'Không tải được chính sách phí.');
      }
      if (overdueRes.ok && overdueJson?.success && overdueJson.data) {
        setItems(overdueJson.data ?? []);
        setOverdueLoadFailed(false);
      } else {
        setOverdueLoadFailed(true);
        errors.push(overdueJson?.error || 'Không tải được sách quá hạn.');
      }
      if (incidentRes.ok && incidentJson?.success && incidentJson.data) {
        setIncidents(incidentJson.data ?? []);
        setIncidentLoadFailed(false);
      } else {
        setIncidentLoadFailed(true);
        errors.push(incidentJson?.error || 'Không tải được hồ sơ sự cố.');
      }
      const error = errors.length > 0 ? errors.join(' ') : null;
      setError(error);
      if (error) {
        showToast({ type: 'error', title: 'Dữ liệu quá hạn chưa đầy đủ', message: error });
      }
    } catch (err) {
      const message = errorMessage(err, 'Lỗi tải dữ liệu.');
      setOverdueLoadFailed(true);
      setIncidentLoadFailed(true);
      setError(message);
      showToast({ type: 'error', title: 'Không tải được dữ liệu quá hạn', message });
    } finally {
      setLoading(false);
    }
  }, [headers, showToast]);

  useEffect(() => { void Promise.resolve().then(load); }, [load]);

  return (
    <section className="circ-page circ-page--overdue">
      <Chrome tab="overdue" stats={stats} loading={loading} />
      <div className="circ-toolbar-end">
        <span />
        <button type="button" className="circ-btn" disabled={loading} onClick={() => void load()}>
          {loading ? <LoaderCircle className="spin" size={14} /> : <RefreshCw size={14} />}
          {loading ? 'Đang tải...' : 'Làm mới'}
        </button>
      </div>
      {error && <p className="circ-banner is-err">{error}</p>}
      <WorkflowTabs
        label="Nội dung quá hạn và sự cố"
        value={overdueView}
        onChange={(value) => setOverdueView(value as 'overdue' | 'incidents')}
        tabs={[
          { value: 'overdue', label: 'Sách quá hạn', count: items.length },
          { value: 'incidents', label: 'Hư hỏng và thất lạc', count: incidents.length },
        ]}
      />
      {overdueView === 'overdue' ? (
      <section className="circ-card" id="circ-panel-overdue" role="tabpanel" aria-labelledby="circ-tab-overdue" tabIndex={0}>
        <div className="circ-card-head"><div><h2>Sách quá hạn</h2><p>Phí đang hiển thị là tạm tính. Khi nhận trả mới chốt phí theo ngày trả thực tế.</p></div></div>
        <div className="circ-toolbar circ-overdue-filters">
          <select aria-label="Lọc trạng thái sách quá hạn" value={overdueStatus} onChange={(event) => setOverdueStatus(event.target.value)}>
            <option value="All">Tất cả trạng thái</option><option value="Unrecorded">Chưa ghi nhận phí</option><option value="Unpaid">Chưa thanh toán</option><option value="Paid">Đã thanh toán</option>
          </select>
          <AnimatedCalendar mode="range" value={overdueDates} onChange={setOverdueDates} placeholder="Lọc theo hạn trả" ariaLabel="Lọc sách quá hạn theo hạn trả" />
          {overdueDates.length > 0 && <button type="button" className="circ-btn" onClick={() => setOverdueDates([])}>Xóa ngày lọc</button>}
        </div>
        {loading ? (
          <p className="circ-empty"><LoaderCircle className="spin" size={16} /> Đang tải danh sách quá hạn...</p>
        ) : overdueLoadFailed ? (
          <p className="circ-error" role="alert">Không thể xác định danh sách quá hạn. Hãy bấm “Làm mới” để thử lại.</p>
        ) : !visibleOverdue.length ? <p className="circ-empty">Không có sách quá hạn phù hợp bộ lọc.</p> : (
          <div className="circ-table-wrap">
            <table className="circ-table">
              <thead>
                <tr>
                  <th>Độc giả</th><th>Sách</th><th>Hạn trả</th><th>Trễ</th><th>Phạt tạm tính</th><th>Thanh toán</th><th>Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {paginateItems(visibleOverdue, Math.min(overduePage, overduePageCount), overduePageSize).map((loan) => (
                  <tr key={loan.id}>
                    <td>{loan.readerName}</td>
                    <td>{loan.barcode} · {loan.bookTitle}</td>
                    <td>{formatDateTime(loan.dueDate)}</td>
                    <td><span className="circ-badge is-overdue">{loan.overdueDays} ngày</span></td>
                    <td>{loan.suggestedFine ? formatMoney(loan.suggestedFine) : 'Chưa có mức phạt trong chính sách'}</td>
                    <td>
                      {loan.hasOpenFine ? (
                        <span className="circ-badge is-pending">Chưa thanh toán</span>
                      ) : loan.hasFine ? (
                        <span className="circ-badge is-paid">Đã thanh toán</span>
                      ) : (
                        <span className="circ-badge is-borrowed">Chưa chốt · đang mượn</span>
                      )}
                    </td>
                    <td className="circ-actions">
                      <Link className="circ-btn circ-btn--primary" to={tabPath('return') + '?barcode=' + encodeURIComponent(loan.barcode)}>Xử lý trả sách</Link>
                      {(loan.hasOpenFine || loan.hasFine) && <Link className="circ-btn" to={tabPath('fines')}>Xem phí đã lập</Link>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <TablePagination page={overduePage} pageSize={overduePageSize} totalItems={visibleOverdue.length} onPageChange={setOverduePage} label="phiếu quá hạn" />
          </div>
        )}
      </section>
      ) : (
      <section className="circ-card" id="circ-panel-incidents" role="tabpanel" aria-labelledby="circ-tab-incidents" tabIndex={0}>
        <div className="circ-card-head"><div><h2>Hư hỏng & thất lạc</h2><p>Đối chiếu hồ sơ và xử lý bồi thường theo chính sách thư viện.</p></div></div>
        <div className="circ-toolbar circ-overdue-filters">
          <select aria-label="Lọc trạng thái hồ sơ sự cố" value={incidentStatus} onChange={(event) => setIncidentStatus(event.target.value)}>
            <option value="All">Tất cả trạng thái</option><option value="PendingReview">Chờ xác minh</option><option value="CompensationPending">Chờ thanh toán</option><option value="Resolved">Đã hoàn tất trách nhiệm bồi thường</option><option value="Rejected">Đã từ chối</option>
          </select>
          <AnimatedCalendar mode="range" value={incidentDates} onChange={setIncidentDates} placeholder="Lọc theo ngày tạo hồ sơ" ariaLabel="Lọc sự cố theo ngày tạo" />
          {incidentDates.length > 0 && <button type="button" className="circ-btn" onClick={() => setIncidentDates([])}>Xóa ngày lọc</button>}
        </div>
        {loading ? (
          <p className="circ-empty"><LoaderCircle className="spin" size={16} /> Đang tải hồ sơ sự cố...</p>
        ) : incidentLoadFailed ? (
          <p className="circ-error" role="alert">Không thể tải hồ sơ sự cố. Hãy bấm “Làm mới” để thử lại.</p>
        ) : !visibleIncidents.length ? <p className="circ-empty">Không có hồ sơ phù hợp bộ lọc.</p> : (
          <div className="circ-table-wrap"><table className="circ-table"><thead><tr><th>Ngày tạo</th><th>Độc giả</th><th>Sách / mã vạch</th><th>Loại sự cố</th><th>Trạng thái</th><th>Số tiền</th><th>Thao tác</th></tr></thead><tbody>
          {paginateItems(visibleIncidents, Math.min(incidentsPage, incidentsPageCount), overduePageSize).map((item) => (
            <tr key={item.id}><td>{formatDate(item.createdAt)}</td><td>{item.readerName}</td><td>{item.bookTitle}<small>{item.barcode}</small></td><td>{STATUS_LABELS[item.kind] ?? item.kind}{item.severity !== 'Unknown' ? ` · ${STATUS_LABELS[item.severity] ?? item.severity}` : ''}</td><td><span className={`circ-badge is-${item.status.toLowerCase()}`}>{STATUS_LABELS[item.status] ?? item.status}</span></td><td>{item.totalAmount > 0 ? formatMoney(item.totalAmount) : 'Chưa xác định'}</td><td><Link className="circ-btn" to={`/librarian/circulation/incidents/${item.id}`}>Xem chi tiết</Link></td></tr>
          ))}
          </tbody></table><TablePagination page={incidentsPage} pageSize={overduePageSize} totalItems={visibleIncidents.length} onPageChange={setIncidentsPage} label="hồ sơ" /></div>
        )}
      </section>
      )}

    </section>
  );
}

export function CirculationIncidentDetailPage() {
  const { incidentId = '' } = useParams();
  const navigate = useNavigate();
  const headers = useCirculationAuth();
  const { showToast } = useToast();
  const [item, setItem] = useState<CirculationIncident | null>(null);
  const [stats, setStats] = useState<CirculationStats | null>(null);
  const [severity, setSeverity] = useState('');
  const [applyOverdue, setApplyOverdue] = useState(false);
  const [notes, setNotes] = useState('');
  const [restoreCopy, setRestoreCopy] = useState(false);
  const [restoreCondition, setRestoreCondition] = useState('Fair');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void Promise.all([
      fetch(`${API_BASE_URL}/api/v1/circulation/incidents/${incidentId}`, { headers }).then((response) => parseApiResponse<ApiResult<CirculationIncident>>(response)),
      fetch(`${API_BASE_URL}/api/v1/circulation/stats`, { headers }).then((response) => parseApiResponse<ApiResult<CirculationStats>>(response)),
    ]).then(([incidentResult, statsResult]) => {
      if (!active) return;
      const found = incidentResult?.data ?? null;
      setItem(found);
      setStats(statsResult?.data ?? null);
      if (!found) setError(incidentResult?.success ? 'Không tìm thấy hồ sơ sự cố.' : incidentResult?.error ?? 'Không tải được hồ sơ sự cố.');
      else {
        setSeverity(found.kind === 'Lost' ? 'Lost' : ['Light', 'Severe'].includes(found.severity) ? found.severity : '');
        setApplyOverdue(found.overdueDays > 0 && (found.suggestedOverdueFine ?? 0) > 0);
      }
    }).catch((reason: unknown) => {
      if (active) setError(errorMessage(reason, 'Không tải được hồ sơ sự cố.'));
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [headers, incidentId]);

  const confirm = async () => {
    if (!item) return;
    if (!notes.trim()) { showToast({ type: 'error', title: 'Thiếu kết luận', message: 'Nhập kết quả xác minh trước khi xác nhận.' }); return; }
    const fee = policyIncidentFee(stats, severity, item.bookPrice);
    if (fee <= 0) {
      showToast({ type: 'error', title: 'Chưa thể xác nhận', message: 'Chính sách bồi thường chưa có mức phí hợp lệ.' });
      return;
    }
    setBusy(true);
    try {
      const response = await fetch(`${API_BASE_URL}/api/v1/circulation/incidents/${item.id}/confirm`, {
        method: 'POST', headers, body: JSON.stringify({ severity, applyOverdue, notes }),
      });
      const result = await parseApiResponse<ApiResult<CirculationIncident>>(response);
      if (!response.ok || !result?.success) throw new Error(result?.error || 'Không xác nhận được hồ sơ.');
      showToast({ type: 'success', title: 'Xác nhận thành công', message: result.meta?.message || 'Hồ sơ đã được xác nhận và bổ sung vào danh sách phí phạt.' });
      navigate('/librarian/circulation/overdue?focusIncident=' + encodeURIComponent(item.id), { replace: true });
    } catch (reason) {
      showToast({ type: 'error', title: 'Không xác nhận được hồ sơ', message: errorMessage(reason, 'Vui lòng thử lại.') });
    } finally { setBusy(false); }
  };

  const reject = async () => {
    if (!item) return;
    if (!notes.trim()) { showToast({ type: 'error', title: 'Thiếu kết luận', message: 'Nhập lý do từ chối hồ sơ.' }); return; }
    setBusy(true);
    try {
      const response = await fetch(`${API_BASE_URL}/api/v1/circulation/incidents/${item.id}/reject`, {
        method: 'POST', headers, body: JSON.stringify({ notes, restoreCopy, condition: restoreCopy ? restoreCondition : undefined }),
      });
      const result = await parseApiResponse<ApiResult<unknown>>(response);
      if (!response.ok || !result?.success) throw new Error(result?.error || 'Không xử lý được hồ sơ.');
      showToast({ type: 'success', title: 'Đã xử lý hồ sơ', message: result.meta?.message || 'Hồ sơ đã được từ chối sau khi đối chiếu.' });
      navigate('/librarian/circulation/overdue', { replace: true });
    } catch (reason) {
      showToast({ type: 'error', title: 'Không xử lý được hồ sơ', message: errorMessage(reason, 'Vui lòng thử lại.') });
    } finally { setBusy(false); }
  };

  const restore = async () => {
    if (!item || !notes.trim()) return;
    setBusy(true);
    try {
      const response = await fetch(`${API_BASE_URL}/api/v1/circulation/incidents/${item.id}/restore-copy`, { method: 'POST', headers, body: JSON.stringify({ condition: restoreCondition, notes: notes.trim() }) });
      const result = await parseApiResponse<ApiResult<CirculationIncident>>(response);
      if (!response.ok || !result?.success || !result.data) throw new Error(result?.error || 'Không thể khôi phục bản sao.');
      setItem(result.data); setNotes('');
      showToast({ type: 'success', title: 'Đã kiểm tra bản sao', message: 'Sách về kho chờ xếp kệ. Phí và lịch sử được giữ nguyên.' });
    } catch (reason) { showToast({ type: 'error', title: 'Chưa thể khôi phục', message: errorMessage(reason, 'Vui lòng thử lại.') }); }
    finally { setBusy(false); }
  };
  const conditionSelect = <label className="circ-field">Tình trạng sau kiểm tra<select disabled={busy} value={restoreCondition} onChange={event => setRestoreCondition(event.target.value)}><option value="Good">Tốt</option><option value="Fair">Cũ, còn sử dụng được</option><option value="LightDamaged">Hư nhẹ, còn sử dụng được</option></select></label>;

  if (loading) return <section className="circ-page"><p className="circ-empty"><LoaderCircle className="spin" size={16} /> Đang tải hồ sơ...</p></section>;
  if (!item) return <section className="circ-page"><LibrarianBackButton label="Quay lại danh sách" to={tabPath('overdue')} /><div className="circ-card"><p className="circ-error">{error || 'Không tìm thấy hồ sơ sự cố.'}</p></div></section>;

  const pending = item.status === 'PendingReview';
  const factor = policyIncidentFactor(stats, severity);
  const amount = policyIncidentFee(stats, severity, item.bookPrice);
  return (
    <section className="circ-page circ-page--overdue">
      <LibrarianBackButton label="Quay lại danh sách" to={tabPath('overdue')} />
      <Chrome tab="overdue" stats={stats} loading={false} />
      <div className="circ-incident-detail-card circ-card">
        <div className="circ-card-head">
          <div>
            <span className="circ-eyebrow">HỒ SƠ TRẢ SÁCH CẦN XÁC MINH</span>
            <h2>{item.bookTitle}</h2>
            <p>{item.barcode} · {item.readerName}</p>
          </div>
          <span className={`circ-badge is-${item.status.toLowerCase()}`}>{STATUS_LABELS[item.status] ?? item.status}</span>
        </div>
        <dl className="circ-incident-detail-grid">
          <div><dt>Phiếu mượn</dt><dd>{STATUS_LABELS[item.loanStatus] || item.loanStatus}</dd></div><div><dt>Loại sự cố</dt><dd>{STATUS_LABELS[item.kind] ?? item.kind}</dd></div>
          <div><dt>Ngày ghi nhận</dt><dd>{formatDateTime(item.createdAt)}</dd></div>
          <div><dt>Ngày quá hạn</dt><dd>{item.overdueDays > 0 ? `${item.overdueDays} ngày` : 'Không quá hạn'}</dd></div>
          <div><dt>Phí quá hạn dự kiến lập thêm</dt><dd>{item.hasRecordedOverdueFine ? 'Đã có khoản phí trên phiếu; không lập trùng' : formatMoney(item.suggestedOverdueFine)}</dd></div>
          <div><dt>Mệnh giá sách</dt><dd>{item.bookPrice != null ? formatMoney(item.bookPrice) : 'Chưa có mệnh giá'}</dd></div>
          <div><dt>Tổng phí hiện tại</dt><dd>{formatMoney(item.totalAmount)}</dd></div>
        </dl>
        {item.description && <p className="circ-incident-detail-note">{item.description}</p>}
        <p className="circ-hint">Tình trạng bản sao hiện tại: {({ LightDamaged: 'Hư nhẹ — còn sử dụng được', Damaged: 'Hư hỏng — chặn xếp kệ', Lost: 'Thất lạc', Good: 'Tốt', Fair: 'Cũ, còn sử dụng được', New: 'Mới' } as Record<string, string>)[item.copyCondition] || item.copyCondition}. Thanh toán phí không tự phục hồi sách hư nặng.</p>
        {pending ? <div className="circ-incident-detail-form">
          {item.kind === 'Lost' ? <div className="circ-field"><span>Mức độ</span><div className="circ-incident-fixed-field">Mất sách · áp dụng hệ số Admin cấu hình</div></div> : <label className="circ-field">Mức độ hư hỏng<select value={severity} onChange={(event) => setSeverity(event.target.value)}><option value="" disabled>Chọn mức độ sau khi kiểm tra</option><option value="Light">Hư hỏng nhẹ</option><option value="Severe">Hư hỏng nặng</option></select></label>}
          <p className="circ-hint">{!severity ? 'Chọn mức độ theo kết quả kiểm tra thực tế.' : severity === 'Light' ? 'Hư nhẹ: cho phép xếp kệ sau xác minh, không chờ đóng phí.' : 'Hư nặng / mất: chặn xếp kệ đến khi kiểm tra phục hồi riêng.'}</p>
          {item.loanStatus !== 'Returned' && <p className="circ-error">Cần ghi nhận trả / thất lạc trên phiếu trước khi xác nhận mức độ.</p>}
          <label className="circ-check"><input type="checkbox" checked={restoreCopy} disabled={busy || item.loanStatus !== 'Returned'} onChange={event => setRestoreCopy(event.target.checked)} /> Khi từ chối hồ sơ: đã kiểm tra sách, đủ điều kiện sử dụng lại</label>
          {restoreCopy && conditionSelect}
          <p className="circ-hint">Tiền bồi thường = mệnh giá {item.bookPrice != null ? formatMoney(item.bookPrice) : 'chưa có'} × hệ số {factor > 0 ? factor : 'chưa cấu hình'} = {amount > 0 ? formatMoney(amount) : 'chưa tính được'}{applyOverdue && item.suggestedOverdueFine ? ` · Phí quá hạn ${formatMoney(item.suggestedOverdueFine)}` : ''}</p>
          {item.suggestedOverdueFine && item.suggestedOverdueFine > 0 && <label className="circ-check"><input type="checkbox" checked={applyOverdue} onChange={(event) => setApplyOverdue(event.target.checked)} /> Cộng phí quá hạn {formatMoney(item.suggestedOverdueFine)}</label>}
          <label className="circ-field">Ghi chú xác minh<textarea rows={4} maxLength={2000} value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Ghi nhận kết quả đối chiếu sách và phiếu mượn..." /></label>
          <div className="circ-actions"><button type="button" className="circ-btn circ-btn--primary" disabled={busy || amount <= 0 || !notes.trim() || item.loanStatus !== 'Returned'} onClick={() => void confirm()}>{busy ? 'Đang xác nhận...' : 'Xác nhận hồ sơ'}</button><button type="button" className="circ-btn" disabled={busy || !notes.trim()} onClick={() => void reject()}>Từ chối / tìm thấy sách</button></div>
        </div> : (
          <>
            <div className="circ-incident-detail-note">
              Trách nhiệm bồi thường: {STATUS_LABELS[item.status] || item.status}. {item.totalAmount > 0 && <>Khoản phí liên quan: <Link to={tabPath('fines')}>xem danh sách phí phạt</Link>.</>}
            </div>
            {item.canRestoreCopy && (
              <div className="circ-incident-detail-form">
                <h3>Đã sửa / tìm thấy sách — kiểm tra lại</h3>
                {conditionSelect}
                <label className="circ-field">
                  Kết quả kiểm tra
                  <textarea rows={3} maxLength={2000} value={notes} onChange={event => setNotes(event.target.value)} placeholder="Mô tả sửa chữa hoặc việc tìm thấy và kiểm tra sách" />
                </label>
                <button type="button" className="circ-btn circ-btn--primary" disabled={busy || !notes.trim()} onClick={() => void restore()}>
                  Xác nhận đủ điều kiện sử dụng
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}

function FinesView() {
  const headers = useCirculationAuth();
  const { showToast } = useToast();
  const [stats, setStats] = useState<CirculationStats | null>(null);
  const [items, setItems] = useState<CirculationFine[]>([]);
  const [finePage, setFinePage] = useState(1);
  const finePageSize = 10;
  const [status, setStatus] = useState('All');
  const [feeType, setFeeType] = useState('All');
  const [search, setSearch] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [selectedFine, setSelectedFine] = useState<CirculationFine | null>(null);
  const [cashConfirmation, setCashConfirmation] = useState<'cash' | 'cancel-payos' | null>(null);
  const [paymentCheckout, setPaymentCheckout] = useState<{
    fineId: string; amount: number; checkoutUrl: string; qrCode: string; expiresAt: string | null;
  } | null>(null);
  const paymentConfirmationNotified = useRef<string | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => setSearch(searchInput), 400);
    return () => window.clearTimeout(timer);
  }, [searchInput]);
  const finePageCount = Math.max(1, Math.ceil(items.length / finePageSize));

  const load = useCallback(async (quiet = false, includePaidDuringCheckout = false) => {
    if (!quiet) setLoading(true);
    try {
      const query = new URLSearchParams();
      if (search.trim()) query.set('search', search.trim());
      if (feeType !== 'All') query.set('feeType', feeType);
      if (status !== 'All' && !(includePaidDuringCheckout && status === 'Pending')) {
        query.set('status', status);
      }
      const fineRes = await fetch(`${API_BASE_URL}/api/v1/circulation/fines?${query}`, { headers });
      const fineJson = await parseApiResponse<ApiResult<CirculationFine[]>>(fineRes);
      if (!fineRes.ok || !fineJson?.success) throw new Error(fineJson?.error || 'Không tải được phí phạt.');
      setError(null);
      setItems(fineJson.data ?? []);
    } catch (err) {
      const message = errorMessage(err, 'Lỗi tải dữ liệu.');
      setError(message);
      showToast({ type: 'error', title: 'Không tải được danh sách phí phạt', message });
    } finally {
      if (!quiet) setLoading(false);
    }
  }, [headers, search, showToast, status, feeType]);

  useEffect(() => { void Promise.resolve().then(() => load()); }, [load]);

  const loadStats = useCallback(async () => {
    try {
      const response = await fetch(`${API_BASE_URL}/api/v1/circulation/stats`, { headers });
      const result = await parseApiResponse<ApiResult<CirculationStats>>(response);
      if (!response.ok || !result?.success) throw new Error(result?.error || 'Không tải được thống kê.');
      setStats(result.data ?? null);
    } catch (err) {
      const message = errorMessage(err, 'Không tải được thống kê.');
      setError(message);
      showToast({ type: 'error', title: 'Không tải được thống kê', message });
    }
  }, [headers, showToast]);

  useEffect(() => { void Promise.resolve().then(loadStats); }, [loadStats]);

  const payCash = async (id: string) => {
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch(`${API_BASE_URL}/api/v1/circulation/fines/${id}/pay/cash`, { method: 'POST', headers });
      const json = await parseApiResponse<ApiResult<unknown>>(res);
      if (!res.ok || !json?.success) throw new Error(json?.error || 'Không ghi nhận thanh toán.');
      const message = json.meta?.message || 'Đã ghi nhận thanh toán tiền mặt.';
      setMessage(message);
      showToast({ type: 'success', title: 'Đã ghi nhận thanh toán', message });
      setSelectedFine(null);
      setPaymentCheckout(null);
      setCashConfirmation(null);
      await Promise.all([load(), loadStats()]);
    } catch (err) {
      const message = errorMessage(err, 'Không ghi nhận thanh toán.');
      setError(message);
      showToast({ type: 'error', title: 'Không ghi nhận thanh toán', message });
    } finally {
      setBusy(false);
    }
  };

  const createPayOSCheckout = async (fine: CirculationFine) => {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`${API_BASE_URL}/api/v1/circulation/fines/${fine.id}/pay/payos`, {
        method: 'POST',
        headers,
      });
      const result = await parseApiResponse<ApiResult<{
        fineId: string; amount: number; checkoutUrl: string; qrCode: string; expiresAt: string | null;
      }>>(response);
      if (!response.ok || !result?.success || !result.data) {
        throw new Error(result?.error || 'Không thể tạo thanh toán PayOS.');
      }
      setPaymentCheckout(result.data);
      await load();
    } catch (err) {
      const message = errorMessage(err, 'Không thể tạo thanh toán PayOS.');
      setError(message);
      showToast({ type: 'error', title: 'Không thể tạo thanh toán PayOS', message });
    } finally {
      setBusy(false);
    }
  };

  const checkoutFine = paymentCheckout
    ? items.find((fine) => fine.id === paymentCheckout.fineId)
    : undefined;
  const paymentConfirmed = checkoutFine?.status === 'Paid';

  useEffect(() => {
    if (!paymentCheckout || paymentConfirmed) return undefined;
    const timer = window.setInterval(() => void load(true, true), 5000);
    return () => window.clearInterval(timer);
  }, [load, paymentCheckout, paymentConfirmed]);

  useEffect(() => {
    if (!paymentCheckout || !paymentConfirmed
      || paymentConfirmationNotified.current === paymentCheckout.fineId) return;
    paymentConfirmationNotified.current = paymentCheckout.fineId;
    showToast({
      type: 'success',
      title: 'Đã xác nhận thanh toán',
      message: 'PayOS đã xác nhận giao dịch.',
    });
    void Promise.all([load(), loadStats()]);
  }, [load, loadStats, paymentCheckout, paymentConfirmed, showToast]);

  return (
    <section className="circ-page">
      <Chrome tab="fines" stats={stats} loading={loading} />
      {message && <p className="circ-banner is-ok">{message}</p>}
      {error && <p className="circ-banner is-err">{error}</p>}
      <WorkflowTabs
        label="Lọc trạng thái khoản phí"
        value={status}
        onChange={setStatus}
        tabs={[
          { value: 'All', label: 'Tất cả' },
          { value: 'Pending', label: 'Chưa thanh toán' },
          { value: 'Paid', label: 'Đã thanh toán' },
          { value: 'Waived', label: 'Được miễn' },
        ]}
      />
      <div className="circ-card" id={`circ-panel-${status}`} role="tabpanel" aria-labelledby={`circ-tab-${status}`} tabIndex={0}>
        <div className="circ-card-head">
          <h2>Danh sách khoản phí</h2>
          <div className="circ-toolbar">
            <label>Loại khoản phí <select aria-label="Loại khoản phí" value={feeType} onChange={event => setFeeType(event.target.value)}>
              <option value="All">Tất cả</option><option value="Penalty">Phạt / bồi thường</option><option value="ServiceFee">Phí dịch vụ</option>
            </select></label>
            <input value={searchInput} placeholder="Tìm độc giả, mã vạch, sách..." onChange={(e) => setSearchInput(e.target.value)} />
            <button
              type="button"
              className="circ-btn"
              disabled={loading || busy}
              onClick={() => void Promise.all([load(), loadStats()])}
            >
              {loading ? <LoaderCircle className="spin" size={14} /> : <RefreshCw size={14} />}
              {loading ? 'Đang tải...' : 'Làm mới'}
            </button>
          </div>
        </div>
        <p className="circ-hint">Danh sách hiển thị tối đa 100 khoản gần nhất theo bộ lọc; thống kê phía trên tính toàn bộ khoản phí.</p>
        {loading ? (
          <p className="circ-empty"><LoaderCircle className="spin" size={16} /> Đang tải danh sách phí phạt...</p>
        ) : !items.length ? <p className="circ-empty">Chưa có khoản phí.</p> : (
          <div className="circ-table-wrap">
            <table className="circ-table">
              <thead>
                <tr>
                  <th>Mã</th><th>Độc giả</th><th>Sách</th><th>Lý do</th><th>Số tiền</th><th>Ngày</th><th>Phương thức</th><th>Trạng thái</th><th>Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {paginateItems(items, Math.min(finePage, finePageCount), finePageSize).map((fine) => (
                  <tr key={fine.id}>
                    <td>{fine.code}</td>
                    <td>{fine.readerName}</td>
                    <td>{fine.barcode} · {fine.bookTitle}</td>
                    <td>{fine.reason}<small className="circ-payment-reference">{fine.feeType === 'ServiceFee' ? 'Phí dịch vụ' : 'Phạt / bồi thường'}</small></td>
                    <td>{formatMoney(fine.amount)}</td>
                    <td>{formatDate(fine.createdAt)}</td>
                    <td>
                      {fine.paymentMethod === 'Cash' ? 'Tiền mặt' : fine.paymentMethod === 'PayOS' ? 'PayOS' : '—'}
                      {fine.paymentReference && <small className="circ-payment-reference">{fine.paymentReference}</small>}
                    </td>
                    <td>
                      <span className={`circ-badge is-${fine.status.toLowerCase()}`}>
                        {fine.status === 'Pending' ? 'Chưa thanh toán' : (STATUS_LABELS[fine.status] ?? fine.status)}
                      </span>
                      {fine.reconciliationRequired && <small className="circ-reconciliation-warning">Cần đối soát giao dịch</small>}
                    </td>
                    <td>
                      {fine.status === 'Pending' ? (
                        <button type="button" className="circ-btn circ-btn--primary" disabled={busy} onClick={() => { setSelectedFine(fine); setPaymentCheckout(null); }}>Ghi nhận thanh toán</button>
                      ) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <TablePagination page={finePage} pageSize={finePageSize} totalItems={items.length} onPageChange={setFinePage} label="khoản phí" />
          </div>
        )}
      </div>
      {selectedFine && !paymentConfirmed && (
        <div className="circ-payment-backdrop" role="presentation" onClick={() => { setSelectedFine(null); setCashConfirmation(null); setPaymentCheckout(null); }}>
          <section
            className="circ-payment-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="circ-payment-title"
            onClick={(event) => event.stopPropagation()}
          >
            <button type="button" className="circ-payment-close" aria-label="Đóng" onClick={() => { setSelectedFine(null); setCashConfirmation(null); setPaymentCheckout(null); }}>×</button>
            <p>GHI NHẬN THANH TOÁN · {selectedFine.code}</p>
            <h2 id="circ-payment-title">{selectedFine.readerName}</h2>
            <strong className="circ-payment-amount">{formatMoney(selectedFine.amount)}</strong>
            {!paymentCheckout ? (
              <div className="circ-payment-options">
                <button type="button" className="circ-btn circ-btn--primary" disabled={busy} onClick={() => void createPayOSCheckout(selectedFine)}>
                  Tạo mã QR PayOS
                </button>
                <button type="button" className="circ-btn" disabled={busy} onClick={() => setCashConfirmation('cash')}>
                  Xác nhận đã nhận tiền mặt
                </button>
              </div>
            ) : (
              <>
                <QRCodeCanvas value={paymentCheckout.qrCode} size={220} level="M" includeMargin />
                <span>Đợi PayOS xác nhận trước khi hoàn tất. Không xác nhận tiền mặt cho cùng khoản này.</span>
                <a href={paymentCheckout.checkoutUrl} target="_blank" rel="noreferrer">Mở trang thanh toán PayOS</a>
                <button type="button" className="circ-btn" disabled={busy} onClick={() => setCashConfirmation('cancel-payos')}>
                  Hủy link PayOS và ghi nhận tiền mặt
                </button>
              </>
            )}
          </section>
        </div>
      )}
      {selectedFine && cashConfirmation && (
        <CirculationConfirmDialog
          eyebrow={cashConfirmation === 'cancel-payos' ? 'CHUYỂN SANG TIỀN MẶT' : 'THU TIỀN MẶT TẠI QUẦY'}
          title={`Xác nhận ${formatMoney(selectedFine.amount)}?`}
          message={cashConfirmation === 'cancel-payos'
            ? 'Chỉ xác nhận nếu đã nhận đủ tiền mặt. Hệ thống sẽ yêu cầu PayOS hủy liên kết đang chờ trước khi ghi nhận thanh toán tiền mặt.'
            : 'Chỉ tiếp tục sau khi đã nhận đủ tiền mặt từ độc giả. Giao dịch sẽ được lưu riêng với phương thức Tiền mặt trong báo cáo.'}
          confirmLabel={cashConfirmation === 'cancel-payos' ? 'Hủy PayOS và ghi nhận' : 'Đã nhận tiền mặt'}
          busy={busy}
          onConfirm={() => void payCash(selectedFine.id)}
          onCancel={() => setCashConfirmation(null)}
        />
      )}
    </section>
  );
}

const VIEWS = {
  loans: LoansView,
  return: ReturnView,
  reservations: ReservationsView,
  overdue: OverdueView,
  fines: FinesView,
};

const CirculationPage: React.FC = () => {
  const { tab } = useParams();
  const [params] = useSearchParams();
  if (!isCirculationTab(tab)) return <Navigate to={tabPath('loans')} replace />;
  const View = VIEWS[tab];
  return <View key={tab === 'return' ? params.get('barcode') ?? '' : tab} />;
};

export default CirculationPage;
