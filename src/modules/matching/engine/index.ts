// The matching engine. It only suggests; a person decides, and the database has the last word.
import { fifo } from "./fifo";
import { minCostFlow } from "./min-cost-flow";
import { ruleScore } from "./rule-score";
import { DEFAULT_CONFIG, METHODS, type MatchConfig, type Matcher, type MatchInput, type MatchResult, type Method } from "./types";

export * from "./types";
export { usefulFull } from "./score";

/** Saved with every run. Raise it whenever the same input could give another result. */
export const ENGINE_VERSION = "1";

/** To change a method, change it here. Nothing else knows how a method works. */
const MATCHERS: Record<Method, Matcher> = { FIFO: fifo, RULE_SCORE: ruleScore, MIN_COST_FLOW: minCostFlow };
export const match = (method: Method, input: MatchInput, config: MatchConfig = DEFAULT_CONFIG): MatchResult => MATCHERS[method].match(input, config);

/** All three on the same input, for the research log. "timings" are microseconds. */
export function matchAll(input: MatchInput, config: MatchConfig = DEFAULT_CONFIG) {
  const runs = METHODS.map((method) => {
    const start = performance.now();
    const result = match(method, input, config);
    return { method, result, time: Math.round((performance.now() - start) * 1000) };
  });
  const each = <T>(pick: (run: (typeof runs)[number]) => T) => Object.fromEntries(runs.map((run) => [run.method, pick(run)])) as Record<Method, T>;
  return { engineVersion: ENGINE_VERSION, config, results: each((run) => run.result), timings: each((run) => run.time) };
}
