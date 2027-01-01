import { test } from "node:test";
import assert from "node:assert/strict";
import { SUMMARY_MAX, agentText, summaryText } from "../mods/nearhost/text.js";

const shows = (cases) => {
  for (const [given, want] of cases) {
    assert.equal(agentText(given), want, JSON.stringify(given));
    // Once is enough: what it gives has nothing left to show.
    assert.equal(agentText(want), want, `again: ${JSON.stringify(given)}`);
  }
};

// The cases of the core's TestVisible (internal/safetext) and of the web app's agentText, so that
// the three agree.
test("characters that don't show are their code points", () => shows([
  ["hero.png", "hero.png"],
  ["Café 日本語 ❤\ufe0f.png", "Café 日本語 ❤\ufe0f.png"],
  ["a\u202egnp.exe", "a<U+202E>gnp.exe"],
  ["a\u200bb\u200d.png", "a<U+200B>b<U+200D>.png"],
  ["a\x1b[2J\nb", "a<U+001B>[2J<U+000A>b"],
  ["a\tb", "a<U+0009>b"],
  ["a\u2028b\ue000c\u{e0080}", "a<U+2028>b<U+E000>c<U+E0080>"],
]));

test("so are those that draw as blank, though they count as letters, marks or symbols", () => shows([
  ["a\u034fb\u115fc\u1160", "a<U+034F>b<U+115F>c<U+1160>"],
  ["a\u17b4b\u17b5c\u2800", "a<U+17B4>b<U+17B5>c<U+2800>"],
  ["a\u3164b\uffa0.png", "a<U+3164>b<U+FFA0>.png"],
  ["a\u180bb\u180cc\u180dd\u180f", "a<U+180B>b<U+180C>c<U+180D>d<U+180F>"],
]));

test("a variation selector is kept only where it makes an emoji", () => shows([
  ["a\ufe00b\ufe0fc\u{e0100}d\u{e01ef}", "a<U+FE00>b<U+FE0F>c<U+E0100>d<U+E01EF>"],
  ["🖼\ufe0f 🎨 hero.png", "🖼\ufe0f 🎨 hero.png"],
  ["1\ufe0f\u20e3 #\ufe0f\u20e3 *\ufe0f\u20e3.png", "1\ufe0f\u20e3 #\ufe0f\u20e3 *\ufe0f\u20e3.png"],
  ["1\ufe0f a\ufe0f\u20e3", "1<U+FE0F> a<U+FE0F>\u20e3"],
  ["❤\ufe0f\ufe0f ❤\ufe0e", "❤\ufe0f<U+FE0F> ❤<U+FE0E>"],
  // A code point set aside for a pictograph, but not one yet, draws as nothing known.
  ["a\u{1fc00}\ufe0f", "a<U+1FC00><U+FE0F>"],
]));

test("a run of spaces is one, and none are left around it", () => shows([
  ["  a   b.png ", "a b.png"],
  [`hero.png${" ".repeat(60)}Nearhost`, "hero.png Nearhost"],
  ["a\u00a0\u3000 b", "a b"],
]));

test("nothing gives nothing", () => {
  assert.equal(agentText(undefined), "");
  assert.equal(agentText(null), "");
  assert.equal(agentText(""), "");
});

// The rule for U+200C and U+200D, for the core and the web app to copy: [why, given, wanted].
const JOINERS = [
  ["an emoji of two", "👩\u200d💻.png", "👩\u200d💻.png"],
  ["of four", "👨\u200d👩\u200d👧\u200d👦", "👨\u200d👩\u200d👧\u200d👦"],
  ["after a skin tone", "👩🏽\u200d💻", "👩🏽\u200d💻"],
  ["after a selector, and one after the second", "🏳\ufe0f\u200d🌈 🏃\u200d♀\ufe0f", "🏳\ufe0f\u200d🌈 🏃\u200d♀\ufe0f"],
  ["after both a skin tone and a selector", "👁\ufe0f\u200d🗨\ufe0f 🧔🏻\u200d♂\ufe0f", "👁\ufe0f\u200d🗨\ufe0f 🧔🏻\u200d♂\ufe0f"],
  ["Persian", "می\u200cخواهم.png", "می\u200cخواهم.png"],
  ["Persian, after a vowel mark", "مِ\u200cخ", "مِ\u200cخ"],
  ["Syriac", "ܐܒ\u200cܓ", "ܐܒ\u200cܓ"],
  ["Devanagari, after a virama", "क्\u200dष क्\u200cष", "क्\u200dष क्\u200cष"],
  ["Bengali, before a virama", "র\u200d্য", "র\u200d্য"],
  ["Sinhala", "ශ්\u200dර", "ශ්\u200dර"],
  ["Mongolian", "ᠠ\u200dᠨ", "ᠠ\u200dᠨ"],
  ["between Latin letters", "ab\u200dc\u200cd", "ab<U+200D>c<U+200C>d"],
  ["between Han", "日\u200d本", "日<U+200D>本"],
  ["at either end", "\u200d👩 می\u200c", "<U+200D>👩 می<U+200C>"],
  ["beside a space", "👩\u200d 💻", "👩<U+200D> 💻"],
  ["two together", "👩\u200d\u200d💻 می\u200c\u200cخ", "👩<U+200D><U+200D>💻 می<U+200C><U+200C>خ"],
  ["between an emoji and a letter", "👩\u200da می\u200c👩", "👩<U+200D>a می<U+200C>👩"],
  ["between two scripts", "م\u200cक", "م<U+200C>क"],
  ["after a digit or a keycap", "१\u200d२ 1\ufe0f\u20e3\u200d👩", "१<U+200D>२ 1\ufe0f\u20e3<U+200D>👩"],
  ["after a skin tone alone", "a🏽\u200d💻", "a🏽<U+200D>💻"],
  ["after a selector that shows as a code", "❤\ufe0e\u200d🔥", "❤<U+FE0E><U+200D>🔥"],
  ["beside a mark that shows as a code", "م\u034f\u200cخ م\u200c\u034fخ", "م<U+034F><U+200C>خ م<U+200C><U+034F>خ"],
];
test("a joiner is kept between two emoji or two letters that it joins, and is a code anywhere else", () => {
  for (const [why, given, want] of JOINERS) {
    assert.equal(agentText(given), want, why);
    assert.equal(agentText(want), want, `again: ${why}`);
  }
});

test("a request's sentence is shown whole, with nothing hidden", () => {
  const s = `Claude Code on leto asks to show "${"Hero ".repeat(15)}" (6 files)`;
  assert.equal(summaryText(s), s);
  assert.equal(summaryText('asks to show "\u3164" (6 files)'), 'asks to show "<U+3164>" (6 files)');
});
test("a long one is cut in the middle, and keeps who asks and its end", () => {
  const s = summaryText(`Claude Code on leto asks to show ${"deep/".repeat(200)}plan.md`);
  assert.equal([...s].length, SUMMARY_MAX);
  assert.match(s, /^Claude Code on leto asks to show deep\/.*….*deep\/plan\.md$/);
  assert.match(summaryText(`Claude Code on leto asks to show "${"\u3164".repeat(80)}" (6 files)`), /…(.*)" \(6 files\)$/);
});
