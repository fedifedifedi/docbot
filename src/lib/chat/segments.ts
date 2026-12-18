/** A piece of an answer: plain text, or a citation group such as [1] or [1, 3]. */
export type AnswerSegment = { type: "text"; text: string } | { type: "cite"; refs: number[] };

/**
 * Removes Markdown heading markers ("# Support", "## Livraison") from a flattened excerpt.
 * Display only: the stored excerpt is left unchanged.
 */
export function cleanExcerpt(excerpt: string): string {
  return excerpt.replace(/(^|\s)#{1,6}\s+/g, "$1").trim();
}

/** A list item; `label` is a short leading « Label : » shown in bold (« Inventeurs : … »). */
export type AnswerListItem = { label: string | null; text: string };

/** A block of an answer: a paragraph, or a list made of consecutive « - » / « • » lines. */
export type AnswerBlock = { type: "paragraph"; text: string } | { type: "list"; items: AnswerListItem[] };

const LIST_ITEM = /^\s*[-•*]\s+/;

/**
 * A short leading label before « : » (no comma or sentence punctuation, at most 40 characters):
 * « Date de priorité : 9 avril 2019 » → label « Date de priorité ». A long sentence with a colon
 * in the middle (« … divulgués dans ces brevets : en effet… ») has no label.
 */
const LABEL = /^([^:,.!?[\]]{1,40}?)\s*:\s+(\S[\s\S]*)$/;

export function splitLabel(item: string): AnswerListItem {
  const match = item.match(LABEL);
  return match ? { label: match[1].trim(), text: match[2] } : { label: null, text: item };
}

/**
 * Splits an answer into paragraphs and lists so the UI can render its structure. Consecutive
 * « - » / « • » lines form one list; other lines stay paragraphs, and a blank line separates two.
 * Pure (no server import) so it can run in the client bundle.
 */
export function splitBlocks(answer: string): AnswerBlock[] {
  const blocks: AnswerBlock[] = [];
  let paragraph: string[] = [];
  const flush = () => {
    if (paragraph.length) blocks.push({ type: "paragraph", text: paragraph.join("\n") });
    paragraph = [];
  };
  for (const line of answer.split("\n")) {
    if (LIST_ITEM.test(line)) {
      flush();
      const item = splitLabel(line.replace(LIST_ITEM, "").trim());
      const previous = blocks.at(-1);
      if (previous?.type === "list") previous.items.push(item);
      else blocks.push({ type: "list", items: [item] });
    } else if (line.trim()) {
      // A paragraph line right after a list starts a new paragraph.
      paragraph.push(line);
    } else {
      flush();
    }
  }
  flush();
  return blocks;
}

/**
 * Splits an answer into text and citation segments so the UI can render citations as badges.
 * Pure (no server import) so it can run in the client bundle.
 */
export function splitCitations(answer: string): AnswerSegment[] {
  const segments: AnswerSegment[] = [];
  let last = 0;
  for (const match of answer.matchAll(/\[(\d+(?:\s*,\s*\d+)*)\]/g)) {
    if (match.index > last) segments.push({ type: "text", text: answer.slice(last, match.index) });
    segments.push({ type: "cite", refs: match[1].split(",").map((value) => Number(value.trim())) });
    last = match.index + match[0].length;
  }
  if (last < answer.length) segments.push({ type: "text", text: answer.slice(last) });
  return segments;
}
