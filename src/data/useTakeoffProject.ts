// The bridge between the screen and the database.
//
// The app keeps its own document shape. This hook loads that document from
// Supabase on sign-in, keeps a copy on the device for an instant start and for
// offline use, and writes changes back on a short debounce. It never reports
// "saved" unless the database accepted the write.
//
// It also owns which project is open: a user can keep several takeoffs side by
// side, and every switch flushes what is pending before it moves.

import { useCallback, useEffect, useRef, useState } from 'react';
import { isConfigured } from './supabase';
import {
  createProject,
  deleteProject,
  loadProjectDoc,
  listProjects,
  renameProject,
  saveProjectDoc,
  type ProjectSummary,
} from './projects';
import { fromWire, toWire, type AppDoc } from './doc';
import { useAuth } from '../auth/AuthProvider';

export type SyncStatus = 'local' | 'loading' | 'ready' | 'saving' | 'saved' | 'error';

export interface ProjectState {
  data: AppDoc;
  setData: (next: AppDoc | ((prev: AppDoc) => AppDoc)) => void;
  status: SyncStatus;
  error: string | null;
  project: ProjectSummary | null;
  projects: ProjectSummary[];
  savedAt: string | null;
  reload: () => Promise<void>;
  switchProject: (id: string) => Promise<void>;
  createNewProject: (name: string) => Promise<void>;
  renameCurrent: (name: string) => Promise<void>;
  deleteCurrent: () => Promise<void>;
}

const PROJECT_KEY = 'hasr-shamel.project';
const LOCAL_KEY = 'unified-takeoff.v1';
const NEW_PROJECT_NAME = 'مشروع جديد';

export function useTakeoffProject(initial: AppDoc, getTotal?: () => number): ProjectState {
  const { user } = useAuth();
  const [data, setDataState] = useState<AppDoc>(() => readLocal('scratch', initial));
  const [status, setStatus] = useState<SyncStatus>(isConfigured ? 'loading' : 'local');
  const [error, setError] = useState<string | null>(null);
  const [project, setProject] = useState<ProjectSummary | null>(null);
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [savedAt, setSavedAt] = useState<string | null>(null);

  const hydrated = useRef(false);
  const lastSent = useRef<string>('');
  const timer = useRef<number | null>(null);
  const pending = useRef<(() => Promise<void>) | null>(null);
  const projectRef = useRef<ProjectSummary | null>(null);
  const dataRef = useRef<AppDoc>(data);

  const setData = useCallback((next: AppDoc | ((prev: AppDoc) => AppDoc)) => {
    setDataState((prev) => {
      const value = typeof next === 'function' ? (next as (p: AppDoc) => AppDoc)(prev) : next;
      dataRef.current = value;
      writeLocal(value, projectRef.current?.id);
      return value;
    });
  }, []);

  /** write whatever is pending right now, so a switch cannot lose it */
  const flush = useCallback(async () => {
    if (timer.current) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
    const run = pending.current;
    pending.current = null;
    if (run) await run();
  }, []);

  const openProject = useCallback(
    async (summary: ProjectSummary, local: AppDoc) => {
      window.localStorage.setItem(PROJECT_KEY, summary.id);
      projectRef.current = summary;
      setProject(summary);
      setStatus('loading');
      const wire = await loadProjectDoc(summary.id);
      const remote = fromWire(wire);
      const remoteHasData =
        remote && Object.values(remote).some((section: any) => section?.brackets?.some((b: any) => b.lines?.length));
      const next = remoteHasData ? remote! : readLocal(summary.id, local);
      hydrated.current = false;
      setDataState(next);
      dataRef.current = next;
      writeLocal(next, summary.id);
      lastSent.current = JSON.stringify(toWire(next, summary as any));
      setSavedAt(summary.updated_at ?? null);
      hydrated.current = true;
      setStatus('saved');
    },
    [],
  );

  const refreshProjects = useCallback(async () => {
    const list = await listProjects();
    setProjects(list);
    return list;
  }, []);

  const hydrate = useCallback(
    async (_userId: string) => {
      if (!isConfigured) {
        setStatus('local');
        return;
      }
      setStatus('loading');
      setError(null);
      try {
        let list = await refreshProjects();
        const stored = window.localStorage.getItem(PROJECT_KEY);
        let chosen = list.find((item) => item.id === stored) || list[0];
        if (!chosen) {
          const id = await createProject('مشروعي');
          list = await refreshProjects();
          chosen = list.find((item) => item.id === id)!;
        }
        await openProject(chosen, readLocal(chosen.id, initial));
      } catch (err: any) {
        setError(String(err?.message || err));
        setStatus('error');
        hydrated.current = true;
      }
    },
    [initial, openProject, refreshProjects],
  );

  useEffect(() => {
    if (!user) {
      hydrated.current = false;
      setStatus('local');
      setProjects([]);
      setProject(null);
      projectRef.current = null;
      return;
    }
    void hydrate(user.id);
  }, [user, hydrate]);

  // write-behind, pinned to the project that was open when the change happened
  useEffect(() => {
    if (!user || !hydrated.current || !projectRef.current) return;
    const target = projectRef.current;
    const wire = toWire(data, target as any);
    const serialised = JSON.stringify(wire);
    if (serialised === lastSent.current) return;

    if (timer.current) window.clearTimeout(timer.current);
    setStatus('saving');

    const run = async () => {
      try {
        await saveProjectDoc(target.id, wire, getTotal ? Math.round(getTotal() * 100) / 100 : 0);
        lastSent.current = serialised;
        setSavedAt(new Date().toISOString());
        setStatus('saved');
        setError(null);
      } catch (err: any) {
        setError(String(err?.message || err));
        setStatus('error');
        throw err;
      }
    };

    pending.current = run;
    timer.current = window.setTimeout(() => {
      timer.current = null;
      pending.current = null;
      void run().catch(() => {});
    }, 700);

    return () => {
      if (timer.current) window.clearTimeout(timer.current);
    };
  }, [data, user, getTotal]);

  const reload = useCallback(async () => {
    if (user) await hydrate(user.id);
  }, [user, hydrate]);

  const switchProject = useCallback(
    async (id: string) => {
      if (projectRef.current?.id === id) return;
      setError(null);
      try {
        await flush();
        const list = projects.length ? projects : await refreshProjects();
        const chosen = list.find((item) => item.id === id);
        if (!chosen) throw new Error('project not found');
        await openProject(chosen, readLocal(chosen.id, initial));
      } catch (err: any) {
        setError(String(err?.message || err));
        setStatus('error');
      }
    },
    [flush, initial, openProject, projects, refreshProjects],
  );

  const createNewProject = useCallback(
    async (name: string) => {
      setError(null);
      try {
        await flush();
        const id = await createProject(name.trim() || NEW_PROJECT_NAME);
        const list = await refreshProjects();
        const chosen = list.find((item) => item.id === id);
        if (chosen) await openProject(chosen, {});
      } catch (err: any) {
        setError(String(err?.message || err));
        setStatus('error');
      }
    },
    [flush, openProject, refreshProjects],
  );

  const renameCurrent = useCallback(
    async (name: string) => {
      const current = projectRef.current;
      const clean = name.trim();
      if (!current || !clean || clean === current.name) return;
      setError(null);
      try {
        await renameProject(current.id, clean);
        const renamed = { ...current, name: clean };
        projectRef.current = renamed;
        setProject(renamed);
        await refreshProjects();
      } catch (err: any) {
        setError(String(err?.message || err));
      }
    },
    [refreshProjects],
  );

  const deleteCurrent = useCallback(async () => {
    const current = projectRef.current;
    if (!current) return;
    setError(null);
    try {
      await flush();
      await deleteProject(current.id);
      hydrated.current = false;
      projectRef.current = null;
      setProject(null);
      const list = await refreshProjects();
      const next = list[0];
      if (next) {
        await openProject(next, {});
      } else {
        const id = await createProject('مشروعي');
        const fresh = await refreshProjects();
        const chosen = fresh.find((item) => item.id === id);
        if (chosen) await openProject(chosen, {});
      }
    } catch (err: any) {
      setError(String(err?.message || err));
      setStatus('error');
    }
  }, [flush, openProject, refreshProjects]);

  return {
    data,
    setData,
    status,
    error,
    project,
    projects,
    savedAt,
    reload,
    switchProject,
    createNewProject,
    renameCurrent,
    deleteCurrent,
  };
}

function readLocal(projectId: string, fallback: AppDoc): AppDoc {
  try {
    const raw = window.localStorage.getItem(LOCAL_KEY + '.' + projectId);
    if (!raw) return fallback;
    const value = JSON.parse(raw);
    return value && typeof value === 'object' ? value : fallback;
  } catch {
    return fallback;
  }
}

function writeLocal(value: AppDoc, projectId?: string) {
  try {
    window.localStorage.setItem(LOCAL_KEY + '.' + (projectId || 'scratch'), JSON.stringify(value));
  } catch {
    /* private mode, nothing to do */
  }
}
