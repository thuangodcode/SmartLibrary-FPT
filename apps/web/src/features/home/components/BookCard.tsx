import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowUpRight, BookOpen, Check, Clock3, LoaderCircle, Star } from 'lucide-react';
import { API_BASE_URL } from '../../../config';
import { parseApiResponse } from '../../../lib/api';
import { useAuthStore } from '../../auth/store/useAuthStore';
import { useToast } from '../../../components/ui/useToast';
import type { Book } from '../types';
import { BookCover } from './BookCover';
import FavoriteBookButton from './FavoriteBookButton';
import './BookCard.css';
import './FavoriteBookButton.css';

interface BookCardProps {
  book: Book;
  onSelect?: (book: Book) => void;
}

export const BookCard: React.FC<BookCardProps> = ({ book, onSelect }) => {
  const navigate = useNavigate();
  const { showToast } = useToast();
  const accessToken = useAuthStore((state) => state.accessToken);
  const isReader = useAuthStore((state) => state.user?.role === 'Reader');
  const [reserving, setReserving] = useState(false);
  const openBook = () => onSelect?.(book);
  const displayTitle = book.title.length > 44 ? `${book.title.slice(0, 43).trimEnd()}…` : book.title;
  const canQuickReserve = book.status === 'reserved_only' || book.locationDisplay === 'Đang mượn';
  const statusBadges = {
    available: {
      text: 'Còn sách',
      icon: Check,
    },
    reserved_only: {
      text: book.locationDisplay === 'Đang mượn' ? 'Đang mượn' : 'Đặt trước',
      icon: Clock3,
    },
    not_shelved: {
      text: 'Chưa xếp kệ',
      icon: BookOpen,
    },
    maintenance: {
      text: 'Bảo trì',
      icon: BookOpen,
    },
  };

  const currentStatus = statusBadges[book.status];
  const StatusIcon = currentStatus.icon;

  const quickReserve = async (event: React.MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    if (!isReader || !accessToken) {
      void navigate(`/login?redirect=${encodeURIComponent(`/books/${book.id}`)}`);
      return;
    }
    if (!window.confirm(`Xếp hàng đặt trước “${book.title}”?`)) return;

    setReserving(true);
    try {
      const response = await fetch(`${API_BASE_URL}/api/v1/me/circulation/book-reservations`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ bookId: book.id }),
      });
      const result = await parseApiResponse<{ success: boolean; error?: string; meta?: { message?: string } }>(response);
      if (!response.ok || !result?.success) {
        throw new Error(result?.error || `Không đặt trước được sách (HTTP ${response.status}).`);
      }
      showToast({
        type: 'success',
        title: 'Đã đặt trước',
        message: result.meta?.message || 'Bạn đang trong hàng chờ. Vào Lịch sử → Đặt trước để theo dõi.',
      });
    } catch (caught) {
      showToast({
        type: 'error',
        title: 'Không thể đặt trước',
        message: caught instanceof Error ? caught.message : 'Thử lại sau.',
      });
    } finally {
      setReserving(false);
    }
  };

  return (
    <article className={`book-card book-card--${book.status}`} data-ui="book-card">
      <FavoriteBookButton bookId={book.id} title={book.title} />
      {book.matchLabel && (
        <div className="book-card__match">
          <span>{book.matchLabel}</span>
        </div>
      )}

      <button
        type="button"
        className="book-card__media"
        onClick={() => onSelect?.(book)}
        aria-label={`Mở sách ${book.title}`}
      >
        <BookCover
          title={book.title}
          author={book.author}
          category={book.category}
          coverImageUrl={book.coverImageUrl}
          coverGradient={book.coverGradient}
          className="book-card__cover"
          size="md"
        />
      </button>

      <div className="book-card__body" onClick={openBook}>
        <div className="book-card__copy">
          <div className="book-card__meta">
            <span className="book-card__category">{book.category}</span>
            <div className={`book-card__rating${book.reviewCount > 0 || typeof book.borrowCount === 'number' ? ' has-metrics' : ''}`} aria-label={`${book.rating} trên 5 sao, ${book.reviewCount} đánh giá`}>
              <Star aria-hidden="true" />
              <span>{book.rating.toFixed(1)}</span>
              <small>{book.reviewCount ? `${book.reviewCount} đánh giá` : 'Chưa có đánh giá'}</small>
            </div>
          </div>

          <h3 className="book-card__title" aria-label={book.title} title={book.title}>
            {displayTitle}
          </h3>

          <p className="book-card__author">{book.author}</p>
          {typeof book.borrowCount === 'number' && (
            <p className="book-card__borrow-count"><BookOpen aria-hidden="true" />{book.borrowCount.toLocaleString('vi-VN')} lượt mượn</p>
          )}
        </div>

        {book.recommendReason && (
          <div className="book-card__reason">
            <p>{book.recommendReason}</p>
          </div>
        )}

        <div className="book-card__footer">
          <span className="book-card__availability">
            <StatusIcon aria-hidden="true" />
            <span>{currentStatus.text}</span>
            <small>{book.availableCopies}/{book.totalCopies}</small>
          </span>

          <div className="book-card__actions">
            {canQuickReserve && (
              <button
                type="button"
                className="book-card__action book-card__action--reserve"
                disabled={reserving}
                onClick={(event) => { void quickReserve(event); }}
                aria-label={`Đặt trước ${book.title}`}
              >
                {reserving ? <LoaderCircle className="spin" size={14} aria-hidden="true" /> : <Clock3 aria-hidden="true" />}
                <span>{reserving ? 'Đang đặt…' : 'Đặt trước'}</span>
              </button>
            )}
            <button
              onClick={(event) => { event.stopPropagation(); openBook(); }}
              type="button"
              className="book-card__action"
              aria-label={`Xem chi tiết ${book.title}`}
            >
              <span>Chi tiết</span>
              <ArrowUpRight aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>
    </article>
  );
};
