// An agent's words made safe to show, kept apart from the view so Node can test it: it imports
// nothing from Herdr.

// Letters, marks, numbers, punctuation, symbols and spaces. The rest doesn't show: controls, format
// characters such as a right-to-left override, line separators, private and unassigned characters.
const GRAPHIC = /^[\p{L}\p{M}\p{N}\p{P}\p{S}\p{Zs}]$/u;
// These do count as letters, marks or symbols, and draw as blank or not at all. The
// core's safetext and the app have the same list.
const BLANK = /^[\u034f\u115f\u1160\u17b4\u17b5\u180b-\u180d\u180f\u2800\u3164\uffa0\ufe00-\ufe0f\u{13440}-\u{13442}\u{16fe4}\u{1d159}\u{e0100}-\u{e01ef}]$/u;
const shows = (c) => c !== undefined && GRAPHIC.test(c) && !BLANK.test(c);

const pictograph = (c) => shows(c) && /^\p{Extended_Pictographic}$/u.test(c);
const SKIN_TONE = /^[\u{1f3fb}-\u{1f3ff}]$/u;
const EMOJI_SELECTOR = "\ufe0f";

// Whether the emoji selector at i makes an emoji: of the pictograph before it, or of a keycap.
const makesEmoji = (chars, i) => chars[i] === EMOJI_SELECTOR
  && (pictograph(chars[i - 1]) || (/^[0-9#*]$/.test(chars[i - 1] ?? "") && chars[i + 1] === "\u20e3"));

// The flags of England, Scotland and Wales: a black flag, the region in tag characters, and an end.
const FLAGS = ["gbeng", "gbsct", "gbwls"].map((region) =>
  ["\u{1f3f4}", ...[...region].map((c) => String.fromCodePoint(0xe0000 + c.charCodeAt(0))), "\u{e007f}"]);
const TAG = /^[\u{e0020}-\u{e007f}]$/u;

// Whether the tag character at i is part of one of those flags, whole.
const inFlag = (chars, i) => TAG.test(chars[i])
  && FLAGS.some((flag) => flag.some((_, at) => at > 0 && flag.every((c, n) => chars[i - at + n] === c)));

// The scripts whose letters U+200C and U+200D join or keep apart.
const JOINED = ["Arabic", "Syriac", "Mandaic", "Nko", "Mongolian", "Phags_Pa", "Adlam", "Hanifi_Rohingya",
  "Devanagari", "Bengali", "Gurmukhi", "Gujarati", "Oriya", "Tamil", "Telugu", "Kannada", "Malayalam",
  "Sinhala", "Khmer", "Myanmar", "Balinese", "Javanese"].map((s) => new RegExp(`^(?=\\p{L})\\p{Script=${s}}$`, "u"));

// Whether the joiner at i, U+200C or U+200D, does what it is for: it is between two pictographs
// (the first with its skin tone or selector), or between two letters of one script that uses
// joiners (with their marks). Anywhere else nothing shows that it is there.
export function joins(chars, i) {
  const mark = (c) => shows(c) && /^\p{M}$/u.test(c);
  let before = i - 1, after = i + 1;
  if (pictograph(chars[after])) {
    if (SKIN_TONE.test(chars[before] ?? "") || makesEmoji(chars, before)) before--;
    return pictograph(chars[before]);
  }
  while (mark(chars[before])) before--;
  while (mark(chars[after])) after++;
  return JOINED.some((letter) => letter.test(chars[before] ?? "") && letter.test(chars[after] ?? ""));
}

// An agent's text on one line with nothing in it hidden, as the core's safetext.Visible and the web
// app's agentText make it: each character that doesn't show is its code point, <U+200B>, but for
// the selectors, joiners and flags that do something to see, and a run of spaces is one.
export function agentText(text) {
  const chars = [...String(text ?? "")];
  return chars.map((c, i) => {
    const kept = c === "\u200c" || c === "\u200d" ? joins(chars, i) : shows(c) || makesEmoji(chars, i) || inFlag(chars, i);
    return kept ? c : `<U+${c.codePointAt(0).toString(16).toUpperCase().padStart(4, "0")}>`;
  }).join("").replace(/\p{Zs}+/gu, " ").trim();
}

const RIGHT_TO_LEFT = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc\u{10800}-\u{10fff}\u{1e800}-\u{1efff}]/u;

// An agent's text, already safe to show, for the middle of a sentence: one with right-to-left
// letters is isolated, so that it can't change the order of the words around it.
export const isolated = (text) => (RIGHT_TO_LEFT.test(text) ? `\u2068${text}\u2069` : text);

// The most of a request's sentence the panel shows: about five lines of the card.
export const SUMMARY_MAX = 200;

// What a cut doesn't divide: a code, a flag, or a character with its marks, skin tone and the
// letters or emoji joined to it.
const WHOLE = /(?:<U\+[0-9A-F]{4,6}>|\p{Regional_Indicator}{2}|\u{1f3f4}[\u{e0061}-\u{e007a}]+\u{e007f}|.)(?:[\p{M}\u{1f3fb}-\u{1f3ff}]|[\u200c\u200d]\p{M}*\P{M})*/gsu;

// The most of `parts`, from the first, that is at most `max` characters long.
function fitting(parts, max) {
  let length = 0;
  const end = parts.findIndex((part) => (length += [...part].length) > max);
  return end < 0 ? parts : parts.slice(0, end);
}

// A waiting request's sentence. A long one, such as a document's path, is cut in the middle: it
// starts with who asks and may end with how many files, and its button stays near. The core puts
// an agent's title in the sentence's only double quotation marks, which are isolated with it, or a
// line could end before the second.
export function summaryText(summary) {
  let text = agentText(summary);
  if ([...text].length > SUMMARY_MAX) {
    const parts = text.match(WHOLE), end = Math.floor(SUMMARY_MAX / 3);
    text = `${fitting(parts, SUMMARY_MAX - end - 1).join("")}…${fitting(parts.reverse(), end).reverse().join("")}`;
  }
  return text.replace(/".+"/u, isolated);
}
