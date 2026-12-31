// The last unit price he used for each interlock thickness, kept per company.
// A 6 cm paver and an 8 cm paver are not the same price, so the price follows
// the thickness: pick 8 cm and the app offers what he last paid for 8 cm. It is
// only a suggestion. The field stays open and whatever he types wins, and the
// figure he finally uses is what gets remembered for next time.

import { supabase, isConfigured } from './supabase';

export type InterlockRates = Record<string, number>;

// 6 and 6.0 are the same thickness, so the map is keyed by the number itself
// and not by whatever was typed.
export function rateKey(thickness: unknown): string {
  const value = Number(thickness);
  if (!Number.isFinite(value) || value <= 0) return '';
  return String(Math.round(value * 100) / 100);
}

export async function fetchInterlockRates(): Promise<InterlockRates> {
  if (!supabase || !isConfigured) return {};
  const { data, error } = await supabase.rpc('interlock_rates');
  if (error) return {};
  const out: InterlockRates = {};
  (Array.isArray(data) ? data : []).forEach((row: any) => {
    const key = rateKey(row && row.thk);
    const price = Number(row && row.price);
    if (key && Number.isFinite(price) && price > 0) out[key] = price;
  });
  return out;
}

// Fire and forget: a price he typed is worth remembering, but never worth
// holding up the line he is adding.
export async function saveInterlockRate(thickness: unknown, price: unknown): Promise<void> {
  if (!supabase || !isConfigured) return;
  const key = rateKey(thickness);
  const value = Number(price);
  if (!key || !Number.isFinite(value) || value <= 0) return;
  try {
    await supabase.rpc('interlock_rate_save', { p_thickness: Number(key), p_price: value });
  } catch (error) {
    // offline or signed out: the line still stands, the memory just waits
  }
}

// The last price he used for each kind of pile, kept per company. A concrete
// pile and a bentonite pile are not the same price, so the price follows the
// type: pick bentonite and the app offers what he last paid for bentonite. It
// is only a suggestion, the field stays open, and the figure he finally uses is
// the one remembered for next time. The type is a plain string on the server,
// so a third type needs no migration.
export type PileRates = Record<string, number>;

export async function fetchPileRates(): Promise<PileRates> {
  if (!supabase || !isConfigured) return {};
  const { data, error } = await supabase.rpc('pile_rates');
  if (error) return {};
  const out: PileRates = {};
  (Array.isArray(data) ? data : []).forEach((row: any) => {
    const key = String(row && row.pile_type || '').trim();
    const price = Number(row && row.price);
    if (key && Number.isFinite(price) && price > 0) out[key] = price;
  });
  return out;
}

export async function savePileRate(type: unknown, price: unknown): Promise<void> {
  if (!supabase || !isConfigured) return;
  const key = String(type || '').trim();
  const value = Number(price);
  if (!key || !Number.isFinite(value) || value <= 0) return;
  try {
    await supabase.rpc('pile_rate_save', { p_type: key, p_price: value });
  } catch (error) {
    // offline or signed out: the line still stands, the memory just waits
  }
}
