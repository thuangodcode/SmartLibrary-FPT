import { useEffect, useMemo, useState } from 'react';
import { Bookmark, Clock3, Download, ExternalLink, Search, Sparkles, X } from 'lucide-react';
import { useHomeCategories } from '../../home/hooks/useHomeData';
import { useToast } from '../../../components/ui/useToast';
import {
  collectAcquisitionSuggestions,
  getAcquisitionSuggestionHistory,
  type AiSettingsStatus,
  type MarketBookAnalysisHistoryItem,
  type MarketBookAnalysisResult,
  type MarketBookSuggestion,
} from '../../ai/aiApi';
import './MarketBookAcquisitionPanel.css';

const AUTOMATIC_SOURCE_NAMES = ['SearXNG', 'Google Books', 'Open Library'] as const;
const SAVED_KEY = 'smartlibrary:market-book-acquisitions:saved';

function loadSavedTitles(): string[] {
  try {
    const value = JSON.parse(localStorage.getItem(SAVED_KEY) ?? '[]');
    return Array.isArray(value) ? value.filter((title): title is string => typeof title === 'string') : [];
  } catch {
    return [];
  }
}

const formatCount = (value: number) => new Intl.NumberFormat('vi-VN').format(value);
const formatPrice = (value: number) => `${new Intl.NumberFormat('vi-VN').format(value)} ₫`;
const formatDate = (value?: string | null) => value ? new Date(value).toLocaleString('vi-VN') : 'Không có thời điểm nguồn';

export default function MarketBookAcquisitionPanel({
  accessToken,
  status,
}: {
  accessToken: string;
  status: AiSettingsStatus;
}) {
  const { showToast } = useToast();
  const categoriesQuery = useHomeCategories();
  const [category, setCategory] = useState('');
  const [analyzing, setAnalyzing] = useState(false);
  const [analysis, setAnalysis] = useState<MarketBookAnalysisResult | null>(null);
  const [history, setHistory] = useState<MarketBookAnalysisHistoryItem[]>([]);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [priority, setPriority] = useState('');
  const [savedTitles, setSavedTitles] = useState<string[]>(loadSavedTitles);


  useEffect(() => {
    let active = true;
    void getAcquisitionSuggestionHistory(accessToken)
      .then((items) => { if (active) setHistory(items); })
      .catch(() => undefined);
    return () => { active = false; };
  }, [accessToken]);

  useEffect(() => {
    if (!historyOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === 'Escape') setHistoryOpen(false); };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [historyOpen]);

  const shownBooks = useMemo(() => (analysis?.suggestions ?? [])
    .filter((book) => !search.trim() || `${book.title} ${book.author ?? ''} ${book.publisher ?? ''}`.toLocaleLowerCase('vi').includes(search.trim().toLocaleLowerCase('vi')))
    .filter((book) => !priority || book.priority === priority)
    .sort((left, right) => right.score - left.score), [analysis, priority, search]);

  const collect = async () => {
    if (!category) {
      showToast({ type: 'error', title: 'Chưa chọn danh mục', message: 'Chọn danh mục sách cần nghiên cứu trước.' });
      return;
    }
    setAnalyzing(true);
    try {
      const result = await collectAcquisitionSuggestions(accessToken, category);
      setAnalysis(result);
      setSearch('');
      setPriority('');
      setHistory(await getAcquisitionSuggestionHistory(accessToken));
      showToast({ type: 'success', title: 'Đã thu thập dữ liệu', message: `Đã thu thập ${result.importedRecordCount} sách từ ${result.sourceCount} nguồn tự động.` });
    } catch (error) {
      showToast({ type: 'error', title: 'Không thu thập được dữ liệu', message: error instanceof Error ? error.message : 'Lỗi không xác định.' });
    } finally {
      setAnalyzing(false);
    }
  };

  const toggleSaved = (title: string) => {
    const next = savedTitles.includes(title) ? savedTitles.filter((item) => item !== title) : [...savedTitles, title];
    setSavedTitles(next);
    localStorage.setItem(SAVED_KEY, JSON.stringify(next));
  };

  const exportBooks = (books: MarketBookSuggestion[]) => {
    if (!books.length) return;
    const columns = ['title', 'author', 'publisher', 'category', 'score', 'priority', 'referencePrice', 'readCount', 'viewCount', 'salesCount', 'averageRating', 'ratingCount', 'sources'];
    const quote = (value: unknown) => `"${String(value ?? '').replaceAll('"', '""')}"`;
    const lines = [columns.join(','), ...books.map((book) => [
      book.title, book.author, book.publisher, book.category, book.score, book.priority,
      book.referencePrice, book.readCount, book.viewCount, book.salesCount, book.averageRating,
      book.ratingCount, book.sources.map((source) => `${source.sourceName}: ${source.sourceUrl}`).join(' | '),
    ].map(quote).join(','))];
    const url = URL.createObjectURL(new Blob([`\uFEFF${lines.join('\r\n')}`], { type: 'text/csv;charset=utf-8' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `goi-y-nhap-sach-${new Date().toISOString().slice(0, 10)}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  return (
    <section className="ai-biz-card market-acquisition">
      <header className="market-acquisition-heading">
        <div>
          <h2><Sparkles size={17} /> AI đề xuất sách nên nhập</h2>
          <p>Tìm sách mới theo danh mục từ nguồn công khai miễn phí, rồi dùng AI đã cấu hình để phân tích và loại sách thư viện đang có.</p>
        </div>
        {analysis && <span className="market-acquisition-date">Cập nhật {formatDate(analysis.analyzedAt)}</span>}
      </header>

      <div className="market-acquisition-integrations">
        {AUTOMATIC_SOURCE_NAMES.map((name) => {
          const source = analysis?.sources.find((item) => item.sourceName === name);
          return (
            <div className="market-source-status" key={name}>
              <strong>{name}</strong>
              <span className={source?.isAutomaticConnection ? 'is-imported' : ''}>
                {name === 'SearXNG' && source?.resultCount
                  ? `${source.resultCount} kết quả web · ${source.bookCount} đầu sách nhận diện`
                  : source?.isAutomaticConnection
                    ? `Đã kết nối tự động · ${source.bookCount} sách`
                    : source?.bookCount
                      ? `Đã nhập CSV · ${source.bookCount} sách`
                      : 'Chưa có dữ liệu'}
              </span>
              {source?.lastCapturedAt && <small>Ghi nhận dữ liệu {formatDate(source.lastCapturedAt)}</small>}
              {source?.lastImportedAt && <small>Nhập dữ liệu {formatDate(source.lastImportedAt)}</small>}
              {source?.error && <small className="is-error">{source.error}</small>}
            </div>
          );
        })}
      </div>

      <p className="market-acquisition-notice">
        SearXNG tìm xu hướng theo danh mục trên Tiki, Fahasa, Nhà sách Phương Nam, Waka và các website liên quan. {status.provider === 'ollama' ? 'Ollama' : status.provider} phân tích nội dung cùng URL nguồn; Google Books/Open Library bổ sung metadata và ISBN. Sách trùng được gộp, vẫn giữ từng website và thời điểm ghi nhận. Kết quả tìm kiếm không thay thế số liệu bán chính thức; sách đã có trong thư viện sẽ bị loại.
      </p>

      <div className="market-acquisition-import">
        <label>
          Danh mục nghiên cứu
          <select required value={category} onChange={(event) => setCategory(event.target.value)}>
            <option value="">Chọn danh mục</option>
            {(categoriesQuery.data ?? []).map((item) => <option value={item.name} key={item.id}>{item.name}</option>)}
          </select>
        </label>
        <div className="market-acquisition-actions">
          <button type="button" className="ai-btn ai-btn--primary" onClick={() => void collect()} disabled={analyzing || !category}>
            <Sparkles size={14} /> {analyzing ? 'Đang tìm và phân tích…' : 'Tìm sách và phân tích bằng AI'}
          </button>
        </div>
      </div>

      {analysis && (
        <>
          <div className="market-acquisition-stats">
            <div><strong>{analysis.suggestedBookCount}</strong><span>Sách mới được đề xuất</span></div>
            <div><strong>{analysis.highlyRecommendedCount}</strong><span>Rất nên nhập</span></div>
            <div><strong>{analysis.sourceCount}</strong><span>Nguồn có dữ liệu</span></div>
            <div><strong>{analysis.importedRecordCount}</strong><span>Bản ghi thị trường</span></div>
          </div>
          <details className="market-acquisition-summary">
            <summary><Sparkles size={15} /> Tóm tắt phân tích AI <span>Xem nội dung</span></summary>
            <p>{analysis.summary}</p>
          </details>
          <p className="market-acquisition-scoring">
            Chỉ xếp điểm khi nguồn có số liệu đánh giá công khai. Kết quả tìm kiếm dùng làm bằng chứng xu hướng; Google Books và Open Library chỉ bổ sung thông tin thư mục. Sách chưa có chỉ số phổ biến sẽ không được gán điểm.
          </p>
          <div className="market-acquisition-filters">
            <label><Search size={15} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Tìm tên sách, tác giả hoặc NXB" /></label>
            <select value={priority} onChange={(event) => setPriority(event.target.value)}>
              <option value="">Mọi mức ưu tiên</option>
              {[...new Set(analysis.suggestions.map((book) => book.priority))].map((value) => <option value={value} key={value}>{value}</option>)}
            </select>
            <button type="button" className="ai-btn" onClick={() => exportBooks(shownBooks)}><Download size={14} /> Xuất CSV</button>
            <button type="button" className="ai-btn" onClick={() => exportBooks(analysis.suggestions.filter((book) => savedTitles.includes(book.title)))}>
              <Bookmark size={14} /> Xuất sách đã lưu ({analysis.suggestions.filter((book) => savedTitles.includes(book.title)).length})
            </button>
          </div>
          {shownBooks.length > 0 ? (
            <div className="market-acquisition-results">
              {shownBooks.map((book) => <MarketBookCard key={`${book.title}-${book.isbn ?? ''}`} book={book} saved={savedTitles.includes(book.title)} onToggleSaved={() => toggleSaved(book.title)} />)}
            </div>
          ) : (analysis.webResults?.length ?? 0) > 0 ? (
            <section className="market-web-results" aria-labelledby="market-web-results-title">
              <header><div><h3 id="market-web-results-title">Kết quả web tìm được</h3><p>AI chưa nhận diện được đầu sách đủ chắc chắn; bạn vẫn có thể xem trực tiếp các trang nguồn và nội dung tìm kiếm.</p></div><span>{analysis.webResults!.length} kết quả</span></header>
              <div className="market-web-results-list">
                {analysis.webResults!.slice(0, 20).map((result, index) => (
                  <article className="market-web-result" key={`${result.sourceUrl}-${index}`}>
                    <div><strong>{result.title || result.sourceName}</strong><span>{result.sourceName} ? {formatDate(result.capturedAt)}</span></div>
                    {result.snippet && <p>{result.snippet}</p>}
                    <a href={result.sourceUrl} target="_blank" rel="noopener noreferrer">M? trang ngu?n <ExternalLink size={13} /></a>
                  </article>
                ))}
              </div>
            </section>
          ) : <p className="ai-biz-blank">Ch?a t?m th?y k?t qu? web ho?c ??u s?ch ph? h?p. H?y th? danh m?c kh?c ho?c t?m l?i sau.</p>}
        </>
      )}
      <button type="button" className="market-history-trigger" onClick={() => setHistoryOpen(true)}>
        <Clock3 size={16} /> Lịch sử phân tích gần đây <span>{history.length}</span>
      </button>
      {historyOpen && (
        <div className="market-history-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setHistoryOpen(false); }}>
          <section className="market-history-modal" role="dialog" aria-modal="true" aria-labelledby="market-history-title">
            <header><div><span><Clock3 size={18} /></span><div><h2 id="market-history-title">Lịch sử phân tích gần đây</h2><p>Các lần tìm kiếm và phân tích sách theo danh mục.</p></div></div><button type="button" className="market-history-close" aria-label="Đóng lịch sử" onClick={() => setHistoryOpen(false)}><X size={19} /></button></header>
            {history.length === 0 ? <p className="market-history-empty">Chưa có lần phân tích nào được lưu.</p> : (
              <ol>{history.slice(0, 30).map((item) => <li key={item.analysisId}><div><strong>{item.category}</strong><span>{formatDate(item.analyzedAt)}</span></div><p>{item.suggestedBookCount} g?i ? ? {item.importedRecordCount} b?n ghi th? tr??ng</p></li>)}</ol>
            )}
            <footer><button type="button" className="ai-btn" onClick={() => setHistoryOpen(false)}>??ng</button></footer>
          </section>
        </div>
      )}
    </section>
  );
}

function MarketBookCard({ book, saved, onToggleSaved }: { book: MarketBookSuggestion; saved: boolean; onToggleSaved: () => void }) {
  const hasDemandEvidence = book.salesCount != null || book.readCount != null || book.viewCount != null
    || book.averageRating != null || book.bestRank != null;

  return (
    <article className="market-book-card">
      <div className="market-book-cover">
        {book.coverImageUrl ? <img src={book.coverImageUrl} alt={`Bìa ${book.title}`} loading="lazy" /> : <div>Chưa có ảnh bìa</div>}
        <span>{book.confidence > 0 ? `${book.score.toFixed(1)} điểm` : 'Chưa xếp hạng'}</span>
      </div>
      <div className="market-book-body">
        <div className="market-book-badges"><span>{book.category}</span><strong>{book.confidence > 0 ? book.priority : 'Thiếu dữ liệu nhu cầu'}</strong></div>
        <h3>{book.title}</h3>
        <p>{book.author || 'Chưa có thông tin tác giả'}{book.publisher ? ` · ${book.publisher}` : ''}{book.publishedYear ? ` · ${book.publishedYear}` : ''}</p>
        <div className="market-book-metrics">
          {book.referencePrice != null && <span>Giá tham khảo: <b>{formatPrice(book.referencePrice)}</b></span>}
          {book.readCount != null && <span>Lượt đọc: <b>{formatCount(book.readCount)}</b></span>}
          {book.viewCount != null && <span>Lượt xem: <b>{formatCount(book.viewCount)}</b></span>}
          {book.salesCount != null && <span>Lượt bán: <b>{formatCount(book.salesCount)}</b></span>}
          {book.averageRating != null && <span>Đánh giá: <b>{book.averageRating.toFixed(1)} / 5</b>{book.ratingCount != null ? ` · ${formatCount(book.ratingCount)} lượt` : ''}</span>}
          {book.bestRank != null && <span>Xếp hạng: <b># {formatCount(book.bestRank)}</b></span>}
          <span>Nguồn đối chiếu: <b>{book.sourceCount}</b></span>
        </div>
        {!hasDemandEvidence && <p className="market-book-data-note">Đã xác minh thông tin sách từ nguồn công khai; hiện chưa có số liệu bán, đọc hoặc đánh giá để kết luận mức độ phổ biến.</p>}
        <p className="market-book-reason">{book.reason}</p>
        <div className="market-book-source-links">
          {book.sources.map((source) => (
            <a href={source.sourceUrl} key={`${source.sourceName}-${source.sourceUrl}`} target="_blank" rel="noopener noreferrer">
              {source.sourceName} <ExternalLink size={12} />
            </a>
          ))}
        </div>
        {book.sources.filter((source) => source.evidenceSnippet).length > 0 && (
          <details className="market-book-evidence">
            <summary>Xem bằng chứng từ nguồn ({book.sources.filter((source) => source.evidenceSnippet).length})</summary>
            {book.sources.filter((source) => source.evidenceSnippet).map((source) => (
              <p key={`evidence-${source.sourceUrl}`}><b>{source.sourceName}:</b> {source.evidenceSnippet}</p>
            ))}
          </details>
        )}
        <div className="market-book-card-actions">
          <button type="button" className={`ai-btn${saved ? ' is-saved' : ''}`} onClick={onToggleSaved}>
            <Bookmark size={14} /> {saved ? 'Đã lưu muốn nhập' : 'Lưu muốn nhập'}
          </button>
          {book.sources[0] && <a href={book.sources[0].sourceUrl} target="_blank" rel="noopener noreferrer">Mở nguồn chính <ExternalLink size={13} /></a>}
        </div>
      </div>
    </article>
  );
}
