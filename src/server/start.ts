/** What the app does when it starts, before it answers anybody. */
export async function start(): Promise<void> {
  try {
    const { pool } = await import("@/lib/db");
    const { prepareDatabase } = await import("./prepare-database");
    await prepareDatabase(pool);
  } catch (error) {
    // Next.js would stay up and answer everybody with an error, even once the database is back. Docker and
    // hosting providers start a program again when it ends.
    console.error("The app cannot start without its database.", error);
    process.exit(1);
  }
}
