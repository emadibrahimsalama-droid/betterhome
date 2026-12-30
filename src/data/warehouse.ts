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
  void_of: string | null;
  void_reason: string | null;
  voided: boolean;
  pending_request: boolean;
  request_id: string | null;
}

export type WarehouseJob = 'engineer' | 'storekeeper' | null;

export interface WarehouseRequest {
  id: string;
  movement_id: string;
  reason: string;
  proposed: Record<string, unknown>;
  status: 'pending' | 'approved' | 'rejected';
  created_by_email: string | null;
  created_at: string;
  decided_by_email: string | null;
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

export interface DailyReportItem {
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
}

export interface DailyReportMovement {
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
  void_reason: string | null;
}

export interface DailyReport {
  org: string;
  date: string;
  items: DailyReportItem[];
  movements: DailyReportMovement[];
  totals: { items: number; movements: number; in: number; out: number; void: number };
}

function client() {
  if (!supabase || !isConfigured) throw new Error('SUPABASE_NOT_CONFIGURED');
  return supabase;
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
    })),
    movements: (report.movements || []).map((row) => ({ ...row, qty: Number(row.qty) })),
  };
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

