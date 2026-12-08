import { useEffect, useState } from 'react';
import { AlertCircle, BookPlus, CheckCircle2, LoaderCircle } from 'lucide-react';
import { useAuthStore } from '../../auth/store/useAuthStore';
import { getAiSettings, type AiSettingsStatus } from '../../ai/aiApi';
import { findProvider } from '../../ai/aiProviders';
import MarketBookAcquisitionPanel from '../components/MarketBookAcquisitionPanel';
import './LibrarianAiRecommendationsPage.css';

export default function LibrarianAiRecommendationsPage() {
  const accessToken = useAuthStore((state) => state.accessToken);
  const [status, setStatus] = useState<AiSettingsStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loadedToken, setLoadedToken] = useState<string | null>(null);
  const loading = Boolean(accessToken) && loadedToken !== accessToken;

  useEffect(() => {
    if (!accessToken) return;
    let active = true;
    void getAiSettings(accessToken)
      .then((next) => {
        if (active) {
          setStatus(next);
          setError(null);
        }
      })
      .catch((loadError: unknown) => {
        if (active) setError(loadError instanceof Error ? loadError.message : 'Không tải được trạng thái AI.');
      })
      .finally(() => {
        if (active) setLoadedToken(accessToken);
      });
    return () => { active = false; };
  }, [accessToken]);

  const ready = Boolean(status && (status.provider === 'ollama' || status.hasApiKey)
    && status.isEnabled && status.librarianAiEnabled && status.accountEnabled !== false);

  return (
    <section className="librarian-ai-recommendations">
      <header className="librarian-ai-recommendations-heading">
        <div>
          <span><BookPlus size={15} /> KHÔNG GIAN THỦ THƯ · NGHIÊN CỨU NHU CẦU SÁCH</span>
          <h1>AI đề xuất sách nên nhập</h1>
          <p>Tìm sách mới theo danh mục, đối chiếu xu hướng từ các website và xem rõ nguồn trước khi cân nhắc nhập.</p>
        </div>
        {status && (
          <div className={`librarian-ai-recommendations-state${ready ? ' is-ready' : ' is-unavailable'}`}>
            {ready ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
            {ready ? `AI sẵn sàng · ${findProvider(status.provider || 'ollama').name}` : 'AI chưa sẵn sàng'}
          </div>
        )}
      </header>

      {loading ? (
        <div className="librarian-ai-recommendations-message"><LoaderCircle className="ai-spin" size={19} /> Đang tải cấu hình AI…</div>
      ) : error ? (
        <div className="librarian-ai-recommendations-message is-error" role="alert">{error}</div>
      ) : accessToken && status ? (
        <MarketBookAcquisitionPanel accessToken={accessToken} status={status} />
      ) : (
        <div className="librarian-ai-recommendations-message is-error">Vui lòng đăng nhập bằng tài khoản thủ thư.</div>
      )}
    </section>
  );
}
