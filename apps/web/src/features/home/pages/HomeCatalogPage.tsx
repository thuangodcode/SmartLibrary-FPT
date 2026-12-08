import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowLeft, ArrowRight, BookPlus, Check, ChevronDown, LibraryBig, Send, Star, X } from "lucide-react";
import { API_BASE_URL } from "../../../config";
import { parseApiResponse } from "../../../lib/api";
import { useAuthStore } from "../../auth/store/useAuthStore";
import { BookCard } from "../components/BookCard";
import HomeFooter from "../components/HomeFooter";
import HomeNavbar from "../components/HomeNavbar";
import { useHomeBookHighlights, useHomeBooks, useHomeCategories, type HomeBook } from "../hooks/useHomeData";
import { toBookCardData } from "../utils/toBookCardData";
import "./HomePage.css";
import "./HomeCatalogPage.css";

interface SortOption {
  value: string;
  label: string;
}

const SortDropdown: React.FC<{
  label: string;
  value: string;
  options: SortOption[];
  onChange: (value: string) => void;
}> = ({ label, value, options, onChange }) => {
  const [isOpen, setIsOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const selectedLabel = options.find((option) => option.value === value)?.label ?? options[0]?.label;

  useEffect(() => {
    const closeOnOutsideClick = (event: MouseEvent) => {
      if (event.target instanceof Node && !rootRef.current?.contains(event.target)) setIsOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setIsOpen(false);
    };
    document.addEventListener("mousedown", closeOnOutsideClick);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("mousedown", closeOnOutsideClick);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, []);

  return (
    <div className={`catalog-sort-dropdown${isOpen ? " is-open" : ""}`} ref={rootRef}>
      <button type="button" className="catalog-sort-dropdown__trigger" aria-haspopup="listbox" aria-expanded={isOpen} onClick={() => setIsOpen((open) => !open)}>
        <span>{label}</span><strong>{selectedLabel}</strong><ChevronDown aria-hidden="true" />
      </button>
      <div className="catalog-sort-dropdown__menu" role="listbox" aria-label={label}>
        {options.map((option) => (
          <button type="button" role="option" aria-selected={option.value === value} key={option.value} onClick={() => { onChange(option.value); setIsOpen(false); }}>
            {option.label}{option.value === value && <Check aria-hidden="true" />}
          </button>
        ))}
      </div>
    </div>
  );
};

const borrowSortOptions = [
  { value: "", label: "Mặc định" },
  { value: "borrows-asc", label: "Ít đến nhiều" },
  { value: "borrows-desc", label: "Nhiều đến ít" },
];

const reviewSortOptions = [
  { value: "", label: "Mặc định" },
  { value: "reviews-asc", label: "Ít đến nhiều" },
  { value: "reviews-desc", label: "Nhiều đến ít" },
];

const HomeCatalogPage = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  const user = useAuthStore((state) => state.user);
  const accessToken = useAuthStore((state) => state.accessToken);
  const [requestTitle, setRequestTitle] = useState("");
  const [requestAuthor, setRequestAuthor] = useState("");
  const [requestIsbn, setRequestIsbn] = useState("");
  const [requestDetails, setRequestDetails] = useState("");
  const [requestMessage, setRequestMessage] = useState<string | null>(null);
  const [requestError, setRequestError] = useState<string | null>(null);
  const [requestBusy, setRequestBusy] = useState(false);
  const activeCategory = searchParams.get("category") ?? "";
  const search = searchParams.get("q") ?? "";
  const isRecommendations = searchParams.get("view") === "recommended";
  const sort = searchParams.get("sort") ?? "";
  const sortByReviewCount = sort.startsWith("reviews-");
  const reviewCountAscending = sort === "reviews-asc";
  const sortByBorrowCount = sort.startsWith("borrows-");
  const borrowCountAscending = sort === "borrows-asc";
  const requestedPage = Number(searchParams.get("page") ?? 1);
  const page =
    Number.isInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1;
  const categoriesQuery = useHomeCategories();
  const booksQuery = useHomeBooks(activeCategory, search, page, !isRecommendations, sortByReviewCount, reviewCountAscending, 20, sortByBorrowCount, borrowCountAscending);
  const allBooksQuery = useHomeBooks("", "", 1, !isRecommendations);
  const highlightsQuery = useHomeBookHighlights(isRecommendations);
  const requestTypesQuery = useQuery({
    queryKey: ["catalog-book-request-types", accessToken],
    enabled: user?.role === "Reader" && Boolean(accessToken),
    queryFn: async ({ signal }) => {
      const response = await fetch(`${API_BASE_URL}/api/v1/support/request-types`, {
        headers: { Authorization: `Bearer ${accessToken}` },
        signal,
      });
      const result = await parseApiResponse<{ success?: boolean; data?: Array<{ id: string; name: string }>; error?: string }>(response);
      if (!response.ok || !result?.success || !Array.isArray(result.data)) {
        throw new Error(result?.error || "Không tải được loại yêu cầu hỗ trợ.");
      }
      return result.data;
    },
  });
  const categories = categoriesQuery.data ?? [];
  const categoryName = categories.find(
    (category) => category.id === activeCategory,
  )?.name;
  const books = booksQuery.data?.books ?? [];

  const selectCategory = (categoryId: string) => {
    const nextParams = new URLSearchParams(searchParams);
    if (categoryId) nextParams.set("category", categoryId);
    else nextParams.delete("category");
    nextParams.delete("page");
    setSearchParams(nextParams);
  };

  const clearFilters = () => setSearchParams({});

  const setPage = (nextPage: number) => {
    const nextParams = new URLSearchParams(searchParams);
    if (nextPage > 1) nextParams.set("page", String(nextPage));
    else nextParams.delete("page");
    setSearchParams(nextParams);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const selectSort = (value: string) => {
    const nextParams = new URLSearchParams(searchParams);
    if (value) nextParams.set("sort", value);
    else nextParams.delete("sort");
    nextParams.delete("page");
    setSearchParams(nextParams);
  };

  const submitBookRequest = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!accessToken || user?.role !== "Reader") {
      navigate("/login", { state: { from: location } });
      return;
    }
    const title = requestTitle.trim();
    const requestTypes = requestTypesQuery.data ?? [];
    const requestType = requestTypes.find((type) => /đề xuất|bổ sung sách|yêu cầu sách|book suggestion|book request/i.test(type.name))
      ?? requestTypes.find((type) => /góp ý|other|khác/i.test(type.name))
      ?? requestTypes[0];
    if (!title) {
      setRequestError("Hãy nhập tên sách bạn muốn thư viện bổ sung.");
      return;
    }
    if (!requestType) {
      setRequestError("Chưa có loại đơn hỗ trợ để tiếp nhận đề xuất sách. Vui lòng liên hệ Thủ thư.");
      return;
    }

    setRequestBusy(true);
    setRequestError(null);
    setRequestMessage(null);
    try {
      const content = [
        "ĐỀ XUẤT BỔ SUNG SÁCH CHƯA CÓ TRÊN KỆ",
        `Tên sách: ${title}`,
        requestAuthor.trim() ? `Tác giả: ${requestAuthor.trim()}` : null,
        requestIsbn.trim() ? `ISBN: ${requestIsbn.trim()}` : null,
        requestDetails.trim() ? `Mô tả thêm: ${requestDetails.trim()}` : null,
        "Độc giả muốn được thông báo khi thư viện bổ sung sách để có thể đặt trước.",
      ].filter(Boolean).join("\n");
      const form = new FormData();
      form.set("RequestTypeId", requestType.id);
      form.set("Content", content);
      const response = await fetch(`${API_BASE_URL}/api/v1/support/complaints`, {
        method: "POST",
        headers: { Authorization: `Bearer ${accessToken}` },
        body: form,
      });
      const result = await parseApiResponse<{ success?: boolean; error?: string }>(response);
      if (!response.ok || !result?.success) {
        throw new Error(result?.error || "Không gửi được đề xuất sách.");
      }
      setRequestTitle("");
      setRequestAuthor("");
      setRequestIsbn("");
      setRequestDetails("");
      setRequestMessage("Đã gửi đề xuất đến Thủ thư. Khi sách được bổ sung vào danh mục, bạn có thể đặt trước tại trang chi tiết sách.");
    } catch (caught) {
      setRequestError(caught instanceof Error ? caught.message : "Không gửi được đề xuất sách.");
    } finally {
      setRequestBusy(false);
    }
  };

  return (
    <div className="annual-home annual-catalog-page">
      <HomeNavbar activeSection={isRecommendations ? "recommendations" : "catalog"} />
      <main className="catalog-main">
        {isRecommendations ? (
          <section className="catalog-featured-page" aria-labelledby="featured-books-title">
            <span className="catalog-results-eyebrow">ĐƯỢC ĐỘC GIẢ YÊU THÍCH</span>
            <h1 id="featured-books-title">Gợi ý sách nổi bật</h1>
            <p className="catalog-featured-intro">Khám phá sách được đánh giá cao và những tựa sách có nhiều lượt mượn trong thư viện.</p>
            {highlightsQuery.isPending ? (
              <div className="catalog-featured-section"><h2>Đang tải sách nổi bật…</h2><div className="catalog-book-grid">{Array.from({ length: 4 }, (_, index) => <div className="catalog-book-skeleton" key={index}/>)}</div></div>
            ) : highlightsQuery.isError ? (
              <div className="catalog-message catalog-message--error" role="alert">Không tải được sách nổi bật. {highlightsQuery.error.message}</div>
            ) : (
              <>
                <FeaturedBookGroup title="Được đánh giá cao" description="Xếp theo điểm đánh giá và số lượt nhận xét." books={highlightsQuery.data?.topRated ?? []} empty="Chưa có sách được đánh giá." onSelect={(id) => navigate(`/books/${id}`)} />
                <FeaturedBookGroup title="Được mượn nhiều" description="Xếp theo tổng lượt mượn đã ghi nhận." books={highlightsQuery.data?.mostBorrowed ?? []} empty="Chưa có dữ liệu lượt mượn." onSelect={(id) => navigate(`/books/${id}`)} />
              </>
            )}
          </section>
        ) : (
          <>
        <section
          className="catalog-mobile-categories"
          aria-label="Danh mục sách nổi bật"
        >
          <div className="catalog-mobile-categories__heading">
            <h2>Duyệt theo danh mục</h2>
            <span>{categories.length} nhóm</span>
          </div>
          <div className="catalog-mobile-categories__rail">
            <button
              type="button"
              className={!activeCategory ? "is-active" : ""}
              onClick={() => selectCategory("")}
            >
              Tất cả
              <small>{allBooksQuery.data?.totalCount ?? "…"}</small>
            </button>
            {categories.map((category) => (
              <button
                type="button"
                key={category.id}
                className={activeCategory === category.id ? "is-active" : ""}
                onClick={() => selectCategory(category.id)}
              >
                {category.name}
                <small>{category.bookCount}</small>
              </button>
            ))}
          </div>
        </section>

        <div className="catalog-layout" id="catalog-collection">
          <aside className="catalog-sidebar" aria-label="Lọc theo danh mục">
            <div className="catalog-sidebar-heading">
              <span>Danh mục</span>
              <span>{categories.length} nhóm</span>
            </div>
            {categoriesQuery.isPending ? (
              <div
                className="catalog-category-skeletons"
                aria-label="Đang tải danh mục"
              >
                {Array.from({ length: 7 }, (_, index) => (
                  <span key={index} />
                ))}
              </div>
            ) : categoriesQuery.isError ? (
              <p className="catalog-sidebar-error" role="alert">
                Không thể tải danh mục. {categoriesQuery.error.message}
              </p>
            ) : (
              <nav className="catalog-category-list">
                <button
                  type="button"
                  className={!activeCategory ? "is-active" : ""}
                  onClick={() => selectCategory("")}
                  aria-pressed={!activeCategory}
                >
                  <span>Tất cả đầu sách</span>
                  <small>{allBooksQuery.data?.totalCount ?? "..."}</small>
                </button>
                {categories.map((category) => (
                  <button
                    type="button"
                    key={category.id}
                    className={
                      activeCategory === category.id ? "is-active" : ""
                    }
                    onClick={() => selectCategory(category.id)}
                    aria-pressed={activeCategory === category.id}
                    title={category.description || category.name}
                  >
                    <span>{category.name}</span>
                    <small>{category.bookCount}</small>
                  </button>
                ))}
              </nav>
            )}
          </aside>

          <section className="catalog-results" aria-label="Danh sách đầu sách">
            <div className="catalog-results-heading">
              <div>
                <h2>
                  {categoryName ||
                    (search ? "Kết quả tìm kiếm" : "Tất cả đầu sách")}
                </h2>
                <p>
                  {search
                    ? `Kết quả phù hợp với “${search}”.`
                    : categoryName
                      ? `Tài liệu thuộc danh mục ${categoryName}.`
                      : "Khám phá các tài liệu đang được lưu trữ tại thư viện."}
                </p>
              </div>
              <div className="catalog-result-count" aria-live="polite">
                <LibraryBig aria-hidden="true" />
                {booksQuery.data
                  ? `${booksQuery.data.totalCount.toLocaleString("vi-VN")} đầu sách`
                  : "Đang cập nhật…"}
              </div>
            </div>

            <div className="catalog-sort-toolbar" aria-label="Lọc và sắp xếp sách">
              <span><Star aria-hidden="true" /> Sắp xếp theo</span>
              <SortDropdown label="Lượt mượn" value={sortByBorrowCount ? sort : ""} options={borrowSortOptions} onChange={selectSort} />
              <SortDropdown label="Lượt đánh giá" value={sortByReviewCount ? sort : ""} options={reviewSortOptions} onChange={selectSort} />
            </div>

            {(activeCategory || search || sortByReviewCount || sortByBorrowCount) && (
              <div className="catalog-active-filters">
                {categoryName && <span>{categoryName}</span>}
                {search && <span>Từ khóa: {search}</span>}
                {sortByReviewCount && <span>{reviewCountAscending ? "Ít lượt đánh giá trước" : "Nhiều lượt đánh giá trước"}</span>}
                {sortByBorrowCount && <span>{borrowCountAscending ? "Ít lượt mượn trước" : "Nhiều lượt mượn trước"}</span>}
                <button type="button" onClick={clearFilters}>
                  <X aria-hidden="true" /> Xóa bộ lọc
                </button>
              </div>
            )}

            {false && <section className="catalog-unlisted-request" aria-labelledby="catalog-unlisted-title">
              <div className="catalog-unlisted-heading">
                <BookPlus aria-hidden="true" />
                <div>
                  <span>KHÔNG TÌM THẤY SÁCH TRÊN KỆ?</span>
                  <h3 id="catalog-unlisted-title">Gửi mô tả sách bạn muốn thư viện bổ sung</h3>
                  <p>Thủ thư sẽ xem xét đề xuất. Khi sách được thêm vào danh mục, bạn có thể đặt trước tại trang chi tiết sách.</p>
                </div>
              </div>
              {user?.role === "Reader" ? <form onSubmit={(event) => void submitBookRequest(event)}>
                <div className="catalog-unlisted-fields">
                  <label>Tên sách<input value={requestTitle} onChange={(event) => setRequestTitle(event.target.value)} maxLength={200} placeholder="Tên sách bạn đang tìm" required /></label>
                  <label>Tác giả<input value={requestAuthor} onChange={(event) => setRequestAuthor(event.target.value)} maxLength={160} placeholder="Nếu bạn biết" /></label>
                  <label>ISBN<input value={requestIsbn} onChange={(event) => setRequestIsbn(event.target.value)} maxLength={32} placeholder="Không bắt buộc" /></label>
                </div>
                <label className="catalog-unlisted-details">Mô tả thêm<textarea value={requestDetails} onChange={(event) => setRequestDetails(event.target.value)} maxLength={1200} rows={2} placeholder="Môn học, chủ đề hoặc thông tin giúp Thủ thư nhận diện sách" /></label>
                <div className="catalog-unlisted-submit-row">
                  <span>Đề xuất được gửi đến Thủ thư qua mục Hỗ trợ.</span>
                  <button type="submit" disabled={requestBusy || requestTypesQuery.isPending}>
                    <Send aria-hidden="true" /> {requestBusy ? "Đang gửi…" : "Gửi đề xuất sách"}
                  </button>
                </div>
                {requestError && <p className="catalog-unlisted-feedback is-error" role="alert">{requestError}</p>}
                {requestMessage && <p className="catalog-unlisted-feedback" role="status">{requestMessage}</p>}
                {requestTypesQuery.isError && user?.role === "Reader" && <p className="catalog-unlisted-feedback is-error" role="alert">{requestTypesQuery.error?.message ?? "Không tải được loại yêu cầu hỗ trợ."}</p>}
              </form> : <div className="catalog-unlisted-submit-row">
                <span>Đăng nhập bằng tài khoản độc giả để gửi đề xuất sách.</span>
                <button type="button" onClick={() => navigate("/login", { state: { from: location } })}>Đăng nhập</button>
              </div>}
            </section>}

            {booksQuery.isPending ? (
              <div className="catalog-book-grid" aria-label="Đang tải đầu sách">
                {Array.from({ length: 10 }, (_, index) => (
                  <div className="catalog-book-skeleton" key={index} />
                ))}
              </div>
            ) : booksQuery.isError ? (
              <div
                className="catalog-message catalog-message--error"
                role="alert"
              >
                Không thể tải đầu sách. {booksQuery.error.message}
              </div>
            ) : books.length ? (
              <>
                <div className="catalog-book-grid">
                  {books.map((book) => (
                    <BookCard
                      key={book.id}
                      book={toBookCardData(book)}
                      onSelect={() => navigate(`/books/${book.id}`)}
                    />
                  ))}
                </div>
                {booksQuery.data && booksQuery.data.totalPages > 1 && (
                  <div
                    className="catalog-pagination"
                    aria-label="Phân trang đầu sách"
                  >
                    <button
                      type="button"
                      disabled={page <= 1 || booksQuery.isFetching}
                      onClick={() => setPage(page - 1)}
                    >
                      <ArrowLeft aria-hidden="true" /> Trang trước
                    </button>
                    <span>
                      Trang {page} / {booksQuery.data.totalPages}
                    </span>
                    <button
                      type="button"
                      disabled={
                        page >= booksQuery.data.totalPages ||
                        booksQuery.isFetching
                      }
                      onClick={() => setPage(page + 1)}
                    >
                      Trang sau <ArrowRight aria-hidden="true" />
                    </button>
                  </div>
                )}
              </>
            ) : (
              <div className="catalog-message">
                <h3>Chưa tìm thấy đầu sách phù hợp</h3>
                <p>
                  Thử chọn danh mục khác hoặc xóa bộ lọc để xem toàn bộ bộ sưu
                  tập.
                </p>
                {(activeCategory || search) && (
                  <button type="button" onClick={clearFilters}>
                    Xem tất cả đầu sách
                  </button>
                )}
              </div>
            )}
          </section>
        </div>
          </>
        )}
      </main>
      <HomeFooter />
    </div>
  );
};

const FeaturedBookGroup: React.FC<{
  title: string;
  description: string;
  books: HomeBook[];
  empty: string;
  onSelect: (id: string) => void;
}> = ({ title, description, books, empty, onSelect }) => (
  <section className="catalog-featured-section">
    <div className="catalog-featured-section-heading"><div><h2>{title}</h2><p>{description}</p></div><span>{books.length} sách</span></div>
    {books.length ? <div className="catalog-book-grid">{books.map((book) => <BookCard key={book.id} book={toBookCardData(book)} onSelect={() => onSelect(book.id)}/>)}</div> : <p className="catalog-featured-empty">{empty}</p>}
  </section>
);

export default HomeCatalogPage;
