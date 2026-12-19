import React, { useCallback, useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Keyboard,
  LoaderCircle,
  QrCode,
  RotateCcw,
  Upload,
  X,
} from 'lucide-react';
import { API_BASE_URL } from '../../config';
import { parseApiResponse } from '../../lib/api';
import { useAuthStore } from '../../features/auth/store/useAuthStore';
import { useToast } from '../ui/useToast';
import './LibrarianPickupQrScannerModal.css';

interface LookupLoan {
  id: string;
  code: string;
  bookTitle: string;
  barcode: string;
  readerName: string;
  readerEmail?: string | null;
  studentId?: string | null;
  borrowDate: string | null;
  dueDate: string | null;
  returnDate: string | null;
  status: string;
  returnQrToken?: string | null;
}

interface ReturnQrLookup {
  valid: boolean;
  reasonCode: string;
  message: string;
  suggestedCondition: string;
  overdueDays: number;
  suggestedOverdueFine: number;
  finePerDay: number;
  loan: LookupLoan | null;
}

interface ApiEnvelope<T> {
  success?: boolean;
  data?: T;
  error?: string;
  meta?: { message?: string };
}

interface Props {
  open: boolean;
  initialCode?: string;
  onClose: () => void;
  onConfirmed: () => void;
}

type ScanMode = 'camera' | 'image' | 'manual';
type ReturnConditionChoice = 'Normal' | 'Overdue' | 'LightDamaged' | 'Damaged';

function formatDateTime(value: string | null | undefined) {
  if (!value) return '—';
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

function formatMoney(v: number) {
  return `${Math.round(v || 0).toLocaleString('vi-VN')} đ`;
}

const LibrarianReturnQrScannerModal: React.FC<Props> = ({ open, initialCode, onClose, onConfirmed }) => {
  const accessToken = useAuthStore((s) => s.accessToken);
  const { showToast } = useToast();

  const [mode, setMode] = useState<ScanMode>('camera');
  const [manualCode, setManualCode] = useState('');
  const [scannedCode, setScannedCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [confirmedSuccess, setConfirmedSuccess] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [lookup, setLookup] = useState<ReturnQrLookup | null>(null);

  const [condition, setCondition] = useState<ReturnConditionChoice>('Normal');
  const [damageFee, setDamageFee] = useState<string>('');
  const [notes, setNotes] = useState('');
  const [paidNow, setPaidNow] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<number | null>(null);

  const stopCamera = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  }, []);

  const performLookup = useCallback(async (rawCode: string) => {
    const cleaned = rawCode.trim();
    if (!cleaned) return;
    stopCamera();
    setScannedCode(cleaned);
    setConfirmedSuccess(false);
    setDamageFee('');
    setNotes('');
    setPaidNow(false);
    setLoading(true);
    try {
      const res = await fetch(
        `${API_BASE_URL}/api/v1/circulation/return-qr/lookup?code=${encodeURIComponent(cleaned)}`,
        { headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {} },
      );
      const parsed = await parseApiResponse<ApiEnvelope<ReturnQrLookup>>(res);
      if (!res.ok || !parsed?.success || !parsed.data) {
        setLookup({
          valid: false,
          reasonCode: 'ERROR',
          message: parsed?.error || 'Không thể kiểm tra mã trả sách lúc này.',
          suggestedCondition: 'Normal',
          overdueDays: 0,
          suggestedOverdueFine: 0,
          finePerDay: 0,
          loan: null,
        });
        return;
      }
      setLookup(parsed.data);
      // Auto-select condition based on due date: Overdue if late, Normal if on time
      setCondition(parsed.data.overdueDays > 0 ? 'Overdue' : 'Normal');
    } catch {
      setLookup({
        valid: false,
        reasonCode: 'ERROR',
        message: 'Lỗi kết nối máy chủ khi kiểm tra mã trả sách.',
        suggestedCondition: 'Normal',
        overdueDays: 0,
        suggestedOverdueFine: 0,
        finePerDay: 0,
        loan: null,
      });
    } finally {
      setLoading(false);
    }
  }, [accessToken, stopCamera]);

  useEffect(() => {
    if (open && initialCode) {
      setMode('manual');
      setManualCode(initialCode);
      void performLookup(initialCode);
    }
  }, [open, initialCode, performLookup]);

  useEffect(() => {
    if (!open || mode !== 'camera' || lookup || confirmedSuccess) {
      stopCamera();
      return;
    }

    let cancelled = false;
    setCameraError('');

    const startCamera = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError('Trình duyệt không hỗ trợ camera. Bạn có thể chuyển sang Tải ảnh QR hoặc Nhập mã.');
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment' },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }
        timerRef.current = window.setInterval(() => {
          const video = videoRef.current;
          const canvas = canvasRef.current;
          if (!video || !canvas || video.readyState < 2) return;
          const w = video.videoWidth;
          const h = video.videoHeight;
          if (!w || !h) return;
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d', { willReadFrequently: true });
          if (!ctx) return;
          ctx.drawImage(video, 0, 0, w, h);
          const imageData = ctx.getImageData(0, 0, w, h);
          const decoded = jsQR(imageData.data, w, h, { inversionAttempts: 'dontInvert' });
          if (decoded?.data) {
            void performLookup(decoded.data);
          }
        }, 220);
      } catch {
        setCameraError('Không mở được camera (chưa cấp quyền hoặc máy không có webcam). Hãy dùng Tải ảnh QR hoặc Nhập mã.');
      }
    };

    void startCamera();
    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [open, mode, lookup, confirmedSuccess, stopCamera, performLookup]);

  useEffect(() => {
    if (!open) {
      stopCamera();
      setLookup(null);
      setScannedCode('');
      setManualCode('');
      setConfirmedSuccess(false);
      setCameraError('');
      setCondition('Normal');
      setDamageFee('');
      setNotes('');
      setPaidNow(false);
    }
  }, [open, stopCamera]);

  if (!open) return null;

  const isDamagedChoice = condition === 'LightDamaged' || condition === 'Damaged';
  const overdueFine = lookup?.suggestedOverdueFine ?? 0;
  const parsedDamageFee = isDamagedChoice ? Math.max(0, Number(damageFee) || 0) : 0;
  const totalFee = overdueFine + parsedDamageFee;

  const handleImageUpload = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = img.width;
        canvas.height = img.height;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(img, 0, 0);
        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const decoded = jsQR(imageData.data, canvas.width, canvas.height);
        if (decoded?.data) {
          void performLookup(decoded.data);
        } else {
          setLookup({
            valid: false,
            reasonCode: 'NOT_FOUND',
            message: 'Không đọc được mã QR trong ảnh này. Hãy chọn ảnh rõ nét hơn hoặc nhập mã thủ công.',
            suggestedCondition: 'Normal',
            overdueDays: 0,
            suggestedOverdueFine: 0,
            finePerDay: 0,
            loan: null,
          });
        }
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const handleConfirmReturn = async () => {
    if (!scannedCode || !lookup?.valid) return;
    if (isDamagedChoice && parsedDamageFee <= 0) {
      showToast({
        type: 'error',
        title: 'Thiếu số tiền bồi thường',
        message: 'Vui lòng nhập số tiền bồi thường căn cứ theo mức độ hư hỏng trước khi xác nhận trả sách.',
      });
      return;
    }

    setConfirming(true);
    try {
      const res = await fetch(`${API_BASE_URL}/api/v1/circulation/return-qr/confirm`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
        },
        body: JSON.stringify({
          code: scannedCode,
          condition,
          damageFee: isDamagedChoice ? parsedDamageFee : null,
          notes: notes.trim() || null,
          paidNow: totalFee > 0 && paidNow,
        }),
      });
      const parsed = await parseApiResponse<ApiEnvelope<LookupLoan>>(res);
      if (!res.ok || !parsed?.success || !parsed.data) {
        const msg = parsed?.error || 'Không thể xác nhận trả sách.';
        showToast({ type: 'error', title: 'Xác nhận trả sách thất bại', message: msg });
        return;
      }
      setConfirmedSuccess(true);
      setLookup((prev) => (prev ? {
        ...prev,
        valid: false,
        reasonCode: 'CONFIRMED',
        message: parsed.meta?.message || 'Đã xác nhận trả sách thành công! Mã QR trả sách đã bị vô hiệu hóa.',
        loan: parsed.data ?? prev.loan,
      } : null));
      showToast({
        type: 'success',
        title: 'Trả sách thành công',
        message: parsed.meta?.message || `Đã ghi nhận trả sách “${parsed.data.bookTitle}”.`,
      });
      onConfirmed();
    } finally {
      setConfirming(false);
    }
  };

  const handleReset = () => {
    setLookup(null);
    setScannedCode('');
    setManualCode('');
    setConfirmedSuccess(false);
    setCondition('Normal');
    setDamageFee('');
    setNotes('');
    setPaidNow(false);
  };

  return (
    <div
      className="lqr-backdrop"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="lqr-modal" role="dialog" aria-modal="true" aria-label="Quét mã QR trả sách">
        <div className="lqr-head">
          <div>
            <h2><QrCode size={18} style={{ verticalAlign: '-3px', marginRight: 6 }} />Quét mã QR trả sách</h2>
            <p>Tự động kiểm tra đúng hạn / quá hạn và cho phép đánh giá hư hỏng, nhập tiền bồi thường trước khi xác nhận.</p>
          </div>
          <button type="button" className="lqr-close" onClick={onClose} aria-label="Đóng">
            <X size={18} />
          </button>
        </div>

        <div className="lqr-tabs">
          <button
            type="button"
            className={`lqr-tab${mode === 'camera' ? ' lqr-tab--active' : ''}`}
            onClick={() => { setMode('camera'); setLookup(null); setConfirmedSuccess(false); }}
          >
            <Camera size={15} /> Camera
          </button>
          <button
            type="button"
            className={`lqr-tab${mode === 'image' ? ' lqr-tab--active' : ''}`}
            onClick={() => { setMode('image'); setLookup(null); setConfirmedSuccess(false); }}
          >
            <Upload size={15} /> Tải ảnh QR
          </button>
          <button
            type="button"
            className={`lqr-tab${mode === 'manual' ? ' lqr-tab--active' : ''}`}
            onClick={() => { setMode('manual'); setLookup(null); setConfirmedSuccess(false); }}
          >
            <Keyboard size={15} /> Nhập mã tay
          </button>
        </div>

        {!lookup && mode === 'camera' && (
          cameraError ? (
            <div className="lqr-banner lqr-banner--error">
              <AlertTriangle size={18} style={{ flexShrink: 0, marginTop: 1 }} />
              <span>{cameraError}</span>
            </div>
          ) : (
            <div className="lqr-camera-box">
              <video ref={videoRef} playsInline muted />
              <div className="lqr-camera-frame" />
              <canvas ref={canvasRef} hidden />
            </div>
          )
        )}

        {!lookup && mode === 'image' && (
          <label className="lqr-upload-zone">
            <Upload size={26} color="#ea580c" />
            <strong style={{ fontSize: 14, color: '#0f172a' }}>Chọn ảnh mã QR trả sách (.PNG, .JPG)</strong>
            <span style={{ fontSize: 12.5, color: '#64748b' }}>Hệ thống tự đọc mã QR và hiển thị thông tin phiếu mượn ngay lập tức</span>
            <input
              type="file"
              accept="image/*"
              hidden
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) handleImageUpload(file);
                e.target.value = '';
              }}
            />
          </label>
        )}

        {mode === 'manual' && (
          <form
            className="lqr-manual-row"
            onSubmit={(e) => {
              e.preventDefault();
              void performLookup(manualCode);
            }}
          >
            <input
              value={manualCode}
              onChange={(e) => setManualCode(e.target.value)}
              placeholder="Nhập mã trả sách (SLRT-...), mã phiếu (PM...) hoặc mã vạch sách..."
            />
            <button type="submit" className="lqr-btn lqr-btn--primary" disabled={loading || !manualCode.trim()}>
              {loading ? <LoaderCircle className="spin" size={15} /> : 'Kiểm tra'}
            </button>
          </form>
        )}

        {loading && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13.5, color: '#475569' }}>
            <LoaderCircle className="spin" size={16} /> Đang kiểm tra thông tin trả sách...
          </div>
        )}

        {lookup && (
          <>
            <div className={`lqr-banner ${(lookup.valid && lookup.overdueDays === 0) || confirmedSuccess ? 'lqr-banner--valid' : 'lqr-banner--error'}`}>
              {(lookup.valid && lookup.overdueDays === 0) || confirmedSuccess
                ? <CheckCircle2 size={18} style={{ flexShrink: 0, marginTop: 1 }} />
                : <AlertTriangle size={18} style={{ flexShrink: 0, marginTop: 1 }} />}
              <span>{lookup.message}</span>
            </div>

            {lookup.loan && (
              <div className="lqr-loan-card">
                <div style={{ fontSize: 15, fontWeight: 800, color: '#0f172a' }}>
                  {lookup.loan.bookTitle}
                </div>
                <div className="lqr-loan-grid">
                  <div className="lqr-loan-cell">
                    <span>Mã sách / Mã bản sao</span>
                    <strong>{lookup.loan.barcode} (Phiếu {lookup.loan.code})</strong>
                  </div>
                  <div className="lqr-loan-cell">
                    <span>Người mượn</span>
                    <strong>{lookup.loan.readerName}{lookup.loan.studentId ? ` (${lookup.loan.studentId})` : ''}</strong>
                  </div>
                  <div className="lqr-loan-cell">
                    <span>Ngày mượn</span>
                    <strong>{formatDateTime(lookup.loan.borrowDate)}</strong>
                  </div>
                  <div className="lqr-loan-cell">
                    <span>Hạn trả</span>
                    <strong>{formatDateTime(lookup.loan.dueDate)}</strong>
                  </div>
                  <div className="lqr-loan-cell">
                    <span>Ngày trả thực tế</span>
                    <strong>{formatDateTime(lookup.loan.returnDate || new Date().toISOString())}</strong>
                  </div>
                  <div className="lqr-loan-cell">
                    <span>Tình trạng quá hạn</span>
                    <strong style={{ color: lookup.overdueDays > 0 ? '#b91c1c' : '#15803d' }}>
                      {lookup.overdueDays > 0
                        ? `Trễ ${lookup.overdueDays} ngày (${formatMoney(lookup.suggestedOverdueFine)})`
                        : 'Đúng hạn (0 đ)'}
                    </strong>
                  </div>
                </div>
              </div>
            )}

            {lookup.valid && !confirmedSuccess && (
              <div className="lqr-return-form">
                <div className="lqr-field">
                  <span>Tình trạng sách khi trả (hệ thống tự nhận diện đúng hạn / quá hạn)</span>
                  <div className="lqr-cond-grid">
                    <button
                      type="button"
                      className={`lqr-cond-option lqr-cond-option--normal${condition === 'Normal' ? ' is-active' : ''}`}
                      onClick={() => setCondition('Normal')}
                    >
                      Bình thường
                    </button>
                    <button
                      type="button"
                      className={`lqr-cond-option lqr-cond-option--overdue${condition === 'Overdue' ? ' is-active' : ''}`}
                      onClick={() => setCondition('Overdue')}
                    >
                      Quá hạn
                    </button>
                    <button
                      type="button"
                      className={`lqr-cond-option lqr-cond-option--light${condition === 'LightDamaged' ? ' is-active' : ''}`}
                      onClick={() => setCondition('LightDamaged')}
                    >
                      Hư hỏng nhẹ
                    </button>
                    <button
                      type="button"
                      className={`lqr-cond-option lqr-cond-option--damaged${condition === 'Damaged' ? ' is-active' : ''}`}
                      onClick={() => setCondition('Damaged')}
                    >
                      Hư hỏng nặng
                    </button>
                  </div>
                </div>

                {isDamagedChoice && (
                  <label className="lqr-field">
                    <span>Số tiền bồi thường thiệt hại (VNĐ) *</span>
                    <input
                      type="number"
                      min={0}
                      step={1000}
                      value={damageFee}
                      onChange={(e) => setDamageFee(e.target.value)}
                      placeholder="Nhập số tiền bồi thường theo mức độ hư hỏng..."
                    />
                  </label>
                )}

                <label className="lqr-field">
                  <span>Ghi chú kiểm tra sách {isDamagedChoice ? '(nên mô tả rõ tình trạng hư hỏng)' : '(tùy chọn)'}</span>
                  <textarea
                    rows={2}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder={isDamagedChoice ? 'VD: Rách bìa góc trên / ướt 10 trang cuối...' : 'Ghi chú nhận trả nếu có...'}
                  />
                </label>

                {totalFee > 0 && (
                  <>
                    <div className="lqr-fee-summary">
                      <span>
                        Tổng phí cần thu
                        {overdueFine > 0 && parsedDamageFee > 0
                          ? ` (Quá hạn ${formatMoney(overdueFine)} + Bồi thường ${formatMoney(parsedDamageFee)})`
                          : overdueFine > 0
                            ? ` (Phạt quá hạn ${lookup.overdueDays} ngày)`
                            : ' (Bồi thường hư hỏng)'}
                      </span>
                      <span style={{ fontSize: 16, color: '#c2410c' }}>{formatMoney(totalFee)}</span>
                    </div>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, color: '#334155', cursor: 'pointer' }}>
                      <input type="checkbox" checked={paidNow} onChange={(e) => setPaidNow(e.target.checked)} />
                      <span>Đã thu tiền mặt đủ {formatMoney(totalFee)} tại quầy</span>
                    </label>
                  </>
                )}
              </div>
            )}
          </>
        )}

        <div className="lqr-footer">
          {lookup && (
            <button type="button" className="lqr-btn" onClick={handleReset}>
              Quét mã khác
            </button>
          )}
          <button type="button" className="lqr-btn" onClick={onClose}>
            Đóng
          </button>
          {lookup?.valid && !confirmedSuccess && (
            <button
              type="button"
              className="lqr-btn lqr-btn--green"
              disabled={confirming}
              onClick={() => void handleConfirmReturn()}
            >
              {confirming ? <LoaderCircle className="spin" size={15} /> : <RotateCcw size={15} />}
              Xác nhận trả sách
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export default LibrarianReturnQrScannerModal;
