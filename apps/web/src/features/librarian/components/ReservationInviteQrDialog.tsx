import { useEffect, useMemo, useRef } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { X } from 'lucide-react';
import type { CirculationReservation } from '../pages/circulationShared';
import './ReservationInviteQrDialog.css';

function buildInviteQrValue(item: CirculationReservation) {
  const url = new URL('/history', window.location.origin);
  url.searchParams.set('tab', 'reservations');
  url.searchParams.set('reservationId', item.id);
  url.searchParams.set('bookId', item.bookId);
  if (item.readerId) url.searchParams.set('readerId', item.readerId);
  return url.toString();
}

export function ReservationInviteQrDialog({
  item,
  busy,
  onClose,
  onInvite,
}: {
  item: CirculationReservation | null;
  busy?: boolean;
  onClose: () => void;
  onInvite: (item: CirculationReservation) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const qrValue = useMemo(() => (item ? buildInviteQrValue(item) : ''), [item]);

  useEffect(() => {
    if (item) dialog.current?.showModal();
    else dialog.current?.close();
  }, [item]);

  return (
    <dialog
      ref={dialog}
      className="reservation-invite-qr-dialog"
      aria-labelledby="reservation-invite-qr-title"
      onCancel={onClose}
      onClose={onClose}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      {item && (
        <div className="reservation-invite-qr-body">
          <header>
            <h2 id="reservation-invite-qr-title">Mã QR duyệt mời</h2>
            <button type="button" onClick={onClose} aria-label="Đóng mã QR">
              <X size={20} />
            </button>
          </header>

          <div className="reservation-invite-qr-pair">
            <div>
              <small>Độc giả</small>
              <strong>{item.readerName}</strong>
              <span>{[item.studentId, item.readerType || 'Độc giả'].filter(Boolean).join(' · ')}</span>
            </div>
            <div>
              <small>Sách đặt trước</small>
              <strong>{item.bookTitle}</strong>
              <span>{[item.bookCode, `Kệ trống: ${item.availableCopies ?? 0}`].filter(Boolean).join(' · ')}</span>
            </div>
          </div>

          <div className="reservation-invite-qr-label">
            <span>SmartLibrary</span>
            <QRCodeSVG
              value={qrValue}
              size={224}
              level="M"
              marginSize={4}
              title={`QR đặt trước ${item.bookTitle}`}
            />
            <strong>{item.bookCode || item.bookTitle}</strong>
          </div>

          <p className="reservation-invite-qr-hint">
            Độc giả đăng nhập trên điện thoại rồi quét mã để xem đầy đủ thông tin đặt trước. Thủ thư chỉ đưa mã QR hoặc bấm Duyệt mời.
          </p>

          <div className="reservation-invite-qr-actions">
            <button type="button" className="reservation-invite-qr-secondary" onClick={onClose} disabled={busy}>
              Đóng
            </button>
            <button
              type="button"
              className="reservation-invite-qr-primary"
              disabled={busy}
              onClick={() => onInvite(item)}
            >
              {busy ? 'Đang duyệt...' : 'Duyệt mời'}
            </button>
          </div>
        </div>
      )}
    </dialog>
  );
}
