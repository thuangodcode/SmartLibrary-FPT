import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  CreditCard,
  ExternalLink,
  Gift,
  Globe,
  PackageCheck,
  Plus,
  RefreshCw,
  Search,
  Send,
  ShoppingCart,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { API_BASE_URL } from '../../config';
import { parseApiResponse } from '../../lib/api';
import { useAuthStore } from '../auth/store/useAuthStore';
import { useToast } from '../../components/ui/useToast';
import './BookAcquisitionPage.css';

interface ApiEnvelope<T> {
  success?: boolean;
  data?: T;
  error?: string;
}

interface AcquisitionSummary {
  totalCount: number;
  pendingApprovalCount: number;
  receivingCount: number;
  completedCount: number;
  totalEstimatedVnd: number;
  totalApprovedVnd: number;
  totalActualPaidVnd: number;
  totalRefundRequiredVnd: number;
  totalRefundReceivedVnd: number;
  netSpentVnd: number;
}

interface AcquisitionListItem {
  id: string;
  code: string;
  title: string;
  type: 'Purchase' | 'Donation';
  source: 'Domestic' | 'Foreign';
  channel: 'DirectSupplier' | 'EcommerceWebsite' | 'PublisherWebsite' | 'Intermediary';
  supplierName: string;
  sellerCountry?: string | null;
  websiteName?: string | null;
  orderCode?: string | null;
  donorName?: string | null;
  currency: string;
  exchangeRate: number;
  estimatedTotalVnd: number;
  approvedTotalVnd: number;
  actualPaidVnd: number;
  refundRequiredVnd: number;
  refundReceivedVnd: number;
  netPaidVnd: number;
  priority: string;
  status: string;
  paymentStatus: string;
  parentRequestId?: string | null;
  expectedDeliveryDate?: string | null;
  createdAt: string;
  approvedAt?: string | null;
  createdByName: string;
  approvedByName?: string | null;
  itemCount: number;
  totalProposedQuantity: number;
  totalApprovedQuantity: number;
  totalReceivedQuantity: number;
  totalCancelledQuantity: number;
}

interface AcquisitionDetailItem {
  id: string;
  bookId?: string | null;
  bookTitle: string;
  author?: string | null;
  isbn?: string | null;
  publisher?: string | null;
  publishYear?: number | null;
  edition?: string | null;
  categoryId?: string | null;
  categoryName?: string;
  language: string;
  proposedQuantity: number;
  approvedQuantity: number;
  receivedQuantity: number;
  cancelledQuantity: number;
  remainingQuantity: number;
  unitPrice: number;
  unitPriceVnd: number;
  cancelReason?: string | null;
  notes?: string | null;
}

interface AcquisitionDetail extends AcquisitionListItem {
  productUrl?: string | null;
  shippingFee: number;
  taxFee: number;
  quoteUrl?: string | null;
  reason?: string | null;
  adminNote?: string | null;
  updatedAt: string;
  items: AcquisitionDetailItem[];
  receipts: Array<{
    id: string;
    batchNumber: number;
    receivedAt: string;
    receivedByName: string;
    deliveryNoteCode?: string | null;
    notes?: string | null;
    proofUrl?: string | null;
    items: Array<{
      id: string;
      acquisitionRequestItemId: string;
      bookTitle: string;
      deliveredQuantity: number;
      acceptedQuantity: number;
      damagedQuantity: number;
      wrongItemQuantity: number;
      notes?: string | null;
    }>;
  }>;
  payments: Array<{
    id: string;
    paymentType: 'Payment' | 'Refund';
    amountVnd: number;
    originalAmount: number;
    currency: string;
    paymentMethod: string;
    referenceCode?: string | null;
    proofUrl?: string | null;
    notes?: string | null;
    transactionDate: string;
    recordedByName: string;
  }>;
  histories: Array<{
    id: string;
    actorName: string;
    action: string;
    fromStatus?: string | null;
    toStatus?: string | null;
    note?: string | null;
    createdAt: string;
  }>;
}

interface CategoryOption {
  id: string;
  name: string;
  code: string;
}

interface BookOption {
  id: string;
  title: string;
  code: string;
  isbn?: string | null;
  totalCopies?: number;
}

interface DraftItem {
  bookId: string;
  bookTitle: string;
  author: string;
  isbn: string;
  publisher: string;
  publishYear: string;
  edition: string;
  categoryId: string;
  language: string;
  proposedQuantity: number;
  unitPrice: number;
  notes: string;
}

const STATUS_LABELS: Record<string, string> = {
  Draft: 'Bản nháp',
  PendingApproval: 'Chờ duyệt',
  NeedsRevision: 'Cần chỉnh sửa',
  Approved: 'Đã duyệt',
  Receiving: 'Đang tiếp nhận',
  Completed: 'Hoàn tất',
  PartiallyCompleted: 'Hoàn tất một phần',
  Rejected: 'Đã từ chối',
  Cancelled: 'Đã hủy',
};

const PAYMENT_LABELS: Record<string, string> = {
  Unpaid: 'Chưa thanh toán',
  PartiallyPaid: 'Thanh toán một phần',
  Paid: 'Đã thanh toán',
  RefundPending: 'Chờ hoàn tiền',
  PartiallyRefunded: 'Đã hoàn tiền một phần',
  Refunded: 'Đã hoàn tiền đầy đủ',
};

const CHANNEL_LABELS: Record<string, string> = {
  DirectSupplier: 'Nhà cung cấp trực tiếp',
  EcommerceWebsite: 'Website thương mại điện tử',
  PublisherWebsite: 'Website nhà sách / NXB',
  Intermediary: 'Đơn vị trung gian nhập khẩu',
};

const formatMoney = (value?: number | null) =>
  `${Math.round(value ?? 0).toLocaleString('vi-VN')} đ`;

const formatDateTime = (iso?: string | null) => {
  if (!iso) return '—';
  return new Intl.DateTimeFormat('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(iso));
};

const emptyDraftItem = (): DraftItem => ({
  bookId: '',
  bookTitle: '',
  author: '',
  isbn: '',
  publisher: '',
  publishYear: String(new Date().getFullYear()),
  edition: '',
  categoryId: '',
  language: 'vi',
  proposedQuantity: 10,
  unitPrice: 120000,
  notes: '',
});

interface Props {
  mode: 'librarian' | 'admin';
}

const BookAcquisitionPage: React.FC<Props> = ({ mode }) => {
  const accessToken = useAuthStore((s) => s.accessToken);
  const { showToast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();

  const headers = useMemo<Record<string, string>>(() => {
    const map: Record<string, string> = {};
    if (accessToken) map.Authorization = `Bearer ${accessToken}`;
    return map;
  }, [accessToken]);

  const [loading, setLoading] = useState(true);
  const [summary, setSummary] = useState<AcquisitionSummary | null>(null);
  const [items, setItems] = useState<AcquisitionListItem[]>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [paymentFilter, setPaymentFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [sourceFilter, setSourceFilter] = useState('');

  const [selectedId, setSelectedId] = useState<string | null>(() => searchParams.get('id'));
  const [detail, setDetail] = useState<AcquisitionDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailTab, setDetailTab] = useState<'items' | 'receipts' | 'payments' | 'history'>('items');

  const [categories, setCategories] = useState<CategoryOption[]>([]);
  const [books, setBooks] = useState<BookOption[]>([]);

  // Create / Edit modal state
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [formTitle, setFormTitle] = useState('');
  const [formType, setFormType] = useState<'Purchase' | 'Donation'>('Purchase');
  const [formSource, setFormSource] = useState<'Domestic' | 'Foreign'>('Domestic');
  const [formChannel, setFormChannel] = useState<'DirectSupplier' | 'EcommerceWebsite' | 'PublisherWebsite' | 'Intermediary'>('DirectSupplier');
  const [formSupplierName, setFormSupplierName] = useState('');
  const [formSellerCountry, setFormSellerCountry] = useState('Việt Nam');
  const [formWebsiteName, setFormWebsiteName] = useState('');
  const [formProductUrl, setFormProductUrl] = useState('');
  const [formOrderCode, setFormOrderCode] = useState('');
  const [formDonorName, setFormDonorName] = useState('');
  const [formCurrency, setFormCurrency] = useState('VND');
  const [formExchangeRate, setFormExchangeRate] = useState(1);
  const [formShippingFee, setFormShippingFee] = useState(0);
  const [formTaxFee, setFormTaxFee] = useState(0);
  const [formQuoteUrl, setFormQuoteUrl] = useState('');
  const [formReason, setFormReason] = useState('');
  const [formPriority, setFormPriority] = useState('Normal');
  const [formItems, setFormItems] = useState<DraftItem[]>([emptyDraftItem()]);

  // Admin review state
  const [reviewNote, setReviewNote] = useState('');
  const [approvalQtyMap, setApprovalQtyMap] = useState<Record<string, number>>({});

  // Admin payment / refund modal
  const [payOpen, setPayOpen] = useState(false);
  const [payType, setPayType] = useState<'Payment' | 'Refund'>('Payment');
  const [payAmountVnd, setPayAmountVnd] = useState(0);
  const [payMethod, setPayMethod] = useState('Chuyển khoản ngân hàng');
  const [payRef, setPayRef] = useState('');
  const [payProofUrl, setPayProofUrl] = useState('');
  const [payNotes, setPayNotes] = useState('');

  // Librarian receive batch modal
  const [receiveOpen, setReceiveOpen] = useState(false);
  const [deliveryCode, setDeliveryCode] = useState('');
  const [receiveNotes, setReceiveNotes] = useState('');
  const [receiveProofUrl, setReceiveProofUrl] = useState('');
  const [receiveRows, setReceiveRows] = useState<Record<string, { delivered: number; accepted: number; damaged: number; wrong: number; notes: string }>>({});

  // Librarian finish receiving (shortage) modal
  const [finishOpen, setFinishOpen] = useState(false);
  const [finishReason, setFinishReason] = useState('Nhà cung cấp báo hết hàng phần còn lại, không thể giao thêm.');

  const loadList = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set('search', search.trim());
      if (statusFilter) params.set('status', statusFilter);
      if (paymentFilter) params.set('paymentStatus', paymentFilter);
      if (typeFilter) params.set('type', typeFilter);
      if (sourceFilter) params.set('source', sourceFilter);
      const res = await fetch(`${API_BASE_URL}/api/v1/acquisitions?${params}`, { headers });
      const body = await parseApiResponse<ApiEnvelope<{ summary: AcquisitionSummary; items: AcquisitionListItem[] }>>(res);
      if (!res.ok || !body?.success || !body.data) throw new Error(body?.error || 'Không tải được danh sách nhập sách.');
      setSummary(body.data.summary);
      setItems(body.data.items);
    } catch (err) {
      showToast({ type: 'error', title: 'Lỗi tải dữ liệu', message: err instanceof Error ? err.message : 'Vui lòng thử lại.' });
    } finally {
      setLoading(false);
    }
  }, [headers, paymentFilter, search, showToast, sourceFilter, statusFilter, typeFilter]);

  const loadDetail = useCallback(async (id: string) => {
    setDetailLoading(true);
    try {
      const res = await fetch(`${API_BASE_URL}/api/v1/acquisitions/${id}`, { headers });
      const body = await parseApiResponse<ApiEnvelope<AcquisitionDetail>>(res);
      if (!res.ok || !body?.success || !body.data) throw new Error(body?.error || 'Không tải được chi tiết phiếu.');
      setDetail(body.data);
      setApprovalQtyMap(Object.fromEntries(body.data.items.map((i) => [i.id, i.approvedQuantity || i.proposedQuantity])));
    } catch (err) {
      showToast({ type: 'error', title: 'Lỗi tải chi tiết', message: err instanceof Error ? err.message : 'Vui lòng thử lại.' });
    } finally {
      setDetailLoading(false);
    }
  }, [headers, showToast]);

  useEffect(() => {
    void loadList();
  }, [loadList]);

  useEffect(() => {
    if (selectedId) {
      void loadDetail(selectedId);
    } else {
      setDetail(null);
    }
  }, [selectedId, loadDetail]);

  useEffect(() => {
    if (mode !== 'librarian' || !accessToken) return;
    void Promise.all([
      fetch(`${API_BASE_URL}/api/v1/categories`, { headers }).then((r) => parseApiResponse<ApiEnvelope<CategoryOption[]>>(r)),
      fetch(`${API_BASE_URL}/api/v1/books?page=1&pageSize=100`, { headers }).then((r) => parseApiResponse<ApiEnvelope<BookOption[]>>(r)),
    ]).then(([catRes, bookRes]) => {
      if (catRes?.data) setCategories(catRes.data);
      if (bookRes?.data) setBooks(bookRes.data);
    }).catch(() => {});
  }, [accessToken, headers, mode]);

  const openCreateModal = (type: 'Purchase' | 'Donation' = 'Purchase') => {
    setEditingId(null);
    setFormTitle('');
    setFormType(type);
    setFormSource('Domestic');
    setFormChannel('DirectSupplier');
    setFormSupplierName('');
    setFormSellerCountry('Việt Nam');
    setFormWebsiteName('');
    setFormProductUrl('');
    setFormOrderCode('');
    setFormDonorName('');
    setFormCurrency('VND');
    setFormExchangeRate(1);
    setFormShippingFee(0);
    setFormTaxFee(0);
    setFormQuoteUrl('');
    setFormReason('');
    setFormPriority('Normal');
    setFormItems([emptyDraftItem()]);
    setFormOpen(true);
  };

  const openEditModal = (req: AcquisitionDetail) => {
    setEditingId(req.id);
    setFormTitle(req.title);
    setFormType(req.type);
    setFormSource(req.source);
    setFormChannel(req.channel);
    setFormSupplierName(req.supplierName);
    setFormSellerCountry(req.sellerCountry || '');
    setFormWebsiteName(req.websiteName || '');
    setFormProductUrl(req.productUrl || '');
    setFormOrderCode(req.orderCode || '');
    setFormDonorName(req.donorName || '');
    setFormCurrency(req.currency || 'VND');
    setFormExchangeRate(req.exchangeRate || 1);
    setFormShippingFee(req.shippingFee || 0);
    setFormTaxFee(req.taxFee || 0);
    setFormQuoteUrl(req.quoteUrl || '');
    setFormReason(req.reason || '');
    setFormPriority(req.priority || 'Normal');
    setFormItems(req.items.map((i) => ({
      bookId: i.bookId || '',
      bookTitle: i.bookTitle,
      author: i.author || '',
      isbn: i.isbn || '',
      publisher: i.publisher || '',
      publishYear: i.publishYear ? String(i.publishYear) : '',
      edition: i.edition || '',
      categoryId: i.categoryId || '',
      language: i.language || 'vi',
      proposedQuantity: i.proposedQuantity,
      unitPrice: i.unitPrice,
      notes: i.notes || '',
    })));
    setFormOpen(true);
  };

  const handleUploadFile = async (file: File, onUploaded: (url: string) => void) => {
    const fd = new FormData();
    fd.append('file', file);
    try {
      const res = await fetch(`${API_BASE_URL}/api/v1/acquisitions/upload-proof`, {
        method: 'POST',
        headers,
        body: fd,
      });
      const body = await parseApiResponse<ApiEnvelope<{ url: string }>>(res);
      if (!res.ok || !body?.success || !body.data?.url) throw new Error(body?.error || 'Tải tệp thất bại.');
      onUploaded(body.data.url);
      showToast({ type: 'success', title: 'Đã tải tệp lên', message: 'Đính kèm chứng từ thành công.' });
    } catch (err) {
      showToast({ type: 'error', title: 'Lỗi tải tệp', message: err instanceof Error ? err.message : 'Vui lòng thử lại.' });
    }
  };

  const handleSaveRequest = async (submitNow: boolean) => {
    setSaving(true);
    try {
      const payload = {
        title: formTitle,
        type: formType === 'Donation' ? 1 : 0,
        source: formSource === 'Foreign' ? 1 : 0,
        channel: formChannel === 'DirectSupplier' ? 0 : formChannel === 'EcommerceWebsite' ? 1 : formChannel === 'PublisherWebsite' ? 2 : 3,
        supplierName: formSupplierName,
        sellerCountry: formSellerCountry,
        websiteName: formWebsiteName,
        productUrl: formProductUrl,
        orderCode: formOrderCode,
        donorName: formDonorName,
        currency: formCurrency,
        exchangeRate: formCurrency === 'VND' ? 1 : Number(formExchangeRate) || 1,
        shippingFee: Number(formShippingFee) || 0,
        taxFee: Number(formTaxFee) || 0,
        quoteUrl: formQuoteUrl || null,
        reason: formReason,
        priority: formPriority,
        submitNow,
        items: formItems.map((it) => ({
          bookId: it.bookId || null,
          bookTitle: it.bookTitle,
          author: it.author || null,
          isbn: it.isbn || null,
          publisher: it.publisher || null,
          publishYear: it.publishYear ? Number(it.publishYear) : null,
          edition: it.edition || null,
          categoryId: it.categoryId || null,
          language: it.language || 'vi',
          proposedQuantity: Number(it.proposedQuantity) || 1,
          unitPrice: Number(it.unitPrice) || 0,
          notes: it.notes || null,
        })),
      };
      const url = editingId ? `${API_BASE_URL}/api/v1/acquisitions/${editingId}` : `${API_BASE_URL}/api/v1/acquisitions`;
      const res = await fetch(url, {
        method: editingId ? 'PUT' : 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const body = await parseApiResponse<ApiEnvelope<{ id: string; code: string }>>(res);
      if (!res.ok || !body?.success) throw new Error(body?.error || 'Không thể lưu phiếu nhập sách.');
      showToast({
        type: 'success',
        title: formType === 'Donation' ? 'Đã nhập kho sách tặng/biếu' : submitNow ? 'Đã gửi phiếu lên Admin duyệt' : 'Đã lưu bản nháp',
        message: `Mã phiếu: ${body.data?.code ?? ''}`,
      });
      setFormOpen(false);
      await loadList();
      if (body.data?.id) setSelectedId(body.data.id);
    } catch (err) {
      showToast({ type: 'error', title: 'Không thể lưu phiếu', message: err instanceof Error ? err.message : 'Vui lòng kiểm tra lại.' });
    } finally {
      setSaving(false);
    }
  };

  const handleReview = async (decision: 'Approve' | 'RequestRevision' | 'Reject') => {
    if (!detail) return;
    setSaving(true);
    try {
      const res = await fetch(`${API_BASE_URL}/api/v1/acquisitions/${detail.id}/review`, {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          decision,
          note: reviewNote,
          itemApprovals: detail.items.map((i) => ({ itemId: i.id, approvedQuantity: approvalQtyMap[i.id] ?? i.proposedQuantity })),
        }),
      });
      const body = await parseApiResponse<ApiEnvelope<unknown>>(res);
      if (!res.ok || !body?.success) throw new Error(body?.error || 'Không thể xử lý duyệt phiếu.');
      showToast({
        type: 'success',
        title: decision === 'Approve' ? 'Đã phê duyệt phiếu' : decision === 'RequestRevision' ? 'Đã gửi yêu cầu chỉnh sửa' : 'Đã từ chối phiếu',
        message: `Phiếu ${detail.code} đã được cập nhật.`,
      });
      setReviewNote('');
      await Promise.all([loadList(), loadDetail(detail.id)]);
    } catch (err) {
      showToast({ type: 'error', title: 'Lỗi phê duyệt', message: err instanceof Error ? err.message : 'Vui lòng thử lại.' });
    } finally {
      setSaving(false);
    }
  };

  const handleRecordPayment = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!detail) return;
    setSaving(true);
    try {
      const res = await fetch(`${API_BASE_URL}/api/v1/acquisitions/${detail.id}/payments`, {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          paymentType: payType === 'Refund' ? 1 : 0,
          amountVnd: Number(payAmountVnd),
          originalAmount: Number(payAmountVnd),
          currency: 'VND',
          paymentMethod: payMethod,
          referenceCode: payRef || null,
          proofUrl: payProofUrl || null,
          notes: payNotes || null,
        }),
      });
      const body = await parseApiResponse<ApiEnvelope<unknown>>(res);
      if (!res.ok || !body?.success) throw new Error(body?.error || 'Không thể ghi nhận giao dịch.');
      showToast({
        type: 'success',
        title: payType === 'Payment' ? 'Đã ghi nhận thanh toán' : 'Đã ghi nhận hoàn tiền',
        message: `Số tiền: ${formatMoney(payAmountVnd)}`,
      });
      setPayOpen(false);
      setPayRef('');
      setPayNotes('');
      setPayProofUrl('');
      await Promise.all([loadList(), loadDetail(detail.id)]);
    } catch (err) {
      showToast({ type: 'error', title: 'Lỗi ghi nhận tài chính', message: err instanceof Error ? err.message : 'Vui lòng thử lại.' });
    } finally {
      setSaving(false);
    }
  };

  const openReceiveModal = () => {
    if (!detail) return;
    const init: Record<string, { delivered: number; accepted: number; damaged: number; wrong: number; notes: string }> = {};
    for (const item of detail.items) {
      init[item.id] = {
        delivered: item.remainingQuantity,
        accepted: item.remainingQuantity,
        damaged: 0,
        wrong: 0,
        notes: '',
      };
    }
    setReceiveRows(init);
    setDeliveryCode('');
    setReceiveNotes('');
    setReceiveProofUrl('');
    setReceiveOpen(true);
  };

  const handleReceiveBatch = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!detail) return;
    setSaving(true);
    try {
      const payload = {
        deliveryNoteCode: deliveryCode || null,
        notes: receiveNotes || null,
        proofUrl: receiveProofUrl || null,
        items: detail.items.map((item) => {
          const row = receiveRows[item.id] ?? { delivered: 0, accepted: 0, damaged: 0, wrong: 0, notes: '' };
          return {
            acquisitionRequestItemId: item.id,
            deliveredQuantity: Number(row.delivered) || 0,
            acceptedQuantity: Number(row.accepted) || 0,
            damagedQuantity: Number(row.damaged) || 0,
            wrongItemQuantity: Number(row.wrong) || 0,
            notes: row.notes || null,
          };
        }),
      };
      const res = await fetch(`${API_BASE_URL}/api/v1/acquisitions/${detail.id}/receipts`, {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const body = await parseApiResponse<ApiEnvelope<{ batchNumber: number; totalAcceptedInBatch: number }>>(res);
      if (!res.ok || !body?.success) throw new Error(body?.error || 'Không thể lưu đợt tiếp nhận.');
      showToast({
        type: 'success',
        title: `Đã tiếp nhận đợt ${body.data?.batchNumber ?? ''}`,
        message: `Đã nhập ${body.data?.totalAcceptedInBatch ?? 0} bản sao đạt chuẩn vào kho chờ xếp kệ.`,
      });
      setReceiveOpen(false);
      await Promise.all([loadList(), loadDetail(detail.id)]);
    } catch (err) {
      showToast({ type: 'error', title: 'Lỗi tiếp nhận sách', message: err instanceof Error ? err.message : 'Vui lòng kiểm tra lại.' });
    } finally {
      setSaving(false);
    }
  };

  const handleFinishReceiving = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!detail) return;
    setSaving(true);
    try {
      const res = await fetch(`${API_BASE_URL}/api/v1/acquisitions/${detail.id}/finish-receiving`, {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: finishReason }),
      });
      const body = await parseApiResponse<ApiEnvelope<unknown>>(res);
      if (!res.ok || !body?.success) throw new Error(body?.error || 'Không thể kết thúc nhận hàng.');
      showToast({ type: 'success', title: 'Đã kết thúc tiếp nhận', message: 'Phần sách thiếu đã được ghi nhận hết hàng để theo dõi hoàn tiền / mua bù.' });
      setFinishOpen(false);
      await Promise.all([loadList(), loadDetail(detail.id)]);
    } catch (err) {
      showToast({ type: 'error', title: 'Lỗi kết thúc nhận hàng', message: err instanceof Error ? err.message : 'Vui lòng thử lại.' });
    } finally {
      setSaving(false);
    }
  };

  const handleCreateSupplemental = async () => {
    if (!detail) return;
    setSaving(true);
    try {
      const res = await fetch(`${API_BASE_URL}/api/v1/acquisitions/${detail.id}/supplement`, {
        method: 'POST',
        headers,
      });
      const body = await parseApiResponse<ApiEnvelope<{ id: string; code: string }>>(res);
      if (!res.ok || !body?.success || !body.data) throw new Error(body?.error || 'Không thể tạo phiếu mua bù.');
      showToast({
        type: 'success',
        title: 'Đã tạo phiếu mua bù',
        message: `Phiếu nháp ${body.data.code} đã copy đủ các sách thiếu. Hãy chọn nhà cung cấp/website mới rồi gửi duyệt.`,
      });
      await loadList();
      setSelectedId(body.data.id);
    } catch (err) {
      showToast({ type: 'error', title: 'Lỗi tạo phiếu mua bù', message: err instanceof Error ? err.message : 'Vui lòng thử lại.' });
    } finally {
      setSaving(false);
    }
  };

  const handleSubmitDraft = async () => {
    if (!detail) return;
    setSaving(true);
    try {
      const res = await fetch(`${API_BASE_URL}/api/v1/acquisitions/${detail.id}/submit`, { method: 'POST', headers });
      const body = await parseApiResponse<ApiEnvelope<unknown>>(res);
      if (!res.ok || !body?.success) throw new Error(body?.error || 'Không thể gửi duyệt.');
      showToast({ type: 'success', title: 'Đã gửi duyệt', message: `Phiếu ${detail.code} đã được chuyển lên Admin.` });
      await Promise.all([loadList(), loadDetail(detail.id)]);
    } catch (err) {
      showToast({ type: 'error', title: 'Không thể gửi duyệt', message: err instanceof Error ? err.message : 'Vui lòng thử lại.' });
    } finally {
      setSaving(false);
    }
  };

  const estimatedFormTotal = useMemo(() => {
    if (formType === 'Donation') return 0;
    const rate = formCurrency === 'VND' ? 1 : Math.max(1, Number(formExchangeRate) || 1);
    const itemsSum = formItems.reduce((sum, i) => sum + (Number(i.proposedQuantity) || 0) * (Number(i.unitPrice) || 0) * rate, 0);
    return Math.round(itemsSum + ((Number(formShippingFee) || 0) + (Number(formTaxFee) || 0)) * rate);
  }, [formCurrency, formExchangeRate, formItems, formShippingFee, formTaxFee, formType]);

  const selectRow = (id: string | null) => {
    setSelectedId(id);
    if (id) setSearchParams({ id });
    else setSearchParams({});
  };

  return (
    <div className="acq-page">
      <header className="acq-hero">
        <div>
          <p className="acq-eyebrow">{mode === 'admin' ? 'QUẢN TRỊ HỆ THỐNG · TÀI CHÍNH & KHO SÁCH' : 'KHÔNG GIAN THỦ THƯ · QUẢN LÝ NHẬP SÁCH'}</p>
          <h1>{mode === 'admin' ? 'Duyệt yêu cầu & Chi phí nhập sách' : 'Yêu cầu nhập sách & Tiếp nhận kho'}</h1>
          <p>
            {mode === 'admin'
              ? 'Phê duyệt đề xuất mua sách trong nước/nước ngoài, ghi nhận thanh toán, chứng từ và theo dõi hoàn tiền độc lập.'
              : 'Lập đề xuất mua sách (1 phiếu = 1 nhà cung cấp/website), tiếp nhận nhiều đợt vào kho, xử lý thiếu hàng & mua bù.'}
          </p>
        </div>
        <div className="acq-hero-actions">
          {mode === 'librarian' && (
            <>
              <button type="button" className="acq-btn acq-btn-primary" onClick={() => openCreateModal('Purchase')}>
                <ShoppingCart size={16} /> Tạo đề xuất mua sách
              </button>
              <button type="button" className="acq-btn acq-btn-secondary" onClick={() => openCreateModal('Donation')}>
                <Gift size={16} /> Nhập sách tặng / biếu
              </button>
            </>
          )}
          <button type="button" className="acq-btn acq-btn-secondary" onClick={() => void loadList()}>
            <RefreshCw size={15} /> Làm mới
          </button>
        </div>
      </header>

      <section className="acq-kpi-grid">
        <article className="acq-kpi-card">
          <small>Tổng số phiếu nhập</small>
          <strong>{summary?.totalCount ?? 0}</strong>
          <span>{summary?.pendingApprovalCount ?? 0} chờ duyệt · {summary?.receivingCount ?? 0} đang tiếp nhận</span>
        </article>
        <article className="acq-kpi-card">
          <small>Tổng chi phí đã duyệt</small>
          <strong>{formatMoney(summary?.totalApprovedVnd)}</strong>
          <span>Dự kiến ban đầu: {formatMoney(summary?.totalEstimatedVnd)}</span>
        </article>
        <article className="acq-kpi-card">
          <small>Chi phí thực chi (ròng)</small>
          <strong>{formatMoney(summary?.netSpentVnd)}</strong>
          <span>Đã thanh toán: {formatMoney(summary?.totalActualPaidVnd)}</span>
        </article>
        <article className="acq-kpi-card">
          <small>Hoàn tiền nhà cung cấp</small>
          <strong>{formatMoney(Math.max(0, (summary?.totalRefundRequiredVnd ?? 0) - (summary?.totalRefundReceivedVnd ?? 0)))}</strong>
          <span>Cần hoàn: {formatMoney(summary?.totalRefundRequiredVnd)} · Đã nhận: {formatMoney(summary?.totalRefundReceivedVnd)}</span>
        </article>
      </section>

      {selectedId && detail ? (
        <section className="acq-panel">
          <div className="acq-detail-header">
            <div>
              <button type="button" className="acq-btn acq-btn-secondary" style={{ marginBottom: 10 }} onClick={() => selectRow(null)}>
                <ArrowLeft size={15} /> Quay lại danh sách
              </button>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <strong style={{ fontSize: 18 }}>{detail.code} — {detail.title}</strong>
                <span className={`acq-badge acq-badge--${detail.status.toLowerCase()}`}>{STATUS_LABELS[detail.status] ?? detail.status}</span>
                {detail.type === 'Purchase' && (
                  <span className={`acq-badge acq-pay--${detail.paymentStatus.toLowerCase()}`}>{PAYMENT_LABELS[detail.paymentStatus] ?? detail.paymentStatus}</span>
                )}
              </div>
              <p style={{ margin: '6px 0 0', fontSize: 13, color: '#64748b' }}>
                Người tạo: <strong>{detail.createdByName}</strong> · {formatDateTime(detail.createdAt)}
                {detail.approvedByName && <> · Duyệt bởi: <strong>{detail.approvedByName}</strong> ({formatDateTime(detail.approvedAt)})</>}
              </p>
            </div>

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {mode === 'librarian' && (detail.status === 'Draft' || detail.status === 'NeedsRevision') && (
                <>
                  <button type="button" className="acq-btn acq-btn-secondary" onClick={() => openEditModal(detail)}>Chỉnh sửa</button>
                  <button type="button" className="acq-btn acq-btn-primary" disabled={saving} onClick={() => void handleSubmitDraft()}>
                    <Send size={15} /> Gửi Admin duyệt
                  </button>
                </>
              )}
              {mode === 'librarian' && (detail.status === 'Approved' || detail.status === 'Receiving') && (
                <>
                  <button type="button" className="acq-btn acq-btn-green" onClick={openReceiveModal}>
                    <PackageCheck size={15} /> Tiếp nhận đợt hàng
                  </button>
                  <button type="button" className="acq-btn acq-btn-warn" onClick={() => setFinishOpen(true)}>
                    Kết thúc nhận (Thiếu / Hết hàng)
                  </button>
                </>
              )}
              {mode === 'librarian' && detail.status === 'PartiallyCompleted' && detail.items.some((i) => i.cancelledQuantity > 0) && (
                <button type="button" className="acq-btn acq-btn-primary" disabled={saving} onClick={() => void handleCreateSupplemental()}>
                  <Plus size={15} /> Tạo phiếu mua bù phần thiếu
                </button>
              )}
              {mode === 'librarian' && (detail.status === 'Receiving' || detail.status === 'Completed' || detail.status === 'PartiallyCompleted') && (
                <Link className="acq-btn acq-btn-secondary" to="/librarian/books/copies?tab=sorting">
                  Mở Quản lý kho để xếp kệ <ExternalLink size={14} />
                </Link>
              )}
              {mode === 'admin' && detail.type === 'Purchase' && ['Approved', 'Receiving', 'Completed', 'PartiallyCompleted', 'Cancelled'].includes(detail.status) && (
                <>
                  <button
                    type="button"
                    className="acq-btn acq-btn-green"
                    onClick={() => {
                      setPayType('Payment');
                      setPayAmountVnd(Math.max(0, detail.approvedTotalVnd - detail.actualPaidVnd));
                      setPayOpen(true);
                    }}
                  >
                    <CreditCard size={15} /> Ghi nhận thanh toán
                  </button>
                  <button
                    type="button"
                    className="acq-btn acq-btn-warn"
                    onClick={() => {
                      setPayType('Refund');
                      setPayAmountVnd(Math.max(0, detail.refundRequiredVnd - detail.refundReceivedVnd));
                      setPayOpen(true);
                    }}
                  >
                    Ghi nhận hoàn tiền
                  </button>
                </>
              )}
            </div>
          </div>

          {detail.adminNote && (
            <div className={`acq-banner ${detail.status === 'Rejected' ? 'acq-banner--danger' : 'acq-banner--warn'}`} style={{ marginTop: 14 }}>
              <span><AlertTriangle size={15} style={{ verticalAlign: 'middle', marginRight: 6 }} /> <strong>Ghi chú từ Admin:</strong> {detail.adminNote}</span>
            </div>
          )}

          {detail.refundRequiredVnd > detail.refundReceivedVnd && (
            <div className="acq-banner acq-banner--danger" style={{ marginTop: 12 }}>
              <span>
                <strong>Phát sinh khoản cần hoàn tiền:</strong> Nhà cung cấp cần hoàn lại <strong>{formatMoney(detail.refundRequiredVnd - detail.refundReceivedVnd)}</strong> do giao thiếu/hủy sau khi đã thanh toán.
              </span>
            </div>
          )}

          <div className="acq-meta-grid" style={{ marginTop: 14 }}>
            <div>
              <span>Loại / Nguồn nhập</span>
              <strong>{detail.type === 'Donation' ? 'Sách Tặng / Biếu' : `Mua sách · ${detail.source === 'Foreign' ? 'Nước ngoài' : 'Trong nước'}`}</strong>
            </div>
            <div>
              <span>{detail.type === 'Donation' ? 'Người / Đơn vị tặng' : 'Nhà cung cấp / Website'}</span>
              <strong>{detail.type === 'Donation' ? (detail.donorName || '—') : (detail.supplierName || detail.websiteName || '—')}</strong>
            </div>
            {detail.type === 'Purchase' && (
              <>
                <div>
                  <span>Hình thức mua</span>
                  <strong>{CHANNEL_LABELS[detail.channel] ?? detail.channel}</strong>
                </div>
                <div>
                  <span>Mã đơn hàng / Quốc gia</span>
                  <strong>{detail.orderCode || '—'} · {detail.sellerCountry || 'Việt Nam'}</strong>
                </div>
                <div>
                  <span>Tiền tệ & Tỷ giá</span>
                  <strong>{detail.currency}{detail.currency !== 'VND' ? ` (1 ${detail.currency} = ${detail.exchangeRate.toLocaleString('vi-VN')} đ)` : ''}</strong>
                </div>
                <div>
                  <span>Phí vận chuyển / Thuế</span>
                  <strong>{detail.shippingFee.toLocaleString('vi-VN')} / {detail.taxFee.toLocaleString('vi-VN')} {detail.currency}</strong>
                </div>
                <div>
                  <span>Dự kiến / Admin duyệt</span>
                  <strong>{formatMoney(detail.estimatedTotalVnd)} / {formatMoney(detail.approvedTotalVnd)}</strong>
                </div>
                <div>
                  <span>Đã trả / Thực chi ròng</span>
                  <strong>{formatMoney(detail.actualPaidVnd)} / {formatMoney(detail.netPaidVnd)}</strong>
                </div>
              </>
            )}
          </div>

          {(detail.productUrl || detail.quoteUrl) && (
            <div style={{ display: 'flex', gap: 16, marginTop: 10, fontSize: 13 }}>
              {detail.productUrl && <a href={detail.productUrl} target="_blank" rel="noreferrer">Mở đường dẫn sản phẩm / đơn hàng ↗</a>}
              {detail.quoteUrl && <a href={detail.quoteUrl} target="_blank" rel="noreferrer">Xem báo giá / chứng từ đính kèm ↗</a>}
            </div>
          )}

          {mode === 'admin' && detail.status === 'PendingApproval' && (
            <div className="acq-item-card" style={{ marginTop: 16, background: '#fff7ed', borderColor: '#fed7aa' }}>
              <strong style={{ fontSize: 14, color: '#9a3412' }}>Khu vực Admin xét duyệt (có thể điều chỉnh số lượng duyệt từng cuốn bên dưới)</strong>
              <label className="acq-field">
                <span>Ghi chú phê duyệt / Lý do từ chối hoặc yêu cầu chỉnh sửa</span>
                <textarea rows={2} value={reviewNote} onChange={(e) => setReviewNote(e.target.value)} placeholder="Nhập nhận xét hoặc lý do (bắt buộc nếu Từ chối / Yêu cầu chỉnh sửa)..." />
              </label>
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                <button type="button" className="acq-btn acq-btn-green" disabled={saving} onClick={() => void handleReview('Approve')}>
                  <CheckCircle2 size={15} /> Phê duyệt phiếu
                </button>
                <button type="button" className="acq-btn acq-btn-warn" disabled={saving} onClick={() => void handleReview('RequestRevision')}>
                  Yêu cầu chỉnh sửa
                </button>
                <button type="button" className="acq-btn acq-btn-danger" disabled={saving} onClick={() => void handleReview('Reject')}>
                  Từ chối phiếu
                </button>
              </div>
            </div>
          )}

          <div className="acq-tabs" style={{ marginTop: 18 }}>
            <button type="button" className={`acq-tab ${detailTab === 'items' ? 'is-active' : ''}`} onClick={() => setDetailTab('items')}>
              Danh sách đầu sách ({detail.items.length})
            </button>
            <button type="button" className={`acq-tab ${detailTab === 'receipts' ? 'is-active' : ''}`} onClick={() => setDetailTab('receipts')}>
              Lịch sử đợt nhận ({detail.receipts.length})
            </button>
            {detail.type === 'Purchase' && (
              <button type="button" className={`acq-tab ${detailTab === 'payments' ? 'is-active' : ''}`} onClick={() => setDetailTab('payments')}>
                Thanh toán & Hoàn tiền ({detail.payments.length})
              </button>
            )}
            <button type="button" className={`acq-tab ${detailTab === 'history' ? 'is-active' : ''}`} onClick={() => setDetailTab('history')}>
              Lịch sử thao tác ({detail.histories.length})
            </button>
          </div>

          {detailLoading ? (
            <p className="acq-empty">Đang tải chi tiết...</p>
          ) : detailTab === 'items' ? (
            <div className="acq-table-wrap" style={{ marginTop: 12 }}>
              <table className="acq-table">
                <thead>
                  <tr>
                    <th>Đầu sách</th>
                    <th>Danh mục</th>
                    <th>Đơn giá (VNĐ)</th>
                    <th>Đề xuất</th>
                    <th>Được duyệt</th>
                    <th>Thực nhận</th>
                    <th>Thiếu / Hủy</th>
                    <th>Còn chờ nhận</th>
                  </tr>
                </thead>
                <tbody>
                  {detail.items.map((item) => (
                    <tr key={item.id}>
                      <td>
                        <strong>{item.bookTitle}</strong>
                        <div style={{ fontSize: 12, color: '#64748b' }}>
                          {[item.author, item.isbn ? `ISBN: ${item.isbn}` : '', item.publisher].filter(Boolean).join(' · ') || '—'}
                        </div>
                        {item.cancelReason && <div style={{ fontSize: 11.5, color: '#b91c1c' }}>Lý do thiếu: {item.cancelReason}</div>}
                      </td>
                      <td>{item.categoryName || '—'}</td>
                      <td>{formatMoney(item.unitPriceVnd)}</td>
                      <td><strong>{item.proposedQuantity}</strong></td>
                      <td>
                        {mode === 'admin' && detail.status === 'PendingApproval' ? (
                          <input
                            type="number"
                            min={0}
                            max={item.proposedQuantity}
                            value={approvalQtyMap[item.id] ?? item.proposedQuantity}
                            onChange={(e) => setApprovalQtyMap((prev) => ({ ...prev, [item.id]: Number(e.target.value) }))}
                            style={{ width: 72, padding: '4px 8px', borderRadius: 6, border: '1px solid #cbd5e1' }}
                          />
                        ) : (
                          <strong>{item.approvedQuantity}</strong>
                        )}
                      </td>
                      <td style={{ color: '#15803d', fontWeight: 700 }}>{item.receivedQuantity}</td>
                      <td style={{ color: item.cancelledQuantity > 0 ? '#b91c1c' : '#64748b', fontWeight: 700 }}>{item.cancelledQuantity}</td>
                      <td>{item.remainingQuantity}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : detailTab === 'receipts' ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginTop: 12 }}>
              {detail.receipts.length === 0 ? (
                <p className="acq-empty">Chưa có đợt tiếp nhận sách nào.</p>
              ) : detail.receipts.map((r) => (
                <article key={r.id} className="acq-item-card">
                  <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                    <strong>Đợt nhận #{r.batchNumber} {r.deliveryNoteCode ? `· Mã phiếu giao: ${r.deliveryNoteCode}` : ''}</strong>
                    <span style={{ fontSize: 12.5, color: '#64748b' }}>Người nhận: {r.receivedByName} · {formatDateTime(r.receivedAt)}</span>
                  </div>
                  {r.notes && <p style={{ margin: 0, fontSize: 13 }}>{r.notes}</p>}
                  {r.proofUrl && <a href={r.proofUrl} target="_blank" rel="noreferrer" style={{ fontSize: 12.5 }}>Xem biên bản / ảnh giao hàng ↗</a>}
                  <table className="acq-table">
                    <thead>
                      <tr><th>Đầu sách</th><th>NCC giao</th><th>Đạt chuẩn (vào kho)</th><th>Hư hỏng</th><th>Giao sai</th><th>Ghi chú</th></tr>
                    </thead>
                    <tbody>
                      {r.items.map((ri) => (
                        <tr key={ri.id}>
                          <td>{ri.bookTitle}</td>
                          <td>{ri.deliveredQuantity}</td>
                          <td style={{ color: '#15803d', fontWeight: 700 }}>{ri.acceptedQuantity}</td>
                          <td style={{ color: ri.damagedQuantity > 0 ? '#b91c1c' : undefined }}>{ri.damagedQuantity}</td>
                          <td style={{ color: ri.wrongItemQuantity > 0 ? '#b91c1c' : undefined }}>{ri.wrongItemQuantity}</td>
                          <td>{ri.notes || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </article>
              ))}
            </div>
          ) : detailTab === 'payments' ? (
            <div className="acq-table-wrap" style={{ marginTop: 12 }}>
              {detail.payments.length === 0 ? (
                <p className="acq-empty">Chưa có giao dịch thanh toán hoặc hoàn tiền nào được ghi nhận.</p>
              ) : (
                <table className="acq-table">
                  <thead>
                    <tr><th>Loại</th><th>Số tiền (VNĐ)</th><th>Hình thức</th><th>Mã tham chiếu</th><th>Ngày giao dịch</th><th>Người ghi nhận</th><th>Chứng từ</th></tr>
                  </thead>
                  <tbody>
                    {detail.payments.map((p) => (
                      <tr key={p.id}>
                        <td>
                          <span className={`acq-badge ${p.paymentType === 'Refund' ? 'acq-pay--refunded' : 'acq-pay--paid'}`}>
                            {p.paymentType === 'Refund' ? 'Hoàn tiền' : 'Thanh toán'}
                          </span>
                        </td>
                        <td><strong>{p.paymentType === 'Refund' ? `-${formatMoney(p.amountVnd)}` : formatMoney(p.amountVnd)}</strong></td>
                        <td>{p.paymentMethod}</td>
                        <td>{p.referenceCode || '—'}</td>
                        <td>{formatDateTime(p.transactionDate)}</td>
                        <td>{p.recordedByName}</td>
                        <td>{p.proofUrl ? <a href={p.proofUrl} target="_blank" rel="noreferrer">Xem chứng từ ↗</a> : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 12 }}>
              {detail.histories.map((h) => (
                <div key={h.id} style={{ padding: '10px 12px', borderRadius: 10, background: '#f8fafc', border: '1px solid #e2e8f0', fontSize: 13 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                    <strong>{h.action}</strong>
                    <span style={{ color: '#64748b', fontSize: 12 }}>{h.actorName} · {formatDateTime(h.createdAt)}</span>
                  </div>
                  {h.note && <p style={{ margin: '4px 0 0', color: '#334155' }}>{h.note}</p>}
                </div>
              ))}
            </div>
          )}
        </section>
      ) : (
        <section className="acq-panel">
          <div className="acq-toolbar">
            <label className="acq-search">
              <Search size={16} />
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Tìm mã phiếu, tiêu đề, nhà cung cấp, website, mã đơn..." />
            </label>
            <select className="acq-select" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="">Tất cả trạng thái phiếu</option>
              {Object.entries(STATUS_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
            <select className="acq-select" value={paymentFilter} onChange={(e) => setPaymentFilter(e.target.value)}>
              <option value="">Tất cả trạng thái thanh toán</option>
              {Object.entries(PAYMENT_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
            <select className="acq-select" value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)}>
              <option value="">Mua sách & Tặng/Biếu</option>
              <option value="Purchase">Mua sách</option>
              <option value="Donation">Tặng / Biếu</option>
            </select>
            <select className="acq-select" value={sourceFilter} onChange={(e) => setSourceFilter(e.target.value)}>
              <option value="">Trong nước & Nước ngoài</option>
              <option value="Domestic">Trong nước</option>
              <option value="Foreign">Nước ngoài</option>
            </select>
          </div>

          {loading ? (
            <p className="acq-empty">Đang tải danh sách yêu cầu nhập sách...</p>
          ) : items.length === 0 ? (
            <p className="acq-empty">Chưa có phiếu nhập sách nào phù hợp với bộ lọc hiện tại.</p>
          ) : (
            <div className="acq-table-wrap">
              <table className="acq-table">
                <thead>
                  <tr>
                    <th>Mã phiếu</th>
                    <th>Tiêu đề & NCC / Nguồn</th>
                    <th>Số lượng (Đề xuất / Duyệt / Nhận)</th>
                    <th>Chi phí (Duyệt / Thực chi)</th>
                    <th>Trạng thái phiếu</th>
                    <th>Thanh toán</th>
                    <th>Thao tác</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((row) => (
                    <tr key={row.id}>
                      <td>
                        <strong>{row.code}</strong>
                        <div style={{ fontSize: 11.5, color: '#64748b' }}>{formatDateTime(row.createdAt)}</div>
                      </td>
                      <td>
                        <strong>{row.title}</strong>
                        <div style={{ fontSize: 12, color: '#64748b', display: 'flex', alignItems: 'center', gap: 5 }}>
                          {row.type === 'Donation' ? (
                            <><Gift size={13} /> Tặng từ: {row.donorName}</>
                          ) : (
                            <><Globe size={13} /> {row.source === 'Foreign' ? 'Nước ngoài' : 'Trong nước'} · {row.supplierName || row.websiteName}</>
                          )}
                        </div>
                      </td>
                      <td>
                        <strong>{row.totalProposedQuantity}</strong> / <strong>{row.totalApprovedQuantity}</strong> / <strong style={{ color: '#15803d' }}>{row.totalReceivedQuantity}</strong>
                        {row.totalCancelledQuantity > 0 && <div style={{ fontSize: 11.5, color: '#b91c1c' }}>Thiếu/Hủy: {row.totalCancelledQuantity}</div>}
                      </td>
                      <td>
                        <div>{row.type === 'Donation' ? '0 đ' : formatMoney(row.approvedTotalVnd || row.estimatedTotalVnd)}</div>
                        <div style={{ fontSize: 11.5, color: '#64748b' }}>Thực chi: {formatMoney(row.netPaidVnd)}</div>
                      </td>
                      <td><span className={`acq-badge acq-badge--${row.status.toLowerCase()}`}>{STATUS_LABELS[row.status] ?? row.status}</span></td>
                      <td>
                        {row.type === 'Donation'
                          ? <span className="acq-badge acq-badge--completed">Không chi phí</span>
                          : <span className={`acq-badge acq-pay--${row.paymentStatus.toLowerCase()}`}>{PAYMENT_LABELS[row.paymentStatus] ?? row.paymentStatus}</span>}
                      </td>
                      <td>
                        <button type="button" className="acq-btn acq-btn-secondary" onClick={() => selectRow(row.id)}>
                          Xem chi tiết
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* Modal: Create / Edit Acquisition Request */}
      {formOpen && (
        <div className="acq-modal-backdrop" role="presentation">
          <div className="acq-modal" role="dialog" aria-modal="true">
            <div className="acq-modal-head">
              <div>
                <h2>{editingId ? 'Chỉnh sửa phiếu đề xuất nhập sách' : formType === 'Donation' ? 'Nhập sách Tặng / Biếu vào kho' : 'Tạo phiếu đề xuất mua sách'}</h2>
                <p style={{ margin: '4px 0 0', fontSize: 12.5, color: '#64748b' }}>
                  {formType === 'Donation'
                    ? 'Sách tặng/biếu nhập thẳng vào kho chờ xếp kệ nhưng bắt buộc khai báo người tặng và lý do.'
                    : 'Quy tắc: 1 phiếu chỉ gắn với 1 nhà cung cấp hoặc 1 website mua hàng duy nhất. Sau khi Admin duyệt sẽ khóa đổi nhà cung cấp.'}
                </p>
              </div>
              <button type="button" className="acq-btn acq-btn-secondary" onClick={() => setFormOpen(false)}><X size={16} /></button>
            </div>

            <div className="acq-form-section">
              <div className="acq-form-section-title">1. Thông tin chung</div>
              <div className="acq-form-grid acq-form-grid--title">
                <label className="acq-field">
                  <span>Tiêu đề đợt nhập *</span>
                  <input value={formTitle} onChange={(e) => setFormTitle(e.target.value)} placeholder="VD: Bổ sung giáo trình CNTT HK1 2026" />
                </label>
                <label className="acq-field">
                  <span>Loại nhập sách</span>
                  <select value={formType} disabled={Boolean(editingId)} onChange={(e) => setFormType(e.target.value as 'Purchase' | 'Donation')}>
                    <option value="Purchase">Mua sách (cần Admin duyệt)</option>
                    <option value="Donation">Sách được tặng / biếu</option>
                  </select>
                </label>
                <label className="acq-field">
                  <span>Mức độ ưu tiên</span>
                  <select value={formPriority} onChange={(e) => setFormPriority(e.target.value)}>
                    <option value="Normal">Bình thường</option>
                    <option value="High">Cao</option>
                    <option value="Urgent">Khẩn cấp</option>
                  </select>
                </label>
              </div>
            </div>

            {formType === 'Donation' ? (
              <div className="acq-form-section">
                <div className="acq-form-section-title">2. Nguồn gốc sách tặng / biếu</div>
                <div className="acq-form-grid">
                  <label className="acq-field">
                    <span>Người / Đơn vị tặng *</span>
                    <input value={formDonorName} onChange={(e) => setFormDonorName(e.target.value)} placeholder="VD: Cựu sinh viên K15 / NXB Giáo dục" />
                  </label>
                  <label className="acq-field">
                    <span>Lý do / Ghi chú tiếp nhận *</span>
                    <input value={formReason} onChange={(e) => setFormReason(e.target.value)} placeholder="VD: Tài trợ sách chuyên ngành cho thư viện" />
                  </label>
                </div>
              </div>
            ) : (
              <>
                <div className="acq-form-section">
                  <div className="acq-form-section-title">2. Nguồn sách &amp; Nhà cung cấp</div>
                  <div className="acq-form-grid">
                    <label className="acq-field">
                      <span>Nguồn sách</span>
                      <select value={formSource} onChange={(e) => setFormSource(e.target.value as 'Domestic' | 'Foreign')}>
                        <option value="Domestic">Trong nước</option>
                        <option value="Foreign">Nước ngoài</option>
                      </select>
                    </label>
                    <label className="acq-field">
                      <span>Hình thức mua hàng</span>
                      <select value={formChannel} onChange={(e) => setFormChannel(e.target.value as typeof formChannel)}>
                        <option value="DirectSupplier">Nhà cung cấp trực tiếp</option>
                        <option value="EcommerceWebsite">Website TMĐT (Amazon, AbeBooks...)</option>
                        <option value="PublisherWebsite">Website nhà sách / NXB (Blackwell's...)</option>
                        <option value="Intermediary">Đơn vị trung gian nhập khẩu</option>
                      </select>
                    </label>
                    <label className="acq-field">
                      <span>Nhà cung cấp / Nhà bán hàng *</span>
                      <input value={formSupplierName} onChange={(e) => setFormSupplierName(e.target.value)} placeholder="VD: Fahasa / Amazon / Blackwell's" />
                    </label>
                    <label className="acq-field">
                      <span>Quốc gia người bán</span>
                      <input value={formSellerCountry} onChange={(e) => setFormSellerCountry(e.target.value)} placeholder="VD: Việt Nam / Mỹ / Anh" />
                    </label>
                  </div>

                  {(formSource === 'Foreign' || formChannel === 'EcommerceWebsite' || formChannel === 'PublisherWebsite') && (
                    <div className="acq-form-grid">
                      <label className="acq-field">
                        <span>Tên Website / Nền tảng</span>
                        <input value={formWebsiteName} onChange={(e) => setFormWebsiteName(e.target.value)} placeholder="VD: Amazon.com / Blackwells.co.uk" />
                      </label>
                      <label className="acq-field">
                        <span>Mã đơn hàng (nếu có)</span>
                        <input value={formOrderCode} onChange={(e) => setFormOrderCode(e.target.value)} placeholder="VD: AMZ-2026-9912" />
                      </label>
                      <label className="acq-field acq-col-span-2">
                        <span>Đường dẫn sản phẩm / đơn hàng</span>
                        <input value={formProductUrl} onChange={(e) => setFormProductUrl(e.target.value)} placeholder="https://..." />
                      </label>
                    </div>
                  )}
                </div>

                <div className="acq-form-section">
                  <div className="acq-form-section-title">3. Chi phí dự kiến &amp; Báo giá</div>
                  <div className={`acq-form-grid ${formCurrency !== 'VND' ? 'acq-form-grid--4' : 'acq-form-grid--3'}`}>
                    <label className="acq-field">
                      <span>Loại tiền thanh toán</span>
                      <select value={formCurrency} onChange={(e) => { setFormCurrency(e.target.value); if (e.target.value === 'VND') setFormExchangeRate(1); }}>
                        <option value="VND">VNĐ</option>
                        <option value="USD">USD</option>
                        <option value="EUR">EUR</option>
                        <option value="GBP">GBP</option>
                      </select>
                    </label>
                    {formCurrency !== 'VND' && (
                      <label className="acq-field">
                        <span>Tỷ giá sang VNĐ</span>
                        <input type="number" min={1} value={formExchangeRate} onChange={(e) => setFormExchangeRate(Number(e.target.value))} />
                      </label>
                    )}
                    <label className="acq-field">
                      <span>Phí vận chuyển ({formCurrency})</span>
                      <input type="number" min={0} value={formShippingFee} onChange={(e) => setFormShippingFee(Number(e.target.value))} />
                    </label>
                    <label className="acq-field">
                      <span>Thuế / phí nhập khẩu ({formCurrency})</span>
                      <input type="number" min={0} value={formTaxFee} onChange={(e) => setFormTaxFee(Number(e.target.value))} />
                    </label>
                  </div>

                  <div className="acq-form-grid acq-form-grid--reason">
                    <label className="acq-field">
                      <span>Lý do đề xuất nhập sách</span>
                      <input value={formReason} onChange={(e) => setFormReason(e.target.value)} placeholder="VD: Kỳ trước 50 lượt mượn, đề xuất nhập dự phòng 65 cuốn" />
                    </label>
                    <div className="acq-field">
                      <span>Đính kèm báo giá (ảnh / PDF)</span>
                      <div className="acq-upload-box">
                        <label className="acq-btn acq-btn-secondary acq-upload-btn">
                          <Upload size={14} /> {formQuoteUrl ? 'Đổi tệp báo giá' : 'Tải tệp báo giá'}
                          <input type="file" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void handleUploadFile(f, setFormQuoteUrl); }} />
                        </label>
                        {formQuoteUrl && (
                          <a href={formQuoteUrl} target="_blank" rel="noreferrer" style={{ fontSize: 12, whiteSpace: 'nowrap', fontWeight: 600 }}>
                            Xem ↗
                          </a>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              </>
            )}

            <div className="acq-form-section">
              <div className="acq-form-section-title">
                <span>{formType === 'Donation' ? '3' : '4'}. Danh sách đầu sách ({formItems.length})</span>
                <button type="button" className="acq-btn acq-btn-secondary" onClick={() => setFormItems((prev) => [...prev, emptyDraftItem()])}>
                  <Plus size={14} /> Thêm đầu sách
                </button>
              </div>

              {formItems.map((it, idx) => {
                const lineTotalVnd = Math.round((Number(it.proposedQuantity) || 0) * (Number(it.unitPrice) || 0) * (formCurrency === 'VND' ? 1 : (Number(formExchangeRate) || 1)));
                return (
                  <div className="acq-item-card" key={idx}>
                    <div className="acq-item-card-head">
                      <strong style={{ fontSize: 13, color: '#0f172a' }}>Đầu sách #{idx + 1}</strong>
                      {formItems.length > 1 && (
                        <button type="button" className="acq-btn acq-btn-danger" onClick={() => setFormItems((prev) => prev.filter((_, i) => i !== idx))}>
                          <Trash2 size={13} /> Xóa
                        </button>
                      )}
                    </div>

                    <div className="acq-form-grid">
                      <label className="acq-field">
                        <span>Sách có sẵn trong kho (tùy chọn)</span>
                        <select
                          value={it.bookId}
                          onChange={(e) => {
                            const chosen = books.find((b) => b.id === e.target.value);
                            setFormItems((prev) => prev.map((row, i) => i === idx ? {
                              ...row,
                              bookId: e.target.value,
                              bookTitle: chosen ? chosen.title : row.bookTitle,
                              isbn: chosen?.isbn || row.isbn,
                            } : row));
                          }}
                        >
                          <option value="">— Tạo đầu sách mới —</option>
                          {books.map((b) => <option key={b.id} value={b.id}>{b.code} · {b.title}</option>)}
                        </select>
                      </label>
                      <label className="acq-field">
                        <span>Tên sách *</span>
                        <input value={it.bookTitle} placeholder="Nhập tên sách..." onChange={(e) => setFormItems((prev) => prev.map((r, i) => i === idx ? { ...r, bookTitle: e.target.value } : r))} />
                      </label>
                    </div>

                    <div className="acq-form-grid acq-form-grid--3">
                      <label className="acq-field">
                        <span>Danh mục</span>
                        <select value={it.categoryId} onChange={(e) => setFormItems((prev) => prev.map((r, i) => i === idx ? { ...r, categoryId: e.target.value } : r))}>
                          <option value="">Chọn danh mục...</option>
                          {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                        </select>
                      </label>
                      <label className="acq-field">
                        <span>Tác giả</span>
                        <input value={it.author} placeholder="VD: Robert C. Martin" onChange={(e) => setFormItems((prev) => prev.map((r, i) => i === idx ? { ...r, author: e.target.value } : r))} />
                      </label>
                      <label className="acq-field">
                        <span>ISBN</span>
                        <input value={it.isbn} placeholder="VD: 978-0134494166" onChange={(e) => setFormItems((prev) => prev.map((r, i) => i === idx ? { ...r, isbn: e.target.value } : r))} />
                      </label>
                    </div>

                    <div className={`acq-form-grid ${formType === 'Purchase' ? 'acq-form-grid--3' : ''}`}>
                      <label className="acq-field">
                        <span>{formType === 'Donation' ? 'Số lượng tiếp nhận *' : 'Số lượng đề xuất *'}</span>
                        <input type="number" min={1} max={500} value={it.proposedQuantity} onChange={(e) => setFormItems((prev) => prev.map((r, i) => i === idx ? { ...r, proposedQuantity: Number(e.target.value) } : r))} />
                      </label>
                      {formType === 'Purchase' && (
                        <>
                          <label className="acq-field">
                            <span>Đơn giá dự kiến ({formCurrency})</span>
                            <input type="number" min={0} value={it.unitPrice} onChange={(e) => setFormItems((prev) => prev.map((r, i) => i === idx ? { ...r, unitPrice: Number(e.target.value) } : r))} />
                          </label>
                          <div className="acq-field">
                            <span>Thành tiền dự kiến (VNĐ)</span>
                            <div className="acq-field-static">{formatMoney(lineTotalVnd)}</div>
                          </div>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {formType === 'Purchase' && (
              <div className="acq-total-bar">
                <span>Tổng chi phí dự kiến (đã gồm phí ship &amp; thuế, quy đổi VNĐ)</span>
                <span style={{ fontSize: 17, color: '#ea580c' }}>{formatMoney(estimatedFormTotal)}</span>
              </div>
            )}

            <div className="acq-modal-footer">
              <button type="button" className="acq-btn acq-btn-secondary" onClick={() => setFormOpen(false)}>Hủy</button>
              {formType === 'Donation' ? (
                <button type="button" className="acq-btn acq-btn-green" disabled={saving} onClick={() => void handleSaveRequest(true)}>
                  Xác nhận nhập sách tặng vào kho
                </button>
              ) : (
                <>
                  <button type="button" className="acq-btn acq-btn-secondary" disabled={saving} onClick={() => void handleSaveRequest(false)}>
                    Lưu bản nháp
                  </button>
                  <button type="button" className="acq-btn acq-btn-primary" disabled={saving} onClick={() => void handleSaveRequest(true)}>
                    <Send size={15} /> Lưu & Gửi Admin duyệt
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal: Admin Record Payment / Refund */}
      {payOpen && detail && (
        <div className="acq-modal-backdrop" role="presentation">
          <form className="acq-modal" style={{ maxWidth: 560 }} onSubmit={(e) => void handleRecordPayment(e)}>
            <div className="acq-modal-head">
              <h2>{payType === 'Payment' ? 'Ghi nhận thanh toán nhập sách' : 'Ghi nhận hoàn tiền từ nhà cung cấp'}</h2>
              <button type="button" className="acq-btn acq-btn-secondary" onClick={() => setPayOpen(false)}><X size={16} /></button>
            </div>
            <label className="acq-field">
              <span>Số tiền (VNĐ) *</span>
              <input type="number" min={1} required value={payAmountVnd} onChange={(e) => setPayAmountVnd(Number(e.target.value))} />
            </label>
            <label className="acq-field">
              <span>Hình thức</span>
              <input value={payMethod} onChange={(e) => setPayMethod(e.target.value)} />
            </label>
            <label className="acq-field">
              <span>Mã giao dịch / Số hóa đơn</span>
              <input value={payRef} onChange={(e) => setPayRef(e.target.value)} placeholder="VD: UNC-2026-001" />
            </label>
            <label className="acq-field">
              <span>Đính kèm hóa đơn / chứng từ hoàn tiền</span>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <label className="acq-btn acq-btn-secondary" style={{ cursor: 'pointer' }}>
                  <Upload size={14} /> Chọn tệp
                  <input type="file" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void handleUploadFile(f, setPayProofUrl); }} />
                </label>
                {payProofUrl && <a href={payProofUrl} target="_blank" rel="noreferrer" style={{ fontSize: 12 }}>Đã đính kèm ↗</a>}
              </div>
            </label>
            <label className="acq-field">
              <span>Ghi chú</span>
              <textarea rows={2} value={payNotes} onChange={(e) => setPayNotes(e.target.value)} />
            </label>
            <div className="acq-modal-footer">
              <button type="button" className="acq-btn acq-btn-secondary" onClick={() => setPayOpen(false)}>Đóng</button>
              <button type="submit" className="acq-btn acq-btn-green" disabled={saving}>Xác nhận lưu</button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Librarian Receive Batch */}
      {receiveOpen && detail && (
        <div className="acq-modal-backdrop" role="presentation">
          <form className="acq-modal" onSubmit={(e) => void handleReceiveBatch(e)}>
            <div className="acq-modal-head">
              <div>
                <h2>Tiếp nhận đợt hàng #{detail.receipts.length + 1} — {detail.code}</h2>
                <p style={{ margin: '4px 0 0', fontSize: 12.5, color: '#64748b' }}>
                  Chỉ các cuốn <strong>Đạt chuẩn</strong> mới được tạo bản sao và đưa vào kho. Sách hư hỏng / giao sai chỉ ghi nhận để đối chiếu, không nhập kho.
                </p>
              </div>
              <button type="button" className="acq-btn acq-btn-secondary" onClick={() => setReceiveOpen(false)}><X size={16} /></button>
            </div>
            <div className="acq-form-grid">
              <label className="acq-field">
                <span>Mã phiếu giao hàng</span>
                <input value={deliveryCode} onChange={(e) => setDeliveryCode(e.target.value)} placeholder="VD: GH-2026-01" />
              </label>
              <label className="acq-field">
                <span>Đính kèm biên bản / ảnh kiểm hàng</span>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <label className="acq-btn acq-btn-secondary" style={{ cursor: 'pointer' }}>
                    <Upload size={14} /> Chọn tệp
                    <input type="file" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void handleUploadFile(f, setReceiveProofUrl); }} />
                  </label>
                  {receiveProofUrl && <a href={receiveProofUrl} target="_blank" rel="noreferrer" style={{ fontSize: 12 }}>Đã đính kèm ↗</a>}
                </div>
              </label>
            </div>
            <div className="acq-table-wrap">
              <table className="acq-table">
                <thead>
                  <tr><th>Đầu sách</th><th>Còn chờ nhận</th><th>NCC giao</th><th>Đạt chuẩn (vào kho)</th><th>Hư hỏng</th><th>Giao sai</th></tr>
                </thead>
                <tbody>
                  {detail.items.filter((i) => i.remainingQuantity > 0).map((item) => {
                    const row = receiveRows[item.id] ?? { delivered: 0, accepted: 0, damaged: 0, wrong: 0, notes: '' };
                    return (
                      <tr key={item.id}>
                        <td><strong>{item.bookTitle}</strong></td>
                        <td>{item.remainingQuantity}</td>
                        <td><input type="number" min={0} style={{ width: 68 }} value={row.delivered} onChange={(e) => setReceiveRows((p) => ({ ...p, [item.id]: { ...row, delivered: Number(e.target.value) } }))} /></td>
                        <td><input type="number" min={0} max={item.remainingQuantity} style={{ width: 68 }} value={row.accepted} onChange={(e) => setReceiveRows((p) => ({ ...p, [item.id]: { ...row, accepted: Number(e.target.value) } }))} /></td>
                        <td><input type="number" min={0} style={{ width: 68 }} value={row.damaged} onChange={(e) => setReceiveRows((p) => ({ ...p, [item.id]: { ...row, damaged: Number(e.target.value) } }))} /></td>
                        <td><input type="number" min={0} style={{ width: 68 }} value={row.wrong} onChange={(e) => setReceiveRows((p) => ({ ...p, [item.id]: { ...row, wrong: Number(e.target.value) } }))} /></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <label className="acq-field">
              <span>Ghi chú đợt nhận</span>
              <textarea rows={2} value={receiveNotes} onChange={(e) => setReceiveNotes(e.target.value)} placeholder="Ghi nhận tình trạng gói hàng, thiếu/hư hỏng nếu có..." />
            </label>
            <div className="acq-modal-footer">
              <button type="button" className="acq-btn acq-btn-secondary" onClick={() => setReceiveOpen(false)}>Hủy</button>
              <button type="submit" className="acq-btn acq-btn-green" disabled={saving}>Xác nhận tiếp nhận & Nhập kho</button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Finish Receiving (Shortage / Partial Completion) */}
      {finishOpen && detail && (
        <div className="acq-modal-backdrop" role="presentation">
          <form className="acq-modal" style={{ maxWidth: 520 }} onSubmit={(e) => void handleFinishReceiving(e)}>
            <div className="acq-modal-head">
              <h2>Kết thúc nhận hàng (Hoàn tất một phần)</h2>
              <button type="button" className="acq-btn acq-btn-secondary" onClick={() => setFinishOpen(false)}><X size={16} /></button>
            </div>
            <p style={{ margin: 0, fontSize: 13.5, color: '#334155' }}>
              Các cuốn sách chưa nhận sẽ được đánh dấu là <strong>Hết hàng / Không cung ứng được</strong>. Nếu Admin đã thanh toán trước cho phần thiếu này, hệ thống sẽ tự động chuyển trạng thái thanh toán sang <strong>Chờ hoàn tiền</strong> và bạn có thể bấm <strong>Tạo phiếu mua bù</strong> ngay sau đó.
            </p>
            <label className="acq-field">
              <span>Lý do kết thúc sớm / thiếu hàng *</span>
              <textarea rows={3} required value={finishReason} onChange={(e) => setFinishReason(e.target.value)} />
            </label>
            <div className="acq-modal-footer">
              <button type="button" className="acq-btn acq-btn-secondary" onClick={() => setFinishOpen(false)}>Hủy</button>
              <button type="submit" className="acq-btn acq-btn-warn" disabled={saving}>Xác nhận kết thúc nhận hàng</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

export default BookAcquisitionPage;
