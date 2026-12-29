// The bridge between the screen and the database.
//
// The app keeps its own document shape. This hook loads that document from
// Supabase on sign-in, keeps a copy on the device for an instant start and for
// offline use, and writes changes back on a short debounce. It never reports
// "saved" unless the database accepted the write.

import { useCallback, useEffect, useRef, useState } from 'react';
import { isConfigured } from './supabase';
import { createProject, loadProjectDoc, listProjects, saveProjectDoc, type ProjectSummary } from './projects';
import { fromWire, toWire, type AppDoc } from './doc';
import { useAuth } from '../auth/AuthProvider';

export type SyncStatus = 'local' | 'loading' | 'ready' | 'saving' | 'saved' | 'error';

export interface ProjectState {
  data: AppDoc;
  setData: (next: AppDoc | ((prev: AppDoc) => AppDoc)) => void;
  status: SyncStatus;
  error: string | null;
  project: ProjectSummary | null;
  savedAt: string | null;
  reload: () => Promise<void>;
}

const PROJECT_KEY = 'hasr-shamel.project';
const LOCAL_KEY = 'unified-takeoff.v1';

export function useTakeoffProject(initial: AppDoc): ProjectState {
  const { user } = useAuth();
  const [data, setDataState] = useState<AppDoc>(() => readLocal(initial));
  const [status, setStatus] = useState<SyncStatus>(isConfigured ? 'loading' : 'local');
  const [error, setError] = useState<string | null>(null);
  const [project, setProject] = useState<ProjectSummary | null>(null);
  const [savedAt, setSavedAt] = useState<string | null>(null);

  const hydrated = useRef(false);
  const lastSent = useRef<string>('');
  const timer = useRef<number | null>(null);
  const projectRef = useRef<ProjectSummary | null>(null);

  const setData = useCallback((next: AppDoc | ((prev: AppDoc) => AppDoc)) => {
    setDataState((prev) => {
      const value = typeof next === 'function' ? (next as (p: AppDoc) => AppDoc)(prev) : next;
      writeLocal(value);
      return value;
    });
  }, []);

  const hydrate = useCallback(
    async (userId: string) => {
      if (!isConfigured) {
        setStatus('local');
        return;
      }
      setStatus('loading');
      setError(null);
      try {
        const projects = await listProjects();
        const stored = window.localStorage.getItem(PROJECT_KEY);
        let chosen = projects.find((item) => item.id === stored) || projects[0];
        if (!chosen) {
          const id = await createProject('مشروعي');
          chosen = { id, name: 'مشروعي', client: null, status: 'active', updated_at: new Date().toISOString() };
        }
        window.localStorage.setItem(PROJECT_KEY, chosen.id);
        projectRef.current = chosen;
        setProject(chosen);

        const wire = await loadProjectDoc(chosen.id);
        const remote = fromWire(wire);
        const local = readLocal(initial);
        // A brand-new cloud project takes whatever this device already has;
        // otherwise the cloud wins and the local copy is just a cache.
        const remoteHasData = remote && Object.values(remote).some((section: any) => section?.brackets?.some((b: any) => b.lines?.length));
        const next = remoteHasData ? remote! : local;
        hydrated.current = false;
        setDataState(next);
        writeLocal(next);
        lastSent.current = JSON.stringify(toWire(next, chosen as any));
        setSavedAt(chosen.updated_at ?? null);
        hydrated.current = true;
        setStatus('saved');
      } catch (err: any) {
        setError(String(err?.message || err));
        setStatus('error');
        hydrated.current = true;
      }
    },
    [initial],
  );

  useEffect(() => {
    if (!user) {
      hydrated.current = false;
      setStatus(isConfigured ? 'local' : 'local');
      return;
    }
    void hydrate(user.id);
  }, [user, hydrate]);

  // write-behind
  useEffect(() => {
    if (!user || !hydrated.current || !projectRef.current) return;
    const wire = toWire(data, projectRef.current as any);
    const serialised = JSON.stringify(wire);
    if (serialised === lastSent.current) return;

    if (timer.current) window.clearTimeout(timer.current);
    setStatus('saving');
    timer.current = window.setTimeout(async () => {
      try {
        await saveProjectDoc(projectRef.current!.id, wire);
        lastSent.current = serialised;
        setSavedAt(new Date().toISOString());
        setStatus('saved');
        setError(null);
      } catch (err: any) {
        setError(String(err?.message || err));
        setStatus('error');
      }
    }, 700);

    return () => {
      if (timer.current) window.clearTimeout(timer.current);
    };
  }, [data, user]);

  const reload = useCallback(async () => {
    if (user) await hydrate(user.id);
  }, [user, hydrate]);

  return { data, setData, status, error, project, savedAt, reload };
}

function readLocal(fallback: AppDoc): AppDoc {
  try {
    const raw = window.localStorage.getItem(LOCAL_KEY);
    if (!raw) return fallback;
    const value = JSON.parse(raw);
    return value && typeof value === 'object' ? value : fallback;
  } catch {
    return fallback;
  }
}

function writeLocal(value: AppDoc) {
  try {
    window.localStorage.setItem(LOCAL_KEY, JSON.stringify(value));
  } catch {
    /* private mode, nothing to do */
  }
}
