// The record of a report, and the three facts the report header prints.
//
// Every PDF and every sheet the app makes is recorded in public.reports: who
// made it, when, and the moment the session that made it signed in. The header
// is printed from that row, so the file and the reports list can never
// disagree about who made it or when.

import { supabase, isConfigured } from './supabase';

export interface ReportStamp {
  id: string;
  author: string;
  /** the moment this session signed in, printed the way the report prints it */
  signedIn: string;
  /** the moment the report was made */
  date: string;
}

export function formatStamp(value: string | null | undefined): string {
  const text = String(value || '');
  if (!text) return '';
  const at = new Date(text);
  if (Number.isNaN(at.getTime())) return '';
  try {
    const day = at.toLocaleDateString('ar-EG-u-nu-latn', { day: 'numeric', month: 'long', year: 'numeric' });
    const time = at.toLocaleTimeString('ar-EG-u-nu-latn', { hour: 'numeric', minute: '2-digit' });
    return `${day} · ${time}`;
  } catch {
    return text;
  }
}

export interface ReportInput {
  kind: 'pdf' | 'xlsx';
  projectId?: string | null;
  projectName?: string;
  method?: string;
  regions?: string;
  total?: string;
}

export async function recordReport(input: ReportInput): Promise<ReportStamp | null> {
  if (!supabase || !isConfigured) return null;
  const { data, error } = await supabase.rpc('record_report', {
    p_kind: input.kind,
    p_project_id: input.projectId || null,
    p_project_name: input.projectName || '',
    p_method: input.method || '',
    p_regions: input.regions || '',
    p_total: input.total || '',
  });
  if (error) throw error;
  const id = String(data || '');
  if (!id) return null;
  const { data: row, error: readError } = await supabase
    .from('reports')
    .select('id, author, signed_in_at, created_at')
    .eq('id', id)
    .maybeSingle();
  if (readError) throw readError;
  const record = (row || {}) as { id?: string; author?: string; signed_in_at?: string; created_at?: string };
  return {
    id,
    author: String(record.author || ''),
    signedIn: formatStamp(record.signed_in_at),
    date: formatStamp(record.created_at),
  };
}
