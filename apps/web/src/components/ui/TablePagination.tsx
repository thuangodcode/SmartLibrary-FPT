import { ChevronLeft, ChevronRight } from 'lucide-react';
import './TablePagination.css';

export function paginateItems<T>(items: T[], page: number, pageSize: number): T[] {
  const start = (page - 1) * pageSize;
  return items.slice(start, start + pageSize);
}

interface TablePaginationProps {
  page: number;
  pageSize: number;
  totalItems: number;
  onPageChange: (page: number) => void;
  label?: string;
}

export default function TablePagination({ page, pageSize, totalItems, onPageChange, label = 'bản ghi' }: TablePaginationProps) {
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const first = totalItems ? (page - 1) * pageSize + 1 : 0;
  const last = Math.min(page * pageSize, totalItems);
  return <nav className="table-pagination" aria-label="Phân trang bảng">
    <span>Hiển thị {first}–{last} / {totalItems} {label}</span>
    <div><button type="button" aria-label="Trang trước" disabled={page <= 1} onClick={() => onPageChange(Math.max(1, page - 1))}><ChevronLeft size={16} /></button>
      <span>Trang {page} / {totalPages}</span>
      <button type="button" aria-label="Trang sau" disabled={page >= totalPages} onClick={() => onPageChange(Math.min(totalPages, page + 1))}><ChevronRight size={16} /></button></div>
  </nav>;
}
