import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { ICON_DATA_URI } from './lib/icon';
import { BRAND } from './brand';
import { useAuth } from './auth/AuthProvider';
import { useTakeoffProject } from './data/useTakeoffProject';
import { ProjectsBar } from './components/ProjectsBar';
import {
    Callout, Caption, Closing, FileButton, FileCard, Group, Header, Paragraph,
} from './ui/FileKit';
import {
    CONCRETE_ELEMENTS,
    DIA_MAX,
    DIA_MIN,
    ELEC_BANDS,
    FINISH_BANDS,
    REBAR_DIAMETERS,
    SECTIONS,
    SECTION_IDS,
    bracketTotals,
    concreteElement,
    countPhrase,
    elecBand,
    fillKindOf,
    fillMixCost,
    fillType,
    finishBand,
    finishSize,
    fmt,
    grandTotal,
    itemsPhrase,
    lineCost,
    lineDigits,
    lineQty,
    lineUnit,
    money,
    parseNum,
    partsText,
    priceNum,
    reportText,
    sectionDef,
    sectionGroups,
    sectionHeadline,
    sectionNotes,
    sectionSummary,
    settingsOf,
    sizeLabel,
} from './lib/calc';
import {
    buildPdf,
    buildXlsx,
    inFrame,
    num,
    saveBlob,
} from './lib/report';
import {
    useTakeoffState,
} from './lib/store';

var OWNER = BRAND.owner;
var OWNER_PHONE = BRAND.ownerPhone;
var APP_TITLE = BRAND.title;
var COMPANY = BRAND.company;
var STORE_KEY = "unified-takeoff.v1";
var EMPTY = {
  active: "rebar",
  rebar: { brackets: [{ id: "rebar-b1", lines: [] }], activeId: "rebar-b1", lap: "", wastage: "", price: "" },
  concrete: { brackets: [{ id: "concrete-b1", lines: [] }], activeId: "concrete-b1", wastage: "", price: "", totalQty: "", mix: {} },
  finishing: { brackets: [{ id: "finishing-b1", lines: [] }], activeId: "finishing-b1", wastage: "" },
  elec: { brackets: [{ id: "elec-b1", lines: [] }], activeId: "elec-b1", wastage: "" }
};
var EMPTY_DRAFTS = {
  rebar: { dia: "16", count: "", len: "" },
  concrete: { type: "qawaed", count: "", len: "", wid: "", hgt: "", price: "" },
  finishing: { band: "ceramic", count: "", len: "", wid: "", price: "" },
  elec: { band: "lighting", count: "", len: "", size: "", price: "" },
  dig: { count: "", len: "", wid: "", hgt: "", price: "" },
  fill: { type: "sand", count: "", len: "", wid: "", hgt: "", price: "" }
};
var NOTES = {
  rebar: "\u0627\u0644\u0642\u0637\u0631 \u0648\u0627\u0644\u0639\u062F\u062F \u0648\u0627\u0644\u0637\u0648\u0644 \u0628\u0627\u0644\u0645\u062A\u0631\u060C \u0648\u0627\u0644\u0648\u0632\u0646 \u0628\u0627\u0644\u0643\u064A\u0644\u0648 \u0639\u0644\u0649 \u0637\u0648\u0644. \u0633\u0639\u0631 \u0627\u0644\u0637\u0646 \u0627\u062E\u062A\u064A\u0627\u0631\u064A.",
  concrete: "\u0643\u0644 \u0633\u0637\u0631 \u0639\u0646\u0635\u0631 \u0628\u0639\u062F\u062F\u0647 \u0648\u0623\u0628\u0639\u0627\u062F\u0647 \u0628\u0627\u0644\u0645\u062A\u0631\u060C \u0648\u0627\u0644\u062D\u062C\u0645 \u0628\u0627\u0644\u0645\u062A\u0631 \u0627\u0644\u0645\u0643\u0639\u0628.",
  dig: "\u0627\u0644\u062D\u062C\u0645 = \u0627\u0644\u0639\u062F\u062F \xD7 \u0627\u0644\u0637\u0648\u0644 \xD7 \u0627\u0644\u0639\u0631\u0636 \xD7 \u0627\u0644\u0639\u0645\u0642\u060C \u0648\u0645\u0639\u0627\u0645\u0644 \u0627\u0644\u0627\u0646\u062A\u0641\u0627\u0634 \u0627\u062E\u062A\u064A\u0627\u0631\u064A \u0648\u0628\u064A\u0632\u0648\u062F \u0627\u0644\u0643\u0645\u064A\u0629 \u0627\u0644\u0644\u064A \u0628\u064A\u062A\u062D\u0633\u0628 \u0639\u0644\u064A\u0647\u0627 \u0627\u0644\u0633\u0639\u0631 \u0648\u0627\u0644\u0645\u0635\u0646\u0639\u064A\u0629.",
  fill: "\u0627\u0644\u062D\u062C\u0645 = \u0627\u0644\u0639\u062F\u062F \xD7 \u0627\u0644\u0637\u0648\u0644 \xD7 \u0627\u0644\u0639\u0631\u0636 \xD7 \u0627\u0644\u0627\u0631\u062A\u0641\u0627\u0639\u060C \u0648\u0627\u0644\u062E\u0644\u0637\u0629 \u0628\u0646\u0633\u0628\u0629 \u0631\u0645\u0644 \u0648\u0631\u0643\u0627\u0645 \u0648\u0633\u0639\u0631 \u0643\u0644 \u0648\u0627\u062D\u062F\u060C \u0648\u0645\u0639\u0627\u0645\u0644 \u0627\u0644\u062F\u0645\u0643 \u0627\u062E\u062A\u064A\u0627\u0631\u064A.",
  finishing: "\u0643\u0644 \u0628\u0646\u062F \u0628\u0648\u062D\u062F\u062A\u0647: \u0627\u0644\u0645\u0633\u0627\u062D\u0627\u062A \u0628\u0627\u0644\u0645\u062A\u0631 \u0627\u0644\u0645\u0631\u0628\u0639 \u0648\u0627\u0644\u0639\u062F\u062F \u0628\u0627\u0644\u0642\u0637\u0639\u0629.",
  elec: "\u0627\u0644\u0646\u0642\u0637 \u0648\u0627\u0644\u0642\u0637\u0639 \u0628\u0627\u0644\u0639\u062F\u062F\u060C \u0648\u0627\u0644\u0645\u0648\u0627\u0633\u064A\u0631 \u0648\u0627\u0644\u0623\u0633\u0644\u0627\u0643 \u0628\u0627\u0644\u0645\u062A\u0631 \u0627\u0644\u0637\u0648\u0644\u064A \u0645\u0639 \u0627\u0644\u0642\u0637\u0631 \u0623\u0648 \u0627\u0644\u0645\u0642\u0627\u0633."
};
var EMPTY_PROMPT = {
  rebar: "\u0627\u0643\u062A\u0628 \u0627\u0644\u0642\u0637\u0631 \u0648\u0627\u0644\u0639\u062F\u062F \u0648\u0627\u0644\u0637\u0648\u0644 \u0627\u0644\u0623\u0648\u0644\u060C \u0648\u0628\u0639\u062F\u0647\u0627 = \u0628\u064A\u062C\u0645\u0639.",
  concrete: "\u0627\u0643\u062A\u0628 \u0627\u0644\u0639\u062F\u062F \u0648\u0627\u0644\u0623\u0628\u0639\u0627\u062F \u0627\u0644\u0623\u0648\u0644\u060C \u0648\u0628\u0639\u062F\u0647\u0627 = \u0628\u064A\u062C\u0645\u0639.",
  finishing: "\u0627\u0643\u062A\u0628 \u0627\u0644\u0639\u062F\u062F \u0648\u0627\u0644\u0645\u0642\u0627\u0633\u0627\u062A \u0627\u0644\u0623\u0648\u0644\u060C \u0648\u0628\u0639\u062F\u0647\u0627 = \u0628\u064A\u062C\u0645\u0639.",
  elec: "\u0627\u0643\u062A\u0628 \u0627\u0644\u0639\u062F\u062F \u0623\u0648 \u0627\u0644\u0637\u0648\u0644 \u0627\u0644\u0623\u0648\u0644\u060C \u0648\u0628\u0639\u062F\u0647\u0627 = \u0628\u064A\u062C\u0645\u0639."
};
var seq = 0;
function newId(prefix) {
  seq += 1;
  return prefix + "-" + Date.now().toString(36) + "-" + seq;
}
function todayLabel() {
  try {
    return (new Date()).toLocaleDateString("ar-EG-u-nu-latn", { day: "numeric", month: "long", year: "numeric" });
  } catch (error) {
    return (new Date()).toISOString().slice(0, 10);
  }
}
function stamp() {
  const now = new Date();
  const pad = (value) => String(value).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}
function useAppMetas() {
  useEffect(() => {
    const head = document.head;
    const made = [];
    const add = (tag, attrs) => {
      const el = document.createElement(tag);
      Object.keys(attrs).forEach((key) => el.setAttribute(key, attrs[key]));
      head.appendChild(el);
      made.push(el);
    };
    const metas = [
      ["mobile-web-app-capable", "yes"],
      ["apple-mobile-web-app-capable", "yes"],
      ["apple-mobile-web-app-title", APP_TITLE],
      ["apple-mobile-web-app-status-bar-style", "default"],
      ["application-name", APP_TITLE],
      ["theme-color", "#0f6b5f"]
    ];
    metas.forEach(([name, content]) => {
      if (!head.querySelector('meta[name="' + name + '"]')) add("meta", { name, content });
    });
    if (!head.querySelector('link[rel="apple-touch-icon"]')) {
      add("link", { rel: "apple-touch-icon", sizes: "180x180", href: ICON_DATA_URI });
    }
    if (!head.querySelector('link[rel="icon"]')) add("link", { rel: "icon", href: ICON_DATA_URI });
    if (!document.title) document.title = APP_TITLE;
    return () => {
      made.forEach((el) => el.remove());
    };
  }, []);
}
function Num({ value, digits }) {
  return <bdi dir={"ltr"} className={"hz-num"}>{fmt(value, digits)}</bdi>;
}
function Money({ value }) {
  return <bdi dir={"ltr"} className={"hz-num"}>{money(value)}</bdi>;
}
function Unit({ children }) {
  return <span className={"hz-unit"}>{children}</span>;
}
function Parts({ parts }) {
  return <span className={"hz-parts"}>{parts.map(
    (part, index) => part.ltr ? <bdi dir={"ltr"} key={index}>{part.t}</bdi> : <span key={index}>{part.t}</span>
  )}</span>;
}
function normalize(raw) {
  const source = raw && typeof raw === "object" ? raw : {};
  const out = { active: SECTION_IDS.indexOf(source.active) !== -1 ? source.active : "rebar" };
  SECTION_IDS.forEach((id) => {
    const saved = source[id] && typeof source[id] === "object" ? source[id] : {};
    let brackets = Array.isArray(saved.brackets) && saved.brackets.length ? saved.brackets : null;
    if (!brackets) brackets = [{ id: newId(id + "-b"), lines: [] }];
    brackets = brackets.map((bracket) => ({
      id: bracket && bracket.id ? bracket.id : newId("b"),
      lines: bracket && Array.isArray(bracket.lines) ? bracket.lines : []
    }));
    const activeId = brackets.some((bracket) => bracket.id === saved.activeId) ? saved.activeId : brackets[brackets.length - 1].id;
    out[id] = {
      brackets,
      activeId,
      lap: saved.lap === void 0 || saved.lap === null ? "" : String(saved.lap),
      wastage: saved.wastage === void 0 || saved.wastage === null ? "" : String(saved.wastage),
      price: saved.price === void 0 || saved.price === null ? "" : String(saved.price),
      totalQty: saved.totalQty === void 0 || saved.totalQty === null ? "" : String(saved.totalQty),
      labor: saved.labor === void 0 || saved.labor === null ? "" : String(saved.labor),
      laborCount: saved.laborCount === void 0 || saved.laborCount === null ? "" : String(saved.laborCount),
      factor: saved.factor === void 0 || saved.factor === null ? "" : String(saved.factor),
      mix: saved.mix && typeof saved.mix === "object" ? { ...saved.mix } : {}
    };
  });
  return out;
}
function clearDraft(section, draft) {
  if (section === "rebar") return { ...draft, count: "", len: "" };
  if (section === "concrete") return { ...draft, count: "", len: "", wid: "", hgt: "", price: "" };
  if (section === "finishing") return { ...draft, count: "", len: "", wid: "", price: "" };
  if (section === "dig" || section === "fill") return { ...draft, count: "", len: "", wid: "", hgt: "", price: "" };
  return { ...draft, count: "", len: "", size: "", price: "" };
}
function buildPending(section, draft, s) {
  const priceRaw = String(draft.price || "").trim();
  if (priceRaw) {
    const price = parseNum(priceRaw);
    if (!Number.isFinite(price) || price <= 0) {
      return { kind: "invalid", message: "\u0627\u0644\u0633\u0639\u0631 \u0644\u0627\u0632\u0645 \u064A\u0643\u0648\u0646 \u0631\u0642\u0645 \u0623\u0643\u0628\u0631 \u0645\u0646 \u0635\u0641\u0631\u060C \u0623\u0648 \u0633\u064A\u0628\u0647 \u0641\u0627\u0636\u064A." };
    }
  }
  if (section === "rebar") {
    const diaRaw = String(draft.dia === void 0 || draft.dia === null ? "" : draft.dia).trim();
    const countRaw2 = String(draft.count || "").trim();
    const lenRaw2 = String(draft.len || "").trim();
    if (!countRaw2 && !lenRaw2) return { kind: "none" };
    const dia = parseNum(diaRaw);
    if (!diaRaw || !Number.isFinite(dia) || dia < DIA_MIN || dia > DIA_MAX) {
      return { kind: "invalid", message: `\u0627\u0644\u0642\u0637\u0631 \u0644\u0627\u0632\u0645 \u064A\u0643\u0648\u0646 \u0631\u0642\u0645 \u0628\u064A\u0646 ${DIA_MIN} \u0648 ${DIA_MAX} \u0645\u0645.` };
    }
    const count2 = parseNum(countRaw2);
    const len = parseNum(lenRaw2);
    if (!countRaw2) return { kind: "invalid", message: "\u0646\u0627\u0642\u0635 \u0639\u062F\u062F \u0627\u0644\u0623\u0633\u064A\u0627\u062E." };
    if (!Number.isInteger(count2) || count2 < 1) {
      return { kind: "invalid", message: "\u0639\u062F\u062F \u0627\u0644\u0623\u0633\u064A\u0627\u062E \u0644\u0627\u0632\u0645 \u064A\u0643\u0648\u0646 \u0631\u0642\u0645 \u0635\u062D\u064A\u062D \u0623\u0643\u0628\u0631 \u0645\u0646 \u0635\u0641\u0631." };
    }
    if (!lenRaw2) return { kind: "invalid", message: "\u0646\u0627\u0642\u0635 \u0627\u0644\u0637\u0648\u0644 \u0628\u0627\u0644\u0645\u062A\u0631." };
    if (!Number.isFinite(len) || len <= 0) {
      return { kind: "invalid", message: "\u0627\u0644\u0637\u0648\u0644 \u0644\u0627\u0632\u0645 \u064A\u0643\u0648\u0646 \u0631\u0642\u0645 \u0623\u0643\u0628\u0631 \u0645\u0646 \u0635\u0641\u0631\u060C \u0628\u0627\u0644\u0645\u062A\u0631." };
    }
    return { kind: "ready", line: { id: newId("l"), dia, count: count2, len } };
  }
  if (section === "concrete" || section === "dig" || section === "fill") {
    const countRaw2 = String(draft.count || "").trim();
    const lenRaw2 = String(draft.len || "").trim();
    const widRaw = String(draft.wid || "").trim();
    const hgtRaw = String(draft.hgt || "").trim();
    if (!countRaw2 && !lenRaw2 && !widRaw && !hgtRaw) return { kind: "none" };
    const count2 = parseNum(countRaw2);
    if (!countRaw2) return { kind: "invalid", message: "\u0646\u0627\u0642\u0635 \u0639\u062F\u062F \u0627\u0644\u0642\u0637\u0639." };
    if (!Number.isInteger(count2) || count2 < 1) {
      return { kind: "invalid", message: "\u0639\u062F\u062F \u0627\u0644\u0642\u0637\u0639 \u0644\u0627\u0632\u0645 \u064A\u0643\u0648\u0646 \u0631\u0642\u0645 \u0635\u062D\u064A\u062D \u0623\u0643\u0628\u0631 \u0645\u0646 \u0635\u0641\u0631." };
    }
    if (!lenRaw2) return { kind: "invalid", message: "\u0646\u0627\u0642\u0635 \u0627\u0644\u0637\u0648\u0644 \u0628\u0627\u0644\u0645\u062A\u0631." };
    const len = parseNum(lenRaw2);
    if (!Number.isFinite(len) || len <= 0) {
      return { kind: "invalid", message: "\u0627\u0644\u0637\u0648\u0644 \u0644\u0627\u0632\u0645 \u064A\u0643\u0648\u0646 \u0631\u0642\u0645 \u0623\u0643\u0628\u0631 \u0645\u0646 \u0635\u0641\u0631\u060C \u0628\u0627\u0644\u0645\u062A\u0631." };
    }
    if (!widRaw) return { kind: "invalid", message: "\u0646\u0627\u0642\u0635 \u0627\u0644\u0639\u0631\u0636 \u0628\u0627\u0644\u0645\u062A\u0631." };
    const wid = parseNum(widRaw);
    if (!Number.isFinite(wid) || wid <= 0) {
      return { kind: "invalid", message: "\u0627\u0644\u0639\u0631\u0636 \u0644\u0627\u0632\u0645 \u064A\u0643\u0648\u0646 \u0631\u0642\u0645 \u0623\u0643\u0628\u0631 \u0645\u0646 \u0635\u0641\u0631\u060C \u0628\u0627\u0644\u0645\u062A\u0631." };
    }
    if (!hgtRaw) return { kind: "invalid", message: "\u0646\u0627\u0642\u0635 \u0627\u0644\u0627\u0631\u062A\u0641\u0627\u0639 \u0623\u0648 \u0627\u0644\u0633\u0645\u0643 \u0628\u0627\u0644\u0645\u062A\u0631." };
    const hgt = parseNum(hgtRaw);
    if (!Number.isFinite(hgt) || hgt <= 0) {
      return { kind: "invalid", message: "\u0627\u0644\u0627\u0631\u062A\u0641\u0627\u0639 \u0623\u0648 \u0627\u0644\u0633\u0645\u0643 \u0644\u0627\u0632\u0645 \u064A\u0643\u0648\u0646 \u0631\u0642\u0645 \u0623\u0643\u0628\u0631 \u0645\u0646 \u0635\u0641\u0631\u060C \u0628\u0627\u0644\u0645\u062A\u0631." };
    }
    const rowPrice = priceRaw ? parseNum(priceRaw) : 0;
    if (priceRaw && (!Number.isFinite(rowPrice) || rowPrice <= 0)) {
      return { kind: "invalid", message: "\u0633\u0639\u0631 \u0627\u0644\u0645\u062A\u0631 \u0644\u0644\u0628\u0646\u062F \u0644\u0627\u0632\u0645 \u064A\u0643\u0648\u0646 \u0631\u0642\u0645 \u0623\u0643\u0628\u0631 \u0645\u0646 \u0635\u0641\u0631\u060C \u0623\u0648 \u0633\u064A\u0628\u0647 \u0641\u0627\u0636\u064A." };
    }
    return {
      kind: "ready",
      line: {
        id: newId("l"),
        type: section === "fill" ? fillKindOf((s.fillMix || {}).sandPct || 0, (s.fillMix || {}).aggPct || 0) : section === "dig" ? "dig" : concreteElement(draft.type).id,
        count: count2,
        len,
        wid,
        hgt,
        price: rowPrice > 0 ? rowPrice : null
      }
    };
  }
  if (section === "finishing") {
    const band2 = finishBand(draft.band);
    const area = band2.unit === "m2";
    const countRaw2 = String(draft.count || "").trim();
    const lenRaw2 = String(draft.len || "").trim();
    const widRaw = String(draft.wid || "").trim();
    if (!countRaw2 && !lenRaw2 && !widRaw && !priceRaw) return { kind: "none" };
    const count2 = parseNum(countRaw2);
    if (!countRaw2) return { kind: "invalid", message: `\u0628\u0646\u062F ${band2.label} \u0646\u0627\u0642\u0635 \u0627\u0644\u0639\u062F\u062F.` };
    if (!Number.isInteger(count2) || count2 < 1) {
      return { kind: "invalid", message: "\u0627\u0644\u0639\u062F\u062F \u0644\u0627\u0632\u0645 \u064A\u0643\u0648\u0646 \u0631\u0642\u0645 \u0635\u062D\u064A\u062D \u0623\u0643\u0628\u0631 \u0645\u0646 \u0635\u0641\u0631." };
    }
    if (area) {
      if (!lenRaw2) return { kind: "invalid", message: `\u0628\u0646\u062F ${band2.label} \u0628\u0627\u0644\u0645\u062A\u0631 \u0627\u0644\u0645\u0631\u0628\u0639\u060C \u0648\u0646\u0627\u0642\u0635 \u0627\u0644\u0637\u0648\u0644.` };
      const len2 = parseNum(lenRaw2);
      if (!Number.isFinite(len2) || len2 <= 0) {
        return { kind: "invalid", message: "\u0627\u0644\u0637\u0648\u0644 \u0644\u0627\u0632\u0645 \u064A\u0643\u0648\u0646 \u0631\u0642\u0645 \u0623\u0643\u0628\u0631 \u0645\u0646 \u0635\u0641\u0631\u060C \u0628\u0627\u0644\u0645\u062A\u0631." };
      }
      if (!widRaw) return { kind: "invalid", message: `\u0628\u0646\u062F ${band2.label} \u0628\u0627\u0644\u0645\u062A\u0631 \u0627\u0644\u0645\u0631\u0628\u0639\u060C \u0648\u0646\u0627\u0642\u0635 \u0627\u0644\u0639\u0631\u0636.` };
      const wid2 = parseNum(widRaw);
      if (!Number.isFinite(wid2) || wid2 <= 0) {
        return { kind: "invalid", message: "\u0627\u0644\u0639\u0631\u0636 \u0644\u0627\u0632\u0645 \u064A\u0643\u0648\u0646 \u0631\u0642\u0645 \u0623\u0643\u0628\u0631 \u0645\u0646 \u0635\u0641\u0631\u060C \u0628\u0627\u0644\u0645\u062A\u0631." };
      }
      return {
        kind: "ready",
        line: { id: newId("l"), band: band2.id, count: count2, len: len2, wid: wid2, price: priceRaw }
      };
    }
    const len = lenRaw2 ? parseNum(lenRaw2) : 0;
    const wid = widRaw ? parseNum(widRaw) : 0;
    if (lenRaw2 && (!Number.isFinite(len) || len <= 0)) {
      return { kind: "invalid", message: "\u0627\u0644\u0637\u0648\u0644 \u0644\u0627\u0632\u0645 \u064A\u0643\u0648\u0646 \u0631\u0642\u0645 \u0623\u0643\u0628\u0631 \u0645\u0646 \u0635\u0641\u0631\u060C \u0623\u0648 \u0633\u064A\u0628\u0647 \u0641\u0627\u0636\u064A." };
    }
    if (widRaw && (!Number.isFinite(wid) || wid <= 0)) {
      return { kind: "invalid", message: "\u0627\u0644\u0639\u0631\u0636 \u0644\u0627\u0632\u0645 \u064A\u0643\u0648\u0646 \u0631\u0642\u0645 \u0623\u0643\u0628\u0631 \u0645\u0646 \u0635\u0641\u0631\u060C \u0623\u0648 \u0633\u064A\u0628\u0647 \u0641\u0627\u0636\u064A." };
    }
    return {
      kind: "ready",
      line: { id: newId("l"), band: band2.id, count: count2, len: lenRaw2 ? len : 0, wid: widRaw ? wid : 0, price: priceRaw }
    };
  }
  const band = elecBand(draft.band);
  const metre = band.unit === "m";
  const countRaw = String(draft.count || "").trim();
  const lenRaw = String(draft.len || "").trim();
  const sizeRaw = String(draft.size || "").trim();
  if (!countRaw && !lenRaw && !sizeRaw && !priceRaw) return { kind: "none" };
  if (metre) {
    if (!lenRaw) return { kind: "invalid", message: `\u0628\u0646\u062F ${band.label} \u0628\u0627\u0644\u0645\u062A\u0631 \u0627\u0644\u0637\u0648\u0644\u064A\u060C \u0648\u0646\u0627\u0642\u0635 \u0627\u0644\u0637\u0648\u0644.` };
    const len = parseNum(lenRaw);
    if (!Number.isFinite(len) || len <= 0) {
      return { kind: "invalid", message: "\u0627\u0644\u0637\u0648\u0644 \u0644\u0627\u0632\u0645 \u064A\u0643\u0648\u0646 \u0631\u0642\u0645 \u0623\u0643\u0628\u0631 \u0645\u0646 \u0635\u0641\u0631\u060C \u0628\u0627\u0644\u0645\u062A\u0631." };
    }
    const count2 = parseNum(countRaw);
    if (countRaw && (!Number.isInteger(count2) || count2 < 1)) {
      return { kind: "invalid", message: "\u0627\u0644\u0639\u062F\u062F \u0644\u0627\u0632\u0645 \u064A\u0643\u0648\u0646 \u0631\u0642\u0645 \u0635\u062D\u064A\u062D \u0623\u0643\u0628\u0631 \u0645\u0646 \u0635\u0641\u0631\u060C \u0623\u0648 \u0633\u064A\u0628\u0647 \u0641\u0627\u0636\u064A (\u0645\u0633\u0627\u0631 \u0648\u0627\u062D\u062F)." };
    }
    if (!sizeRaw) {
      return {
        kind: "invalid",
        message: `\u0628\u0646\u062F ${band.label}\u060C \u0648\u0646\u0627\u0642\u0635 \u0627\u0644\u0642\u0637\u0631 \u0623\u0648 \u0627\u0644\u0645\u0642\u0627\u0633 (\u0645\u062B\u0644 1/2 \u0628\u0648\u0635\u0629 \u0623\u0648 3 \xD7 2.5 \u0645\u0645\xB2).`
      };
    }
    return {
      kind: "ready",
      line: { id: newId("l"), band: band.id, count: countRaw ? count2 : 0, len, size: sizeRaw, price: priceRaw }
    };
  }
  const count = parseNum(countRaw);
  if (!countRaw) return { kind: "invalid", message: `\u0628\u0646\u062F ${band.label} \u0646\u0627\u0642\u0635 \u0627\u0644\u0639\u062F\u062F.` };
  if (!Number.isInteger(count) || count < 1) {
    return { kind: "invalid", message: "\u0627\u0644\u0639\u062F\u062F \u0644\u0627\u0632\u0645 \u064A\u0643\u0648\u0646 \u0631\u0642\u0645 \u0635\u062D\u064A\u062D \u0623\u0643\u0628\u0631 \u0645\u0646 \u0635\u0641\u0631." };
  }
  return { kind: "ready", line: { id: newId("l"), band: band.id, count, len: 0, size: "", price: priceRaw } };
}
function lineTitle(section, line) {
  if (section === "rebar") return `\u0642\u0637\u0631 ${fmt(line.dia, 0)} \u0645\u0645`;
  if (section === "concrete") return concreteElement(line.type).label;
  if (section === "dig") return "\u062D\u0641\u0631";
  if (section === "fill") return fillType(line.type).label;
  if (section === "finishing") return finishBand(line.band).label;
  return elecBand(line.band).label;
}
function lineDetail(section, line) {
  const parts = [];
  if (section === "rebar") {
    parts.push({ t: `${Number(line.count) || 0} \xD7 ${fmt(line.len)} \u0645`, ltr: true });
  } else if (section === "concrete" || section === "dig" || section === "fill") {
    parts.push({
      t: `${Number(line.count) || 0} \xD7 ${fmt(line.len)} \xD7 ${fmt(line.wid)} \xD7 ${fmt(line.hgt)} \u0645`,
      ltr: true
    });
    if (priceNum(line.price)) parts.push({ t: "\u0633\u0639\u0631 \u0627\u0644\u0628\u0646\u062F " + fmt(line.price) + " \u062C.\u0645/\u0645\xB3" });
  } else if (section === "finishing") {
    if (finishBand(line.band).unit === "m2") {
      parts.push({
        t: `${Number(line.count) || 0} \xD7 ${fmt(line.len)} \xD7 ${fmt(line.wid)} \u0645`,
        ltr: true
      });
    } else {
      parts.push({ t: `${Number(line.count) || 0}`, ltr: true });
      parts.push({ t: "\u0639\u062F\u062F" });
      const size = finishSize(line);
      if (size) parts.push({ t: `\u0645\u0642\u0627\u0633 ${size}` });
    }
  } else if (elecBand(line.band).unit === "m") {
    const runs = Number(line.count) > 0 ? Number(line.count) : 1;
    parts.push({ t: `${runs} \xD7 ${fmt(line.len)} \u0645`, ltr: true });
    const size = sizeLabel(line);
    if (size) parts.push({ t: `\u0645\u0642\u0627\u0633 ${size}` });
  } else {
    parts.push({ t: `${Number(line.count) || 0}`, ltr: true });
    parts.push({ t: "\u0639\u062F\u062F" });
  }
  return parts;
}
function Field({ label, value, onChange, onKey, placeholder, mode, wide, bold, big }) {
  const classes = ["hz-field"];
  if (wide) classes.push("hz-field-wide");
  return <label className={classes.join(" ")}>{<span className={bold ? "hz-label hz-label-bold" : "hz-label"}>{label}</span>}{<input className={big ? "hz-input hz-input-size" : "hz-input"} inputMode={mode || "decimal"} enterKeyHint={"done"} autoComplete={"off"} dir={"ltr"} value={value} placeholder={placeholder} onChange={onChange} onKeyDown={onKey} />}</label>;
}
function Chips({ items, value, onPick, label }) {
  return <div className={"hz-chips"} role={"group"} aria-label={label}>{items.map((item) => <button type={"button"} className={value === item.id ? "hz-chip is-on" : "hz-chip"} aria-pressed={value === item.id} onClick={() => onPick(item.id)} key={item.id}>{item.label}</button>)}</div>;
}
export function App() {
  useAppMetas();
  const { user, signOut } = useAuth();
  const {
    data, setData, status: syncStatus, error: syncError, savedAt,
    project, projects, switchProject, createNewProject, renameCurrent, deleteCurrent,
  } = useTakeoffProject(EMPTY);
  const [drafts, setDrafts] = useState(EMPTY_DRAFTS);
  const [notice, setNotice] = useState("");
  const [showResult, setShowResult] = useState(false);
  const [showText, setShowText] = useState(false);
  const [copyMsg, setCopyMsg] = useState("");
  const [history, setHistory] = useState([]);
  const [confirmClear, setConfirmClear] = useState(false);
  const [fileMsg, setFileMsg] = useState("");
  const [busy, setBusy] = useState("");
  const clearTimer = useRef(null);
  const textRef = useRef(null);
  const resultRef = useRef(null);
  const norm = useMemo(() => normalize(data), [data]);
  const active = norm.active;
  const stored = norm[active];
  const activeId = stored.activeId;
  const settings = settingsOf(active, stored);
  const draft = drafts[active] || EMPTY_DRAFTS[active];
  const pending = buildPending(active, draft, settings);
  const liveNorm = useMemo(() => {
    if (pending.kind !== "ready") return norm;
    const line = { ...pending.line, id: "pending-row" };
    return {
      ...norm,
      [active]: {
        ...stored,
        brackets: stored.brackets.map(
          (bracket) => bracket.id === stored.activeId ? { ...bracket, lines: [...bracket.lines || [], line] } : bracket
        )
      }
    };
  }, [norm, active, pending.kind === "ready" ? JSON.stringify(pending.line) : ""]);
  const section = liveNorm[active];
  const brackets = section.brackets;
  const sum = sectionSummary(active, section);
  const grand = grandTotal(liveNorm);
  const text = reportText(liveNorm, todayLabel(), OWNER);
  const ready = syncStatus !== "loading";
  const persists = syncStatus === 'ready' || syncStatus === 'saving' || syncStatus === 'saved';
  const activeBracket = brackets.find((bracket) => bracket.id === activeId) || brackets[brackets.length - 1];
  const concretePart = sectionSummary("concrete", liveNorm.concrete);
  const concreteMix = concretePart.settings.mix;
  function rowDims(sectionId, line) {
    if (sectionId === "rebar") {
      return {
        count: Number(line.count) || 0,
        len: Number(line.len) || 0,
        wid: null,
        hgt: null,
        size: Number(line.dia) || null
      };
    }
    if (sectionId === "concrete" || sectionId === "dig" || sectionId === "fill") {
      return {
        count: Number(line.count) || 0,
        len: Number(line.len) || 0,
        wid: Number(line.wid) || 0,
        hgt: Number(line.hgt) || 0,
        size: null
      };
    }
    if (sectionId === "finishing") {
      return {
        count: Number(line.count) || 0,
        len: Number(line.len) || null,
        wid: Number(line.wid) || null,
        hgt: null,
        size: null
      };
    }
    const metre = elecBand(line.band).unit === "m";
    return {
      count: Number(line.count) > 0 ? Number(line.count) : metre ? 1 : 0,
      len: metre ? Number(line.len) || null : null,
      wid: null,
      hgt: null,
      size: metre ? sizeLabel(line) || null : null
    };
  }
  function reportModel() {
    const sections = SECTIONS.map((item) => {
      const data2 = liveNorm[item.id];
      const part = sectionSummary(item.id, data2);
      const rows = [];
      (data2.brackets || []).forEach((bracket, bracketIndex) => {
        (bracket.lines || []).forEach((line) => {
          const qty = lineQty(item.id, line, part.settings);
          const cost = lineCost(item.id, line, part.settings);
          rows.push({
            bracket: bracketIndex + 1,
            item: lineTitle(item.id, line),
            desc: lineDetail(item.id, line).map((entry) => entry.t).join(" "),
            qty,
            unit: lineUnit(item.id, line),
            price: cost !== null && qty > 0 ? cost / qty : null,
            cost,
            ...rowDims(item.id, line)
          });
        });
      });
      if (item.id === "concrete") {
        const typedQty = parseNum(data2 && data2.totalQty || 0) || 0;
        if (typedQty > 0) {
          rows.forEach((row) => {
            row.price = null;
            row.cost = null;
          });
        }
        if (typedQty > 0) {
          rows.push({
            item: "\u0643\u0645\u064A\u0629 \u0643\u0644\u064A\u0629 \u0644\u0644\u062E\u0631\u0633\u0627\u0646\u0629",
            desc: "",
            qty: typedQty,
            unit: "\u0645\xB3",
            price: part.settings.price || null,
            cost: part.settings.price ? typedQty * part.settings.price : null,
            count: null,
            len: null,
            wid: null,
            hgt: null,
            size: null
          });
        }
        if (part.labor > 0) {
          rows.push({
            item: "\u0645\u0635\u0646\u0639\u064A\u0629 \u0627\u0644\u062E\u0631\u0633\u0627\u0646\u0629",
            desc: "",
            qty: part.laborQty || part.totalQty,
            unit: "\u0645\xB3",
            price: part.labor,
            cost: part.laborCost,
            count: null,
            len: null,
            wid: null,
            hgt: null,
            size: null
          });
        }
      } else if (part.labor > 0 || part.laborCount > 0) {
        const labName = item.id === "rebar" ? "\u0645\u0635\u0646\u0639\u064A\u0629 \u0627\u0644\u062D\u062F\u064A\u062F" : item.id === "finishing" ? "\u0645\u0635\u0646\u0639\u064A\u0629 \u0627\u0644\u062A\u0634\u0637\u064A\u0628\u0627\u062A" : item.id === "dig" ? "\u0645\u0635\u0646\u0639\u064A\u0629 \u0627\u0644\u062D\u0641\u0631" : item.id === "fill" ? "\u0645\u0635\u0646\u0639\u064A\u0629 \u0627\u0644\u0625\u062D\u0644\u0627\u0644" : "\u0645\u0635\u0646\u0639\u064A\u0629 \u0627\u0644\u0643\u0647\u0631\u0628\u0627\u0621 \u0648\u0627\u0644\u0633\u0628\u0627\u0643\u0629";
        const labUnit = item.id === "rebar" ? "\u0637\u0646" : item.id === "finishing" ? "\u0645\xB2" : item.id === "dig" || item.id === "fill" ? "\u0645\xB3" : "\u0645.\u0637";
        if (part.labor > 0) {
          rows.push({
            item: labName,
            desc: "",
            qty: part.laborQty,
            unit: labUnit,
            price: part.labor,
            cost: part.labor * part.laborQty,
            count: null,
            len: null,
            wid: null,
            hgt: null,
            size: null
          });
        }
        if (part.laborCount > 0 && part.count > 0) {
          rows.push({
            item: item.id === "finishing" ? "\u0645\u0635\u0646\u0639\u064A\u0629 \u0627\u0644\u0639\u062F\u062F" : "\u0645\u0635\u0646\u0639\u064A\u0629 \u0627\u0644\u0646\u0642\u0627\u0637",
            desc: "",
            qty: part.count,
            unit: "\u0639\u062F\u062F",
            price: part.laborCount,
            cost: part.laborCount * part.count,
            count: null,
            len: null,
            wid: null,
            hgt: null,
            size: null
          });
        }
      }
      const groups = sectionGroups(item.id, data2).map((group) => ({
        label: group.label,
        qty: group.qty,
        unit: group.unit,
        digits: group.digits,
        cost: group.cost + (item.id === "concrete" ? (part.labor || 0) * group.qty : 0)
      }));
      return {
        id: item.id,
        title: item.title,
        summary: partsText(sectionHeadline(item.id, part)),
        subtotal: part.cost > 0 ? part.cost : null,
        notes: sectionNotes(item.id, part),
        rows,
        groups
      };
    });
    return {
      owner: OWNER,
      phone: OWNER_PHONE,
      company: COMPANY,
      title: "\u062D\u0635\u0631 \u0634\u0627\u0645\u0644",
      date: todayLabel(),
      logo: BRAND.logo,
      mix: {
        filled: concreteMix.filled,
        total: concreteMix.total,
        manual: concretePart.settings.manualPrice,
        qty: concretePart.totalQty || concretePart.buy,
        cost: concretePart.cost,
        lines: concreteMix.lines.map((line) => ({
          label: line.label,
          qty: line.qty,
          unit: line.unit,
          price: line.price,
          priceUnit: line.priceUnit,
          cost: line.cost
        }))
      },
      sections,
      grand: grand.cost,
      unpriced: grand.unpriced
    };
  }
  async function downloadPdf() {
    if (busy) return;
    setBusy("pdf");
    setFileMsg("");
    try {
      const blob = await buildPdf(reportModel());
      const ok = await saveBlob(blob, `hasr-shamel-${stamp()}.pdf`);
      setFileMsg(ok ? "\u0645\u0644\u0641 \u0627\u0644\u0640 PDF \u062C\u0627\u0647\u0632\u060C \u062F\u0648\u0631 \u0639\u0644\u064A\u0647 \u0641\u064A \u0627\u0644\u062A\u0646\u0632\u064A\u0644\u0627\u062A." : "\u0627\u0644\u0645\u062A\u0635\u0641\u062D \u0645\u0646\u0639 \u0627\u0644\u062A\u062D\u0645\u064A\u0644 \u0645\u0646 \u0647\u0646\u0627.");
    } catch (error) {
      console.error("pdf", error);
      setFileMsg("\u062D\u0635\u0644\u062A \u0645\u0634\u0643\u0644\u0629 \u0641\u064A \u062A\u062C\u0647\u064A\u0632 \u0627\u0644\u0640 PDF. \u062C\u0631\u0651\u0628 \u062A\u0627\u0646\u064A. [" + (error && error.message) + "]");
    }
    setBusy("");
  }
  async function downloadXlsx() {
    if (busy) return;
    setBusy("xlsx");
    setFileMsg("");
    try {
      const blob = buildXlsx(reportModel());
      const ok = await saveBlob(blob, `hasr-shamel-${stamp()}.xlsx`);
      setFileMsg(ok ? "\u0645\u0644\u0641 \u0627\u0644\u0625\u0643\u0633\u0644 \u062C\u0627\u0647\u0632\u060C \u062F\u0648\u0631 \u0639\u0644\u064A\u0647 \u0641\u064A \u0627\u0644\u062A\u0646\u0632\u064A\u0644\u0627\u062A." : "\u0627\u0644\u0645\u062A\u0635\u0641\u062D \u0645\u0646\u0639 \u0627\u0644\u062A\u062D\u0645\u064A\u0644 \u0645\u0646 \u0647\u0646\u0627.");
    } catch (error) {
      console.error("xlsx", error);
      setFileMsg("\u062D\u0635\u0644\u062A \u0645\u0634\u0643\u0644\u0629 \u0641\u064A \u062A\u062C\u0647\u064A\u0632 \u0645\u0644\u0641 \u0627\u0644\u0625\u0643\u0633\u0644. \u062C\u0631\u0651\u0628 \u062A\u0627\u0646\u064A. [" + (error && error.message) + "]");
    }
    setBusy("");
  }
  function write(next, remember) {
    if (remember) setHistory((past) => [...past, norm].slice(-40));
    setData(next);
  }
  function updateSection(patch, remember) {
    write({ ...norm, [active]: { ...stored, ...patch } }, remember);
  }
  function updateMix(key, value) {
    updateSection({ mix: { ...stored && stored.mix || {}, [key]: value } }, false);
  }
  function setDraft(patch) {
    setDrafts((all) => ({ ...all, [active]: { ...all[active], ...patch } }));
    setNotice("");
  }
  function commitPending() {
    if (pending.kind !== "ready") return stored.brackets;
    return stored.brackets.map(
      (bracket) => bracket.id === activeId ? { ...bracket, lines: [...bracket.lines || [], pending.line] } : bracket
    );
  }
  function addLine() {
    if (!ready) return;
    if (pending.kind === "invalid") {
      setNotice(pending.message);
      return;
    }
    if (pending.kind === "none") {
      setNotice(EMPTY_PROMPT[active]);
      return;
    }
    const next = commitPending();
    setDrafts((all) => ({ ...all, [active]: clearDraft(active, all[active]) }));
    setNotice("");
    updateSection({ brackets: next }, true);
  }
  function addBracket() {
    if (!ready) return;
    if (pending.kind === "invalid") {
      setNotice(pending.message);
      return;
    }
    const next = commitPending();
    if (pending.kind === "ready") setDrafts((all) => ({ ...all, [active]: clearDraft(active, all[active]) }));
    const bracket = { id: newId("b"), lines: [] };
    setNotice("");
    updateSection({ brackets: [...next, bracket], activeId: bracket.id }, true);
  }
  function showTotal() {
    if (!ready) return false;
    if (pending.kind === "invalid") {
      setNotice(pending.message);
      return false;
    }
    if (grand.lines === 0) return false;
    if (pending.kind === "ready") {
      const next = commitPending();
      setDrafts((all) => ({ ...all, [active]: clearDraft(active, all[active]) }));
      updateSection({ brackets: next }, true);
    }
    setShowResult(true);
    setCopyMsg("");
    return true;
  }
  function openReport() {
    if (!showTotal()) return;
    setTimeout(() => {
      const node = resultRef.current;
      if (node && node.scrollIntoView) node.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 80);
  }
  function removeLine(bracketId, lineId) {
    updateSection(
      {
        brackets: stored.brackets.map(
          (bracket) => bracket.id === bracketId ? { ...bracket, lines: (bracket.lines || []).filter((line) => line.id !== lineId) } : bracket
        )
      },
      true
    );
  }
  function removeBracket(bracketId) {
    const left = stored.brackets.filter((bracket) => bracket.id !== bracketId);
    if (!left.length) return;
    updateSection({ brackets: left, activeId: left[left.length - 1].id }, true);
  }
  function pickSection(id) {
    if (id === active) return;
    setData({ ...norm, active: id });
    setNotice("");
    setConfirmClear(false);
  }
  function pickBracket(bracketId) {
    updateSection({ activeId: bracketId }, false);
  }
  function clearSection() {
    if (!ready) return;
    const fresh = { id: newId("b"), lines: [] };
    updateSection({ brackets: [fresh], activeId: fresh.id }, true);
    setNotice("");
    setShowResult(false);
    setConfirmClear(false);
  }
  function undo() {
    if (!history.length) return;
    setData(history[history.length - 1]);
    setHistory(history.slice(0, -1));
    setNotice("");
  }
  function askClear() {
    if (confirmClear) {
      clearSection();
      return;
    }
    setConfirmClear(true);
    if (clearTimer.current) clearTimeout(clearTimer.current);
    clearTimer.current = setTimeout(() => setConfirmClear(false), 5e3);
  }
  function fallbackCopy(value) {
    try {
      const area = document.createElement("textarea");
      area.value = value;
      area.setAttribute("readonly", "");
      area.style.position = "fixed";
      area.style.top = "-1000px";
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand("copy");
      document.body.removeChild(area);
      return ok;
    } catch (error) {
      return false;
    }
  }
  function copyReport() {
    const done = (ok) => {
      setCopyMsg(ok ? "\u0627\u062A\u0646\u0633\u062E. \u0627\u0644\u0635\u0642\u0647 \u0641\u064A \u0648\u0627\u062A\u0633\u0627\u0628 \u0623\u0648 \u0625\u0643\u0633\u0644." : "\u0627\u0644\u0646\u0633\u062E \u0644\u0648\u062D\u062F\u0647 \u0645\u0634 \u0634\u063A\u0627\u0644 \u0647\u0646\u0627. \u0639\u0644\u0645 \u0639\u0644\u0649 \u0627\u0644\u0646\u0635 \u062A\u062D\u062A \u0648\u0627\u0646\u0633\u062E\u0647.");
      if (!ok) setShowText(true);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(
        () => done(true),
        () => done(fallbackCopy(text))
      );
    } else {
      done(fallbackCopy(text));
    }
  }
  function onKey(event) {
    if (event.key === "Enter") {
      event.preventDefault();
      addLine();
    }
  }
  const liveQty = pending.kind === "ready" ? lineQty(active, pending.line, settings) : null;
  const liveCost = pending.kind === "ready" ? lineCost(active, pending.line, settings) : null;
  const liveUnit = pending.kind === "ready" ? lineUnit(active, pending.line) : "";
  const liveDigits = pending.kind === "ready" ? lineDigits(active, pending.line) : 0;
  const chipDraft = draft;
  const reportActions = <div className={"hz-result-actions"}>{<FileButton variant={"primary"} onClick={downloadPdf} disabled={busy === "pdf"}>{busy === "pdf" ? "\u0628\u062C\u0647\u0632 \u0627\u0644\u0640 PDF..." : "\u062A\u062D\u0645\u064A\u0644 PDF"}</FileButton>}{<FileButton variant={"primary"} onClick={downloadXlsx} disabled={busy === "xlsx"}>{busy === "xlsx" ? "\u0628\u062C\u0647\u0632 \u0627\u0644\u0625\u0643\u0633\u0644..." : "\u062A\u062D\u0645\u064A\u0644 Excel"}</FileButton>}{<FileButton variant={"secondary"} onClick={copyReport}>انسخ التقرير</FileButton>}{<FileButton variant={"ghost"} onClick={() => setShowText((open) => !open)}>{showText ? "\u0627\u0642\u0641\u0644 \u0627\u0644\u0646\u0635" : "\u0623\u0648 \u0639\u0644\u0645 \u0639\u0644\u0649 \u0627\u0644\u0646\u0635"}</FileButton>}</div>;
  return <FileCard lang={"ar"} dir={"rtl"}>{<div className={"hz-logo"}>{<img src={BRAND.logo} alt={BRAND.logoAlt} width={360} height={226} />}</div>}{<div className={"hz-account"}>{<span className={"hz-account-mail"} dir={"ltr"}>{user ? user.email : ""}</span>}{<span className={"hz-account-state"}>{syncStatus === "saving" ? "بيتحفظ..." : syncStatus === "error" ? "الحفظ مش شغال دلوقتي" : savedAt ? "محفوظ على حسابك" : ""}</span>}{<button type={"button"} className={"hz-account-out"} onClick={() => void signOut()}>خروج</button>}</div>}{<ProjectsBar projects={projects} current={project} disabled={syncStatus === "loading"} onOpen={(id) => void switchProject(id)} onNew={(name) => void createNewProject(name)} onRename={(name) => void renameCurrent(name)} onDelete={() => void deleteCurrent()} />}{<Header title={APP_TITLE} fact={grand.cost > 0 ? `${money(grand.cost)} \u062C.\u0645` : void 0} factKnown={grand.cost > 0} intro={<Fragment>{<span className={"hz-company"}>{COMPANY}</span>}{<span className={"hz-byline"}>{<bdi dir={"rtl"}>{OWNER}</bdi>}{<bdi dir={"ltr"} className={"hz-phone"}>{OWNER_PHONE}</bdi>}</span>}برنامج واحد لستة بنود: حفر وإحلال وحديد وخرسانة وكهرباء وسباكة وتشطيبات. كل قسم بوحدته وبأقواسه، وعلامة = بتجمع الأقسام كلها في تقرير واحد بإجمالي عام.</Fragment>} />}{<Group label={"\u0627\u0644\u0642\u0633\u0645"} heading={sectionDef(active).title}>{<div className={"hz-tabs"} role={"tablist"} aria-label={"\u0627\u0644\u0623\u0642\u0633\u0627\u0645"}>{SECTIONS.map((item) => {
        const count = liveNorm[item.id].brackets.reduce(
          (total, bracket) => total + (bracket.lines || []).length,
          0
        );
        const on2 = active === item.id;
        return <button type={"button"} role={"tab"} aria-selected={on2} className={on2 ? "hz-tab is-on" : "hz-tab"} onClick={() => pickSection(item.id)} key={item.id}>{item.label}{count > 0 && <span className={"hz-tab-count"}>{count}</span>}</button>;
      })}</div>}{<p className={"hz-sec-note"}>{NOTES[active]}</p>}{<div className={"hz-stack"}>{brackets.map((bracket, index) => {
        const on2 = bracket.id === activeId;
        const lines = bracket.lines || [];
        const totals = bracketTotals(active, bracket, settings);
        return <div className={on2 ? "hz-bracket is-active" : "hz-bracket"} key={bracket.id}>{<div className={"hz-head"}>{<button type={"button"} className={"hz-name"} onClick={() => pickBracket(bracket.id)} aria-pressed={on2}>قوس {index + 1}{lines.length > 0 && <span className={"hz-count"}> · {itemsPhrase(lines.length)}</span>}</button>}{<div className={"hz-head-end"}>{<span className={"hz-sum"}>{totals.cost > 0 && !(active === "concrete" && settings.typedQty) ? <Fragment>{<Money value={totals.cost} />}{<Unit>ج.م</Unit>}</Fragment> : active === "finishing" || active === "elec" ? <span className={"hz-sum-quiet"}>{itemsPhrase(totals.lines)}</span> : <Fragment>{<Num value={totals.qty} />}{<Unit>{active === "rebar" ? "\u0643\u062C\u0645" : "\u0645\xB3"}</Unit>}</Fragment>}</span>}{brackets.length > 1 && <button type={"button"} className={"hz-del"} onClick={() => removeBracket(bracket.id)} aria-label={`\u062D\u0630\u0641 \u0642\u0648\u0633 ${index + 1}`}>×</button>}</div>}</div>}{lines.length > 0 && <div className={"hz-lines"}>{lines.map((line) => {
            const value = lineQty(active, line, settings);
            const digits = lineDigits(active, line);
            const cost = lineCost(active, line, settings);
            return <div className={"hz-line"} key={line.id}>{<div className={"hz-line-main"}>{<span className={"hz-line-title"}>{lineTitle(active, line)}</span>}{<span className={"hz-line-detail"}>{<Parts parts={lineDetail(active, line)} />}</span>}</div>}{<div className={"hz-line-end"}>{<span className={"hz-line-qty"}>{<span className={"hz-qty"}>{<Num value={value} digits={digits} />}{<Unit>{lineUnit(active, line)}</Unit>}</span>}{cost !== null && <span className={"hz-cost"}>{<Money value={cost} />}{<Unit>ج.م</Unit>}</span>}</span>}{line.id !== "pending-row" && <button type={"button"} className={"hz-del"} onClick={() => removeLine(bracket.id, line.id)} aria-label={"\u062D\u0630\u0641 \u0627\u0644\u0633\u0637\u0631"}>×</button>}</div>}</div>;
          })}</div>}{on2 && <div className={"hz-form"}>{active === "rebar" && <Fragment>{<div className={"hz-block"}>{<span className={"hz-label"}>القطر (مم)</span>}{<div className={"hz-dia-row"}>{<input className={"hz-input hz-input-dia"} inputMode={"numeric"} enterKeyHint={"done"} autoComplete={"off"} dir={"ltr"} value={chipDraft.dia} placeholder={"16"} onChange={(event) => setDraft({ dia: event.target.value })} onKeyDown={onKey} />}{<div className={"hz-dia-chips"}>{REBAR_DIAMETERS.map((dia) => <button type={"button"} className={Number(chipDraft.dia) === dia ? "hz-dia is-on" : "hz-dia"} aria-pressed={Number(chipDraft.dia) === dia} onClick={() => setDraft({ dia: String(dia) })} key={dia}>{dia}</button>)}</div>}</div>}</div>}{<div className={"hz-fields"}>{<Field label={"\u0639\u062F\u062F \u0627\u0644\u0623\u0633\u064A\u0627\u062E"} value={chipDraft.count} placeholder={"4"} mode={"numeric"} onKey={onKey} onChange={(event) => setDraft({ count: event.target.value })} />}{<Field label={"\u0627\u0644\u0637\u0648\u0644 (\u0645)"} value={chipDraft.len} placeholder={"12.00"} onKey={onKey} onChange={(event) => setDraft({ len: event.target.value })} />}</div>}{<div className={"hz-extra"}>{<Field label={"\u0648\u0635\u0644\u0629 %"} value={section.lap} placeholder={"0"} onKey={onKey} onChange={(event) => updateSection({ lap: event.target.value }, false)} />}{<Field label={"\u0647\u0627\u0644\u0643 %"} value={section.wastage} placeholder={"0"} onKey={onKey} onChange={(event) => updateSection({ wastage: event.target.value }, false)} />}{<Field label={"\u0633\u0639\u0631 \u0627\u0644\u0637\u0646 (\u062C.\u0645)"} value={section.price} placeholder={"\u0627\u062E\u062A\u064A\u0627\u0631\u064A"} onKey={onKey} onChange={(event) => updateSection({ price: event.target.value }, false)} />}{<Field label={"\u0645\u0635\u0646\u0639\u064A\u0629 \u0627\u0644\u0637\u0646 (\u062C.\u0645)"} value={section.labor} placeholder={"\u0627\u062E\u062A\u064A\u0627\u0631\u064A"} onKey={onKey} onChange={(event) => updateSection({ labor: event.target.value }, false)} />}{<span className={"hz-hint"}>الوصلة والهالك زيادات اختيارية على الوزن، وسعر الطن انت اللي بتكتبه.</span>}</div>}</Fragment>}{active === "concrete" && <Fragment>{<div className={"hz-block"}>{<span className={"hz-label"}>العنصر</span>}{<Chips items={CONCRETE_ELEMENTS} value={chipDraft.type} label={"\u0627\u0644\u0639\u0646\u0635\u0631"} onPick={(id) => setDraft({ type: id })} />}{<span className={"hz-unitnote"}>الحجم = العدد × الطول × العرض × الارتفاع، كله بالمتر.</span>}</div>}{<div className={"hz-fields"}>{<Field label={"\u0627\u0644\u0639\u062F\u062F"} value={chipDraft.count} placeholder={"4"} mode={"numeric"} onKey={onKey} onChange={(event) => setDraft({ count: event.target.value })} />}{<Field label={"\u0627\u0644\u0637\u0648\u0644 (\u0645)"} value={chipDraft.len} placeholder={"2.00"} onKey={onKey} onChange={(event) => setDraft({ len: event.target.value })} />}{<Field label={"\u0627\u0644\u0639\u0631\u0636 (\u0645)"} value={chipDraft.wid} placeholder={"1.50"} onKey={onKey} onChange={(event) => setDraft({ wid: event.target.value })} />}{<Field label={"\u0627\u0644\u0627\u0631\u062A\u0641\u0627\u0639 \u0623\u0648 \u0627\u0644\u0633\u0645\u0643 (\u0645)"} value={chipDraft.hgt} placeholder={"0.40"} onKey={onKey} onChange={(event) => setDraft({ hgt: event.target.value })} />}</div>}{<div className={"hz-extra"}>{<Field label={"\u0633\u0639\u0631 \u0627\u0644\u0645\u062A\u0631 \u0644\u0644\u0628\u0646\u062F (\u062C.\u0645)"} value={chipDraft.price} placeholder={"\u0627\u062E\u062A\u064A\u0627\u0631\u064A"} onKey={onKey} onChange={(event) => setDraft({ price: event.target.value })} />}{<Field label={"\u0647\u0627\u0644\u0643 %"} value={section.wastage} placeholder={"0"} onKey={onKey} onChange={(event) => updateSection({ wastage: event.target.value }, false)} />}{<span className={"hz-hint"}>سعر البند لو كتبته بيلغي الخلطة للبند ده لوحده. والهالك زيادة اختيارية على الحجم.</span>}</div>}{<div className={"hz-mix"}>{<div className={"hz-mix-head"}>{<span className={"hz-mix-title"}>خلطة المتر المكعب</span>}{<span className={"hz-mix-total"}>{<Money value={concreteMix.total} />} ج.م / م³</span>}</div>}{concreteMix.lines.map((line) => <div className={"hz-mix-item"} key={line.id}>{<div className={"hz-mix-item-head"}>{<span className={"hz-label hz-label-bold"}>{line.label}</span>}{<span className={"hz-mix-item-cost"}>{line.cost > 0 ? <Fragment>{<Money value={line.cost} />} ج.م</Fragment> : "\u2014"}</span>}</div>}{<div className={"hz-fields"}>{<Field label={`\u0627\u0644\u0643\u0645\u064A\u0629 \u0644\u0644\u0645\u062A\u0631 (${line.unit})`} value={section.mix && section.mix[line.qtyKey] || ""} placeholder={line.id === "cement" ? "350" : "0.80"} onKey={onKey} onChange={(event) => updateMix(line.qtyKey, event.target.value)} />}{<Field label={line.priceUnit === "\u0637\u0646" ? "\u0633\u0639\u0631 \u0627\u0644\u0637\u0646 (\u062C.\u0645)" : "\u0633\u0639\u0631 \u0627\u0644\u0645\u062A\u0631 \u0627\u0644\u0645\u0643\u0639\u0628 (\u062C.\u0645)"} value={section.mix && section.mix[line.priceKey] || ""} placeholder={line.id === "cement" ? "2200" : "350"} onKey={onKey} onChange={(event) => updateMix(line.priceKey, event.target.value)} />}</div>}</div>)}</div>}{<div className={"hz-mix-total-qty"}>{<div className={"hz-fields"}>{<Field label={"\u0627\u0644\u0643\u0645\u064A\u0629 \u0627\u0644\u0643\u0644\u064A\u0629 \u0644\u0644\u062E\u0631\u0633\u0627\u0646\u0629 (\u0645\xB3)"} value={section.totalQty} placeholder={concretePart.buy > 0 ? fmt(concretePart.buy) : "0.00"} onKey={onKey} onChange={(event) => updateSection({ totalQty: event.target.value }, false)} />}{<Field label={"\u0633\u0639\u0631 \u0627\u0644\u0645\u062A\u0631 \u0628\u062F\u0644 \u0627\u0644\u062E\u0644\u0637\u0629 (\u062C.\u0645)"} value={section.price} placeholder={"\u0627\u062E\u062A\u064A\u0627\u0631\u064A"} onKey={onKey} onChange={(event) => updateSection({ price: event.target.value }, false)} />}{<Field label={"\u0645\u0635\u0646\u0639\u064A\u0629 \u0627\u0644\u0645\u062A\u0631 \u0627\u0644\u0645\u0643\u0639\u0628 (\u062C.\u0645)"} value={section.labor} placeholder={"\u0627\u062E\u062A\u064A\u0627\u0631\u064A"} onKey={onKey} onChange={(event) => updateSection({ labor: event.target.value }, false)} />}</div>}{<span className={"hz-hint"}>{concretePart.typedQty ? "\u0627\u0644\u0643\u0645\u064A\u0629 \u062F\u064A \u0627\u0644\u0644\u064A \u0627\u0646\u062A \u0643\u062A\u0628\u062A\u0647\u0627\u060C \u0648\u0627\u0644\u062A\u0643\u0644\u0641\u0629 \u0628\u062A\u062A\u062D\u0633\u0628 \u0639\u0644\u064A\u0647\u0627." : `\u0633\u0627\u064A\u0628\u0647\u0627 \u0641\u0627\u0636\u064A\u0629\u060C \u0641\u0647\u064A \u0645\u062C\u0645\u0648\u0639 \u0633\u0637\u0648\u0631 \u0627\u0644\u0639\u0646\u0627\u0635\u0631 (${fmt(
                  concretePart.buy
                )} \u0645\xB3) \u0648\u0628\u062A\u062A\u062D\u062F\u062F \u0644\u0648\u062D\u062F\u0647\u0627.`}</span>}</div>}{<div className={"hz-mix-eq"}>{<div className={"hz-mix-eq-cell"}>{<span className={"hz-mix-eq-label"}>الكمية الكلية</span>}{<span className={"hz-mix-eq-value"}>{<Num value={concretePart.totalQty} digits={2} />}{<Unit>م³</Unit>}</span>}</div>}{<span className={"hz-mix-eq-op"}>×</span>}{<div className={"hz-mix-eq-cell"}>{<span className={"hz-mix-eq-label"}>تكلفة المتر</span>}{<span className={"hz-mix-eq-value"}>{<Money value={concretePart.unitPrice} />}{<Unit>ج.م</Unit>}</span>}</div>}{<span className={"hz-mix-eq-op"}>=</span>}{<div className={"hz-mix-eq-cell hz-mix-eq-total"}>{<span className={"hz-mix-eq-label"}>التكلفة الكلية</span>}{<span className={"hz-mix-eq-value"}>{<Money value={concretePart.cost} />}{<Unit>ج.م</Unit>}</span>}</div>}</div>}{concretePart.labor > 0 && <p className={"hz-hint"}>المصنعية على المصبوب بس: {<Money value={concretePart.labor} />} ج.م × {<Money value={concretePart.laborQty} />} م³ = {<Money value={concretePart.laborCost} />} ج.م.</p>}{concretePart.ownCost > 0 && <p className={"hz-hint"}>في {itemsPhrase(concretePart.lines)} بسعر مورد خاص بيها: {<Money value={concretePart.ownQty} />} م³ بتكلفة {<Money value={concretePart.ownCost} />} ج.م، محسوبة بسعرها ومش داخلة في الضرب.</p>}</Fragment>}{(active === "dig" || active === "fill") && <Fragment>{active === "fill" && <div className={"hz-block"}>{<span className={"hz-label"}>خلطة الإحلال</span>}{<div className={"hz-fields"}>{<Field label={"\u0646\u0633\u0628\u0629 \u0627\u0644\u0631\u0645\u0644 %"} value={section.mix && section.mix.sandPct || ""} placeholder={"50"} onKey={onKey} onChange={(event) => updateMix("sandPct", event.target.value)} />}{<Field label={"\u0646\u0633\u0628\u0629 \u0627\u0644\u0631\u0643\u0627\u0645 %"} value={section.mix && section.mix.aggPct || ""} placeholder={"50"} onKey={onKey} onChange={(event) => updateMix("aggPct", event.target.value)} />}</div>}{<div className={"hz-fields"}>{<Field label={"\u0633\u0639\u0631 \u0645\u062A\u0631 \u0627\u0644\u0631\u0645\u0644 (\u062C.\u0645)"} value={section.mix && section.mix.sandPrice || ""} placeholder={"180"} onKey={onKey} onChange={(event) => updateMix("sandPrice", event.target.value)} />}{<Field label={"\u0633\u0639\u0631 \u0645\u062A\u0631 \u0627\u0644\u0631\u0643\u0627\u0645 (\u062C.\u0645)"} value={section.mix && section.mix.aggPrice || ""} placeholder={"240"} onKey={onKey} onChange={(event) => updateMix("aggPrice", event.target.value)} />}</div>}{<span className={"hz-unitnote"}>{"تكلفة المتر من الخلطة: " + fmt(fillMixCost(section.mix).total) + " ج.م"}</span>}</div>}{<div className={"hz-fields"}>{<Field label={"\u0627\u0644\u0639\u062F\u062F"} value={chipDraft.count} placeholder={"4"} onKey={onKey} onChange={(event) => setDraft({ count: event.target.value })} />}{<Field label={"\u0627\u0644\u0637\u0648\u0644 (\u0645)"} value={chipDraft.len} placeholder={"2.00"} onKey={onKey} onChange={(event) => setDraft({ len: event.target.value })} />}{<Field label={"\u0627\u0644\u0639\u0631\u0636 (\u0645)"} value={chipDraft.wid} placeholder={"1.50"} onKey={onKey} onChange={(event) => setDraft({ wid: event.target.value })} />}{<Field label={active === "dig" ? "\u0627\u0644\u0639\u0645\u0642 (\u0645)" : "\u0627\u0644\u0627\u0631\u062A\u0641\u0627\u0639 (\u0645)"} value={chipDraft.hgt} placeholder={"0.40"} onKey={onKey} onChange={(event) => setDraft({ hgt: event.target.value })} />}</div>}{<div className={"hz-extra"}>{<Field label={"\u0633\u0639\u0631 \u0627\u0644\u0645\u062A\u0631 \u0644\u0644\u0628\u0646\u062F (\u062C.\u0645)"} value={chipDraft.price} placeholder={"\u0627\u062E\u062A\u064A\u0627\u0631\u064A"} onKey={onKey} onChange={(event) => setDraft({ price: event.target.value })} />}{<Field label={active === "dig" ? "\u0633\u0639\u0631 \u0627\u0644\u0645\u062A\u0631 \u0627\u0644\u0645\u0643\u0639\u0628 (\u062C.\u0645)" : "\u0633\u0639\u0631 \u0627\u0644\u0645\u062A\u0631 \u0628\u062F\u0644 \u0627\u0644\u062E\u0644\u0637\u0629 (\u062C.\u0645)"} value={section.price} placeholder={"\u0627\u062E\u062A\u064A\u0627\u0631\u064A"} onKey={onKey} onChange={(event) => updateSection({ price: event.target.value }, false)} />}{<Field label={active === "dig" ? "\u0645\u0639\u0627\u0645\u0644 \u0627\u0644\u0627\u0646\u062A\u0641\u0627\u0634 %" : "\u0645\u0639\u0627\u0645\u0644 \u0627\u0644\u062F\u0645\u0643 %"} value={section.factor} placeholder={"0"} onKey={onKey} onChange={(event) => updateSection({ factor: event.target.value }, false)} />}{<Field label={"\u0645\u0635\u0646\u0639\u064A\u0629 \u0627\u0644\u0645\u062A\u0631 \u0627\u0644\u0645\u0643\u0639\u0628 (\u062C.\u0645)"} value={section.labor} placeholder={"\u0627\u062E\u062A\u064A\u0627\u0631\u064A"} onKey={onKey} onChange={(event) => updateSection({ labor: event.target.value }, false)} />}{<span className={"hz-hint"}>السعر والمصنعية على المتر المكعب، والمعامل اختياري وبيتحسب عليه السعر والمصنعية.</span>}</div>}</Fragment>}{active === "finishing" && <Fragment>{<div className={"hz-block"}>{<span className={"hz-label"}>البند</span>}{<Chips items={FINISH_BANDS} value={chipDraft.band} label={"\u0627\u0644\u0628\u0646\u062F"} onPick={(id) => setDraft({ band: id })} />}{<span className={"hz-unitnote"}>{finishBand(chipDraft.band).unit === "m2" ? "\u0627\u0644\u0648\u062D\u062F\u0629: \u0645\xB2 \xB7 \u0627\u0644\u0643\u0645\u064A\u0629 = \u0627\u0644\u0639\u062F\u062F \xD7 \u0627\u0644\u0637\u0648\u0644 \xD7 \u0627\u0644\u0639\u0631\u0636" : "\u0627\u0644\u0648\u062D\u062F\u0629: \u0639\u062F\u062F \xB7 \u0627\u0644\u0643\u0645\u064A\u0629 = \u0627\u0644\u0639\u062F\u062F\u060C \u0648\u0627\u0644\u0645\u0642\u0627\u0633 \u0627\u062E\u062A\u064A\u0627\u0631\u064A \u0644\u0644\u0648\u0635\u0641"}</span>}</div>}{<div className={finishBand(chipDraft.band).unit === "m2" ? "hz-fields hz-fields-3" : "hz-fields"}>{<Field label={"\u0627\u0644\u0639\u062F\u062F"} value={chipDraft.count} placeholder={finishBand(chipDraft.band).unit === "m2" ? "1" : "5"} mode={"numeric"} onKey={onKey} onChange={(event) => setDraft({ count: event.target.value })} />}{<Field label={finishBand(chipDraft.band).unit === "m2" ? "\u0627\u0644\u0637\u0648\u0644 (\u0645)" : "\u0627\u0644\u0637\u0648\u0644 (\u0645) \u0627\u062E\u062A\u064A\u0627\u0631\u064A"} value={chipDraft.len} placeholder={"3.00"} onKey={onKey} onChange={(event) => setDraft({ len: event.target.value })} />}{<Field label={finishBand(chipDraft.band).unit === "m2" ? "\u0627\u0644\u0639\u0631\u0636 (\u0645)" : "\u0627\u0644\u0639\u0631\u0636 (\u0645) \u0627\u062E\u062A\u064A\u0627\u0631\u064A"} value={chipDraft.wid} placeholder={"2.50"} onKey={onKey} onChange={(event) => setDraft({ wid: event.target.value })} />}</div>}{<div className={"hz-extra"}>{<Field label={finishBand(chipDraft.band).unit === "m2" ? "\u0633\u0639\u0631 \u0627\u0644\u0645\u062A\u0631 (\u062C.\u0645)" : "\u0633\u0639\u0631 \u0627\u0644\u0648\u062D\u062F\u0629 (\u062C.\u0645)"} value={chipDraft.price} placeholder={"\u0627\u062E\u062A\u064A\u0627\u0631\u064A"} onKey={onKey} onChange={(event) => setDraft({ price: event.target.value })} />}{<Field label={"\u0645\u0635\u0646\u0639\u064A\u0629 \u0627\u0644\u0645\u062A\u0631 \u0627\u0644\u0645\u0631\u0628\u0639 (\u062C.\u0645)"} value={section.labor} placeholder={"\u0627\u062E\u062A\u064A\u0627\u0631\u064A"} onKey={onKey} onChange={(event) => updateSection({ labor: event.target.value }, false)} />}{<Field label={"\u0645\u0635\u0646\u0639\u064A\u0629 \u0627\u0644\u0639\u062F\u062F / \u0627\u0644\u0646\u0642\u0637\u0629 (\u062C.\u0645)"} value={section.laborCount} placeholder={"\u0627\u062E\u062A\u064A\u0627\u0631\u064A"} onKey={onKey} onChange={(event) => updateSection({ laborCount: event.target.value }, false)} />}{<Field label={"\u0647\u0627\u0644\u0643 % (\u0645\u0633\u0627\u062D\u0627\u062A)"} value={section.wastage} placeholder={"0"} onKey={onKey} onChange={(event) => updateSection({ wastage: event.target.value }, false)} />}{<span className={"hz-hint"}>السعر اختياري، ومفيش أي تكلفة لحد ما تكتبه. والهالك بيتحسب على بنود المساحات بس، مش على الأبواب والشبابيك.</span>}</div>}</Fragment>}{active === "elec" && <Fragment>{<div className={"hz-block"}>{<span className={"hz-label"}>البند</span>}{<Chips items={ELEC_BANDS} value={chipDraft.band} label={"\u0627\u0644\u0628\u0646\u062F"} onPick={(id) => setDraft({ band: id })} />}{<span className={"hz-unitnote"}>{elecBand(chipDraft.band).unit === "m" ? "\u0627\u0644\u0648\u062D\u062F\u0629: \u0645.\u0637 \xB7 \u0627\u0644\u0643\u0645\u064A\u0629 = \u0627\u0644\u0639\u062F\u062F \xD7 \u0627\u0644\u0637\u0648\u0644\u060C \u0648\u0627\u0644\u0642\u0637\u0631 \u0623\u0648 \u0627\u0644\u0645\u0642\u0627\u0633 \u0645\u0637\u0644\u0648\u0628" : "\u0627\u0644\u0648\u062D\u062F\u0629: \u0639\u062F\u062F \xB7 \u0627\u0644\u0643\u0645\u064A\u0629 = \u0627\u0644\u0639\u062F\u062F\u060C \u0648\u0627\u0644\u0633\u0639\u0631 \u0644\u0644\u0642\u0637\u0639\u0629"}</span>}</div>}{<div className={elecBand(chipDraft.band).unit === "m" ? "hz-fields" : "hz-fields is-single"}>{<Field label={elecBand(chipDraft.band).unit === "m" ? "\u0627\u0644\u0639\u062F\u062F (\u0645\u0633\u0627\u0631\u0627\u062A)" : "\u0627\u0644\u0639\u062F\u062F"} value={chipDraft.count} placeholder={elecBand(chipDraft.band).unit === "m" ? "1" : "4"} mode={"numeric"} onKey={onKey} onChange={(event) => setDraft({ count: event.target.value })} />}{elecBand(chipDraft.band).unit === "m" && <Fragment>{<Field label={"\u0627\u0644\u0637\u0648\u0644 (\u0645)"} value={chipDraft.len} placeholder={"12.00"} onKey={onKey} onChange={(event) => setDraft({ len: event.target.value })} />}{<Field label={"\u0642\u0637\u0631 \u0627\u0644\u0645\u0627\u0633\u0648\u0631\u0629 \u0623\u0648 \u0645\u0642\u0627\u0633 \u0627\u0644\u0633\u0644\u0643"} value={chipDraft.size} placeholder={"1/2 \u0628\u0648\u0635\u0629 \u0623\u0648 3 \xD7 2.5 \u0645\u0645\xB2"} mode={"text"} wide bold big onKey={onKey} onChange={(event) => setDraft({ size: event.target.value })} />}</Fragment>}</div>}{<div className={"hz-extra"}>{<Field label={elecBand(chipDraft.band).unit === "m" ? "\u0633\u0639\u0631 \u0627\u0644\u0645\u062A\u0631 (\u062C.\u0645)" : "\u0633\u0639\u0631 \u0627\u0644\u0648\u062D\u062F\u0629 (\u062C.\u0645)"} value={chipDraft.price} placeholder={"\u0627\u062E\u062A\u064A\u0627\u0631\u064A"} onKey={onKey} onChange={(event) => setDraft({ price: event.target.value })} />}{<Field label={"\u0645\u0635\u0646\u0639\u064A\u0629 \u0627\u0644\u0645\u062A\u0631 \u0627\u0644\u0637\u0648\u0644\u064A (\u062C.\u0645)"} value={section.labor} placeholder={"\u0627\u062E\u062A\u064A\u0627\u0631\u064A"} onKey={onKey} onChange={(event) => updateSection({ labor: event.target.value }, false)} />}{<Field label={"\u0645\u0635\u0646\u0639\u064A\u0629 \u0627\u0644\u0646\u0642\u0637\u0629 (\u062C.\u0645)"} value={section.laborCount} placeholder={"\u0627\u062E\u062A\u064A\u0627\u0631\u064A"} onKey={onKey} onChange={(event) => updateSection({ laborCount: event.target.value }, false)} />}{<Field label={"\u0647\u0627\u0644\u0643 % (\u0645\u0648\u0627\u0633\u064A\u0631 \u0648\u0623\u0633\u0644\u0627\u0643)"} value={section.wastage} placeholder={"0"} onKey={onKey} onChange={(event) => updateSection({ wastage: event.target.value }, false)} />}{<span className={"hz-hint"}>السعر اختياري، ومفيش أي تكلفة لحد ما تكتبه. والهالك بيتحسب على المواسير والأسلاك بس، مش على النقط والقطع.</span>}</div>}</Fragment>}{<div className={"hz-live"} aria-live={"polite"}>{<span className={"hz-live-line"}>{liveQty !== null ? <Fragment>كمية السطر ده {<b>{<Num value={liveQty} digits={liveDigits} />}{<Unit>{liveUnit}</Unit>}</b>}</Fragment> : "\u0627\u0643\u062A\u0628 \u0627\u0644\u0623\u0631\u0642\u0627\u0645\u060C \u0648\u0627\u0644\u0643\u0645\u064A\u0629 \u0628\u062A\u0638\u0647\u0631 \u0647\u0646\u0627"}</span>}{liveCost !== null && <span className={"hz-live-line"}>تكلفته {<b>{<Money value={liveCost} />}{<Unit>ج.م</Unit>}</b>}</span>}{<span className={"hz-live-total"}>إجمالي القسم {<b>{<Money value={sum.cost} />}{<Unit>ج.م</Unit>}</b>}</span>}{<span className={"hz-live-total"}>الإجمالي العام {<b>{<Money value={grand.cost} />}{<Unit>ج.م</Unit>}</b>}</span>}</div>}{<FileButton variant={"secondary"} onClick={addLine}>أضف السطر للقوس</FileButton>}{notice && <p className={"hz-error"} role={"alert"}>{notice}</p>}</div>}</div>;
      })}</div>}{<Caption>دوس على أي قوس عشان تكتب فيه، والأرقام بتتحفظ على حسابك.</Caption>}{<div className={"hz-actions"}>{<FileButton variant={"secondary"} onClick={addBracket}>+ قوس جديد</FileButton>}{<FileButton variant={"primary"} onClick={showTotal}>= الجمع النهائي</FileButton>}</div>}{<div className={"hz-actions hz-actions-quiet"}>{<FileButton variant={"ghost"} onClick={undo} disabled={!history.length}>تراجع</FileButton>}{<FileButton variant={"ghost"} onClick={askClear}>{confirmClear ? "\u0645\u062A\u0623\u0643\u062F\u061F \u0627\u0645\u0633\u062D \u0627\u0644\u0642\u0633\u0645" : "\u0645\u0633\u062D \u0627\u0644\u0642\u0633\u0645"}</FileButton>}</div>}</Group>}{showResult && grand.lines > 0 && <Group label={"\u0627\u0644\u062A\u0642\u0631\u064A\u0631"} heading={"\u0627\u0644\u062C\u0645\u0639 \u0627\u0644\u0646\u0647\u0627\u0626\u064A"}>{<div className={"hz-result"} ref={resultRef}>{<div className={"hz-result-head"}>{<span className={"hz-result-title"}>إجمالي الأقسام</span>}{<span className={"hz-company hz-company-report"}>{COMPANY}</span>}{<button type={"button"} className={"hz-del"} onClick={() => setShowResult(false)} aria-label={"\u0642\u0641\u0644 \u0627\u0644\u0646\u062A\u064A\u062C\u0629"}>×</button>}</div>}{<p className={"hz-result-owner"}>{<bdi dir={"rtl"} className={"hz-sign"}>{OWNER}</bdi>}{<bdi dir={"ltr"} className={"hz-phone"}>{OWNER_PHONE}</bdi>}{<span className={"hz-result-date"}>{todayLabel()}</span>}</p>}{<div className={"hz-result-total"}>{<span className={"hz-result-money"}>{<Money value={grand.cost} />}{<span className={"hz-result-unit"}>ج.م</span>}</span>}{<span className={"hz-result-sub"}>{grand.lines ? `${countPhrase(grand.sections, {
          one: "\u0642\u0633\u0645 \u0648\u0627\u062D\u062F",
          two: "\u0642\u0633\u0645\u064A\u0646",
          few: "\u0623\u0642\u0633\u0627\u0645",
          many: "\u0642\u0633\u0645"
        })} \xB7 ${itemsPhrase(grand.lines)}` : ""}</span>}{grand.unpriced > 0 && <span className={"hz-result-note"}>في {itemsPhrase(grand.unpriced)} من غير سعر، فمش داخلين في الإجمالي.</span>}</div>}{<div className={"hz-report"}>{SECTIONS.filter(
        (item) => (liveNorm[item.id].brackets || []).reduce(
          (total, bracket) => total + (bracket.lines || []).length,
          0
        ) > 0 || (parseNum(liveNorm[item.id].totalQty || 0) || 0) > 0
      ).map((item) => {
        const data2 = liveNorm[item.id];
        const part = sectionSummary(item.id, data2);
        const groups = sectionGroups(item.id, data2);
        return <div className={"hz-sec"} key={item.id}>{<div className={"hz-sec-head"}>{<span className={"hz-sec-title"}>{item.title}</span>}{(part.lines > 0 || part.totalQty > 0) && <span className={"hz-sec-qty"}>{<Parts parts={sectionHeadline(item.id, part)} />}</span>}</div>}{(part.lines > 0 || part.cost > 0) && <Fragment>{<div className={"hz-sec-meta"}>{<span>{part.lines > 0 ? itemsPhrase(part.lines) : "\u0643\u0645\u064A\u0629 \u0643\u0644\u064A\u0629"}</span>}{part.cost > 0 && <Fragment>{<span className={"hz-sep"}>•</span>}{<span>{<Money value={part.cost} />} ج.م</span>}</Fragment>}{part.priced < part.lines && <Fragment>{<span className={"hz-sep"}>•</span>}{<span>في بنود من غير سعر</span>}</Fragment>}</div>}{groups.map((group) => <div className={"hz-rep"} key={group.key}>{<div className={"hz-rep-head"}>{<span className={"hz-rep-name"}>{group.label}</span>}{<span className={"hz-rep-qty"}>{<Num value={group.qty} digits={group.digits} />}{<Unit>{group.unit}</Unit>}</span>}</div>}{<div className={"hz-rep-meta"}>{<span>{itemsPhrase(group.lines.length)}</span>}{group.priced > 0 && <Fragment>{<span className={"hz-sep"}>•</span>}{<span>{<Money value={group.cost} />} ج.م</span>}</Fragment>}</div>}{<ul className={"hz-lens"}>{group.lines.map((entry, index) => <li key={index}>{<Parts parts={entry.parts} />}</li>)}</ul>}</div>)}{item.id === "concrete" && part.settings.mix.filled && <div className={"hz-mix-report"}>{<div className={"hz-mix-report-head"}>{<span>تكلفة متر الخرسانة</span>}{<span>{<Money value={part.settings.mix.total} />} ج.م / م³</span>}</div>}{part.settings.mix.lines.map((line) => <div className={"hz-mix-report-row"} key={line.id}>{<span className={"hz-mix-report-name"}>{line.label}</span>}{<span className={"hz-mix-report-cell"}>{<Num value={line.qty} digits={2} />}{<Unit>{line.unit}</Unit>}</span>}{<span className={"hz-mix-report-cell"}>{<Num value={line.price} digits={Number.isInteger(line.price) ? 0 : 2} />} / {line.priceUnit}</span>}{<span className={"hz-mix-report-cost"}>{<Money value={line.cost} />} ج.م</span>}</div>)}</div>}{sectionNotes(item.id, part).map((note, index) => <p className={"hz-note"} key={index}>{note}</p>)}</Fragment>}</div>;
      })}</div>}{reportActions}{fileMsg && <p className={"hz-copymsg"} role={"status"}>{fileMsg}</p>}{inFrame() && <p className={"hz-hint"}>التحميل من داخل صفحة العرض ممكن المتصفح يمنعه. نزّل نسخة البرنامج وافتحها من عندك، التحميل بيشتغل منها على طول.</p>}{copyMsg && <p className={"hz-copymsg"} role={"status"}>{copyMsg}</p>}{showText && <textarea ref={textRef} className={"hz-text"} readOnly dir={"rtl"} rows={10} value={text} onFocus={(event) => event.target.select()} onClick={(event) => event.target.select()} />}</div>}</Group>}{<Group label={"\u0627\u0644\u0648\u062D\u062F\u0627\u062A"} heading={"\u0643\u0644 \u0642\u0633\u0645 \u0628\u064A\u062D\u0633\u0628 \u0625\u0632\u0627\u064A"}>{<Callout title={"\u0642\u0628\u0644 \u0645\u0627 \u062A\u0639\u062A\u0645\u062F \u0627\u0644\u0623\u0631\u0642\u0627\u0645"} tone={"note"}>{<Paragraph>الحديد: القطر والعدد والطول بالمتر، والوزن = الطول × (القطر² ÷ 162) لكل قطر، والوصلة والهالك زيادات اختيارية، وسعر الطن اختياري. الخرسانة: كل سطر عنصر بعدده وأبعاده، والحجم = العدد × الطول × العرض × الارتفاع. التشطيبات: بنود المساحات بالمتر المربع (العدد × الطول × العرض) وبنود العدد بالقطعة، والهالك على المساحات بس. الكهرباء والسباكة: النقط والقطع بالعدد، والمواسير والأسلاك بالمتر الطولي (العدد × الطول) ومعاها القطر أو المقاس.</Paragraph>}</Callout>}{<Caption>الأسعار انت اللي بتكتبها، والبرنامج مش عارف أسعار السوق.</Caption>}</Group>}{<Closing>ستة بنود في برنامج واحد، وكل قسم بوحدته والتقرير بيجمعهم بإجمالي عام بالجنيه. والتقرير بيتنسخ نص، وبيتنزل ملف PDF وملف إكسل. {persists ? "\u0627\u0644\u0628\u0646\u0648\u062F \u0648\u0627\u0644\u0623\u0633\u0639\u0627\u0631 \u0628\u062A\u062A\u062D\u0641\u0638 \u0639\u0644\u0649 \u062D\u0633\u0627\u0628\u0643\u060C \u0648\u0628\u062A\u0641\u0636\u0644 \u0645\u0648\u062C\u0648\u062F\u0629 \u0639\u0644\u0649 \u0623\u064A \u062C\u0647\u0627\u0632 \u062A\u062F\u062E\u0644 \u0645\u0646\u0647." : "\u0627\u0644\u062D\u0641\u0638 \u0645\u0634 \u0645\u062A\u0627\u062D \u0641\u064A \u0627\u0644\u0635\u0641\u062D\u0629 \u062F\u064A\u060C \u0641\u0627\u0644\u0623\u0631\u0642\u0627\u0645 \u0628\u062A\u0641\u0636\u0644 \u0637\u0648\u0644 \u0645\u0627 \u0627\u0644\u0635\u0641\u062D\u0629 \u0645\u0641\u062A\u0648\u062D\u0629 \u0628\u0633. \u0646\u0632\u0651\u0644 \u0627\u0644\u0628\u0631\u0646\u0627\u0645\u062C \u0648\u0627\u0641\u062A\u062D\u0647 \u0645\u0646 \u0639\u0646\u062F\u0643 \u0639\u0634\u0627\u0646 \u062A\u062A\u062D\u0641\u0638."}</Closing>}{syncStatus === "error" && <p className={"hz-error"}>مش قادر أحفظ على السيرفر: {syncError}</p>}{<div className={"hz-bar-spacer"} aria-hidden={"true"} />}{<div className={"hz-bottombar"}>{<div className={"hz-bottombar-row"}>{<FileButton variant={"primary"} onClick={openReport}>التقرير</FileButton>}{<FileButton variant={"secondary"} onClick={downloadPdf} disabled={busy === "pdf"}>{busy === "pdf" ? "..." : "PDF"}</FileButton>}{<FileButton variant={"secondary"} onClick={downloadXlsx} disabled={busy === "xlsx"}>{busy === "xlsx" ? "..." : "Excel"}</FileButton>}</div>}{fileMsg && <p className={"hz-copymsg"} role={"status"}>{fileMsg}</p>}</div>}</FileCard>;
}
