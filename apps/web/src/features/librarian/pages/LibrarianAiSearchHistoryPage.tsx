import { useEffect, useMemo, useState, type ChangeEvent } from 'react';
import { BookOpen, CalendarDays, ChevronLeft, ChevronRight, Clock3, LoaderCircle, Search, Users, X } from 'lucide-react';
import { useAuthStore } from '../../auth/store/useAuthStore';
import { getLibrarianBookSearchHistory, type LibrarianBookSearchHistoryItem } from '../../ai/aiApi';
import './LibrarianAiSearchHistoryPage.css';

const PAGE_SIZE = 20;
type Range = '7d' | '30d' | '90d' | 'custom';

function inputDate(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function shiftDate(value: string, amount: number) {
  const date = new Date(`${value}T12:00:00`);
  date.setDate(date.getDate() + amount);
  return inputDate(date);
}

const formatDate = (value: string) => new Intl.DateTimeFormat('vi-VN', {
  dateStyle: 'medium', timeStyle: 'short',
}).format(new Date(value));

export default function LibrarianAiSearchHistoryPage() {
  const accessToken = useAuthStore((state) => state.accessToken);
  const today = inputDate(new Date());
  const [range, setRange] = useState<Range>('30d');
  const [fromDate, setFromDate] = useState(() => shiftDate(today, -29));
  const [toDate, setToDate] = useState(today);
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [items, setItems] = useState<LibrarianBookSearchHistoryItem[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<LibrarianBookSearchHistoryItem | null>(null);
  const invalidRange = fromDate > toDate;

  const bookSearchCount = useMemo(() => items.reduce((sum, item) => sum + item.sources.filter((source) => source.sourceType === 'book').length, 0), [items]);
  const readerCount = useMemo(() => new Set(items.map((item) => item.readerCode || item.readerName)).size, [items]);

  useEffect(() => {
    const timer = window.setTimeout(() => setSearch(searchInput.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    if (!accessToken || invalidRange) {
      return;
    }
    let active = true;
    const from = new Date(`${fromDate}T00:00:00`).toISOString();
    const end = new Date(`${toDate}T00:00:00`);
    end.setDate(end.getDate() + 1);
    const to = end.toISOString();
    const timer = window.setTimeout(() => {
      if (!active) return;
      setLoading(true);
      setError('');
      void getLibrarianBookSearchHistory(accessToken, { from, to, search, page, pageSize: PAGE_SIZE })
        .then((result) => {
          if (!active) return;
          setItems(result.items);
          setTotal(result.total);
        })
        .catch((loadError: unknown) => {
          if (active) setError(loadError instanceof Error ? loadError.message : 'Kh??ng t???i ???????c l???ch s??? t??m s??ch.');
        })
        .finally(() => { if (active) setLoading(false); });
    }, 0);
    return () => { active = false; window.clearTimeout(timer); };
  }, [accessToken, fromDate, toDate, search, page, invalidRange]);

  useEffect(() => {
    if (!selected) return;
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === 'Escape') setSelected(null); };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [selected]);

  const chooseRange = (next: Range) => {
    setRange(next);
    setPage(1);
    if (next !== 'custom') {
      const days = Number.parseInt(next, 10);
      const currentDay = inputDate(new Date());
      setToDate(currentDay);
      setFromDate(shiftDate(currentDay, 1 - days));
    }
  };

  const changeDate = (setter: (value: string) => void) => (event: ChangeEvent<HTMLInputElement>) => {
    setRange('custom');
    setPage(1);
    setter(event.target.value);
  };

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <section className="librarian-ai-history">
      <header className="librarian-ai-history-heading">
        <span className="librarian-ai-history-eyebrow"><BookOpen size={15} /> KHÔNG GIAN THỦ THƯ · TRA CỨU AI</span>
        <div><div><h1>Lịch sử tìm sách AI</h1><p>Các câu hỏi thuộc chủ đề “Thông tin & tìm sách” trong chatbox bạn đọc.</p></div><span className="librarian-ai-history-live"><span /> Đang cập nhật theo bộ lọc</span></div>
      </header>

      <div className="librarian-ai-history-stats">
        <article><span><Search size={17} /></span><div><strong>{total.toLocaleString('vi-VN')}</strong><small>Lượt tìm trong khoảng thời gian</small></div></article>
        <article><span><Users size={17} /></span><div><strong>{readerCount.toLocaleString('vi-VN')}</strong><small>Bạn đọc trong trang hiện tại</small></div></article>
        <article><span><BookOpen size={17} /></span><div><strong>{bookSearchCount.toLocaleString('vi-VN')}</strong><small>Lượt khớp đầu sách trong trang</small></div></article>
      </div>

      <section className="librarian-ai-history-panel">
        <div className="librarian-ai-history-toolbar">
          <div className="librarian-ai-range-control" aria-label="Lọc lịch sử theo thời gian">
            <span><Clock3 size={16} /> Khoảng thời gian</span>
            {(['7d', '30d', '90d', 'custom'] as const).map((item) => <button type="button" key={item} className={range === item ? 'is-active' : ''} onClick={() => chooseRange(item)}>{item === 'custom' ? 'Tùy chỉnh' : `${item.slice(0, -1)} ngày`}</button>)}
          </div>
          <div className="librarian-ai-date-range">
            <label><CalendarDays size={15} /><span className="sr-only">Từ ngày</span><input type="date" value={fromDate} max={toDate} onChange={changeDate(setFromDate)} /></label>
            <span>đến</span>
            <label><span className="sr-only">Đến ngày</span><input type="date" value={toDate} min={fromDate} max={today} onChange={changeDate(setToDate)} /></label>
          </div>
        </div>

        <div className="librarian-ai-history-search"><Search size={17} /><input value={searchInput} onChange={(event) => { setSearchInput(event.target.value); setPage(1); }} placeholder="Tìm câu hỏi, câu trả lời hoặc bạn đọc…" /></div>
        {invalidRange && <p className="librarian-ai-history-error">Ngày bắt đầu cần trước hoặc bằng ngày kết thúc.</p>}
        {error && <p className="librarian-ai-history-error" role="alert">{error}</p>}

        <div className="librarian-ai-history-table-wrap">
          <table className="librarian-ai-history-table">
            <thead><tr><th>Thời điểm</th><th>Bạn đọc</th><th>Nội dung tìm kiếm</th><th>Đầu sách liên quan</th><th /></tr></thead>
            <tbody>
              {loading ? <tr><td colSpan={5} className="librarian-ai-history-state"><LoaderCircle size={19} className="ai-spin" /> Đang tải lịch sử…</td></tr>
                : items.length === 0 ? <tr><td colSpan={5} className="librarian-ai-history-state"><span><Search size={20} /></span><strong>Chưa có lịch sử trong khoảng thời gian này</strong><small>Thử mở rộng khoảng ngày hoặc đổi từ khóa tìm.</small></td></tr>
                  : items.map((item) => {
                    const books = item.sources.filter((source) => source.sourceType === 'book');
                    return <tr key={item.id}>
                      <td><time dateTime={item.createdAt}>{formatDate(item.createdAt)}</time></td>
                      <td><strong>{item.readerName}</strong><small>{item.readerCode || 'Bạn đọc thư viện'}</small></td>
                      <td><p className="librarian-ai-history-question">{item.question}</p><p className="librarian-ai-history-answer">{item.answer}</p></td>
                      <td><span className="librarian-ai-book-count">{books.length} đầu sách</span>{books.slice(0, 2).map((book) => <small className="librarian-ai-history-book" key={book.sourceId}>{book.title}</small>)}</td>
                      <td><button type="button" className="librarian-ai-history-view" onClick={() => setSelected(item)}>Chi tiết</button></td>
                    </tr>;
                  })}
            </tbody>
          </table>
        </div>

        <footer className="librarian-ai-history-pagination"><span>Hiển thị {total === 0 ? 0 : (page - 1) * PAGE_SIZE + 1}–{Math.min(page * PAGE_SIZE, total)} / {total.toLocaleString('vi-VN')} lượt</span><div><button type="button" aria-label="Trang trước" disabled={page <= 1 || loading} onClick={() => setPage((current) => current - 1)}><ChevronLeft size={17} /></button><span>Trang {page} / {totalPages}</span><button type="button" aria-label="Trang sau" disabled={page >= totalPages || loading} onClick={() => setPage((current) => current + 1)}><ChevronRight size={17} /></button></div></footer>
      </section>

      {selected && <div className="librarian-ai-history-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setSelected(null); }}>
        <section className="librarian-ai-history-dialog" role="dialog" aria-modal="true" aria-labelledby="librarian-ai-history-dialog-title">
          <header><div><span><BookOpen size={18} /></span><div><h2 id="librarian-ai-history-dialog-title">Chi tiết lượt tìm sách</h2><p>{formatDate(selected.createdAt)} · {selected.readerName}{selected.readerCode ? ` · ${selected.readerCode}` : ''}</p></div></div><button type="button" aria-label="Đóng" onClick={() => setSelected(null)}><X size={18} /></button></header>
          <div className="librarian-ai-history-dialog-body"><section><span>CÂU HỎI</span><p>{selected.question}</p></section><section><span>PHẢN HỒI AI</span><p>{selected.answer}</p></section>
            {selected.sources.length > 0 && <section><span>ĐẦU SÁCH VÀ NGUỒN THAM KHẢO</span><ul>{selected.sources.map((source) => <li key={`${source.sourceType}-${source.sourceId}`}><strong>{source.title}</strong>{source.author && <small>{source.author}</small>}</li>)}</ul></section>}
          </div>
          <footer><button type="button" onClick={() => setSelected(null)}>Đóng</button></footer>
        </section>
      </div>}
    </section>
  );
}
