import { bytesToBase64, colorToRgba, normalizeColor, TEMPLATE_FORMAT, type Template } from "@pickel/shared";

/**
 * Ready-made 16x16 art for the marketplace, drawn for this app. One character
 * is one pixel; "." is transparent.
 */
const COLORS: Record<string, string> = {
  k: "#1a1c2c", w: "#f4f4f4", g: "#a9b8c6", s: "#6b7f95", d: "#3d4a5f",
  r: "#c8324a", o: "#ef7d3c", y: "#ffd35c", l: "#a7e05a", e: "#3fa648", t: "#23694f",
  b: "#3b5dc9", c: "#41a6f6", a: "#a5ecfa", p: "#5d3a52", n: "#8a4d32", m: "#c98a52",
  f: "#f5d3a6", h: "#ff9ec0",
};

type Rows = string[];

/** Left half plus its mirror image; `shade` darkens colors on the right side. */
const mirror = (half: Rows, shade: Record<string, string> = {}): Rows =>
  half.map((row) => row + [...row].reverse().map((ch) => shade[ch] ?? ch).join(""));

/** Draw single pixels over art: "x,y,c x,y,c". */
function dots(rows: Rows, list: string): Rows {
  const out = rows.map((r) => [...r]);
  for (const dot of list.split(" ")) {
    const [x, y, ch] = dot.split(",");
    out[Number(y)]![Number(x)] = ch!;
  }
  return out.map((r) => r.join(""));
}

/** Slide rows sideways, wrapping around. */
const roll = (rows: Rows, by: number, until = rows.length): Rows =>
  rows.map((r, y) => (y < until ? r.slice(-by) + r.slice(0, -by) : r));

const blank = (n: number): Rows => Array<string>(n).fill("........");
const twice = (r: string) => r + r;

const coin = mirror([...blank(2), ".....kkk", "...kkyyy", "..kyyyyy", "..kyyooo", ".kyyoyyy", ".kyyoyyo", ".kyyoyyo", ".kyyoyyo", ".kyyoyyy", "..kyyooo", "..kyyyyy", "...kkyyy", ".....kkk", "........"]);
const coinTurn = mirror([...blank(2), "......kk", ".....kyy", "....kyyy", "....kyoo", "...kyyoy", "...kyyoy", "...kyyoy", "...kyyoy", "...kyyoy", "....kyoo", "....kyyy", ".....kyy", "......kk", "........"]);
const coinEdge = mirror([...blank(2), ".......k", ...Array<string>(11).fill("......ky"), ".......k", "........"], { y: "o" });

const flame = mirror(["........", ".......r", "......rr", "......ro", ".....rro", "....rroo", "...rrooo", "..rrooyy", "..rrooyy", ".rrooyyy", ".rrooyyw", ".rrooyww", "..rrooyw", "...rrooy", "....rrrr", "........"]);

const slime = mirror([...blank(5), ".....kkk", "...kklll", "..klleee", ".kleeeee", ".keeekee", "keeeekee", "keeeeeee", "keeeeekk", "kteeeeee", ".kkkkkkk", "........"]);
const slimeSquash = mirror([...blank(7), "....kkkk", "..kkllll", ".kllleee", "kleekeee", "keeekeee", "keeeeekk", "kteeeeee", "kkkkkkkk", "........"]);

const ghost = mirror([...blank(2), ".....kkk", "...kkwww", "..kwwwww", "..kwwwww", ".kwwwkkw", ".kwwwkkw", ".kwwwwww", ".kwhwwww", ".kwwwwww", ".kwwwwww", ".kwwwwww", ".kwkwwkw", "..k.kk.k", "........"]);

const water = ["bbbbbbbbbbbbbbbb", "bbbbbbbbbbbbbbbb", "bbaaccbbbbbbbbbb", "bbbbbbbbbbbbbbbb", "bbbbbbbbbbbbbbbb", "bbbbbbbbbbbbbbbb", "bbbbbbbbbaaccbbb", "bbbbbbbbbbbbbbbb", "bbbbbbbbbbbbbbbb", "bbbbbbbbbbbbbbbb", "cbbbbbbbbbbbbaac", "bbbbbbbbbbbbbbbb", "bbbbbbbbbbbbbbbb", "bbbbbbbbbbbbbbbb", "bbbbbaaccbbbbbbb", "bbbbbbbbbbbbbbbb"];

const brick = ["gggggggk", "gssssssk", "gssssssk", "kkkkkkkk", "gggkgggg", "ssskgsss", "ssskgsss", "kkkkkkkk"].map(twice);

const plank = ["mmmmmmmmmmnmmmmm", "mmnnnmmmmmnmmmnn", "mmmmmmmnnmnmmmmm", "nnnnnnnnnnnnnnnn"];

const ART: { name: string; category: string; frames: Rows[]; ms?: number }[] = [
  { name: "Slime", category: "Characters", ms: 300, frames: [slime, slimeSquash] },
  { name: "Ghost", category: "Characters", ms: 300, frames: [ghost, [...ghost.slice(1), ghost[0]!]] },
  {
    name: "Cat",
    category: "Characters",
    frames: [mirror([...blank(2), ".kk.....", ".kok....", ".kookkkk", ".koooooo", "kooooooo", "kooooooo", "kookkooo", "kookkooo", "kooooooh", "kowwwwwk", ".kwwwwkw", "..kkwwww", "....kkkk", "........"])],
  },
  {
    name: "Knight",
    category: "Characters",
    frames: [mirror(["........", "......kr", "....kkkr", "...kgggg", "..kggggg", "..kggggg", "..kgkkkk", "..kgkykk", "..kgkkkk", "..kggggs", "..ksgggs", "...kssss", "..kkkkkk", ".kbbbkss", ".kbbbkss", ".kkkkkkk"], { g: "s", s: "d" })],
  },
  {
    name: "Sword",
    category: "Items",
    frames: [[".............kkk", "............kwgk", "...........kwgsk", "..........kwgsk.", ".........kwgsk..", "........kwgsk...", ".......kwgsk....", "..kk..kwgsk.....", "..kykkwgsk......", "...kyygsk.......", "...kkyyk........", "..knkkyyk.......", ".knnk.kkyk......", "kynk....kk......", "kyk.............", ".k.............."]],
  },
  {
    name: "Shield",
    category: "Items",
    frames: [mirror(["........", ".kkkkkkk", ".kgggggg", ".kgccccy", ".kgccccy", ".kgccccy", ".kgyyyyy", ".kgyyyyy", ".kgccccy", ".kgccccy", "..kgcccy", "..kgcccy", "...kgccy", "....kggg", ".....kkk", "........"], { c: "b", g: "s", y: "o" })],
  },
  {
    name: "Potion",
    category: "Items",
    frames: [dots(mirror(["........", "......kk", ".....knn", ".....knn", "....kkkk", ".....kgg", ".....kgg", "....kggg", "...kgggg", "..krrrrr", "..krrrrr", "..krrrrr", "..kppppp", "...kpppp", "....kkkk", "........"]), "5,8,w 5,9,h 4,10,h 4,11,h 10,10,h 8,11,h")],
  },
  {
    name: "Heart",
    category: "Items",
    frames: [dots(mirror([...blank(2), "..kkkk..", ".krrrrk.", "krrrrrrk", "krrrrrrr", "krrrrrrr", "krrrrrrr", ".krrrrrr", "..krrrrr", "...krrrr", "....krrr", ".....krr", "......kr", ".......k", "........"]), "3,4,h 4,4,h 2,5,h 3,5,w 2,6,h")],
  },
  {
    name: "Key",
    category: "Items",
    frames: [["................", "................", "................", "..kkkk..........", ".kyyyyk.........", "kyykkyyk........", "kyk..kyykkkkkkk.", "kyk..kyyyyyyyyyk", "kyykkyykkkykkkyk", ".kyyyyk..kyk.kyk", "..kkkk....k...k.", "................", "................", "................", "................", "................"]],
  },
  {
    name: "Chest",
    category: "Items",
    frames: [mirror([...blank(3), "..kkkkkk", ".knnnnnn", ".knmmmmm", ".knmmmmm", ".kyyyyyy", ".kkkkkkk", ".kmmmmky", ".kmmmmky", ".kmmmmkk", ".knnnnnn", ".kkkkkkk", ...blank(2)])],
  },
  {
    name: "Gem",
    category: "Items",
    frames: [mirror([...blank(3), "...kkkkk", "..kaacca", ".kaaccaa", "kaaaaccc", ".kccccbb", "..kcccbb", "...kccbb", "....kccb", ".....kcb", "......kc", ".......k", ...blank(2)], { a: "c", c: "b", b: "d" })],
  },
  { name: "Coin", category: "Items", ms: 120, frames: [coin, coinTurn, coinEdge, coinTurn] },
  {
    name: "Star",
    category: "Items",
    frames: [mirror(["........", ".......k", "......ky", "......ky", ".....kyy", "kkkkkkyy", "kyyyyyyy", ".kyyyyyy", "..kyyyyy", "...kyyyy", "...kyyyy", "..kyyyyy", "..kyyykk", ".kyykk..", ".kkk....", "........"], { y: "o" })],
  },
  {
    name: "Tree",
    category: "Nature",
    frames: [mirror([".....kkk", "...kklll", "..klllee", ".klleeee", ".kleeeee", "kleeeeee", "keeeeeee", "keeeteee", "ktteeeet", ".kttteet", "..kkkttt", ".....kkn", "......kn", "......kn", ".....knn", ".....kkk"], { l: "e", e: "t" })],
  },
  {
    name: "Mushroom",
    category: "Nature",
    frames: [mirror([...blank(2), ".....kkk", "...kkrrr", "..krrrrw", ".krwwrrw", ".krwwrrr", "krrrrrrr", "krrrrwwr", "kkkkkkkk", "...kffff", "...kffkf", "...kffkf", "...kffff", "....kkkk", "........"])],
  },
  {
    name: "Cactus",
    category: "Nature",
    frames: [mirror(["........", "......kk", ".....kee", ".....kel", ".kk..kee", "kelk.kee", "kelk.kel", "keek.kee", "keekkkee", ".keeeeel", "..kkkkee", ".....kee", ".....kel", "...kkkkk", "...knnnn", "....kkkk"])],
  },
  {
    name: "Flower",
    category: "Nature",
    frames: [mirror(["........", ".....khh", "..kkkhhh", ".khhkhhh", ".khhhkyy", ".khhhyyy", "..kkhkyy", "...khhkk", "...khhkt", "....kkkt", ".......t", "..ee...t", "..eee..t", "...eee.t", "....eeet", ".......t"], { t: "e" })],
  },
  { name: "Flame", category: "Nature", ms: 110, frames: [flame, roll(flame, 1, 6), flame, roll(flame, -1, 6)] },
  {
    name: "Grass",
    category: "Tiles",
    frames: [["llllellllelllell", "eleeeeleeeeleeee", "eeeeeeeeeeeeeeee", "etteeetteeteeete", "tnnttennttnteent", "nnnnnnnnnnnnnnnn", "nnmnnnnnnnnnmnnn", "nnnnnnnnpnnnnnnn", "nnnnnnnnnnnnnnnn", "npnnnnmnnnnnnnnn", "nnnnnnnnnnnnpnnn", "nnnnnnnnnnnnnnnn", "nnnmnnnnnmnnnnnn", "nnnnnnpnnnnnnnmn", "nnnnnnnnnnnnnnnn", "nnnnnnnnnnpnnnnn"]],
  },
  { name: "Stone brick", category: "Tiles", frames: [[...brick, ...brick]] },
  { name: "Wood planks", category: "Tiles", frames: [[...plank, ...roll(plank, 6), ...roll(plank, 11), ...roll(plank, 3)]] },
  { name: "Water", category: "Tiles", ms: 250, frames: [0, 4, 8, 12].map((by) => (by ? roll(water, by) : water)) },
];

function toRgba(name: string, rows: Rows): string {
  if (rows.length !== 16 || rows.some((r) => r.length !== 16)) throw new Error(`Marketplace art "${name}" is not 16x16`);
  const rgba = new Uint8Array(16 * 16 * 4);
  [...rows.join("")].forEach((ch, i) => {
    if (ch === ".") return;
    const color = COLORS[ch];
    if (!color) throw new Error(`Marketplace art "${name}" uses unknown color "${ch}"`);
    rgba.set(colorToRgba(color), i * 4);
  });
  return bytesToBase64(rgba);
}

export const MARKET: Template[] = ART.map(({ name, category, frames, ms }) => ({
  format: TEMPLATE_FORMAT,
  // Prefixed so it can't clash with a template the user calls "Coin".
  slug: `market-${name.toLowerCase().replaceAll(" ", "-")}`,
  name,
  description: "",
  width: 16,
  height: 16,
  frames: frames.map((f) => toRgba(name, f)),
  frameDurationsMs: frames.map(() => ms ?? 100),
  palette: [...new Set(frames.flat().join(""))].filter((ch) => ch !== ".").map((ch) => normalizeColor(COLORS[ch]!)),
  category,
  createdAt: "2026-12-13T00:00:00.000Z",
}));
