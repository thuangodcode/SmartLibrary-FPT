import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, AppState, Image, Linking, Modal, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import type { ScrollViewProps } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import { HubConnection, HubConnectionBuilder, HubConnectionState } from '@microsoft/signalr';
import { apiRequest, getSessionAccessToken } from './api';
import { realtimeLogger, startRealtime } from './realtime';
import { API_BASE_URL } from './config';
import { useSession } from './session';
import { profileSessionPatch, readerVerificationMessage } from './readerVerification';
import { pickupSessionText, dueDeadlineText } from './libraryTime';
import type { Book, Loan, User } from './types';

export type Palette = { bg: string; surface: string; ink: string; muted: string; green: string; orange: string; border: string; soft: string; cover: string; overlay: string };
type Props = { token: string; colors: Palette };
type Remote<T> = { data: T | null; loading: boolean; error: string; reload: () => void };
const err = (e: unknown) => e instanceof Error ? e.message : 'Có lỗi xảy ra. Vui lòng thử lại.';
const fmt = (value?: string | null) => value && !Number.isNaN(new Date(value).getTime()) ? new Date(value).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }) : '—';
const fmtTime = (value?: string | null) => value && !Number.isNaN(new Date(value).getTime()) ? new Date(value).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';
const validImage = (image: ImagePicker.ImagePickerAsset) => {
  if (image.mimeType && !['image/jpeg', 'image/png', 'image/webp'].includes(image.mimeType)) { Alert.alert('Định dạng không hỗ trợ', 'Vui lòng chọn ảnh JPG, PNG hoặc WebP.'); return false; }
  if (image.fileSize && image.fileSize > 5 * 1024 * 1024) { Alert.alert('Ảnh quá lớn', 'Vui lòng chọn ảnh dưới 5 MB.'); return false; }
  return true;
};

function useRemote<T>(path: string | null, token: string): Remote<T> {
  const [data, setData] = useState<T | null>(null); const [loading, setLoading] = useState(true); const [error, setError] = useState(''); const [version, setVersion] = useState(0);
  useEffect(() => { let active = true; if (!path) { setData(null); setLoading(false); setError(''); return () => { active = false; }; } setData(null); setLoading(true); setError(''); apiRequest<T>(path, {}, token).then(r => { if (active) setData(r.data ?? null); }).catch(e => { if (active) setError(err(e)); }).finally(() => { if (active) setLoading(false); }); return () => { active = false; }; }, [path, token, version]);
  const reload = useCallback(() => setVersion(v => v + 1), []);
  return { data, loading, error, reload };
}
function Panel({ colors, children }: { colors: Palette; children: React.ReactNode }) { return <View style={[f.panel, { backgroundColor: colors.surface, borderColor: colors.border }]}>{children}</View>; }
function Copy({ colors, children }: { colors: Palette; children: React.ReactNode }) { return <Text style={[f.copy, { color: colors.muted }]}>{children}</Text>; }
function Heading({ colors, children }: { colors: Palette; children: React.ReactNode }) { return <Text style={[f.heading, { color: colors.ink }]}>{children}</Text>; }
function Action({ title, colors, onPress, disabled, secondary }: { title: string; colors: Palette; onPress: () => void; disabled?: boolean; secondary?: boolean }) { return <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress} style={[f.action, { backgroundColor: secondary ? colors.soft : colors.green, opacity: disabled ? .5 : 1 }]}><Text style={[f.actionText, { color: secondary ? colors.green : colors.bg }]}>{title}</Text></Pressable>; }
function Field({ colors, value, onChangeText, placeholder, multiline, keyboardType, secureTextEntry }: { colors: Palette; value: string; onChangeText: (value: string) => void; placeholder: string; multiline?: boolean; secureTextEntry?: boolean; keyboardType?: 'default' | 'email-address' | 'phone-pad' | 'numeric' }) { return <TextInput placeholder={placeholder} placeholderTextColor={colors.muted} value={value} onChangeText={onChangeText} multiline={multiline} keyboardType={keyboardType} secureTextEntry={secureTextEntry} autoCapitalize={secureTextEntry !== undefined || keyboardType === 'email-address' ? 'none' : undefined} autoCorrect={secureTextEntry !== undefined ? false : undefined} style={[f.field, multiline && f.multiline, { color: colors.ink, backgroundColor: colors.surface, borderColor: colors.border }]} />; }
function State({ loading, error, colors, retry }: { loading: boolean; error: string; colors: Palette; retry: () => void }) { return loading ? <ActivityIndicator color={colors.green} style={{ marginVertical: 28 }} /> : error ? <Panel colors={colors}><Heading colors={colors}>Không tải được dữ liệu</Heading><Copy colors={colors}>{error}</Copy><Action title="Thử lại" colors={colors} secondary onPress={retry} /></Panel> : null; }

type Notice = { id: string; title: string; message: string; isRead: boolean; createdAt: string; href?: string | null };
type Notices = { items: Notice[]; unreadCount: number; totalPages: number };
export function NotificationList({ token, colors, onNavigate, version, onRead }: Props & { onNavigate: (href: string) => void; version: number; onRead: () => void }) {
  const [page, setPage] = useState(1);
  const notices = useRemote<Notices>(`/api/v1/notifications?page=${page}&pageSize=10`, token);
  useEffect(() => { if (version) notices.reload(); }, [version]);
  const mark = async (path: string) => { try { await apiRequest(path, { method: 'POST' }, token); notices.reload(); onRead(); } catch (e) { Alert.alert('Không thể cập nhật', err(e)); } };
  return <><View style={f.row}><Text style={[f.caption, { color: colors.muted }]}>{notices.data?.unreadCount ?? 0} chưa đọc</Text><Pressable onPress={() => void mark('/api/v1/notifications/read-all')}><Text style={[f.link, { color: colors.green }]}>Đánh dấu tất cả đã đọc</Text></Pressable></View><State {...notices} colors={colors} retry={notices.reload} /><ScrollView style={{ maxHeight: 380 }} contentContainerStyle={{ gap: 9, paddingTop: 10 }}>{!notices.loading && !notices.error && !notices.data?.items?.length ? <Copy colors={colors}>Bạn chưa có thông báo nào.</Copy> : notices.data?.items?.map(item => <Pressable key={item.id} onPress={() => { if (!item.isRead) void mark(`/api/v1/notifications/${item.id}/read`); if (item.href) onNavigate(item.href); }} style={[f.notice, { backgroundColor: item.isRead ? colors.surface : colors.soft, borderColor: colors.border }]}><Text style={[f.itemTitle, { color: colors.ink }]}>{item.isRead ? '' : '●  '}{item.title}</Text><Copy colors={colors}>{item.message}</Copy><Text style={[f.caption, { color: colors.muted }]}>{fmt(item.createdAt)}</Text></Pressable>)}</ScrollView>{(notices.data?.totalPages || 0) > 1 ? <View style={[f.row, { marginTop: 12 }]}><Pressable disabled={page <= 1} onPress={() => setPage(value => value - 1)}><Text style={{ color: page <= 1 ? colors.muted : colors.green }}>‹ Trước</Text></Pressable><Text style={{ color: colors.muted }}>Trang {page}/{notices.data?.totalPages}</Text><Pressable disabled={page >= (notices.data?.totalPages || 1)} onPress={() => setPage(value => value + 1)}><Text style={{ color: page >= (notices.data?.totalPages || 1) ? colors.muted : colors.green }}>Sau ›</Text></Pressable></View> : null}</>;
}

type RagSource = { sourceId: string; title: string; sourceType: string };
type Turn = { question: string; answer: string; sources: RagSource[] };
export function AiChat({ token, colors, onBook }: Props & { onBook: (id: string) => void }) {
  const [draft, setDraft] = useState(''); const [turns, setTurns] = useState<Turn[]>([]); const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const questions = useRemote<string[]>('/api/v1/rag/suggested-questions', token);
  const ask = async (input: string) => { const question = input.trim(); if (!question || busy) return; setDraft(''); setBusy(true); setError(''); const context = turns.slice(-3).map(turn => `Bạn đọc: ${turn.question}\nTrợ lý: ${turn.answer}`).join('\n'); try { const result = await apiRequest<{ answer: string; sources?: RagSource[] }>('/api/v1/rag/ask', { method: 'POST', body: JSON.stringify({ question, conversationContext: context || undefined }) }, token, 90_000); if (!result.data?.answer) throw new Error('Chưa nhận được câu trả lời.'); setTurns(current => [...current, { question, answer: result.data!.answer, sources: result.data!.sources || [] }]); } catch (e) { setDraft(question); setError(err(e)); } finally { setBusy(false); } };
  return <View style={{ flex: 1 }}><ScrollView ref={scroll} onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: true })} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 12, paddingVertical: 18 }}><View style={[f.bubble, { backgroundColor: colors.soft }]}><Heading colors={colors}>Chào bạn, mình có thể giúp gì?</Heading><Copy colors={colors}>Hỏi mình về sách, chính sách và thông tin thư viện.</Copy></View>{!turns.length && questions.data?.slice(0, 3).map(q => <Pressable key={q} onPress={() => void ask(q)} style={[f.suggestion, { borderColor: colors.border }]}><Text style={{ color: colors.green, fontSize: 13 }}>{q}</Text></Pressable>)}{turns.map((turn, index) => <React.Fragment key={`${index}-${turn.question}`}><View style={[f.bubble, f.bubbleMine, { backgroundColor: colors.green }]}><Text style={{ color: colors.bg, lineHeight: 21 }}>{turn.question}</Text></View><View style={[f.bubble, { backgroundColor: colors.soft }]}><Text selectable style={{ color: colors.ink, lineHeight: 22 }}>{turn.answer}</Text>{turn.sources.length ? <View style={{ marginTop: 8, gap: 7 }}><Text style={[f.caption, { color: colors.muted }]}>Nguồn tham khảo</Text>{turn.sources.map(source => source.sourceType === 'book' ? <Pressable key={source.sourceId} onPress={() => onBook(source.sourceId)}><Text style={[f.link, { color: colors.green }]}>{source.title} ›</Text></Pressable> : <Text key={source.sourceId} style={[f.caption, { color: colors.muted }]}>{source.title}</Text>)}</View> : null}</View></React.Fragment>)}{busy ? <ActivityIndicator color={colors.green} /> : null}{error ? <Text style={f.error}>{error}</Text> : null}</ScrollView><View style={f.composer}><View style={{ flex: 1 }}><Field colors={colors} value={draft} onChangeText={setDraft} placeholder="Nhập câu hỏi của bạn…" multiline /></View><Pressable accessibilityRole="button" accessibilityLabel="Gửi câu hỏi" disabled={busy || !draft.trim()} onPress={() => void ask(draft)} style={[f.send, { backgroundColor: colors.green, opacity: busy || !draft.trim() ? .5 : 1 }]}><Text style={{ color: colors.bg, fontWeight: '700' }}>Gửi</Text></Pressable></View></View>;
}

type Article = { id: string; title: string; category: string; summary: string; content: string; imageUrl?: string | null; authorName?: string; createdAt: string; isPinned?: boolean };
type Comment = { id: string; authorId: string; authorName?: string; parentCommentId?: string | null; content?: string; createdAt: string; isDeleted?: boolean };
export function News({ token, colors }: Props) {
  const articles = useRemote<Article[]>('/api/v1/news', token); const [query, setQuery] = useState(''); const [filter, setFilter] = useState('Tất cả'); const [article, setArticle] = useState<Article | null>(null); const [draft, setDraft] = useState(''); const [busy, setBusy] = useState(false); const [replyTo, setReplyTo] = useState<Comment | null>(null); const [editing, setEditing] = useState<Comment | null>(null); const { user } = useSession(); const comments = useRemote<Comment[]>(article ? `/api/v1/news/${article.id}/comments` : null, token);
  const send = async () => { if (!article || !draft.trim()) return; setBusy(true); try { await apiRequest(`/api/v1/news/${article.id}/comments${editing ? `/${editing.id}` : ''}`, { method: editing ? 'PUT' : 'POST', body: JSON.stringify({ content: draft.trim(), parentCommentId: replyTo?.id || null }) }, token); setDraft(''); setReplyTo(null); setEditing(null); comments.reload(); } catch (e) { Alert.alert('Không gửi được bình luận', err(e)); } finally { setBusy(false); } };
  const remove = (comment: Comment) => { if (!article) return; Alert.alert('Xóa bình luận?', 'Bình luận này sẽ bị xóa.', [{ text: 'Hủy', style: 'cancel' }, { text: 'Xóa', style: 'destructive', onPress: () => { void apiRequest(`/api/v1/news/${article.id}/comments/${comment.id}`, { method: 'DELETE' }, token).then(() => comments.reload()).catch(e => Alert.alert('Không xóa được bình luận', err(e))); } }]); };
  const list = (articles.data || []).filter(item => (filter === 'Tất cả' || item.category === filter) && `${item.title} ${item.summary}`.toLocaleLowerCase().includes(query.toLocaleLowerCase()));
  if (article) return <View style={{ gap: 14 }}><Pressable onPress={() => { setArticle(null); setReplyTo(null); setEditing(null); setDraft(''); }}><Text style={[f.link, { color: colors.green }]}>‹ Danh sách tin</Text></Pressable>{article.imageUrl ? <Image source={{ uri: article.imageUrl }} style={f.newsImage} /> : null}<Text style={[f.caption, { color: colors.green }]}>{article.category} · {fmt(article.createdAt)}</Text><Text style={[f.articleTitle, { color: colors.ink }]}>{article.title}</Text><Copy colors={colors}>{article.authorName || 'Thư viện SmartLibrary'}</Copy><Text selectable style={[f.paragraph, { color: colors.ink }]}>{article.content || article.summary}</Text><Heading colors={colors}>Bình luận</Heading><State {...comments} colors={colors} retry={comments.reload} />{comments.data?.map(comment => <View key={comment.id} style={comment.parentCommentId ? { marginLeft: 18 } : undefined}><Panel colors={colors}><Text style={[f.itemTitle, { color: colors.ink }]}>{comment.authorName || 'Bạn đọc'}{comment.parentCommentId ? ' · phản hồi' : ''}</Text><Copy colors={colors}>{comment.isDeleted ? 'Bình luận đã bị xóa.' : comment.content || ''}</Copy><Text style={[f.caption, { color: colors.muted }]}>{fmt(comment.createdAt)}</Text>{!comment.isDeleted ? <View style={[f.row, { justifyContent: 'flex-start', marginTop: 8, gap: 20 }]}><Pressable onPress={() => { setEditing(null); setReplyTo(comment); setDraft(''); }}><Text style={[f.link, { color: colors.green }]}>Phản hồi</Text></Pressable>{comment.authorId === user?.id ? <><Pressable onPress={() => { setReplyTo(null); setEditing(comment); setDraft(comment.content || ''); }}><Text style={[f.link, { color: colors.green }]}>Sửa</Text></Pressable><Pressable onPress={() => remove(comment)}><Text style={f.error}>Xóa</Text></Pressable></> : null}</View> : null}</Panel></View>)}{replyTo || editing ? <View style={f.row}><Text style={{ color: colors.muted }}>{editing ? 'Đang sửa bình luận' : `Phản hồi ${replyTo?.authorName || 'bạn đọc'}`}</Text><Pressable onPress={() => { setReplyTo(null); setEditing(null); setDraft(''); }}><Text style={[f.link, { color: colors.green }]}>Hủy</Text></Pressable></View> : null}<Field colors={colors} value={draft} onChangeText={setDraft} placeholder="Viết bình luận…" multiline /><Action title={busy ? 'Đang gửi…' : editing ? 'Lưu bình luận' : 'Gửi bình luận'} colors={colors} disabled={busy || !draft.trim()} onPress={() => void send()} /></View>;
  return <View style={{ gap: 14 }}><Field colors={colors} value={query} onChangeText={setQuery} placeholder="Tìm tin tức, thông báo…" /><ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>{['Tất cả', 'Thông báo', 'Sách mới', 'Sự kiện', 'Tính năng mới', 'Hướng dẫn'].map(item => <Pressable key={item} onPress={() => setFilter(item)} style={[f.tag, { backgroundColor: filter === item ? colors.green : colors.surface, borderColor: colors.border }]}><Text style={{ color: filter === item ? colors.bg : colors.ink, fontSize: 13 }}>{item}</Text></Pressable>)}</ScrollView><State {...articles} colors={colors} retry={articles.reload} />{!articles.loading && !articles.error && !list.length ? <Copy colors={colors}>Chưa có tin phù hợp.</Copy> : null}{list.map(item => <Pressable key={item.id} onPress={() => setArticle(item)}><Panel colors={colors}>{item.imageUrl ? <Image source={{ uri: item.imageUrl }} style={f.newsImage} /> : null}<Text style={[f.caption, { color: colors.green }]}>{item.isPinned ? 'Tin ghim · ' : ''}{item.category} · {fmt(item.createdAt)}</Text><Text style={[f.itemTitle, { color: colors.ink, fontSize: 17, marginTop: 6 }]}>{item.title}</Text><Copy colors={colors}>{item.summary}</Copy></Panel></Pressable>)}</View>;
}

type Policy = { code: string; name: string; description?: string; policyType?: string; parameters?: { key: string; value: string; label?: string }[] };
export function Policies({ token, colors }: Props) {
  const data = useRemote<Policy[]>('/api/v1/rag/reader-policies', token);
  const getPolicyValue = (types: string[], keys: string[]) => data.data
    ?.filter(policy => types.includes(policy.policyType || ''))
    .flatMap(policy => policy.parameters || [])
    .find(parameter => keys.includes(parameter.key))?.value ?? null;
  const studentLimit = getPolicyValue(['BorrowLimit', 'QuotaInfo'], ['max_books_student', 'max_books']);
  const lecturerLimit = getPolicyValue(['BorrowLimit', 'QuotaInfo'], ['max_books_lecturer', 'max_books']);
  const renewalCount = getPolicyValue(['Renewal', 'RenewalInfo'], ['max_renewals']);
  const renewalDays = getPolicyValue(['Renewal', 'RenewalInfo'], ['renewal_days', 'renewal_days_vi', 'renewal_days_foreign', 'renewal_days_en']);
  const overdueFee = getPolicyValue(['FineFee'], ['overdue_fee_per_day']);
  const damageFee = getPolicyValue(['FineFee'], ['damage_fee', 'damaged_book_fee']);
  const lostFee = getPolicyValue(['FineFee'], ['lost_book_fee', 'lost_fee']);
  const faqs = [
    ['Tôi được mượn tối đa bao nhiêu cuốn?', studentLimit && lecturerLimit ? `Học sinh, sinh viên tối đa ${studentLimit} cuốn; cán bộ, giảng viên tối đa ${lecturerLimit} cuốn cùng lúc.` : studentLimit || lecturerLimit ? `Hạn mức đang áp dụng: ${studentLimit ? `học sinh, sinh viên ${studentLimit} cuốn` : ''}${studentLimit && lecturerLimit ? '; ' : ''}${lecturerLimit ? `cán bộ, giảng viên ${lecturerLimit} cuốn` : ''} cùng lúc.` : 'Chính sách hiện chưa ghi hạn mức bằng con số. Xem mục Hạn mức mượn phía trên hoặc hỏi Thủ thư.' ],
    ['Làm thế nào để gia hạn?', renewalCount || renewalDays ? `Vào mục Mượn trả và chọn Gia hạn trên phiếu đủ điều kiện. Chính sách hiện tại cho phép ${renewalCount ? `tối đa ${renewalCount} lần` : ''}${renewalCount && renewalDays ? ', ' : ''}${renewalDays ? `${renewalDays} ngày mỗi lần` : ''}.` : 'Vào mục Mượn trả và chọn Gia hạn trên phiếu đủ điều kiện. Số lượt và thời gian áp dụng được ghi trong mục Gia hạn phía trên.' ],
    ['Phí phạt quá hạn được tính ra sao?', overdueFee || damageFee || lostFee ? `${overdueFee ? `Trả muộn: ${overdueFee} đồng/ngày. ` : ''}${damageFee ? `Hư hỏng nhẹ: ${damageFee} đồng/cuốn. ` : ''}${lostFee ? `Mất sách hoặc hư hỏng nặng: ${lostFee} đồng/cuốn.` : ''}` : 'Mức phí áp dụng được ghi trong mục Phí phạt phía trên; khoản đã phát sinh hiển thị thành tiền trên phiếu phạt.' ],
    ['AI gợi ý sách hoạt động thế nào?', 'Hệ thống sử dụng thông tin học tập, lịch sử mượn và nhu cầu đọc để gợi ý tài liệu phù hợp.'],
  ];
  return <View style={{ gap: 10 }}><Copy colors={colors}>Chính sách thư viện đang áp dụng cho bạn đọc.</Copy><State {...data} colors={colors} retry={data.reload} />{data.data?.length ? data.data.map(item => <Panel key={item.code} colors={colors}><Heading colors={colors}>{item.name}</Heading>{item.description ? <Copy colors={colors}>{item.description}</Copy> : null}{item.parameters?.map(parameter => <Text key={parameter.key} style={[f.copy, { color: colors.ink }]}>{parameter.label || parameter.key}: {parameter.value}</Text>)}</Panel>) : !data.loading && !data.error ? <Copy colors={colors}>Chưa có chính sách được công bố.</Copy> : null}<Text style={[f.heading, { color: colors.ink, marginTop: 12 }]}>Câu hỏi thường gặp</Text>{faqs.map(([question, answer]) => <Panel key={question} colors={colors}><Heading colors={colors}>{question}</Heading><Copy colors={colors}>{answer}</Copy></Panel>)}</View>;
}

type ChatMessage = { id: string; senderId: string; senderName: string; senderRole: string; message: string; createdAt: string };
export function SupportChat({ token, colors }: Props) {
  const messages = useRemote<ChatMessage[]>('/api/v1/support/chat/messages', token); const [live, setLive] = useState<ChatMessage[]>([]); const [draft, setDraft] = useState(''); const [connection, setConnection] = useState<HubConnection | null>(null); const [state, setState] = useState('Đang kết nối…'); const [sending, setSending] = useState(false); const [connectVersion, setConnectVersion] = useState(0);
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null);
  useEffect(() => { let active = true; const hub = new HubConnectionBuilder().withUrl(`${API_BASE_URL}/hubs/support-chat`, { accessTokenFactory: () => getSessionAccessToken() }).withAutomaticReconnect().configureLogging(realtimeLogger).build(); hub.on('ReceiveChatMessage', (message: ChatMessage) => { if (active) { setLive(old => old.some(item => item.id === message.id) ? old : [...old, message]); if (message.senderRole !== 'Reader') void apiRequest('/api/v1/support/chat/read', { method: 'POST' }, token).catch(() => {}); } }); hub.onreconnecting(() => { if (active) setState('Đang kết nối lại…'); }); hub.onreconnected(() => { if (active) { setState('Đã kết nối'); messages.reload(); } }); hub.onclose(() => { if (active) setState('Chưa kết nối'); }); const stop = startRealtime(hub, () => { if (!active) return; setConnection(hub); setState('Đã kết nối'); messages.reload(); void apiRequest('/api/v1/support/chat/read', { method: 'POST' }, token).catch(() => {}); }, () => { if (active) setState('Chưa kết nối'); }); return () => { active = false; setConnection(null); stop(); }; }, [token, connectVersion]);
  const send = async () => { if (!connection || connection.state !== HubConnectionState.Connected || !draft.trim() || sending) return; setSending(true); try { await connection.invoke('SendMessage', draft.trim()); setDraft(''); } catch (e) { Alert.alert('Không gửi được tin nhắn', err(e)); } finally { setSending(false); } };
  const combined = [...new Map([...(messages.data || []), ...live].map(item => [item.id, item])).values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  return <View style={{ flex: 1 }}><View style={f.row}><Text style={[f.caption, { color: colors.muted }]}>{state}</Text>{state === 'Chưa kết nối' ? <Pressable onPress={() => setConnectVersion(v => v + 1)}><Text style={[f.link, { color: colors.green }]}>Kết nối lại</Text></Pressable> : null}</View><ScrollView ref={scroll} onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: true })} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 12, paddingVertical: 14 }}><State {...messages} colors={colors} retry={messages.reload} />{combined.length ? combined.map(item => <View key={item.id} style={[f.bubble, item.senderRole === 'Reader' && f.bubbleMine, { backgroundColor: item.senderRole === 'Reader' ? colors.green : colors.soft }]}><Text style={{ color: item.senderRole === 'Reader' ? colors.bg : colors.ink, lineHeight: 21 }}>{item.message}</Text><Text style={[f.caption, { color: item.senderRole === 'Reader' ? colors.bg : colors.muted }]}>{item.senderName} · {fmt(item.createdAt)}</Text></View>) : !messages.loading && !messages.error ? <Copy colors={colors}>Chưa có tin nhắn. Hãy gửi câu hỏi đến thủ thư.</Copy> : null}</ScrollView><View style={f.composer}><View style={{ flex: 1 }}><Field colors={colors} value={draft} onChangeText={setDraft} placeholder="Nhập tin nhắn…" multiline /></View><Pressable accessibilityRole="button" accessibilityLabel="Gửi tin nhắn" disabled={sending || !draft.trim() || state !== 'Đã kết nối'} onPress={() => void send()} style={[f.send, { backgroundColor: colors.green, opacity: sending || !draft.trim() || state !== 'Đã kết nối' ? .5 : 1 }]}><Text style={{ color: colors.bg, fontWeight: '700' }}>Gửi</Text></Pressable></View></View>;
}

type RequestType = { id: string; name: string };
type ComplaintReply = { id: string; senderName: string; message: string; createdAt: string };
type Complaint = { id: string; requestType: string; content: string; status: string; createdAt: string; replies: ComplaintReply[] };
export function SupportRequests({ token, colors }: Props) {
  const types = useRemote<RequestType[]>('/api/v1/support/request-types', token); const complaints = useRemote<Complaint[]>('/api/v1/support/complaints/mine', token); const [typeId, setTypeId] = useState(''); const [text, setText] = useState(''); const [attachment, setAttachment] = useState<ImagePicker.ImagePickerAsset | null>(null); const [busy, setBusy] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [replyId, setReplyId] = useState<string | null>(null);
  const reply = async (item: Complaint) => {
    const message = drafts[item.id]?.trim(); if (!message || replyId) return;
    setReplyId(item.id);
    try {
      await apiRequest(`/api/v1/support/complaints/${item.id}/replies`, { method: 'POST', body: JSON.stringify({ message }) }, token);
      setDrafts(current => ({ ...current, [item.id]: '' })); complaints.reload();
      Alert.alert('Đã gửi thông tin bổ sung', 'Thủ thư sẽ tiếp tục xử lý đơn hỗ trợ của bạn.');
    } catch (error) { Alert.alert('Không gửi được phản hồi', err(error)); } finally { setReplyId(null); }
  };
  const send = async () => { if (!typeId || !text.trim() || busy) return; setBusy(true); try { const form = new FormData(); form.append('RequestTypeId', typeId); form.append('Content', text.trim()); if (attachment) form.append('Attachment', { uri: attachment.uri, name: attachment.fileName || 'attachment.jpg', type: attachment.mimeType || 'image/jpeg' } as unknown as Blob); await apiRequest('/api/v1/support/complaints', { method: 'POST', body: form }, token, 60_000); setText(''); setAttachment(null); complaints.reload(); Alert.alert('Đã gửi đơn', 'Thủ thư sẽ tiếp nhận yêu cầu của bạn.'); } catch (e) { Alert.alert('Không gửi được đơn', err(e)); } finally { setBusy(false); } };
  const pick = async () => { try { const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: .8 }); if (!result.canceled && validImage(result.assets[0])) setAttachment(result.assets[0]); } catch (e) { Alert.alert('Không mở được thư viện ảnh', err(e)); } };
  return <View style={{ gap: 12 }}><Heading colors={colors}>Tạo đơn hỗ trợ</Heading><State {...types} colors={colors} retry={types.reload} /><ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>{types.data?.map(item => <Pressable key={item.id} onPress={() => setTypeId(item.id)} style={[f.tag, { backgroundColor: typeId === item.id ? colors.green : colors.surface, borderColor: colors.border }]}><Text style={{ color: typeId === item.id ? colors.bg : colors.ink }}>{item.name}</Text></Pressable>)}</ScrollView><Field colors={colors} value={text} onChangeText={setText} placeholder="Nội dung cần hỗ trợ" multiline /><Pressable onPress={() => void pick()}><Text style={[f.link, { color: colors.green }]}>{attachment ? `Ảnh: ${attachment.fileName || 'Đã chọn'} (chạm để đổi)` : 'Đính kèm ảnh (không bắt buộc)'}</Text></Pressable>{attachment ? <Pressable onPress={() => setAttachment(null)}><Text style={[f.link, { color: colors.orange }]}>Bỏ ảnh</Text></Pressable> : null}<Action title={busy ? 'Đang gửi…' : 'Gửi đơn'} colors={colors} disabled={busy || !typeId || !text.trim()} onPress={() => void send()} /><Heading colors={colors}>Đơn của tôi</Heading><Action title="Làm mới đơn hỗ trợ" colors={colors} secondary disabled={complaints.loading} onPress={complaints.reload} /><State {...complaints} colors={colors} retry={complaints.reload} />{complaints.data?.length ? complaints.data.map(item => <Panel key={item.id} colors={colors}><Text style={[f.itemTitle, { color: colors.ink }]}>{item.requestType} · {item.status === 'Pending' ? 'Chờ tiếp nhận' : item.status === 'InProgress' ? 'Đang xử lý' : item.status === 'Resolved' ? 'Đã hoàn tất' : item.status === 'AwaitingReader' ? 'Chờ bạn bổ sung thông tin' : item.status}</Text><Copy colors={colors}>{item.content}</Copy><Text style={[f.caption, { color: colors.muted }]}>{fmt(item.createdAt)}</Text>{item.replies?.map(r => <View key={r.id} style={[f.reply, { borderColor: colors.border }]}><Text style={[f.itemTitle, { color: colors.ink }]}>{r.senderName}</Text><Copy colors={colors}>{r.message}</Copy></View>)}{item.status === 'AwaitingReader' ? <><Field colors={colors} value={drafts[item.id] || ''} onChangeText={value => setDrafts(current => ({ ...current, [item.id]: value.slice(0, 3000) }))} placeholder="Thông tin bổ sung cho thủ thư" multiline /><Action title={replyId === item.id ? 'Đang gửi…' : 'Gửi thông tin bổ sung'} colors={colors} disabled={!!replyId || !drafts[item.id]?.trim()} onPress={() => void reply(item)} /></> : null}</Panel>) : !complaints.loading && !complaints.error ? <Copy colors={colors}>Bạn chưa gửi đơn nào.</Copy> : null}</View>;
}

function PasswordChange({ token, colors }: Props) {
  const [editing, setEditing] = useState(false);
  const [currentPassword, setCurrent] = useState('');
  const [newPassword, setNext] = useState('');
  const [confirmPassword, setConfirm] = useState('');
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const close = () => { setCurrent(''); setNext(''); setConfirm(''); setVisible(false); setEditing(false); };
  const save = async () => {
    if (busy) return;
    if (newPassword !== confirmPassword) { Alert.alert('Không thể đổi mật khẩu', 'Mật khẩu mới và xác nhận chưa khớp.'); return; }
    setBusy(true);
    try {
      await apiRequest('/api/v1/auth/change-password', { method: 'POST', body: JSON.stringify({ currentPassword, newPassword }) }, token);
      close(); Alert.alert('Đổi mật khẩu thành công');
    } catch (error) { Alert.alert('Không thể đổi mật khẩu', err(error)); }
    finally { setBusy(false); }
  };
  return <Panel colors={colors}><Heading colors={colors}>Bảo mật tài khoản</Heading>{editing ? <>
    <Text style={[f.label, { color: colors.ink }]}>Mật khẩu hiện tại</Text><Field colors={colors} value={currentPassword} onChangeText={setCurrent} placeholder="Mật khẩu hiện tại" secureTextEntry={!visible} />
    <Text style={[f.label, { color: colors.ink }]}>Mật khẩu mới</Text><Field colors={colors} value={newPassword} onChangeText={setNext} placeholder="Mật khẩu mới" secureTextEntry={!visible} />
    <Text style={[f.label, { color: colors.ink }]}>Xác nhận mật khẩu mới</Text><Field colors={colors} value={confirmPassword} onChangeText={setConfirm} placeholder="Nhập lại mật khẩu mới" secureTextEntry={!visible} />
    <Action title={visible ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'} colors={colors} secondary onPress={() => setVisible(value => !value)} />
    <Action title={busy ? 'Đang lưu…' : 'Lưu mật khẩu'} colors={colors} disabled={busy || !currentPassword || !newPassword || !confirmPassword} onPress={() => void save()} />
    <Action title="Hủy" colors={colors} secondary disabled={busy} onPress={close} />
  </> : <Action title="Đổi mật khẩu" colors={colors} secondary onPress={() => setEditing(true)} />}</Panel>;
}

function ProfileEmailVerification({ token, colors, onVerified }: Props & { onVerified: () => void }) {
  const { updateUser } = useSession();
  const [email, setEmail] = useState(''); const [otp, setOtp] = useState('');
  const [sent, setSent] = useState(false); const [busy, setBusy] = useState(false);
  const send = async () => {
    setBusy(true);
    try {
      await apiRequest('/api/v1/profile/email-verification/send', { method: 'POST', body: JSON.stringify({ email: email.trim() }) }, token);
      setSent(true); Alert.alert('Đã gửi mã xác minh', 'Kiểm tra hộp thư cá nhân và thư mục thư rác.');
    } catch (error) { Alert.alert('Không gửi được mã', err(error)); }
    finally { setBusy(false); }
  };
  const verify = async () => {
    setBusy(true);
    try {
      const result = await apiRequest<ProfileData>('/api/v1/profile/email-verification/verify', { method: 'POST', body: JSON.stringify({ email: email.trim(), otp: otp.trim() }) }, token);
      if (!result.data) throw new Error('Không nhận được hồ sơ mới.');
      await updateUser({ email: result.data.email, isVerified: result.data.isVerified }, result.data.id);
      onVerified(); Alert.alert('Đã xác minh và cập nhật email cá nhân');
    } catch (error) { Alert.alert('Không xác minh được email', err(error)); }
    finally { setBusy(false); }
  };
  return <Panel colors={colors}><Heading colors={colors}>Xác minh email cá nhân</Heading><Copy colors={colors}>Tài khoản được thư viện cấp đang dùng email nội bộ. Xác minh email cá nhân để cập nhật địa chỉ liên hệ của bạn.</Copy>
    <Field colors={colors} value={email} onChangeText={value => { setEmail(value); setSent(false); setOtp(''); }} placeholder="Email cá nhân" keyboardType="email-address" />
    <Action title={busy ? 'Đang xử lý…' : sent ? 'Gửi lại mã' : 'Gửi mã xác minh'} colors={colors} disabled={busy || !email.trim()} onPress={() => void send()} />
    {sent ? <><Field colors={colors} value={otp} onChangeText={value => setOtp(value.replace(/\D/g, '').slice(0, 6))} placeholder="Mã xác minh 6 chữ số" keyboardType="numeric" /><Action title="Xác minh email" colors={colors} disabled={busy || otp.length !== 6} onPress={() => void verify()} /></> : null}
  </Panel>;
}

type ProfileData = { id: string; email: string; fullName: string; avatarUrl: string | null; phone: string | null; studentId: string | null; teacherId: string | null; employeeId: string | null; address: string | null; dateOfBirth: string | null; frontDocUrl?: string | null; backDocUrl?: string | null; selfieDocUrl?: string | null; documentType?: string | null; isVerified?: boolean; accountStatus?: string | null; registrationStatus?: string | null };
export function Profile({ token, colors, user }: Props & { user: User }) {
  const profile = useRemote<ProfileData>('/api/v1/profile', token);
  const { updateUser } = useSession();
  const verification = useRemote<{ status: string; registration?: { status: string; rejectReason?: string | null; note?: string | null } | null }>(user.role === 'Reader' ? '/api/v1/me/verification' : null, token);
  const reloadProfile = () => { profile.reload(); verification.reload(); };
  useEffect(() => {
    const p = profile.data;
    if (p) void updateUser(profileSessionPatch(p), p.id).catch(() => {});
  }, [profile.data, updateUser]);
  const [editing, setEditing] = useState(false);
  const [showDocs, setShowDocs] = useState(false);
  const [preview, setPreview] = useState<{ uri: string; label: string } | null>(null);
  const [name, setName] = useState(''); const [phone, setPhone] = useState('');
  const [address, setAddress] = useState(''); const [birth, setBirth] = useState('');
  const [avatar, setAvatar] = useState<ImagePicker.ImagePickerAsset | null>(null);
  const [documents, setDocuments] = useState<Record<string, ImagePicker.ImagePickerAsset>>({});
  const [clearAvatar, setClearAvatar] = useState(false); const [busy, setBusy] = useState(false);
  const begin = () => { setName(profile.data?.fullName || user.fullName); setPhone(profile.data?.phone || ''); setAddress(profile.data?.address || ''); setBirth(profile.data?.dateOfBirth?.slice(0, 10) || ''); setEditing(true); setShowDocs(true); };
  const cancel = () => { setAvatar(null); setDocuments({}); setClearAvatar(false); setEditing(false); };
  const save = async () => {
    if (!name.trim() || busy) return;
    setBusy(true);
    try {
      const form = new FormData(); form.append('FullName', name.trim()); form.append('Phone', phone.trim()); form.append('Address', address.trim()); form.append('DateOfBirth', birth); form.append('ClearAvatar', String(clearAvatar));
      const hasAllDocuments = (documents.FrontDoc || profile.data?.frontDocUrl) && (documents.BackDoc || profile.data?.backDocUrl) && (documents.SelfieDoc || profile.data?.selfieDocUrl);
      const submitForReview = verificationMessage.canSubmit && !!hasAllDocuments;
      if (submitForReview) form.append('SubmitForReview', 'true');
      if (avatar) form.append('Avatar', { uri: avatar.uri, name: avatar.fileName || 'avatar.jpg', type: avatar.mimeType || 'image/jpeg' } as unknown as Blob);
      Object.entries(documents).forEach(([key, image]) => form.append(key, { uri: image.uri, name: image.fileName || `${key}.jpg`, type: image.mimeType || 'image/jpeg' } as unknown as Blob));
      const result = await apiRequest<ProfileData>('/api/v1/profile', { method: 'PUT', body: form }, token, 60_000);
      if (result.data) await updateUser(profileSessionPatch(result.data), result.data.id);
      const sentDocuments = submitForReview || Object.keys(documents).length > 0;
      cancel(); profile.reload(); verification.reload();
      Alert.alert(sentDocuments ? 'Đã gửi hồ sơ' : 'Đã cập nhật hồ sơ', sentDocuments ? 'Tài khoản sẽ được kích hoạt sau khi thủ thư kiểm tra và phê duyệt.' : undefined);
    } catch (e) { Alert.alert('Không cập nhật được hồ sơ', err(e)); } finally { setBusy(false); }
  };
  const pick = async (key = 'Avatar') => {
    try {
      const selected = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: .8 });
      if (!selected.canceled) { const image = selected.assets[0]; if (!validImage(image)) return; if (key === 'Avatar') { setAvatar(image); setClearAvatar(false); } else setDocuments(old => ({ ...old, [key]: image })); }
    } catch (e) { Alert.alert('Không mở được thư viện ảnh', err(e)); }
  };
  const p = profile.data;
  const verificationMessage = readerVerificationMessage(p || {}, user);
  const reviewNote = verification.data?.registration?.rejectReason || verification.data?.registration?.note;
  const docItems = p ? [
    { key: 'FrontDoc', label: 'Mặt trước giấy tờ', uri: documents.FrontDoc?.uri || p.frontDocUrl },
    { key: 'BackDoc', label: 'Mặt sau giấy tờ', uri: documents.BackDoc?.uri || p.backDocUrl },
    { key: 'SelfieDoc', label: 'Ảnh chân dung', uri: documents.SelfieDoc?.uri || p.selfieDocUrl },
  ] : [];
  return <View style={{ gap: 12 }}>
    <State {...profile} colors={colors} retry={profile.reload} />
    {p ? <>
      {user.status === 'Active' && p.email.toLowerCase().endsWith('@smartlibrary.local') ? <ProfileEmailVerification token={token} colors={colors} onVerified={profile.reload} /> : null}
      {user.role === 'Reader' ? <Panel colors={colors}>
        <Heading colors={colors}>{verificationMessage.title}</Heading>
        <Copy colors={colors}>{verificationMessage.body}</Copy>
        {verification.error ? <Copy colors={colors}>Không tải được ghi chú xét duyệt: {verification.error}</Copy> : reviewNote && ['Rejected', 'NeedMoreInfo'].includes(p.registrationStatus || '') ? <Copy colors={colors}>Ghi chú của thủ thư: {reviewNote}</Copy> : null}
        {verificationMessage.canSubmit && !editing ? <Action title="Bổ sung hồ sơ xác thực" colors={colors} onPress={begin} /> : null}
        <Action title="Kiểm tra lại trạng thái" colors={colors} secondary disabled={profile.loading || verification.loading} onPress={reloadProfile} />
      </Panel> : null}
      <Panel colors={colors}><View style={{ alignItems: 'center', gap: 8 }}>
        {!clearAvatar && (avatar?.uri || p.avatarUrl) ? <Image source={{ uri: avatar?.uri || p.avatarUrl || '' }} style={f.avatar} /> : <View style={[f.avatar, { backgroundColor: colors.soft, justifyContent: 'center', alignItems: 'center' }]}><Text style={{ color: colors.green, fontSize: 24, fontWeight: '700' }}>{p.fullName.split(' ').slice(-1)[0]?.charAt(0)}</Text></View>}
        <Text style={[f.itemTitle, { color: colors.ink, fontSize: 18 }]}>{p.fullName}</Text><Copy colors={colors}>{p.email}</Copy>
        {editing ? <Pressable onPress={() => void pick('Avatar')}><Text style={[f.link, { color: colors.green }]}>Đổi ảnh đại diện</Text></Pressable> : null}
        {editing && (avatar || p.avatarUrl) && !clearAvatar ? <Pressable onPress={() => { setAvatar(null); setClearAvatar(true); }}><Text style={[f.link, { color: colors.orange }]}>Xóa ảnh đại diện</Text></Pressable> : null}
      </View></Panel>
      <Panel colors={colors}><Heading colors={colors}>Thông tin cá nhân</Heading><Copy colors={colors}>Thông tin này được dùng trong tài khoản SmartLibrary của bạn.</Copy>
        {editing ? <>
          <Text style={[f.label, { color: colors.ink }]}>Họ và tên</Text><Field colors={colors} value={name} onChangeText={setName} placeholder="Họ và tên" />
          <Text style={[f.label, { color: colors.ink }]}>Email</Text><Copy colors={colors}>{p.email}</Copy>
          <Text style={[f.label, { color: colors.ink }]}>Số điện thoại</Text><Field colors={colors} value={phone} onChangeText={setPhone} placeholder="Số điện thoại" keyboardType="phone-pad" />
          <Text style={[f.label, { color: colors.ink }]}>Ngày sinh (YYYY-MM-DD)</Text><Field colors={colors} value={birth} onChangeText={setBirth} placeholder="YYYY-MM-DD" />
          <Text style={[f.label, { color: colors.ink }]}>Địa chỉ</Text><Field colors={colors} value={address} onChangeText={setAddress} placeholder="Địa chỉ" multiline />
        </> : ([['Họ và tên', p.fullName], ['Email', p.email], ['Số điện thoại', p.phone], ['Ngày sinh', p.dateOfBirth ? fmt(p.dateOfBirth) : null], ['Địa chỉ', p.address]] as const).map(([label, value]) => <View key={label} style={f.profileRow}><Text style={{ color: colors.muted }}>{label}</Text><Text style={{ color: colors.ink, flex: 1, textAlign: 'right' }}>{value || 'Chưa cập nhật'}</Text></View>)}
      </Panel>
      <Panel colors={colors}><Heading colors={colors}>Thông tin tài khoản</Heading>{([['Vai trò', 'Bạn đọc'], ['Mã độc giả', p.studentId], ['Mã giảng viên', p.teacherId], ['Mã nhân viên', p.employeeId]] as const).filter(([, value]) => value).map(([label, value]) => <View key={label} style={f.profileRow}><Text style={{ color: colors.muted }}>{label}</Text><Text style={{ color: colors.ink }}>{value}</Text></View>)}</Panel>
      <Panel colors={colors}><Heading colors={colors}>Giấy tờ xác minh danh tính</Heading><Copy colors={colors}>Ảnh giấy tờ tùy thân và chân dung phục vụ công tác mượn trả tài liệu thư viện.</Copy>
        <Action title={showDocs ? 'Ẩn giấy tờ' : 'Xem giấy tờ tùy thân'} colors={colors} secondary onPress={() => setShowDocs(!showDocs)} />
        {!editing ? <Action title="Chỉnh sửa ảnh giấy tờ" colors={colors} secondary onPress={begin} /> : null}
        {showDocs ? docItems.map(item => <View key={item.key} style={{ marginTop: 16, gap: 8 }}>
          <Text style={[f.label, { color: colors.ink }]}>{item.label}</Text>
          {item.uri ? <Pressable accessibilityRole="button" accessibilityLabel={`Phóng to ${item.label}`} onPress={() => setPreview({ uri: item.uri!, label: item.label })}><Image source={{ uri: item.uri }} resizeMode="contain" style={{ width: '100%', height: 175, borderRadius: 10, backgroundColor: colors.soft }} /><Text style={[f.caption, { color: colors.green, marginTop: 5 }]}>Chạm để phóng to</Text></Pressable> : <View style={{ height: 100, borderRadius: 10, backgroundColor: colors.soft, alignItems: 'center', justifyContent: 'center' }}><Copy colors={colors}>Không có ảnh</Copy></View>}
          {editing ? <><Pressable onPress={() => void pick(item.key)}><Text style={[f.link, { color: colors.green, paddingVertical: 7 }]}>{item.uri ? 'Thay ảnh' : 'Tải ảnh lên'}</Text></Pressable>{documents[item.key] ? <Pressable onPress={() => setDocuments(old => { const next = { ...old }; delete next[item.key]; return next; })}><Text style={[f.link, { color: colors.orange }]}>Hủy chọn ảnh mới</Text></Pressable> : null}</> : null}
        </View>) : null}
      </Panel>
      {editing ? <><Action title={busy ? 'Đang lưu…' : verificationMessage.canSubmit ? 'Lưu và gửi hồ sơ xét duyệt' : 'Lưu thay đổi'} colors={colors} disabled={busy || !name.trim()} onPress={() => void save()} /><Action title="Hủy" colors={colors} secondary disabled={busy} onPress={cancel} /></> : <Action title="Chỉnh sửa hồ sơ" colors={colors} onPress={begin} />}
      {user.status === 'Active' ? <PasswordChange token={token} colors={colors} /> : null}
      <Modal visible={!!preview} animationType="fade" onRequestClose={() => setPreview(null)}>
        <SafeAreaView style={{ flex: 1, backgroundColor: '#101713' }} edges={['top', 'bottom']}><View style={{ padding: 18, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}><Text style={{ color: '#fff', fontSize: 17, fontWeight: '700', flex: 1 }}>{preview?.label}</Text><Pressable accessibilityRole="button" accessibilityLabel="Đóng ảnh" onPress={() => setPreview(null)}><Text style={{ color: '#fff', fontSize: 24, paddingHorizontal: 10 }}>✕</Text></Pressable></View>{preview ? <Image source={{ uri: preview.uri }} resizeMode="contain" style={{ flex: 1, width: '100%' }} /> : null}</SafeAreaView>
      </Modal>
    </> : null}
  </View>;
}

type Review = { id: string; readerName: string; rating: number; comment?: string | null; createdAt: string; isMine: boolean };
type Reservation = { id: string; bookId: string; bookTitle: string; status: string; reservedAt: string; expiresAt?: string | null };
type BookDetail = Book & { isbn?: string; description?: string; publishedYear?: number; language?: string; copyLocations?: string[]; customFields?: Record<string, string> };
export function BookDetails({ token, colors, book, onBorrow, isFavorite, toggleFavorite }: Props & { book: Book; onBorrow: (book: Book) => void; isFavorite: boolean; toggleFavorite: (book: Book) => void }) {
  const detail = useRemote<BookDetail>(`/api/v1/books/${book.id}`, token); const availability = useRemote<{ totalCopies: number; availableCopies: number; canBorrow: boolean }>(`/api/v1/books/${book.id}/availability`, token); const reviews = useRemote<Review[]>(`/api/v1/books/${book.id}/reviews`, token); const [rating, setRating] = useState(5); const [comment, setComment] = useState(''); const [busy, setBusy] = useState(false); const [editing, setEditing] = useState(false);
  const reservations = useRemote<Reservation[]>('/api/v1/me/circulation/reservations', token);
  const item = detail.data || book; const mine = reviews.data?.find(r => r.isMine); const reservation = reservations.data?.find(value => value.bookId === book.id && ['pending', 'ready'].includes(value.status.toLowerCase())); const ready = reservation?.status.toLowerCase() === 'ready';
  const reserve = async () => { setBusy(true); try { await apiRequest('/api/v1/me/circulation/book-reservations', { method: 'POST', body: JSON.stringify({ bookId: book.id }) }, token); reservations.reload(); Alert.alert('Đã đặt trước', 'Bạn sẽ được thông báo khi có sách.'); } catch (e) { Alert.alert('Không thể đặt trước', err(e)); } finally { setBusy(false); } };
  const saveReview = async () => { setBusy(true); try { await apiRequest(`/api/v1/books/${book.id}/reviews${mine ? `/${mine.id}` : ''}`, { method: mine ? 'PUT' : 'POST', body: JSON.stringify({ rating, comment: comment.trim() }) }, token); setComment(''); setEditing(false); reviews.reload(); detail.reload(); } catch (e) { Alert.alert('Không lưu được đánh giá', err(e)); } finally { setBusy(false); } };
  const removeReview = () => { if (!mine) return; Alert.alert('Xóa đánh giá?', 'Đánh giá của bạn sẽ bị xóa.', [{ text: 'Hủy', style: 'cancel' }, { text: 'Xóa', style: 'destructive', onPress: () => { void apiRequest(`/api/v1/books/${book.id}/reviews/${mine.id}`, { method: 'DELETE' }, token).then(() => { setEditing(false); reviews.reload(); detail.reload(); }).catch(e => Alert.alert('Không xóa được đánh giá', err(e))); } }]); };
  return <View style={{ gap: 13 }}>{item.coverImageUrl ? <Image source={{ uri: item.coverImageUrl }} style={f.detailCover} resizeMode="cover" /> : <View style={[f.detailCover, { backgroundColor: colors.cover, justifyContent: 'space-between', padding: 13 }]}><Text style={{ color: '#d9def0', fontSize: 10, fontWeight: '700' }}>SMARTLIBRARY</Text><Text numberOfLines={5} style={{ color: '#fff', fontFamily: 'Georgia', fontSize: 16, fontWeight: '700', lineHeight: 20 }}>{item.title}</Text><Text numberOfLines={1} style={{ color: '#d9def0', fontSize: 11 }}>{item.authorNames?.join(', ') || item.author || 'Thư viện FPT'}</Text></View>}{detail.loading ? <ActivityIndicator color={colors.green} /> : null}{detail.error ? <Text style={f.error}>{detail.error}</Text> : null}<Text style={[f.articleTitle, { color: colors.ink }]}>{item.title}</Text><Copy colors={colors}>{item.authorNames?.join(', ') || item.author || 'Đang cập nhật tác giả'}</Copy><Text style={[f.itemTitle, { color: colors.orange }]}>★ {typeof item.averageRating === 'number' ? item.averageRating.toFixed(1) : '—'} · {item.reviewCount ?? reviews.data?.length ?? 0} đánh giá</Text>{availability.loading ? <ActivityIndicator color={colors.green} /> : availability.error ? <Text style={f.error}>Không tải được tình trạng: {availability.error}</Text> : <Text style={[f.itemTitle, { color: colors.green }]}>{availability.data?.availableCopies ?? item.availableCopies ?? 0} bản sẵn sàng</Text>}<Action title={isFavorite ? '♥  Bỏ yêu thích' : '♡  Thêm yêu thích'} secondary colors={colors} onPress={() => toggleFavorite(item)} />{reservations.error ? <Text style={f.error}>Không tải được thông tin đặt trước: {reservations.error}</Text> : null}{ready && reservation?.expiresAt ? <Text style={[f.copy, { color: colors.green }]}>Sách được giữ cho bạn đến {fmtTime(reservation.expiresAt)}.</Text> : null}{availability.data?.canBorrow || ready ? <Action title="Chọn giờ mượn sách" colors={colors} onPress={() => onBorrow(item)} /> : availability.data ? <Action title={busy ? 'Đang xử lý…' : reservation ? 'Đã đặt trước · đang chờ' : 'Đặt trước sách'} colors={colors} disabled={busy || reservations.loading || !!reservations.error || !!reservation} onPress={() => void reserve()} /> : null}<Panel colors={colors}><Heading colors={colors}>Thông tin sách</Heading>{([['Mã sách', item.code], ['ISBN', detail.data?.isbn], ['Năm xuất bản', detail.data?.publishedYear?.toString()], ['Ngôn ngữ', detail.data?.language], ['Nhà xuất bản', item.publisher], ['Danh mục', item.categoryNames?.join(', ')], ['Vị trí kệ', detail.data?.copyLocations?.join(', ')], ['Tổng bản sao', item.totalCopies?.toString()]] as const).filter(([, value]) => value).map(([label, value]) => <View key={label} style={f.profileRow}><Text style={{ color: colors.muted }}>{label}</Text><Text style={{ color: colors.ink, flex: 1, textAlign: 'right' }}>{value}</Text></View>)}{detail.data?.description ? <Text style={[f.paragraph, { color: colors.ink, marginTop: 12 }]}>{detail.data.description}</Text> : null}{Object.entries(detail.data?.customFields || {}).map(([key, value]) => <View key={key} style={f.profileRow}><Text style={{ color: colors.muted }}>{key}</Text><Text style={{ color: colors.ink, flex: 1, textAlign: 'right' }}>{value}</Text></View>)}</Panel><Heading colors={colors}>Đánh giá từ độc giả</Heading><State {...reviews} colors={colors} retry={reviews.reload} />{reviews.data?.map(review => <Panel key={review.id} colors={colors}><View style={f.row}><Text style={[f.itemTitle, { color: colors.ink }]}>{review.readerName}{review.isMine ? ' (Bạn)' : ''}</Text><Text style={{ color: colors.orange }}>{'★'.repeat(review.rating)}</Text></View>{review.comment ? <Copy colors={colors}>{review.comment}</Copy> : null}<Text style={[f.caption, { color: colors.muted }]}>{fmt(review.createdAt)}</Text>{review.isMine ? <View style={[f.row, { marginTop: 10 }]}><Pressable onPress={() => { setRating(review.rating); setComment(review.comment || ''); setEditing(true); }}><Text style={[f.link, { color: colors.green }]}>Sửa</Text></Pressable><Pressable onPress={removeReview}><Text style={f.error}>Xóa</Text></Pressable></View> : null}</Panel>)}{!reviews.loading && !reviews.error && !reviews.data?.length ? <Copy colors={colors}>Chưa có đánh giá nào.</Copy> : null}{!reviews.loading && !reviews.error && (!mine || editing) ? <Panel colors={colors}><Heading colors={colors}>{mine ? 'Sửa đánh giá' : 'Viết đánh giá'}</Heading><View style={[f.row, { justifyContent: 'flex-start', marginVertical: 12 }]}>{[1, 2, 3, 4, 5].map(value => <Pressable key={value} accessibilityLabel={`${value} sao`} onPress={() => setRating(value)}><Text style={{ color: colors.orange, fontSize: 27, marginRight: 8 }}>{value <= rating ? '★' : '☆'}</Text></Pressable>)}</View><Field colors={colors} value={comment} onChangeText={setComment} placeholder="Nhận xét của bạn (không bắtộc)" multiline /><Action title={busy ? 'Đang lưu…' : 'Gửi đánh giá'} colors={colors} disabled={busy} onPress={() => void saveReview()} />{editing ? <Action title="Hủy" colors={colors} secondary onPress={() => setEditing(false)} /> : null}</Panel> : null}</View>;
}

type ReaderLoan = Loan & { rejectionReason?: string | null; pickupAt?: string; returnDate?: string; acceptedAt?: string; librarianName?: string; canRenew?: boolean; renewalCount?: number; renewalUnavailableReason?: string; code?: string; hasOpenFine?: boolean; hasFine?: boolean; copyCondition?: string; suggestedFine?: number | null };
type Fine = { id: string; code: string; bookTitle: string; barcode?: string; amount: number; reason: string; feeType?: 'Penalty' | 'ServiceFee'; status: string; checkoutUrl?: string | null; createdAt: string; paidAt?: string | null; paymentMethod?: string | null; paymentReference?: string | null };
export type ReaderHistoryTab = 'loans' | 'fines' | 'reservations';
export function LoanHistory({ token, colors, initialTab = 'loans', initialFocus, onBook, revision = 0, header, contentContainerStyle }: Props & {
  initialTab?: ReaderHistoryTab;
  initialFocus?: { loanId?: string; fineId?: string };
  header?: React.ReactNode;
  contentContainerStyle?: ScrollViewProps['contentContainerStyle'];
  onBook: (id: string) => void;
  revision?: number;
}) {
  const [tab, setTab] = useState<ReaderHistoryTab>(initialTab);
  const [focus, setFocus] = useState(initialFocus);
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('all');
  const [busy, setBusy] = useState(false);
  const loans = useRemote<{ items: ReaderLoan[]; totalPages: number }>(`/api/v1/me/circulation/loans?page=${page}&pageSize=20`, token);
  const single = useRemote<ReaderLoan>(focus?.loanId ? `/api/v1/me/circulation/loans/${encodeURIComponent(focus.loanId)}` : null, token);
  const fines = useRemote<Fine[]>('/api/v1/me/circulation/fines', token);
  const reservations = useRemote<Reservation[]>('/api/v1/me/circulation/reservations', token);
  const refresh = useCallback(() => { loans.reload(); single.reload(); fines.reload(); reservations.reload(); }, [loans.reload, single.reload, fines.reload, reservations.reload]);
  const refreshList = () => { if (busy) return; setFocus(undefined); setStatus('all'); setPage(1); refresh(); };
  useEffect(() => { if (revision) refresh(); }, [revision, refresh]);
  useEffect(() => { const listener = AppState.addEventListener('change', state => { if (state === 'active') refresh(); }); return () => listener.remove(); }, [refresh]);
  const labels: Record<string, string> = { Pending: 'Chờ tiếp nhận', Approved: 'Đã tiếp nhận', Borrowed: 'Đang mượn', Overdue: 'Quá hạn', Returned: 'Đã ghi nhận trả', Rejected: 'Từ chối', Cancelled: 'Đã hủy', Paid: 'Đã thanh toán', Waived: 'Được miễn' };
  const reservationLabels: Record<string, string> = { pending: 'Đang chờ sách', ready: 'Đã đến lượt', fulfilled: 'Đã chuyển sang mượn', cancelled: 'Đã hủy', expired: 'Hết hạn nhận' };
  const renew = (loan: ReaderLoan) => Alert.alert('Gia hạn sách?', `Gia hạn “${loan.bookTitle || 'sách'}”?`, [{ text: 'Hủy', style: 'cancel' }, { text: 'Gia hạn', onPress: () => { setBusy(true); void apiRequest(`/api/v1/me/circulation/loans/${loan.id}/renew`, { method: 'POST' }, token).then(() => { refresh(); Alert.alert('Đã gia hạn'); }).catch(e => Alert.alert('Không gia hạn được', err(e))).finally(() => setBusy(false)); } }]);
  const pay = (fine: Fine) => Alert.alert('Thanh toán phí phạt', `Tạo liên kết thanh toán ${fine.amount.toLocaleString('vi-VN')} ₫?`, [{ text: 'Hủy', style: 'cancel' }, { text: 'Tiếp tục', onPress: () => { setBusy(true); void apiRequest<{ checkoutUrl: string }>(`/api/v1/me/circulation/fines/${fine.id}/pay/payos`, { method: 'POST' }, token).then(result => { if (!result.data?.checkoutUrl) throw new Error('Không nhận được liên kết thanh toán.'); return Linking.openURL(result.data.checkoutUrl); }).catch(e => Alert.alert('Không mở được thanh toán', err(e))).finally(() => setBusy(false)); } }]);
  const cancel = (item: Reservation) => Alert.alert('Hủy đặt trước?', `Bạn sẽ rời hàng chờ “${item.bookTitle}”.`, [{ text: 'Giữ đặt trước', style: 'cancel' }, { text: 'Xác nhận hủy', style: 'destructive', onPress: () => {
    setBusy(true); void apiRequest(`/api/v1/me/circulation/reservations/${item.id}/cancel`, { method: 'POST' }, token)
      .then(() => { reservations.reload(); Alert.alert('Đã hủy đặt trước'); })
      .catch(e => Alert.alert('Không thể hủy', err(e))).finally(() => setBusy(false));
  } }]);
  const loanItems = focus?.loanId ? (single.data ? [single.data] : []) : (loans.data?.items || []).filter(item => status === 'all' || (item.displayStatus || item.status) === status);
  const fineItems = (fines.data || []).filter(item => focus?.fineId ? item.id === focus.fineId : status === 'all' || item.status === status);
  const activeRemote = tab === 'loans' ? (focus?.loanId ? single : loans) : tab === 'fines' ? fines : reservations;
  return <ScrollView style={{ flex: 1 }} contentContainerStyle={contentContainerStyle} alwaysBounceVertical refreshControl={<RefreshControl refreshing={activeRemote.loading} onRefresh={refreshList} tintColor={colors.green} colors={[colors.green]} enabled={!busy} />} >
    {header}
    <View style={{ gap: 12 }}>
    <View style={f.row}>{(['loans', 'reservations', 'fines'] as const).map(item => <Pressable key={item} accessibilityRole="tab" accessibilityState={{ selected: tab === item }} onPress={() => { setTab(item); setStatus('all'); setFocus(undefined); }} style={[f.tag, { flex: 1, minHeight: 44, paddingHorizontal: 8, backgroundColor: tab === item ? colors.green : colors.surface, borderColor: colors.border }]}><Text style={{ color: tab === item ? colors.bg : colors.ink, textAlign: 'center', fontWeight: '700' }}>{item === 'loans' ? 'Phiếu mượn' : item === 'fines' ? 'Khoản phí' : 'Đặt trước'}</Text></Pressable>)}</View>
    {!focus?.loanId && !focus?.fineId && tab !== 'reservations' ? <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>{['all', ...(tab === 'loans' ? ['Pending', 'Approved', 'Borrowed', 'Overdue', 'Returned', 'Rejected', 'Cancelled'] : ['Pending', 'Paid', 'Waived'])].map(value => <Pressable key={value} accessibilityRole="button" accessibilityState={{ selected: status === value }} onPress={() => setStatus(value)} style={[f.tag, { minHeight: 44, backgroundColor: status === value ? colors.soft : colors.surface, borderColor: colors.border }]}><Text style={{ color: colors.ink, fontSize: 12 }}>{value === 'all' ? 'Tất cả' : (tab === 'fines' && value === 'Pending' ? 'Chưa thanh toán' : labels[value] || value)}</Text></Pressable>)}</ScrollView> : null}
    <State {...activeRemote} colors={colors} retry={refresh} />
    {!activeRemote.loading && !activeRemote.error && (tab === 'loans' ? <>
      {loanItems.map(item => <Panel key={item.id} colors={colors}>
        <Heading colors={colors}>{item.bookTitle || item.title || 'Phiếu mượn'}</Heading>
        <Text style={[f.itemTitle, { color: colors.green, marginTop: 8 }]}>{labels[item.displayStatus || item.status || ''] || item.displayStatus || item.status || 'Đang xử lý'}</Text>
        <Copy colors={colors}>Mã phiếu: {item.code || '—'} · Bản sao: {item.barcode || '—'}</Copy>
        {['Rejected', 'Cancelled'].includes(item.status || '') && <Text style={f.error}>Lý do từ chối / hủy: {item.rejectionReason || 'Chưa có lý do được ghi nhận.'}</Text>}
        {item.pickupAt && <Copy colors={colors}>Lịch nhận: {pickupSessionText(item.pickupAt)}</Copy>}
        <Copy colors={colors}>Ngày mượn: {fmtTime(item.borrowDate)}</Copy>
        <Copy colors={colors}>Hạn trả: {dueDeadlineText(item.dueDate)}</Copy>
        {item.returnDate && <Copy colors={colors}>Ghi nhận trả: {fmtTime(item.returnDate)}</Copy>}
        {item.acceptedAt && <Copy colors={colors}>Tiếp nhận bởi {item.librarianName || 'thủ thư'}: {fmtTime(item.acceptedAt)}</Copy>}
        <Copy colors={colors}>Gia hạn: {item.renewalCount ?? 0} lần</Copy>
        <Copy colors={colors}>Bản sao hiện tại: {({ LightDamaged: 'Hư nhẹ · còn sử dụng được', Damaged: 'Hư hỏng · chờ xử lý', Lost: 'Thất lạc', New: 'Mới', Good: 'Tốt', Fair: 'Cũ, còn sử dụng được' } as Record<string, string>)[item.copyCondition || ''] || 'Chưa xác định'}</Copy>
        {item.hasOpenFine ? <Text style={f.error}>Có phí chưa thanh toán.</Text> : <Copy colors={colors}>Khoản phí: {item.hasFine ? 'Đã thanh toán hoặc miễn' : 'Chưa lập khoản phí'}</Copy>}
        {['Borrowed', 'Overdue'].includes(item.status || '') && item.suggestedFine != null && <Text style={f.error}>Phí quá hạn tạm tính: {item.suggestedFine.toLocaleString('vi-VN')} ₫</Text>}
        {item.canRenew ? <Action title="Gia hạn" colors={colors} secondary disabled={busy} onPress={() => renew(item)} /> : ['Borrowed', 'Overdue'].includes(item.status || '') && item.renewalUnavailableReason ? <Text style={[f.caption, { color: colors.muted }]}>{item.renewalUnavailableReason}</Text> : null}
      </Panel>)}
      {!loanItems.length && <Copy colors={colors}>{focus?.loanId ? 'Không tìm thấy phiếu trong tài khoản của bạn.' : 'Chưa có phiếu phù hợp.'}</Copy>}
      {!focus?.loanId && (loans.data?.totalPages || 0) > 1 && <View style={f.row}><Action title="‹ Trước" colors={colors} secondary disabled={page <= 1} onPress={() => setPage(v => v - 1)} /><Text style={{ color: colors.muted }}>{page}/{loans.data?.totalPages}</Text><Action title="Sau ›" colors={colors} secondary disabled={page >= (loans.data?.totalPages || 1)} onPress={() => setPage(v => v + 1)} /></View>}
    </> : tab === 'reservations' ? <>
      {reservations.data?.map(item => <Panel colors={colors} key={item.id}>
        <Heading colors={colors}>{item.bookTitle}</Heading>
        <Text style={[f.itemTitle, { color: item.status.toLowerCase() === 'ready' ? colors.green : colors.ink }]}>{reservationLabels[item.status.toLowerCase()] || item.status}</Text>
        <Copy colors={colors}>Đặt lúc: {fmtTime(item.reservedAt)}</Copy>
        {item.status.toLowerCase() === 'ready' && item.expiresAt && <Copy colors={colors}>Gửi yêu cầu mượn trước {fmtTime(item.expiresAt)}</Copy>}
        <Action title={item.status.toLowerCase() === 'ready' ? 'Chọn lịch nhận' : 'Xem sách'} colors={colors} onPress={() => onBook(item.bookId)} />
        {['pending', 'ready'].includes(item.status.toLowerCase()) && <Action title="Hủy đặt trước" secondary colors={colors} disabled={busy} onPress={() => cancel(item)} />}
      </Panel>)}
      {!reservations.data?.length && <Copy colors={colors}>Bạn chưa có đặt trước.</Copy>}
    </> : <>
      {fineItems.map(item => <Panel key={item.id} colors={colors}><Heading colors={colors}>{item.bookTitle}</Heading><Text style={[f.itemTitle, { color: colors.orange, marginTop: 8 }]}>{item.amount.toLocaleString('vi-VN')} ₫ · {labels[item.status] || (item.status === 'Pending' ? 'Chưa thanh toán' : item.status)}</Text><Copy colors={colors}>{item.feeType === 'ServiceFee' ? 'Phí dịch vụ' : 'Phạt / bồi thường'} · {item.reason} · {fmtTime(item.createdAt)}</Copy><Copy colors={colors}>Mã khoản phí: {item.code || '—'} · Bản sao: {item.barcode || '—'}</Copy>{item.paidAt && <Copy colors={colors}>Đã thanh toán: {fmtTime(item.paidAt)} · {item.paymentMethod || '—'}{item.paymentReference ? ` · ${item.paymentReference}` : ''}</Copy>}{item.status === 'Pending' && <Action title="Thanh toán qua PayOS" colors={colors} disabled={busy} onPress={() => pay(item)} />}</Panel>)}
      {!fineItems.length && <Copy colors={colors}>{focus?.fineId ? 'Không tìm thấy khoản phí trong tài khoản của bạn.' : 'Chưa có khoản phí phù hợp.'}</Copy>}
    </>)}
    </View>
  </ScrollView>;
}

const f = StyleSheet.create({
  panel: { borderWidth: 1, borderRadius: 15, padding: 16, gap: 4 }, heading: { fontSize: 16, lineHeight: 22, fontWeight: '700' }, copy: { fontSize: 14, lineHeight: 21, marginTop: 5 }, caption: { fontSize: 12, lineHeight: 17, marginTop: 6 }, itemTitle: { fontSize: 14, lineHeight: 20, fontWeight: '700' }, paragraph: { fontSize: 15, lineHeight: 24 }, articleTitle: { fontSize: 23, lineHeight: 30, fontWeight: '700' }, row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }, action: { minHeight: 45, borderRadius: 10, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 15, marginTop: 6 }, actionText: { fontSize: 14, fontWeight: '700' }, field: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 13, minHeight: 45, fontSize: 14 }, multiline: { minHeight: 70, paddingTop: 12, paddingBottom: 12, textAlignVertical: 'top' }, label: { fontSize: 13, fontWeight: '700' }, link: { fontSize: 13, fontWeight: '700' }, error: { color: '#c54e43', fontSize: 13, lineHeight: 19 }, notice: { borderWidth: 1, borderRadius: 12, padding: 13 }, bubble: { borderRadius: 14, padding: 13, maxWidth: '93%', alignSelf: 'flex-start' }, bubbleMine: { alignSelf: 'flex-end' }, suggestion: { padding: 11, borderWidth: 1, borderRadius: 10, alignSelf: 'flex-start' }, composer: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 }, send: { height: 45, justifyContent: 'center', borderRadius: 10, paddingHorizontal: 16 }, tag: { minHeight: 37, borderWidth: 1, borderRadius: 20, paddingHorizontal: 14, paddingVertical: 9, justifyContent: 'center' }, newsImage: { height: 155, width: '100%', borderRadius: 10, marginBottom: 9 }, detailCover: { width: 126, height: 178, borderRadius: 5, alignSelf: 'center', marginBottom: 4 }, avatar: { width: 72, height: 72, borderRadius: 36 }, profileRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10, paddingVertical: 7 }, reply: { marginTop: 8, borderLeftWidth: 2, paddingLeft: 10 },
});
