import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Building2, PencilLine, Plus, RotateCw, Store, Trash2, X } from 'lucide-react';
import { API_BASE_URL } from '../../config';
import { parseApiResponse } from '../../lib/api';
import { useAuthStore } from '../auth/store/useAuthStore';
import { useToast } from '../../components/ui/useToast';
import './BookAcquisitionPage.css';

interface Supplier { id: string; name: string; country: string; websiteUrl: string; channel: string }
interface Envelope<T> { success?: boolean; data?: T; error?: string }
const channels = [
  ['DirectSupplier', 'Nhà cung cấp trực tiếp'],
  ['EcommerceWebsite', 'Sàn thương mại điện tử'],
  ['PublisherWebsite', 'Website nhà sách / nhà xuất bản'],
  ['Intermediary', 'Đơn vị trung gian nhập khẩu'],
];

const AcquisitionSuppliersPage: React.FC = () => {
  const token = useAuthStore((state) => state.accessToken);
  const { showToast } = useToast();
  const headers = useMemo<Record<string, string>>(() => {
    const result: Record<string, string> = {};
    if (token) result.Authorization = `Bearer ${token}`;
    return result;
  }, [token]);
  const [items, setItems] = useState<Supplier[]>([]);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [country, setCountry] = useState('Việt Nam');
  const [websiteUrl, setWebsiteUrl] = useState('');
  const [channel, setChannel] = useState('DirectSupplier');
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState('');

  const load = useCallback(async () => {
    try {
      const response = await fetch(`${API_BASE_URL}/api/v1/acquisition-suppliers`, { headers });
      const body = await parseApiResponse<Envelope<Supplier[]>>(response);
      if (!response.ok || !body?.success) throw new Error(body?.error || `Không tải được danh sách (HTTP ${response.status}).`);
      setItems(body.data || []);
      setLoadError('');
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : 'Không tải được danh sách.');
    }
  }, [headers]);
  useEffect(() => { void load(); }, [load]);

  const resetForm = () => {
    setFormOpen(false);
    setEditing(null);
    setName('');
    setCountry('Việt Nam');
    setWebsiteUrl('');
    setChannel('DirectSupplier');
  };
  const openCreate = () => { resetForm(); setFormOpen(true); };
  const openEdit = (supplier: Supplier) => {
    setEditing(supplier.id);
    setName(supplier.name);
    setCountry(supplier.country);
    setWebsiteUrl(supplier.websiteUrl);
    setChannel(supplier.channel);
    setFormOpen(true);
  };

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    const isEditing = Boolean(editing);
    try {
      const response = await fetch(`${API_BASE_URL}/api/v1/acquisition-suppliers${editing ? `/${editing}` : ''}`, {
        method: editing ? 'PUT' : 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, country, websiteUrl, channel }),
      });
      const body = await parseApiResponse<Envelope<Supplier>>(response);
      if (!response.ok || !body?.success) throw new Error(body?.error || `Không lưu được (HTTP ${response.status}).`);
      showToast({ type: 'success', title: isEditing ? 'Đã cập nhật nhà cung cấp' : 'Đã thêm nhà cung cấp', message: name });
      resetForm();
      await load();
    } catch (error) {
      showToast({ type: 'error', title: 'Không thể lưu nhà cung cấp', message: error instanceof Error ? error.message : 'Vui lòng thử lại.' });
      resetForm();
    } finally {
      setSaving(false);
    }
  };

  const remove = async (supplier: Supplier) => {
    if (!window.confirm(`Xóa nhà cung cấp “${supplier.name}” khỏi danh sách chọn?`)) return;
    try {
      const response = await fetch(`${API_BASE_URL}/api/v1/acquisition-suppliers/${supplier.id}`, { method: 'DELETE', headers });
      const body = await parseApiResponse<Envelope<unknown>>(response);
      if (!response.ok || !body?.success) throw new Error(body?.error || `Không xóa được (HTTP ${response.status}).`);
      showToast({ type: 'success', title: 'Đã xóa nhà cung cấp', message: supplier.name });
      await load();
    } catch (error) {
      showToast({ type: 'error', title: 'Không thể xóa nhà cung cấp', message: error instanceof Error ? error.message : 'Vui lòng thử lại.' });
    }
  };

  return <main className="acq-page acq-suppliers-page">
    <header className="acq-hero">
      <div className="acq-supplier-page-title"><span className="acq-supplier-title-icon"><Store size={22} /></span><div><p className="acq-eyebrow">QUẢN LÝ DANH MỤC MUA SÁCH</p><h1>Nhà cung cấp & nhà bán hàng</h1><p>Quản lý thông tin dùng trong phiếu đề xuất mua sách.</p></div></div>
      <div className="acq-supplier-header-actions">
        <button type="button" className="acq-btn acq-btn-primary" onClick={openCreate}><Plus size={16} /> Thêm nhà cung cấp</button>
      </div>
    </header>

    <section className="acq-panel">
      <div className="acq-supplier-list-head"><h2><Store size={19} />Danh sách nhà cung cấp</h2><span>{items.length} đơn vị</span></div>
      {loadError && <div className="acq-supplier-load-error"><span>{loadError.includes('404') ? 'API chưa nhận endpoint nhà cung cấp. Hãy khởi động lại backend để áp dụng route và migration mới.' : loadError}</span><button type="button" className="acq-btn acq-btn-secondary" onClick={() => void load()}><RotateCw size={14} /> Tải lại</button></div>}
      <div className="acq-table-wrap"><table className="acq-table"><thead><tr><th>Tên đơn vị</th><th>Quốc gia / vùng lãnh thổ</th><th>Website</th><th>Hình thức</th><th>Thao tác</th></tr></thead>
        <tbody>{items.map((supplier) => <tr key={supplier.id}><td><strong>{supplier.name}</strong></td><td>{supplier.country}</td><td>{supplier.websiteUrl ? <a href={supplier.websiteUrl} target="_blank" rel="noreferrer">{supplier.websiteUrl} ↗</a> : '—'}</td><td>{channels.find(([value]) => value === supplier.channel)?.[1] || supplier.channel}</td><td><div className="acq-row-actions"><button type="button" className="acq-btn acq-btn-secondary" onClick={() => openEdit(supplier)} aria-label={`Chỉnh sửa ${supplier.name}`}><PencilLine size={15} /> Sửa</button><button type="button" className="acq-btn acq-btn-danger" onClick={() => void remove(supplier)} aria-label={`Xóa ${supplier.name}`}><Trash2 size={15} /> Xóa</button></div></td></tr>)}
          {items.length === 0 && !loadError && <tr><td colSpan={5} className="acq-empty">Chưa có nhà cung cấp. Hãy thêm đơn vị mới.</td></tr>}
          {items.length === 0 && loadError && <tr><td colSpan={5} className="acq-empty">Danh sách chưa tải được.</td></tr>}
        </tbody>
      </table></div>
    </section>

    {formOpen && <div className="acq-modal-backdrop acq-supplier-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) resetForm(); }}>
      <form className="acq-modal acq-supplier-modal" role="dialog" aria-modal="true" aria-labelledby="supplier-modal-title" onSubmit={(event) => void save(event)}>
        <div className="acq-modal-head"><div><span className="acq-supplier-modal-kicker"><Building2 size={15} /> DANH MỤC MUA SÁCH</span><h2 id="supplier-modal-title">{editing ? 'Chỉnh sửa nhà cung cấp' : 'Thêm nhà cung cấp'}</h2><p>Thông tin này sẽ xuất hiện trong danh sách chọn khi lập phiếu mua sách.</p></div><button type="button" className="acq-btn acq-btn-secondary acq-supplier-modal-close" onClick={resetForm} disabled={saving} aria-label="Đóng biểu mẫu"><X size={18} /></button></div>
        <div className="acq-form-grid acq-form-grid--supplier">
          <label className="acq-field"><span>Tên nhà cung cấp / nhà bán hàng *</span><input required maxLength={200} value={name} onChange={(event) => setName(event.target.value)} placeholder="VD: Fahasa" /></label>
          <label className="acq-field"><span>Quốc gia / vùng lãnh thổ *</span><input required value={country} onChange={(event) => setCountry(event.target.value)} placeholder="Việt Nam" /></label>
          <label className="acq-field"><span>Website / nền tảng</span><input value={websiteUrl} onChange={(event) => setWebsiteUrl(event.target.value)} placeholder="https://www.fahasa.com/" /></label>
          <label className="acq-field"><span>Hình thức mua hàng</span><select value={channel} onChange={(event) => setChannel(event.target.value)}>{channels.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        </div>
        <div className="acq-modal-footer"><button type="button" className="acq-btn acq-btn-secondary" onClick={resetForm} disabled={saving}>Hủy</button><button type="submit" className="acq-btn acq-btn-primary" disabled={saving}>{saving ? 'Đang lưu...' : <><Plus size={15} /> {editing ? 'Lưu thay đổi' : 'Lưu nhà cung cấp'}</>}</button></div>
      </form>
    </div>}
  </main>;
};
export default AcquisitionSuppliersPage;
