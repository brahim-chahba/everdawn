// Drawing in the terminal: colours, the sunrise and safe text.

const on = Boolean(process.stdout.isTTY && !process.env.NO_COLOR);
const paint = (code) => (text) => (on ? `\x1b[${code}m${text}\x1b[0m` : String(text));
const blue = (shade) => paint(`38;5;${shade}`);
export const c = {
  bold: paint(1), dim: paint("38;5;245"), good: blue(78), bad: paint("1;38;5;203"), warn: blue(179),
  deep: blue(27), sky: blue(39), light: blue(117), white: paint("1;38;5;255"),
};

// Models and repositories may send control sequences that move the cursor or rewrite the screen.
export const clean = (text) => String(text ?? "").replace(/\x1b\[[0-?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(\x07|\x1b\\)?/g, "").replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g, "");

// Breaks text at spaces and indents every line, so it stays readable in a narrow window.
export function wrap(text, indent = "  ", width = Math.min(process.stdout.columns ?? 80, 100) - indent.length - 1) {
  return clean(text).split("\n").flatMap((line) => {
    const lines = [""];
    for (const word of line.split(" ")) {
      if (lines.at(-1) && lines.at(-1).length + word.length + 1 > width) lines.push(word);
      else lines[lines.length - 1] += (lines.at(-1) ? " " : "") + word;
    }
    return lines;
  }).map((line) => indent + line).join("\n");
}

const LETTERS = {
  E: ["███████╗", "██╔════╝", "█████╗  ", "██╔══╝  ", "███████╗", "╚══════╝"],
  V: ["██╗   ██╗", "██║   ██║", "██║   ██║", "╚██╗ ██╔╝", " ╚████╔╝ ", "  ╚═══╝  "],
  R: ["██████╗ ", "██╔══██╗", "██████╔╝", "██╔══██╗", "██║  ██║", "╚═╝  ╚═╝"],
  D: ["██████╗ ", "██╔══██╗", "██║  ██║", "██║  ██║", "██████╔╝", "╚═════╝ "],
  A: [" █████╗ ", "██╔══██╗", "███████║", "██╔══██║", "██║  ██║", "╚═╝  ╚═╝"],
  W: ["██╗    ██╗", "██║    ██║", "██║ █╗ ██║", "██║███╗██║", "╚███╔███╔╝", " ╚══╝╚══╝ "],
  N: ["███╗   ██╗", "████╗  ██║", "██╔██╗ ██║", "██║╚██╗██║", "██║ ╚████║", "╚═╝  ╚═══╝"],
};
const WORD = [0, 1, 2, 3, 4, 5].map((row) => [..."EVERDAWN"].map((letter) => LETTERS[letter][row]).join(""));
const WIDTH = 73;
const SKY_ROWS = 9;
const GLOW = [231, 189, 153, 111, 75, 69, 33, 27, 26, 25, 24, 18, 17]; // from the sun outwards, white to night blue
const STARS = [[4, 2], [13, 7], [21, 1], [9, 12], [52, 1], [61, 6], [68, 2], [57, 11], [30, 3], [45, 4], [70, 13], [2, 8]];

// One frame. `rise` goes from 0 (night) to 1 (day). Each character cell is two pixels, one above the other.
function frame(rise) {
  const height = SKY_ROWS * 2;
  const centre = (WIDTH - 1) / 2;
  const sunY = height + 10 - rise * 9;
  const radius = 9;
  const pixel = (x, y) => {
    const distance = Math.hypot(x - centre, y - sunY);
    if (distance <= radius) return 231;
    const beam = Math.cos(Math.atan2(sunY - y, x - centre) * 16) > 0; // straight rays of equal width
    const step = Math.floor((distance - radius) / (1 + rise * 1.6)) + (beam ? 1 : 1 + Math.round(rise * 2));
    if (step >= GLOW.length - 2 && STARS.some(([sx, sy]) => sx === x && sy === y)) return 189;
    return GLOW[Math.max(1, Math.min(GLOW.length - 1, step))];
  };
  const rows = [];
  for (let row = 0; row < SKY_ROWS; row += 1) {
    let line = "";
    for (let x = 0; x < WIDTH; x += 1) line += `\x1b[38;5;${pixel(x, row * 2)};48;5;${pixel(x, row * 2 + 1)}m▀`;
    rows.push(`${line}\x1b[0m`);
  }
  // The name lies under the horizon like a reflection: white near the light, blue further down.
  const shades = [231, 195, 153, 117, 75, 33];
  const shown = Math.round(rise * WORD.length);
  WORD.forEach((text, row) => rows.push(row < shown ? `  \x1b[38;5;${shades[row]}m${text}\x1b[0m` : ""));
  return rows;
}

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function sunrise({ animate = true, out = process.stdout } = {}) {
  if (!on || (out.columns ?? 80) < WIDTH) { out.write(`\n${c.light("  ─────")} ${c.white("◓")} ${c.light("─────")}\n  ${c.white("E V E R D A W N")}\n`); return; }
  const height = SKY_ROWS + WORD.length;
  const draw = (rise) => frame(rise).map((line) => `\x1b[2K${line}`).join("\n");
  out.write("\n");
  if (animate && (out.rows ?? 24) > height + 2) {
    out.write("\x1b[?25l");
    try {
      for (let step = 0; step < 24; step += 1) {
        const time = step / 24;
        out.write(`${draw(1 - (1 - time) ** 2)}\n\x1b[${height}A\r`);
        await pause(55);
      }
    } finally { out.write("\x1b[?25h"); }
  }
  out.write(`${draw(1)}\n`);
}
