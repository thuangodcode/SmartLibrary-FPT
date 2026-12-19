import React, { useEffect, useRef } from 'react';
import { QRCodeCanvas } from 'qrcode.react';
import { Download, X, CheckCircle2 } from 'lucide-react';
import './PickupQrTicketModal.css';

export interface PickupQrTicketLoan {
  id: string;
  code: string;
  bookTitle: string;
  barcode: string;
  borrowDate?: string | null;
  pickupAt: string | null;
  dueDate: string | null;
  status: string;
  readerName?: string;
  studentId?: string | null;
  pickupQrToken?: string | null;
  returnQrToken?: string | null;
}

interface Props {
  loan: PickupQrTicketLoan | null;
  variant?: 'pickup' | 'return';
  subtitle?: string;
  secondaryLabel?: string;
  onSecondaryAction?: () => void;
  onClose: () => void;
}

function formatPickupSchedule(pickupAt: string | null) {
  if (!pickupAt) return 'Theo giờ làm việc thư viện';
  const d = new Date(pickupAt);
  if (Number.isNaN(d.getTime())) return '—';
  const hourStr = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh',
    hour: '2-digit',
    hour12: false,
  }).format(d);
  const session = Number(hourStr) < 12 ? 'Buổi sáng (08:00 - 12:00)' : 'Buổi chiều (13:00 - 17:00)';
  const datePart = new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(d);
  return `${session} · ${datePart}`;
}

function formatDateTime(value: string | null) {
  if (!value) return 'Tính khi nhận sách';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    hour: '2-digit',
    minute: '2-digit',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(d);
}

const PickupQrTicketModal: React.FC<Props> = ({
  loan,
  variant = 'pickup',
  subtitle,
  secondaryLabel,
  onSecondaryAction,
  onClose,
}) => {
  const qrWrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!loan) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [loan, onClose]);

  if (!loan) return null;

  const isReturn = variant === 'return';
  const qrValue = isReturn ? (loan.returnQrToken || loan.code) : (loan.pickupQrToken || loan.code);

  const handleDownloadPng = () => {
    const canvas = qrWrapRef.current?.querySelector('canvas');
    if (!canvas) return;
    const url = canvas.toDataURL('image/png');
    const link = document.createElement('a');
    link.href = url;
    link.download = `SmartLibrary-${isReturn ? 'ReturnQR' : 'PickupQR'}-${loan.code}.png`;
    link.click();
  };

  return (
    <div
      className="pqr-backdrop"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="pqr-shell" role="dialog" aria-modal="true" aria-label={isReturn ? 'Mã QR trả sách' : 'Mã QR nhận sách'}>
        <button type="button" className="pqr-close" onClick={onClose} aria-label="Đóng mã QR">
          <X size={18} />
        </button>

        <div className="pqr-ticket">
          <div className={`pqr-header${isReturn ? ' pqr-header--return' : ''}`}>
            <div className="pqr-header-sub">{isReturn ? 'SMARTLIBRARY FPT · VÉ TRẢ SÁCH' : 'SMARTLIBRARY FPT · VÉ NHẬN SÁCH'}</div>
            <h2 className="pqr-header-title">{isReturn ? 'MÃ QR TRẢ SÁCH' : 'MÃ QR NHẬN SÁCH'}</h2>
          </div>

          <div className="pqr-qr-wrap" ref={qrWrapRef}>
            <div className="pqr-qr-box">
              <QRCodeCanvas
                value={qrValue}
                size={196}
                level="M"
                includeMargin
                bgColor="#ffffff"
                fgColor="#0f172a"
              />
            </div>
            {subtitle && (
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12.5, color: '#15803d', fontWeight: 700 }}>
                <CheckCircle2 size={15} /> {subtitle}
              </div>
            )}
          </div>

          <div className={`pqr-code-strip${isReturn ? ' pqr-code-strip--return' : ''}`}>
            <div className="pqr-code-label">{isReturn ? 'Mã trả sách (quét 1 lần duy nhất)' : 'Mã nhận sách (quét 1 lần duy nhất)'}</div>
            <div className="pqr-code-value">{qrValue}</div>
          </div>

          <div className="pqr-body">
            <h3 className="pqr-book-title">{loan.bookTitle}</h3>

            <div className="pqr-info-grid">
              <div className="pqr-info-cell">
                <span>Mã phiếu mượn</span>
                <strong>{loan.code}</strong>
              </div>
              <div className="pqr-info-cell">
                <span>Mã bản sao</span>
                <strong>{loan.barcode}</strong>
              </div>
              {isReturn ? (
                <>
                  <div className="pqr-info-cell">
                    <span>Ngày mượn</span>
                    <strong>{formatDateTime(loan.borrowDate ?? null)}</strong>
                  </div>
                  <div className="pqr-info-cell">
                    <span>Hạn trả sách</span>
                    <strong>{formatDateTime(loan.dueDate)}</strong>
                  </div>
                </>
              ) : (
                <>
                  <div className="pqr-info-cell pqr-info-cell--full">
                    <span>Lịch đến nhận sách</span>
                    <strong>{formatPickupSchedule(loan.pickupAt)}</strong>
                  </div>
                  {loan.readerName && (
                    <div className="pqr-info-cell">
                      <span>Độc giả</span>
                      <strong>{loan.readerName}</strong>
                    </div>
                  )}
                  <div className={`pqr-info-cell${loan.readerName ? '' : ' pqr-info-cell--full'}`}>
                    <span>Hạn trả dự kiến</span>
                    <strong>{formatDateTime(loan.dueDate)}</strong>
                  </div>
                </>
              )}
            </div>

            <p className="pqr-notice">
              {isReturn
                ? 'Xuất trình mã QR này cùng sách tại quầy thư viện để thủ thư quét kiểm tra tình trạng và xác nhận trả sách.'
                : 'Xuất trình mã QR này tại quầy để thủ thư quét nhận sách. Nếu đến muộn quá khung giờ hẹn, đơn sẽ tự hủy và mã QR mất hiệu lực.'}
            </p>
          </div>
        </div>

        <div className="pqr-actions">
          <button type="button" className={`pqr-btn ${isReturn ? 'pqr-btn--return' : 'pqr-btn--primary'}`} onClick={handleDownloadPng}>
            <Download size={16} /> Tải ảnh QR (PNG)
          </button>
          <button
            type="button"
            className="pqr-btn pqr-btn--secondary"
            onClick={onSecondaryAction ?? onClose}
          >
            {secondaryLabel ?? 'Đóng'}
          </button>
        </div>
      </div>
    </div>
  );
};

export default PickupQrTicketModal;
