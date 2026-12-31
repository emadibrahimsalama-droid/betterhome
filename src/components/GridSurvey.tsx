// The surveyed grid: import an SDR file, choose the grid size and the design
// level, and see the cut and fill of every cell. The plan carries the numbers so
// the site can be checked against the paper before anything is priced.

import { useMemo, useRef, useState } from 'react';
import { gridCalc, fmt } from '../lib/calc';
import { parseSdr, parseDxfBoundary, parseBoundaryText, parseLandXml, boundaryArea } from '../lib/survey';

const SIZES = ['1', '2', '5', '10', '20'];

// A phone keyboard set to numbers often has no minus key, so the sign gets its
// own button: type 3, tap ±, and the design level is -3.
function flipSign(raw: any): string {
  const text = String(raw ?? '').trim();
  if (!text) return '-';
  if (text.startsWith('-')) return text.slice(1);
  if (text.startsWith('+')) return `-${text.slice(1)}`;
  return `-${text}`;
}

export function SurveyImport({ value, onChange }: { value: any; onChange: (patch: any) => void }) {
  const [message, setMessage] = useState('');
  const [pasted, setPasted] = useState('');
  const [boundaryText, setBoundaryText] = useState('');
  const [boundaryEdit, setBoundaryEdit] = useState(false);
  const dragIndex = useRef<number | null>(null);
  const g = gridCalc(value);
  const grid = g.grid;

  const plan = useMemo(() => {
    if (!grid) return null;
    const cellPx = Math.max(14, Math.min(34, Math.floor(560 / Math.max(grid.cols, grid.rows))));
    return { cellPx, width: grid.cols * cellPx, height: grid.rows * cellPx };
  }, [grid]);

  // Reading a picked file on a phone: Blob.text() is missing on older Android
  // WebViews, so fall back to FileReader, and say what went wrong instead of
  // staying quiet.
  function readText(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
      if (typeof file.text === 'function') {
        file.text().then(resolve).catch(() => readWithReader());
        return;
      }
      readWithReader();
      function readWithReader() {
        try {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ''));
          reader.onerror = () => reject(new Error('reader'));
          reader.readAsText(file);
        } catch (error) {
          reject(error instanceof Error ? error : new Error('reader'));
        }
      }
    });
  }

  async function importFile(file: File | null) {
    if (!file) {
      console.info('[SDR] no file was chosen');
      setMessage('مافيش ملف اتختار. لو مفيش نافذة اختيار بتفتح، افتح «الصق محتوى الملف» تحت.');
      return;
    }
    setMessage('');
    console.info('[SDR] chosen', { name: file.name || '(بدون اسم)', type: file.type || '(بدون نوع)', size: file.size });
    try {
      if (!file.size) {
        setMessage('الملف فاضي (0 بايت). جرّب تبعته تاني أو تختاره من مكان تاني.');
        return;
      }
      const text = await readText(file);
      if (!text.trim()) {
        setMessage('الملف اتقرا لكن مافيهوش نص. اتأكد إنه ملف SDR مش صورة أو PDF.');
        return;
      }
      const parsed = parseSdr(text);
      console.info('[SDR] parsed', { points: parsed.points.length, skipped: parsed.skipped, format: parsed.format, firstLine: text.split(/\r?\n/)[0] });
      if (parsed.points.length < 3) {
        const first = (text.split(/\r?\n/).find((line) => line.trim()) || '').slice(0, 60);
        setMessage(
          `الملف اتقرا لكن مافيهوش نقاط SDR صالحة (لقي ${fmt(parsed.points.length, 0)} نقطة). أول سطر في الملف: «${first}». ` +
            'المطلوب سطور بتبدأ بـ 08TP وفيها رقم النقطة والإحداثي والمنسوب.',
        );
        return;
      }
      onChange({
        survey: parsed.points,
        surveyName: file.name || 'ملف بدون اسم',
        design: '',
        gridSize: value.gridSize || '5',
        surveyControl: parsed.control.map((point) => point.id),
      });
      const control = parsed.control.length
        ? ` · ${fmt(parsed.control.length, 0)} نقطة منسوبها 0.000 (نقاط تحكم) اتستبعدت من السطح`
        : '';
      setMessage(`اتقرأ ${fmt(parsed.points.length, 0)} نقطة من ${file.name || 'ملف بدون اسم'}${parsed.skipped ? ` · ${fmt(parsed.skipped, 0)} سطر اتخطى` : ''}${control}.`);
    } catch (error) {
      console.error('[SDR] read failed', error);
      setMessage('مش قادر أقرا الملف ده من المتصفح. جرّب تنزّله على الجهاز تاني، أو افتح «الصق محتوى الملف» تحت والصق الكلام.');
    }
  }

  function importText(text: string) {
    setMessage('');
    const parsed = parseSdr(text);
    console.info('[SDR] pasted text parsed', { points: parsed.points.length, skipped: parsed.skipped });
    if (parsed.points.length < 3) {
      setMessage(`الكلام الملصوق مافيهوش نقاط SDR صالحة (لقي ${fmt(parsed.points.length, 0)} نقطة).`);
      return;
    }
    onChange({ survey: parsed.points, surveyName: 'نص ملصوق', design: '', gridSize: value.gridSize || '5' });
    setMessage(`اتقرأ ${fmt(parsed.points.length, 0)} نقطة من النص الملصوق.`);
  }

  function applyBoundary(points: Array<{ e: number; n: number }>, source: string) {
    if (points.length < 3) {
      setMessage(`${source}: مالقيتش حدود صالحة (لقي ${fmt(points.length, 0)} نقطة). الحدود محتاجة ٣ نقاط على الأقل.`);
      return;
    }
    const area = boundaryArea(points);
    onChange({ boundary: points, boundaryName: source });
    setMessage(`${source}: حدود الموقع اتقرأت — ${fmt(points.length, 0)} نقطة · المساحة ${fmt(area, 0)} م².`);
  }

  async function importBoundaryFile(file: File | null) {
    if (!file) return;
    try {
      const text = await readText(file);
      const points = parseDxfBoundary(text);
      applyBoundary(points, file.name || 'DXF');
    } catch (error) {
      console.error('[SDR] boundary read failed', error);
      setMessage('مش قادر أقرا ملف الحدود ده. جرّب تصدّره DXF تاني، أو الصق نقاط الحدود تحت.');
    }
  }

  // A point on the plan maps straight back to a coordinate: the grid already
  // knows its origin, its size and how many pixels a cell gets.
  function planPoint(event: React.PointerEvent<SVGSVGElement | SVGCircleElement>) {
    const target = event.currentTarget as any;
    const svg: SVGSVGElement = target.ownerSVGElement || target;
    const rect = svg.getBoundingClientRect();
    if (!grid || !plan) return null;
    const x = ((event.clientX - rect.left) / rect.width) * plan.width;
    const y = ((event.clientY - rect.top) / rect.height) * plan.height;
    const e = grid.originE + (x / plan.cellPx) * grid.size;
    const n = grid.originN + (grid.rows - y / plan.cellPx) * grid.size;
    return { e: Math.round(e * 100) / 100, n: Math.round(n * 100) / 100 };
  }

  function addCorner(event: React.PointerEvent<SVGSVGElement>) {
    if (!boundaryEdit) return;
    const point = planPoint(event);
    if (!point) return;
    onChange({ boundary: [...(g.boundary || []), point], boundaryName: 'مرسومة في البرنامج' });
  }

  function moveCorner(event: React.PointerEvent<SVGSVGElement>) {
    if (dragIndex.current === null) return;
    const point = planPoint(event);
    if (!point) return;
    const next = (g.boundary || []).slice();
    next[dragIndex.current] = point;
    onChange({ boundary: next, boundaryName: 'مرسومة في البرنامج' });
  }

  async function importSurfaceFile(file: File | null) {
    if (!file) return;
    try {
      const text = await readText(file);
      const surface = parseLandXml(text, g.points && g.points.length ? g.points : undefined);
      if (!surface) {
        setMessage('الملف ده مش LandXML فيه سطح TIN. من Civil 3D: اختار السطح، وبعدين Output ← Export LandXML.');
        return;
      }
      onChange({
        survey: surface.points,
        surveyName: file.name || 'LandXML',
        surfaceFaces: surface.faces,
        surfaceName: surface.name,
        boundary: surface.boundary,
        boundaryName: surface.boundary.length ? `${surface.name} (LandXML)` : '',
        surveyControl: [],
      });
      setMessage(
        `سطح «${surface.name}»: ${fmt(surface.points.length, 0)} نقطة و${fmt(surface.faces.length, 0)} مثلث` +
          `${surface.boundary.length ? ` · حدود الموقع ${fmt(surface.boundary.length, 0)} نقطة` : ' · الملف مافيهوش حدود، فالحساب على امتداد السطح'}` +
          `. الإحداثيات اتقرأت ${surface.order === 'NEZ' ? 'شمال ثم شرق' : 'شرق ثم شمال'}.`,
      );
    } catch (error) {
      console.error('[SDR] landxml read failed', error);
      setMessage('مش قادر أقرا ملف الـ LandXML ده. جرّب تصدّره من Civil 3D تاني.');
    }
  }

  return (
    <div className="hz-survey">
      <span className="hz-label">الرفع المساحي (SDR)</span>
      <div className="hz-survey-import">
        <label className="hz-file-btn">
          استورد ملف SDR
          <input
            type="file"
            onChange={(event) => {
              const picked = event.target.files && event.target.files[0] ? event.target.files[0] : null;
              void importFile(picked);
              // clearing the value lets the same file be picked again; the File
              // object above is already held, so the read is not affected
              window.setTimeout(() => { event.target.value = ''; }, 0);
            }}
          />
        </label>
        <label className="hz-file-btn">
          استورد LandXML
          <input
            type="file"
            onChange={(event) => {
              const picked = event.target.files && event.target.files[0] ? event.target.files[0] : null;
              void importSurfaceFile(picked);
              window.setTimeout(() => { event.target.value = ''; }, 0);
            }}
          />
        </label>
        {g.points.length > 0 && (
          <button type="button" className="hz-account-out" onClick={() => { onChange({ survey: [], surveyName: '', design: '', boundary: [], boundaryName: '' }); setMessage(''); }}>
            امسح الرفع
          </button>
        )}
        {value.surveyName && <span className="hz-hint hz-survey-name" dir="ltr">{value.surveyName}</span>}
      </div>
      {message && <p className="hz-copymsg" role="status">{message}</p>}

      <details className="hz-survey-paste">
        <summary>الصق محتوى الملف</summary>
        <textarea
          className="hz-text"
          rows={6}
          dir="ltr"
          value={pasted}
          onChange={(event) => setPasted(event.target.value)}
          placeholder={'00NMSDR33 ...\n08TP   1  683155.546  805485.025  2.038'}
        />
        <button type="button" className="hz-projects-btn" onClick={() => importText(pasted)}>اقرأ النص</button>
        <span className="hz-hint">
          لو نافذة اختيار الملف مش بتفتح على الموبايل: افتح ملف SDR بأي برنامج نصوص، انسخ الكلام كله، والصقه هنا.
        </span>
      </details>

      {g.survey && g.bounds && (
        <>
          <div className="hz-survey-facts">
            <span>النقاط <b>{fmt(g.points.length, 0)}</b></span>
            <span>الامتداد <b dir="ltr">{fmt(g.bounds.maxE - g.bounds.minE, 1)} × {fmt(g.bounds.maxN - g.bounds.minN, 1)}</b> م</span>
            <span>المناسيب <b dir="ltr">{fmt(g.bounds.minZ, 3)} – {fmt(g.bounds.maxZ, 3)}</b> م</span>
            <span>المتوسط <b>{fmt(g.bounds.avgZ, 3)}</b> م</span>
            {(value.surveyControl || []).length > 0 && (
              <span>نقاط تحكم بدون منسوب <b>{fmt((value.surveyControl || []).length, 0)}</b></span>
            )}
            {(value.surfaceFaces || []).length > 0 && (
              <span>مثلثات السطح <b>{fmt((value.surfaceFaces || []).length, 0)}</b></span>
            )}
          </div>
          {(value.surveyControl || []).length > 0 && (
            <p className="hz-hint" dir="auto">
              نقاط منسوبها 0.000 ({(value.surveyControl || []).join('، ')}) اتستبعدت من السطح ومن المتوسط: دي نقاط تحكم من غير منسوب، ولو اتحسبت صفر كانت هتشد الأرض لتحت.
            </p>
          )}

          <div className="hz-fields hz-survey-controls">
            <label className="hz-field">
              <span className="hz-label">مقاس الشبكة (م)</span>
              <select className="hz-input" value={value.gridSize || '5'} onChange={(event) => onChange({ gridSize: event.target.value })}>
                {SIZES.map((size) => (
                  <option value={size} key={size}>{size}</option>
                ))}
              </select>
            </label>
            <label className="hz-field">
              <span className="hz-label">منسوب التصميم (م)</span>
              <span className="hz-design-row">
                <input
                  className="hz-input"
                  inputMode="decimal"
                  dir="ltr"
                  value={value.design ?? ''}
                  placeholder={fmt(g.bounds.avgZ, 3)}
                  onChange={(event) => onChange({ design: event.target.value })}
                />
                <button
                  type="button"
                  className="hz-account-out hz-design-sign"
                  aria-label="اقلب إشارة المنسوب"
                  title="سالب / موجب"
                  onClick={() => onChange({ design: flipSign(value.design) })}
                >
                  ±
                </button>
              </span>
            </label>
          </div>
          <p className="hz-hint">لو الكيبورد مافيهوش علامة سالب، اكتب 3 وبعدين اضغط ± يبقى ‎-3.</p>

          <div className="hz-survey-boundary">
            <span className="hz-label">حدود الموقع (بولي لاين)</span>
            <div className="hz-survey-import">
              <label className="hz-file-btn">
                استورد حدود DXF
                <input
                  type="file"
                  onChange={(event) => {
                    const picked = event.target.files && event.target.files[0] ? event.target.files[0] : null;
                    void importBoundaryFile(picked);
                    window.setTimeout(() => { event.target.value = ''; }, 0);
                  }}
                />
              </label>
              {g.boundary.length > 0 && (
                <button type="button" className="hz-account-out" onClick={() => { onChange({ boundary: [], boundaryName: '' }); setMessage('حدود الموقع اتشالت: الأرقام رجعت على امتداد نقاط الرفع.'); }}>
                  امسح الحدود
                </button>
              )}
              {value.boundaryName && <span className="hz-hint hz-survey-name" dir="ltr">{value.boundaryName}</span>}
            </div>
            <details className="hz-survey-paste">
              <summary>الصق نقاط الحدود</summary>
              <textarea
                className="hz-text"
                rows={5}
                dir="ltr"
                value={boundaryText}
                onChange={(event) => setBoundaryText(event.target.value)}
                placeholder={'682520 805010\n682700 805010\n682700 805240\n682520 805240'}
              />
              <button type="button" className="hz-projects-btn" onClick={() => applyBoundary(parseBoundaryText(boundaryText), 'النقاط الملصوقة')}>اقرأ الحدود</button>
              <span className="hz-hint">كل سطر: الإحداثي الأول وبعده الثاني، بينهم مسافة أو فاصلة. الترتيب هو ترتيب الدورة حول الموقع.</span>
            </details>
            {g.boundary.length > 0 && (
              <p className="hz-hint">
                حدود الموقع: <b>{fmt(g.boundary.length, 0)}</b> نقطة · مساحة الحدود <b>{fmt(g.boundaryArea, 0)}</b> م²
              </p>
            )}
          </div>
          <div className="hz-survey-actions">
            <button type="button" className="hz-account-out" onClick={() => onChange({ design: String(Number(g.bounds!.avgZ.toFixed(3))) })}>
              منسوب التصميم = متوسط الرفع
            </button>
            <button type="button" className="hz-account-out" onClick={() => onChange({ design: String(Number(g.bounds!.minZ.toFixed(3))) })}>
              أقل منسوب
            </button>
            <button type="button" className="hz-account-out" onClick={() => onChange({ design: String(Number(g.bounds!.maxZ.toFixed(3))) })}>
              أعلى منسوب
            </button>
          </div>

          <div className="hz-grid-out hz-survey-out">
            <span>المساحة <b>{fmt(g.area, 0)}</b> م²</span>
            <span>حفر <b>{fmt(g.cut, 2)}</b> م³</span>
            <span>ردم <b>{fmt(g.fill, 2)}</b> م³</span>
            <span>{g.net >= 0 ? 'حفر صافي' : 'ردم صافي'} <b>{fmt(Math.abs(g.net), 2)}</b> م³</span>
          </div>

          {g.bounded ? (
            <p className="hz-hint">
              الحساب بطريقة TIN: سطح مثلثات من النقاط مقصوص على حدود الموقع، والحجم بينه وبين منسوب التصميم — نفس طريقة Civil 3D.
            </p>
          ) : (
            <p className="hz-survey-warn" role="status">
              مافيش حدود موقع محددة: الأرقام دي على امتداد نقاط الرفع، مش على حدود الموقع. لو الرفع فيه نقاط برّه الأرض،
              استورد حدود الموقع (DXF) أو الصق نقاطها فوق، والأرقام هتتقص على الأرض بس.
            </p>
          )}

          <details className="hz-survey-ref">
            <summary>أرقام المرجع من Civil 3D (اختياري)</summary>
            <div className="hz-fields">
              <label className="hz-field">
                <span className="hz-label">المساحة (م²)</span>
                <input className="hz-input" inputMode="decimal" dir="ltr" value={value.refArea ?? ''} onChange={(event) => onChange({ refArea: event.target.value })} placeholder="7473.09" />
              </label>
              <label className="hz-field">
                <span className="hz-label">الحفر (م³)</span>
                <input className="hz-input" inputMode="decimal" dir="ltr" value={value.refCut ?? ''} onChange={(event) => onChange({ refCut: event.target.value })} placeholder="66970.10" />
              </label>
              <label className="hz-field">
                <span className="hz-label">الردم (م³)</span>
                <input className="hz-input" inputMode="decimal" dir="ltr" value={value.refFill ?? ''} onChange={(event) => onChange({ refFill: event.target.value })} placeholder="0" />
              </label>
            </div>
            {(() => {
              const rows = [
                { label: 'المساحة', ours: g.area, theirs: Number(value.refArea) },
                { label: 'الحفر', ours: g.cut, theirs: Number(value.refCut) },
                { label: 'الردم', ours: g.fill, theirs: Number(value.refFill) },
              ].filter((row) => Number.isFinite(row.theirs) && row.theirs !== 0);
              if (!rows.length) return <p className="hz-hint">اكتب أرقام المرجع وهنقارنها بأرقامنا ونقول الفرق في المية.</p>;
              return (
                <div className="hz-survey-out">
                  {rows.map((row) => {
                    const percent = ((row.ours - row.theirs) / row.theirs) * 100;
                    const near = Math.abs(percent) <= 1;
                    return (
                      <span key={row.label}>
                        {row.label}: عندنا <b>{fmt(row.ours, 2)}</b> · المرجع <b dir="ltr">{fmt(row.theirs, 2)}</b> · الفرق{' '}
                        <b dir="ltr" style={{ color: near ? '#0f6b5f' : '#a33b3b' }}>
                          {percent >= 0 ? '+' : ''}{percent.toFixed(2)}%
                        </b>
                      </span>
                    );
                  })}
                </div>
              );
            })()}
          </details>

          <p className="hz-hint">
            تقدير بالشبكة (تقريبي للمراجعة): الخلايا <b>{fmt(g.cells, 0)}</b> من <b>{fmt(g.cells + g.cellsOutside, 0)}</b> ·
            المساحة <b>{fmt(g.gridArea, 0)}</b> م² · حفر <b>{fmt(g.gridCut, 2)}</b> م³ · ردم <b>{fmt(g.gridFill, 2)}</b> م³.
          </p>

          {grid && plan && (
            <div className="hz-plan-wrap">
              <div className="hz-survey-actions">
                <button type="button" className="hz-projects-btn" onClick={() => setBoundaryEdit((open) => !open)}>
                  {boundaryEdit ? 'خلصت الرسم' : 'ارسم حدود الموقع'}
                </button>
                {boundaryEdit && (
                  <button
                    type="button"
                    className="hz-account-out"
                    onClick={() => {
                      const next = (g.boundary || []).slice(0, -1);
                      onChange({ boundary: next, boundaryName: next.length ? 'مرسومة في البرنامج' : '' });
                    }}
                  >
                    امسح آخر نقطة
                  </button>
                )}
                {boundaryEdit && <span className="hz-hint">دوس على الرسم يضيف ركن، واسحب أي ركن يتحرك.</span>}
              </div>
              <svg
                className={`hz-plan${boundaryEdit ? ' is-editing' : ''}`}
                viewBox={`0 0 ${plan.width} ${plan.height}`}
                width={plan.width}
                height={plan.height}
                role="img"
                aria-label="مخطط الشبكة بالحفر والردم"
                onPointerDown={addCorner}
                onPointerMove={moveCorner}
                onPointerUp={() => { dragIndex.current = null; }}
                onPointerLeave={() => { dragIndex.current = null; }}
              >
                {grid.cells.map((cell) => {
                  const x = cell.i * plan.cellPx;
                  const y = (grid.rows - 1 - cell.j) * plan.cellPx;
                  const fillColor = !cell.inside
                    ? '#efe9e1'
                    : cell.cut > 0
                      ? `rgba(196, 90, 44, ${0.12 + 0.5 * (grid.maxCut ? cell.cut / grid.maxCut : 0)})`
                      : cell.fill > 0
                        ? `rgba(52, 96, 150, ${0.12 + 0.5 * (grid.maxFill ? cell.fill / grid.maxFill : 0)})`
                        : '#f7f2ea';
                  // no minus signs in the plan: the colour says which one it is
                  const value = cell.inside ? (cell.cut > 0 ? cell.cut : cell.fill) : null;
                  const isCut = cell.cut > 0;
                  const showNumber = plan.cellPx >= 24;
                  return (
                    <g key={`${cell.i}-${cell.j}`}>
                      <rect x={x} y={y} width={plan.cellPx} height={plan.cellPx} fill={fillColor} stroke="#d9cfc2" strokeWidth={0.5} />
                      {showNumber && value !== null && (
                        <text x={x + plan.cellPx / 2} y={y + plan.cellPx / 2 + 3} textAnchor="middle" fontSize={plan.cellPx * 0.32} fill="#4a3a2c">
                          {Math.abs(value) < 0.05 ? '0' : `${isCut ? '+' : ''}${fmt(value, 1)}`}
                        </text>
                      )}
                      {showNumber && value === null && (
                        <text x={x + plan.cellPx / 2} y={y + plan.cellPx / 2 + 3} textAnchor="middle" fontSize={plan.cellPx * 0.32} fill="#b9a89a">
                          —
                        </text>
                      )}
                    </g>
                  );
                })}
                {boundaryEdit &&
                  (g.boundary || []).map((point, index) => (
                    <circle
                      key={`corner-${index}`}
                      cx={((point.e - grid.originE) / grid.size) * plan.cellPx}
                      cy={(grid.rows - (point.n - grid.originN) / grid.size) * plan.cellPx}
                      r={Math.max(6, plan.cellPx * 0.35)}
                      fill="#7a2f2f"
                      stroke="#fffdf9"
                      strokeWidth={2}
                      style={{ cursor: 'grab' }}
                      onPointerDown={(event) => {
                        event.stopPropagation();
                        dragIndex.current = index;
                      }}
                    />
                  ))}
                {grid.boundary && grid.boundary.length >= 3 && (
                  <polygon
                    points={grid.boundary
                      .map((point) => `${(((point.e - grid.originE) / grid.size) * plan.cellPx).toFixed(1)},${((grid.rows - (point.n - grid.originN) / grid.size) * plan.cellPx).toFixed(1)}`)
                      .join(' ')}
                    fill="none"
                    stroke="#7a2f2f"
                    strokeWidth={Math.max(1.4, plan.cellPx * 0.09)}
                    strokeLinejoin="round"
                  />
                )}
              </svg>
              <p className="hz-hint">
                البرتقالي حفر والأزرق ردم، والرقم كمية الخانة بالمتر المكعب. الخانات الرمادية برّه حدود الرفع.
                كل خانة {fmt(g.size, 0)} × {fmt(g.size, 0)} م = {fmt(g.size * g.size, 0)} م².
              </p>
            </div>
          )}

          <details className="hz-survey-table">
            <summary>جدول الخانات ({fmt(g.cells + g.cellsOutside, 0)})</summary>
            <div className="hz-survey-scroll">
              <table dir="ltr">
                <thead>
                  <tr>
                    <th>E</th>
                    <th>N</th>
                    <th>ground</th>
                    <th>cut m³</th>
                    <th>fill m³</th>
                  </tr>
                </thead>
                <tbody>
                  {grid.cells.map((cell) => (
                    <tr key={`${cell.i}-${cell.j}`} className={cell.inside ? undefined : 'is-out'}>
                      <td>{fmt(cell.e, 2)}</td>
                      <td>{fmt(cell.n, 2)}</td>
                      <td>{cell.ground === null ? '—' : fmt(cell.ground, 3)}</td>
                      <td>{cell.cut > 0 ? fmt(cell.cut, 2) : ''}</td>
                      <td>{cell.fill > 0 ? fmt(cell.fill, 2) : ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </>
      )}
    </div>
  );
}
