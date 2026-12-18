import { describe, expect, it } from "vitest";
import { cleanExcerpt, splitBlocks, splitCitations, splitLabel } from "@/lib/chat/segments";

describe("splitBlocks", () => {
  it("keeps an answer without list as one paragraph", () => {
    expect(splitBlocks("Compte rendu dans l'heure. [1] Sous 48 heures. [1]")).toEqual([
      { type: "paragraph", text: "Compte rendu dans l'heure. [1] Sous 48 heures. [1]" },
    ]);
  });

  it("groups consecutive « - » or « • » lines into one list, with their labels", () => {
    expect(splitBlocks("- Déposant et titulaire actuel : Cynove SARL [1]\n• Inventeurs : Jacques Lewiner [1]")).toEqual([
      {
        type: "list",
        items: [
          { label: "Déposant et titulaire actuel", text: "Cynove SARL [1]" },
          { label: "Inventeurs", text: "Jacques Lewiner [1]" },
        ],
      },
    ]);
  });

  it("keeps paragraphs around a list apart, and a blank line separates two paragraphs", () => {
    expect(splitBlocks("Intro\nsuite\n\nAutre\n- un\n- deux\nFin")).toEqual([
      { type: "paragraph", text: "Intro\nsuite" },
      { type: "paragraph", text: "Autre" },
      { type: "list", items: [{ label: null, text: "un" }, { label: null, text: "deux" }] },
      { type: "paragraph", text: "Fin" },
    ]);
  });

  it("does not read bold markers or a hyphen inside a line as a list", () => {
    expect(splitBlocks("**Important** : voir le week-end")).toEqual([{ type: "paragraph", text: "**Important** : voir le week-end" }]);
  });

  it("returns nothing for an empty answer", () => {
    expect(splitBlocks("")).toEqual([]);
  });
});

describe("splitLabel", () => {
  it("takes a short leading label before « : »", () => {
    expect(splitLabel("Délivrance du brevet (B1) : 25 avril 2025 [1]")).toEqual({
      label: "Délivrance du brevet (B1)",
      text: "25 avril 2025 [1]",
    });
  });

  it("finds no label in a sentence with a colon far inside, or after a comma", () => {
    const long = "Par ailleurs, des problématiques de maintenance existent avec ces capteurs : en effet, ils dérivent.";
    expect(splitLabel(long)).toEqual({ label: null, text: long });
    expect(splitLabel("En cas de doute, le test : proposé")).toEqual({ label: null, text: "En cas de doute, le test : proposé" });
  });

  it("finds no label in a sentence without colon", () => {
    expect(splitLabel("Procédé selon la revendication 1. [1]")).toEqual({ label: null, text: "Procédé selon la revendication 1. [1]" });
  });
});

describe("cleanExcerpt", () => {
  it("removes Markdown heading markers at the start and inside the excerpt", () => {
    expect(cleanExcerpt("# Support Les horaires sont de 9h à 18h. ## Livraison 48 heures.")).toBe(
      "Support Les horaires sont de 9h à 18h. Livraison 48 heures.",
    );
  });

  it("keeps a # that is not a heading marker", () => {
    expect(cleanExcerpt("Ticket #42 et canal C# : voir le wiki.")).toBe("Ticket #42 et canal C# : voir le wiki.");
  });
});

describe("splitCitations", () => {
  it("separates text from citations, keeping their order", () => {
    expect(splitCitations("Ouvert de 9h à 18h [2]. Fermé le week-end [1][2].")).toEqual([
      { type: "text", text: "Ouvert de 9h à 18h " },
      { type: "cite", refs: [2] },
      { type: "text", text: ". Fermé le week-end " },
      { type: "cite", refs: [1] },
      { type: "cite", refs: [2] },
      { type: "text", text: "." },
    ]);
  });

  it("reads comma-separated citations as one group", () => {
    expect(splitCitations("Voir [1, 3]")).toEqual([
      { type: "text", text: "Voir " },
      { type: "cite", refs: [1, 3] },
    ]);
  });

  it("returns the whole text when there is no citation", () => {
    expect(splitCitations("Pas de citation (2024).")).toEqual([
      { type: "text", text: "Pas de citation (2024)." },
    ]);
  });

  it("returns nothing for an empty answer", () => {
    expect(splitCitations("")).toEqual([]);
  });
});
