import React, { useCallback, useEffect, useState, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  BookOpen,
  Plus,
  Search,
  Layers,
  AlertCircle,
  BookMarked,
  Image as ImageIcon,
  RefreshCw,
  Archive,
  RotateCcw,
} from 'lucide-react';
import { useAuthStore } from '../../auth/store/useAuthStore';
import { useToast } from '../../../components/ui/useToast';
import { parseApiResponse } from '../../../lib/api';
import { normalizeSearchText } from '../../../lib/searchText';
import './LibrarianCategoriesPage.css';

const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:5278';

export interface CategoryItem {
  id: string;
  code: string;
  name: string;
  description?: string | null;
  imageUrl?: string | null;
  bookCount: number;
  createdAt?: string;
}

interface BookSearchResult {
  id: string;
  title: string;
  code: string;
  coverImageUrl?: string | null;
  totalCopies: number;
  onShelfCopies: number;
  inWarehouseCopies: number;
  unavailableCopies: number;
}

interface ApiEnvelope<T> {
  success?: boolean;
  data?: T;
  error?: string;
}

// Fallback background image patterns for categories without custom image
const FALLBACK_GRADIENTS = [
  'linear-gradient(135deg, #ff7e5f 0%, #feb47b 100%)',
  'linear-gradient(135deg, #6a11cb 0%, #2575fc 100%)',
  'linear-gradient(135deg, #0ba360 0%, #3cba92 100%)',
  'linear-gradient(135deg, #f857a6 0%, #ff5858 100%)',
  'linear-gradient(135deg, #4facfe 0%, #00f2fe 100%)',
  'linear-gradient(135deg, #fa709a 0%, #fee140 100%)',
  'linear-gradient(135deg, #30cfd0 0%, #330867 100%)',
];

const LibrarianCategoriesPage: React.FC = () => {
  const navigate = useNavigate();
  const accessToken = useAuthStore((s) => s.accessToken);
  const { showToast } = useToast();

  const [categories, setCategories] = useState<CategoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [bookSearchTerm, setBookSearchTerm] = useState('');
  const [bookSearchResults, setBookSearchResults] = useState<BookSearchResult[]>([]);
  const [bookSearchLoading, setBookSearchLoading] = useState(false);
  const [bookSearchError, setBookSearchError] = useState<string | null>(null);
  const [deletedItems, setDeletedItems] = useState<{ books: Array<{ id: string; title: string; code: string; totalCopies: number }>; categories: Array<{ id: string; name: string }> }>({ books: [], categories: [] });
  const [showDeletedItems, setShowDeletedItems] = useState(false);
  const [loadingDeletedItems, setLoadingDeletedItems] = useState(false);

  const requestCategories = useCallback(async () => {
    const headers: Record<string, string> = {};
      if (accessToken) headers['Authorization'] = `Bearer ${accessToken}`;

    const res = await fetch(`${API_BASE_URL}/api/v1/categories`, { headers });
    const json = await parseApiResponse<{ success?: boolean; data?: CategoryItem[]; error?: string }>(res);

    if (!res.ok) throw new Error(json?.error || 'Không thể tải danh sách danh mục sách.');
    return Array.isArray(json?.data) ? json.data : [];
  }, [accessToken]);

  useEffect(() => {
    let cancelled = false;
    const loadCategories = async () => {
      try {
        const data = await requestCategories();
        if (!cancelled) setCategories(data);
      } catch (err: unknown) {
        if (cancelled) return;
        console.error('Error fetching categories:', err);
        setError('Không thể tải danh sách danh mục sách. Vui lòng thử lại sau.');
        showToast({
          type: 'error',
          title: 'Lỗi tải danh mục',
          message: err instanceof Error
            ? `Không thể tải danh mục: ${err.message}`
            : 'Không thể kết nối đến máy chủ để tải danh mục.',
        });
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void loadCategories();
    return () => { cancelled = true; };
  }, [requestCategories, showToast]);

  const retryFetchCategories = () => {
    setLoading(true);
    setError(null);
    void requestCategories()
      .then(setCategories)
      .catch((err: unknown) => {
        console.error('Error fetching categories:', err);
        setError('Không thể tải danh sách danh mục sách. Vui lòng thử lại sau.');
        showToast({
          type: 'error',
          title: 'Lỗi tải danh mục',
          message: err instanceof Error
            ? `Không thể tải danh mục: ${err.message}`
            : 'Không thể kết nối đến máy chủ để tải danh mục.',
        });
      })
      .finally(() => setLoading(false));
  };

  const loadDeletedItems = async () => {
    setLoadingDeletedItems(true);
    try {
      const headers: Record<string, string> = {};
      if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
      const [booksResponse, categoriesResponse] = await Promise.all([
        fetch(`${API_BASE_URL}/api/v1/books/deleted`, { headers }),
        fetch(`${API_BASE_URL}/api/v1/categories/deleted`, { headers }),
      ]);
      const [booksResult, categoriesResult] = await Promise.all([
        parseApiResponse<{ success?: boolean; data?: Array<{ id: string; title: string; code: string; totalCopies: number }> }>(booksResponse),
        parseApiResponse<{ success?: boolean; data?: Array<{ id: string; name: string }> }>(categoriesResponse),
      ]);
      if (!booksResponse.ok || !categoriesResponse.ok) throw new Error('Không thể tải danh sách đã xóa.');
      setDeletedItems({ books: booksResult?.data ?? [], categories: categoriesResult?.data ?? [] });
    } catch (caught) {
      showToast({ type: 'error', title: 'Không tải được mục đã xóa', message: caught instanceof Error ? caught.message : 'Vui lòng thử lại.' });
    } finally { setLoadingDeletedItems(false); }
  };

  const restoreItem = async (kind: 'books' | 'categories', id: string) => {
    try {
      const headers: Record<string, string> = {};
      if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
      const response = await fetch(`${API_BASE_URL}/api/v1/${kind}/${id}/restore`, { method: 'POST', headers });
      const result = await parseApiResponse<{ success?: boolean; error?: string }>(response);
      if (!response.ok || !result?.success) throw new Error(result?.error || 'Không thể khôi phục mục này.');
      showToast({ type: 'success', title: 'Đã khôi phục', message: kind === 'books' ? 'Đầu sách đã được đưa lại vào danh mục.' : 'Danh mục đã được khôi phục.' });
      await Promise.all([loadDeletedItems(), requestCategories().then(setCategories)]);
    } catch (caught) {
      showToast({ type: 'error', title: 'Khôi phục không thành công', message: caught instanceof Error ? caught.message : 'Vui lòng thử lại.' });
    }
  };

  // Filtered categories
  const filteredCategories = useMemo(() => {
    if (!searchTerm.trim()) return categories;
    const lower = normalizeSearchText(searchTerm);
    return categories.filter(
      (c) =>
        normalizeSearchText(c.name).includes(lower) ||
        (c.description && normalizeSearchText(c.description).includes(lower))
    );
  }, [categories, searchTerm]);

  // Aggregate stats
  const totalBooks = useMemo(() => {
    return categories.reduce((sum, c) => sum + (c.bookCount || 0), 0);
  }, [categories]);

  useEffect(() => {
    const term = bookSearchTerm.trim();
    if (!term) {
      const timer = window.setTimeout(() => {
        setBookSearchResults([]);
        setBookSearchError(null);
        setBookSearchLoading(false);
      }, 0);
      return () => window.clearTimeout(timer);
    }
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setBookSearchLoading(true);
      setBookSearchError(null);
      try {
        const headers: Record<string, string> = {};
        if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
        const params = new URLSearchParams({ search: term, limit: '30' });
        const response = await fetch(`${API_BASE_URL}/api/v1/copies/book-groups?${params}`, { headers, signal: controller.signal });
        const result = await parseApiResponse<ApiEnvelope<BookSearchResult[]>>(response);
        if (!response.ok || !result?.success) throw new Error(result?.error || 'Không thể tìm đầu sách.');
        setBookSearchResults(result.data ?? []);
      } catch (caught) {
        if (controller.signal.aborted) return;
        setBookSearchError(caught instanceof Error ? caught.message : 'Không thể tìm đầu sách.');
        setBookSearchResults([]);
      } finally {
        if (!controller.signal.aborted) setBookSearchLoading(false);
      }
    }, 180);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [accessToken, bookSearchTerm]);

  return (
    <div className="lib-cat-container">
      {/* Page Header */}
      <header className="lib-cat-header">
        <div className="lib-cat-header-info">
          <div className="lib-cat-eyebrow">
            <BookOpen size={15} />
            <span>KHÔNG GIAN THỦ THƯ • QUẢN LÝ BIÊN MỤC</span>
          </div>
          <h1>Danh mục đầu sách</h1>
          <p className="lib-cat-desc">Phân loại danh mục, quản lý đầu sách và thông tin tài liệu trong thư viện.</p>
        </div>

        <div className="lib-cat-actions">
          <button type="button" className="lib-cat-btn-add" onClick={() => { setShowDeletedItems((open) => !open); if (!showDeletedItems) void loadDeletedItems(); }}>
            <Archive size={18} /><span>{showDeletedItems ? 'Ẩn mục đã xóa' : 'Đã xóa & khôi phục'}</span>
          </button>
          <button
            type="button"
            className="lib-cat-btn-add"
            onClick={() => navigate('/librarian/books/categories/new')}
          >
            <Plus size={18} />
            <span>Thêm danh mục sách</span>
          </button>
        </div>
      </header>
      {showDeletedItems && <section className="lib-cat-pnc-panel lib-cat-deleted-panel">
        <div className="lib-cat-pnc-header"><div className="lib-cat-pnc-title-group"><div className="lib-cat-pnc-pill">THÙNG LƯU TRỮ</div><h2 className="lib-cat-pnc-title">Mục đã xóa mềm</h2><span className="lib-cat-pnc-count">Có thể khôi phục khi cần</span></div><button type="button" className="lib-cat-refresh-btn" onClick={() => void loadDeletedItems()} disabled={loadingDeletedItems}><RefreshCw size={16} className={loadingDeletedItems ? 'spinning' : ''} /></button></div>
        {loadingDeletedItems ? <p>Đang tải...</p> : <div className="lib-cat-deleted-list">
          {deletedItems.categories.map((item) => <article key={`category-${item.id}`}><div><strong>Danh mục · {item.name}</strong><small>Đã xóa mềm; sách liên kết vẫn được giữ.</small></div><button type="button" onClick={() => void restoreItem('categories', item.id)}><RotateCcw size={15} /> Khôi phục</button></article>)}
          {deletedItems.books.map((item) => <article key={`book-${item.id}`}><div><strong>Đầu sách · {item.title}</strong><small>{item.code} · {item.totalCopies} bản sao</small></div><button type="button" onClick={() => void restoreItem('books', item.id)}><RotateCcw size={15} /> Khôi phục</button></article>)}
          {!deletedItems.categories.length && !deletedItems.books.length && <p>Không có danh mục hoặc đầu sách đã xóa.</p>}
        </div>}
      </section>}
      {/* Quick Metrics Bar */}
      <section className="lib-cat-metrics-grid">
        <div className="lib-cat-metric-card">
          <div className="lib-cat-metric-icon orange">
            <Layers size={22} />
          </div>
          <div>
            <span className="lib-cat-metric-label">Tổng danh mục sách</span>
            <strong className="lib-cat-metric-value">{categories.length}</strong>
          </div>
        </div>

        <div className="lib-cat-metric-card">
          <div className="lib-cat-metric-icon blue">
            <BookMarked size={22} />
          </div>
          <div>
            <span className="lib-cat-metric-label">Tổng đầu sách đang quản lý</span>
            <strong className="lib-cat-metric-value">{totalBooks}</strong>
          </div>
        </div>
      </section>

      <section className="lib-cat-pnc-panel lib-cat-book-search-panel" aria-label="Tìm kiếm đầu sách">
        <div className="lib-cat-pnc-header">
          <div className="lib-cat-pnc-title-group">
            <div className="lib-cat-pnc-pill">TRA CỨU KHO</div>
            <h2 className="lib-cat-pnc-title">Tìm đầu sách và vị trí bản sao</h2>
            <span className="lib-cat-pnc-count">Gõ tên sách hoặc mã sách để xem ảnh và số lượng</span>
          </div>
          <div className="lib-cat-pnc-controls">
            <label className="lib-cat-pnc-search lib-cat-book-search-input">
              <Search size={16} />
              <input type="search" placeholder="Nhập tên hoặc mã sách..." value={bookSearchTerm} onChange={(event) => setBookSearchTerm(event.target.value)} aria-label="Tìm đầu sách" />
              {bookSearchTerm && <button type="button" className="lib-cat-pnc-clear" onClick={() => setBookSearchTerm('')} aria-label="Xóa nội dung tìm kiếm">×</button>}
            </label>
          </div>
        </div>
        {bookSearchTerm.trim() && (bookSearchLoading ? <div className="lib-cat-book-search-state">Đang tìm sách...</div>
          : bookSearchError ? <div className="lib-cat-book-search-state is-error" role="alert">{bookSearchError}</div>
          : bookSearchResults.length ? <div className="lib-cat-book-search-results">
            {bookSearchResults.map((book) => <button type="button" className="lib-cat-book-result" key={book.id} onClick={() => navigate(`/librarian/books/${book.id}`)}>
              {book.coverImageUrl ? <img src={book.coverImageUrl} alt={`Bìa sách ${book.title}`} loading="lazy" /> : <span className="lib-cat-book-result-placeholder"><BookOpen size={24} /></span>}
              <span className="lib-cat-book-result-info"><strong>{book.title}</strong><small>Mã sách: {book.code}</small><span className="lib-cat-book-result-counts"><span>Tổng: {book.totalCopies}</span><span>Trên kệ: {book.onShelfCopies}</span><span>Trong kho: {book.inWarehouseCopies}</span>{book.unavailableCopies > 0 && <span>Không sẵn sàng: {book.unavailableCopies}</span>}</span></span>
            </button>)}
          </div> : <div className="lib-cat-book-search-state">Không tìm thấy đầu sách phù hợp.</div>)}
      </section>

      {/* Main Categories Panel - Model Inspired by Nhà Sách Phương Nam */}
      <section className="lib-cat-pnc-panel">
        <div className="lib-cat-pnc-header">
          <div className="lib-cat-pnc-title-group">
            <div className="lib-cat-pnc-pill">DANH MỤC THƯ VIỆN</div>
            <h2 className="lib-cat-pnc-title">Danh sách danh mục sách</h2>
            <span className="lib-cat-pnc-count">
              (Hiển thị {filteredCategories.length}/{categories.length} danh mục)
            </span>
          </div>

          <div className="lib-cat-pnc-controls">
            {/* Quick search */}
            <div className="lib-cat-pnc-search">
              <Search size={16} />
              <input
                type="text"
                placeholder="Tìm danh mục..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
              />
            </div>

            {/* Refresh */}
            <button
              type="button"
              className="lib-cat-refresh-btn"
              onClick={retryFetchCategories}
              title="Làm mới danh sách"
            >
              <RefreshCw size={16} className={loading ? 'spinning' : ''} />
            </button>
          </div>
        </div>

        {/* Categories Horizontal Strip */}
        {loading ? (
          <div className="lib-cat-pnc-loading">
            <div className="lib-cat-spinner" />
            <p>Đang tải danh mục sách...</p>
          </div>
        ) : error ? (
          <div className="lib-cat-pnc-error">
            <AlertCircle size={28} />
            <p>{error}</p>
            <button type="button" onClick={retryFetchCategories} className="lib-cat-retry-btn">
              Thử lại
            </button>
          </div>
        ) : filteredCategories.length === 0 ? (
          <div className="lib-cat-pnc-empty">
            <ImageIcon size={42} />
            <p>{searchTerm ? `Không có danh mục nào phù hợp "${searchTerm}"` : 'Chưa có danh mục sách nào.'}</p>
            {!searchTerm && (
              <button
                type="button"
                className="lib-cat-btn-add-sm"
                onClick={() => navigate('/librarian/books/categories/new')}
              >
                <Plus size={16} />
                <span>Thêm danh mục mới</span>
              </button>
            )}
          </div>
        ) : (
          <div className="lib-cat-pnc-strip-wrapper">
            <div className="lib-cat-pnc-strip">
              {filteredCategories.map((cat, idx) => {
                const fallbackGradient = FALLBACK_GRADIENTS[idx % FALLBACK_GRADIENTS.length];
                return (
                  <div
                    key={cat.id}
                    className="lib-cat-pnc-item"
                    onClick={() => navigate(`/librarian/books/categories/${cat.id}`)}
                    title={`Click để xem các đầu sách và quản lý "${cat.name}"`}
                  >
                    {/* Top: Category Image / Icon */}
                    <div className="lib-cat-pnc-icon-box">
                      {cat.imageUrl ? (
                        <img
                          src={cat.imageUrl}
                          alt={cat.name}
                          className="lib-cat-pnc-img"
                          loading="lazy"
                        />
                      ) : (
                        <div className="lib-cat-pnc-fallback" style={{ background: fallbackGradient }}>
                          <BookOpen size={28} color="#ffffff" />
                        </div>
                      )}
                    </div>

                    {/* Bottom: Only Category Name (Sample 1 Style) */}
                    <span className="lib-cat-pnc-name">{cat.name}</span>
                    <span className="lib-cat-prefix">Mã danh mục: {cat.code}</span>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </section>
    </div>
  );
};

export default LibrarianCategoriesPage;
