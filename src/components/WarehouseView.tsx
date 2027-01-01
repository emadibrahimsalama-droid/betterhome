// The company store. Everything on this screen is built from the movement
// ledger: an item's balance is never typed by anyone, and the only correction
// the app offers is the owner's void, which keeps the original row visible.

import { useEffect, useMemo, useState } from 'react';
import { FileButton, FileCard } from '../ui/FileKit';
import { listCostProjects } from '../data/cost';
import { arError } from '../lib/errors';
import {
  addItem,
  addMovement,
  decideRequest,
  deleteItem,
  deleteMovement,
  loadDailyReport,
  decideReportEdit,
  loadPermits,
  loadReportEditRequests,
  loadWarehouse,
  requestReportEdit,
  setCount,
  permitKind,
  permitLink,
  requestChange,
  updateItem,
  uploadPermit,
  voidMovement,
  type DailyReport,
  type WarehouseItem,
  type WarehouseMovement,
  type ReportEditRequest,
  type WarehousePermit,
  type WarehouseState,
} from '../data/warehouse';

const UNITS = ['طن', 'كيلو', 'قطعة', 'متر', 'م²', 'م³', 'شيكارة', 'لتر'];

function qtyText(value: number): string {
  const n = Number(value) || 0;
  const rounded = Math.round(n * 1000) / 1000;
  return rounded.toLocaleString('en-US', { maximumFractionDigits: 3 });
}

function dayText(value: string): string {
  if (!value) return '—';
  const date = new Date(value.length <= 10 ? `${value}T00:00:00` : value);
  try {
    return date.toLocaleDateString('ar-EG-u-nu-latn', { day: 'numeric', month: 'short', year: 'numeric' });
  } catch {
    return value.slice(0, 10);
  }
}

function timeText(value: string): string {
  if (!value) return '';
  const date = new Date(value);
  try {
    return date.toLocaleTimeString('ar-EG-u-nu-latn', { hour: '2-digit', minute: '2-digit' });
  } catch {
    return value.slice(11, 16);
  }
}

const KIND_LABEL: Record<string, string> = { in: 'وارد', out: 'منصرف', void: 'إلغاء' };

export function WarehouseView({ onClose }: { onClose: () => void }) {
  const [state, setState] = useState<WarehouseState | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState('');
  const [tab, setTab] = useState<'items' | 'log' | 'report'>('items');
  // the projects an issue can name: the company's list, so a manager can send
  // material to a project they did not create
  const [projects, setProjects] = useState<{ id: string; name: string }[]>([]);
  const [showAdd, setShowAdd] = useState(false);
  const [form, setForm] = useState<{ item: WarehouseItem; kind: 'in' | 'out' } | null>(null);
  const [voidFor, setVoidFor] = useState<string>('');
  const [deleteMoveFor, setDeleteMoveFor] = useState<string>('');
  const [deleteItemFor, setDeleteItemFor] = useState<string>('');
  const [voidReason, setVoidReason] = useState('');
  const [editItem, setEditItem] = useState<string>('');
  const [askFor, setAskFor] = useState<string>('');
  const [askReason, setAskReason] = useState('');
  const [askQty, setAskQty] = useState('');
  const [askEngineer, setAskEngineer] = useState('');
  const [askPlace, setAskPlace] = useState('');
  const [permits, setPermits] = useState<WarehousePermit[]>([]);
  const [permitBusy, setPermitBusy] = useState('');
  const [counts, setCounts] = useState<Record<string, string>>({});
  const [countBusy, setCountBusy] = useState('');
  const [reportRequests, setReportRequests] = useState<ReportEditRequest[]>([]);
  const [askEdit, setAskEdit] = useState(false);
  const [editReason, setEditReason] = useState('');
  const [editWanted, setEditWanted] = useState('');
  const [editBusy, setEditBusy] = useState('');
  const [report, setReport] = useState<DailyReport | null>(null);
  const [reportDate, setReportDate] = useState('');
  const [reportMsg, setReportMsg] = useState('');
  const [reportBusy, setReportBusy] = useState('');

  async function refresh() {
    try {
      const [next, files, edits] = await Promise.all([loadWarehouse(), loadPermits(), loadReportEditRequests()]);
      setState(next);
      setPermits(files);
      setReportRequests(edits);
      setError('');
    } catch (problem: any) {
      setError(String(problem?.message || problem));
    } finally {
      setLoading(false);
    }
  }

  // the permits of each movement, so a row can show its own paper
  const permitsByMovement = useMemo(() => {
    const map = new Map<string, WarehousePermit[]>();
    permits.forEach((file) => {
      const list = map.get(file.movement_id) || [];
      list.push(file);
      map.set(file.movement_id, list);
    });
    return map;
  }, [permits]);

  async function openPermit(file: WarehousePermit) {
    try {
      const url = await permitLink(file.path);
      if (!url) { setNote('مش قادر أفتح الإذن دلوقتي، جرّب تاني.'); return; }
      window.open(url, '_blank', 'noopener');
    } catch (problem: any) {
      setNote(String(problem?.message || problem));
    }
  }

  async function addPermit(movementId: string, file: File | null) {
    if (!file || !state) return;
    setPermitBusy(movementId);
    setNote('');
    try {
      await uploadPermit({ movementId, file });
      await refresh();
      setNote('الإذن اتسجل على الحركة.');
    } catch (problem: any) {
      setNote(String(problem?.message || problem));
    }
    setPermitBusy('');
  }

  useEffect(() => {
    void refresh();
    // the project picker on the issue form: loaded once, and a failure leaves it
    // empty rather than blocking the store
    listCostProjects().then(setProjects).catch(() => setProjects([]));
  }, []);

  // the project the app has open, so an issue defaults to it
  const currentProject = (() => {
    try {
      return window.localStorage.getItem('hasr-shamel.project') || '';
    } catch {
      return '';
    }
  })();

  const items = state?.items || [];
  const movements = state?.movements || [];
  const today = state?.today || '';
  const canWrite = Boolean(state?.can_write);
  const engineers = useMemo(() => {
    const set = new Set<string>();
    movements.forEach((row) => row.engineer && set.add(row.engineer));
    return Array.from(set).slice(0, 12);
  }, [movements]);
  const places = useMemo(() => {
    const set = new Set<string>();
    movements.forEach((row) => row.place && set.add(row.place));
    return Array.from(set).slice(0, 12);
  }, [movements]);
  const requests = state?.requests || [];
  const pending = requests.filter((row) => row.status === 'pending');
  const todayMoves = movements.filter((row) => row.occurred_on === today && row.kind !== 'void');
  const lowItems = items.filter((item) => !item.archived_at && item.min_qty !== null && item.remaining < Number(item.min_qty));

  async function run(name: string, work: () => Promise<void>, done: string) {
    setBusy(name);
    setNote('');
    try {
      await work();
      await refresh();
      // what the action itself said stands; `done` only replaces it when the
      // caller has a line of its own
      if (done) setNote(done);
    } catch (problem: any) {
      setNote(arError(problem));
    }
    setBusy('');
  }

  async function submitMovement(values: { qty: string; engineer: string; place: string; supplier: string; note: string; on: string; projectId: string; price: string }) {
    if (!form) return;
    const qty = Number(String(values.qty).replace(',', '.'));
    if (!Number.isFinite(qty) || qty <= 0) { setNote('اكتب كمية أكبر من صفر'); return; }
    if (form.kind === 'out' && !values.projectId) { setNote('اختار المشروع اللي المادة رايحة له'); return; }
    const price = Number(String(values.price).replace(',', '.'));
    await run(
      'move',
      async () => {
        const result = await addMovement({
          itemId: form.item.id,
          kind: form.kind,
          qty,
          engineer: values.engineer,
          place: values.place,
          supplier: values.supplier,
          note: values.note,
          on: values.on || today,
          projectId: form.kind === 'out' ? values.projectId : null,
          unitPrice: form.kind === 'in' && Number.isFinite(price) && price > 0 ? price : null,
        });
        setForm(null);
        setNote(`${form.kind === 'in' ? 'اتسجل وارد' : 'اتسجل منصرف'} ${qtyText(qty)} ${form.item.unit} — الرصيد المتبقي ${qtyText(result.remaining)} ${form.item.unit}`);
      },
      '',
    );
  }

  if (loading) {
    return (
      <FileCard lang="ar" dir="rtl">
        <div className="hz-owner">
          <div className="hz-owner-head">
            <span className="hz-owner-title">المخازن</span>
            <FileButton variant="ghost" onClick={onClose}>رجوع للحصر</FileButton>
          </div>
          <p className="hz-hint">بيحمّل المخزن...</p>
        </div>
      </FileCard>
    );
  }

  return (
    <FileCard lang="ar" dir="rtl">
      <div className="hz-owner">
        <div className="hz-owner-head">
          <div>
            <span className="hz-owner-title">المخازن</span>
            <span className="hz-owner-org">{state ? state.org : ''}</span>
          </div>
          <FileButton variant="ghost" onClick={onClose}>رجوع للحصر</FileButton>
        </div>

        {error && <p className="hz-error" role="alert">{error}</p>}

        <div className="hz-wh-summary">
          <div className="hz-wh-stat"><span>أصناف</span><b>{items.filter((item) => !item.archived_at).length}</b></div>
          <div className="hz-wh-stat"><span>حركات النهارده</span><b>{todayMoves.length}</b></div>
          <div className={lowItems.length ? 'hz-wh-stat is-low' : 'hz-wh-stat'}><span>تحت الحد</span><b>{lowItems.length}</b></div>
          {pending.length > 0 && <div className="hz-wh-stat is-low"><span>طلبات معلقة</span><b>{pending.length}</b></div>}
        </div>

        <div className="hz-tabs" role="tablist" aria-label="المخازن">
          {([['items', 'الأصناف'], ['log', 'الحركات'], ['report', 'التقرير']] as const).map(([id, label]) => (
            <button
              type="button"
              role="tab"
              aria-selected={tab === id}
              className={tab === id ? 'hz-tab is-on' : 'hz-tab'}
              onClick={() => setTab(id)}
              key={id}
            >
              {label}
            </button>
          ))}
        </div>

        {note && <p className="hz-copymsg" role="status">{note}</p>}

        {tab === 'items' && pending.length > 0 && (
          <div className="hz-block">
            <span className="hz-label">طلبات في انتظار الموافقة</span>
            {pending.map((request) => (
              <div className="hz-wh-request" key={request.id}>
                <div className="hz-wh-move-head">
                  <span className="hz-wh-badge is-void">طلب تصحيح</span>
                  <span className="hz-wh-move-qty">{qtyText(request.qty)} {request.unit}</span>
                  <span className="hz-wh-move-item">{request.item}</span>
                </div>
                <div className="hz-wh-move-meta">
                  <span>الحركة: {KIND_LABEL[request.kind]} · {dayText(request.occurred_on)}</span>
                  <span>اللي طلبها: {request.created_by_name || request.created_by_email || '—'}</span>
                  <span>{timeText(request.created_at)}</span>
                </div>
                <p className="hz-wh-move-note">السبب: {request.reason}</p>
                {Object.keys(request.proposed || {}).length > 0 && (
                  <p className="hz-wh-move-note">
                    التصحيح المطلوب: {Object.entries(request.proposed).map(([key, value]) => `${({ qty: 'الكمية', engineer: 'المهندس', place: 'المكان', note: 'ملاحظة', occurred_on: 'التاريخ' } as Record<string, string>)[key] || key} ${String(value)}`).join(' · ')}
                  </p>
                )}
                {state?.is_owner ? (
                  <div className="hz-owner-actions">
                    <FileButton
                      variant="primary"
                      disabled={busy === request.id}
                      onClick={() =>
                        run(request.id, async () => {
                          await decideRequest(request.id, true);
                          setNote('تمت الموافقة، والتصحيح اتسجل في السجل.');
                        }, '')
                      }
                    >
                      {busy === request.id ? 'بيتنفذ...' : 'وافق'}
                    </FileButton>
                    <FileButton
                      variant="ghost"
                      disabled={busy === request.id}
                      onClick={() =>
                        run(request.id, async () => {
                          await decideRequest(request.id, false);
                          setNote('الطلب اترفض، والحركة زي ما هي.');
                        }, '')
                      }
                    >
                      ارفض
                    </FileButton>
                  </div>
                ) : (
                  <p className="hz-hint">مستني موافقة المالك. الحركة زي ما هي لحد ما يحسم الطلب.</p>
                )}
              </div>
            ))}
          </div>
        )}

        {tab === 'items' && (
          <>
            {canWrite && (
              <div className="hz-actions">
                <FileButton variant={showAdd ? 'ghost' : 'secondary'} onClick={() => setShowAdd((open) => !open)}>
                  {showAdd ? 'إقفال' : '+ صنف جديد'}
                </FileButton>
              </div>
            )}
            {showAdd && canWrite && (
              <AddItemForm
                busy={busy === 'item'}
                onCancel={() => setShowAdd(false)}
                onSubmit={(input) =>
                  run('item', async () => {
                    const result = await addItem(input);
                    setShowAdd(false);
                    setNote(result.existing ? 'الصنف موجود بالفعل، فتحته في القائمة.' : 'اتضاف الصنف للمخزن.');
                  }, '')
                }
              />
            )}

            {items.length === 0 && (
              <p className="hz-hint">المخزن فاضي. ابدأ بإضافة صنف: اكتب اسمه ووحدته (طن للحديد، قطعة، كيلو...)، وبعد كده سجّل الوارد والمنصرف.</p>
            )}

            <div className="hz-owner-table">
              {items.map((item) => (
                <div className={item.archived_at ? 'hz-wh-item is-archived' : 'hz-wh-item'} key={item.id}>
                  <div className="hz-wh-item-head">
                    <div className="hz-owner-main">
                      <span className="hz-owner-name">{item.name}</span>
                      <span className="hz-owner-meta">
                        الوحدة {item.unit}
                        {item.category ? ` · ${item.category}` : ''}
                        {item.archived_at ? ' · مؤرشف' : ''}
                        {item.min_qty !== null ? ` · الحد ${qtyText(Number(item.min_qty))}` : ''}
                      </span>
                    </div>
                    <div className="hz-wh-balance">
                      <b>{qtyText(item.remaining)}</b>
                      <span>{item.unit} متبقي</span>
                    </div>
                  </div>
                  <div className="hz-wh-figures">
                    <span>وارد <b>{qtyText(item.delivered)}</b></span>
                    <span>منصرف <b>{qtyText(item.issued)}</b></span>
                    {item.returned > 0 && <span>مرتجع بإلغاء <b>{qtyText(item.returned)}</b></span>}
                    {item.cancelled > 0 && <span>وارد ملغي <b>{qtyText(item.cancelled)}</b></span>}
                    <span>{item.movements} حركة</span>
                  </div>
                  {canWrite && !item.archived_at && (
                    <div className="hz-owner-actions">
                      <FileButton variant="primary" onClick={() => { setForm({ item, kind: 'in' }); setNote(''); }}>وارد</FileButton>
                      <FileButton variant="secondary" onClick={() => { setForm({ item, kind: 'out' }); setNote(''); }}>منصرف</FileButton>
                      {state?.is_owner && (
                        <FileButton variant="ghost" onClick={() => setEditItem(editItem === item.id ? '' : item.id)}>
                          {editItem === item.id ? 'إقفال' : 'تعديل الصنف'}
                        </FileButton>
                      )}
                    </div>
                  )}
                  {deleteItemFor === item.id && (
                    <div className="hz-wh-void">
                      <span className="hz-hint">
                        هيتم حذف الصنف {item.name} وكل حركاته ({item.movements} حركة) نهائي من المخزن، ومش هينفع ترجعهم. الرصيد هيتصفّر معاه.
                      </span>
                      <FileButton
                        variant="primary"
                        disabled={busy === 'delitem'}
                        onClick={() =>
                          run('delitem', async () => {
                            const result = await deleteItem(item.id);
                            setDeleteItemFor('');
                            setEditItem('');
                            setNote(`اتحذف الصنف و${result.movements} حركة معاه.`);
                          }, '')
                        }
                      >
                        {busy === 'delitem' ? 'بيحذف...' : 'احذف الصنف نهائي'}
                      </FileButton>
                      <FileButton variant="ghost" onClick={() => setDeleteItemFor('')}>رجوع</FileButton>
                    </div>
                  )}
                  {form && form.item.id === item.id && (
                    <MovementForm
                      kind={form.kind}
                      item={form.item}
                      engineers={engineers}
                      places={places}
                      projects={projects}
                      currentProject={currentProject}
                      today={today}
                      busy={busy === 'move'}
                      onCancel={() => setForm(null)}
                      onSubmit={submitMovement}
                    />
                  )}
                  {editItem === item.id && state?.is_owner && (
                    <EditItemForm
                      item={item}
                      busy={busy === 'edit'}
                      onDelete={() => setDeleteItemFor(item.id)}
                      onCancel={() => setEditItem('')}
                      onSubmit={(patch) =>
                        run('edit', async () => {
                          await updateItem(item.id, patch);
                          setEditItem('');
                          setNote('اتحفظ تعديل الصنف.');
                        }, '')
                      }
                    />
                  )}
                </div>
              ))}
            </div>
          </>
        )}

        {tab === 'log' && (
          <div className="hz-wh-log">
            {movements.length === 0 && <p className="hz-hint">مفيش حركات مسجلة لسه.</p>}
            {movements.map((row) => (
              <div className={row.kind === 'void' ? 'hz-wh-move is-void' : row.kind === 'in' ? 'hz-wh-move is-in' : 'hz-wh-move is-out'} key={row.id}>
                <div className="hz-wh-move-head">
                  <span className={row.kind === 'in' ? 'hz-wh-badge is-in' : row.kind === 'out' ? 'hz-wh-badge is-out' : 'hz-wh-badge is-void'}>
                    {KIND_LABEL[row.kind]}
                  </span>
                  <span className="hz-wh-move-qty">{qtyText(row.qty)} {row.unit}</span>
                  <span className="hz-wh-move-item">{row.item}</span>
                </div>
                <div className="hz-wh-move-meta">
                  <span>{dayText(row.occurred_on)} · {timeText(row.created_at)}</span>
                  {row.engineer && <span>استلم: {row.engineer}</span>}
                  {row.place && <span>مكان الصرف: {row.place}</span>}
                  {row.supplier && <span>المورد: {row.supplier}</span>}
                  {row.kind === 'out' && (
                    row.project
                      ? <span>المشروع: {row.project}</span>
                      : <span className="hz-wh-move-void">من غير مشروع — مش محسوب في تكلفة أي مشروع</span>
                  )}
                  {row.unit_price ? <span>سعر الوحدة: {qtyText(row.unit_price)} ج.م</span> : null}
                  <span>سجّلها: {row.created_by_name || row.created_by_email || '—'}</span>
                </div>
                {row.note && <p className="hz-wh-move-note">{row.note}</p>}
                <div className="hz-wh-permits">
                  {(permitsByMovement.get(row.id) || []).map((file) => (
                    <button type="button" className="hz-wh-permit" key={file.id} onClick={() => void openPermit(file)}>
                      {permitKind(file.mime_type) === 'image' ? 'صورة' : permitKind(file.mime_type) === 'pdf' ? 'PDF' : 'ملف'}
                      {' · '}
                      {file.file_name}
                    </button>
                  ))}
                  {canWrite && row.kind !== 'void' && (
                    <label className={permitBusy === row.id ? 'hz-wh-permit is-busy' : 'hz-wh-permit is-add'}>
                      {permitBusy === row.id ? 'بيرفع الإذن...' : 'أضف إذن'}
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp,application/pdf"
                        hidden
                        disabled={permitBusy === row.id}
                        onChange={(event) => {
                          const file = event.target.files && event.target.files[0] ? event.target.files[0] : null;
                          event.target.value = '';
                          void addPermit(row.id, file);
                        }}
                      />
                    </label>
                  )}
                </div>
                {row.kind === 'void' && <p className="hz-wh-move-void">ملغية: {row.void_reason}</p>}
                {row.voided && row.kind !== 'void' && <p className="hz-wh-move-void">الحركة دي ملغية بإذن المالك.</p>}
                {row.pending_request && <p className="hz-wh-move-void">فيه طلب تصحيح معلق على الحركة دي.</p>}
                {state?.is_owner && row.kind !== 'void' && !row.voided && (
                  <div className="hz-owner-actions">
                    <FileButton variant="ghost" onClick={() => { setVoidFor(voidFor === row.id ? '' : row.id); setVoidReason(''); setDeleteMoveFor(''); }}>
                      {voidFor === row.id ? 'إقفال' : 'إلغاء الحركة'}
                    </FileButton>
                    <FileButton variant="ghost" onClick={() => { setDeleteMoveFor(deleteMoveFor === row.id ? '' : row.id); setVoidFor(''); }}>
                      {deleteMoveFor === row.id ? 'إقفال' : 'حذف الحركة'}
                    </FileButton>
                  </div>
                )}
                {!state?.is_owner && canWrite && row.kind !== 'void' && !row.voided && !row.pending_request && (
                  <div className="hz-owner-actions">
                    <FileButton
                      variant="ghost"
                      onClick={() => {
                        setAskFor(askFor === row.id ? '' : row.id);
                        setAskReason('');
                        setAskQty('');
                        setAskEngineer(row.engineer || '');
                        setAskPlace(row.place || '');
                      }}
                    >
                      {askFor === row.id ? 'إقفال' : 'اطلب تصحيح'}
                    </FileButton>
                  </div>
                )}
                {askFor === row.id && (
                  <div className="hz-wh-form">
                    <span className="hz-label">طلب تصحيح — الحركة مش هتتغير غير بموافقة المالك</span>
                    <label className="hz-field hz-field-wide">
                      <span className="hz-label">سبب الطلب</span>
                      <input className="hz-input" value={askReason} onChange={(event) => setAskReason(event.target.value)} placeholder="مثال: الكمية اتكتبت غلط" />
                    </label>
                    <div className="hz-fields">
                      <label className="hz-field">
                        <span className="hz-label">الكمية الصح ({row.unit})</span>
                        <input className="hz-input" dir="ltr" inputMode="decimal" value={askQty} onChange={(event) => setAskQty(event.target.value)} placeholder={qtyText(row.qty)} />
                      </label>
                      <label className="hz-field">
                        <span className="hz-label">المهندس</span>
                        <input className="hz-input" value={askEngineer} onChange={(event) => setAskEngineer(event.target.value)} />
                      </label>
                      <label className="hz-field">
                        <span className="hz-label">مكان الصرف</span>
                        <input className="hz-input" value={askPlace} onChange={(event) => setAskPlace(event.target.value)} />
                      </label>
                    </div>
                    <div className="hz-result-actions">
                      <FileButton
                        variant="primary"
                        disabled={busy === 'ask'}
                        onClick={() =>
                          run('ask', async () => {
                            await requestChange({
                              movementId: row.id,
                              reason: askReason,
                              qty: askQty ? Number(askQty) : null,
                              engineer: askEngineer,
                              place: askPlace,
                            });
                            setAskFor('');
                            setNote('طلبك راح للمالك، والحركة زي ما هي لحد ما يحسمه.');
                          }, '')
                        }
                      >
                        {busy === 'ask' ? 'بيبعت...' : 'ابعت الطلب للمالك'}
                      </FileButton>
                      <FileButton variant="ghost" onClick={() => setAskFor('')}>إلغاء</FileButton>
                    </div>
                  </div>
                )}
                {deleteMoveFor === row.id && (
                  <div className="hz-wh-void">
                    <span className="hz-hint">هتتحذف الحركة نهائي من السجل، ومش هينفع ترجعها. لو عايز تسيب أثر، استخدم إلغاء الحركة بدلها.</span>
                    <FileButton
                      variant="primary"
                      disabled={busy === 'delmove'}
                      onClick={() =>
                        run('delmove', async () => {
                          await deleteMovement(row.id);
                          setDeleteMoveFor('');
                          setNote('اتحذفت الحركة نهائي من المخزن.');
                        }, '')
                      }
                    >
                      {busy === 'delmove' ? 'بيحذف...' : 'احذف نهائي'}
                    </FileButton>
                    <FileButton variant="ghost" onClick={() => setDeleteMoveFor('')}>رجوع</FileButton>
                  </div>
                )}
                {voidFor === row.id && (
                  <div className="hz-wh-void">
                    <input
                      className="hz-input"
                      placeholder="سبب الإلغاء"
                      value={voidReason}
                      onChange={(event) => setVoidReason(event.target.value)}
                    />
                    <FileButton
                      variant="primary"
                      disabled={busy === 'void'}
                      onClick={() =>
                        run('void', async () => {
                          await voidMovement(row.id, voidReason);
                          setVoidFor('');
                          setNote('اتلغت الحركة، والأصل باقي في السجل.');
                        }, '')
                      }
                    >
                      {busy === 'void' ? 'بيلغي...' : 'تأكيد الإلغاء'}
                    </FileButton>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        {tab === 'report' && (
          <div className="hz-wh-report">
            <div className="hz-fields">
              <label className="hz-field">
                <span className="hz-label">يوم التقرير</span>
                <input
                  className="hz-input"
                  dir="ltr"
                  type="date"
                  value={reportDate || today}
                  onChange={(event) => setReportDate(event.target.value)}
                />
              </label>
            </div>
            <div className="hz-actions">
              <FileButton
                variant="primary"
                onClick={async () => {
                  setReportMsg('');
                  try {
                    setReport(await loadDailyReport(reportDate || today));
                  } catch (problem: any) {
                    setReportMsg(String(problem?.message || problem));
                  }
                }}
              >
                اعرض التقرير
              </FileButton>
            </div>
            {reportMsg && <p className="hz-error" role="alert">{reportMsg}</p>}
            {report && (
              <>
                <div className="hz-wh-report-head">
                  <b>تقرير المخازن — {dayText(report.date)}</b>
                  <span>{report.org}</span>
                </div>
                <div className="hz-wh-figures">
                  <span>حركات <b>{report.totals.movements}</b></span>
                  <span>وارد <b>{report.totals.in}</b></span>
                  <span>منصرف <b>{report.totals.out}</b></span>
                  {report.totals.void > 0 && <span>إلغاء <b>{report.totals.void}</b></span>}
                  <span>أصناف <b>{report.totals.items}</b></span>
                  {report.totals.counted ? <span>اتجردت <b>{report.totals.counted}</b></span> : null}
                  {report.totals.variances ? <span>فروق <b>{report.totals.variances}</b></span> : null}
                </div>
                <div className="hz-block">
                  <span className="hz-label">طلب تعديل على تقرير اليوم ده</span>
                  <p className="hz-hint">
                    التقرير snapshot: مفيش تعديل ولا حذف عليه. لو فيه حاجة غلط، ابعت طلب تعديل بسببك، وراح للمالك،
                    ومش بيتنفذ غير لما يوافق.
                  </p>
                  <div className="hz-actions">
                    <FileButton variant={askEdit ? 'ghost' : 'secondary'} onClick={() => setAskEdit((open) => !open)}>
                      {askEdit ? 'إقفال' : 'طلب تعديل'}
                    </FileButton>
                  </div>
                  {askEdit && (
                    <div className="hz-wh-void">
                      <input
                        className="hz-input"
                        placeholder="سبب الطلب"
                        value={editReason}
                        onChange={(event) => setEditReason(event.target.value)}
                      />
                      <input
                        className="hz-input"
                        placeholder="المطلوب تعديله (اختياري)"
                        value={editWanted}
                        onChange={(event) => setEditWanted(event.target.value)}
                      />
                      <FileButton
                        variant="primary"
                        disabled={editBusy === 'send'}
                        onClick={async () => {
                          if (!editReason.trim()) { setReportMsg('اكتب سبب الطلب الأول.'); return; }
                          setEditBusy('send');
                          setReportMsg('');
                          try {
                            await requestReportEdit({ on: report.date, reason: editReason.trim(), wanted: editWanted.trim() });
                            setAskEdit(false);
                            setEditReason('');
                            setEditWanted('');
                            setReportRequests(await loadReportEditRequests());
                            setReportMsg('طلبك راح للمالك، والتقرير زي ما هو لحد ما يحسمه.');
                          } catch (problem: any) {
                            setReportMsg(String(problem?.message || problem));
                          }
                          setEditBusy('');
                        }}
                      >
                        {editBusy === 'send' ? 'بيبعت...' : 'ابعت الطلب للمالك'}
                      </FileButton>
                    </div>
                  )}
                  {reportRequests.filter((row) => row.on_date === report.date).map((row) => (
                    <div className="hz-wh-request" key={row.id}>
                      <div className="hz-wh-move-head">
                        <span className={row.status === 'pending' ? 'hz-wh-badge is-void' : 'hz-wh-badge is-in'}>
                          {row.status === 'pending' ? 'طلب تعديل معلق' : row.status === 'approved' ? 'اتوافق عليه' : 'اترفض'}
                        </span>
                        <span className="hz-wh-move-item">{dayText(row.on_date)}</span>
                      </div>
                      <div className="hz-wh-move-meta">
                        <span>اللي طلبه: {row.created_by_name || row.created_by_email || '—'}</span>
                        <span>{timeText(row.created_at)}</span>
                        {row.decided_at && <span>اتحسم: {timeText(row.decided_at)} · {row.decided_by_name || row.decided_by_email || '—'}</span>}
                      </div>
                      <p className="hz-wh-move-note">السبب: {row.reason}</p>
                      {row.wanted && <p className="hz-wh-move-note">المطلوب: {row.wanted}</p>}
                      {row.decision_note && <p className="hz-wh-move-note">قرار المالك: {row.decision_note}</p>}
                      {state?.is_owner && row.status === 'pending' && (
                        <div className="hz-owner-actions">
                          <FileButton
                            variant="primary"
                            disabled={editBusy === row.id}
                            onClick={async () => {
                              setEditBusy(row.id);
                              try {
                                await decideReportEdit({ id: row.id, approve: true });
                                setReportRequests(await loadReportEditRequests());
                                setReportMsg('اتوافق على الطلب. عدّل الحركة أو الجرد بنفسك من الشاشة.');
                              } catch (problem: any) {
                                setReportMsg(String(problem?.message || problem));
                              }
                              setEditBusy('');
                            }}
                          >
                            {editBusy === row.id ? 'بيتنفذ...' : 'وافق'}
                          </FileButton>
                          <FileButton
                            variant="ghost"
                            disabled={editBusy === row.id}
                            onClick={async () => {
                              setEditBusy(row.id);
                              try {
                                await decideReportEdit({ id: row.id, approve: false });
                                setReportRequests(await loadReportEditRequests());
                                setReportMsg('اترفض الطلب.');
                              } catch (problem: any) {
                                setReportMsg(String(problem?.message || problem));
                              }
                              setEditBusy('');
                            }}
                          >
                            ارفض
                          </FileButton>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
                <div className="hz-owner-table">
                  {report.items.map((item) => (
                    <div className="hz-wh-report-row" key={`${item.name}-${item.unit}`}>
                      <div className="hz-owner-main">
                        <span className="hz-owner-name">{item.name}</span>
                        <span className="hz-owner-meta">{item.unit}</span>
                      </div>
                      <div className="hz-wh-report-cells">
                        <span>أول اليوم <b>{qtyText(item.opening)}</b></span>
                        <span>وارد <b>{qtyText(item.in)}</b></span>
                        <span>منصرف <b>{qtyText(item.out)}</b></span>
                        {item.returned > 0 && <span>مرتجع بإلغاء <b>{qtyText(item.returned)}</b></span>}
                        {item.cancelled > 0 && <span>وارد ملغي <b>{qtyText(item.cancelled)}</b></span>}
                        <span>آخر اليوم <b>{qtyText(item.closing)}</b></span>
                        {item.counted !== null && <span>الجرد <b>{qtyText(item.counted)}</b></span>}
                        {item.variance !== null && (
                          <span>
                            الفرق{' '}
                            <b style={{ color: item.variance === 0 ? '#0f6b5f' : '#a3432a' }}>
                              {item.variance > 0 ? '+' : ''}
                              {qtyText(item.variance)}
                            </b>
                          </span>
                        )}
                      </div>
                      {canWrite && (
                        <div className="hz-wh-count">
                          <input
                            className="hz-input"
                            inputMode="decimal"
                            dir="ltr"
                            placeholder="الجرد"
                            value={counts[item.id] === void 0 ? (item.counted === null ? '' : String(item.counted)) : counts[item.id]}
                            onChange={(event) => setCounts((all) => ({ ...all, [item.id]: event.target.value }))}
                          />
                          <FileButton
                            variant="ghost"
                            disabled={countBusy === item.id}
                            onClick={async () => {
                              const typed = counts[item.id];
                              if (typed === void 0 || String(typed).trim() === '') {
                                setReportMsg('اكتب الكمية اللي عدّيتها الأول.');
                                return;
                              }
                              const value = Number(String(typed).replace(',', '.'));
                              if (!Number.isFinite(value) || value < 0) {
                                setReportMsg('الكمية المجرودة لازم تكون رقم صفر أو أكبر.');
                                return;
                              }
                              setCountBusy(item.id);
                              setReportMsg('');
                              try {
                                await setCount({ itemId: item.id, counted: value, on: report.date });
                                setReport(await loadDailyReport(report.date));
                                setCounts((all) => {
                                  const next = { ...all };
                                  delete next[item.id];
                                  return next;
                                });
                                setReportMsg('اتسجل الجرد، والفرق اتحسب على آخر اليوم.');
                              } catch (problem: any) {
                                setReportMsg(String(problem?.message || problem));
                              }
                              setCountBusy('');
                            }}
                          >
                            {countBusy === item.id ? 'بيتحفظ...' : 'سجّل الجرد'}
                          </FileButton>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
                <div className="hz-actions">
                  <FileButton
                    variant="secondary"
                    disabled={reportBusy === 'pdf'}
                    onClick={async () => {
                      setReportBusy('pdf');
                      setReportMsg('');
                      try {
                        const { buildWarehousePdf, saveBlob } = await import('../lib/warehouseReport');
                        const blob = await buildWarehousePdf(report);
                        const ok = await saveBlob(blob, `مخازن-${report.date}.pdf`);
                        setReportMsg(ok ? 'ملف الـ PDF جاهز في التنزيلات.' : 'المتصفح منع التحميل من هنا.');
                      } catch (problem: any) {
                        setReportMsg(String(problem?.message || problem));
                      }
                      setReportBusy('');
                    }}
                  >
                    {reportBusy === 'pdf' ? 'بيجهز...' : 'تحميل PDF'}
                  </FileButton>
                  <FileButton
                    variant="secondary"
                    disabled={reportBusy === 'xlsx'}
                    onClick={async () => {
                      setReportBusy('xlsx');
                      setReportMsg('');
                      try {
                        const { buildWarehouseXlsx, saveBlob } = await import('../lib/warehouseReport');
                        const blob = await buildWarehouseXlsx(report);
                        const ok = await saveBlob(blob, `مخازن-${report.date}.xlsx`);
                        setReportMsg(ok ? 'ملف الإكسل جاهز في التنزيلات.' : 'المتصفح منع التحميل من هنا.');
                      } catch (problem: any) {
                        setReportMsg(String(problem?.message || problem));
                      }
                      setReportBusy('');
                    }}
                  >
                    {reportBusy === 'xlsx' ? 'بيجهز...' : 'تحميل Excel'}
                  </FileButton>
                </div>
                {reportMsg && <p className="hz-copymsg" role="status">{reportMsg}</p>}
              </>
            )}
          </div>
        )}

        <div className="hz-block">
          <span className="hz-label">مين بيسجل الحركات</span>
          <p className="hz-hint">
            {state?.is_owner
              ? 'إنت المالك: بتسجل الوارد والمنصرف، وبتضيف الأصناف، وبس إنت اللي بتلغي حركة أو توافق على تصحيح. مسؤول المخزن بيسجل الحركات، والمهندس مش بيشوف المخزن خالص.'
              : canWrite
                ? 'إنت مسجل كمسؤول مخزن: بتسجل الوارد والمنصرف وبتضيف الأصناف. أي حركة بتتسجل باسمك ووقتها، ومفيش حد يقدر يعدّلها أو يمسحها — التصحيح بإلغاء من المالك بس.'
                : 'المخزن للمالك ومسؤول المخزن بس. لو محتاج تدخل عليه، كلم المالك يغيّر وظيفتك لمسؤول مخزن.'}
          </p>
        </div>
      </div>
    </FileCard>
  );
}

function AddItemForm({
  busy,
  onSubmit,
  onCancel,
}: {
  busy: boolean;
  onSubmit: (input: { name: string; unit: string; category?: string; minQty?: number | null }) => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState('');
  const [unit, setUnit] = useState('طن');
  const [category, setCategory] = useState('');
  const [minQty, setMinQty] = useState('');
  return (
    <div className="hz-block">
      <span className="hz-label">صنف جديد</span>
      <div className="hz-fields">
        <label className="hz-field hz-field-wide">
          <span className="hz-label">اسم الصنف</span>
          <input className="hz-input" value={name} placeholder="حديد تسليح 12 مم" onChange={(event) => setName(event.target.value)} />
        </label>
      </div>
      <div className="hz-chips" role="group" aria-label="الوحدة">
        {UNITS.map((option) => (
          <button
            type="button"
            className={unit === option ? 'hz-chip is-on' : 'hz-chip'}
            aria-pressed={unit === option}
            onClick={() => setUnit(option)}
            key={option}
          >
            {option}
          </button>
        ))}
      </div>
      <div className="hz-fields">
        <label className="hz-field">
          <span className="hz-label">وحدة تانية</span>
          <input className="hz-input" value={UNITS.includes(unit) ? '' : unit} placeholder="مثال: لفة" onChange={(event) => setUnit(event.target.value)} />
        </label>
        <label className="hz-field">
          <span className="hz-label">حد التنبيه (اختياري)</span>
          <input className="hz-input" inputMode="decimal" dir="ltr" value={minQty} onChange={(event) => setMinQty(event.target.value)} />
        </label>
        <label className="hz-field">
          <span className="hz-label">التصنيف (اختياري)</span>
          <input className="hz-input" value={category} placeholder="حديد / أسمنت" onChange={(event) => setCategory(event.target.value)} />
        </label>
      </div>
      <div className="hz-result-actions">
        <FileButton
          variant="primary"
          disabled={busy}
          onClick={() => onSubmit({ name, unit, category, minQty: minQty ? Number(minQty) : null })}
        >
          {busy ? 'بيتحفظ...' : 'أضف الصنف'}
        </FileButton>
        <FileButton variant="ghost" onClick={onCancel}>إلغاء</FileButton>
      </div>
    </div>
  );
}

function MovementForm({
  kind,
  item,
  engineers,
  places,
  projects,
  currentProject,
  today,
  busy,
  onSubmit,
  onCancel,
}: {
  kind: 'in' | 'out';
  item: WarehouseItem;
  engineers: string[];
  places: string[];
  today: string;
  busy: boolean;
  projects: { id: string; name: string }[];
  currentProject: string;
  onSubmit: (values: { qty: string; engineer: string; place: string; supplier: string; note: string; on: string; projectId: string; price: string }) => void;
  onCancel: () => void;
}) {
  const [qty, setQty] = useState('');
  const [engineer, setEngineer] = useState('');
  const [place, setPlace] = useState('');
  const [supplier, setSupplier] = useState('');
  const [note, setNote] = useState('');
  const [on, setOn] = useState(today);
  // an issue names its project, and a delivery carries the price of its batch:
  // those two are what turn a quantity in the store into a cost on a project
  const [projectId, setProjectId] = useState(currentProject || (projects[0] ? projects[0].id : ''));
  const [price, setPrice] = useState('');
  return (
    <div className="hz-wh-form">
      <span className="hz-label">{kind === 'in' ? `وارد ${item.name}` : `منصرف ${item.name}`}</span>
      <div className="hz-fields">
        <label className="hz-field">
          <span className="hz-label">الكمية ({item.unit})</span>
          <input className="hz-input" inputMode="decimal" dir="ltr" value={qty} placeholder="0.000" onChange={(event) => setQty(event.target.value)} />
        </label>
        <label className="hz-field">
          <span className="hz-label">التاريخ</span>
          <input className="hz-input" dir="ltr" type="date" value={on} onChange={(event) => setOn(event.target.value)} />
        </label>
      </div>
      {kind === 'out' && (
        <div className="hz-fields">
          <label className="hz-field">
            <span className="hz-label">المهندس اللي استلم</span>
            <input className="hz-input" list="hz-wh-engineers" value={engineer} onChange={(event) => setEngineer(event.target.value)} />
            <datalist id="hz-wh-engineers">{engineers.map((name) => <option value={name} key={name} />)}</datalist>
          </label>
          <label className="hz-field">
            <span className="hz-label">مكان الصرف</span>
            <input className="hz-input" list="hz-wh-places" value={place} onChange={(event) => setPlace(event.target.value)} />
            <datalist id="hz-wh-places">{places.map((name) => <option value={name} key={name} />)}</datalist>
          </label>
        </div>
      )}
      {kind === 'out' && (
        <label className="hz-field hz-field-wide">
          <span className="hz-label">المشروع اللي المادة رايحة له</span>
          <select className="hz-input" value={projectId} onChange={(event) => setProjectId(event.target.value)}>
            <option value="">— اختار المشروع —</option>
            {projects.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}
          </select>
        </label>
      )}
      {kind === 'in' && (
        <div className="hz-fields">
          <label className="hz-field">
            <span className="hz-label">المورد (اختياري)</span>
            <input className="hz-input" value={supplier} onChange={(event) => setSupplier(event.target.value)} />
          </label>
          <label className="hz-field">
            <span className="hz-label">سعر الوحدة (ج.م) — سعر الفاتورة</span>
            <input className="hz-input" inputMode="decimal" dir="ltr" value={price} placeholder="اختياري" onChange={(event) => setPrice(event.target.value)} />
          </label>
          <label className="hz-field">
            <span className="hz-label">مكان التوريد (اختياري)</span>
            <input className="hz-input" list="hz-wh-places" value={place} onChange={(event) => setPlace(event.target.value)} />
          </label>
        </div>
      )}
      <label className="hz-field hz-field-wide">
        <span className="hz-label">ملاحظات (اختياري)</span>
        <input className="hz-input" value={note} onChange={(event) => setNote(event.target.value)} />
      </label>
      <div className="hz-result-actions">
        <FileButton
          variant="primary"
          disabled={busy}
          onClick={() => onSubmit({ qty, engineer, place, supplier, note, on, projectId, price })}
        >
          {busy ? 'بيتحفظ...' : 'سجّل الحركة'}
        </FileButton>
        <FileButton variant="ghost" onClick={onCancel}>إلغاء</FileButton>
      </div>
      <p className="hz-hint">
        الحركة بتتسجل باسمك ووقتها، ومفيش حد يقدر يعدّلها أو يمسحها بعد كده. الرصيد بيتحسب من كل الحركات.
      </p>
    </div>
  );
}

function EditItemForm({
  item,
  busy,
  onSubmit,
  onCancel,
  onDelete,
}: {
  item: WarehouseItem;
  busy: boolean;
  onSubmit: (patch: { name: string; unit: string; minQty: number | null; archived: boolean }) => void;
  onCancel: () => void;
  onDelete: () => void;
}) {
  const [name, setName] = useState(item.name);
  const [unit, setUnit] = useState(item.unit);
  const [minQty, setMinQty] = useState(item.min_qty === null ? '' : String(item.min_qty));
  return (
    <div className="hz-wh-form">
      <span className="hz-label">تعديل الصنف</span>
      <div className="hz-fields">
        <label className="hz-field">
          <span className="hz-label">الاسم</span>
          <input className="hz-input" value={name} onChange={(event) => setName(event.target.value)} />
        </label>
        <label className="hz-field">
          <span className="hz-label">الوحدة</span>
          <input className="hz-input" value={unit} onChange={(event) => setUnit(event.target.value)} />
        </label>
        <label className="hz-field">
          <span className="hz-label">حد التنبيه</span>
          <input className="hz-input" dir="ltr" inputMode="decimal" value={minQty} onChange={(event) => setMinQty(event.target.value)} />
        </label>
      </div>
      <div className="hz-result-actions">
        <FileButton variant="primary" disabled={busy} onClick={() => onSubmit({ name, unit, minQty: minQty ? Number(minQty) : null, archived: Boolean(item.archived_at) })}>
          {busy ? 'بيتحفظ...' : 'احفظ'}
        </FileButton>
        <FileButton
          variant="ghost"
          disabled={busy}
          onClick={() => onSubmit({ name, unit, minQty: minQty ? Number(minQty) : null, archived: !item.archived_at })}
        >
          {item.archived_at ? 'رجّعه للمخزن' : 'أرشفة الصنف'}
        </FileButton>
        <FileButton variant="ghost" onClick={onDelete}>
          حذف الصنف
        </FileButton>
        <FileButton variant="ghost" onClick={onCancel}>إلغاء</FileButton>
      </div>
      <p className="hz-hint">تعديل الصنف بيغيّر اسمه أو وحدته بس، ومش بيلمس أي حركة قديمة.</p>
    </div>
  );
}
