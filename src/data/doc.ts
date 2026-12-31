// Translation between the app's nested document and the rows the database
// stores. The app keeps its own shape; this module is the only place that
// knows about tables.

export const SECTION_ORDER = ['grid', 'dig', 'fill', 'rebar', 'concrete', 'elec', 'finishing', 'carp'] as const;
export type SectionId = (typeof SECTION_ORDER)[number];

export interface WireBracket {
  id: string;
  section_id: string;
  name: string | null;
  position: number;
}

export interface WireLine {
  id: string;
  bracket_id: string;
  section_id: string;
  position: number;
  data: Record<string, unknown>;
}

export interface WireDoc {
  project: {
    id: string;
    name: string;
    client: string | null;
    location: string | null;
    notes: string | null;
    currency: string;
    updated_at?: string;
  };
  sections: Record<string, { position?: number; activeBracketId?: string | null; settings?: Record<string, unknown> }>;
  brackets: WireBracket[];
  lines: WireLine[];
}

export interface AppSection {
  brackets: { id: string; lines: any[] }[];
  activeId?: string;
  [key: string]: unknown;
}

export type AppDoc = { active?: string } & Record<string, any>;

const RESERVED = new Set(['brackets', 'activeId']);

/** app document -> rows the database can store */
export function toWire(doc: AppDoc, project: WireDoc['project']): Omit<WireDoc, 'project'> & { project: WireDoc['project'] } {
  const sections: WireDoc['sections'] = {};
  const brackets: WireBracket[] = [];
  const lines: WireLine[] = [];

  SECTION_ORDER.forEach((sectionId, index) => {
    const section = (doc[sectionId] || {}) as AppSection;
    const settings: Record<string, unknown> = {};
    Object.keys(section).forEach((key) => {
      if (!RESERVED.has(key)) settings[key] = section[key];
    });
    sections[sectionId] = {
      position: index,
      activeBracketId: section.activeId ?? null,
      settings,
    };
    (section.brackets || []).forEach((bracket, bracketIndex) => {
      brackets.push({
        id: String(bracket.id),
        section_id: sectionId,
        name: (bracket as any).name ?? null,
        position: bracketIndex,
      });
      (bracket.lines || []).forEach((line, lineIndex) => {
        lines.push({
          id: String(line.id),
          bracket_id: String(bracket.id),
          section_id: sectionId,
          position: lineIndex,
          data: line as Record<string, unknown>,
        });
      });
    });
  });

  return { project, sections, brackets, lines };
}

/** rows from the database -> the app document */
export function fromWire(wire: WireDoc | null): AppDoc | null {
  if (!wire) return null;
  const doc: AppDoc = {};
  SECTION_ORDER.forEach((sectionId) => {
    const meta = wire.sections?.[sectionId] || {};
    doc[sectionId] = {
      ...(meta.settings || {}),
      activeId: meta.activeBracketId ?? undefined,
      brackets: [] as { id: string; lines: any[] }[],
    };
  });

  const byId = new Map<string, { id: string; lines: any[] }>();
  (wire.brackets || []).forEach((bracket) => {
    const section = doc[bracket.section_id];
    if (!section) return;
    const node = { id: bracket.id, lines: [] as any[] };
    byId.set(bracket.id, node);
    section.brackets.push(node);
  });
  (wire.lines || []).forEach((line) => {
    const node = byId.get(line.bracket_id);
    if (node) node.lines.push(line.data);
  });
  return doc;
}

export function isEmptyDoc(doc: AppDoc | null): boolean {
  if (!doc) return true;
  return SECTION_ORDER.every((sectionId) => {
    const section = doc[sectionId];
    if (!section || !Array.isArray(section.brackets)) return true;
    return section.brackets.every((bracket: any) => !bracket.lines || bracket.lines.length === 0);
  });
}
