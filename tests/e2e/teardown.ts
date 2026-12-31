import { readFileSync, rmSync } from "node:fs";
import { adminQuery } from "../database/helpers";

/** After all browser tests: the server's output must not contain any password or code that they used. */
export default async function teardown() {
  await adminQuery("DROP DATABASE IF EXISTS looplog_e2e WITH (FORCE)");
  rmSync(".local/e2e-photos", { recursive: true, force: true });
  const secrets = [...new Set(readFileSync(".local/e2e-secrets.txt", "utf8").split("\n").filter(Boolean))];
  const output = readFileSync(".local/e2e-server.log", "utf8");
  if (!output.includes("Ready")) throw new Error("The server log is empty, so it could not be checked.");
  const found = secrets.filter((secret) => output.includes(secret) || output.includes(encodeURIComponent(secret)));
  if (found.length > 0) throw new Error(`${found.length} password(s) or code(s) were printed in the server log.`);
  console.log(`Server log checked: none of the ${secrets.length} passwords and codes used in the tests are in it.`);
}
