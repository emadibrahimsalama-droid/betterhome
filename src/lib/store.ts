// Local snapshot store. Supabase is the source of truth; this keeps the
// screen instant and survives a dropped connection.

import { useEffect, useRef, useState } from 'react';

export function shell() {
  if (typeof window === "undefined") return null;
  const api = window.AndroidSaver;
  return api && typeof api.saveState === "function" && typeof api.loadState === "function" ? api : null;
}
export function localWorks() {
  if (typeof window === "undefined") return false;
  try {
    const probe = "__takeoff_probe__";
    window.localStorage.setItem(probe, "1");
    window.localStorage.removeItem(probe);
    return true;
  } catch (error) {
    return false;
  }
}
export function loadSnapshot(key) {
  const api = shell();
  if (api) {
    try {
      const text = api.loadState();
      if (text && typeof text === "string") return { text, route: "device" };
    } catch (error) {
    }
  }
  if (localWorks()) {
    try {
      const text = window.localStorage.getItem(key);
      if (text) return { text, route: "browser" };
    } catch (error) {
    }
  }
  return null;
}
export function writeSnapshot(key, text) {
  const api = shell();
  if (api) {
    try {
      api.saveState(text);
      return "device";
    } catch (error) {
    }
  }
  if (localWorks()) {
    try {
      window.localStorage.setItem(key, text);
      return "browser";
    } catch (error) {
    }
  }
  return "none";
}
export function canStore(key) {
  const found = loadSnapshot(key);
  if (found) return found.route !== "none";
  if (shell()) return true;
  return localWorks();
}
export function restore(text, fallback) {
  try {
    const value = JSON.parse(text);
    if (value && typeof value === "object" && value.rebar && value.concrete) return value;
  } catch (error) {
  }
  return fallback;
}
export function useTakeoffState(key, initial) {
  const first = useRef(void 0);
  if (first.current === void 0) first.current = loadSnapshot(key);
  const [state, setState] = useState(() => first.current ? restore(first.current.text, initial) : initial);
  const [persists, setPersists] = useState(() => canStore(key));
  const timer = useRef(null);
  useEffect(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      const route = writeSnapshot(key, JSON.stringify(state));
      setPersists(route !== "none");
    }, 400);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [key, state]);
  const saved = { ready: true, persists, message: "" };
  return [state, setState, saved];
}
