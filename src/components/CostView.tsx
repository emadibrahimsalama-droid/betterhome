// التكلفة الفعلية قصاد المقايسة، لكل مشروع.
//
// المقايسة هي الإجمالي المحفوظ على المشروع زي ما البرنامج حسبه. الفعلي هو اللي
// حصل بالفعل: مواد خرجت من المخزن للمشروع بسعر الدفعة اللي خرجت منها، ومصنعية
// مسجلة، ومصاريف مسجلة. الأرقام بتتحسب في قاعدة البيانات (0032) عشان الشاشة
// متبقاش بتحسب فلوس بنفسها.

import { useEffect, useMemo, useState } from 'react';
import { FileButton, FileCard } from '../ui/FileKit';
import {
  addProjectExpense,
  deleteProjectExpense,
  fetchProjectCost,
  fetchProjectCosts,
  loadProjectExpenses,
  type ProjectCost,
  type ProjectCostRow,
  type ProjectExpense,
} from '../data/cost';
import { arError } from '../lib/errors';

function moneyText(value: number | null | undefined): string {
  const n = Number(value) || 0;
  return n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function qtyText(value: number): string {
  const n = Number(value) || 0;
  return (Math.round(n * 1000) / 1000).toLocaleString('en-US', { maximumFractionDigits: 3 });
}

function diffText(value: number): string {
  const n = Number(value) || 0;
  return `${n > 0 ? '+' : ''}${moneyText(n)}`;
}

function pctText(value: number | null): string {
  if (value === null || value === void 0) return '—';
  return `${value > 0 ? '+' : ''}${value.toFixed(2)}%`;
}

function today(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export function CostView({ onClose }: { onClose: () => void }) {
  const [rows, setRows] = useState<ProjectCostRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState('');
  const [openId, setOpenId] = useState('');
  const [cost, setCost] = useState<ProjectCost | null>(null);
  const [expenses, setExpenses] = useState<ProjectExpense[]>([]);

  async function loadList() {
    try {
      const list = await fetchProjectCosts();
      setRows(list);
      setError('');
    } catch (problem: any) {
      setError(arError(problem));
    } finally {
      setLoading(false);
    }
  }

  async function loadOne(id: string) {
    setBusy('open');
    try {
      const [detail, spent] = await Promise.all([fetchProjectCost(id), loadProjectExpenses(id)]);
      setCost(detail);
      setExpenses(spent);
      setError('');
    } catch (problem: any) {
      setCost(null);
      setExpenses([]);
      setError(arError(problem));
    }
    setBusy('');
  }

  useEffect(() => {
    void loadList();
  }, []);

  function open(projectId: string) {
    setOpenId(projectId);
    setNote('');
    setCost(null);
    setExpenses([]);
    void loadOne(projectId);
  }

  async function afterChange(message: string) {
    setNote(message);
    if (openId) await loadOne(openId);
    await loadList();
  }

  const current = useMemo(() => rows.find((row) => row.id === openId) || null, [rows, openId]);

  if (loading) {
    return (
      <FileCard lang="ar" dir="rtl">
        <div className="hz-owner">
          <div className="hz-owner-head">
            <span className="hz-owner-title">التكلفة الفعلية</span>
            <FileButton variant="ghost" onClick={onClose}>رجوع للحصر</FileButton>
          </div>
          <p className="hz-hint">بيحمّل التكاليف...</p>
        </div>
      </FileCard>
    );
  }

  if (openId) {
    return (
      <FileCard lang="ar" dir="rtl">
        <div className="hz-owner">
          <div className="hz-owner-head">
            <div>
              <span className="hz-owner-title">{current ? current.name : 'المشروع'}</span>
              <span className="hz-owner-org">التكلفة الفعلية قصاد المقايسة</span>
            </div>
            <FileButton variant="ghost" onClick={() => { setOpenId(''); setCost(null); setNote(''); }}>رجوع للمشاريع</FileButton>
          </div>

          {error && <p className="hz-note is-warn">{error}</p>}
          {note && <p className="hz-note">{note}</p>}
          {busy === 'open' && <p className="hz-hint">بيجيب أرقام المشروع...</p>}

          {cost && (
            <>
              <div className="hz-wh-summary">
                <div className="hz-wh-stat">
                  <span>المقايسة</span>
                  <b dir="ltr">{moneyText(cost.takeoff)}</b>
                </div>
                <div className="hz-wh-stat">
                  <span>الفعلي</span>
                  <b dir="ltr">{moneyText(cost.actual)}</b>
                </div>
                <div className={`hz-wh-stat ${cost.difference > 0 ? 'is-low' : ''}`}>
                  <span>الفرق (الفعلي − المقايسة)</span>
                  <b dir="ltr">{diffText(cost.difference)}</b>
                </div>
                <div className={`hz-wh-stat ${cost.difference > 0 ? 'is-low' : ''}`}>
                  <span>الفرق %</span>
                  <b dir="ltr">{pctText(cost.percent)}</b>
                </div>
              </div>

              <div className="hz-wh-figures">
                <span>مواد من المخزن: <b dir="ltr">{moneyText(cost.material)}</b></span>
                <span>مصنعية مسجلة: <b dir="ltr">{moneyText(cost.labour)}</b></span>
                <span>مصاريف مسجلة: <b dir="ltr">{moneyText(cost.expenses)}</b></span>
              </div>

              {cost.unpriced_issues > 0 && (
                <p className="hz-note is-warn">
                  في {cost.unpriced_issues} صرف مواد من غير سعر (لا سعر فاتورة ولا سعر محفوظ للصنف)، محسوبين بصفر في الفعلي. حدّد سعر الصنف أو سعر الفاتورة من المخازن.
                </p>
              )}
              {cost.unlinked_issues > 0 && (
                <p className="hz-note is-warn">
                  في {cost.unlinked_issues} صرف في المخزن من غير مشروع، مش محسوب في الفعلي. لو يخص المشروع ده، اربطه من المخازن.
                </p>
              )}

              <div className="hz-cost-table is-items">
                <div className="hz-cost-head">
                  <span>الصنف</span>
                  <span>الكمية</span>
                  <span>التكلفة</span>
                </div>
                {cost.items.length === 0 && <p className="hz-hint">مفيش مواد اتصرفت للمشروع ده لسه.</p>}
                {cost.items.map((row) => (
                  <div className="hz-cost-row" key={`${row.item}-${row.unit}`}>
                    <span>{row.item}</span>
                    <span dir="ltr">{qtyText(row.qty)} {row.unit}</span>
                    <span dir="ltr">{moneyText(row.cost)}</span>
                  </div>
                ))}
              </div>

              <ExpenseBlock
                projectId={openId}
                expenses={expenses}
                onChanged={afterChange}
                busy={busy}
                setBusy={setBusy}
              />
            </>
          )}
        </div>
      </FileCard>
    );
  }

  return (
    <FileCard lang="ar" dir="rtl">
      <div className="hz-owner">
        <div className="hz-owner-head">
          <div>
            <span className="hz-owner-title">التكلفة الفعلية</span>
            <span className="hz-owner-org">المقايسة قصاد اللي اتصرف فعلاً</span>
          </div>
          <FileButton variant="ghost" onClick={onClose}>رجوع للحصر</FileButton>
        </div>

        {error && <p className="hz-note is-warn">{error}</p>}
        {rows.length === 0 && <p className="hz-hint">مفيش مشاريع لسه.</p>}

        {rows.length > 0 && (
          <div className="hz-cost-table is-list">
            <div className="hz-cost-head">
              <span>المشروع</span>
              <span>المقايسة</span>
              <span>الفعلي</span>
              <span>الفرق</span>
              <span>%</span>
            </div>
            {rows.map((row) => {
              const diff = (Number(row.actual) || 0) - (Number(row.takeoff) || 0);
              const pct = Number(row.takeoff) > 0 ? (diff / Number(row.takeoff)) * 100 : null;
              return (
                <button
                  type="button"
                  className={`hz-cost-row is-link ${diff > 0 ? 'is-over' : ''}`}
                  key={row.id}
                  onClick={() => open(row.id)}
                >
                  <span className="hz-cost-cell is-name">{row.name}</span>
                  <span className="hz-cost-cell"><i className="hz-cost-lbl">المقايسة</i><b dir="ltr">{moneyText(row.takeoff)}</b></span>
                  <span className="hz-cost-cell"><i className="hz-cost-lbl">الفعلي</i><b dir="ltr">{moneyText(row.actual)}</b></span>
                  <span className="hz-cost-cell"><i className="hz-cost-lbl">الفرق</i><b dir="ltr">{diffText(diff)}</b></span>
                  <span className="hz-cost-cell"><i className="hz-cost-lbl">النسبة</i><b dir="ltr">{pctText(pct)}</b></span>
                </button>
              );
            })}
          </div>
        )}
        <p className="hz-hint">
          الفعلي = مواد خرجت من المخزن للمشروع بسعر الدفعة اللي خرجت منها + المصنعية المسجلة + المصاريف المسجلة.
          المقايسة هي الإجمالي المحفوظ على المشروع.
        </p>
      </div>
    </FileCard>
  );
}

function ExpenseBlock({
  projectId,
  expenses,
  onChanged,
  busy,
  setBusy,
}: {
  projectId: string;
  expenses: ProjectExpense[];
  onChanged: (message: string) => Promise<void>;
  busy: string;
  setBusy: (value: string) => void;
}) {
  // قيد واحد بسيط: التاريخ، البيان، المدفوع له، والمبلغ. المصنعية والمصروف
  // الاتنين بيتسجلوا كده، والفرق بس في اسم النوع اللي بيظهر في التقرير.
  const [kind, setKind] = useState<'labour' | 'expense'>('labour');
  const [label, setLabel] = useState('');
  const [paidTo, setPaidTo] = useState('');
  const [amount, setAmount] = useState('');
  const [spentOn, setSpentOn] = useState(today());
  const [note, setNote] = useState('');
  const [msg, setMsg] = useState('');

  async function submit() {
    const value = Number(String(amount).replace(',', '.'));
    if (!label.trim()) { setMsg('اكتب البيان: القيد ده عن إيه'); return; }
    if (!Number.isFinite(value) || value <= 0) { setMsg('اكتب مبلغ أكبر من صفر'); return; }
    setMsg('');
    setBusy('add');
    try {
      await addProjectExpense({
        projectId,
        kind,
        label,
        paidTo,
        amount: value,
        spentOn,
        note,
      });
      setLabel('');
      setPaidTo('');
      setAmount('');
      setNote('');
      await onChanged(`اتسجل ${kind === 'labour' ? 'مصنعية' : 'مصروف'} بمبلغ ${moneyText(value)} ج.م`);
    } catch (problem: any) {
      setMsg(arError(problem));
    }
    setBusy('');
  }

  async function remove(row: ProjectExpense) {
    setBusy('del');
    try {
      await deleteProjectExpense(row.id);
      await onChanged('اتحذف القيد');
    } catch (problem: any) {
      await onChanged(arError(problem));
    }
    setBusy('');
  }

  return (
    <div className="hz-wh-form">
      <span className="hz-label">مصنعية ومصاريف المشروع</span>

      <div className="hz-cost-entries">
        {expenses.length === 0 && <p className="hz-hint">مفيش قيود مسجلة للمشروع ده.</p>}
        {expenses.map((row) => (
          <div className="hz-cost-entry" key={row.id}>
            <div className="hz-cost-entry-head">
              <span className="hz-cost-entry-label">{row.label}{row.note ? ` · ${row.note}` : ''}</span>
              <b dir="ltr">{moneyText(row.amount)}</b>
            </div>
            <div className="hz-cost-entry-meta">
              <span>{row.kind === 'labour' ? 'مصنعية' : 'مصروف'}</span>
              {row.paid_to && <span>مدفوع له: {row.paid_to}</span>}
              <span dir="ltr">{row.spent_on}</span>
              <FileButton variant="ghost" disabled={busy === 'del'} onClick={() => void remove(row)}>حذف</FileButton>
            </div>
          </div>
        ))}
      </div>

      <div className="hz-fields">
        <label className="hz-field">
          <span className="hz-label">النوع</span>
          <select className="hz-input" value={kind} onChange={(event) => setKind(event.target.value as 'labour' | 'expense')}>
            <option value="labour">مصنعية</option>
            <option value="expense">مصروف</option>
          </select>
        </label>
        <label className="hz-field">
          <span className="hz-label">التاريخ</span>
          <input className="hz-input" dir="ltr" type="date" value={spentOn} onChange={(event) => setSpentOn(event.target.value)} />
        </label>
      </div>

      <div className="hz-fields">
        <label className="hz-field hz-field-wide">
          <span className="hz-label">{kind === 'labour' ? 'البيان (العمل اللي اتعمل)' : 'البيان (المصروف)'}</span>
          <input className="hz-input" value={label} onChange={(event) => setLabel(event.target.value)} placeholder={kind === 'labour' ? 'نجارة الدور الأول، محارة الواجهة، ...' : 'نقل، إيجار معدات، ...'} />
        </label>
        <label className="hz-field">
          <span className="hz-label">المدفوع له (اختياري)</span>
          <input className="hz-input" value={paidTo} onChange={(event) => setPaidTo(event.target.value)} placeholder="اسم المقاول أو الشركة" />
        </label>
        <label className="hz-field">
          <span className="hz-label">المبلغ (ج.م)</span>
          <input className="hz-input" inputMode="decimal" dir="ltr" value={amount} onChange={(event) => setAmount(event.target.value)} />
        </label>
      </div>

      <label className="hz-field hz-field-wide">
        <span className="hz-label">ملاحظات (اختياري)</span>
        <input className="hz-input" value={note} onChange={(event) => setNote(event.target.value)} />
      </label>

      {msg && <p className="hz-note is-warn">{msg}</p>}

      <div className="hz-result-actions">
        <FileButton variant="primary" disabled={busy === 'add'} onClick={() => void submit()}>
          {busy === 'add' ? 'بيتحفظ...' : 'سجّل القيد'}
        </FileButton>
      </div>
      <p className="hz-hint">
        القيد بيتسجل باسمك ووقته، ويدخل في التكلفة الفعلية للمشروع. الحذف متاح للي سجّله أو للمدير.
      </p>
    </div>
  );
}
