import React from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowUpRight, BookOpen, Check, Clock3, Star } from 'lucide-react';
import { API_BASE_URL } from '../../../config';
import { parseApiResponse } from '../../../lib/api';
import { useToast } from '../../../components/ui/useToast';
import { useAuthStore } from '../../auth/store/useAuthStore';
import { useMyActiveLoans, useMyBookReservations } from '../hooks/useHomeData';
import type { Book } from '../types';
import { BookCover } from './BookCover';
import FavoriteBookButton from './FavoriteBookButton';
import './BookCard.css';
import './FavoriteBookButton.css';

interface BookCardProps {
  book: Book;
  onSelect?: (book: Book) => void;
}

const OPEN_RESERVATION_STATUSES = new Set(['pending_approval', 'pending', 'ready']);

export const BookCard: React.FC<BookCardProps> = ({ book, onSelect }) => {
  const openBook = () => onSelect?.(book);
  const queryClient = useQueryClient();
  const { showToast } = useToast();
  const user = useAuthStore((state) => state.user);
  const accessToken = useAuthStore((state) => state.accessToken);
  const isReader = user?.role === 'Reader';
  const { data: myReservations } = useMyBookReservations();
  const { data: myActiveLoans = [] } = useMyActiveLoans();
  const hasActiveLoan = myActiveLoans.some((loan) => loan.bookId === book.id);
  const myOpenReservation = myReservations?.find(
    (item) => item.bookId === book.id && OPEN_RESERVATION_STATUSES.has(item.status.toLowerCase()),
  );
  const myReservationStatus = myOpenReservation?.status.toLowerCase();
  const canQuickReserve = book.status === 'reserved_only' && !myOpenReservation && !hasActiveLoan && isReader && Boolean(accessToken);

  const quickReserveMutation = useMutation({
    mutationFn: async () => {
      const response = await fetch(`${API_BASE_URL}/api/v1/me/circulation/book-reservations`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ bookId: book.id }),
      });
      const result = await parseApiResponse<{ success?: boolean; error?: string; meta?: { message?: string } }>(response);
      if (!response.ok || !result?.success) {
        throw new Error(result?.error || 'Không thể đặt trước sách này.');
      }
      return result.meta?.message || 'Đã đặt trước sách thành công.';
    },
    onSuccess: async (message) => {
      showToast({
        type: 'success',
        title: 'Đã đặt trước sách',
        message,
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['my-book-reservations', accessToken] }),
        queryClient.invalidateQueries({ queryKey: ['my-reservation-summary', accessToken] }),
      ]);
    },
    onError: (error: Error) => {
      showToast({
        type: 'error',
        title: 'Không thể đặt trước sách',
        message: error.message,
      });
    },
  });
  const displayTitle = book.title.length > 44 ? `${book.title.slice(0, 43).trimEnd()}…` : book.title;
  const statusBadges = {
    available: {
      text: 'Có sẵn',
      icon: Check,
      modifier: '',
    },
    reserved_only: {
      text: 'Đặt trước',
      icon: Clock3,
      modifier: '',
    },
    maintenance: {
      text: 'Bảo trì',
      icon: BookOpen,
      modifier: '',
    },
  };

  const currentStatus = hasActiveLoan
    ? { text: 'Đang mượn', icon: BookOpen, modifier: ' is-reserved-mine' }
    : myReservationStatus === 'ready'
      ? { text: 'Sẵn sàng nhận', icon: Check, modifier: ' is-ready' }
      : myReservationStatus === 'pending' || myReservationStatus === 'pending_approval'
        ? { text: 'Đã đặt trước', icon: Clock3, modifier: ' is-reserved-mine' }
        : statusBadges[book.status];
  const StatusIcon = currentStatus.icon;

  return (
    <article className={`book-card book-card--${book.status}`} data-ui="book-card">
      <FavoriteBookButton bookId={book.id} title={book.title} />
      {book.matchLabel && (
        <div className="book-card__match">
          <span>{book.matchLabel}</span>
        </div>
      )}

      {/* Book Cover Container */}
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

      {/* Book Info */}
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

        {/* AI Recommendation Reason */}
        {book.recommendReason && (
          <div className="book-card__reason">
            <p>{book.recommendReason}</p>
          </div>
        )}

        {/* Footer: Availability & CTA */}
        <div className="book-card__footer">
          {canQuickReserve ? (
            <button
              type="button"
              className="book-card__reserve-btn"
              disabled={quickReserveMutation.isPending}
              onClick={(event) => {
                event.stopPropagation();
                quickReserveMutation.mutate();
              }}
              aria-label={`Đặt trước sách ${book.title}`}
            >
              <Clock3 aria-hidden="true" />
              <span>{quickReserveMutation.isPending ? 'Đang đặt…' : 'Đặt trước'}</span>
            </button>
          ) : (
            <span className={`book-card__availability${currentStatus.modifier}`}>
              <StatusIcon aria-hidden="true" />
              <span>{currentStatus.text}</span>
              <small>{book.availableCopies}/{book.totalCopies}</small>
            </span>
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
    </article>
  );
};
