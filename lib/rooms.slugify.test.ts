/**
 * `baseSlugify` alone — pure, no DB. Split from rooms.test.ts (which needs a
 * live Postgres) so this keeps running even when DATABASE_URL isn't set.
 */
import { describe, it, expect } from "vitest";
import { baseSlugify } from "./rooms";

describe("baseSlugify", () => {
  it("lowercases and hyphenates, URL-safe and WhatsApp-shareable", () => {
    expect(baseSlugify("Euros 2028")).toBe("euros-2028");
    expect(baseSlugify("Random")).toBe("random");
    expect(baseSlugify("  Office  Bets!! ")).toBe("office-bets");
  });

  it("strips accents rather than dropping the letter entirely", () => {
    expect(baseSlugify("Café Society")).toBe("cafe-society");
  });

  it("collapses runs of punctuation into one hyphen and trims the ends", () => {
    expect(baseSlugify("Who Wins?! The League...")).toBe("who-wins-the-league");
    expect(baseSlugify("-leading and trailing-")).toBe("leading-and-trailing");
  });

  it("falls back to a non-empty slug when the name is all punctuation", () => {
    expect(baseSlugify("!!!")).toBe("room");
    expect(baseSlugify("")).toBe("room");
  });

  it("caps length so a very long room name still makes a sane URL", () => {
    const long = "a".repeat(200);
    expect(baseSlugify(long).length).toBeLessThanOrEqual(50);
  });
});
