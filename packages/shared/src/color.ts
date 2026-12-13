/**
 * Colors are written as lowercase `#rrggbbaa` strings everywhere they cross a
 * boundary (wire protocol, files on disk, MCP tools). `null` means transparent.
 */
export type Color = string;

const HEX = /^#([0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;

export function isColor(value: unknown): value is Color {
  return typeof value === "string" && HEX.test(value);
}

/** Normalize any of #rgb, #rgba, #rrggbb, #rrggbbaa to #rrggbbaa. */
export function normalizeColor(value: string): Color {
  if (!HEX.test(value)) throw new Error(`Invalid color "${value}", expected #rrggbb or #rrggbbaa`);
  let hex = value.slice(1).toLowerCase();
  if (hex.length <= 4) hex = [...hex].map((c) => c + c).join("");
  if (hex.length === 6) hex += "ff";
  return `#${hex}`;
}

export function colorToRgba(color: Color): [number, number, number, number] {
  const hex = normalizeColor(color);
  return [
    parseInt(hex.slice(1, 3), 16),
    parseInt(hex.slice(3, 5), 16),
    parseInt(hex.slice(5, 7), 16),
    parseInt(hex.slice(7, 9), 16),
  ];
}

export function rgbaToColor(r: number, g: number, b: number, a: number): Color | null {
  if (a === 0) return null;
  const h = (n: number) => n.toString(16).padStart(2, "0");
  return `#${h(r)}${h(g)}${h(b)}${h(a)}`;
}

export const DEFAULT_PALETTE: Color[] = [
  "#000000ff", "#1d2b53ff", "#7e2553ff", "#008751ff",
  "#ab5236ff", "#5f574fff", "#c2c3c7ff", "#fff1e8ff",
  "#ff004dff", "#ffa300ff", "#ffec27ff", "#00e436ff",
  "#29adffff", "#83769cff", "#ff77a8ff", "#ffccaaff",
];
