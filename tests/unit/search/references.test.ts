import { describe, expect, it } from "vitest";
import {
  bestReferencedChunk,
  findReferences,
  fold,
  parseLabel,
  promoteReferenced,
  sectionLength,
} from "@/lib/search/references";

/** Text of the patent as extracted from its PDF: each label ends the previous claim's line. */
const CLAIM_1_CHUNK =
  "déplacement) n'est pas reproduite. Partie 4. Revendications\nRevendication 1.\n\nProcédé de traitement d'images thermiques. Revendication 2.";
const CLAIM_2_CHUNK =
  "thermiques. Revendication 2.\n\nProcédé selon la revendication 1 caractérisé en ce que… Revendication 3. Procédé selon l'une quelconque des revendications 1 à 2.";
const LABEL_AT_END = "La suite n'est pas reproduite. Partie 4. Revendications\nRevendication 1.";

describe("fold", () => {
  it("ignores case and accents", () => {
    expect(fold("Étape Délivrance")).toBe("etape delivrance");
  });
});

describe("findReferences", () => {
  it("finds a numbered item named by the question, in the singular", () => {
    expect(findReferences("Que protège la revendication 1 ?")).toEqual([{ word: "revendication", number: 1 }]);
    expect(findReferences("Que disent les revendications 3 et l'article n° 12 ?")).toEqual([
      { word: "revendication", number: 3 },
      { word: "article", number: 12 },
    ]);
  });

  it("ignores ordinals, units and short words", () => {
    expect(findReferences("Le 1er examen dure 48h, en 2 temps")).toEqual([]);
  });

  it("does not repeat a reference", () => {
    expect(findReferences("revendication 1 ou Revendication 1 ?")).toHaveLength(1);
  });
});

describe("parseLabel", () => {
  it("reads a bare label and a label followed by text", () => {
    expect(parseLabel("Revendication 2.")).toEqual({ ref: { word: "revendication", number: 2 }, label: "Revendication 2", rest: "" });
    expect(parseLabel("Question 4 : quel est l'apport ?")).toMatchObject({
      ref: { word: "question", number: 4 },
      rest: "quel est l'apport ?",
    });
    expect(parseLabel("Partie 1")).toMatchObject({ label: "Partie 1", rest: "" });
  });

  it("is not fooled by a decimal or a number followed by a word", () => {
    expect(parseLabel("Version 2.5 du logiciel.")).toBeNull();
    expect(parseLabel("Brevet FR3095064A1 Page 1 Brevet")).toBeNull();
    expect(parseLabel("Délai 48 heures.")).toBeNull();
    expect(parseLabel("Procédé selon la revendication 1.")).toBeNull();
  });

  it("needs a capital: « type 2. » at the start of a line ends a wrapped sentence", () => {
    expect(parseLabel("type 2.")).toBeNull();
    expect(parseLabel("Type 2.")).toMatchObject({ label: "Type 2" });
  });
});

describe("sectionLength", () => {
  const claim1 = { word: "revendication", number: 1 };

  it("measures the text after the label, up to the next label of the same kind", () => {
    expect(sectionLength(CLAIM_1_CHUNK, claim1)).toBe("Procédé de traitement d'images thermiques".length);
  });

  it("is 0 when the label ends the chunk, null when the item is only mentioned", () => {
    expect(sectionLength(LABEL_AT_END, claim1)).toBe(0);
    expect(sectionLength(CLAIM_2_CHUNK, claim1)).toBeNull(); // « selon la revendication 1 »
  });

  it("finds a label after a sentence or a page header, whatever its case and accents", () => {
    expect(sectionLength("…connectée.\nPage 6\nREVENDICATION 9. Procédé selon…", { word: "revendication", number: 9 })).toBeGreaterThan(0);
    expect(sectionLength("Fin. Étape 2 : chauffer.", { word: "etape", number: 2 })).toBe("chauffer.".length);
  });

  it("ignores a lower-case word, which is not a label", () => {
    expect(sectionLength("Patient atteint d'un diabète de\ntype 2. Il est suivi.", { word: "type", number: 2 })).toBeNull();
  });
});

describe("bestReferencedChunk", () => {
  it("picks the chunk holding the item's text, not the one that only mentions it or ends with its label", () => {
    const chunks = [{ content: CLAIM_2_CHUNK }, { content: LABEL_AT_END }, { content: CLAIM_1_CHUNK }];
    expect(bestReferencedChunk(chunks, { word: "revendication", number: 1 })).toBe(chunks[2]);
  });

  it("is null when no chunk has the label", () => {
    expect(bestReferencedChunk([{ content: CLAIM_2_CHUNK }], { word: "revendication", number: 99 })).toBeNull();
  });
});

describe("promoteReferenced", () => {
  const hit = (chunkId: string, rank: number) => ({ chunkId, rank });

  it("puts the referenced chunk first, ranked above the others, without duplicate, within the limit", () => {
    const hits = [hit("a", 0.9), hit("b", 0.5), hit("c", 0.4)];
    expect(promoteReferenced(hits, hit("c", 0), 2)).toEqual([hit("c", 1.9), hit("a", 0.9)]);
  });

  it("keeps the hits as they are without a referenced chunk, and works with no hit", () => {
    const hits = [hit("a", 0.9)];
    expect(promoteReferenced(hits, null, 5)).toBe(hits);
    expect(promoteReferenced([], hit("z", 0), 5)).toEqual([hit("z", 1)]);
  });
});
