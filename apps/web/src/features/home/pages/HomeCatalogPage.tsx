import { useNavigate, useSearchParams } from "react-router-dom";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Check, ChevronDown, LibraryBig, Star, X } from "lucide-react";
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
