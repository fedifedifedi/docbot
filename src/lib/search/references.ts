/**
 * Numbered references: « la revendication 1 », « l'article 12 », « question 4 ». The embedding
 * model compares meanings, not numbers: for « Que protège la revendication 1 ? » it prefers the
 * passage that says « selon la revendication 1 » twice (claim 2) to claim 1 itself. When the
 * question names a numbered item and a document has exactly that label (« Revendication 1. » at
 * the start of a line or sentence), that passage is the answer: it goes first, and the extractive
 * provider quotes its section. Pure functions: the SQL lives in search.ts.
 */

/** « revendication 1 » → { word: "revendication", number: 1 } (lower case, no accent, singular). */
export type NumberedRef = { word: string; number: number };

/** Without accents, case kept: « Étape » → « Etape ». One character per precomposed letter. */
function stripAccents(text: string): string {
  return text.normalize("NFD").replace(/\p{M}/gu, "");
}

/** Lower case without accents: « Étape » and « etape » compare equal. */
export function fold(text: string): string {
  return stripAccents(text).toLowerCase();
}

/**
 * A label in a document starts with a capital (« Revendication 2. », « Page 6 »): « type 2. »
 * or « stade 3. » at the start of a PDF line is the end of a wrapped sentence (« diabète de\ntype
 * 2. »), not an item. Questions are not held to this: « la revendication 1 » is a reference.
 */
function isCapitalized(word: string): boolean {
  return word !== word.toLowerCase();
}

/** « revendications » and « revendication » are the same label word. */
function singular(word: string): string {
  return word.length > 3 && word.endsWith("s") ? word.slice(0, -1) : word;
}

export function sameRef(a: NumberedRef | null, b: NumberedRef): boolean {
  return a !== null && a.word === b.word && a.number === b.number;
}

/**
 * Numbered references in a question: a word of 3+ letters, then a number (« n° » allowed).
 * « 1er » or « 48h » are not references (the number must end the token).
 */
export function findReferences(question: string): NumberedRef[] {
  const refs: NumberedRef[] = [];
  for (const match of fold(question).matchAll(/(\p{L}{3,})\s+(?:n°\s*)?(\d{1,4})(?![\p{L}\p{N}])/gu)) {
    const ref = { word: singular(match[1]), number: Number(match[2]) };
    if (!refs.some((known) => sameRef(known, ref))) refs.push(ref);
  }
  return refs;
}

/**
 * A label at the start of a sentence: « Revendication 2. » (bare label, `rest` empty) or
 * « Question 4 : quel est… ? » (label followed by text). A decimal (« Version 2.5 »), a number
 * followed by a word (« Page 1 Brevet… », « Délai 48 heures ») or a word in lower case
 * (« type 2. ») is not a label.
 */
export function parseLabel(sentence: string): { ref: NumberedRef; label: string; rest: string } | null {
  const match = sentence.match(/^(\p{L}{3,})\s+(?:n°\s*)?(\d{1,4})\s*(?:[.:](?=\s|$)|$)\s*([\s\S]*)$/u);
  if (!match || !isCapitalized(match[1])) return null;
  return {
    ref: { word: singular(fold(match[1])), number: Number(match[2]) },
    /** As written in the document, for display: « Revendication 1 ». */
    label: `${match[1]} ${match[2]}`,
    rest: match[3].trim(),
  };
}

/**
 * The label `ref` (or, with `number` null, any label with that word) where a label may start:
 * beginning of the text, of a line or of a sentence. Case-insensitive; the capital is checked
 * apart (`labelsIn`). Group 1 is the label's word.
 */
function labelPattern(word: string, number: number | null): RegExp {
  // `word` holds letters only and `number` digits only: nothing to escape.
  const n = number === null ? "\\d{1,4}" : String(number);
  return new RegExp(`(?:^|[.!?:]\\s+|\\n)\\s*(${word}s?)\\s+(?:n°\\s*)?${n}\\s*(?:[.:](?=\\s|$)|(?=\\n|$))`, "giu");
}

/** Where the labels matching `pattern` end in `text`, and where each one starts. */
function labelsIn(text: string, pattern: RegExp): { start: number; end: number }[] {
  return [...text.matchAll(pattern)]
    .filter((match) => isCapitalized(match[1]))
    .map((match) => ({ start: match.index, end: match.index + match[0].length }));
}

/**
 * How much text follows the label `ref` in `content`, up to the next label of the same kind
 * (« Revendication 2. ») or the end. 0 when the label ends the chunk (its text is in the next
 * one), null when `content` has no such label (« selon la revendication 1 » is not a label).
 */
export function sectionLength(content: string, ref: NumberedRef): number | null {
  const text = stripAccents(content);
  const following = labelsIn(text, labelPattern(ref.word, null));
  let best: number | null = null;
  for (const label of labelsIn(text, labelPattern(ref.word, ref.number))) {
    const end = following.find((next) => next.start >= label.end)?.start ?? text.length;
    best = Math.max(best ?? 0, text.slice(label.end, end).trim().length);
  }
  return best;
}

/** The chunk holding the text of the label `ref`: the one with the most of it (first on a tie). */
export function bestReferencedChunk<T extends { content: string }>(chunks: T[], ref: NumberedRef): T | null {
  let best: { chunk: T; length: number } | null = null;
  for (const chunk of chunks) {
    const length = sectionLength(chunk.content, ref) ?? 0;
    if (length > 0 && (!best || length > best.length)) best = { chunk, length };
  }
  return best?.chunk ?? null;
}

/** Puts the referenced chunk first (ranked above every other hit), without duplicate, within `limit`. */
export function promoteReferenced<T extends { chunkId: string; rank: number }>(hits: T[], referenced: T | null, limit: number): T[] {
  if (!referenced) return hits;
  const top = Math.max(0, ...hits.map((hit) => hit.rank));
  return [{ ...referenced, rank: top + 1 }, ...hits.filter((hit) => hit.chunkId !== referenced.chunkId)].slice(0, limit);
}
