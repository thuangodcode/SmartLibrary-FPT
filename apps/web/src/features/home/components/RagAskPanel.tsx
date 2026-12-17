import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { ArrowUp, BookOpen, CircleHelp, LibraryBig, LoaderCircle, Mic, MicOff, RotateCcw, Sparkles, X } from 'lucide-react';
import { useAuthStore } from '../../auth/store/useAuthStore';
import {
  askRag,
  getReaderAiSuggestedQuestions,
  getReaderPolicyAnswerSources,
  type RagAskResult,
  type ReaderPolicyAnswerSource,
} from '../../ai/aiApi';
import robotLogo from '../../../assets/figma/friendly-humanoid-ai-robot.jpg';
import talkingRobotLogo from '../../../assets/figma/thumb-robot-noi-chuyen-pika-robot-ai.png';
import './RagAskPanel.css';

interface ConversationTurn {
  id: number;
  question: string;
  result?: RagAskResult;
  error?: string;
  loading?: boolean;
}

const DEFAULT_QUESTIONS = [
  'Tôi có thể mượn tối đa bao nhiêu cuốn sách?',
  'Thời hạn mượn sách là bao lâu và có thể gia hạn không?',
  'Làm thế nào để mượn sách tại thư viện?',
  'Mượn sách có mất phí không? Phí quá hạn được tính thế nào?',
];

const TOPICS = [
  { id: 'books', label: 'Thông tin & tìm sách', description: 'Tìm theo tên, tác giả, chủ đề, ngôn ngữ', icon: BookOpen, questions: ['Tìm sách tiếng Hàn cho người mới bắt đầu', 'Có sách nào về trí tuệ nhân tạo không?'] },
  { id: 'borrowing', label: 'Mượn, trả & gia hạn', description: 'Cách mượn sách, thời hạn, gia hạn và trả sách', icon: LibraryBig, questions: DEFAULT_QUESTIONS.slice(0, 3) },
  { id: 'fees', label: 'Phí phạt & bồi thường', description: 'Phí quá hạn, sách hỏng hoặc bị mất', icon: CircleHelp, questions: [DEFAULT_QUESTIONS[3], 'Tôi cần làm gì nếu làm mất hoặc hư hỏng sách?'] },
  { id: 'account', label: 'Tài khoản & thẻ thư viện', description: 'Đăng ký, tài khoản và quyền sử dụng thư viện', icon: CircleHelp, questions: ['Làm thế nào để đăng ký thẻ thư viện?', 'Tôi cần làm gì nếu quên thông tin tài khoản?'] },
  { id: 'services', label: 'Dịch vụ & tiện ích', description: 'Tra cứu, đặt trước và các dịch vụ khác', icon: LibraryBig, questions: ['Làm sao để đặt trước một cuốn sách đang được mượn?', 'Thư viện có những dịch vụ nào?'] },
  { id: 'general', label: 'Câu hỏi chung', description: 'Thông tin thư viện hoặc chủ đề khác', icon: Sparkles, questions: DEFAULT_QUESTIONS },
];
const VISIBLE_TOPICS = TOPICS.slice(0, 3);

type ChatTopic = typeof TOPICS[number];

type SpeechResult = { isFinal: boolean; 0: { transcript: string } };
type SpeechRecognitionEventLike = { resultIndex: number; results: ArrayLike<SpeechResult> };
type SpeechRecognitionErrorLike = { error: string };
interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorLike) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
type SpeechRecognitionConstructor = new () => SpeechRecognitionLike;

function topicForQuestion(questionText: string): ChatTopic {
  const normalized = questionText.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').toLowerCase();
  const topicId = /phi|phat|boi thuong|mat sach|hong sach/.test(normalized) ? 'fees'
    : /tai khoan|the thu vien|dang ky|quen mat khau|quen thong tin/.test(normalized) ? 'account'
      : /dat truoc|dich vu|tien ich|khong gian|gio mo cua/.test(normalized) ? 'services'
        : /muon|tra sach|gia han|thoi han|han tra|so luong sach/.test(normalized) ? 'borrowing'
          : /sach|tac gia|isbn|ngon ngu|doc gi|tim/.test(normalized) ? 'books'
            : 'general';
  return TOPICS.find((topic) => topic.id === topicId) ?? TOPICS[TOPICS.length - 1];
}

function questionsForTopic(topic: ChatTopic, managedQuestions: string[]): string[] {
  const matching = managedQuestions.filter((item) => topicForQuestion(item).id === topic.id);
  return [...new Set([...matching, ...topic.questions])].slice(0, 6);
}

function normalizeQuestion(value: string) {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase();
}

function answerSuggestedQuestion(questionText: string, policies: ReaderPolicyAnswerSource[]): RagAskResult {
  const normalized = normalizeQuestion(questionText);
  const policyType = /phi|phat|boi thuong|mat sach|hong sach/.test(normalized) ? 'FineFee'
    : /gia han|thoi han|han tra|bao lau/.test(normalized) ? 'BorrowDuration'
      : /so luong|toi da|bao nhieu cuon|muon duoc/.test(normalized) ? 'BorrowLimit'
        : /dat truoc/.test(normalized) ? 'Reservation'
          : null;
  const policy = policyType
    ? policies.filter((item) => item.policyType === policyType).sort((a, b) => a.code.localeCompare(b.code))[0]
    : undefined;
  const knowledgeType = /dang ky|tai khoan|the thu vien|quyen su dung/.test(normalized) ? ['LibraryUse', 'QuotaInfo', 'General']
    : /dat truoc|dich vu|tien ich|gio mo cua/.test(normalized) ? ['LibraryService', 'OpeningHours', 'General']
      : /mat sach|hong sach|boi thuong/.test(normalized) ? ['Compensation', 'DocumentCare', 'Violation']
        : [];
  const regulation = policies.find((item) => knowledgeType.includes(item.policyType));
  const knowledge = policy ?? regulation;

  if (knowledge) {
    const relevantKeys: Record<string, string[]> = {
      BorrowLimit: ['max_books'],
      BorrowDuration: ['max_days', 'max_days_vi', 'renewal_days', 'max_renewals'],
      FineFee: ['overdue_fee_per_day', 'light_damage_compensation_factor', 'severe_damage_compensation_factor', 'lost_book_compensation_factor'],
      Reservation: ['allow_reservation', 'hold_hours', 'pickup_deadline_hours'],
    };
    const dynamicDetails = knowledge.parameters.filter((parameter) => relevantKeys[knowledge.policyType]?.includes(parameter.key));
    const answer = dynamicDetails.length
      ? `${knowledge.name}: ${dynamicDetails.map((parameter) => {
        const label = parameter.label || parameter.key.replaceAll('_', ' ');
        const value = knowledge.policyType === 'FineFee' && /^\d+$/.test(parameter.value)
          ? `${Number(parameter.value).toLocaleString('vi-VN')} đồng`
          : parameter.value;
        return `${label}: ${value}`;
      }).join('; ')}.`
      : knowledge.description?.trim()
        || `Theo thông tin “${knowledge.name}”, vui lòng liên hệ thủ thư để được hướng dẫn chi tiết.`;
    return { answer, sources: [{ sourceType: 'policy', sourceId: knowledge.code, title: `${knowledge.code} · ${knowledge.name}`, score: 1 }] };
  }

  if (/lam the nao|cach muon|muon sach tai thu vien/.test(normalized)) {
    return { answer: 'Đăng nhập tài khoản Reader, tìm cuốn sách trong danh mục và gửi yêu cầu mượn. Theo dõi trạng thái phiếu trong mục “Mượn & trả”; khi được duyệt, bạn nhận sách tại thư viện.', sources: [] };
  }
  if (/dang ky|tao tai khoan/.test(normalized)) {
    return { answer: 'Chọn “Đăng ký” và làm theo hướng dẫn trên màn hình. Nếu tài khoản cần xác minh, hãy gửi thông tin theo yêu cầu hoặc liên hệ thủ thư để được hỗ trợ.', sources: [] };
  }
  if (/tieng han|sach|tac gia|isbn|ngon ngu|tim/.test(normalized)) {
    return { answer: 'Bạn có thể tìm sách trực tiếp trong danh mục bằng tên sách, tác giả, ISBN hoặc ngôn ngữ. Kết quả sẽ hiển thị thông tin bản sách và số bản hiện có.', sources: [] };
  }
  return { answer: 'Bạn có thể xem hướng dẫn và chính sách thư viện trong các mục tương ứng. Nếu cần tra cứu một thông tin cụ thể chưa có trong câu trả lời gợi ý, hãy nhập câu hỏi để trợ lý AI tìm hiểu thêm.', sources: [] };
}

function friendlyAskError(error: unknown): string {
  const message = error instanceof Error ? error.message.trim() : '';
  if (/chưa cấu hình api key|hệ thống ai đang tắt|độc giả đang tắt/i.test(message)) return message;
  if (/no longer available|notfound|is not found|not supported/i.test(message)) {
    return 'Model AI của thư viện đang được cập nhật. Thử lại sau hoặc liên hệ Admin.';
  }
  if (/http 404/i.test(message)) return 'Không gọi được dịch vụ AI. Thử lại hoặc liên hệ Admin.';
  if (!message || message.length > 180) return 'Không hỏi được trợ lý AI. Thử lại sau.';
  return message;
}

const RagAskPanel = () => {
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const accessToken = useAuthStore((state) => state.accessToken);
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const [question, setQuestion] = useState(searchParams.get('q') ?? '');
  const [turns, setTurns] = useState<ConversationTurn[]>([]);
  const [suggestions, setSuggestions] = useState<string[]>(DEFAULT_QUESTIONS);
  const [policySources, setPolicySources] = useState<ReaderPolicyAnswerSource[]>([]);
  const [loadingPolicySources, setLoadingPolicySources] = useState(true);
  const [loadingSuggestions, setLoadingSuggestions] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const [selectedTopic, setSelectedTopic] = useState<ChatTopic | null>(null);
  const [sessionActive, setSessionActive] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [voiceStatus, setVoiceStatus] = useState<'idle' | 'listening' | 'done'>('idle');
  const [speechError, setSpeechError] = useState('');
  const [prefilledQuestion, setPrefilledQuestion] = useState(searchParams.get('q') ?? '');
  const nextIdRef = useRef(0);
  const questionRef = useRef<HTMLTextAreaElement>(null);
  const conversationRef = useRef<HTMLDivElement>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const dictationBaseRef = useRef('');
  const receivedSpeechRef = useRef(false);
  const ignoreVoiceEndRef = useRef(false);
  const sending = turns.some((turn) => turn.loading);

  useEffect(() => () => recognitionRef.current?.abort(), []);

  useEffect(() => {
    if (!isOpen) return undefined;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsOpen(false);
    };
    document.addEventListener('keydown', handleKeyDown);
    questionRef.current?.focus();
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || !accessToken) return undefined;
    let cancelled = false;
    setLoadingSuggestions(true);
    setLoadingPolicySources(true);
    void getReaderAiSuggestedQuestions(accessToken)
      .then((items) => { if (!cancelled) setSuggestions(items); })
      .catch(() => { if (!cancelled) setSuggestions(DEFAULT_QUESTIONS); })
      .finally(() => { if (!cancelled) setLoadingSuggestions(false); });
    void getReaderPolicyAnswerSources(accessToken)
      .then((items) => { if (!cancelled) setPolicySources(items); })
      .catch(() => { if (!cancelled) setPolicySources([]); })
      .finally(() => { if (!cancelled) setLoadingPolicySources(false); });
    return () => { cancelled = true; };
  }, [isOpen, accessToken]);

  const startSession = (initialQuestion?: string, topicOverride?: ChatTopic, isSuggestedQuestion = false) => {
    const topic = selectedTopic ?? topicOverride;
    if (!topic) return;
    setTurns([]);
    const firstQuestion = initialQuestion ?? prefilledQuestion;
    setQuestion(isSuggestedQuestion ? '' : firstQuestion);
    setPrefilledQuestion('');
    setSelectedTopic(topic);
    setSessionActive(true);
    if (isSuggestedQuestion && firstQuestion.trim().length >= 3) {
      if (topic.id === 'books') void runAsk(firstQuestion, undefined, topic, true);
      else {
        const id = ++nextIdRef.current;
        setTurns([{ id, question: firstQuestion.trim(), result: answerSuggestedQuestion(firstQuestion, policySources) }]);
      }
    } else if (firstQuestion.trim().length >= 3) void runAsk(firstQuestion, undefined, topic, true);
    else window.setTimeout(() => questionRef.current?.focus(), 0);
  };

  const endSession = () => {
    setSessionActive(false);
    setSelectedTopic(null);
    setQuestion('');
  };

  useEffect(() => {
    if (!isOpen) return;
    const conversation = conversationRef.current;
    if (conversation) conversation.scrollTo({ top: conversation.scrollHeight, behavior: 'smooth' });
  }, [isOpen, turns]);

  const runAsk = async (prompt: string, retryId?: number, topicOverride?: ChatTopic, resetContext = false) => {
    if (!accessToken || !prompt.trim() || sending) return;
    const id = retryId ?? ++nextIdRef.current;
    const previousTurns = resetContext
      ? []
      : retryId
      ? turns.filter((turn) => turn.id !== retryId)
      : turns;
    const activeTopic = topicOverride ?? selectedTopic;
    const topicScope = activeTopic
      ? `Phạm vi phiên: ${activeTopic.label}. Ưu tiên trả lời trong phạm vi này. Nếu câu hỏi nằm ngoài phạm vi, hãy trả lời ngắn gọn và hướng người đọc sang chủ đề phù hợp.`
      : '';
    const recentContext = previousTurns
      .filter((turn) => turn.result)
      .slice(-4)
      .map((turn) => `Độc giả: ${turn.question}\nTrợ lý: ${turn.result?.answer}`)
      .join('\n\n');
    const conversationContext = [topicScope, recentContext].filter(Boolean).join('\n\n');
    setTurns((current) => retryId
      ? current.map((turn) => turn.id === retryId ? { ...turn, loading: true, error: undefined } : turn)
      : [...current, { id, question: prompt.trim(), loading: true }]);

    try {
      const result = await askRag(accessToken, prompt.trim(), conversationContext, activeTopic?.id);
      setTurns((current) => current.map((turn) => turn.id === id ? { ...turn, result, loading: false } : turn));
    } catch (askError) {
      const message = askError instanceof Error ? askError.message : '';
      const shouldRetry = /second operation|failed to fetch|network|http 400|thử lại sau/i.test(message)
        || message.length > 180;
      if (shouldRetry) {
        try {
          const result = await askRag(accessToken, prompt.trim(), conversationContext, activeTopic?.id);
          setTurns((current) => current.map((turn) => turn.id === id ? { ...turn, result, loading: false } : turn));
          return;
        } catch (retryError) {
          setTurns((current) => current.map((turn) => turn.id === id
            ? { ...turn, loading: false, error: friendlyAskError(retryError) }
            : turn));
          return;
        }
      }
      setTurns((current) => current.map((turn) => turn.id === id
        ? { ...turn, loading: false, error: friendlyAskError(askError) }
        : turn));
    }
  };

  const submitQuestion = (prompt: string) => {
    if (prompt.trim().length < 3 || sending) return;
    setQuestion('');
    void runAsk(prompt);
  };

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    submitQuestion(question);
  };

  const toggleVoiceInput = () => {
    if (isListening) {
      recognitionRef.current?.stop();
      return;
    }
    const speechWindow = window as typeof window & {
      SpeechRecognition?: SpeechRecognitionConstructor;
      webkitSpeechRecognition?: SpeechRecognitionConstructor;
    };
    const Recognition = speechWindow.SpeechRecognition ?? speechWindow.webkitSpeechRecognition;
    if (!Recognition) {
      setSpeechError('Trình duyệt này chưa hỗ trợ nhập bằng giọng nói. Hãy dùng Chrome hoặc Edge phiên bản mới.');
      return;
    }
    if (!window.isSecureContext) {
      setSpeechError('Nhập bằng giọng nói cần kết nối HTTPS hoặc localhost để cấp quyền micro.');
      return;
    }

    setSpeechError('');
    dictationBaseRef.current = question.trim();
    receivedSpeechRef.current = false;
    ignoreVoiceEndRef.current = false;
    const recognition = new Recognition();
    recognition.lang = 'vi-VN';
    recognition.continuous = false;
    recognition.interimResults = true;
    recognition.onresult = (event) => {
      const transcript = Array.from({ length: event.results.length }, (_, index) => event.results[index][0].transcript).join('').trim();
      receivedSpeechRef.current = Boolean(transcript);
      const base = dictationBaseRef.current;
      setQuestion(`${base}${base && transcript ? ' ' : ''}${transcript}`.slice(0, 4000));
    };
    recognition.onerror = (event) => {
      const message = event.error === 'not-allowed' || event.error === 'service-not-allowed'
        ? 'Bạn chưa cấp quyền sử dụng micro. Hãy bật quyền micro trong cài đặt trình duyệt.'
        : event.error === 'no-speech'
          ? 'Chưa nhận được giọng nói. Hãy thử nói lại gần micro hơn.'
          : 'Không thể nhận giọng nói lúc này. Vui lòng thử lại.';
      setSpeechError(message);
      setIsListening(false);
      setVoiceStatus('idle');
      ignoreVoiceEndRef.current = true;
    };
    recognition.onend = () => {
      setIsListening(false);
      if (!ignoreVoiceEndRef.current) setVoiceStatus('done');
    };
    recognitionRef.current = recognition;
    try {
      recognition.start();
      setIsListening(true);
      setVoiceStatus('listening');
    } catch {
      setIsListening(false);
      setVoiceStatus('idle');
      setSpeechError('Không thể bật micro. Vui lòng thử lại.');
    }
  };

  const cancelVoiceInput = () => {
    ignoreVoiceEndRef.current = true;
    recognitionRef.current?.abort();
    setIsListening(false);
    setVoiceStatus('idle');
    setQuestion(dictationBaseRef.current);
    setSpeechError('');
  };

  const dismissVoiceStatus = () => setVoiceStatus('idle');

  return (
    <>
      <button type="button" className="rag-ask-launcher" onClick={() => setIsOpen(true)} aria-label="Mở trợ lý AI thư viện" title="Hỏi trợ lý AI">
        <img src={robotLogo} alt="" aria-hidden="true" />
      </button>
      {isOpen && <div className="rag-ask-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setIsOpen(false); }}>
        <section className={`rag-ask${sessionActive ? '' : ' is-setup'}`} aria-label="Hỏi trợ lý thư viện" role="dialog" aria-modal="true" aria-labelledby="rag-ask-title">
          <div className="rag-ask-heading">
            <span className="rag-ask-heading-icon"><img src={talkingRobotLogo} alt="" /></span>
            <div><strong id="rag-ask-title">Trò chuyện với trợ lý thư viện</strong><small>Hỏi về sách, dịch vụ và chính sách thư viện</small></div>
            <button type="button" className="rag-ask-close" onClick={() => setIsOpen(false)} aria-label="Đóng trợ lý AI"><X size={18} /></button>
          </div>
          {!isAuthenticated || !accessToken ? (
            <p className="rag-ask-hint rag-ask-login">Đăng nhập để trò chuyện với trợ lý thư viện. <Link to={`/login?redirect=${encodeURIComponent(`${location.pathname}${location.search}${location.hash}`)}`}>Đăng nhập</Link></p>
          ) : (
            <>
              {!sessionActive ? (
                <div className="rag-session-setup">
                  <div className="rag-session-intro">
                    <span className="rag-ask-welcome-mark"><Sparkles size={17} /></span>
                    <div><strong>Hôm nay bạn muốn tìm hiểu điều gì?</strong><p>Chọn một chủ đề để trợ lý tập trung vào đúng thông tin bạn cần.</p></div>
                  </div>
                  <div className="rag-topic-grid" role="radiogroup" aria-label="Chủ đề trò chuyện">
                    {VISIBLE_TOPICS.map((topic) => {
                      const TopicIcon = topic.icon;
                      return <button type="button" role="radio" aria-checked={selectedTopic?.id === topic.id} className={`rag-topic-option${selectedTopic?.id === topic.id ? ' is-selected' : ''}`} key={topic.id} onClick={() => setSelectedTopic(topic)}>
                        <span><TopicIcon size={17} /></span><strong>{topic.label}</strong><small>{topic.description}</small>
                      </button>;
                    })}
                  </div>
                  <div className="rag-setup-suggestions">
                    <div className="rag-setup-suggestions-heading"><strong>Câu hỏi gợi ý</strong><span>{selectedTopic ? `Theo chủ đề ${selectedTopic.label}` : 'Chọn chủ đề để xem gợi ý phù hợp'}</span></div>
                    <div>{(selectedTopic ? questionsForTopic(selectedTopic, suggestions) : suggestions.slice(0, 6)).map((item) => <button type="button" key={item} disabled={loadingPolicySources} onClick={() => startSession(item, selectedTopic ?? topicForQuestion(item), true)}>{item}<ArrowUp size={12} /></button>)}</div>
                    {loadingSuggestions && <small>Đang cập nhật câu hỏi…</small>}
                  </div>
                  <div className="rag-session-footer"><span>{selectedTopic ? 'Bạn có thể đổi chủ đề bất cứ lúc nào trước khi bắt đầu.' : 'Chọn một chủ đề để cá nhân hóa câu trả lời.'}</span><button type="button" className="rag-session-start" disabled={!selectedTopic} onClick={() => startSession(prefilledQuestion || undefined)}>Bắt đầu trò chuyện <ArrowUp size={16} /></button></div>
                </div>
              ) : (
              <>
              <div className="rag-session-bar"><span>Chủ đề: <strong>{selectedTopic?.label}</strong></span><button type="button" onClick={endSession}>Kết thúc trò chuyện</button></div>
              <div className="rag-ask-conversation" ref={conversationRef} aria-live="polite">
                {turns.length === 0 && (
                  <div className="rag-ask-welcome">
                    <span className="rag-ask-welcome-mark"><Sparkles size={17} /></span>
                    <div><strong>Xin chào! Tôi có thể giúp gì cho bạn?</strong><p>Chọn một câu hỏi gợi ý hoặc nhập nội dung bên dưới.</p></div>
                  </div>
                )}
                {turns.map((turn) => {
                  const bookSources = (turn.result?.sources ?? []).filter((source) => source.sourceType === 'book');
                  const policySources = (turn.result?.sources ?? []).filter((source) => source.sourceType !== 'book');
                  return (
                    <article className="rag-chat-turn" key={turn.id}>
                      <div className="rag-chat-user-message">{turn.question}</div>
                      {turn.loading && <div className="rag-chat-assistant-message is-loading"><LoaderCircle size={15} className="ai-spin" /> Đang tra cứu thông tin phù hợp…</div>}
                      {turn.error && (
                        <div className="rag-chat-assistant-message is-error">
                          <p>{turn.error}</p>
                          <button type="button" className="rag-ask-retry" onClick={() => void runAsk(turn.question, turn.id)} disabled={sending}>
                            <RotateCcw size={14} /> Thử lại
                          </button>
                        </div>
                      )}
                      {turn.result && (
                        <div className="rag-chat-assistant-message">
                          <p>{turn.result.answer}</p>
                          {bookSources.length > 0 && (
                            <>
                              <div className="rag-ask-stats" aria-label="Thống kê sách tìm được">
                                <div><strong>{bookSources.length}</strong><span>đầu sách phù hợp</span></div>
                                <div><strong>{bookSources.filter((source) => (source.availableCopies ?? 0) > 0).length}</strong><span>đầu sách còn bản</span></div>
                                <div><strong>{bookSources.reduce((total, source) => total + (source.availableCopies ?? 0), 0)}</strong><span>bản có thể mượn</span></div>
                              </div>
                              <div className="rag-ask-grid">
                                {bookSources.slice(0, 4).map((source) => (
                                  <Link className="rag-ask-book-result" key={`${source.sourceType}-${source.sourceId}`} to={`/books/${source.sourceId}`}>
                                    <span className="rag-ask-book-cover">
                                      {source.coverImageUrl ? <img src={source.coverImageUrl} alt="" loading="lazy" /> : <span aria-hidden="true">📖</span>}
                                    </span>
                                    <span className="rag-ask-book-copy">
                                      <strong>{source.title}</strong>
                                      <small>{source.author || 'Tác giả chưa cập nhật'}</small>
                                      <small>{source.availableCopies ?? 0} bản có thể mượn</small>
                                    </span>
                                  </Link>
                                ))}
                              </div>
                              {bookSources.length > 4 && <small className="rag-ask-more-results">Còn {bookSources.length - 4} đầu sách phù hợp khác.</small>}
                            </>
                          )}
                          {policySources.length > 0 && <div className="rag-policy-source"><span className="rag-source-dot" />Nguồn tham khảo <strong>{policySources[0].title}</strong></div>}
                          {turn.result.sources.length === 0 && <p className="rag-chat-no-source">Câu trả lời dựa trên dữ liệu thư viện hiện có.</p>}
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
              {selectedTopic && selectedTopic.questions.length > 0 && (
                <div className="rag-ask-suggestions">
                  <span>Câu hỏi gợi ý</span>
                  <div>
                    {questionsForTopic(selectedTopic, suggestions).slice(0, 4).map((item) => (
                      <button type="button" key={item} disabled={sending || loadingPolicySources} onClick={() => {
                        if (selectedTopic.id === 'books') void runAsk(item, undefined, selectedTopic);
                        else setTurns((current) => [...current, { id: ++nextIdRef.current, question: item, result: answerSuggestedQuestion(item, policySources) }]);
                      }}>{item}</button>
                    ))}
                    {loadingSuggestions && <small>Đang cập nhật…</small>}
                  </div>
                </div>
              )}
              <form onSubmit={submit}>
                <div className="rag-prompt-composer">
                  {voiceStatus !== 'idle' && (
                    <div className={`rag-voice-status${isListening ? ' is-listening' : ' is-done'}`} role="status" aria-live="polite">
                      {isListening ? (
                        <>
                          <button type="button" className="rag-voice-status-dismiss" onClick={cancelVoiceInput} aria-label="Hủy ghi âm"><X size={15} /></button>
                          <span className="rag-voice-wave" aria-hidden="true">{Array.from({ length: 32 }, (_, index) => <i key={index} style={{ '--wave-delay': `${(index % 8) * -0.11}s`, '--wave-height': `${8 + ((index * 17) % 17)}px` } as React.CSSProperties} />)}</span>
                          <span className="rag-voice-status-label">Đang nghe… Hãy nói câu hỏi</span>
                          <button type="button" className="rag-voice-status-stop" onClick={() => recognitionRef.current?.stop()} aria-label="Kết thúc ghi âm"><span /></button>
                        </>
                      ) : (
                        <>
                          <span className="rag-voice-status-check" aria-hidden="true">✓</span>
                          <span className="rag-voice-status-label">{receivedSpeechRef.current ? 'Đã nhận giọng nói. Bạn có thể chỉnh sửa hoặc gửi.' : 'Chưa nhận được giọng nói. Hãy thử ghi âm lại.'}</span>
                          <button type="button" className="rag-voice-status-dismiss" onClick={dismissVoiceStatus} aria-label="Ẩn trạng thái giọng nói"><X size={15} /></button>
                        </>
                      )}
                    </div>
                  )}
                  <textarea
                    ref={questionRef}
                    rows={2}
                    value={question}
                    maxLength={4000}
                    placeholder="Nhập câu hỏi tiếp theo…"
                    onChange={(event) => setQuestion(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' && !event.shiftKey) {
                        event.preventDefault();
                        submitQuestion(question);
                      }
                    }}
                  />
                  <div className="rag-prompt-controls">
                    <span className="rag-ask-count">{question.length}/4000 · Enter để gửi</span>
                    <button
                      type="button"
                      className={`rag-voice-button${isListening ? ' is-listening' : ''}`}
                      onClick={toggleVoiceInput}
                      aria-label={isListening ? 'Dừng nhập bằng giọng nói' : 'Nhập câu hỏi bằng giọng nói'}
                      aria-pressed={isListening}
                      title={isListening ? 'Dừng ghi âm' : 'Nhập bằng giọng nói tiếng Việt'}
                    >
                      {isListening ? <MicOff size={17} /> : <Mic size={17} />}
                    </button>
                    <button type="submit" aria-label="Gửi câu hỏi" disabled={sending || question.trim().length < 3}>
                      {sending ? <LoaderCircle size={17} className="ai-spin" /> : <ArrowUp size={17} />}
                    </button>
                  </div>
                </div>
                {speechError && <p className="rag-voice-error" role="status">{speechError}</p>}
              </form>
              </>
              )}
            </>
          )}
        </section>
      </div>}
    </>
  );
};

export default RagAskPanel;
