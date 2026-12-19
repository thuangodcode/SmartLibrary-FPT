import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  Bell,
  CheckCircle2,
  CreditCard,
  ExternalLink,
  Gift,
  Globe,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  PackageCheck,
  Plus,
  RefreshCw,
  Search,
  Send,
  ShoppingCart,
  Trash2,
  Upload,
  Wallet,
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
  message?: string;
}

interface AcquisitionSummary {
  totalCount: number;
  booksReceivedThisMonth: number;
  approvedCostThisMonthVnd: number;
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
  paymentTerms: 'Prepay' | 'PayAfterInspection';
  createdById?: string;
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
  description?: string | null;
  coverImageUrl?: string | null;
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
  totalFundTransferredVnd: number;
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
  fundHandovers: Array<{
    id: string;
    amountVnd: number;
    paymentMethod: 'Cash' | 'BankTransfer';
    referenceCode?: string | null;
    proofUrl?: string | null;
    notes?: string | null;
    handedOverAt: string;
    adminName: string;
    librarianName: string;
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
  coverImageUrl?: string | null;
  description?: string | null;
  publishedYear?: number | null;
  price?: number | null;
  language?: string;
  customFields?: Record<string, string>;
  authorNames?: string[];
  categoryIds?: string[];
  totalCopies?: number;
}

interface SupplierOption {
  id: string;
  name: string;
  country: string;
  websiteUrl: string;
  channel: 'DirectSupplier' | 'EcommerceWebsite' | 'PublisherWebsite' | 'Intermediary';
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
  description: string;
  coverImageUrl: string;
  proposedQuantity: number;
  unitPrice: number;
  notes: string;
}

interface DemoAcquisitionSample {
  id: string;
  requestTitle: string;
  bookTitle: string;
  author: string;
  isbn: string;
  publisher: string;
  year: number;
  quantity: number;
  unitPrice: number;
  language: string;
  priority: 'Normal' | 'High' | 'Urgent';
  source: 'Domestic' | 'Foreign';
  channel: SupplierOption['channel'];
  currency: 'VND' | 'USD' | 'EUR' | 'GBP';
  exchangeRate: number;
  shippingFee: number;
  taxFee: number;
  reason: string;
  type: 'Purchase' | 'Donation';
  donorName: string;
  country: string;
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
  InTransit: 'Đang vận chuyển',
  WaitingSupplement: 'Đang chờ bổ sung',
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
  }).format(new Date(iso)) + ` ${new Intl.DateTimeFormat('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(new Date(iso))}`;
};

const formatPreciseDateTime = (iso?: string | null) => {
  if (!iso) return '—';
  return new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).format(new Date(iso));
};

const ACQUISITION_PAGE_SIZE = 10;
const DEMO_SAMPLE_STORAGE_KEY = 'smartlibrary-used-acquisition-demo-samples-v2';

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
  description: '',
  coverImageUrl: '',
  proposedQuantity: 10,
  unitPrice: 120000,
  notes: '',
});

const normalizeBookSearch = (value: string) => value
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .replace(/đ/gi, 'd')
  .toLocaleLowerCase('vi')
  .trim();

const DEMO_ACQUISITION_SAMPLES: DemoAcquisitionSample[] = [
  { id: 'demo-01', requestTitle: 'Bổ sung sách về đô thị bền vững', bookTitle: 'Thành phố biết thở: thiết kế đô thị cho tương lai', author: 'Lê An Nhiên', isbn: '9786043982101', publisher: 'Tri Thức Mở', year: 2025, quantity: 12, unitPrice: 186000, language: 'vi', priority: 'High', source: 'Domestic', channel: 'DirectSupplier', currency: 'VND', exchangeRate: 1, shippingFee: 45000, taxFee: 0, reason: 'Phục vụ học phần quy hoạch xanh và phát triển đô thị.', type: 'Purchase', donorName: '', country: 'Việt Nam' },
  { id: 'demo-02', requestTitle: 'Tủ sách dữ liệu khí hậu', bookTitle: 'Reading Climate: A Field Guide to Local Data', author: 'Mira Solberg', isbn: '9780262048125', publisher: 'Northwind Academic', year: 2024, quantity: 8, unitPrice: 34, language: 'en', priority: 'Normal', source: 'Foreign', channel: 'PublisherWebsite', currency: 'USD', exchangeRate: 25450, shippingFee: 12, taxFee: 0, reason: 'Bổ sung tài liệu tham khảo cho nhóm nghiên cứu môi trường.', type: 'Purchase', donorName: '', country: 'Hoa Kỳ' },
  { id: 'demo-03', requestTitle: 'Sách kỹ năng lưu trữ ký ức số', bookTitle: 'Kho lưu trữ của ngày mai', author: 'Phạm Minh Khuê', isbn: '9786043982118', publisher: 'Mạch Nguồn', year: 2026, quantity: 15, unitPrice: 142000, language: 'vi', priority: 'Normal', source: 'Domestic', channel: 'DirectSupplier', currency: 'VND', exchangeRate: 1, shippingFee: 30000, taxFee: 0, reason: 'Độc giả ngành truyền thông thường xuyên tra cứu chủ đề lưu trữ số.', type: 'Purchase', donorName: '', country: 'Việt Nam' },
  { id: 'demo-04', requestTitle: 'Tài liệu nhập môn thiết kế âm thanh', bookTitle: 'Sound Sketches for Small Studios', author: 'Noah Bell', isbn: '9781916214073', publisher: 'Copper Finch Press', year: 2023, quantity: 6, unitPrice: 28, language: 'en', priority: 'High', source: 'Foreign', channel: 'EcommerceWebsite', currency: 'GBP', exchangeRate: 32300, shippingFee: 9, taxFee: 2, reason: 'Phục vụ phòng lab sản xuất podcast và nội dung số.', type: 'Purchase', donorName: '', country: 'Vương quốc Anh' },
  { id: 'demo-05', requestTitle: 'Tặng bộ sách vườn trường', bookTitle: 'Khu vườn nhỏ của những ý tưởng lớn', author: 'Nguyễn Lam Chi', isbn: '9786043982125', publisher: 'Lá Non', year: 2025, quantity: 20, unitPrice: 0, language: 'vi', priority: 'Normal', source: 'Domestic', channel: 'DirectSupplier', currency: 'VND', exchangeRate: 1, shippingFee: 0, taxFee: 0, reason: 'Tặng cho chương trình đọc sách và chăm sóc vườn sinh thái.', type: 'Donation', donorName: 'Câu lạc bộ Cựu sinh viên FPT Green', country: 'Việt Nam' },
  { id: 'demo-06', requestTitle: 'Mở rộng tài liệu về vật liệu tuần hoàn', bookTitle: 'Second Life Materials: Making More with Less', author: 'Aiko Tanaka', isbn: '9784802512438', publisher: 'Kogane Design Books', year: 2024, quantity: 7, unitPrice: 22, language: 'ja', priority: 'Urgent', source: 'Foreign', channel: 'Intermediary', currency: 'USD', exchangeRate: 25450, shippingFee: 8, taxFee: 1, reason: 'Bổ sung tài liệu cho đồ án thiết kế sản phẩm tuần hoàn.', type: 'Purchase', donorName: '', country: 'Nhật Bản' },
  { id: 'demo-07', requestTitle: 'Bổ sung sách kể chuyện bằng bản đồ', bookTitle: 'Bản đồ kể chuyện: từ dữ liệu đến trải nghiệm', author: 'Vũ Hải Đăng', isbn: '9786043982132', publisher: 'Đường Chân Trời', year: 2026, quantity: 10, unitPrice: 215000, language: 'vi', priority: 'High', source: 'Domestic', channel: 'PublisherWebsite', currency: 'VND', exchangeRate: 1, shippingFee: 25000, taxFee: 0, reason: 'Hỗ trợ môn trực quan hóa dữ liệu và thiết kế trải nghiệm.', type: 'Purchase', donorName: '', country: 'Việt Nam' },
  { id: 'demo-08', requestTitle: 'Tủ sách tư duy hệ thống', bookTitle: 'Small Systems, Unexpected Futures', author: 'Rafael Costa', isbn: '9781788169242', publisher: 'Juniper House', year: 2022, quantity: 9, unitPrice: 24, language: 'en', priority: 'Normal', source: 'Foreign', channel: 'EcommerceWebsite', currency: 'EUR', exchangeRate: 27800, shippingFee: 14, taxFee: 0, reason: 'Độc giả cần thêm ví dụ ứng dụng tư duy hệ thống trong quản lý.', type: 'Purchase', donorName: '', country: 'Đức' },
  { id: 'demo-09', requestTitle: 'Sách thực hành làm phim tài liệu ngắn', bookTitle: 'Một phút trước ống kính', author: 'Đặng Ngọc Hà', isbn: '9786043982149', publisher: 'Bụi Studio Books', year: 2025, quantity: 11, unitPrice: 168000, language: 'vi', priority: 'Normal', source: 'Domestic', channel: 'DirectSupplier', currency: 'VND', exchangeRate: 1, shippingFee: 35000, taxFee: 0, reason: 'Phục vụ câu lạc bộ phim và môn kể chuyện đa phương tiện.', type: 'Purchase', donorName: '', country: 'Việt Nam' },
  { id: 'demo-10', requestTitle: 'Tặng sách khoa học vui cho thiếu nhi', bookTitle: 'Những câu hỏi bay qua mái nhà', author: 'Trần Nhật Vy', isbn: '9786043982156', publisher: 'Mầm Sáng', year: 2024, quantity: 18, unitPrice: 0, language: 'vi', priority: 'High', source: 'Domestic', channel: 'DirectSupplier', currency: 'VND', exchangeRate: 1, shippingFee: 0, taxFee: 0, reason: 'Tặng cho ngày hội đọc sách cộng đồng cuối học kỳ.', type: 'Donation', donorName: 'Nhóm thiện nguyện Mỗi Trang Sách', country: 'Việt Nam' },
  { id: 'demo-11', requestTitle: 'Bổ sung cẩm nang thiết kế dịch vụ', bookTitle: 'Service Blueprints for Everyday Problems', author: 'Clara Jensen', isbn: '9789462087898', publisher: 'Studio Fieldnotes', year: 2025, quantity: 5, unitPrice: 39, language: 'en', priority: 'Urgent', source: 'Foreign', channel: 'PublisherWebsite', currency: 'EUR', exchangeRate: 27800, shippingFee: 11, taxFee: 3, reason: 'Dùng cho workshop cải tiến hành trình người dùng thư viện.', type: 'Purchase', donorName: '', country: 'Pháp' },
  { id: 'demo-12', requestTitle: 'Sách chuyên đề nông nghiệp thông minh', bookTitle: 'Canh tác chính xác cho trang trại nhỏ', author: 'Đỗ Quang Phúc', isbn: '9786043982163', publisher: 'Nông Nghiệp Mới', year: 2023, quantity: 13, unitPrice: 124000, language: 'vi', priority: 'Normal', source: 'Domestic', channel: 'DirectSupplier', currency: 'VND', exchangeRate: 1, shippingFee: 40000, taxFee: 0, reason: 'Bổ sung tài liệu liên ngành công nghệ và nông nghiệp.', type: 'Purchase', donorName: '', country: 'Việt Nam' },
  { id: 'demo-13', requestTitle: 'Tặng bộ sách nghệ thuật gấp giấy', bookTitle: 'Paper Worlds: Origami Beyond the Crane', author: 'Yuna Mori', isbn: '9784416623171', publisher: 'Hoshi Craft', year: 2021, quantity: 10, unitPrice: 0, language: 'ja', priority: 'Normal', source: 'Foreign', channel: 'Intermediary', currency: 'VND', exchangeRate: 1, shippingFee: 0, taxFee: 0, reason: 'Tặng cho không gian sáng tạo và hoạt động thủ công cuối tuần.', type: 'Donation', donorName: 'Cựu sinh viên FPT tại Tokyo', country: 'Nhật Bản' },
  { id: 'demo-14', requestTitle: 'Tủ sách an toàn số cho gia đình', bookTitle: 'Không gian mạng an toàn từ những điều nhỏ', author: 'Lương Bảo Trâm', isbn: '9786043982170', publisher: 'Nhịp Số', year: 2026, quantity: 16, unitPrice: 99000, language: 'vi', priority: 'High', source: 'Domestic', channel: 'PublisherWebsite', currency: 'VND', exchangeRate: 1, shippingFee: 20000, taxFee: 0, reason: 'Phục vụ hoạt động hướng dẫn kỹ năng số cho sinh viên năm nhất.', type: 'Purchase', donorName: '', country: 'Việt Nam' },
  { id: 'demo-15', requestTitle: 'Tài liệu về bảo tồn ngôn ngữ địa phương', bookTitle: 'Voices at the Edge of the Map', author: 'Samira Haddad', isbn: '9780857428913', publisher: 'Blue Heron Academic', year: 2022, quantity: 4, unitPrice: 31, language: 'en', priority: 'Normal', source: 'Foreign', channel: 'EcommerceWebsite', currency: 'GBP', exchangeRate: 32300, shippingFee: 7, taxFee: 1, reason: 'Bổ sung nguồn nghiên cứu cho nhóm ngôn ngữ học ứng dụng.', type: 'Purchase', donorName: '', country: 'Vương quốc Anh' },
  { id: 'demo-16', requestTitle: 'Sách thực hành phục hồi sau kiệt sức', bookTitle: 'Nghỉ một nhịp để đi xa hơn', author: 'Bùi Khánh Linh', isbn: '9786043982187', publisher: 'An Yên', year: 2025, quantity: 14, unitPrice: 156000, language: 'vi', priority: 'Normal', source: 'Domestic', channel: 'DirectSupplier', currency: 'VND', exchangeRate: 1, shippingFee: 30000, taxFee: 0, reason: 'Đáp ứng nhu cầu tài liệu về sức khỏe tinh thần và cân bằng học tập.', type: 'Purchase', donorName: '', country: 'Việt Nam' },
  { id: 'demo-17', requestTitle: 'Bổ sung atlas sinh học biển', bookTitle: 'A Pocket Atlas of Tidal Life', author: 'Theo March', isbn: '9781911668422', publisher: 'Tidepool Editions', year: 2024, quantity: 6, unitPrice: 27, language: 'en', priority: 'High', source: 'Foreign', channel: 'PublisherWebsite', currency: 'USD', exchangeRate: 25450, shippingFee: 10, taxFee: 0, reason: 'Phục vụ học phần sinh thái biển và dự án quan trắc ven bờ.', type: 'Purchase', donorName: '', country: 'Hoa Kỳ' },
  { id: 'demo-18', requestTitle: 'Tặng sách ảnh kiến trúc bản địa', bookTitle: 'Mái hiên và mùa gió', author: 'Hồ Gia Bảo', isbn: '9786043982194', publisher: 'Hiên Nhà', year: 2023, quantity: 8, unitPrice: 0, language: 'vi', priority: 'Normal', source: 'Domestic', channel: 'DirectSupplier', currency: 'VND', exchangeRate: 1, shippingFee: 0, taxFee: 0, reason: 'Bổ sung tư liệu hình ảnh cho sinh viên kiến trúc và nhiếp ảnh.', type: 'Donation', donorName: 'Kiến trúc sư Hồ Gia Bảo', country: 'Việt Nam' },
  { id: 'demo-19', requestTitle: 'Sách nhập môn chế tạo robot mềm', bookTitle: 'Soft Machines for Curious Makers', author: 'Inez Park', isbn: '9781492087812', publisher: 'Makers Orbit', year: 2025, quantity: 7, unitPrice: 42, language: 'en', priority: 'Urgent', source: 'Foreign', channel: 'EcommerceWebsite', currency: 'USD', exchangeRate: 25450, shippingFee: 16, taxFee: 2, reason: 'Bổ sung học liệu cho câu lạc bộ robotics và phòng chế tạo.', type: 'Purchase', donorName: '', country: 'Hoa Kỳ' },
  { id: 'demo-20', requestTitle: 'Bổ sung sách về ký ức và âm nhạc', bookTitle: 'Giai điệu còn lại sau cơn mưa', author: 'Mai Thảo Nguyên', isbn: '9786043982200', publisher: 'Sông Nhỏ', year: 2026, quantity: 9, unitPrice: 173000, language: 'vi', priority: 'Normal', source: 'Domestic', channel: 'DirectSupplier', currency: 'VND', exchangeRate: 1, shippingFee: 25000, taxFee: 0, reason: 'Tạo góc đọc liên ngành giữa âm nhạc, tâm lý và ký ức.', type: 'Purchase', donorName: '', country: 'Việt Nam' },
];

const demoCoverDataUrl = (title: string, index: number) => {
  const colors = ['#0f766e', '#7c3aed', '#c2410c', '#1d4ed8', '#be123c'];
  const safeTitle = title.replace(/[<>&"']/g, ' ');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="480" viewBox="0 0 320 480"><rect width="320" height="480" fill="${colors[index % colors.length]}"/><path d="M24 24h272v432H24z" fill="none" stroke="#ffffff" stroke-opacity=".55" stroke-width="2"/><text x="42" y="110" fill="#fff" font-family="Arial,sans-serif" font-size="15" letter-spacing="3">SMARTLIBRARY · DEMO</text><text x="42" y="215" fill="#fff" font-family="Arial,sans-serif" font-size="25" font-weight="700">${safeTitle.slice(0, 32)}</text><text x="42" y="420" fill="#fff" font-family="Arial,sans-serif" font-size="14">BÌA SÁCH DỮ LIỆU MẪU</text></svg>`;
  const svgBytes = new TextEncoder().encode(svg);
  let binary = '';
  svgBytes.forEach((byte) => { binary += String.fromCharCode(byte); });
  return `data:image/svg+xml;base64,${btoa(binary)}`;
};

interface Props {
  mode: 'librarian' | 'admin';
}

const workflowStages = [
  { status: 'Draft', label: 'Tạo đơn' },
  { status: 'PendingApproval', label: 'Gửi duyệt' },
  { status: 'Review', label: 'Admin xem xét' },
  { status: 'Approved', label: 'Đã phê duyệt' },
  { status: 'InTransit', label: 'Đang vận chuyển' },
  { status: 'Completed', label: 'Đã hoàn tất' },
];

const AcquisitionWorkflow: React.FC<{ detail: AcquisitionDetail }> = ({ detail }) => {
  const activeIndex = detail.status === 'PendingApproval' ? 2
    : detail.status === 'Receiving' || detail.status === 'WaitingSupplement' ? 4
      : detail.status === 'PartiallyCompleted' ? 5
        : Math.max(0, workflowStages.findIndex((stage) => stage.status === detail.status));
  const stageHistory = new Map<string, AcquisitionDetail["histories"][number]>();
  detail.histories.forEach((entry) => {
    if (entry.toStatus) stageHistory.set(entry.toStatus, entry);
  });
  return <section className="acq-workflow">
    <div className="acq-workflow-heading"><strong>Quy trình xử lý đề xuất nhập sách</strong><span>Theo dõi trạng thái và tiến độ xử lý của phiếu</span></div>
    <div className="acq-workflow-track">{workflowStages.map((stage, index) => {
      const isActive = index === activeIndex;
      const isDone = index < activeIndex;
      const history = stageHistory.get(stage.status);
      return <div key={stage.status} className={`acq-workflow-step${isDone ? ' is-done' : ''}${isActive ? ' is-current' : ''}`}>
        <span className="acq-workflow-dot">{isDone ? '✓' : index + 1}</span>
        <strong>{stage.label}</strong>
        {history && <small>{formatDateTime(history.createdAt)} · {history.actorName}</small>}
      </div>;
    })}</div>
  </section>;
};
const BookAcquisitionPage: React.FC<Props> = ({ mode }) => {
  const currentUserId = useAuthStore((state) => state.user?.id);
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
  const [statusFilter, setStatusFilter] = useState(() => searchParams.get('status') || '');
  const [paymentFilter, setPaymentFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [sourceFilter, setSourceFilter] = useState('');
  const [page, setPage] = useState(1);

  const [selectedId, setSelectedId] = useState<string | null>(() => searchParams.get('id'));
  const [detail, setDetail] = useState<AcquisitionDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailTab, setDetailTab] = useState<'items' | 'receipts' | 'payments' | 'history'>('items');

  const [categories, setCategories] = useState<CategoryOption[]>([]);
  const [books, setBooks] = useState<BookOption[]>([]);
  const [bookMetadata, setBookMetadata] = useState<Record<string, BookOption>>({});
  const [suppliers, setSuppliers] = useState<SupplierOption[]>([]);

  // Create / Edit modal state
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [coverUploadingIndex, setCoverUploadingIndex] = useState<number | null>(null);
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
  const [bookPickerIndex, setBookPickerIndex] = useState<number | null>(null);
  const [bookPickerSearch, setBookPickerSearch] = useState('');
  const [demoMenuOpen, setDemoMenuOpen] = useState(false);
  const [usedDemoSampleIds, setUsedDemoSampleIds] = useState<string[]>(() => {
    try {
      const saved = sessionStorage.getItem(DEMO_SAMPLE_STORAGE_KEY);
      const parsed: unknown = saved ? JSON.parse(saved) : [];
      return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string' && DEMO_ACQUISITION_SAMPLES.some((sample) => sample.id === id)) : [];
    } catch { return []; }
  });

  const routeStatus = searchParams.get('status') || '';
  const visibleItems = items.filter((item) => !routeStatus || item.status === routeStatus);
  const monthStart = new Date();
  monthStart.setDate(1);
  monthStart.setHours(0, 0, 0, 0);
  const nextMonthStart = new Date(monthStart.getFullYear(), monthStart.getMonth() + 1, 1);
  const isInCurrentMonth = (date?: string | null) => {
    if (!date) return false;
    const timestamp = new Date(date).getTime();
    return Number.isFinite(timestamp) && timestamp >= monthStart.getTime() && timestamp < nextMonthStart.getTime();
  };
  const monthlyItems = items.filter((item) => isInCurrentMonth(item.createdAt));
  const booksReceivedThisMonth = summary?.booksReceivedThisMonth || monthlyItems.reduce((sum, item) => sum + item.totalReceivedQuantity, 0);
  const approvedStatuses = ['Approved', 'InTransit', 'Receiving', 'WaitingSupplement', 'Completed', 'PartiallyCompleted'];
  const approvedCostThisMonth = summary?.approvedCostThisMonthVnd || items
    .filter((item) => item.type === 'Purchase' && approvedStatuses.includes(item.status) && isInCurrentMonth(item.approvedAt || item.createdAt))
    .reduce((sum, item) => sum + item.approvedTotalVnd, 0);
  const totalPages = Math.max(1, Math.ceil(visibleItems.length / ACQUISITION_PAGE_SIZE));
  const pagedItems = visibleItems.slice((page - 1) * ACQUISITION_PAGE_SIZE, page * ACQUISITION_PAGE_SIZE);
  const statusMetrics = {
    requestCount: visibleItems.length,
    proposedBooks: visibleItems.reduce((sum, item) => sum + item.totalProposedQuantity, 0),
    approvedBooks: visibleItems.reduce((sum, item) => sum + item.totalApprovedQuantity, 0),
    receivedBooks: visibleItems.reduce((sum, item) => sum + item.totalReceivedQuantity, 0),
    outstandingBooks: visibleItems.reduce((sum, item) => sum + Math.max(0, item.totalApprovedQuantity - item.totalReceivedQuantity - item.totalCancelledQuantity), 0),
    approvedAmount: visibleItems.reduce((sum, item) => sum + item.approvedTotalVnd, 0),
    estimatedAmount: visibleItems.reduce((sum, item) => sum + item.estimatedTotalVnd, 0),
    paidAmount: visibleItems.reduce((sum, item) => sum + item.actualPaidVnd, 0),
    priorityCount: visibleItems.filter((item) => item.priority === 'High' || item.priority === 'Urgent').length,
  };
  const statusDashboardConfig: Record<string, { title: string; description: string }> = {
    PendingApproval: { title: 'Phiếu nhập chờ duyệt', description: 'Theo dõi đề xuất đã gửi Admin và ngân sách đang chờ xét duyệt.' },
    Approved: { title: 'Phiếu nhập đã duyệt', description: 'Theo dõi các đề xuất đã được duyệt và chuẩn bị đặt hàng.' },
    InTransit: { title: 'Đơn nhập đang vận chuyển', description: 'Theo dõi số sách đang giao và khối lượng còn chờ tiếp nhận.' },
    Receiving: { title: 'Xác nhận giao hàng', description: 'Theo dõi hàng đã nhận và các phiếu cần xác nhận hoàn tất.' },
    WaitingSupplement: { title: 'Phiếu đang chờ bổ sung', description: 'Theo dõi số lượng thiếu, sách lỗi và tiến độ nhà cung cấp bổ sung.' },
    Completed: { title: 'Phiếu nhập đã hoàn tất', description: 'Tổng hợp số sách đã nhận và chi phí của các phiếu hoàn tất.' },
    PartiallyCompleted: { title: 'Phiếu hoàn tất một phần', description: 'Theo dõi các phiếu đã kết thúc nhưng còn số lượng hủy hoặc thiếu.' },
  };
  const statusDashboardCards: Record<string, Array<{ label: string; value: string; note: string }>> = {
    PendingApproval: [
      { label: 'Phiếu chờ Admin duyệt', value: statusMetrics.requestCount.toLocaleString('vi-VN'), note: 'Đề xuất đang chờ quyết định' },
      { label: 'Đầu sách đề xuất', value: statusMetrics.proposedBooks.toLocaleString('vi-VN'), note: 'Tổng số cuốn trong các phiếu' },
      { label: 'Ngân sách đề xuất', value: formatMoney(statusMetrics.estimatedAmount), note: 'Theo chi phí ban đầu' },
      { label: 'Phiếu ưu tiên cao', value: statusMetrics.priorityCount.toLocaleString('vi-VN'), note: 'Mức cao hoặc khẩn cấp' },
    ],
    Approved: [
      { label: 'Phiếu đã duyệt', value: statusMetrics.requestCount.toLocaleString('vi-VN'), note: 'Sẵn sàng làm việc với nhà cung cấp' },
      { label: 'Số cuốn được duyệt', value: statusMetrics.approvedBooks.toLocaleString('vi-VN'), note: 'Tổng số lượng Admin chốt' },
      { label: 'Ngân sách được duyệt', value: formatMoney(statusMetrics.approvedAmount), note: 'Theo số lượng đã duyệt' },
      { label: 'Số cuốn đã nhận', value: statusMetrics.receivedBooks.toLocaleString('vi-VN'), note: 'Đã ghi nhận đạt chuẩn vào kho' },
    ],
    InTransit: [
      { label: 'Đơn đang vận chuyển', value: statusMetrics.requestCount.toLocaleString('vi-VN'), note: 'Đang trên đường giao đến thư viện' },
      { label: 'Số cuốn còn chờ nhận', value: statusMetrics.outstandingBooks.toLocaleString('vi-VN'), note: 'Chưa tiếp nhận đủ theo phê duyệt' },
      { label: 'Số cuốn đã nhận', value: statusMetrics.receivedBooks.toLocaleString('vi-VN'), note: 'Đã kiểm tra và ghi nhận' },
      { label: 'Giá trị được duyệt', value: formatMoney(statusMetrics.approvedAmount), note: 'Tổng ngân sách các đơn vận chuyển' },
    ],
    Receiving: [
      { label: 'Phiếu cần xác nhận', value: statusMetrics.requestCount.toLocaleString('vi-VN'), note: 'Hàng đã tiếp nhận, chờ xác nhận cuối' },
      { label: 'Số cuốn được duyệt', value: statusMetrics.approvedBooks.toLocaleString('vi-VN'), note: 'Khối lượng của các phiếu đang xử lý' },
      { label: 'Số cuốn đã nhận', value: statusMetrics.receivedBooks.toLocaleString('vi-VN'), note: 'Đã kiểm tra và ghi nhận vào kho' },
      { label: 'Giá trị được duyệt', value: formatMoney(statusMetrics.approvedAmount), note: 'Ngân sách các phiếu chờ xác nhận' },
    ],
    WaitingSupplement: [
      { label: 'Phiếu chờ bổ sung', value: statusMetrics.requestCount.toLocaleString('vi-VN'), note: 'Đang chờ nhà cung cấp xử lý' },
      { label: 'Số cuốn còn thiếu', value: statusMetrics.outstandingBooks.toLocaleString('vi-VN'), note: 'Chưa nhận đủ theo phê duyệt' },
      { label: 'Số cuốn đã nhận', value: statusMetrics.receivedBooks.toLocaleString('vi-VN'), note: 'Đã ghi nhận qua các đợt giao' },
      { label: 'Giá trị được duyệt', value: formatMoney(statusMetrics.approvedAmount), note: 'Ngân sách của các phiếu chờ bổ sung' },
    ],
    Completed: [
      { label: 'Phiếu hoàn tất', value: statusMetrics.requestCount.toLocaleString('vi-VN'), note: 'Đã xác nhận hoàn tất giao nhận' },
      { label: 'Số cuốn đã nhận', value: statusMetrics.receivedBooks.toLocaleString('vi-VN'), note: 'Tổng số cuốn đạt chuẩn' },
      { label: 'Giá trị được duyệt', value: formatMoney(statusMetrics.approvedAmount), note: 'Theo phê duyệt của Admin' },
      { label: 'Thực chi nhà cung cấp', value: formatMoney(statusMetrics.paidAmount), note: 'Tổng tiền đã thanh toán' },
    ],
    PartiallyCompleted: [
      { label: 'Phiếu hoàn tất một phần', value: statusMetrics.requestCount.toLocaleString('vi-VN'), note: 'Đã kết thúc với thiếu/hủy một phần' },
      { label: 'Số cuốn đã nhận', value: statusMetrics.receivedBooks.toLocaleString('vi-VN'), note: 'Đã ghi nhận đạt chuẩn' },
      { label: 'Số cuốn đã hủy', value: visibleItems.reduce((sum, item) => sum + item.totalCancelledQuantity, 0).toLocaleString('vi-VN'), note: 'Không nhập kho theo phiếu này' },
      { label: 'Thực chi nhà cung cấp', value: formatMoney(statusMetrics.paidAmount), note: 'Tổng tiền đã thanh toán' },
    ],
  };
  const activeStatusDashboard = statusDashboardConfig[routeStatus];
  const activeStatusCards = statusDashboardCards[routeStatus] ?? [];

  useEffect(() => {
    setPage(1);
  }, [search, statusFilter, paymentFilter, typeFilter, sourceFilter]);

  useEffect(() => {
    if (page > totalPages) setPage(totalPages);
  }, [page, totalPages]);

  // Admin review state
  const [reviewNote, setReviewNote] = useState('');
  const [reviewPaymentTerms, setReviewPaymentTerms] = useState<'Prepay' | 'PayAfterInspection'>('Prepay');
  const [proposalViewOpen, setProposalViewOpen] = useState(false);
  const [supplierPaymentsOpen, setSupplierPaymentsOpen] = useState(false);
  const [approvalQtyMap, setApprovalQtyMap] = useState<Record<string, number>>({});

  // Admin payment / refund modal
  const [payOpen, setPayOpen] = useState(false);
  const [payType, setPayType] = useState<'FundHandover' | 'SupplierPayment' | 'Refund'>('FundHandover');
  const [payAmountVnd, setPayAmountVnd] = useState(0);
  const [payMethod, setPayMethod] = useState('Cash');
  const [payRef, setPayRef] = useState('');
  const [payProofUrl, setPayProofUrl] = useState('');
  const [payProofUploading, setPayProofUploading] = useState(false);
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

      if (paymentFilter) params.set('paymentStatus', paymentFilter);
      if (typeFilter) params.set('type', typeFilter);
      if (sourceFilter) params.set('source', sourceFilter);
      const routeStatus = searchParams.get('status');
      if (routeStatus) params.set('status', routeStatus);
      else if (statusFilter) params.set('status', statusFilter);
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
  }, [headers, paymentFilter, search, searchParams, showToast, sourceFilter, statusFilter, typeFilter]);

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
      fetch(`${API_BASE_URL}/api/v1/books?page=1&pageSize=500`, { headers }).then((r) => parseApiResponse<ApiEnvelope<BookOption[]>>(r)),
      fetch(`${API_BASE_URL}/api/v1/acquisition-suppliers`, { headers }).then((r) => parseApiResponse<ApiEnvelope<SupplierOption[]>>(r)),
    ]).then(([catRes, bookRes, supplierRes]) => {
      if (catRes?.data) setCategories(catRes.data);
      if (bookRes?.data) setBooks(bookRes.data);
      if (supplierRes?.data) setSuppliers(supplierRes.data);
      if (bookRes?.data) {
        const booksToEnrich = bookRes.data.filter((book) => !book.authorNames || !book.categoryIds);
        for (let start = 0; start < booksToEnrich.length; start += 10) {
          void Promise.all(booksToEnrich.slice(start, start + 10).map(async (book) => {
            try {
              const response = await fetch(`${API_BASE_URL}/api/v1/books/${book.id}`, { headers });
              const detailBody = await parseApiResponse<ApiEnvelope<BookOption>>(response);
              if (detailBody?.data) setBookMetadata((previous) => ({ ...previous, [book.id]: detailBody.data! }));
            } catch { /* Keep basic catalog information if detail lookup fails. */ }
          }));
        }
      }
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
      description: i.description || '',
      coverImageUrl: i.coverImageUrl || '',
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

  const handleUploadBookCover = async (index: number, file: File) => {
    if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(file.type) || file.size > 10 * 1024 * 1024) {
      showToast({ type: 'error', title: 'Ảnh bìa không hợp lệ', message: 'Chọn ảnh JPG, PNG, WEBP hoặc GIF, tối đa 10 MB.' });
      return;
    }
    setCoverUploadingIndex(index);
    const fd = new FormData();
    fd.append('file', file);
    try {
      const response = await fetch(`${API_BASE_URL}/api/v1/acquisitions/upload-proof`, { method: 'POST', headers, body: fd });
      const body = await parseApiResponse<ApiEnvelope<{ url: string }>>(response);
      if (!response.ok || !body?.success || !body.data?.url) throw new Error(body?.error || 'Không tải được ảnh bìa.');
      setFormItems((previous) => previous.map((item, itemIndex) => itemIndex === index ? { ...item, coverImageUrl: body.data!.url } : item));
      showToast({ type: 'success', title: 'Đã tải ảnh bìa', message: 'Ảnh đã được đính kèm vào đầu sách đề xuất.' });
    } catch (error) {
      showToast({ type: 'error', title: 'Không tải được ảnh bìa', message: error instanceof Error ? error.message : 'Vui lòng thử lại.' });
    } finally {
      setCoverUploadingIndex(null);
    }
  };

  const handleSaveRequest = async (submitNow: boolean) => {
    if (formItems.some((item) => !item.coverImageUrl.trim())) {
      showToast({ type: 'error', title: 'Thiếu ảnh bìa sách', message: 'Tải ảnh bìa cho từng đầu sách trước khi lưu đề xuất.' });
      return;
    }
    if (coverUploadingIndex !== null) {
      showToast({ type: 'error', title: 'Ảnh bìa đang tải lên', message: 'Chờ ảnh tải xong rồi lưu đề xuất.' });
      return;
    }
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
          description: it.description || null,
          coverImageUrl: it.coverImageUrl || null,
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
          paymentTerms: decision === 'Approve' ? reviewPaymentTerms : undefined,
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

  const handleRequestPaymentMeeting = async () => {
    if (!detail || mode !== 'admin') return;
    setSaving(true);
    try {
      const res = await fetch(`${API_BASE_URL}/api/v1/acquisitions/${detail.id}/request-payment-meeting`, {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: '{}',
      });
      const body = await parseApiResponse<ApiEnvelope<{ recipientCount: number }>>(res);
      if (!res.ok || !body?.success) throw new Error(body?.error || 'Không gửi được thông báo cho thủ thư.');
      showToast({ type: 'success', title: 'Đã mời thủ thư đến văn phòng', message: `Đã gửi thông báo cho ${body.data?.recipientCount ?? 0} thủ thư về khoản ${formatMoney(Math.max(0, detail.approvedTotalVnd - detail.totalFundTransferredVnd))}.` });
      await loadDetail(detail.id);
    } catch (err) {
      showToast({ type: 'error', title: 'Không gửi được lời mời', message: err instanceof Error ? err.message : 'Vui lòng thử lại.' });
    } finally { setSaving(false); }
  };

  const handleUploadPaymentReceipt = async (file: File) => {
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      showToast({ type: 'error', title: '\u1ea2nh bi\u00ean lai kh\u00f4ng h\u1ee3p l\u1ec7', message: 'Ch\u1ecdn \u1ea3nh JPG, PNG ho\u1eb7c WEBP.' });
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      showToast({ type: 'error', title: 'T\u1ec7p qu\u00e1 l\u1edbn', message: '\u1ea2nh bi\u00ean lai t\u1ed1i \u0111a 10MB.' });
      return;
    }
    setPayProofUploading(true);
    const fd = new FormData();
    fd.append('file', file);
    try {
      const res = await fetch(`${API_BASE_URL}/api/v1/acquisitions/upload-payment-receipt`, { method: 'POST', headers, body: fd });
      const body = await parseApiResponse<ApiEnvelope<{ url: string }>>(res);
      if (!res.ok || !body?.success || !body.data?.url) throw new Error(body?.error || 'Không tải được ảnh biên lai.');
      setPayProofUrl(body.data.url);
      showToast({ type: 'success', title: '\u0110\u00e3 l\u01b0u \u1ea3nh bi\u00ean lai', message: 'Ch\u1ee9ng t\u1eeb s\u1ebd \u0111\u01b0\u1ee3c g\u1eafn v\u1edbi giao d\u1ecbch t\u00e0i ch\u00ednh.' });
    } catch (err) {
      showToast({ type: 'error', title: 'Không tải được biên lai', message: err instanceof Error ? err.message : 'Vui lòng thử lại.' });
    } finally {
      setPayProofUploading(false);
    }
  };

  const handleRecordPayment = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!detail) return;
    const isFundHandover = payType === 'FundHandover';
    if (payAmountVnd <= 0) {
      showToast({ type: 'error', title: '\u0053\u1ed1 ti\u1ec1n kh\u00f4ng h\u1ee3p l\u1ec7', message: 'Nh\u1eadp s\u1ed1 ti\u1ec1n l\u1edbn h\u01a1n 0.' });
      return;
    }
    if (isFundHandover && payMethod === 'BankTransfer' && !payProofUrl) {
      showToast({ type: 'error', title: '\u0054hi\u1ebfu bi\u00ean lai', message: 'T\u1ea3i \u1ea3nh bi\u00ean lai chuy\u1ec3n kho\u1ea3n tr\u01b0\u1edbc khi x\u00e1c nh\u1eadn.' });
      return;
    }
    setSaving(true);
    try {
      const url = isFundHandover
        ? `${API_BASE_URL}/api/v1/acquisitions/${detail.id}/fund-handovers`
        : `${API_BASE_URL}/api/v1/acquisitions/${detail.id}/payments`;
      const bodyPayload = isFundHandover
        ? {
            amountVnd: Number(payAmountVnd),
            paymentMethod: payMethod,
            referenceCode: payRef || null,
            proofUrl: payProofUrl || null,
            notes: payNotes || null,
          }
        : {
            paymentType: payType === 'Refund' ? 1 : 0,
            amountVnd: Number(payAmountVnd),
            originalAmount: Number(payAmountVnd),
            currency: 'VND',
            paymentMethod: payMethod,
            referenceCode: payRef || null,
            proofUrl: payProofUrl || null,
            notes: payNotes || null,
          };
      const res = await fetch(url, {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify(bodyPayload),
      });
      const body = await parseApiResponse<ApiEnvelope<unknown>>(res);
      if (!res.ok || !body?.success) throw new Error(body?.error || 'Không thể lưu giao dịch.');
      const successTitle = isFundHandover
        ? '\u0110\u00e3 ghi nh\u1eadn b\u00e0n giao ti\u1ec1n'
        : payType === 'Refund' ? '\u0110\u00e3 ghi nh\u1eadn ho\u00e0n ti\u1ec1n' : '\u0110\u00e3 ghi nh\u1eadn thanh to\u00e1n nh\u00e0 cung c\u1ea5p';
      showToast({
        type: 'success',
        title: successTitle,
        message: `${formatMoney(payAmountVnd)}${isFundHandover ? ` \u0111\u00e3 b\u00e0n giao cho ${detail.createdByName}.` : ''}`,
      });
      setPayOpen(false);
      setPayRef('');
      setPayNotes('');
      setPayProofUrl('');
      setPayProofUploading(false);
      await Promise.all([loadList(), loadDetail(detail.id)]);
    } catch (err) {
      showToast({ type: 'error', title: 'Không thể lưu giao dịch', message: err instanceof Error ? err.message : 'Vui lòng thử lại.' });
    } finally {
      setSaving(false);
    }
  };

  const openReceiveModal = () => {
    if (!detail) return;
    if (!detail.items.some((item) => item.remainingQuantity > 0)) {
      showToast({ type: 'info', title: 'Đã nhận đủ số lượng', message: 'Phiếu không còn sách chờ tiếp nhận. Hãy hoàn tất bước thanh toán/chứng từ nếu còn thiếu.' });
      return;
    }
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

  const handleDeliveryDecision = async (decision: 'Completed' | 'WaitingSupplement', note = '') => {
    if (!detail) return;
    setSaving(true);
    try {
      const res = await fetch(`${API_BASE_URL}/api/v1/acquisitions/${detail.id}/delivery-status`, {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ decision, note }),
      });
      const body = await parseApiResponse<ApiEnvelope<unknown>>(res);
      if (!res.ok || !body?.success) throw new Error(body?.error || 'Không thể cập nhật trạng thái giao hàng.');
      showToast({ type: 'success', title: decision === 'Completed' ? 'Đã xác nhận hoàn tất' : 'Đã báo chờ bổ sung', message: `Phiếu ${detail.code} đã được cập nhật và thông báo cho Admin.` });
      setFinishOpen(false);
      await Promise.all([loadList(), loadDetail(detail.id)]);
    } catch (err) {
      showToast({ type: 'error', title: 'Không thể cập nhật giao hàng', message: err instanceof Error ? err.message : 'Vui lòng thử lại.' });
    } finally {
      setSaving(false);
    }
  };

  const handleMarkInTransit = async () => {
    if (!detail) return;
    setSaving(true);
    try {
      const res = await fetch(`${API_BASE_URL}/api/v1/acquisitions/${detail.id}/shipping`, { method: 'POST', headers });
      const body = await parseApiResponse<ApiEnvelope<unknown>>(res);
      if (!res.ok || !body?.success) throw new Error(body?.error || body?.message || `Request failed (HTTP ${res.status})`);
      showToast({ type: 'success', title: 'Đã cập nhật vận chuyển', message: `Phiếu ${detail.code} đang vận chuyển. Admin đã được thông báo.` });
      await Promise.all([loadList(), loadDetail(detail.id)]);
    } catch (err) {
      showToast({ type: 'error', title: 'Không thể cập nhật vận chuyển', message: err instanceof Error ? err.message : 'Vui lòng thử lại.' });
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

  const formatEditableMoney = (value: number) => value ? new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 }).format(value) : '';
  const parseEditableMoney = (value: string) => Number(value.replace(/[^0-9]/g, '')) || 0;
  const supplierPaymentProofExists = Boolean(detail?.payments.some((payment) => payment.paymentType === 'Payment' && payment.proofUrl));

  const chooseSupplier = (supplierId: string) => {
    const supplier = suppliers.find((item) => item.id === supplierId);
    if (!supplier) {
      setFormSupplierName('');
      setFormWebsiteName('');
      return;
    }
    setFormSupplierName(supplier.name);
    setFormSellerCountry(supplier.country);
    setFormWebsiteName(supplier.websiteUrl);
    setFormChannel(supplier.channel);
    setFormSource(['Việt Nam', 'Hoa Kỳ', 'Vương quốc Anh', 'Nhật Bản', 'Trung Quốc', 'Đức', 'Pháp'].includes(supplier.country) ? (supplier.country === 'Việt Nam' ? 'Domestic' : 'Foreign') : 'Foreign');
  };

  const chooseBook = (index: number, bookId: string) => {
    const chosen = bookMetadata[bookId] || books.find((book) => book.id === bookId);
    setFormItems((prev) => prev.map((row, i) => i === index ? chosen ? {
      ...row,
      bookId,
      bookTitle: chosen.title,
      isbn: chosen.isbn || '',
      author: chosen.authorNames?.join(', ') || '',
      categoryId: chosen.categoryIds?.[0] || '',
      publishYear: chosen.publishedYear ? String(chosen.publishedYear) : '',
      language: chosen.language || 'vi',
      description: chosen.description || '',
      coverImageUrl: chosen.coverImageUrl || '',
      publisher: chosen.customFields?.publisher || chosen.customFields?.Publisher || '',
      edition: chosen.customFields?.edition || chosen.customFields?.Edition || '',
    } : { ...row, bookId: '', bookTitle: '', isbn: '', author: '', categoryId: '', publishYear: '', language: 'vi', description: '', coverImageUrl: '' } : row));
  };

  const applyDemoSample = (sample: DemoAcquisitionSample, index: number) => {
    const supplier = sample.type === 'Purchase' && suppliers.length ? suppliers[index % suppliers.length] : null;
    const donation = sample.type === 'Donation' || !supplier;
    setFormType(donation ? 'Donation' : 'Purchase');
    setFormTitle(sample.requestTitle);
    setFormPriority(sample.priority);
    setFormSource(supplier ? (supplier.country === 'Việt Nam' ? 'Domestic' : 'Foreign') : sample.source);
    setFormChannel(supplier?.channel || sample.channel);
    setFormSupplierName(supplier?.name || '');
    setFormSellerCountry(supplier?.country || sample.country);
    setFormWebsiteName(supplier?.websiteUrl || '');
    setFormProductUrl(`https://demo.smartlibrary.local/catalog/${sample.isbn}`);
    setFormOrderCode(`DEMO-ACQ-2026-${sample.id.slice(-2)}`);
    setFormDonorName(donation ? (sample.donorName || 'Nhóm dữ liệu demo SmartLibrary') : '');
    setFormCurrency(sample.currency);
    setFormExchangeRate(sample.currency === 'VND' ? 1 : sample.exchangeRate);
    setFormShippingFee(donation ? 0 : sample.shippingFee);
    setFormTaxFee(donation ? 0 : sample.taxFee);
    setFormQuoteUrl('');
    setFormReason(sample.reason);
    setFormItems([{
      bookId: '',
      bookTitle: sample.bookTitle,
      author: sample.author,
      isbn: sample.isbn,
      publisher: sample.publisher,
      publishYear: String(sample.year),
      edition: 'Ấn bản demo',
      categoryId: categories.length ? categories[index % categories.length].id : '',
      language: sample.language,
      description: `${sample.bookTitle} — ${sample.reason}`,
      coverImageUrl: demoCoverDataUrl(sample.bookTitle, index),
      proposedQuantity: sample.quantity,
      unitPrice: donation ? 0 : sample.unitPrice,
      notes: `Dữ liệu mẫu ${sample.id.toUpperCase()} · Dùng để trình diễn quy trình nhập sách.`,
    }]);
    setBookPickerIndex(null);
    const nextUsedSamples = usedDemoSampleIds.includes(sample.id) ? usedDemoSampleIds : [...usedDemoSampleIds, sample.id];
    setUsedDemoSampleIds(nextUsedSamples);
    try { sessionStorage.setItem(DEMO_SAMPLE_STORAGE_KEY, JSON.stringify(nextUsedSamples)); } catch { /* Keep the in-memory list if browser storage is unavailable. */ }
    setDemoMenuOpen(false);
  };

  const selectRow = (id: string | null) => {
    setSelectedId(id);
    if (id) {
      setDetail(null);
      setSearchParams({ id });
    }
    else setSearchParams({});
  };

  return (
    <div className="acq-page">
      {!selectedId && <header className="acq-hero">
        <div>
          <p className="acq-eyebrow">{mode === 'admin' ? 'QUẢN TRỊ HỆ THỐNG · TÀI CHÍNH & KHO SÁCH' : 'KHÔNG GIAN THỦ THƯ · QUẢN LÝ NHẬP SÁCH'}</p>
          <h1>{mode === 'admin' ? 'Duyệt yêu cầu & Chi phí nhập sách' : activeStatusDashboard?.title ?? 'Yêu cầu nhập sách & Tiếp nhận kho'}</h1>
          <p>
            {mode === 'admin'
              ? 'Phê duyệt đề xuất mua sách trong nước/nước ngoài, ghi nhận thanh toán, chứng từ và theo dõi hoàn tiền độc lập.'
              : activeStatusDashboard?.description ?? 'Lập đề xuất mua sách (1 phiếu = 1 nhà cung cấp/website), tiếp nhận nhiều đợt vào kho, xử lý thiếu hàng & mua bù.'}
          </p>
        </div>
        <div className="acq-hero-actions">
          {mode === 'librarian' && (
            <div className="acq-create-actions">
              <button type="button" className="acq-btn acq-btn-primary" onClick={() => openCreateModal('Purchase')}>
                <ShoppingCart size={16} /> Tạo phiếu mua sách
              </button>
              <button type="button" className="acq-btn acq-btn-secondary" onClick={() => openCreateModal('Donation')}>
                <Gift size={16} /> Nhập sách tặng / biếu
              </button>
              <Link className="acq-btn acq-btn-secondary" to="/librarian/books/acquisition-suppliers">Quản lý nhà cung cấp</Link>
            </div>
          )}
          <button type="button" className="acq-btn acq-btn-secondary" onClick={() => void loadList()}>
            <RefreshCw size={15} /> Làm mới
          </button>
        </div>
      </header>}

      {!selectedId && !routeStatus && <section className="acq-kpi-grid">
        <article className="acq-kpi-card">
          <small>Tổng số phiếu nhập</small>
          <strong>{summary?.totalCount ?? 0}</strong>
          <span>Tổng phiếu nhập hiện có trong hệ thống</span>
        </article>
        <article className="acq-kpi-card">
          <small>Số lượng sách đã nhập về kho</small>
          <strong>{booksReceivedThisMonth.toLocaleString('vi-VN')}</strong>
          <span>Số cuốn được tiếp nhận trong tháng hiện tại</span>
        </article>
        <article className="acq-kpi-card">
          <small>Tổng chi phí đã duyệt trong tháng</small>
          <strong>{formatMoney(approvedCostThisMonth)}</strong>
          <span>Tổng giá trị được duyệt trong tháng hiện tại</span>
        </article>
      </section>}

      {!selectedId && routeStatus && activeStatusDashboard && <section className={`acq-status-dashboard acq-status-dashboard--${routeStatus.toLowerCase()}`}>
        <header><span>BẢNG ĐIỀU KHIỂN THEO TRẠNG THÁI</span><h2>{activeStatusDashboard.title}</h2><p>{activeStatusDashboard.description}</p></header>
        <div className="acq-kpi-grid">
          {activeStatusCards.map((card) => <article className="acq-kpi-card" key={card.label}>
            <small>{card.label}</small>
            <strong>{card.value}</strong>
            <span>{card.note}</span>
          </article>)}
        </div>
      </section>}

      {selectedId && detail ? (
        <section className="acq-panel">
         <div className="acq-detail-back-row">
           <button type="button" className="acq-btn acq-btn-secondary" onClick={() => selectRow(null)}>
             <ArrowLeft size={15} /> Quay lại danh sách
           </button>
         </div>
         {mode === 'admin' && detail.type === 'Purchase' && <AcquisitionWorkflow detail={detail} />}
         <div className="acq-detail-header">
            <div>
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

            <div className="acq-detail-actions">
              {mode === 'admin' && <button type="button" className="acq-btn acq-btn-violet" onClick={() => setProposalViewOpen(true)}>Xem đơn đề xuất</button>}
              {mode === 'librarian' && detail.createdById === currentUserId && ['Draft', 'NeedsRevision', 'PendingApproval'].includes(detail.status) && (
                <>
                  <button type="button" className="acq-btn acq-btn-secondary" onClick={() => openEditModal(detail)}>Sửa đơn</button>
                  {detail.status !== 'PendingApproval' && (
                    <button type="button" className="acq-btn acq-btn-primary" disabled={saving} onClick={() => void handleSubmitDraft()}>
                      <Send size={15} /> Gửi Admin duyệt
                    </button>
                  )}
                </>
              )}
              {mode === 'librarian' && detail.type === 'Purchase' && detail.paymentTerms === 'Prepay'
                && ['Approved', 'InTransit', 'Receiving', 'WaitingSupplement'].includes(detail.status)
                && detail.totalFundTransferredVnd > detail.actualPaidVnd && detail.actualPaidVnd < detail.approvedTotalVnd && (
                <button type="button" className="acq-btn acq-btn-blue" onClick={() => {
                  setPayType('SupplierPayment');
                  setPayMethod('BankTransfer');
                  setPayAmountVnd(Math.min(detail.approvedTotalVnd - detail.actualPaidVnd, detail.totalFundTransferredVnd - detail.actualPaidVnd));
                  setPayProofUrl('');
                  setPayOpen(true);
                }}>
                  <CreditCard size={15} /> Ghi nhận đã thanh toán nhà cung cấp
                </button>
              )}
              {mode === 'librarian' && detail.type === 'Purchase' && detail.paymentTerms === 'PayAfterInspection'
                && detail.status === 'Receiving' && detail.actualPaidVnd < detail.approvedTotalVnd && (
                <button type="button" className="acq-btn acq-btn-blue" onClick={() => {
                  setPayType('SupplierPayment');
                  setPayMethod('BankTransfer');
                  setPayAmountVnd(detail.approvedTotalVnd - detail.actualPaidVnd);
                  setPayProofUrl('');
                  setPayOpen(true);
                }}>
                  <CreditCard size={15} /> Ghi nhận đã thanh toán nhà cung cấp
                </button>
              )}
              {mode === 'librarian' && detail.type === 'Purchase' && detail.status === 'Approved' && (detail.paymentTerms !== 'Prepay' || detail.totalFundTransferredVnd >= detail.approvedTotalVnd) && (
                <button type="button" className="acq-btn acq-btn-primary" disabled={saving} onClick={() => void handleMarkInTransit()}>
                  <ExternalLink size={15} /> Đã đặt hàng · Đang vận chuyển
                </button>
              )}
              {mode === 'librarian' && ['InTransit', 'Receiving', 'WaitingSupplement'].includes(detail.status) && (
                <>
                  {detail.items.some((item) => item.remainingQuantity > 0) && (
                    <button type="button" className="acq-btn acq-btn-green" onClick={openReceiveModal}>
                      <PackageCheck size={15} /> {detail.status === 'WaitingSupplement' ? 'Ghi nhận hàng bổ sung' : 'Kiểm tra / tiếp nhận hàng'}
                    </button>
                  )}
                  <button type="button" className="acq-btn acq-btn-warn" onClick={() => setFinishOpen(true)}>Báo vấn đề / chờ bổ sung</button>
                </>
              )}
              {mode === 'librarian' && detail.status === 'PartiallyCompleted' && detail.items.some((i) => i.cancelledQuantity > 0) && (
                <button type="button" className="acq-btn acq-btn-primary" disabled={saving} onClick={() => void handleCreateSupplemental()}>
                  <Plus size={15} /> Tạo phiếu mua bù phần thiếu
                </button>
              )}
              {mode === 'librarian' && (detail.status === 'InTransit' || detail.status === 'WaitingSupplement' || detail.status === 'Receiving' || detail.status === 'Completed' || detail.status === 'PartiallyCompleted') && (
                <Link className="acq-btn acq-btn-secondary" to="/librarian/books/copies?tab=sorting">
                  Mở Quản lý kho để xếp kệ <ExternalLink size={14} />
                </Link>
              )}
            </div>
          </div>

          {mode === 'librarian' && detail.status === 'Approved' && detail.paymentTerms === 'Prepay' && detail.totalFundTransferredVnd < detail.approvedTotalVnd && (
            <div className="acq-banner acq-banner--warn" role="status" style={{ marginTop: 12 }}>
              <span><strong>{'Ch\u01b0a th\u1ec3 chuy\u1ec3n sang \u0111ang v\u1eadn chuy\u1ec3n.'}</strong>{' Admin c\u1ea7n b\u00e0n giao v\u00e0 ghi nh\u1eadn \u0111\u1ee7 kho\u1ea3n ti\u1ec1n tr\u01b0\u1edbc ('}{formatMoney(detail.approvedTotalVnd - detail.totalFundTransferredVnd)}{'). Sau \u0111\u00f3, n\u00fat c\u1eadp nh\u1eadt v\u1eadn chuy\u1ec3n s\u1ebd \u0111\u01b0\u1ee3c m\u1edf.'}</span>
            </div>
          )}

          {mode === 'librarian' && detail.type === 'Purchase' && detail.status === 'Receiving' && detail.items.every((item) => item.receivedQuantity + item.cancelledQuantity >= item.approvedQuantity) && (detail.actualPaidVnd < detail.approvedTotalVnd || !supplierPaymentProofExists) && (
            <div className="acq-banner acq-banner--warn" role="status" style={{ marginTop: 12 }}>
              <span>{detail.paymentTerms === 'Prepay' && detail.totalFundTransferredVnd >= detail.approvedTotalVnd
                ? 'Đã nhận đủ sách đạt chuẩn vào kho. Hãy ghi nhận khoản thủ thư đã thanh toán cho nhà cung cấp và tải chứng từ; phiếu sẽ tự hoàn tất khi đủ tiền và có chứng từ.'
                : 'Đã nhận đủ sách đạt chuẩn vào kho. Hãy ghi nhận thanh toán cho nhà cung cấp và tải chứng từ; phiếu sẽ tự hoàn tất khi thanh toán đủ.'}</span>
            </div>
          )}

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
            {(detail.type === 'Donation' ? detail.donorName : (detail.supplierName || detail.websiteName)) && <div>
              <span>{detail.type === 'Donation' ? 'Người / Đơn vị tặng' : 'Nhà cung cấp / Website'}</span>
              <strong>{detail.type === 'Donation' ? detail.donorName : (detail.supplierName || detail.websiteName)}</strong>
            </div>}
            {detail.type === 'Purchase' && (
              <>
                <div>
                  <span>Hình thức mua</span>
                  <strong>{CHANNEL_LABELS[detail.channel] ?? detail.channel}</strong>
                </div>
                {(detail.orderCode || detail.sellerCountry) && <div>
                  <span>{detail.orderCode && detail.sellerCountry ? 'Mã đơn hàng / Quốc gia' : detail.orderCode ? 'Mã đơn hàng' : 'Quốc gia'}</span>
                  <strong>{[detail.orderCode, detail.sellerCountry].filter(Boolean).join(' · ')}</strong>
                </div>}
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
                <div><span>Phương thức thanh toán</span><strong>{detail.paymentTerms === 'PayAfterInspection' ? 'Sau khi kiểm tra hàng' : 'Thanh toán trước'}</strong></div>
                {detail.totalFundTransferredVnd > 0 && <div><span>{'Admin đã bàn giao cho thủ thư'}</span><strong>{formatMoney(detail.totalFundTransferredVnd)}</strong></div>}
                <div><span>Đã trả / Thực chi ròng</span><strong>{formatMoney(detail.actualPaidVnd)} / {formatMoney(detail.netPaidVnd)}</strong></div>
              </>
            )}
          </div>

          {mode === 'admin' && detail.type === 'Purchase' && (
            <div className="acq-admin-action-grid">
              {detail.paymentTerms === 'Prepay' && ['Approved', 'InTransit', 'Receiving', 'WaitingSupplement'].includes(detail.status) && detail.totalFundTransferredVnd < detail.approvedTotalVnd && (
                <section className="acq-admin-action-card acq-admin-action-card--handover">
                  <div><strong>Bàn giao tiền cho thủ thư</strong><span>Mời thủ thư đến nhận hoặc ghi nhận khoản tiền đã bàn giao.</span></div>
                  <div className="acq-admin-action-card__buttons">
                    <button type="button" className="acq-btn acq-btn-warn" disabled={saving} onClick={() => void handleRequestPaymentMeeting()}><Bell size={15} /> {'Mời đến nhận tiền'}</button>
                    <button type="button" className="acq-btn acq-btn-green" onClick={() => { setPayType('FundHandover'); setPayMethod('Cash'); setPayAmountVnd(Math.max(0, detail.approvedTotalVnd - detail.totalFundTransferredVnd)); setPayProofUrl(''); setPayOpen(true); }}><Wallet size={15} /> {'Ghi nhận bàn giao'}</button>
                  </div>
                </section>
              )}
              {['Approved', 'InTransit', 'Receiving', 'WaitingSupplement', 'Completed', 'PartiallyCompleted', 'Cancelled'].includes(detail.status) && (
                <section className="acq-admin-action-card acq-admin-action-card--settlement">
                  <div><strong>Theo dõi thanh toán nhà cung cấp</strong><span>Xem số tiền thủ thư đã thanh toán, người ghi nhận, thời gian và chứng từ.</span></div>
                  <div className="acq-admin-action-card__buttons">
                    <button type="button" className="acq-btn acq-btn-blue" onClick={() => setSupplierPaymentsOpen(true)}><CreditCard size={15} /> Xem giao dịch & chứng từ ({detail.payments.filter((payment) => payment.paymentType === 'Payment').length})</button>
                    {detail.refundRequiredVnd > detail.refundReceivedVnd && <button type="button" className="acq-btn acq-btn-danger-soft" onClick={() => { setPayType('Refund'); setPayMethod('BankTransfer'); setPayAmountVnd(Math.max(0, detail.refundRequiredVnd - detail.refundReceivedVnd)); setPayProofUrl(''); setPayOpen(true); }}>{'Ghi nhận hoàn tiền'}</button>}
                  </div>
                </section>
              )}
            </div>
          )}

          {(detail.productUrl || detail.quoteUrl) && (
            <div style={{ display: 'flex', gap: 16, marginTop: 10, fontSize: 13 }}>
              {detail.productUrl && <a href={detail.productUrl} target="_blank" rel="noreferrer">Mở đường dẫn sản phẩm / đơn hàng ↗</a>}
              {detail.quoteUrl && <a href={detail.quoteUrl} target="_blank" rel="noreferrer">Xem báo giá / chứng từ đính kèm ↗</a>}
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
                Thanh toán & Hoàn tiền ({detail.payments.length + detail.fundHandovers.length})
              </button>
            )}
            <button type="button" className={`acq-tab ${detailTab === 'history' ? 'is-active' : ''}`} onClick={() => setDetailTab('history')}>
              Lịch sử xử lý ({detail.histories.length})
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
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16, marginTop: 12 }}>
              {detail.fundHandovers.length > 0 && (
                <section>
                  <h3>{'Ti\u1ec1n Admin b\u00e0n giao cho th\u1ee7 th\u01b0'}</h3>
                  <div className="acq-table-wrap">
                    <table className="acq-table">
                      <thead><tr><th>{'S\u1ed1 ti\u1ec1n (VND)'}</th><th>{'H\u00ecnh th\u1ee9c'}</th><th>{'Th\u1ee7 th\u01b0 nh\u1eadn'}</th><th>{'Admin b\u00e0n giao'}</th><th>{'M\u00e3 giao d\u1ecbch'}</th><th>{'Th\u1eddi gian b\u00e0n giao'}</th><th>{'Ghi ch\u00fa'}</th><th>{'Bi\u00ean lai'}</th></tr></thead>
                      <tbody>{detail.fundHandovers.map((handover) => (
                        <tr key={handover.id}>
                          <td><strong>{formatMoney(handover.amountVnd)}</strong></td>
                          <td>{handover.paymentMethod === 'Cash' ? '\u0054i\u1ec1n m\u1eb7t' : '\u0043huy\u1ec3n kho\u1ea3n ng\u00e2n h\u00e0ng'}</td>
                          <td>{handover.librarianName}</td>
                          <td>{handover.adminName}</td>
                          <td>{handover.referenceCode || '\u2014'}</td>
                          <td><time dateTime={handover.handedOverAt}>{formatPreciseDateTime(handover.handedOverAt)}</time></td>
                          <td>{handover.notes || '\u2014'}</td>
                          <td>{handover.proofUrl ? <a href={handover.proofUrl} target="_blank" rel="noreferrer">{'Xem \u1ea3nh bi\u00ean lai \u2197'}</a> : '\u2014'}</td>
                        </tr>
                      ))}</tbody>
                    </table>
                  </div>
                </section>
              )}
              <section>
                <h3>{'Thanh to\u00e1n nh\u00e0 cung c\u1ea5p v\u00e0 ho\u00e0n ti\u1ec1n'}</h3>
                <div className="acq-table-wrap">
                  {detail.payments.length === 0 ? (
                    <p className="acq-empty">{detail.fundHandovers.length > 0 ? 'Ch\u01b0a c\u00f3 giao d\u1ecbch thanh to\u00e1n nh\u00e0 cung c\u1ea5p ho\u1eb7c ho\u00e0n ti\u1ec1n.' : 'Ch\u01b0a c\u00f3 giao d\u1ecbch t\u00e0i ch\u00ednh n\u00e0o \u0111\u01b0\u1ee3c ghi nh\u1eadn.'}</p>
                  ) : (
                    <table className="acq-table">
                      <thead>
                        <tr><th>{'Lo\u1ea1i'}</th><th>{'S\u1ed1 ti\u1ec1n (VND)'}</th><th>{'H\u00ecnh th\u1ee9c'}</th><th>{'M\u00e3 tham chi\u1ebfu'}</th><th>{'Ng\u00e0y giao d\u1ecbch'}</th><th>{'Ng\u01b0\u1eddi ghi nh\u1eadn'}</th><th>{'Ch\u1ee9ng t\u1eeb'}</th></tr>
                      </thead>
                      <tbody>
                        {detail.payments.map((p) => (
                          <tr key={p.id}>
                            <td><span className={`acq-badge ${p.paymentType === 'Refund' ? 'acq-pay--refunded' : 'acq-pay--paid'}`}>{p.paymentType === 'Refund' ? '\u0048o\u00e0n ti\u1ec1n NCC' : 'Thanh to\u00e1n NCC'}</span></td>
                            <td><strong>{p.paymentType === 'Refund' ? `-${formatMoney(p.amountVnd)}` : formatMoney(p.amountVnd)}</strong></td>
                            <td>{p.paymentMethod === 'Cash' ? '\u0054i\u1ec1n m\u1eb7t' : p.paymentMethod === 'BankTransfer' ? '\u0043huy\u1ec3n kho\u1ea3n' : p.paymentMethod}</td>
                            <td>{p.referenceCode || '\u2014'}</td>
                            <td>{formatDateTime(p.transactionDate)}</td>
                            <td>{p.recordedByName}</td>
                            <td>{p.proofUrl ? <a href={p.proofUrl} target="_blank" rel="noreferrer">{'Xem ch\u1ee9ng t\u1eeb \u2197'}</a> : '\u2014'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              </section>
            </div>
          ) : (
            <div className="acq-process-history acq-process-history--tab">
              <strong>Lịch sử xử lý phiếu</strong>
              {detail.histories.length === 0 ? <span>Chưa có hoạt động.</span> : [...detail.histories].reverse().map((entry) => <article key={entry.id}><i /><div><b>{entry.action}</b><span>{entry.actorName} · {formatDateTime(entry.createdAt)}</span>{entry.note && <p>{entry.note}</p>}</div></article>)}
            </div>
          )}

          {mode === 'admin' && detail.status === 'PendingApproval' && <div className="acq-review-panel">
            <div><strong>Phê duyệt đề xuất</strong><span>Điều chỉnh số lượng ở cột “Được duyệt” phía trên trước khi quyết định.</span></div>
            <label className="acq-field acq-review-payment-field"><span>Phương thức thanh toán</span><select value={reviewPaymentTerms} onChange={(event) => setReviewPaymentTerms(event.target.value as 'Prepay' | 'PayAfterInspection')}><option value="Prepay">Thanh toán đầy đủ trước khi giao hàng</option><option value="PayAfterInspection">Thanh toán sau khi thủ thư kiểm tra hàng</option></select></label>
            <label className="acq-field"><span>Ghi chú phê duyệt / lý do yêu cầu chỉnh sửa hoặc từ chối</span><textarea rows={2} value={reviewNote} onChange={(event) => setReviewNote(event.target.value)} placeholder="Ghi chú cho thủ thư..." /></label>
            <div className="acq-review-actions">
              <button type="button" className="acq-btn acq-btn-green" disabled={saving} onClick={() => void handleReview('Approve')}><CheckCircle2 size={15} /> Phê duyệt phiếu</button>
              <button type="button" className="acq-btn acq-btn-warn" disabled={saving} onClick={() => void handleReview('RequestRevision')}>Yêu cầu chỉnh sửa</button>
              <button type="button" className="acq-btn acq-btn-danger" disabled={saving} onClick={() => void handleReview('Reject')}>Từ chối phiếu</button>
            </div>
          </div>}

          {proposalViewOpen && <div className="acq-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setProposalViewOpen(false); }}>
            <div className="acq-modal acq-proposal-modal" role="dialog" aria-modal="true" aria-labelledby="acq-proposal-title">
              <header className="acq-modal-head"><div><h2 id="acq-proposal-title">Đơn đề xuất · {detail.code}</h2><p>Thông tin do thủ thư gửi lên · Chế độ chỉ xem</p></div><button type="button" className="acq-btn acq-btn-secondary" onClick={() => setProposalViewOpen(false)}><X size={16} /></button></header>
              <div className="acq-proposal-content">
                <section><h3>Thông tin chung</h3><dl><div><dt>Tiêu đề</dt><dd>{detail.title}</dd></div><div><dt>Người tạo</dt><dd>{detail.createdByName}</dd></div><div><dt>Ngày tạo</dt><dd>{formatDateTime(detail.createdAt)}</dd></div><div><dt>Mức ưu tiên</dt><dd>{detail.priority}</dd></div></dl></section>
                <section><h3>Nguồn sách & nhà cung cấp</h3><dl><div><dt>Loại / nguồn</dt><dd>{detail.type === 'Donation' ? 'Sách tặng / biếu' : `Mua sách · ${detail.source === 'Foreign' ? 'Nước ngoài' : 'Trong nước'}`}</dd></div><div><dt>Nhà cung cấp</dt><dd>{detail.supplierName || '—'}</dd></div><div><dt>Website / nền tảng</dt><dd>{detail.websiteName || '—'}</dd></div><div><dt>Hình thức mua</dt><dd>{CHANNEL_LABELS[detail.channel] || detail.channel}</dd></div><div><dt>Quốc gia</dt><dd>{detail.sellerCountry || '—'}</dd></div><div><dt>Mã đơn hàng</dt><dd>{detail.orderCode || '—'}</dd></div></dl>{detail.productUrl && <a href={detail.productUrl} target="_blank" rel="noreferrer">Mở đường dẫn sản phẩm / đơn hàng ↗</a>}</section>
                <section><h3>Chi phí & lý do</h3><dl><div><dt>Tiền tệ / tỷ giá</dt><dd>{detail.currency} · {detail.exchangeRate.toLocaleString('vi-VN')}</dd></div><div><dt>Vận chuyển / thuế</dt><dd>{detail.shippingFee.toLocaleString('vi-VN')} / {detail.taxFee.toLocaleString('vi-VN')} {detail.currency}</dd></div><div><dt>Tổng dự kiến</dt><dd>{formatMoney(detail.estimatedTotalVnd)}</dd></div><div><dt>Lý do đề xuất</dt><dd>{detail.reason || '—'}</dd></div></dl>{detail.quoteUrl && <a href={detail.quoteUrl} target="_blank" rel="noreferrer">Xem báo giá đính kèm ↗</a>}</section>
                <section><h3>Danh sách đầu sách</h3><div className="acq-table-wrap"><table className="acq-table"><thead><tr><th>Ảnh bìa</th><th>Đầu sách</th><th>Danh mục</th><th>Thông tin xuất bản</th><th>Mô tả</th><th>Đề xuất</th><th>Đơn giá</th></tr></thead><tbody>{detail.items.map((item) => <tr key={item.id}><td>{item.coverImageUrl ? <a href={item.coverImageUrl} target="_blank" rel="noreferrer"><img src={item.coverImageUrl} alt={`Ảnh bìa ${item.bookTitle}`} style={{ width: 46, height: 62, objectFit: 'cover', borderRadius: 5 }} /></a> : '—'}</td><td><strong>{item.bookTitle}</strong><small style={{ display: 'block' }}>{[item.author, item.isbn].filter(Boolean).join(' · ')}</small></td><td>{item.categoryName || '—'}</td><td>{[item.publisher, item.edition, item.publishYear, item.language].filter(Boolean).join(' · ') || '—'}</td><td>{item.description || '—'}</td><td>{item.proposedQuantity}</td><td>{formatMoney(item.unitPriceVnd)}</td></tr>)}</tbody></table></div></section>
              </div>
              <footer className="acq-modal-footer"><button type="button" className="acq-btn acq-btn-secondary" onClick={() => setProposalViewOpen(false)}>Đóng</button></footer>
            </div>
          </div>}

      {supplierPaymentsOpen && detail && <div className="acq-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setSupplierPaymentsOpen(false); }}>
        <section className="acq-modal acq-supplier-proof-modal" role="dialog" aria-modal="true" aria-labelledby="acq-supplier-proof-title">
          <header className="acq-modal-head">
            <div>
              <h2 id="acq-supplier-proof-title">Giao dịch thanh toán nhà cung cấp</h2>
              <p>Phiếu {detail.code} · Thông tin và chứng từ do thủ thư ghi nhận</p>
            </div>
            <button type="button" className="acq-btn acq-btn-secondary" onClick={() => setSupplierPaymentsOpen(false)} aria-label="Đóng"><X size={16} /></button>
          </header>
          {detail.payments.filter((payment) => payment.paymentType === 'Payment').length === 0 ? (
            <div className="acq-empty">Chưa có giao dịch thanh toán nhà cung cấp.</div>
          ) : (
            <div className="acq-supplier-proof-list">
              {detail.payments.filter((payment) => payment.paymentType === 'Payment').map((payment, index) => (
                <article className="acq-supplier-proof-card" key={payment.id}>
                  <div className="acq-supplier-proof-heading">
                    <div><span>Giao dịch {index + 1}</span><strong>{formatMoney(payment.amountVnd)}</strong></div>
                    <span className="acq-badge acq-pay--paid">Đã ghi nhận</span>
                  </div>
                  <dl className="acq-supplier-proof-details">
                    <div><dt>Hình thức</dt><dd>{payment.paymentMethod === 'Cash' ? 'Tiền mặt' : payment.paymentMethod === 'BankTransfer' ? 'Chuyển khoản ngân hàng' : payment.paymentMethod}</dd></div>
                    <div><dt>Mã giao dịch / hóa đơn</dt><dd>{payment.referenceCode || 'Không cung cấp'}</dd></div>
                    <div><dt>Thời gian giao dịch</dt><dd><time dateTime={payment.transactionDate}>{formatPreciseDateTime(payment.transactionDate)}</time></dd></div>
                    <div><dt>Người ghi nhận</dt><dd>{payment.recordedByName || 'Thủ thư'}</dd></div>
                    <div className="acq-supplier-proof-notes"><dt>Ghi chú</dt><dd>{payment.notes || 'Không có ghi chú'}</dd></div>
                  </dl>
                  <div className="acq-supplier-proof-attachment">
                    <strong>Ảnh biên lai / chứng từ thanh toán</strong>
                    {payment.proofUrl ? <a href={payment.proofUrl} target="_blank" rel="noreferrer" title="Mở ảnh biên lai kích thước đầy đủ"><img src={payment.proofUrl} alt={`Chứng từ thanh toán giao dịch ${index + 1}`} /><span>Mở ảnh kích thước đầy đủ ↗</span></a> : <p>Giao dịch này chưa có ảnh chứng từ đính kèm.</p>}
                  </div>
                </article>
              ))}
            </div>
          )}
          <footer className="acq-modal-footer"><button type="button" className="acq-btn acq-btn-secondary" onClick={() => setSupplierPaymentsOpen(false)}>Đóng</button></footer>
        </section>
      </div>}
        </section>
      ) : !selectedId ? (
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
          ) : visibleItems.length === 0 ? (
            <p className="acq-empty">Chưa có phiếu nhập sách nào phù hợp với bộ lọc hiện tại.</p>
          ) : (
            <div className={`acq-table-wrap${mode === 'admin' ? ' acq-table-wrap--admin' : ''}`}>
              <table className="acq-table acq-acquisition-table">
                <thead>
                  <tr>
                    <th>Mã phiếu</th>
                    <th>Tiêu đề & NCC / Nguồn</th>
                    <th>Số lượng<span className="acq-th-hint">Đề xuất / Duyệt / Nhận</span></th>
                    <th>Chi phí<span className="acq-th-hint">Được duyệt / Thực chi</span></th>
                    <th>Trạng thái phiếu</th>
                    <th>Thanh toán</th>
                    <th>Thao tác</th>
                  </tr>
                </thead>
                <tbody>
                  {pagedItems.map((row) => (
                    <tr key={row.id}>
                      <td>
                        <div className="acq-request-code">{row.code}</div>
                        <div className="acq-row-secondary">{formatDateTime(row.createdAt)}</div>
                      </td>
                      <td>
                        <div className="acq-request-title">{row.title}</div>
                        <div className="acq-row-secondary acq-row-source">
                          {row.type === 'Donation' ? (
                            <><Gift size={13} /> Tặng từ: {row.donorName}</>
                          ) : (
                            <><Globe size={13} /> {row.source === 'Foreign' ? 'Nước ngoài' : 'Trong nước'} · {row.supplierName || row.websiteName}</>
                          )}
                        </div>
                      </td>
                      <td>
                        <div className="acq-quantity-track"><strong>{row.totalProposedQuantity}</strong><span>/</span><strong>{row.totalApprovedQuantity}</strong><span>/</span><strong className="is-received">{row.totalReceivedQuantity}</strong></div>
                        {row.totalCancelledQuantity > 0 && <div className="acq-row-warning">Thiếu/Hủy: {row.totalCancelledQuantity}</div>}
                      </td>
                      <td>
                        <div className="acq-cost-primary">{row.type === 'Donation' ? '0 đ' : formatMoney(row.approvedTotalVnd || row.estimatedTotalVnd)}</div>
                        <div className="acq-row-secondary">Thực chi {formatMoney(row.netPaidVnd)}</div>
                      </td>
                      <td><span className={`acq-badge acq-badge--${row.status.toLowerCase()}`}>{STATUS_LABELS[row.status] ?? row.status}</span></td>
                      <td>
                        {row.type === 'Donation'
                          ? <span className="acq-badge acq-badge--completed">Không chi phí</span>
                          : <span className={`acq-badge acq-pay--${row.paymentStatus.toLowerCase()}`}>{PAYMENT_LABELS[row.paymentStatus] ?? row.paymentStatus}</span>}
                      </td>
                      <td>
                        <button type="button" className="acq-btn acq-btn-secondary acq-row-detail-button" onClick={() => selectRow(row.id)}>
                          Xem chi tiết
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {items.length > ACQUISITION_PAGE_SIZE && (
                <div className="acq-pagination">
                  <span>Hiển thị {(page - 1) * ACQUISITION_PAGE_SIZE + 1}–{Math.min(page * ACQUISITION_PAGE_SIZE, items.length)} / {items.length} phiếu</span>
                  <div>
                    <button type="button" aria-label="Trang trước" disabled={page <= 1} onClick={() => setPage((current) => current - 1)}><ChevronLeft size={16} /></button>
                    <strong>Trang {page} / {totalPages}</strong>
                    <button type="button" aria-label="Trang sau" disabled={page >= totalPages} onClick={() => setPage((current) => current + 1)}><ChevronRight size={16} /></button>
                  </div>
                </div>
              )}
            </div>
          )}
        </section>
      ) : (
        <section className="acq-panel acq-detail-loading" aria-live="polite">
          {detailLoading ? 'Đang tải thông tin phiếu nhập…' : 'Không tải được thông tin phiếu nhập.'}
        </section>
      )}

      {/* Modal: Create / Edit Acquisition Request */}
      {formOpen && (
        <div className="acq-modal-backdrop" role="presentation">
          <div className="acq-modal acq-modal--acquisition" role="dialog" aria-modal="true">
            <div className="acq-modal-head">
              <div>
                <h2>{editingId ? 'Chỉnh sửa phiếu đề xuất nhập sách' : formType === 'Donation' ? 'Nhập sách Tặng / Biếu vào kho' : 'Tạo phiếu đề xuất mua sách'}</h2>
                <p style={{ margin: '4px 0 0', fontSize: 12.5, color: '#64748b' }}>
                  {formType === 'Donation'
                    ? 'Sách tặng/biếu nhập thẳng vào kho chờ xếp kệ nhưng bắt buộc khai báo người tặng và lý do.'
                    : 'Quy tắc: 1 phiếu chỉ gắn với 1 nhà cung cấp hoặc 1 website mua hàng duy nhất. Sau khi Admin duyệt sẽ khóa đổi nhà cung cấp.'}
                </p>
              </div>
              <div className="acq-modal-head-actions">
                {!editingId && <div className="acq-demo-menu-wrap">
                  <button type="button" className="acq-btn acq-btn-secondary acq-demo-menu-trigger" aria-expanded={demoMenuOpen} onClick={() => setDemoMenuOpen((open) => !open)}>
                    Dữ liệu mẫu <ChevronDown size={15} />
                  </button>
                  {demoMenuOpen && <div className="acq-demo-menu" role="menu" aria-label="Chọn dữ liệu mẫu">
                    <div className="acq-demo-menu-head"><strong>Dữ liệu mẫu trình diễn</strong><span>Còn {DEMO_ACQUISITION_SAMPLES.length - usedDemoSampleIds.length} / 20 bộ chưa dùng</span></div>
                    <div className="acq-demo-menu-list">
                      {DEMO_ACQUISITION_SAMPLES.filter((sample) => !usedDemoSampleIds.includes(sample.id)).map((sample) => {
                        const purchaseUnavailable = sample.type === 'Purchase' && suppliers.length === 0;
                        return <button type="button" role="menuitem" key={sample.id} disabled={purchaseUnavailable} onClick={() => applyDemoSample(sample, Number(sample.id.slice(-2)) - 1)}>
                          <strong>{sample.requestTitle}</strong>
                          <span>{sample.type === 'Donation' ? 'Tặng / biếu' : 'Mua sách'} · {sample.bookTitle}</span>
                          {purchaseUnavailable && <small>Cần tạo nhà cung cấp trước</small>}
                        </button>;
                      })}
                      {usedDemoSampleIds.length === DEMO_ACQUISITION_SAMPLES.length && <p className="acq-demo-menu-empty">Bạn đã sử dụng hết 20 bộ dữ liệu mẫu trong phiên này.</p>}
                    </div>
                  </div>}
                </div>}
                <button type="button" className="acq-btn acq-btn-secondary" aria-label="Đóng" onClick={() => { setDemoMenuOpen(false); setFormOpen(false); }}><X size={16} /></button>
              </div>
            </div>

            <div className="acq-modal-scroll">
            <div className="acq-form-section">
              <div className="acq-form-section-title">1. Thông tin chung</div>
              <div className="acq-form-grid acq-form-grid--title">
                <label className="acq-field">
                  <span>Tiêu đề đợt nhập *</span>
                  <input value={formTitle} onChange={(e) => setFormTitle(e.target.value)} placeholder="VD: Bổ sung giáo trình CNTT HK1 2026" />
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
                      <select value={formChannel} disabled={Boolean(suppliers.find((supplier) => supplier.name === formSupplierName))} onChange={(e) => setFormChannel(e.target.value as typeof formChannel)}>
                        <option value="DirectSupplier">Nhà cung cấp trực tiếp</option>
                        <option value="EcommerceWebsite">Website TMĐT (Amazon, AbeBooks...)</option>
                        <option value="PublisherWebsite">Website nhà sách / NXB (Blackwell's...)</option>
                        <option value="Intermediary">Đơn vị trung gian nhập khẩu</option>
                      </select>
                    </label>
                    <label className="acq-field">
                      <span>Nhà cung cấp / Nhà bán hàng *</span>
                      <select value={suppliers.find((supplier) => supplier.name === formSupplierName)?.id || ''} onChange={(e) => chooseSupplier(e.target.value)} required>
                        <option value="">Chọn nhà cung cấp / nhà bán hàng</option>
                        {suppliers.map((supplier) => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}
                      </select>
                      {suppliers.length === 0 && <small>Chưa có nhà cung cấp. Hãy thêm tại trang Quản lý nhà cung cấp.</small>}
                    </label>
                    <label className="acq-field">
                      <span>Quốc gia / vùng lãnh thổ</span>
                      <select value={formSellerCountry} disabled={Boolean(suppliers.find((supplier) => supplier.name === formSupplierName))} onChange={(e) => setFormSellerCountry(e.target.value)}>
                        {['Việt Nam', 'Hoa Kỳ', 'Vương quốc Anh', 'Nhật Bản', 'Trung Quốc', 'Đức', 'Pháp', 'Khác'].map((country) => <option key={country}>{country}</option>)}
                      </select>
                    </label>
                  </div>

                  {(formSource === 'Foreign' || formChannel === 'EcommerceWebsite' || formChannel === 'PublisherWebsite' || Boolean(formWebsiteName)) && (
                    <div className="acq-form-grid">
                      <label className="acq-field">
                        <span>Website / nền tảng</span>
                      <input value={formWebsiteName} readOnly={Boolean(suppliers.find((supplier) => supplier.name === formSupplierName))} onChange={(e) => setFormWebsiteName(e.target.value)} placeholder="Tự điền theo nhà cung cấp" />
                      </label>
                      <label className="acq-field acq-col-span-2">
                        <span>Đường dẫn sản phẩm / đơn hàng (nếu có)</span>
                      <div className="acq-url-input-wrap">
                        <input value={formProductUrl} onChange={(e) => setFormProductUrl(e.target.value)} placeholder="https://..." />
                        {formProductUrl && <a href={/^https?:\/\//i.test(formProductUrl) ? formProductUrl : `https://${formProductUrl}`} target="_blank" rel="noreferrer" aria-label="Mở đường dẫn sản phẩm">Mở ↗</a>}
                      </div>
                      </label>
                    </div>
                  )}
                </div>

                <div className="acq-form-section">
                      <div className="acq-form-section-title">4. Chi phí dự kiến &amp; Báo giá</div>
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
                          <input inputMode="numeric" value={formatEditableMoney(formShippingFee)} onChange={(e) => setFormShippingFee(parseEditableMoney(e.target.value))} />
                    </label>
                    <label className="acq-field">
                      <span>Thuế / phí nhập khẩu ({formCurrency})</span>
                      <input inputMode="numeric" value={formatEditableMoney(formTaxFee)} onChange={(e) => setFormTaxFee(parseEditableMoney(e.target.value))} />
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
                          <span className="acq-quote-file-actions">
                            <a href={formQuoteUrl} target="_blank" rel="noreferrer">Mở tệp ↗</a>
                            <button type="button" onClick={() => setFormQuoteUrl('')}>Xóa tệp</button>
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              </>
            )}

            <div className="acq-form-section">
              <div className="acq-form-section-title">
                <span>3. Danh sách đầu sách ({formItems.length})</span>
                <button type="button" className="acq-btn acq-btn-secondary" onClick={() => setFormItems((previous) => [...previous, emptyDraftItem()])}>
                  <Plus size={14} /> Thêm đầu sách vào phiếu
                </button>
              </div>

              {formItems.map((it, idx) => {
                return (
                  <div className="acq-item-card" key={idx}>
                    <div className="acq-item-card-head">
                      <strong style={{ fontSize: 13, color: '#0f172a' }}>Đầu sách #{idx + 1}</strong>
                      {formItems.length > 1 && <button type="button" className="acq-btn acq-btn-danger-soft" onClick={() => setFormItems((previous) => previous.filter((_, rowIndex) => rowIndex !== idx))}><Trash2 size={14} /> Xóa khỏi phiếu</button>}
                    </div>

                    <div className="acq-field acq-book-picker-field" style={{ display: 'block', margin: '10px 0' }}>
                      <span>Chọn đầu sách có sẵn (nếu có)</span>
                      <button type="button" className={`acq-book-picker-trigger${bookPickerIndex === idx ? ' is-open' : ''}`} aria-expanded={bookPickerIndex === idx} onClick={() => { setBookPickerIndex(bookPickerIndex === idx ? null : idx); setBookPickerSearch(''); }}>
                        {it.bookId ? <><span className="acq-book-picker-code">{books.find((book) => book.id === it.bookId)?.code || bookMetadata[it.bookId]?.code || ''}</span><span className="acq-book-picker-title">{it.bookTitle}</span></> : <span className="acq-book-picker-placeholder">Tạo hồ sơ đầu sách mới</span>}
                        <ChevronDown size={16} className="acq-book-picker-chevron" />
                      </button>
                      {bookPickerIndex === idx && <div className="acq-book-picker-menu">
                        <input autoFocus className="acq-book-picker-search" value={bookPickerSearch} onChange={(event) => setBookPickerSearch(event.target.value)} placeholder="Tìm theo mã hoặc tên sách..." />
                        <div className="acq-book-picker-options">
                          <button type="button" className="acq-book-picker-option acq-book-picker-create" onClick={() => { chooseBook(idx, ''); setBookPickerIndex(null); }}><span className="acq-book-picker-code">Mới</span><span className="acq-book-picker-title">Tạo hồ sơ đầu sách mới</span></button>
                          {books.filter((book) => normalizeBookSearch(`${book.code} ${book.title} ${book.isbn || ''}`).includes(normalizeBookSearch(bookPickerSearch))).map((book) => <button type="button" key={book.id} className={`acq-book-picker-option${it.bookId === book.id ? ' is-selected' : ''}`} onClick={() => { chooseBook(idx, book.id); setBookPickerIndex(null); }}><span className="acq-book-picker-code">{book.code}</span><span className="acq-book-picker-title">{book.title}{book.isbn ? ` · ${book.isbn}` : ''}</span></button>)}
                          {books.length > 0 && !books.some((book) => normalizeBookSearch(`${book.code} ${book.title} ${book.isbn || ''}`).includes(normalizeBookSearch(bookPickerSearch))) && <p className="acq-book-picker-empty">Không tìm thấy đầu sách phù hợp.</p>}
                        </div>
                      </div>}
                    </div>

                    <div className="acq-form-grid">
                      <label className="acq-field">
                        <span>Tên sách *</span>
                        <input value={it.bookTitle} readOnly={Boolean(it.bookId)} placeholder="Nhập tên sách..." onChange={(e) => setFormItems((prev) => prev.map((r, i) => i === idx ? { ...r, bookTitle: e.target.value } : r))} />
                      </label>
                    </div>

                    <div className="acq-form-grid acq-form-grid--3">
                      <label className="acq-field">
                        <span>Danh mục</span>
                        <select disabled={Boolean(it.bookId)} value={it.categoryId} onChange={(e) => setFormItems((prev) => prev.map((r, i) => i === idx ? { ...r, categoryId: e.target.value } : r))}>
                          <option value="">Chọn danh mục...</option>
                          {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                        </select>
                      </label>
                      <label className="acq-field">
                        <span>Tác giả</span>
                        <input value={it.author} readOnly={Boolean(it.bookId)} placeholder="VD: Robert C. Martin" onChange={(e) => setFormItems((prev) => prev.map((r, i) => i === idx ? { ...r, author: e.target.value } : r))} />
                      </label>
                      <label className="acq-field">
                        <span>ISBN</span>
                        <input value={it.isbn} readOnly={Boolean(it.bookId)} placeholder="VD: 978-0134494166" onChange={(e) => setFormItems((prev) => prev.map((r, i) => i === idx ? { ...r, isbn: e.target.value } : r))} />
                      </label>
                    </div>

                    <div className="acq-form-grid acq-form-grid--3">
                      <label className="acq-field">
                        <span>Năm xuất bản</span>
                        <input type="number" min={1000} max={new Date().getFullYear() + 1} value={it.publishYear} readOnly={Boolean(it.bookId)} placeholder="VD: 2026" onChange={(event) => setFormItems((previous) => previous.map((row, rowIndex) => rowIndex === idx ? { ...row, publishYear: event.target.value } : row))} />
                      </label>
                      <label className="acq-field">
                        <span>Nhà xuất bản</span>
                        <input value={it.publisher} placeholder="Tên nhà xuất bản (nếu có)" onChange={(event) => setFormItems((previous) => previous.map((row, rowIndex) => rowIndex === idx ? { ...row, publisher: event.target.value } : row))} />
                      </label>
                      <label className="acq-field">
                        <span>Ngôn ngữ</span>
                        <select value={it.language} disabled={Boolean(it.bookId)} onChange={(event) => setFormItems((previous) => previous.map((row, rowIndex) => rowIndex === idx ? { ...row, language: event.target.value } : row))}>
                          <option value="vi">Tiếng Việt</option><option value="en">Tiếng Anh</option><option value="ja">Tiếng Nhật</option><option value="ko">Tiếng Hàn</option>
                        </select>
                      </label>
                    </div>

                    <label className="acq-field" style={{ display: 'block', marginTop: 10 }}>
                      <span>Mô tả sách</span>
                      <textarea rows={2} readOnly={Boolean(it.bookId)} value={it.description} placeholder="Tóm tắt nội dung sách..." onChange={(event) => setFormItems((previous) => previous.map((row, rowIndex) => rowIndex === idx ? { ...row, description: event.target.value } : row))} />
                    </label>

                    <div className="acq-field" style={{ display: 'block', marginTop: 10 }}>
                      <span>Ảnh bìa sách *</span>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                        {it.coverImageUrl && <a href={it.coverImageUrl} target="_blank" rel="noreferrer" title="Xem ảnh bìa"><img src={it.coverImageUrl} alt={`Ảnh bìa ${it.bookTitle || `đầu sách ${idx + 1}`}`} style={{ width: 72, height: 96, objectFit: 'cover', borderRadius: 8, border: '1px solid #dbe3ef' }} /></a>}
                        <label className="acq-btn acq-btn-secondary" style={{ cursor: 'pointer' }}>
                          <Upload size={14} /> {coverUploadingIndex === idx ? 'Đang tải ảnh...' : it.coverImageUrl ? 'Đổi ảnh bìa' : 'Tải ảnh bìa'}
                          <input type="file" hidden accept="image/jpeg,image/png,image/webp,image/gif" disabled={coverUploadingIndex !== null || saving} onChange={(event) => { const file = event.target.files?.[0]; if (file) void handleUploadBookCover(idx, file); event.currentTarget.value = ''; }} />
                        </label>
                        {!it.coverImageUrl && <small>Ảnh bìa bắt buộc · JPG, PNG, WEBP hoặc GIF · tối đa 10 MB.</small>}
                      </div>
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
                          <input inputMode="numeric" value={formatEditableMoney(it.unitPrice)} onChange={(e) => setFormItems((prev) => prev.map((r, i) => i === idx ? { ...r, unitPrice: parseEditableMoney(e.target.value) } : r))} />
                          </label>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {formType === 'Purchase' && (
              <div className="acq-total-bar">
                <span>Tổng dự kiến gồm tiền sách, vận chuyển và thuế (quy đổi VNĐ)</span>
                <span style={{ fontSize: 17, color: '#ea580c' }}>{formatMoney(estimatedFormTotal)}</span>
              </div>
            )}
            </div>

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

      {/* Modal: Admin fund handover / supplier payment / refund */}
      {payOpen && detail && (
        <div className="acq-modal-backdrop" role="presentation">
          <form className="acq-modal" style={{ maxWidth: 600 }} onSubmit={(event) => void handleRecordPayment(event)}>
            <div className="acq-modal-head">
              <div>
                <h2>{payType === 'FundHandover' ? '\u0058\u00e1c nh\u1eadn b\u00e0n giao ti\u1ec1n cho th\u1ee7 th\u01b0' : payType === 'SupplierPayment' ? '\u0047hi nh\u1eadn thanh to\u00e1n nh\u00e0 cung c\u1ea5p' : '\u0047hi nh\u1eadn ho\u00e0n ti\u1ec1n t\u1eeb nh\u00e0 cung c\u1ea5p'}</h2>
                <p>{payType === 'FundHandover' ? '\u0058\u00e1c nh\u1eadn Admin \u0111\u00e3 giao ti\u1ec1n cho th\u1ee7 th\u01b0. Kho\u1ea3n n\u00e0y l\u00e0 ti\u1ec1n c\u1ea5p cho th\u1ee7 th\u01b0, kh\u00f4ng ph\u1ea3i giao d\u1ecbch thanh to\u00e1n nh\u00e0 cung c\u1ea5p.' : payType === 'SupplierPayment' ? '\u0047hi nh\u1eadn giao d\u1ecbch th\u01b0 vi\u1ec7n thanh to\u00e1n cho nh\u00e0 cung c\u1ea5p.' : '\u0047hi nh\u1eadn kho\u1ea3n ho\u00e0n ti\u1ec1n th\u1ef1c nh\u1eadn t\u1eeb nh\u00e0 cung c\u1ea5p.'}</p>
              </div>
              <button type="button" className="acq-btn acq-btn-secondary" onClick={() => setPayOpen(false)}><X size={16} /></button>
            </div>
            {payType === 'FundHandover' && <div className="acq-banner acq-banner--info"><span>{'Th\u1ee7 th\u01b0 nh\u1eadn ti\u1ec1n: '}<strong>{detail.createdByName}</strong>{' - Phi\u1ebfu '}{detail.code}</span></div>}
            <label className="acq-field">
              <span>{'S\u1ed1 ti\u1ec1n (VND) *'}</span>
              <input type="text" inputMode="numeric" required value={formatEditableMoney(payAmountVnd)} onChange={(event) => setPayAmountVnd(parseEditableMoney(event.target.value))} placeholder="VD: 3.725.000" />
            </label>
            <label className="acq-field">
              <span>{payType === 'FundHandover' ? '\u0048\u00ecnh th\u1ee9c b\u00e0n giao *' : '\u0048\u00ecnh th\u1ee9c giao d\u1ecbch *'}</span>
              <select value={payMethod} onChange={(event) => { setPayMethod(event.target.value); if (event.target.value !== 'BankTransfer') setPayProofUrl(''); }}>
                <option value="Cash">{'Ti\u1ec1n m\u1eb7t'}</option>
                <option value="BankTransfer">{'Chuy\u1ec3n kho\u1ea3n ng\u00e2n h\u00e0ng'}</option>
              </select>
            </label>
            {(payType !== 'FundHandover' || payMethod === 'BankTransfer') && <label className="acq-field">
              <span>{payType === 'FundHandover' ? 'Mã giao dịch chuyển khoản (nếu có)' : 'Mã giao dịch / số hóa đơn (nếu có)'}</span>
              <input value={payRef} onChange={(event) => setPayRef(event.target.value)} placeholder={payType === 'FundHandover' ? 'Không bắt buộc' : 'VD: UNC-2026-001 (không bắt buộc)'} />
            </label>}
            {(payType !== 'FundHandover' || payMethod === 'BankTransfer') && (
              <div className="acq-field">
                <span>{payType === 'FundHandover' ? '\u1ea2nh bi\u00ean lai chuy\u1ec3n kho\u1ea3n *' : payType === 'SupplierPayment' ? 'Ảnh biên lai / chứng từ thanh toán nhà cung cấp *' : '\u0048\u00f3a \u0111\u01a1n / ch\u1ee9ng t\u1eeb giao d\u1ecbch'}</span>
                <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                  <label className="acq-btn acq-btn-secondary" style={{ cursor: 'pointer' }}>
                    <Upload size={14} /> {payProofUploading ? '\u0110ang t\u1ea3i...' : '\u0054\u1ea3i \u1ea3nh bi\u00ean lai'}
                    <input type="file" hidden accept={payType === 'Refund' ? 'image/*,application/pdf' : 'image/jpeg,image/png,image/webp'} disabled={payProofUploading} onChange={(event) => { const file = event.target.files?.[0]; if (file) { if (payType !== 'Refund') void handleUploadPaymentReceipt(file); else void handleUploadFile(file, setPayProofUrl); } event.currentTarget.value = ''; }} />
                  </label>
                  {payProofUrl && <a href={payProofUrl} target="_blank" rel="noreferrer" style={{ fontSize: 12 }}>{'Xem ch\u1ee9ng t\u1eeb \u0111\u00e3 t\u1ea3i \u2197'}</a>}
                </div>
                {payType !== 'Refund' && <small>{payType === 'FundHandover' && payMethod === 'Cash' ? 'Không bắt buộc với tiền mặt. Nếu chuyển khoản phải tải ảnh biên lai. ' : 'Bắt buộc để xác nhận giao dịch; '}Chỉ nhận JPG, PNG hoặc WEBP, tối đa 10MB.</small>}
              </div>
            )}
            <label className="acq-field">
              <span>{payType === 'FundHandover' ? 'Ghi chú bàn giao (nếu có)' : 'Ghi chú giao dịch (nếu có)'}</span>
              <textarea rows={2} value={payNotes} onChange={(event) => setPayNotes(event.target.value)} placeholder={payType === 'FundHandover' ? 'Thông tin bổ sung về việc bàn giao tiền, nếu có' : 'Thông tin bổ sung về giao dịch, nếu có'} />
            </label>
            <div className="acq-modal-footer">
              <button type="button" className="acq-btn acq-btn-secondary" onClick={() => setPayOpen(false)}>{'H\u1ee7y'}</button>
              <button type="submit" className="acq-btn acq-btn-green" disabled={saving || payProofUploading || ((payType === 'FundHandover' && payMethod === 'BankTransfer' || payType === 'SupplierPayment') && !payProofUrl)}>{payType === 'FundHandover' ? '\u0058\u00e1c nh\u1eadn \u0111\u00e3 b\u00e0n giao ti\u1ec1n' : '\u0058\u00e1c nh\u1eadn l\u01b0u'}</button>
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
                <span>Mã phiếu giao hàng (nếu có)</span>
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
              <span>Ghi chú đợt nhận (nếu có)</span>
              <textarea rows={2} value={receiveNotes} onChange={(e) => setReceiveNotes(e.target.value)} placeholder="Ghi chú thêm về đợt nhận (nếu có)..." />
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
          <form className="acq-modal" style={{ maxWidth: 560 }} onSubmit={(e) => { e.preventDefault(); void handleDeliveryDecision('WaitingSupplement', finishReason); }}>
            <div className="acq-modal-head">
              <div><h2>Báo vấn đề · Chờ nhà cung cấp bổ sung</h2><p>Phiếu vẫn tiếp tục cho đến khi nhận đủ hàng đạt chất lượng.</p></div>
              <button type="button" className="acq-btn acq-btn-secondary" onClick={() => setFinishOpen(false)}><X size={16} /></button>
            </div>
            <p style={{ margin: 0, fontSize: 13.5, color: '#334155' }}>
              Ghi rõ số lượng đã nhận, số lượng còn chờ và vấn đề cần xử lý. Nội dung này sẽ được lưu vào lịch sử và thông báo cho Admin.
            </p>
            <label className="acq-field">
              <span>Báo cáo tình trạng và số lượng cần bổ sung *</span>
              <textarea rows={3} required value={finishReason} onChange={(e) => setFinishReason(e.target.value)} />
            </label>
            <div className="acq-modal-footer">
              <button type="button" className="acq-btn acq-btn-secondary" onClick={() => setFinishOpen(false)}>Hủy</button>
              <button type="submit" className="acq-btn acq-btn-warn" disabled={saving}>Gửi báo cáo cho Admin</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

export default BookAcquisitionPage;
