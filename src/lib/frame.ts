// Helpers the first screen needs. They used to sit in lib/report, which pulled
// the whole PDF and Excel writer into the first download; keeping them here lets
// the export code load only when someone asks for a file.
export function num(value, digits) {
  const n = Number(value);
  if (!Number.isFinite(n)) return "0";
  return new Intl.NumberFormat("en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(n);
}

export function inFrame() {
  try {
    return window.self !== window.top;
  } catch (error) {
    return true;
  }
}
