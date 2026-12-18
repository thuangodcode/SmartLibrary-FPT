import React, { useCallback, useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Keyboard,
  LoaderCircle,
  QrCode,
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
  pickupAt: string | null;
  dueDate: string | null;
  borrowDate: string | null;
  status: string;
  pickupQrToken?: string | null;
  pickupQrUsedAt?: string | null;
}

interface PickupQrLookup {
  valid: boolean;
  reasonCode: string;
  message: string;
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
  onClose: () => void;
  onConfirmed: () => void;
}

type ScanMode = 'camera' | 'image' | 'manual';

const STATUS_VI: Record<string, string> = {
  Pending: 'Đang tiếp nhận',
  Approved: 'Đã tiếp nhận',
  Borrowed: 'Đang mượn',
  Returned: 'Đã trả',
  Overdue: 'Quá hạn',
  Rejected: 'Đã hủy / Từ chối',
};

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

const LibrarianPickupQrScannerModal: React.FC<Props> = ({ open, onClose, onConfirmed }) => {
  const accessToken = useAuthStore((s) => s.accessToken);
  const { showToast } = useToast();

  const [mode, setMode] = useState<ScanMode>('camera');
  const [manualCode, setManualCode] = useState('');
  const [scannedCode, setScannedCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [confirmedSuccess, setConfirmedSuccess] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [lookup, setLookup] = useState<PickupQrLookup | null>(null);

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
    setLoading(true);
    try {
      const res = await fetch(
        `${API_BASE_URL}/api/v1/circulation/pickup-qr/lookup?code=${encodeURIComponent(cleaned)}`,
        {
          headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {},
        },
      );
      const parsed = await parseApiResponse<ApiEnvelope<PickupQrLookup>>(res);
      if (!res.ok || !parsed?.success || !parsed.data) {
        setLookup({
          valid: false,
          reasonCode: 'ERROR',
          message: parsed?.error || 'Không thể kiểm tra mã QR lúc này.',
          loan: null,
        });
        return;
      }
      setLookup(parsed.data);
    } catch {
      setLookup({
        valid: false,
        reasonCode: 'ERROR',
        message: 'Lỗi kết nối máy chủ khi kiểm tra mã QR.',
        loan: null,
      });
    } finally {
      setLoading(false);
    }
  }, [accessToken, stopCamera]);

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
    }
  }, [open, stopCamera]);

  if (!open) return null;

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
            loan: null,
          });
        }
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const handleConfirmHandover = async () => {
    if (!scannedCode || !lookup?.valid) return;
    setConfirming(true);
    try {
      const res = await fetch(`${API_BASE_URL}/api/v1/circulation/pickup-qr/confirm`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
        },
        body: JSON.stringify({ code: scannedCode }),
      });
      const parsed = await parseApiResponse<ApiEnvelope<LookupLoan>>(res);
      if (!res.ok || !parsed?.success || !parsed.data) {
        const msg = parsed?.error || 'Không thể xác nhận giao sách.';
        showToast({ type: 'error', title: 'Xác nhận thất bại', message: msg });
        setLookup((prev) => (prev ? { ...prev, valid: false, message: msg } : null));
        return;
      }
      setConfirmedSuccess(true);
      setLookup({
        valid: false,
        reasonCode: 'CONFIRMED',
        message: 'Đã xác nhận giao sách thành công! Phiếu đã chuyển sang Đang mượn và mã QR đã bị vô hiệu hóa.',
        loan: parsed.data,
      });
      showToast({
        type: 'success',
        title: 'Bàn giao sách thành công',
        message: `Đã giao “${parsed.data.bookTitle}” cho ${parsed.data.readerName}.`,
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
  };

  return (
    <div
      className="lqr-backdrop"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="lqr-modal" role="dialog" aria-modal="true" aria-label="Quét mã QR nhận sách">
        <div className="lqr-head">
          <div>
            <h2><QrCode size={18} style={{ verticalAlign: '-3px', marginRight: 6 }} />Quét mã QR nhận sách</h2>
            <p>Mỗi mã QR chỉ được xác nhận bàn giao đúng 1 lần duy nhất. Đơn quá hạn nhận sẽ tự hủy.</p>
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
          <>
            {cameraError ? (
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
            )}
          </>
        )}

        {!lookup && mode === 'image' && (
          <label className="lqr-upload-zone">
            <Upload size={26} color="#ea580c" />
            <strong style={{ fontSize: 14, color: '#0f172a' }}>Chọn ảnh mã QR nhận sách (.PNG, .JPG)</strong>
            <span style={{ fontSize: 12.5, color: '#64748b' }}>Hệ thống tự đọc mã QR và kiểm tra tính hợp lệ ngay lập tức</span>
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
              placeholder="Nhập mã nhận sách (VD: SLPK-A1B2C3...) hoặc mã phiếu (PM...)"
            />
            <button type="submit" className="lqr-btn lqr-btn--primary" disabled={loading || !manualCode.trim()}>
              {loading ? <LoaderCircle className="spin" size={15} /> : 'Kiểm tra'}
            </button>
          </form>
        )}

        {loading && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13.5, color: '#475569' }}>
            <LoaderCircle className="spin" size={16} /> Đang xác thực mã QR với hệ thống...
          </div>
        )}

        {lookup && (
          <>
            <div className={`lqr-banner ${lookup.valid || confirmedSuccess ? 'lqr-banner--valid' : 'lqr-banner--error'}`}>
              {lookup.valid || confirmedSuccess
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
                    <span>Độc giả</span>
                    <strong>{lookup.loan.readerName}{lookup.loan.studentId ? ` (${lookup.loan.studentId})` : ''}</strong>
                  </div>
                  <div className="lqr-loan-cell">
                    <span>Email độc giả</span>
                    <strong>{lookup.loan.readerEmail || '—'}</strong>
                  </div>
                  <div className="lqr-loan-cell">
                    <span>Mã phiếu / Mã bản sao</span>
                    <strong>{lookup.loan.code} · {lookup.loan.barcode}</strong>
                  </div>
                  <div className="lqr-loan-cell">
                    <span>Trạng thái phiếu</span>
                    <strong>{STATUS_VI[lookup.loan.status] ?? lookup.loan.status}</strong>
                  </div>
                  <div className="lqr-loan-cell">
                    <span>Lịch hẹn nhận</span>
                    <strong>{formatDateTime(lookup.loan.pickupAt)}</strong>
                  </div>
                  <div className="lqr-loan-cell">
                    <span>Hạn trả</span>
                    <strong>{formatDateTime(lookup.loan.dueDate)}</strong>
                  </div>
                </div>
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
              onClick={() => void handleConfirmHandover()}
            >
              {confirming ? <LoaderCircle className="spin" size={15} /> : <CheckCircle2 size={16} />}
              Xác nhận giao sách
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export default LibrarianPickupQrScannerModal;
