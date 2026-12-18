import { splitBlocks, splitCitations } from "@/lib/chat/segments";

/** Citation number as a badge; the brackets stay in the text for screen readers and copy-paste. */
export function CitationBadge({ refNumber }: { refNumber: number }) {
  return (
    <span className="mx-0.5 inline-flex min-w-5 items-center justify-center rounded-full bg-sage-100 px-1.5 align-[0.1em] text-[0.7rem] font-semibold leading-5 text-sage-800 dark:bg-sage-900 dark:text-sage-200">
      <span className="sr-only">[</span>
      {refNumber}
      <span className="sr-only">]</span>
    </span>
  );
}

/** Text with its [n] citations rendered as badges. */
function CitedText({ text }: { text: string }) {
  return splitCitations(text).map((segment, i) =>
    segment.type === "text"
      ? segment.text
      : segment.refs.map((ref, j) => <CitationBadge key={`${i}-${j}`} refNumber={ref} />),
  );
}

/** Answer with its structure (paragraphs, lists with bold labels) and its citations as badges. */
export function AnswerText({ text, className = "" }: { text: string; className?: string }) {
  return (
    <div className={`flex flex-col gap-2 leading-relaxed ${className}`}>
      {splitBlocks(text).map((block, i) =>
        block.type === "paragraph" ? (
          <p key={i} className="whitespace-pre-wrap">
            <CitedText text={block.text} />
          </p>
        ) : (
          <ul key={i} className="flex list-disc flex-col gap-1.5 pl-5 marker:text-sage-500">
            {block.items.map((item, j) => (
              <li key={j}>
                {item.label && <strong className="font-semibold">{item.label} : </strong>}
                <CitedText text={item.text} />
              </li>
            ))}
          </ul>
        ),
      )}
    </div>
  );
}
