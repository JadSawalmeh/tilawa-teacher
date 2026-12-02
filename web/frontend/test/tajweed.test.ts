import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { tajweedWords, type RuleId } from "../src/lib/tajweed";
import { indexQuran, type QuranVerse } from "../src/lib/quran-words";

const quran = indexQuran(JSON.parse(readFileSync(new URL("../public/quran.json", import.meta.url), "utf8")) as QuranVerse[]);

/** The rules in an ayah as "base:rule" in reading order, grouped by word. */
function rules(surah: number, ayah: number): string[][] {
  const words = quran.get(`${surah}:${ayah}`)!.words;
  return tajweedWords(words).map((w) => w.clusters.filter((c) => c.rule).map((c) => `${c.base}:${c.rule}`));
}
const has = (surah: number, ayah: number, word: number, base: string, rule: RuleId) =>
  expect(rules(surah, ayah)[word], `${surah}:${ayah} word ${word}`).toContain(`${base}:${rule}`);

describe("tajweed rules", () => {
  it("keeps the text intact", () => {
    for (const key of ["1:1", "2:19", "112:4", "36:1", "2:1"]) {
      const words = quran.get(key)!.words;
      expect(tajweedWords(words).map((w) => w.clusters.map((c) => c.text).join(""))).toEqual(words);
    }
  });

  it("al-Fatiha", () => {
    has(1, 1, 2, "ل", "lam-shamsiyyah"); // ٱلرَّحْمَٰنِ
    has(1, 1, 1, "ل", "allah-light"); // بِسْمِ ٱللَّهِ
    has(1, 1, 3, "ي", "madd-arid"); // ٱلرَّحِيمِ
    has(1, 2, 0, "ل", "lam-qamariyyah"); // ٱلْحَمْدُ
    has(1, 2, 0, "م", "izhar-shafawi");
    has(1, 2, 3, "ي", "madd-arid"); // ٱلْعَٰلَمِينَ
    has(1, 7, 2, "ن", "izhar"); // أَنْعَمْتَ
    has(1, 7, 8, "ا", "madd-lazim"); // ٱلضَّآلِّينَ
  });

  it("noon sakinah and tanween", () => {
    has(2, 5, 2, "د", "idgham-ghunnah"); // هُدًۭى مِّن
    has(2, 5, 3, "م", "ghunnah"); // مِّن
    has(2, 5, 3, "ن", "idgham-no-ghunnah"); // مِّن رَّبِّهِمْ
    has(112, 4, 1, "ن", "idgham-no-ghunnah"); // يَكُن لَّهُۥ
    has(112, 4, 3, "و", "izhar"); // كُفُوًا أَحَدٌ
    has(2, 19, 17, "ط", "iqlab"); // مُحِيطٌۢ بِ
    has(2, 19, 5, "ت", "idgham-ghunnah"); // ظُلُمَٰتٌۭ وَرَعْدٌۭ
  });

  it("meem sakinah, madd and qalqalah", () => {
    has(2, 19, 11, "م", "idgham-shafawi"); // ءَاذَانِهِم مِّنَ
    has(2, 19, 10, "ى", "madd-munfasil"); // فِىٓ ءَاذَانِهِم
    has(2, 19, 3, "ا", "madd-muttasil"); // ٱلسَّمَآءِ
    has(2, 19, 8, "ج", "qalqalah-sughra"); // يَجْعَلُونَ
    has(112, 1, 3, "د", "qalqalah-kubra"); // أَحَدٌ at the stop
    has(112, 1, 2, "ل", "allah-heavy"); // هُوَ ٱللَّهُ
    has(112, 2, 0, "ل", "allah-heavy"); // ٱللَّهُ at the start of the ayah
    has(2, 7, 1, "ل", "allah-heavy"); // خَتَمَ ٱللَّهُ
    has(113, 5, 0, "ن", "ikhfa"); // وَمِن شَرِّ
    has(2, 1, 0, "ل", "madd-lazim"); // الٓمٓ
  });
});
