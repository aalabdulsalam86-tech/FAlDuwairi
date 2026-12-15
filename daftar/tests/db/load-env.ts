import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** Loads daftar/.env.local (or .env.test) into process.env for database tests. Existing variables win. */
export function loadEnv(): void {
  for (const name of [".env.test.local", ".env.local", ".env.test"]) {
    const file = fileURLToPath(new URL(`../../${name}`, import.meta.url));
    if (!existsSync(file)) continue;
    for (const line of readFileSync(file, "utf8").split("\n")) {
      const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
      if (m && process.env[m[1]!] === undefined) process.env[m[1]!] = m[2]!.replace(/^"(.*)"$/, "$1");
    }
  }
}

loadEnv();
