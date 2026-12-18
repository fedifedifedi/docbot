import { cosineSimilarity, type Embedder } from "@/lib/embeddings/embedder";
import { expandAbbreviations } from "@/lib/search/abbreviations";
import { NOT_FOUND_ANSWER } from "./prompt";
import { LLMError, type GenerateAnswerInput, type LLMProvider } from "./provider";

/**
 * Extractive answers, local and free: instead of generating text, it quotes the sentences of
 * the retrieved excerpts that are closest in MEANING to the question (same embedding model as
 * the search), cites them [n], and refuses when no sentence is close enough. Nothing is
 * written that is not in the documentation.
 */

export type Sentence = {
  ref: number;
  /** Order inside its excerpt (ties keep document order). */
  position: number;
  /** Heading of the excerpt's section, used as context when scoring. */
  heading: string | null;
  /**
   * Question/answer block inside its excerpt: each question of a FAQ starts a new one, so an
   * answer never mixes in the end of the previous answer. Always 0 in a text without questions.
   */
  block: number;
  text: string;
};

export type ScoredSentence = Sentence & { similarity: number };

export const DEFAULT_MAX_SENTENCES = 2;

/** A line that starts a new item even without a blank line before it: list item, table row. */
const BLOCK_START = /^\s*([-*+•|]|\d+[.)])\s/;

/**
 * Joins the lines that only wrap a sentence (PDF text breaks lines mid-sentence): a line break
 * stays a break before a blank line or a list item / table row. A word cut by a hyphen at the
 * end of a line (« supra-\naortiques ») is joined without a space.
 */
export function unwrapLines(text: string): string {
  return text.split("\n").reduce((joined, line, i) => {
    if (i === 0) return line;
    if (!line.trim() || !joined.trim() || joined.endsWith("\n") || BLOCK_START.test(line)) return `${joined}\n${line}`;
    const previous = joined.trimEnd();
    return previous.endsWith("-") ? previous + line.trimStart() : `${previous} ${line.trimStart()}`;
  }, "");
}

/**
 * Puts each « • » item on its own line: PDF text often flattens a bulleted list into one line
 * (« Déposant : Cynove • Inventeurs : … • Date de dépôt : … »), which would otherwise be scored
 * and quoted as a single sentence. Only « • »: a hyphen or a star inside a line is ordinary text.
 */
export function splitInlineBullets(text: string): string {
  return text.replace(/[^\S\n]+•[^\S\n]+/g, "\n• ");
}

/** Sentences of an excerpt; Markdown headings are kept apart, as context for the scoring. */
export function splitIntoSentences(ref: number, content: string): Sentence[] {
  const heading = content.match(/^#{1,6}\s+(.+)$/m)?.[1]?.trim() ?? null;
  const body = content
    .split("\n")
    .map((line) => (/^#{1,6}\s/.test(line) ? "" : line))
    .join("\n");
  let block = 0;
  return splitInlineBullets(unwrapLines(body))
    .split(/(?<=[.!?])\s+|\n+/)
    // The bullet itself (« • », or « - » / « * » / « + » in Markdown) is not part of the quote:
    // the answer puts its own list markers back.
    .map((text) => text.trim().replace(/^(?:•\s*|[-*+]\s+)/, ""))
    .filter(Boolean)
    .map((text, position) => {
      if (position > 0 && isQuestion({ text })) block++;
      return { ref, position, heading, block, text };
    });
}

/** A question in the documentation (FAQ, « Question 4 : … ? ») is never an answer to quote. */
export function isQuestion(sentence: Pick<Sentence, "text">): boolean {
  return sentence.text.endsWith("?");
}

/** Text that gets embedded for a sentence: its section heading gives the missing context. */
export function sentenceForScoring(sentence: Sentence): string {
  return sentence.heading ? `${sentence.heading}. ${sentence.text}` : sentence.text;
}

/**
 * Keeps the sentences at or above `minSimilarity`, best first, at most `max`, all from the
 * question/answer block of the best one. Pure: the similarities are already computed.
 */
export function selectSentences(scored: ScoredSentence[], minSimilarity: number, max: number): ScoredSentence[] {
  const ranked = scored
    .filter((sentence) => sentence.similarity >= minSimilarity)
    .sort((a, b) => b.similarity - a.similarity || a.ref - b.ref || a.position - b.position);
  const [best] = ranked;
  return ranked.filter((sentence) => sentence.ref === best.ref && sentence.block === best.block).slice(0, max);
}

/**
 * Quoted sentences with their citation, e.g. « Les examens… dans l'heure. [1] », put back in
 * document order so the answer reads like the protocol (selection is by similarity). One
 * sentence is a paragraph; several are a « - » list, one quote per item, easier to read.
 */
export function formatAnswer(selected: Sentence[]): string {
  if (selected.length === 0) return NOT_FOUND_ANSWER;
  const quotes = [...selected]
    .sort((a, b) => a.ref - b.ref || a.position - b.position)
    .map((s) => `${s.text} [${s.ref}]`);
  return quotes.length === 1 ? quotes[0] : quotes.map((quote) => `- ${quote}`).join("\n");
}

export type ExtractiveOptions = {
  embedder: Embedder;
  /** Sentences under this cosine similarity with the question are never quoted. */
  minSimilarity: number;
  /** Apply the medical abbreviation dictionary to the question before comparing. */
  abbreviations: boolean;
  maxSentences?: number;
};

/** Scores every sentence of the excerpts against the question, with the embedding model. */
export async function scoreSentences(
  question: string,
  excerpts: GenerateAnswerInput["excerpts"],
  { embedder, abbreviations }: Pick<ExtractiveOptions, "embedder" | "abbreviations">,
): Promise<ScoredSentence[]> {
  const sentences = excerpts
    .flatMap((excerpt) => splitIntoSentences(excerpt.ref, excerpt.content))
    .filter((sentence) => !isQuestion(sentence));
  if (sentences.length === 0) return [];
  const [query, vectors] = await Promise.all([
    embedder.embedQuery(abbreviations ? expandAbbreviations(question) : question),
    embedder.embedPassages(sentences.map(sentenceForScoring)),
  ]);
  return sentences.map((sentence, i) => ({ ...sentence, similarity: cosineSimilarity(query, vectors[i]) }));
}

export class ExtractiveProvider implements LLMProvider {
  readonly name = "extractive";

  constructor(private readonly options: ExtractiveOptions) {}

  /**
   * Quotes only from the FIRST excerpt, the one the search ranked best: scoring the sentences
   * of every excerpt would redo the search sentence by sentence, and worse — measured on the
   * reference questions, it picked a sentence from the wrong section for « pacemaker », and no
   * threshold separated good from bad quotes (margin −0.031, vs +0.030 with the first excerpt).
   */
  async generateAnswer({ question, excerpts }: GenerateAnswerInput): Promise<string> {
    let scored: ScoredSentence[];
    try {
      scored = await scoreSentences(question, excerpts.slice(0, 1), this.options);
    } catch (error) {
      throw new LLMError("Extractive provider: embedding model failed", { cause: error });
    }
    const max = this.options.maxSentences ?? DEFAULT_MAX_SENTENCES;
    return formatAnswer(selectSentences(scored, this.options.minSimilarity, max));
  }
}
