import { describe, it, expect } from "vitest";
import {
  PAISE_PER_RUPEE,
  MoneyParseError,
  formatPaise,
  parseRupeesToPaise,
  tryParseRupeesToPaise,
} from "./money";

describe("formatPaise", () => {
  it("formats the values F1's acceptance names", () => {
    // Indian grouping, not western: ₹1,00,000 — never ₹100,000.
    expect(formatPaise(100n)).toBe("₹1");
    expect(formatPaise(10_000_000n)).toBe("₹1,00,000");
    expect(formatPaise(1_234_567_800n)).toBe("₹1,23,45,678");
  });

  it("groups the Indian way at every boundary", () => {
    expect(formatPaise(0n)).toBe("₹0");
    expect(formatPaise(99n)).toBe("₹0.99");
    expect(formatPaise(90_000n)).toBe("₹900");
    expect(formatPaise(100_000n)).toBe("₹1,000");
    expect(formatPaise(1_000_000n)).toBe("₹10,000");
    // The interesting one: grouping switches from 3s to 2s above a thousand.
    expect(formatPaise(10_000_000n)).toBe("₹1,00,000");
    expect(formatPaise(100_000_000n)).toBe("₹10,00,000");
    expect(formatPaise(1_000_000_000n)).toBe("₹1,00,00,000");
  });

  it("shows paise only when there are paise, by default", () => {
    expect(formatPaise(50_000n)).toBe("₹500");
    expect(formatPaise(50_050n)).toBe("₹500.50");
    expect(formatPaise(50_005n)).toBe("₹500.05");
  });

  it("pads paise to two digits — ₹500.05, never ₹500.5", () => {
    expect(formatPaise(50_005n)).toBe("₹500.05");
    expect(formatPaise(1n)).toBe("₹0.01");
  });

  it("honours decimals: 'always' for columns that must line up", () => {
    expect(formatPaise(50_000n, { decimals: "always" })).toBe("₹500.00");
    expect(formatPaise(50_050n, { decimals: "always" })).toBe("₹500.50");
    expect(formatPaise(0n, { decimals: "always" })).toBe("₹0.00");
  });

  it("can drop the symbol and the grouping, for input fields", () => {
    expect(formatPaise(10_000_000n, { symbol: false })).toBe("1,00,000");
    expect(formatPaise(10_000_000n, { symbol: false, grouping: false })).toBe("100000");
    expect(
      formatPaise(50_050n, { symbol: false, grouping: false, decimals: "always" }),
    ).toBe("500.50");
  });

  it("signs the amount, not the digits — P&L reads as -₹5,000", () => {
    expect(formatPaise(-500_000n)).toBe("-₹5,000");
    expect(formatPaise(-500_050n)).toBe("-₹5,000.50");
    expect(formatPaise(-1n)).toBe("-₹0.01");
  });
});

describe("parseRupeesToPaise", () => {
  it("parses what people actually type", () => {
    expect(parseRupeesToPaise("500")).toBe(50_000n);
    expect(parseRupeesToPaise("₹500")).toBe(50_000n);
    expect(parseRupeesToPaise("1,20,000.50")).toBe(12_000_050n);
    expect(parseRupeesToPaise("₹ 1,20,000")).toBe(12_000_000n);
    expect(parseRupeesToPaise("  500  ")).toBe(50_000n);
  });

  it("treats one decimal place as tenths of a rupee, not paise", () => {
    // "1.5" is ₹1.50 = 150 paise. Getting this backwards would be a 10x error.
    expect(parseRupeesToPaise("1.5")).toBe(150n);
    expect(parseRupeesToPaise("1.05")).toBe(105n);
    expect(parseRupeesToPaise("1.50")).toBe(150n);
  });

  it("parses negatives, with or without the symbol", () => {
    expect(parseRupeesToPaise("-5000")).toBe(-500_000n);
    expect(parseRupeesToPaise("-₹5,000.50")).toBe(-500_050n);
  });

  it("parses zero", () => {
    expect(parseRupeesToPaise("0")).toBe(0n);
    expect(parseRupeesToPaise("0.00")).toBe(0n);
  });

  it("rejects more than two decimals rather than rounding someone's money", () => {
    expect(() => parseRupeesToPaise("1.234")).toThrow(MoneyParseError);
    expect(() => parseRupeesToPaise("1.234")).toThrow(/2 decimal places/);
  });

  it("rejects junk instead of guessing", () => {
    for (const bad of ["", "   ", "abc", "1.2.3", "1e5", "--5", "5-", ".5", "1.", "₹", "-", "1,2,3.456"]) {
      expect(() => parseRupeesToPaise(bad), `expected ${JSON.stringify(bad)} to throw`).toThrow(
        MoneyParseError,
      );
    }
  });
});

describe("tryParseRupeesToPaise", () => {
  it("returns null instead of throwing, for live field validation", () => {
    expect(tryParseRupeesToPaise("500")).toBe(50_000n);
    expect(tryParseRupeesToPaise("nonsense")).toBeNull();
    expect(tryParseRupeesToPaise("")).toBeNull();
  });
});

describe("no float ever touches a rupee value", () => {
  it("survives amounts beyond Number.MAX_SAFE_INTEGER", () => {
    // Absurd for a 20-person pool, but it proves nothing silently downcasts to double.
    const huge = 9_007_199_254_740_993n; // MAX_SAFE_INTEGER + 2
    expect(huge > BigInt(Number.MAX_SAFE_INTEGER)).toBe(true);

    const formatted = formatPaise(huge, { symbol: false, grouping: false });
    expect(formatted).toBe("90071992547409.93");
    expect(parseRupeesToPaise(formatted)).toBe(huge);
  });

  it("keeps the paise that 0.1 + 0.2 would lose", () => {
    // The canonical float failure, in the units this app actually uses.
    const a = parseRupeesToPaise("0.1");
    const b = parseRupeesToPaise("0.2");
    expect(a + b).toBe(parseRupeesToPaise("0.3"));
    expect(formatPaise(a + b)).toBe("₹0.30");
  });

  it("exports paise-per-rupee as a BigInt", () => {
    expect(typeof PAISE_PER_RUPEE).toBe("bigint");
    expect(PAISE_PER_RUPEE).toBe(100n);
  });
});

describe("format/parse round-trip", () => {
  // Deterministic PRNG so a failure is reproducible rather than a Heisenbug.
  function mulberry32(seed: number) {
    return () => {
      seed |= 0;
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  it("round-trips random amounts exactly, in both signs", () => {
    const rand = mulberry32(20260716);

    for (let i = 0; i < 2000; i++) {
      // Up to ~₹10 crore in paise — comfortably past what this group will bet.
      const magnitude = BigInt(Math.floor(rand() * 100_000_000_000));
      const paise = rand() < 0.5 ? -magnitude : magnitude;

      // Round-trip through the machine-readable form (no symbol, no grouping).
      const plain = formatPaise(paise, {
        symbol: false,
        grouping: false,
        decimals: "always",
      });
      expect(parseRupeesToPaise(plain)).toBe(paise);

      // ...and through the form a human is actually shown.
      const pretty = formatPaise(paise, { decimals: "always" });
      expect(parseRupeesToPaise(pretty)).toBe(paise);
    }
  });
});
