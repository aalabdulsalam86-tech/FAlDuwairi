import { closeDb } from "./support/db";
import { assertLocalDatabase } from "./support/env";
import { purgeStaleE2EUsers } from "./support/users";

/** Refuses to run against a non-local database and removes users left behind by aborted earlier runs. */
export default async function globalSetup(): Promise<void> {
  assertLocalDatabase();
  try {
    await purgeStaleE2EUsers(2);
  } finally {
    await closeDb();
  }
}
