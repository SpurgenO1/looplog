// The matching engine: the shared cases, and rules that must hold for any input.
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { DEFAULT_CONFIG, match, matchAll, METHODS, usefulFull, type MatchInput, type MatchResult, type Method } from "@/modules/matching/engine";
import { prepare, toText, toThousandths } from "@/modules/matching/engine/prepare";
import { readNumber, scorePairs } from "@/modules/matching/engine/score";
import en from "../../messages/en.json";
import vectors from "../vectors/matching.json";

const short = ({ suggestions }: MatchResult) => suggestions.map((one) => [one.returnId, one.openId, one.quantity]);
const named = (name: string) => vectors.cases.find((one) => one.name === name)!.input as MatchInput;
const reasons = (method: Method, input: MatchInput) => match(method, input).suggestions.map((one) => [one.openId, one.score, one.reasons.map((reason) => reason.code)]);

/** The same numbers every time, so a failure can be repeated. */
function dice(seed: number) {
  let state = seed;
  return (most: number) => { // 0 to most - 1
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return Math.floor((state / 2 ** 32) * most);
  };
}
/** Made-up goods: some numbers are missing, shortened or wrong, and some quantities fit exactly. */
function random(seed: number, { opens, returns, items = 2, most = 100, decimals = 3 }: { opens: number; returns: number; items?: number; most?: number; decimals?: number }): MatchInput {
  const roll = dice(seed);
  const day = () => `2026-0${4 + roll(3)}-${String(1 + roll(28)).padStart(2, "0")}`;
  const amount = () => toText(BigInt(1 + roll(most * 10 ** decimals)) * 10n ** BigInt(3 - decimals));
  const open = Array.from({ length: opens }, (_, i) => ({ id: `O${i}`, itemId: `I${roll(items)}`, challanNumber: `JW/26-27/${String(i + 1).padStart(4, "0")}`, lineNo: 1, challanDate: day(), pending: amount() }));
  return {
    open,
    returns: Array.from({ length: returns }, (_, i) => {
      const like = open[roll(opens)];
      const stated = [null, null, like?.challanNumber ?? null, String(1 + roll(opens + 2)), "PL/88"][roll(5)]!;
      return { id: `R${i}`, entryId: `E${roll(returns)}`, lineNo: i, itemId: like && roll(4) ? like.itemId : `I${roll(items)}`, receivedDate: day(), statedNumber: stated, quantity: like && roll(3) === 0 ? like.pending : amount() };
    }),
  };
}
const sum = (values: string[]) => values.reduce((total, value) => total + toThousandths(value), 0n);

/** What every result must keep, whatever the method thinks. */
function checkSound(input: MatchInput, { suggestions }: MatchResult) {
  for (const line of input.returns) expect(sum(suggestions.filter((one) => one.returnId === line.id).map((one) => one.quantity)), line.id).toBe(toThousandths(line.quantity));
  for (const line of input.open) expect(sum(suggestions.filter((one) => one.openId === line.id).map((one) => one.quantity)) <= toThousandths(line.pending), line.id).toBe(true);
  for (const one of suggestions) {
    expect(toThousandths(one.quantity) > 0n).toBe(true);
    expect(one.reasons.length).toBeGreaterThan(0);
    const from = input.returns.find((line) => line.id === one.returnId)!;
    const to = input.open.find((line) => line.id === one.openId);
    if (to) expect([to.itemId, to.challanDate <= from.receivedDate]).toEqual([from.itemId, true]);
  }
  expect(new Set(suggestions.map((one) => `${one.returnId} ${one.openId}`)).size).toBe(suggestions.length);
}
/** Points x thousandths, the sum that the flow makes as high as possible. */
function worth(input: MatchInput, { suggestions }: MatchResult): bigint {
  const points = new Map(prepare(input).flatMap((group) => scorePairs(group, DEFAULT_CONFIG)).map((pair) => [`${pair.from.id} ${pair.to.id}`, pair.points]));
  return suggestions.reduce((total, one) => total + BigInt(points.get(`${one.returnId} ${one.openId}`) ?? 0) * toThousandths(one.quantity), 0n);
}
/** Tries every possible matching, piece by piece. */
function bestOfAll(input: MatchInput): bigint {
  return prepare(input).reduce((total, group) => {
    const pairs = scorePairs(group, DEFAULT_CONFIG);
    const room = group.opens.map((to) => to.pendingNow);
    const left = group.returns.map((from) => from.amount);
    const walk = (i: number): bigint => {
      const pair = pairs[i];
      if (!pair) return 0n;
      let best = 0n;
      for (let amount = 0n; amount <= left[pair.from.order]! && amount <= room[pair.to.order]!; amount += 1000n) {
        left[pair.from.order]! -= amount; room[pair.to.order]! -= amount;
        const found = BigInt(pair.points) * amount + walk(i + 1);
        left[pair.from.order]! += amount; room[pair.to.order]! += amount;
        if (found > best) best = found;
      }
      return best;
    };
    return total + walk(0);
  }, 0n);
}

describe("the shared cases", () => {
  test("they were written for these points", () => expect(vectors.points).toEqual(DEFAULT_CONFIG));
  for (const { name, input, expected } of vectors.cases) {
    test.each(METHODS)(`${name}: %s`, (method) => {
      const result = match(method, input as MatchInput);
      expect(short(result)).toEqual(expected[method]);
      checkSound(input as MatchInput, result);
    });
  }
});

describe("reasons", () => {
  test("say what was looked at, with the score", () => {
    expect(match("RULE_SCORE", named("no challan number")).suggestions).toEqual([{
      returnId: "R1", openId: "O2", quantity: "60", score: "0.4000",
      reasons: [{ code: "CHALLAN_NUMBER_MISSING" }, { code: "QUANTITY_EQUALS_PENDING", together: "60", pending: "60" }, { code: "AGE_PLACE", place: 2, of: 2 }],
    }]);
    expect(reasons("RULE_SCORE", named("partial returns"))).toEqual([
      ["O1", "0.8500", ["CHALLAN_NUMBER_EXACT", "QUANTITY_FITS", "OLDEST_OPEN"]],
      ["O1", "0.3500", ["CHALLAN_NUMBER_MISSING", "QUANTITY_FITS", "OLDEST_OPEN"]],
    ]);
    expect(reasons("RULE_SCORE", named("only a part of the number"))).toEqual([["O7", "0.7000", ["CHALLAN_NUMBER_PART", "QUANTITY_EQUALS_PENDING", "AGE_PLACE"]]]);
    expect(reasons("RULE_SCORE", named("a number that is not ours"))[0]![2]).toContain("CHALLAN_NUMBER_UNKNOWN");
    expect(reasons("RULE_SCORE", named("one return for three challans")).map((row) => row[1])).toEqual(["0.2000", "0.1333", "0.0666"]);
  });

  test("goods and scrap of one entry are compared together", () => {
    const [pins, scrap] = match("MIN_COST_FLOW", named("pins and scrap together")).suggestions;
    for (const one of [pins!, scrap!]) expect(one.reasons).toContainEqual({ code: "QUANTITY_EQUALS_PENDING", together: "100", pending: "100" });
  });

  test("FIFO says only what it used", () => {
    expect(reasons("FIFO", named("the number and the quantity disagree"))).toEqual([["O1", null, ["OLDEST_OPEN"]]]);
  });

  test("the number of another open challan is a warning, and needs an exact quantity", () => {
    const input = structuredClone(named("the number and the quantity disagree"));
    input.open[1]!.pending = "10"; // the named challan has only 10 out
    expect(reasons("RULE_SCORE", input)).toEqual([
      ["O2", "0.6000", ["CHALLAN_NUMBER_EXACT", "QUANTITY_MORE_THAN_PENDING", "AGE_PLACE"]],
      ["O1", "0.5000", ["CHALLAN_NUMBER_OTHER", "QUANTITY_EQUALS_PENDING", "OLDEST_OPEN"]],
    ]);
    input.open[0]!.pending = "61";
    expect(reasons("RULE_SCORE", input)).toEqual([["O2", "0.6000", expect.anything()], [null, null, ["NAMED_CHALLAN_FULL"]]]);
  });

  test.each([
    ["more came back than was sent", "RULE_SCORE", "NOTHING_LEFT"], ["more came back than was sent", "FIFO", "NOTHING_LEFT"],
    ["more came back, and the paper names the challan", "MIN_COST_FLOW", "NAMED_CHALLAN_FULL"],
    ["the challan was made after the goods came back", "RULE_SCORE", "NAMED_CHALLAN_LATER"], ["the challan was made after the goods came back", "FIFO", "NOTHING_OPEN"],
    ["an early choice spoils a later one", "RULE_SCORE", "NOTHING_LEFT"],
  ] as const)("left over in \"%s\" with %s: %s", (name, method, code) => {
    expect(reasons(method, named(name)).filter((row) => row[0] === null)).toEqual([[null, null, [code]]]);
  });

  test("a challan that is full already: nothing is matched to it, but its number still counts", () => {
    const input = named("the challan on the paper is full");
    expect(reasons("RULE_SCORE", input)).toEqual([[null, null, ["NAMED_CHALLAN_FULL"]]]);
    expect(reasons("RULE_SCORE", named("the challan on the paper is full, and the quantity fits another"))[0]![2]).toEqual(["CHALLAN_NUMBER_OTHER", "QUANTITY_EQUALS_PENDING", "OLDEST_OPEN"]);
    const other = (more: Partial<MatchInput>, stated: string | null = "JW/26-27/0001") => reasons("MIN_COST_FLOW", { ...input, returns: input.returns.map((line) => ({ ...line, statedNumber: stated })), ...more });
    expect(other({ open: [] })).toEqual([[null, null, ["NAMED_CHALLAN_FULL"]]]);
    expect(other({ open: [] }, null)).toEqual([[null, null, ["NOTHING_LEFT"]]]); // some was out on that day, so "nothing was out" would be wrong
    expect(other({ open: [], full: [] }, null)).toEqual([[null, null, ["NOTHING_OPEN"]]]);
    expect(other({ full: [{ ...input.full![0]!, challanDate: "2026-05-01" }] })).toEqual([[null, null, ["NAMED_CHALLAN_LATER"]]]);
    expect(other({ full: [{ ...input.full![0]!, itemId: "bar" }] })[0]![0]).toBe("O2"); // the number of other goods says nothing
    // Last year's challan 2 is full, and this year's is open: "2" means the open one.
    expect(other({ full: [{ ...input.full![0]!, challanNumber: "JW/25-26/0002" }] }, "2")[0]).toEqual(["O2", "0.6500", ["CHALLAN_NUMBER_PART", "QUANTITY_FITS", "OLDEST_OPEN"]]);
    for (const method of METHODS) expect(() => match(method, { ...input, full: [{ ...input.full![0]!, challanDate: "1 April" }] })).toThrow("YYYY-MM-DD");
  });

  test("of many full challans, only those that matter are kept", () => {
    const full = ["JW/26-27/0003", "JW/26-27/0001", "JW/26-27/0002"].map((challanNumber, i) => ({ itemId: "rod", challanNumber, challanDate: `2026-04-0${i + 1}` }));
    const [line] = named("the challan on the paper is full").returns;
    expect(usefulFull([...full, { ...full[0]!, itemId: "bar" }], [line!])).toEqual([full[0], full[1]]); // the oldest, and the one on the paper
    for (let seed = 1; seed <= 200; seed += 1) {
      const input = random(seed, { opens: 8, returns: 6 });
      const [open, closed] = [input.open.slice(0, 4), input.open.slice(4)];
      for (const method of METHODS) {
        const all = match(method, { ...input, open, full: closed });
        expect(match(method, { ...input, open, full: usefulFull(closed, input.returns) }), `seed ${seed}`).toEqual(all);
        checkSound({ ...input, open }, all);
      }
    }
  });

  test("nothing of that item was ever sent", () => {
    const { open, returns } = named("no challan number");
    for (const method of METHODS) expect(reasons(method, { open: open.map((line) => ({ ...line, itemId: "other" })), returns })).toEqual([[null, null, ["NOTHING_OPEN"]]]);
  });
});

test.each([
  ["JW/26-27/0007", "EXACT"], ["jw 26-27 7", "EXACT"], ["JW26270007", "EXACT"], ["26-27/7", "EXACT"],
  ["7", "PART"], ["0007", "PART"], ["JW/7", "PART"], ["27/7", "PART"],
  ["17", null], ["70", null], ["25-26/7", null], ["PL/7", null], ["1/26-27/7", null], ["JW", null], ["-", null], ["", null],
])("they wrote %j for JW/26-27/0007: %s", (stated, expected) => {
  expect(readNumber(stated, "JW/26-27/0007")).toBe(expected);
});

describe("for any input", () => {
  test("every quantity is accounted for, no challan gets more than is out, and the order of the lines does not matter", () => {
    for (let seed = 1; seed <= 150; seed++) {
      const input = random(seed, { opens: seed % 9, returns: 1 + (seed % 8) });
      const turned = { open: [...input.open].reverse(), returns: [...input.returns].reverse() };
      for (const method of METHODS) {
        const result = match(method, input);
        checkSound(input, result);
        expect(match(method, turned), `seed ${seed}`).toEqual(result);
      }
    }
  });

  test("the flow finds the best sum: the same as trying every matching", () => {
    let better = 0;
    for (let seed = 1; seed <= 300; seed++) {
      const input = random(seed, { opens: 3, returns: 3, items: 1, most: 4, decimals: 0 });
      const flow = worth(input, match("MIN_COST_FLOW", input));
      expect(flow, `seed ${seed}`).toBe(bestOfAll(input));
      const rule = worth(input, match("RULE_SCORE", input));
      expect(flow >= rule).toBe(true);
      if (flow > rule) better++;
    }
    expect(better).toBeGreaterThan(10); // so these inputs do tell the two methods apart
  });

  test("the flow is never below the others, also for many lines", () => {
    for (let seed = 1; seed <= 20; seed++) {
      const input = random(seed, { opens: 40, returns: 30 });
      const { results } = matchAll(input);
      for (const method of METHODS) expect(worth(input, results.MIN_COST_FLOW) >= worth(input, results[method]), `seed ${seed} ${method}`).toBe(true);
    }
  });

  test("equally good results: the flow never gives the older return the newer challan", () => {
    let looked = 0;
    for (let seed = 1; seed <= 100; seed++) {
      const input = random(seed, { opens: 6, returns: 6, items: 1, most: 20 });
      const pairs = prepare(input).flatMap((group) => scorePairs(group, DEFAULT_CONFIG));
      const pair = (from: string, to: string) => pairs.find((one) => one.from.id === from && one.to.id === to);
      const used = match("MIN_COST_FLOW", input).suggestions.flatMap((one) => (one.openId ? [pair(one.returnId, one.openId)!] : []));
      for (const a of used) for (const b of used) {
        if (a.from.order >= b.from.order || a.to.order <= b.to.order) continue; // not crossed
        const [straight, other] = [pair(a.from.id, b.to.id), pair(b.from.id, a.to.id)];
        if (!straight || !other) continue;
        looked++;
        expect(straight.points + other.points, `seed ${seed}`).toBeLessThan(a.points + b.points); // crossed only for a better score
      }
    }
    expect(looked).toBeGreaterThan(10);
  });

  test("a single return: the flow and the rule score agree", () => {
    for (let seed = 1; seed <= 100; seed++) {
      const input = random(seed, { opens: 6, returns: 1, items: 1 });
      expect(short(match("MIN_COST_FLOW", input)), `seed ${seed}`).toEqual(short(match("RULE_SCORE", input)));
    }
  });

  test("the input is left as it was", () => {
    const input = random(7, { opens: 8, returns: 8 });
    const before = structuredClone(input);
    matchAll(input);
    expect(input).toEqual(before);
  });
});

test("no quantity is rounded: the smallest and the largest that the database can hold", () => {
  const { open, returns } = named("more came back than was sent");
  for (const [pending, quantity, left] of [["0.001", "0.002", "0.001"], ["999999999999999.998", "999999999999999.999", "0.001"], ["0.1", "0.3", "0.2"]] as const) {
    for (const method of METHODS) {
      expect(short(match(method, { open: [{ ...open[0]!, pending }], returns: [{ ...returns[0]!, quantity }] }))).toEqual([["R1", "O1", pending], ["R1", null, left]]);
    }
  }
});

test("a broken input is refused", () => {
  const { open, returns } = named("partial returns");
  const [to, from] = [open[0]!, returns[0]!];
  const broken: MatchInput[] = [
    { open: [to, to], returns }, { open, returns: [from, from] }, { open: [{ ...to, pending: "0" }], returns }, { open, returns: [{ ...from, quantity: "-1" }] },
    { open, returns: [{ ...from, quantity: "1e3" }] }, { open, returns: [{ ...from, quantity: "0.0001" }] }, { open: [{ ...to, challanDate: "1 May 2026" }], returns },
  ];
  for (const input of broken) for (const method of METHODS) expect(() => match(method, input)).toThrow();
  for (const config of [{ ...DEFAULT_CONFIG, oldest: 0.5 }, { ...DEFAULT_CONFIG, oldest: -1 }, { ...DEFAULT_CONFIG, oldest: 9000 }]) expect(() => match("RULE_SCORE", { open, returns }, config)).toThrow("points");
});

test("with other points, another challan can win", () => {
  const input = named("the number and the quantity disagree");
  expect(short(match("RULE_SCORE", input, { ...DEFAULT_CONFIG, numberExact: 500, numberPart: 0 }))).toEqual([["R1", "O1", "60"]]);
});

test("all three run on the same input, and are timed", () => {
  const input = random(3, { opens: 5, returns: 5 });
  const run = matchAll(input);
  expect(run).toMatchObject({ engineVersion: "1", config: DEFAULT_CONFIG });
  for (const method of METHODS) {
    expect(run.results[method]).toEqual(match(method, input));
    expect(Number.isInteger(run.timings[method]) && run.timings[method] >= 0).toBe(true);
  }
});

test("200 returns and 200 challans of one item take a moment, not minutes", () => {
  const input = random(1, { opens: 200, returns: 200, items: 1 });
  const { results, timings } = matchAll(input);
  for (const method of METHODS) checkSound(input, results[method]);
  expect(timings.MIN_COST_FLOW).toBeLessThan(10_000_000);
}, 30_000);

test("every method and every reason has words, and the shared cases show each reason once or more", () => {
  const inputs = vectors.cases.map((one) => one.input as MatchInput);
  const codes = inputs.flatMap((input) => METHODS.flatMap((method) => match(method, input).suggestions.flatMap((one) => one.reasons.map((reason) => reason.code))));
  expect([...new Set(codes)].sort()).toEqual(Object.keys(en.matching.reasons).sort());
  expect(Object.keys(en.matching.methods)).toEqual([...METHODS]);
});

test("the engine knows no database and no screen", () => {
  const folder = "src/modules/matching/engine";
  for (const file of readdirSync(folder)) {
    const from = [...readFileSync(`${folder}/${file}`, "utf8").matchAll(/from "([^"]+)"/g)].map((found) => found[1]!);
    for (const source of from) expect(source.startsWith("./"), `${file}: ${source}`).toBe(true);
  }
});
