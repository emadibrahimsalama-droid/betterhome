// The page shell the app is built on: a card, a header, groups, buttons and
// the small type components. Markup and class names match the shipped design
// exactly, so the app looks the same as it always has.
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';

type ButtonVariant = 'primary' | 'secondary' | 'ghost';

export function FileCard({
  children,
  lang = 'ar',
  dir = 'rtl',
}: {
  children: ReactNode;
  lang?: string;
  dir?: 'rtl' | 'ltr';
}) {
  return (
    <main className="file-card" dir={dir} lang={lang} data-width="fluid">
      {children}
    </main>
  );
}

export function Header({
  title,
  intro,
  fact,
  factKnown,
}: {
  title: ReactNode;
  intro?: ReactNode;
  fact?: ReactNode;
  factKnown?: boolean;
}) {
  return (
    <header className="file-header">
      <h1 className="file-title">{title}</h1>
      {factKnown && fact ? <p className="file-fact">{fact}</p> : null}
      {intro ? <p className="file-intro">{intro}</p> : null}
    </header>
  );
}

export function Group({ label, heading, children }: { label: ReactNode; heading: ReactNode; children?: ReactNode }) {
  const id = useId();
  return (
    <section className="file-group" aria-labelledby={id}>
      <hgroup className="file-group-head">
        <p className="file-group-label">{label}</p>
        <h2 className="file-group-heading" id={id}>
          {heading}
        </h2>
      </hgroup>
      {children}
    </section>
  );
}

export function FileButton({
  variant = 'primary',
  onClick,
  disabled,
  children,
  ...rest
}: {
  variant?: ButtonVariant;
  onClick?: () => void;
  disabled?: boolean;
  children?: ReactNode;
} & Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'onClick' | 'disabled' | 'children'>) {
  return (
    <button type="button" className="file-button" data-variant={variant} onClick={onClick} disabled={disabled} {...rest}>
      {children}
    </button>
  );
}

export function Caption({ children }: { children?: ReactNode }) {
  return <p className="file-caption">{children}</p>;
}

export function Paragraph({ children }: { children?: ReactNode }) {
  return <p className="file-p">{children}</p>;
}

export function Closing({ children }: { children?: ReactNode }) {
  return <footer className="file-closing">{children}</footer>;
}

export function Callout({ title, tone = 'note', children }: { title?: ReactNode; tone?: string; children?: ReactNode }) {
  return (
    <aside className="file-callout file-bar" data-tone={tone}>
      <span className="file-strong">{title}</span>
      <span>{children}</span>
    </aside>
  );
}

// A snapshot kept on this device. Supabase is the source of truth; this is the
// instant copy that keeps the screen responsive and survives a reload.
export function useLocalState<T>(key: string, initial: T): [T, (next: T | ((prev: T) => T)) => void, boolean] {
  const [state, setState] = useState<T>(() => read(key, initial));
  const [persists, setPersists] = useState(true);
  const timer = useRef<number | null>(null);

  useEffect(() => {
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      try {
        window.localStorage.setItem(key, JSON.stringify(state));
        setPersists(true);
      } catch {
        setPersists(false);
      }
    }, 250);
    return () => {
      if (timer.current) window.clearTimeout(timer.current);
    };
  }, [key, state]);

  return [state, setState, persists];
}

function read<T>(key: string, initial: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return initial;
    const value = JSON.parse(raw);
    return value && typeof value === 'object' ? (value as T) : initial;
  } catch {
    return initial;
  }
}
