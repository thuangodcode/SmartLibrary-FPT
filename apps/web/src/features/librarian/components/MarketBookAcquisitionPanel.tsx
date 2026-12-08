import { useMemo, useState, type ChangeEvent } from 'react';
import { Bookmark, Download, ExternalLink, FileUp, Search, Sparkles } from 'lucide-react';
import { useHomeCategories } from '../../home/hooks/useHomeData';
import { useToast } from '../../../components/ui/useToast';
import {
  collectAcquisitionSuggestions,
  getAcquisitionSuggestionHistory,
  getAcquisitionSuggestions,
  type AiSettingsStatus,
  type MarketBookAnalysisHistoryItem,
  type MarketBookAnalysisResult,
  type MarketBookMarketRecord,
  type MarketBookSuggestion,
} from '../../ai/aiApi';
import './MarketBookAcquisitionPanel.css';

const AUTOMATIC_SOURCE_NAMES = ['SearXNG', 'Google Books', 'Open Library'] as const;
const CSV_SOURCE_NAMES = ['Waka', 'Ebook365', 'Fahasa', 'Tiki', 'Google Books', 'Open Library'] as const;
const CSV_HEADERS = [
  'title', 'author', 'publisher', 'isbn', 'publishedYear', 'category', 'coverImageUrl', 'price',
  'readCount', 'viewCount', 'salesCount', 'averageRating', 'ratingCount', 'rank', 'sourceUrl', 'capturedAt',
];
const SAVED_KEY = 'smartlibrary:market-book-acquisitions:saved';

function parseCsv(text: string): Array<Record<string, string>> {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (quoted && char === '"' && text[index + 1] === '"') {
      cell += '"';
      index += 1;
    } else if (char === '"') {
      quoted = !quoted;
    } else if (char === ',' && !quoted) {
      row.push(cell.trim());
      cell = '';
    } else if ((char === '\n' || char === '\r') && !quoted) {
      if (char === '\r' && text[index + 1] === '\n') index += 1;
      row.push(cell.trim());
      if (row.some((value) => value.length > 0)) rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += char;
    }
  }
  row.push(cell.trim());
  if (row.some((value) => value.length > 0)) rows.push(row);
  if (rows.length < 2) return [];
  const headers = rows[0].map((header) => header.trim().toLowerCase());
  return rows.slice(1).map((values) => Object.fromEntries(headers.map((header, index) => [header, values[index] ?? ''])));
}

function numberValue(value?: string): number | null {
  if (!value?.trim()) return null;
  const raw = value.trim().replace(/\s/g, '');
  const normalized = /^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(raw)
    ? raw.replace(/\./g, '').replace(',', '.')
    : raw.includes(',') && !raw.includes('.')
      ? raw.replace(',', '.')
      : raw;
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : null;
}

function recordsFromCsv(text: string, sourceName: string): MarketBookMarketRecord[] {
  return parseCsv(text).map((row) => ({
    sourceName,
    title: row.title ?? '',
    author: row.author || null,
    publisher: row.publisher || null,
    isbn: row.isbn || null,
    publishedYear: numberValue(row.publishedyear),
    category: row.category ?? '',
    coverImageUrl: row.coverimageurl || null,
    price: numberValue(row.price),
    readCount: numberValue(row.readcount),
    viewCount: numberValue(row.viewcount),
    salesCount: numberValue(row.salescount),
    averageRating: numberValue(row.averagerating),
    ratingCount: numberValue(row.ratingcount),
    rank: numberValue(row.rank),
    sourceUrl: row.sourceurl ?? '',
    capturedAt: row.capturedat || null,
  }));
}

function downloadCsvTemplate() {
  const content = `${CSV_HEADERS.join(',')}\n${CSV_HEADERS.map(() => '').join(',')}\n`;
  const url = URL.createObjectURL(new Blob([`\uFEFF${content}`], { type: 'text/csv;charset=utf-8' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = 'du-lieu-thi-truong-sach-mau.csv';
  anchor.click();
  URL.revokeObjectURL(url);
}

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
  const [sourceName, setSourceName] = useState<(typeof CSV_SOURCE_NAMES)[number]>('Google Books');
  const [file, setFile] = useState<File | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [analysis, setAnalysis] = useState<MarketBookAnalysisResult | null>(null);
  const [history, setHistory] = useState<MarketBookAnalysisHistoryItem[]>([]);
  const [search, setSearch] = useState('');
  const [priority, setPriority] = useState('');
  const [savedTitles, setSavedTitles] = useState<string[]>(loadSavedTitles);

  const shownBooks = useMemo(() => (analysis?.suggestions ?? [])
    .filter((book) => !search.trim() || `${book.title} ${book.author ?? ''} ${book.publisher ?? ''}`.toLocaleLowerCase('vi').includes(search.trim().toLocaleLowerCase('vi')))
    .filter((book) => !priority || book.priority === priority)
    .sort((left, right) => right.score - left.score), [analysis, priority, search]);

  const handleFile = (event: ChangeEvent<HTMLInputElement>) => setFile(event.target.files?.[0] ?? null);

  const analyze = async () => {
    if (!status.isEnabled || !status.librarianAiEnabled) {
      showToast({ type: 'error', title: 'AI chưa được bật', message: 'Liên hệ Admin để bật dịch vụ AI đề xuất nhập sách.' });
      return;
    }
    if (!file) {
      showToast({ type: 'error', title: 'Chưa chọn dữ liệu', message: 'Tải lên CSV đã thu thập từ nguồn sách đã chọn.' });
      return;
    }
    setAnalyzing(true);
    try {
      const rows = recordsFromCsv(await file.text(), sourceName);
      if (rows.length === 0) throw new Error('CSV không có dòng dữ liệu. Hãy dùng mẫu và điền ít nhất một đầu sách.');
      const result = await getAcquisitionSuggestions(accessToken, category || null, rows);
      setAnalysis(result);
      setSearch('');
      setPriority('');
      setHistory(await getAcquisitionSuggestionHistory(accessToken));
      showToast({ type: 'success', title: 'Đã phân tích dữ liệu thị trường', message: `Đã phân tích ${result.importedRecordCount} bản ghi từ ${result.sourceCount} nguồn.` });
    } catch (error) {
      showToast({ type: 'error', title: 'Không phân tích được dữ liệu', message: error instanceof Error ? error.message : 'Lỗi không xác định.' });
    } finally {
      setAnalyzing(false);
    }
  };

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
          <details className="market-csv-fallback">
            <summary><FileUp size={14} /> Dùng dữ liệu CSV dự phòng</summary>
            <div className="market-csv-fallback-content">
              <label>Nguồn dữ liệu<select value={sourceName} onChange={(event) => setSourceName(event.target.value as (typeof CSV_SOURCE_NAMES)[number])}>{CSV_SOURCE_NAMES.map((name) => <option key={name} value={name}>{name}</option>)}</select></label>
              <label className="market-file-picker">Tệp CSV<input type="file" accept=".csv,text/csv" onChange={handleFile} /><small>{file?.name ?? 'Chưa chọn tệp'}</small></label>
              <button type="button" className="ai-btn" onClick={downloadCsvTemplate}><Download size={14} /> Tải mẫu</button>
              <button type="button" className="ai-btn" onClick={() => void analyze()} disabled={analyzing || !category || !file}>Phân tích CSV</button>
            </div>
          </details>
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
          {shownBooks.length === 0 ? <p className="ai-biz-blank">Chưa tìm thấy đầu sách mới có nguồn xu hướng đủ rõ trong danh mục này. Thông tin thư mục đơn thuần không được tính là bằng chứng sách đang phổ biến.</p> : (
            <div className="market-acquisition-results">
              {shownBooks.map((book) => <MarketBookCard key={`${book.title}-${book.isbn ?? ''}`} book={book} saved={savedTitles.includes(book.title)} onToggleSaved={() => toggleSaved(book.title)} />)}
            </div>
          )}
          <div className="market-history">
            <strong>Lịch sử phân tích gần đây</strong>
            {history.length === 0 ? <span>Chưa có lần phân tích nào được lưu.</span> : history.slice(0, 5).map((item) => (
              <span key={item.analysisId}>{item.category} · {item.suggestedBookCount} gợi ý · {formatDate(item.analyzedAt)}</span>
            ))}
          </div>
        </>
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
