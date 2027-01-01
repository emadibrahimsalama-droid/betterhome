// The company store: items, their movements and the balances the database
// computes. Nothing here can edit or delete a movement; a correction is a void
// that the database only accepts from the owner.

import { supabase, isConfigured } from './supabase';

export interface WarehouseItem {
  id: string;
  name: string;
  unit: string;
  category: string | null;
  min_qty: number | null;
  archived_at: string | null;
  delivered: number;
  issued: number;
  returned: number;
  cancelled: number;
  remaining: number;
  movements: number;
  last_movement_at: string | null;
  // the price stored on the item, used for a delivery entered without one
  price?: number | null;
}

export interface WarehouseMovement {
  id: string;
  item_id: string;
  item: string;
  unit: string;
  kind: 'in' | 'out' | 'void';
  qty: number;
  engineer: string | null;
  place: string | null;
  supplier: string | null;
  note: string | null;
  occurred_on: string;
  created_at: string;
  created_by_email: string | null;
  created_by_name: string | null;
  void_of: string | null;
  void_reason: string | null;
  voided: boolean;
  pending_request: boolean;
  request_id: string | null;
  // which project the issue fed, and what its batch cost
  project_id?: string | null;
  project?: string | null;
  unit_price?: number | null;
}

export type WarehouseJob = 'engineer' | 'storekeeper' | null;

export interface WarehouseRequest {
  id: string;
  movement_id: string;
  reason: string;
  proposed: Record<string, unknown>;
  status: 'pending' | 'approved' | 'rejected';
  created_by_email: string | null;
  created_by_name: string | null;
  created_at: string;
  decided_by_email: string | null;
  decided_by_name: string | null;
  decided_at: string | null;
  decision_note: string | null;
  item: string;
  unit: string;
  kind: 'in' | 'out' | 'void';
  qty: number;
  engineer: string | null;
  place: string | null;
  occurred_on: string;
}

// A request to change a day's report. A storekeeper cannot edit or delete a
// report; he asks, the request is logged, and only the owner's decision closes it.
export interface ReportEditRequest {
  id: string;
  on_date: string;
  reason: string;
  wanted: string | null;
  status: 'pending' | 'approved' | 'rejected';
  created_by_email: string | null;
  created_by_name: string | null;
  created_at: string;
  decided_by_email: string | null;
  decided_by_name: string | null;
  decided_at: string | null;
  decision_note: string | null;
}

export interface WarehouseState {
  org: string;
  is_owner: boolean;
  job: WarehouseJob;
  can_write: boolean;
  today: string;
  items: WarehouseItem[];
  movements: WarehouseMovement[];
  requests: WarehouseRequest[];
}

// A permit: the paper behind a movement (إذن توريد or إذن صرف), kept in a
// private bucket and recorded against the movement it proves.
export interface WarehousePermit {
  id: string;
  movement_id: string;
  path: string;
  file_name: string;
  mime_type: string;
  byte_size: number | null;
  created_at: string;
  uploaded_by_email: string | null;
}

export const PERMIT_BUCKET = 'warehouse-permits';
export const PERMIT_MAX_BYTES = 10 * 1024 * 1024;
export const PERMIT_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'application/pdf'];

export interface DailyReportItem {
  id: string;
  name: string;
  unit: string;
  category: string | null;
  opening: number;
  in: number;
  out: number;
  returned: number;
  cancelled: number;
  closing: number;
  moved: number;
  /** what was counted on the shelf, null when nobody counted */
  counted: number | null;
  /** counted - closing: the shelf against the ledger, null when uncounted */
  variance: number | null;
  count_note: string | null;
}

export interface DailyReportMovement {
  id: string;
  item: string;
  unit: string;
  kind: 'in' | 'out' | 'void';
  qty: number;
  engineer: string | null;
  place: string | null;
  supplier: string | null;
  note: string | null;
  occurred_on: string;
  created_at: string;
  created_by_email: string | null;
  created_by_name: string | null;
  void_reason: string | null;
}

// A permit as the report carries it: the row it belongs to, plus the image
// itself for the appendix (a PDF permit is listed by name, not printed).
export interface DailyReportPermit {
  id: string;
  movement_id: string;
  item: string;
  unit: string;
  kind: 'in' | 'out' | 'void';
  qty: number;
  occurred_on: string;
  file_name: string;
  mime_type: string;
  data_url: string | null;
}

export interface DailyReport {
  org: string;
  date: string;
  items: DailyReportItem[];
  movements: DailyReportMovement[];
  permits: DailyReportPermit[];
  totals: { items: number; movements: number; in: number; out: number; void: number; counted?: number; variances?: number };
}

function client() {
  if (!supabase || !isConfigured) throw new Error('SUPABASE_NOT_CONFIGURED');
  return supabase;
}

export function permitKind(mime: string): 'image' | 'pdf' | 'other' {
  const type = String(mime || '').toLowerCase();
  if (type.indexOf('image/') === 0) return 'image';
  if (type === 'application/pdf') return 'pdf';
  return 'other';
}

// Every permit the caller may see. The table is readable by any member of the
// company, so this is one read and the screen groups it by movement.
export async function loadPermits(): Promise<WarehousePermit[]> {
  const { data, error } = await client()
    .from('warehouse_movement_files')
    .select('id, movement_id, path, file_name, mime_type, byte_size, created_at, uploaded_by_email')
    .order('created_at', { ascending: true });
  if (error) throw error;
  return (data || []) as WarehousePermit[];
}

// The browser holds the bytes, so it uploads first and then registers the file
// against the movement; the database refuses a path outside the movement's own
// folder, and the object is removed again if the row cannot be written.
// The organisation's id, which is the first folder of every permit's path and
// what the bucket policy checks. It is not the organisation's name: passing the
// name is what made every upload fail with "Invalid key".
async function myOrgId(): Promise<string> {
  const { data, error } = await client().rpc('my_org_id');
  if (error) throw error;
  const id = String(data || '');
  if (!id) throw new Error('مش قادر أحدد شركتك، جرّب تدخل تاني.');
  return id;
}

export async function uploadPermit(input: { movementId: string; file: File }): Promise<void> {
  const type = String(input.file.type || '');
  if (PERMIT_TYPES.indexOf(type) === -1) {
    throw new Error('الإذن لازم يكون صورة (JPG أو PNG) أو ملف PDF.');
  }
  if (input.file.size > PERMIT_MAX_BYTES) {
    throw new Error('حجم الإذن أكبر من 10 ميجا، صوّره أو قلّله وجرّب تاني.');
  }
  const clean = String(input.file.name || 'permit').replace(/[^\w.\-\u0600-\u06FF]+/g, '_').slice(-80);
  // organisation id / movement id / file: the first folder is what the bucket
  // policy checks, the second keeps each movement's paper together
  const org = await myOrgId();
  const path = `${org}/${input.movementId}/${Date.now().toString(36)}-${clean}`;
  const bucket = client().storage.from(PERMIT_BUCKET);
  const { error } = await bucket.upload(path, input.file, { contentType: type, upsert: false });
  if (error) throw error;
  const { error: attachError } = await client().rpc('warehouse_attach_permit', {
    p_movement_id: input.movementId,
    p_path: path,
    p_file_name: input.file.name || clean,
    p_mime_type: type,
    p_byte_size: input.file.size,
  });
  if (attachError) {
    try { await bucket.remove([path]); } catch (problem) { /* the row was never written */ }
    throw attachError;
  }
}

// A short-lived link, made for the signed-in user: the bucket is private, so a
// permit cannot be opened by anyone who was not given the link.
export async function permitLink(path: string): Promise<string> {
  const { data, error } = await client().storage.from(PERMIT_BUCKET).createSignedUrl(path, 3600);
  if (error) throw error;
  return String(data?.signedUrl || '');
}

export async function permitDataUrl(path: string): Promise<string> {
  const url = await permitLink(path);
  if (!url) return '';
  const response = await fetch(url);
  if (!response.ok) return '';
  const blob = await response.blob();
  return await new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => resolve('');
    reader.readAsDataURL(blob);
  });
}

function fail(error: any): never {
  const message = String(error?.message || error || 'حصلت مشكلة');
  throw new Error(message);
}

export async function loadWarehouse(): Promise<WarehouseState> {
  const { data, error } = await client().rpc('warehouse_state', { p_limit: 300 });
  if (error) fail(error);
  const state = data as WarehouseState;
  return {
    ...state,
    items: (state.items || []).map((item) => ({
      ...item,
      delivered: Number(item.delivered),
      issued: Number(item.issued),
      returned: Number(item.returned),
      cancelled: Number(item.cancelled),
      remaining: Number(item.remaining),
      min_qty: item.min_qty === null ? null : Number(item.min_qty),
      movements: Number(item.movements),
    })),
    movements: (state.movements || []).map((row) => ({ ...row, qty: Number(row.qty) })),
    requests: (state.requests || []).map((row) => ({ ...row, qty: Number(row.qty) })),
  };
}

export async function loadDailyReport(date?: string): Promise<DailyReport> {
  const { data, error } = await client().rpc('warehouse_daily_report', { p_on: date || null });
  if (error) fail(error);
  const report = data as DailyReport;
  return {
    ...report,
    items: (report.items || []).map((item) => ({
      ...item,
      opening: Number(item.opening),
      in: Number(item.in),
      out: Number(item.out),
      returned: Number(item.returned),
      cancelled: Number(item.cancelled),
      closing: Number(item.closing),
      moved: Number(item.moved),
      counted: item.counted === null || item.counted === void 0 ? null : Number(item.counted),
      variance: item.variance === null || item.variance === void 0 ? null : Number(item.variance),
      count_note: item.count_note ?? null,
    })),
    movements: (report.movements || []).map((row) => ({ ...row, qty: Number(row.qty) })),
    permits: await reportPermits((report.movements || []).map((row: any) => String(row.id)), report.movements || []),
  };
}

// The permits behind a day's movements, with the pictures read into data URLs so
// the PDF can print them. A day can carry many, so the appendix takes the first
// twenty pictures and lists the rest by name.
const PERMIT_APPENDIX_IMAGES = 20;

async function reportPermits(ids: string[], movements: any[]): Promise<DailyReportPermit[]> {
  if (!ids.length) return [];
  const { data, error } = await client()
    .from('warehouse_movement_files')
    .select('id, movement_id, path, file_name, mime_type, created_at')
    .in('movement_id', ids)
    .order('created_at', { ascending: true });
  if (error) return [];
  const byId = new Map<string, any>();
  movements.forEach((row: any) => byId.set(String(row.id), row));
  const out: DailyReportPermit[] = [];
  let images = 0;
  for (const file of data || []) {
    const row = byId.get(String(file.movement_id)) || {};
    const isImage = permitKind(file.mime_type) === 'image';
    let dataUrl: string | null = null;
    if (isImage && images < PERMIT_APPENDIX_IMAGES) {
      images += 1;
      dataUrl = await permitDataUrl(file.path).catch(() => '');
    }
    out.push({
      id: String(file.id),
      movement_id: String(file.movement_id),
      item: String(row.item || ''),
      unit: String(row.unit || ''),
      kind: (row.kind || 'in') as 'in' | 'out' | 'void',
      qty: Number(row.qty || 0),
      occurred_on: String(row.occurred_on || ''),
      file_name: String(file.file_name || ''),
      mime_type: String(file.mime_type || ''),
      data_url: dataUrl || null,
    });
  }
  return out;
}

// The log comes back through the function so each row carries the name of the
// man who asked and the name of the owner who decided, beside the addresses.
export async function loadReportEditRequests(): Promise<ReportEditRequest[]> {
  const { data, error } = await client().rpc('warehouse_report_requests', { p_limit: 100 });
  if (error) throw error;
  return (data || []) as ReportEditRequest[];
}

export async function requestReportEdit(input: { on: string; reason: string; wanted?: string }): Promise<void> {
  const { error } = await client().rpc('warehouse_request_report_edit', {
    p_on: input.on,
    p_reason: input.reason,
    p_wanted: input.wanted || null,
  });
  if (error) fail(error);
}

export async function decideReportEdit(input: { id: string; approve: boolean; note?: string }): Promise<void> {
  const { error } = await client().rpc('warehouse_decide_report_request', {
    p_id: input.id,
    p_approve: input.approve,
    p_note: input.note || null,
  });
  if (error) fail(error);
}

// The stock count of one item on one day. A variance is never applied to the
// ledger: the count sits beside it and the report shows the difference.
export async function setCount(input: { itemId: string; counted: number; on?: string; note?: string }): Promise<void> {
  const { error } = await client().rpc('warehouse_set_count', {
    p_item_id: input.itemId,
    p_counted: input.counted,
    p_on: input.on || null,
    p_note: input.note || null,
  });
  if (error) fail(error);
}

export async function addItem(input: {
  name: string;
  unit: string;
  category?: string;
  minQty?: number | null;
  notes?: string;
}): Promise<{ id: string; existing: boolean }> {
  const { data, error } = await client().rpc('warehouse_add_item', {
    p_name: input.name,
    p_unit: input.unit,
    p_category: input.category || null,
    p_min_qty: input.minQty ?? null,
    p_notes: input.notes || null,
  });
  if (error) fail(error);
  return data as { id: string; existing: boolean };
}

export async function updateItem(
  id: string,
  patch: { name?: string; unit?: string; category?: string; minQty?: number | null; archived?: boolean },
): Promise<void> {
  const { error } = await client().rpc('warehouse_update_item', {
    p_id: id,
    p_name: patch.name ?? null,
    p_unit: patch.unit ?? null,
    p_category: patch.category ?? null,
    p_min_qty: patch.minQty ?? null,
    p_archived: patch.archived ?? null,
  });
  if (error) fail(error);
}

export async function addMovement(input: {
  itemId: string;
  kind: 'in' | 'out';
  qty: number;
  engineer?: string;
  place?: string;
  supplier?: string;
  note?: string;
  on?: string;
  // the project an issue fed: without it the material cannot be costed
  projectId?: string | null;
  // the purchase price of a delivery, which is what values the batches after it
  unitPrice?: number | null;
}): Promise<{ id: string; remaining: number }> {
  const { data, error } = await client().rpc('warehouse_add_movement', {
    p_item_id: input.itemId,
    p_kind: input.kind,
    p_qty: input.qty,
    p_engineer: input.engineer || null,
    p_place: input.place || null,
    p_supplier: input.supplier || null,
    p_note: input.note || null,
    p_on: input.on || null,
    p_project_id: input.projectId || null,
    p_unit_price: input.unitPrice === null || input.unitPrice === void 0 ? null : input.unitPrice,
  });
  if (error) fail(error);
  const result = data as { id: string; remaining: number };
  return { id: result.id, remaining: Number(result.remaining) };
}

export async function requestChange(input: {
  movementId: string;
  reason: string;
  qty?: number | null;
  engineer?: string;
  place?: string;
  note?: string;
  occurredOn?: string;
}): Promise<{ id: string }> {
  const { data, error } = await client().rpc('warehouse_request_change', {
    p_movement_id: input.movementId,
    p_reason: input.reason,
    p_qty: input.qty ?? null,
    p_engineer: input.engineer || null,
    p_place: input.place || null,
    p_note: input.note || null,
    p_occurred_on: input.occurredOn || null,
  });
  if (error) fail(error);
  return data as { id: string };
}

export async function decideRequest(id: string, approve: boolean, note?: string): Promise<void> {
  const { error } = await client().rpc('warehouse_decide_request', {
    p_request_id: id,
    p_approve: approve,
    p_note: note || null,
  });
  if (error) fail(error);
}

export async function deleteMovement(id: string): Promise<void> {
  const { error } = await client().rpc('warehouse_delete_movement', { p_movement_id: id });
  if (error) fail(error);
}

export async function deleteItem(id: string): Promise<{ movements: number }> {
  const { data, error } = await client().rpc('warehouse_delete_item', { p_item_id: id });
  if (error) fail(error);
  return data as { movements: number };
}

export async function voidMovement(id: string, reason: string): Promise<void> {
  const { error } = await client().rpc('warehouse_void_movement', { p_movement_id: id, p_reason: reason });
  if (error) fail(error);
}

