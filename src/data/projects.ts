// The project API: everything the app does against the database goes through
// here. Failures are returned, never swallowed silently, so the screen can say
// what happened instead of pretending the data was saved.

import { supabase, isConfigured } from './supabase';
import type { WireDoc } from './doc';

export interface ProjectSummary {
  id: string;
  name: string;
  client: string | null;
  status: string;
  updated_at: string;
}

function client() {
  if (!supabase || !isConfigured) throw new Error('SUPABASE_NOT_CONFIGURED');
  return supabase;
}

// The editor lists only the projects this user owns. The owner's read access to
// everyone else's projects goes through the owner screen, not the switcher, so a
// project the user cannot save never shows up as openable.
export async function listProjects(ownerId?: string): Promise<ProjectSummary[]> {
  // a project in the bin is not in the list: deleting it takes it out of the
  // bar and leaves it in the bin for the thirty days it can be restored
  let query = client()
    .from('projects')
    .select('id,name,client,status,updated_at')
    .is('deleted_at', null)
    .order('updated_at', { ascending: false });
  const mine = ownerId || (await client().auth.getUser()).data.user?.id;
  if (mine) query = query.eq('owner_id', mine);
  const { data, error } = await query;
  if (error) throw error;
  return (data || []) as ProjectSummary[];
}

export async function createProject(name = 'مشروع جديد'): Promise<string> {
  const { data, error } = await client().rpc('create_project', { p_name: name });
  if (error) throw error;
  return data as string;
}

export async function loadProjectDoc(projectId: string): Promise<WireDoc> {
  const { data, error } = await client().rpc('get_project_doc', { p_project_id: projectId });
  if (error) throw error;
  return data as WireDoc;
}

export async function saveProjectDoc(
  projectId: string,
  wire: Omit<WireDoc, 'project'> & { project: WireDoc['project'] },
  total = 0,
): Promise<void> {
  const { error } = await client().rpc('save_project_doc', { p_project_id: projectId, p_doc: wire, p_total: total });
  if (error) throw error;
}

export async function renameProject(projectId: string, name: string): Promise<void> {
  const { error } = await client().from('projects').update({ name }).eq('id', projectId);
  if (error) throw error;
}

// A project holds the survey, the regions and every quantity, so deleting it
// moves it to the bin for 30 days rather than removing it: the database decides
// who may delete what, and a restore brings the whole takeoff back.
export async function deleteProject(projectId: string): Promise<void> {
  const { error } = await client().rpc('delete_project', { p_project: projectId });
  if (error) throw error;
}

export async function restoreProject(projectId: string): Promise<void> {
  const { error } = await client().rpc('restore_project', { p_project: projectId });
  if (error) throw error;
}

export interface BinnedProject {
  id: string;
  name: string;
  owner_email: string;
  deleted_at: string;
  days_left: number;
}

export async function listProjectBin(): Promise<BinnedProject[]> {
  const { data, error } = await client().rpc('project_bin');
  if (error) throw error;
  return (data || []) as BinnedProject[];
}

export async function archiveProject(projectId: string): Promise<void> {
  const { error } = await client().from('projects').update({ status: 'archived' }).eq('id', projectId);
  if (error) throw error;
}
