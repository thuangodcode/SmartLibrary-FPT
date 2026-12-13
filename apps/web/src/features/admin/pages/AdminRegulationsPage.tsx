import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Ban,
  ChevronLeft,
  ChevronRight,
  Eye,
  FileText,
  History,
  LoaderCircle,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  Clock3,
  ShieldCheck,
  Trash2,
  Users,
} from 'lucide-react';
import { API_BASE_URL } from '../../../config';
import { parseApiResponse } from '../../../lib/api';
import {
  CATEGORY_ICONS,
  DEFAULT_PARAMS,
  STATUS_LABELS,
  TYPE_LABELS,
  bodyLines,
  emptyForm,
  formFromDetail,
  formatDateShort,
  formatDateTime,
  getParam,
  regulationHref,
  useRegulationClient,
  type ApiResult,
  type FormState,
  type ListResult,
  type RegulationDetail,
  type RegulationStatus,
  type RegulationType,
} from './regulationShared';
import './AdminRegulationsPage.css';

type RegulationPageMode = 'list' | 'view' | 'create' | 'edit' | 'pickup-view' | 'pickup-edit';

const PICKUP_FIELDS = [
  ['pickup_days_ahead', 'Số ngày có thể đến nhận sách', 'number'],
  ['pickup_morning_start_time', 'Buổi sáng · bắt đầu', 'time'],
  ['pickup_morning_end_time', 'Buổi sáng · kết thúc', 'time'],
  ['pickup_afternoon_start_time', 'Buổi chiều · bắt đầu', 'time'],
  ['pickup_afternoon_end_time', 'Buổi chiều · kết thúc', 'time'],
] as const;

interface PickupPolicy {
  id: string;
  code: string;
  name: string;
  description?: string | null;
  policyType: string;
  status: string;
  priority: number;
  overridesGeneral: boolean;
  effectiveFrom?: string | null;
  effectiveTo?: string | null;
  updatedAt?: string;
  parameters: Array<{ key: string; value: string; label?: string | null }>;
  targets: Array<{ targetType: string; targetValue: string; targetLabel?: string | null }>;
}

function PickupScheduleSettings({ authHeaders, showToast, toast, pageMode }: {
  authHeaders: Record<string, string>;
  showToast: (message: string, tone: 'success' | 'error') => void;
  toast: { message: string; tone: 'success' | 'error' } | null;
  pageMode?: 'view' | 'edit';
}) {
  const navigate = useNavigate();
  const location = useLocation();
  const [policy, setPolicy] = useState<PickupPolicy | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [displayCode, setDisplayCode] = useState('');

  const load = useCallback(async () => {
    try {
      const listResponse = await fetch(`${API_BASE_URL}/api/v1/policy-rules?type=Reservation&page=1&pageSize=100`, { headers: authHeaders });
      const listJson = await parseApiResponse<ApiResult<{ items: PickupPolicy[] }>>(listResponse);
      if (!listResponse.ok || !listJson?.success || !listJson.data) throw new Error(listJson?.error || 'Không tải được cấu hình lịch nhận sách.');
      const candidate = listJson.data.items.find((item) => item.status === 'Active') ?? listJson.data.items[0];
      if (!candidate) throw new Error('Chưa có chính sách đặt trước sách. Hãy tạo chính sách trong Quản lý chính sách trước.');

      const detailResponse = await fetch(`${API_BASE_URL}/api/v1/policy-rules/${encodeURIComponent(candidate.code)}`, { headers: authHeaders });
      const detailJson = await parseApiResponse<ApiResult<PickupPolicy>>(detailResponse);
      if (!detailResponse.ok || !detailJson?.success || !detailJson.data) throw new Error(detailJson?.error || 'Không tải được chi tiết chính sách đặt trước.');
      setPolicy(detailJson.data);
      const configuredValues = Object.fromEntries(detailJson.data.parameters.map((parameter) => [parameter.key, parameter.value]));
      setValues({
        pickup_days_ahead: '2',
        pickup_morning_start_time: '08:00',
        pickup_morning_end_time: '12:00',
        pickup_afternoon_start_time: '13:00',
        pickup_afternoon_end_time: '17:00',
        ...configuredValues,
      });

      const regulationsResponse = await fetch(`${API_BASE_URL}/api/v1/regulations?page=1&pageSize=50`, { headers: authHeaders });
      const regulationsJson = await parseApiResponse<ApiResult<{ items: Array<{ code: string }>; totalPages?: number }>>(regulationsResponse);
      if (regulationsResponse.ok && regulationsJson?.success && regulationsJson.data) {
        const allRegulations = [...regulationsJson.data.items];
        for (let currentPage = 2; currentPage <= (regulationsJson.data.totalPages ?? 1); currentPage += 1) {
          const pageResponse = await fetch(`${API_BASE_URL}/api/v1/regulations?page=${currentPage}&pageSize=50`, { headers: authHeaders });
          const pageJson = await parseApiResponse<ApiResult<{ items: Array<{ code: string }> }>>(pageResponse);
          if (!pageResponse.ok || !pageJson?.success || !pageJson.data) break;
          allRegulations.push(...pageJson.data.items);
        }
        const usedCodes = new Set(allRegulations.map((item) => item.code.toUpperCase()));
        const maxNumber = [...usedCodes].reduce((max, code) => {
          const match = /^QD(\d+)$/.exec(code);
          return match ? Math.max(max, Number(match[1])) : max;
        }, 0);
        setDisplayCode(`QD${String(maxNumber + 1).padStart(2, '0')}`);
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Không tải được cấu hình lịch nhận sách.');
    } finally {
      setLoading(false);
    }
  }, [authHeaders]);

  useEffect(() => {
    const timer = window.setTimeout(() => { void load(); }, 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  useEffect(() => {
    if (pageMode !== 'view') return;
    const message = (location.state as { toast?: string } | null)?.toast;
    if (!message) return;
    showToast(message, 'success');
    navigate('.', { replace: true, state: {} });
  }, [location.state, navigate, pageMode, showToast]);

  const save = async () => {
    if (!policy) return;
    const days = Number(values.pickup_days_ahead);
    if (!Number.isInteger(days) || days < 1 || days > 365) {
      showToast('Số ngày nhận trước phải từ 1 đến 365.', 'error');
      return;
    }
    const timeKeys = PICKUP_FIELDS.slice(1).map(([key]) => key);
    if (timeKeys.some((key) => !/^([01]\d|2[0-3]):[0-5]\d$/.test(values[key] ?? ''))) {
      showToast('Vui lòng nhập đủ các khung giờ theo định dạng HH:mm.', 'error');
      return;
    }
    const minutes = (key: string) => {
      const [hour, minute] = (values[key] ?? '').split(':').map(Number);
      return hour * 60 + minute;
    };
    if (!(minutes('pickup_morning_start_time') < minutes('pickup_morning_end_time')
      && minutes('pickup_morning_end_time') <= minutes('pickup_afternoon_start_time')
      && minutes('pickup_afternoon_start_time') < minutes('pickup_afternoon_end_time'))) {
      showToast('Khung giờ sáng phải kết thúc trước hoặc đúng giờ bắt đầu buổi chiều.', 'error');
      return;
    }

    setSaving(true);
    try {
      const parameters = policy.parameters.map((parameter) => ({
        ...parameter,
        value: values[parameter.key] ?? parameter.value,
      }));
      for (const [key, label] of PICKUP_FIELDS) {
        if (!parameters.some((parameter) => parameter.key === key)) parameters.push({ key, label, value: values[key] ?? '' });
      }
      const response = await fetch(`${API_BASE_URL}/api/v1/policy-rules/${encodeURIComponent(policy.code)}`, {
        method: 'PUT',
        headers: authHeaders,
        body: JSON.stringify({
          name: policy.name,
          description: policy.description ?? null,
          policyType: 'Reservation',
          status: policy.status,
          priority: policy.priority,
          overridesGeneral: policy.overridesGeneral,
          effectiveFrom: policy.effectiveFrom ?? null,
          effectiveTo: policy.effectiveTo ?? null,
          parameters,
          targets: policy.targets,
        }),
      });
      const result = await parseApiResponse<ApiResult<PickupPolicy>>(response);
      if (!response.ok || !result?.success || !result.data) throw new Error(result?.error || 'Lưu cấu hình thất bại.');
      const savedPolicy = result.data;
      setPolicy(savedPolicy);
      setValues((current) => ({ ...current, ...Object.fromEntries(savedPolicy.parameters.map((parameter) => [parameter.key, parameter.value])) }));
      navigate('/admin/regulations/pickup-schedule', { state: { toast: 'Đã lưu cấu hình lịch nhận sách.' } });
    } catch (caught) {
      showToast(caught instanceof Error ? caught.message : 'Không lưu được cấu hình lịch nhận sách.', 'error');
    } finally {
      setSaving(false);
    }
  };

  if (pageMode) return (
    <section className="reg-page reg-pickup-page">
      {toast && <div className={`reg-toast reg-toast--${toast.tone}`}>{toast.message}</div>}
      <nav className="reg-crumb" aria-label="Breadcrumb"><Link to="/admin">Quản trị</Link><span>/</span><Link to="/admin/regulations">Quản lý quy định</Link><span>/</span><strong>{pageMode === 'view' ? 'Chi tiết lịch nhận sách' : 'Chỉnh sửa lịch nhận sách'}</strong></nav>
      <div className={`reg-card ${pageMode === 'view' ? 'reg-detail' : 'reg-form'}`}>
      {loading ? <div className="reg-empty"><LoaderCircle className="spin" size={22} /> Đang tải cấu hình...</div> : error ? <div className="reg-empty reg-empty--error">{error}<button type="button" className="reg-btn" onClick={() => { setLoading(true); setError(''); void load(); }}>Thử tải lại</button></div> : <>
          <header className={pageMode === 'view' ? 'reg-detail-head' : 'reg-form-head'}>
            <div className={pageMode === 'view' ? 'reg-detail-title' : undefined}>
              {pageMode === 'view' && <div className="reg-detail-meta"><span className="reg-code">{displayCode || '—'}</span><span className="reg-tag">Đặt trước sách</span><span className={`reg-status reg-status--${policy?.status}`}>{policy?.status === 'Active' ? 'Đang áp dụng' : (STATUS_LABELS[policy?.status as RegulationStatus] ?? policy?.status)}</span></div>}
              <h1>{pageMode === 'view' ? 'Lịch nhận sách' : 'Chỉnh sửa lịch nhận sách'}</h1>
              <p>Quản lý số ngày có thể đến nhận và giờ hoạt động của hai buổi. Cấu hình áp dụng cho lịch đặt mới.</p>
            </div>
            <div className="reg-detail-actions"><button type="button" className="reg-btn" onClick={() => navigate('/admin/regulations')}><ArrowLeft size={16} /> Quay lại danh sách</button>{pageMode === 'view' && <button type="button" className="reg-btn reg-btn--outline" onClick={() => navigate('/admin/regulations/pickup-schedule/edit')}><Pencil size={16} /> Chỉnh sửa</button>}</div>
          </header>
          {pageMode === 'view' ? (
            <div className="reg-content">
              <h2 className="reg-section-title">Cấu hình lịch nhận</h2>
              <div className="reg-ref-values">{PICKUP_FIELDS.map(([key, label]) => <div className="reg-rule-row" key={key}><span>{label}</span><strong>{values[key] || '—'}{key === 'pickup_days_ahead' ? ' ngày' : ''}</strong></div>)}</div>
              <dl className="reg-facts"><div><dt>Mã quy định</dt><dd>{displayCode || '—'}</dd></div><div><dt>Chính sách áp dụng</dt><dd>{policy?.code} · {STATUS_LABELS[policy?.status as RegulationStatus] ?? policy?.status}</dd></div><div><dt>Cập nhật lần cuối</dt><dd>{formatDateTime(policy?.updatedAt ?? '')}</dd></div></dl>
            </div>
          ) : (
            <>
              <h2 className="reg-section-title">Cấu hình lịch nhận</h2>
              <div className="reg-form-grid">{PICKUP_FIELDS.map(([key, label, type]) => <label key={key}>{label}<input type={type} min={type === 'number' ? 1 : undefined} max={type === 'number' ? 365 : undefined} value={values[key] ?? ''} onChange={(event) => setValues((current) => ({ ...current, [key]: event.target.value }))} />{key === 'pickup_days_ahead' && <small className="reg-pickup-field-hint">Admin có thể chọn từ 1 đến 365 ngày.</small>}</label>)}</div>
              <footer className="reg-form-actions"><button type="button" className="reg-btn" disabled={saving} onClick={() => navigate('/admin/regulations/pickup-schedule')}>Hủy</button><button type="button" className="reg-btn reg-btn--primary" disabled={saving || policy?.status !== 'Active'} onClick={() => void save()}>{saving ? 'Đang lưu...' : 'Lưu thay đổi'}</button></footer>
              {policy?.status !== 'Active' && <small className="reg-pickup-warning">Chính sách đặt trước chưa được kích hoạt nên chưa thể lưu cấu hình áp dụng.</small>}
            </>
          )}
        </>}
      </div>
    </section>
  );

  return <>
    <tr className="reg-pickup-table-row">
      <td><span className="reg-code">{displayCode || '—'}</span></td>
      <td><div className="reg-name-cell"><span className="reg-row-icon"><Clock3 size={16} /></span><strong>Lịch nhận sách</strong></div></td>
      <td><span className="reg-tag">Đặt trước sách</span></td>
      <td>{policy && <span className={`reg-status reg-status--${policy.status}`}>{policy.status === 'Active' ? 'Đang áp dụng' : (STATUS_LABELS[policy.status as RegulationStatus] ?? policy.status)}</span>}</td>
      <td className="reg-updated-cell">{policy?.updatedAt ? formatDateShort(policy.updatedAt) : loading ? 'Đang tải...' : '—'}</td>
      <td><div className="reg-row-actions">
        <button type="button" className="reg-btn reg-btn--ghost" disabled={loading || Boolean(error)} onClick={() => navigate('/admin/regulations/pickup-schedule')}>
          <Eye size={15} /> Xem
        </button>
        <button type="button" className="reg-btn reg-btn--ghost" disabled={loading || Boolean(error)} onClick={() => navigate('/admin/regulations/pickup-schedule/edit')}>
          <Pencil size={15} /> Sửa
        </button>
      </div></td>
    </tr>
  </>;
}

function RegulationList() {
  const navigate = useNavigate();
  const location = useLocation();
  const { authHeaders, toast, showToast } = useRegulationClient();
  const [category, setCategory] = useState('All');
  const [statusFilter, setStatusFilter] = useState('All');
  const [search, setSearch] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [page, setPage] = useState(1);
  const [list, setList] = useState<ListResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const skipSearchEffect = useRef(true);
  const pageSize = 8;
  // Lịch nhận sách là dòng cấu hình ảo, nên tính vào phân trang cùng các mã quy định.
  const totalCount = list ? list.totalCount + 1 : 0;
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));

  const loadList = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
      if (search.trim()) params.set('search', search.trim());
      if (category !== 'All') params.set('type', category);
      if (statusFilter !== 'All') params.set('status', statusFilter);

      const res = await fetch(`${API_BASE_URL}/api/v1/regulations?${params}`, { headers: authHeaders });
      const json = await parseApiResponse<ApiResult<ListResult>>(res);
      if (!res.ok || !json?.success || !json.data) {
        throw new Error(json?.error || 'Không tải được danh sách quy định.');
      }
      setList(json.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi tải dữ liệu.');
      setList(null);
    } finally {
      setLoading(false);
    }
  }, [authHeaders, category, page, pageSize, search, statusFilter]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadList();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadList]);

  useEffect(() => {
    const message = (location.state as { toast?: string } | null)?.toast;
    if (!message) return;
    showToast(message, 'success');
    navigate('.', { replace: true, state: {} });
  }, [location.state, navigate, showToast]);

  useEffect(() => {
    if (skipSearchEffect.current) {
      skipSearchEffect.current = false;
      return;
    }
    const timer = window.setTimeout(() => {
      setSearch(searchInput);
      setPage(1);
    }, 400);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  return (
    <section className="reg-page">
      {toast && <div className={`reg-toast reg-toast--${toast.tone}`}>{toast.message}</div>}

      <nav className="reg-crumb" aria-label="Breadcrumb">
        <Link to="/admin">Quản trị</Link>
        <span>/</span>
        <strong>Quản lý quy định</strong>
      </nav>

      <header className="reg-heading">
        <div className="reg-heading-copy">
          <div>
            <h1>Quản lý quy định</h1>
            <p>Nội quy tham khảo. Chỉ công bố sau khi Admin xác nhận tại FPT TP.HCM.</p>
          </div>
        </div>
        <button type="button" className="reg-btn reg-btn--primary" onClick={() => navigate('/admin/regulations/create')}>
          <Plus size={18} /> Thêm quy định
        </button>
      </header>

      <div className="reg-filters">
        <div className="reg-search">
          <Search size={18} />
          <input
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Tìm theo mã hoặc tên quy định"
          />
        </div>
        <select
          value={category}
          onChange={(e) => {
            setCategory(e.target.value);
            setPage(1);
          }}
        >
          <option value="All">Tất cả danh mục</option>
          {Object.entries(TYPE_LABELS).map(([key, label]) => (
            <option key={key} value={key}>{label}</option>
          ))}
        </select>
        <select
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value);
            setPage(1);
          }}
        >
          <option value="All">Tất cả trạng thái</option>
          <option value="Draft">Bản nháp</option>
          <option value="PendingReview">Chờ xác nhận</option>
          <option value="Active">Đã duyệt</option>
          <option value="Inactive">Ngừng áp dụng</option>
        </select>
      </div>

      <div className="reg-card">
        {loading ? (
          <div className="reg-empty"><LoaderCircle className="spin" size={22} /> Đang tải...</div>
        ) : error ? (
          <div className="reg-empty reg-empty--error">{error}</div>
        ) : (
          <div className="reg-table-wrap">
            <table className="reg-table">
              <thead>
                <tr>
                  <th>Mã</th>
                  <th>Tên quy định</th>
                  <th>Danh mục</th>
                  <th>Trạng thái</th>
                  <th>Ngày cập nhật</th>
                  <th>Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {(list?.items ?? []).map((item) => {
                  const Icon = CATEGORY_ICONS[item.policyType] ?? FileText;
                  return (
                    <tr
                      key={item.id}
                      tabIndex={0}
                      onClick={() => navigate(regulationHref(item.code))}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          navigate(regulationHref(item.code));
                        }
                      }}
                    >
                      <td><span className="reg-code">{item.code}</span></td>
                      <td>
                        <div className="reg-name-cell">
                          <span className={`reg-row-icon reg-row-icon--${item.policyType}`}>
                            <Icon size={16} />
                          </span>
                          <strong>{item.name}</strong>
                        </div>
                      </td>
                      <td>
                        <span className={`reg-tag reg-tag--${item.policyType}`}>
                          {TYPE_LABELS[item.policyType] ?? item.policyType}
                        </span>
                      </td>
                      <td>
                        <span className={`reg-status reg-status--${item.status}`}>{STATUS_LABELS[item.status]}</span>
                      </td>
                      <td className="reg-updated-cell">{formatDateShort(item.updatedAt || item.createdAt)}</td>
                      <td>
                        <div className="reg-row-actions">
                          <button
                            type="button"
                            className="reg-btn reg-btn--ghost"
                            onClick={(e) => {
                              e.stopPropagation();
                              navigate(regulationHref(item.code));
                            }}
                          >
                            <Eye size={15} /> Xem
                          </button>
                          <button
                            type="button"
                            className="reg-btn reg-btn--ghost"
                            onClick={(e) => {
                              e.stopPropagation();
                              navigate(regulationHref(item.code, '/edit'));
                            }}
                          >
                            <Pencil size={15} /> Sửa
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {page === totalPages && <PickupScheduleSettings authHeaders={authHeaders} showToast={showToast} toast={toast} />}
              </tbody>
            </table>
          </div>
        )}

        {list && (
          <div className="reg-pagination">
            <span>
              {(list.page - 1) * list.pageSize + 1}
              –
              {Math.min(list.page * list.pageSize, totalCount)} / {totalCount}
            </span>
            <div>
              <button type="button" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} aria-label="Trước">
                <ChevronLeft size={16} />
              </button>
              {Array.from({ length: totalPages }, (_, i) => i + 1).slice(0, 5).map((n) => (
                <button
                  key={n}
                  type="button"
                  className={n === page ? 'is-active' : ''}
                  onClick={() => setPage(n)}
                >
                  {n}
                </button>
              ))}
              <button type="button" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)} aria-label="Sau">
                <ChevronRight size={16} />
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
};

function RegulationView() {
  const { regulationId } = useParams();
  const navigate = useNavigate();
  const { authHeaders, toast, showToast } = useRegulationClient();
  const [detail, setDetail] = useState<RegulationDetail | null>(null);
  const [tab, setTab] = useState<'content' | 'targets' | 'history'>('content');
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const loadDetail = useCallback(async (key: string) => {
    setLoading(true);
    setNotFound(false);
    setError(null);
    try {
      const res = await fetch(`${API_BASE_URL}/api/v1/regulations/${encodeURIComponent(key)}`, { headers: authHeaders });
      const json = await parseApiResponse<ApiResult<RegulationDetail>>(res);
      if (res.status === 404 || !json?.success || !json.data) {
        setDetail(null);
        setNotFound(true);
        return;
      }
      setDetail(json.data);
      if (json.data.code && key.toLowerCase() !== json.data.code.toLowerCase()) {
        navigate(regulationHref(json.data.code), { replace: true });
      }
    } catch (err) {
      setDetail(null);
      setError(err instanceof Error ? err.message : 'Không tải được chi tiết quy định.');
    } finally {
      setLoading(false);
    }
  }, [authHeaders, navigate]);

  useEffect(() => {
    if (!regulationId) {
      const timer = window.setTimeout(() => { setNotFound(true); setLoading(false); }, 0);
      return () => window.clearTimeout(timer);
    }
    const timer = window.setTimeout(() => {
      void loadDetail(regulationId);
      setTab('content');
      setMenuOpen(false);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [regulationId, loadDetail]);

  useEffect(() => {
    const onDocClick = (event: MouseEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) setMenuOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const changeStatus = async (status: RegulationStatus) => {
    if (!detail) return;
    if (!window.confirm(`Chuyển trạng thái sang "${STATUS_LABELS[status]}"?`)) return;
    setMenuOpen(false);
    try {
      const res = await fetch(`${API_BASE_URL}/api/v1/regulations/${encodeURIComponent(detail.code)}/status`, {
        method: 'PUT',
        headers: authHeaders,
        body: JSON.stringify({ status }),
      });
      const json = await parseApiResponse<ApiResult<RegulationDetail>>(res);
      if (!res.ok || !json?.success || !json.data) throw new Error(json?.error || 'Đổi trạng thái thất bại.');
      setDetail(json.data);
      showToast('Đã cập nhật trạng thái.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Lỗi đổi trạng thái.', 'error');
    }
  };

  const deleteRegulation = async () => {
    if (!detail) return;
    setDeleting(true);
    try {
      const res = await fetch(`${API_BASE_URL}/api/v1/regulations/${encodeURIComponent(detail.code)}`, {
        method: 'DELETE',
        headers: authHeaders,
      });
      const json = await parseApiResponse<ApiResult<boolean>>(res);
      if (!res.ok || json?.success === false) throw new Error(json?.error || 'Xóa quy định thất bại.');
      navigate('/admin/regulations', { state: { toast: `Đã xóa quy định ${detail.code}.` } });
    } catch (err) {
      setDeleting(false);
      setConfirmDelete(false);
      showToast(err instanceof Error ? err.message : 'Lỗi xóa quy định.', 'error');
    }
  };

  const sourceUrl = detail ? getParam(detail.parameters, 'source_url') : '';
  const sourceLabel = detail ? getParam(detail.parameters, 'source_label') : '';
  const campusNote = detail ? getParam(detail.parameters, 'campus_note') : '';
  const extraParams = (detail?.parameters ?? []).filter((p) => !['source_url', 'source_label', 'campus_note'].includes(p.key));
  const pending = detail?.status === 'Draft' || detail?.status === 'PendingReview';

  return (
    <section className="reg-page">
      {toast && <div className={`reg-toast reg-toast--${toast.tone}`}>{toast.message}</div>}
      <nav className="reg-crumb" aria-label="Breadcrumb">
        <Link to="/admin">Quản trị</Link>
        <span>/</span>
        <Link to="/admin/regulations">Quản lý quy định</Link>
        <span>/</span>
        <strong>Chi tiết</strong>
      </nav>
      {loading ? (
        <div className="reg-card reg-empty"><LoaderCircle className="spin" size={22} /> Đang tải chi tiết...</div>
      ) : error ? (
        <div className="reg-card reg-empty reg-empty--error">{error}</div>
      ) : notFound || !detail ? (
        <div className="reg-card reg-empty reg-empty--error">
          Không tìm thấy quy định
          <button type="button" className="reg-btn" onClick={() => navigate('/admin/regulations')}>Quay lại danh sách</button>
        </div>
      ) : (
        <div className="reg-card reg-detail">
          <div className="reg-detail-head">
            <div className="reg-detail-title">
              <div className="reg-detail-meta">
                <span className="reg-code">{detail.code}</span>
                <span className={`reg-tag reg-tag--${detail.policyType}`}>{TYPE_LABELS[detail.policyType]}</span>
                <span className={`reg-status reg-status--${detail.status}`}>{STATUS_LABELS[detail.status]}</span>
              </div>
              <h1>{detail.name}</h1>
              {pending && <p className="reg-verify-banner">Nguồn FPTU Hà Nội — chờ Admin xác nhận trước khi công bố tại FPT TP.HCM.</p>}
            </div>
            <div className="reg-detail-actions">
              <button type="button" className="reg-btn" onClick={() => navigate('/admin/regulations')}><ArrowLeft size={16} /> Quay lại</button>
              <button type="button" className="reg-btn reg-btn--outline" onClick={() => navigate(regulationHref(detail.code, '/edit'))}><Pencil size={16} /> Chỉnh sửa</button>
              <div className="reg-menu" ref={menuRef}>
                <button type="button" className="reg-icon-btn" aria-label="Thao tác khác" onClick={() => setMenuOpen((open) => !open)}><MoreHorizontal size={18} /></button>
                {menuOpen && (
                  <div className="reg-menu-list" role="menu">
                    {detail.status !== 'PendingReview' && detail.status !== 'Active' && (
                      <button type="button" onClick={() => void changeStatus('PendingReview')}>Gửi chờ xác nhận</button>
                    )}
                    {detail.status !== 'Active' && <button type="button" onClick={() => void changeStatus('Active')}><ShieldCheck size={15} /> Duyệt và công bố</button>}
                    {detail.status === 'Active' && <button type="button" onClick={() => void changeStatus('Inactive')}><Ban size={15} /> Ngừng áp dụng</button>}
                    {detail.status !== 'Draft' && <button type="button" onClick={() => void changeStatus('Draft')}>Đưa về bản nháp</button>}
                    <button type="button" className="reg-danger" onClick={() => { setMenuOpen(false); setConfirmDelete(true); }}><Trash2 size={15} /> Xóa quy định</button>
                  </div>
                )}
              </div>
            </div>
          </div>
          <div className="reg-tabs">
            <button type="button" className={tab === 'content' ? 'active' : ''} onClick={() => setTab('content')}>Nội dung</button>
            <button type="button" className={tab === 'targets' ? 'active' : ''} onClick={() => setTab('targets')}>Đối tượng</button>
            <button type="button" className={tab === 'history' ? 'active' : ''} onClick={() => setTab('history')}>Lịch sử</button>
          </div>
          {tab === 'content' && (
            <div className="reg-content">
              <ul className="reg-body">{bodyLines(detail.description).map((line) => <li key={line}>{line}</li>)}</ul>
              {extraParams.length > 0 && (
                <div className="reg-ref-values">
                  {extraParams.map((p) => (
                    <div key={p.key} className="reg-rule-row"><span>{p.label || p.key}</span><strong>{p.value || '—'}</strong></div>
                  ))}
                </div>
              )}
              <dl className="reg-facts">
                <div><dt>Nguồn tham khảo</dt><dd>{sourceUrl ? <a href={sourceUrl} target="_blank" rel="noreferrer">{sourceLabel || sourceUrl}</a> : (sourceLabel || '—')}</dd></div>
                <div><dt>Ngày cập nhật</dt><dd>{formatDateTime(detail.updatedAt)}</dd></div>
                <div><dt>Người cập nhật</dt><dd>{detail.updatedByName || 'Hệ thống'}</dd></div>
                <div className="reg-facts-wide"><dt>Ghi chú xác minh tại campus</dt><dd>{campusNote || '—'}</dd></div>
              </dl>
            </div>
          )}
          {tab === 'targets' && (
            <div>
              {detail.targets.length === 0 ? <p className="reg-muted">Chưa gán đối tượng áp dụng.</p> : detail.targets.map((t, idx) => (
                <div key={`${t.targetType}-${t.targetValue}-${idx}`} className="reg-target-row">
                  <Users size={16} />
                  <div><strong>{t.targetLabel || t.targetValue}</strong><small>{t.targetType}: {t.targetValue}</small></div>
                </div>
              ))}
            </div>
          )}
          {tab === 'history' && (
            <div>
              {detail.histories.length === 0 ? <p className="reg-muted">Chưa có lịch sử thay đổi.</p> : detail.histories.map((h) => (
                <div key={h.id} className="reg-history-row">
                  <History size={16} />
                  <div className="reg-history-content">
                    <strong className="reg-history-summary">{h.changeSummary}</strong>
                    <small className="reg-history-meta">{h.changedByName || 'Hệ thống'} · {formatDateTime(h.createdAt)}</small>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
      {confirmDelete && detail && (
        <div className="reg-confirm-scrim" role="presentation" onClick={() => { if (!deleting) setConfirmDelete(false); }}>
          <div className="reg-confirm" role="dialog" aria-labelledby="reg-delete-title" onClick={(event) => event.stopPropagation()}>
            <h3 id="reg-delete-title">Xóa quy định?</h3>
            <p>Bạn sắp xóa <strong>{detail.name}</strong> ({detail.code}).</p>
            <footer>
              <button type="button" className="reg-btn" disabled={deleting} onClick={() => setConfirmDelete(false)}>Hủy</button>
              <button type="button" className="reg-btn reg-btn--danger-solid" disabled={deleting} onClick={() => void deleteRegulation()}>{deleting ? 'Đang xóa...' : 'Xóa quy định'}</button>
            </footer>
          </div>
        </div>
      )}
    </section>
  );
}

function RegulationForm({ mode }: { mode: 'create' | 'edit' }) {
  const { regulationId } = useParams();
  const navigate = useNavigate();
  const { authHeaders, toast, showToast } = useRegulationClient();
  const [form, setForm] = useState<FormState>(emptyForm());
  const [loading, setLoading] = useState(mode === 'edit');
  const [saving, setSaving] = useState(false);
  const [notFound, setNotFound] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadDetail = useCallback(async (key: string) => {
    setLoading(true);
    setNotFound(false);
    setError(null);
    try {
      const res = await fetch(`${API_BASE_URL}/api/v1/regulations/${encodeURIComponent(key)}`, { headers: authHeaders });
      const json = await parseApiResponse<ApiResult<RegulationDetail>>(res);
      if (res.status === 404 || !json?.success || !json.data) {
        setNotFound(true);
        return;
      }
      setForm(formFromDetail(json.data));
      if (json.data.code && key.toLowerCase() !== json.data.code.toLowerCase()) {
        navigate(regulationHref(json.data.code, '/edit'), { replace: true });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không tải được quy định.');
    } finally {
      setLoading(false);
    }
  }, [authHeaders, navigate]);

  useEffect(() => {
    if (mode !== 'edit' || !regulationId) return undefined;
    const timer = window.setTimeout(() => { void loadDetail(regulationId); }, 0);
    return () => window.clearTimeout(timer);
  }, [mode, regulationId, loadDetail]);

  const onTypeChange = (policyType: RegulationType) => {
    setForm((prev) => ({
      ...prev,
      policyType,
      priority: prev.priority || 10,
      overridesGeneral: false,
      parameters: DEFAULT_PARAMS[policyType].map((p) => {
        const existing = prev.parameters.find((x) => x.key === p.key);
        return existing ? { ...p, value: existing.value } : { ...p };
      }),
    }));
  };

  const persist = async (status: RegulationStatus) => {
    if (!form.name.trim()) {
      showToast('Vui lòng nhập tên quy định.', 'error');
      return;
    }
    setSaving(true);
    try {
      const url = mode === 'edit' && regulationId
        ? `${API_BASE_URL}/api/v1/regulations/${encodeURIComponent(regulationId)}`
        : `${API_BASE_URL}/api/v1/regulations`;
      const res = await fetch(url, {
        method: mode === 'edit' ? 'PUT' : 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          name: form.name.trim(),
          description: form.description.trim() || null,
          policyType: form.policyType,
          status,
          priority: form.priority,
          overridesGeneral: form.overridesGeneral,
          parameters: form.parameters.filter((p) => p.key.trim()),
          targets: form.targets,
        }),
      });
      const json = await parseApiResponse<ApiResult<RegulationDetail>>(res);
      if (!res.ok || !json?.success || !json.data) throw new Error(json?.error || 'Lưu quy định thất bại.');
      navigate(regulationHref(json.data.code));
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Lỗi lưu quy định.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const cancel = () => {
    if (mode === 'edit' && regulationId) navigate(regulationHref(regulationId));
    else navigate('/admin/regulations');
  };

  const setParam = (idx: number, value: string) => {
    const next = [...form.parameters];
    next[idx] = { ...next[idx], value };
    setForm({ ...form, parameters: next });
  };

  const setTarget = (idx: number, patch: Partial<FormState['targets'][number]>) => {
    const next = [...form.targets];
    next[idx] = { ...next[idx], ...patch };
    setForm({ ...form, targets: next });
  };

  return (
    <section className="reg-page">
      {toast && <div className={`reg-toast reg-toast--${toast.tone}`}>{toast.message}</div>}
      <nav className="reg-crumb" aria-label="Breadcrumb">
        <Link to="/admin">Quản trị</Link>
        <span>/</span>
        <Link to="/admin/regulations">Quản lý quy định</Link>
        <span>/</span>
        <strong>{mode === 'edit' ? 'Chỉnh sửa' : 'Thêm quy định'}</strong>
      </nav>
      {loading ? (
        <div className="reg-card reg-empty"><LoaderCircle className="spin" size={22} /> Đang tải biểu mẫu...</div>
      ) : error ? (
        <div className="reg-card reg-empty reg-empty--error">{error}</div>
      ) : notFound ? (
        <div className="reg-card reg-empty reg-empty--error">
          Không tìm thấy quy định
          <button type="button" className="reg-btn" onClick={() => navigate('/admin/regulations')}>Quay lại danh sách</button>
        </div>
      ) : (
        <div className="reg-card reg-form">
          <header className="reg-form-head">
            <div>
              <h1>{mode === 'edit' ? 'Chỉnh sửa quy định' : 'Thêm quy định'}</h1>
              <p>{mode === 'edit' ? 'Chỉnh sửa nội dung tham khảo. Chỉ công bố sau khi Admin xác nhận tại FPT TP.HCM.' : 'Nhập nội quy tham khảo. Bản mới được lưu ở trạng thái bản nháp, chưa công bố tại FPT TP.HCM.'}</p>
            </div>
            <button type="button" className="reg-btn" onClick={cancel} disabled={saving}><ArrowLeft size={16} /> Quay lại</button>
          </header>
          <div className="reg-form-grid">
            <label>Tên quy định<input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
            <label>
              Danh mục
              <select value={form.policyType} onChange={(e) => onTypeChange(e.target.value as RegulationType)}>
                {Object.entries(TYPE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </label>
            {mode === 'edit' && (
              <label>
                Trạng thái
                <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as RegulationStatus })}>
                  {Object.entries(STATUS_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </label>
            )}
            <label className="reg-form-wide">Nội dung quy định<textarea rows={8} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="Mỗi ý một dòng" /></label>
          </div>
          <h2 className="reg-section-title">Nguồn tham khảo và xác minh campus</h2>
          <div className="reg-form-grid">
            {form.parameters.map((p, idx) => (
              <label key={p.key} className={p.key === 'campus_note' ? 'reg-form-wide' : undefined}>
                {p.label || p.key}
                {p.key === 'campus_note'
                  ? <textarea rows={3} value={p.value} onChange={(e) => setParam(idx, e.target.value)} />
                  : <input value={p.value} onChange={(e) => setParam(idx, e.target.value)} />}
              </label>
            ))}
          </div>
          <h2 className="reg-section-title">Đối tượng áp dụng</h2>
          {form.targets.map((t, idx) => (
            <div className="reg-target-edit" key={`${idx}-${t.targetType}`}>
              <input placeholder="Loại (Role/Category/All)" value={t.targetType} onChange={(e) => setTarget(idx, { targetType: e.target.value })} />
              <input placeholder="Giá trị" value={t.targetValue} onChange={(e) => setTarget(idx, { targetValue: e.target.value })} />
              <input placeholder="Nhãn hiển thị" value={t.targetLabel ?? ''} onChange={(e) => setTarget(idx, { targetLabel: e.target.value })} />
            </div>
          ))}
          <footer className="reg-form-actions">
            <button type="button" className="reg-btn" disabled={saving} onClick={cancel}>Hủy</button>
            {mode === 'create'
              ? <button type="button" className="reg-btn reg-btn--primary" disabled={saving} onClick={() => void persist('Draft')}>{saving ? 'Đang lưu...' : 'Lưu bản nháp'}</button>
              : <button type="button" className="reg-btn reg-btn--primary" disabled={saving} onClick={() => void persist(form.status)}>{saving ? 'Đang lưu...' : 'Lưu thay đổi'}</button>}
          </footer>
        </div>
      )}
    </section>
  );
}

const AdminRegulationsPage: React.FC<{ mode?: RegulationPageMode }> = ({ mode = 'list' }) => {
  const { authHeaders, showToast, toast } = useRegulationClient();
  if (mode === 'view') return <RegulationView />;
  if (mode === 'create' || mode === 'edit') return <RegulationForm mode={mode} />;
  if (mode === 'pickup-view' || mode === 'pickup-edit') return <PickupScheduleSettings authHeaders={authHeaders} showToast={showToast} toast={toast} pageMode={mode === 'pickup-view' ? 'view' : 'edit'} />;
  return <RegulationList />;
};

export default AdminRegulationsPage;
