import { existsSync } from "node:fs";

// Scripts run outside Next.js, which normally loads .env. In hosted environments the variables are
// set by the platform and there is no .env file.
if (existsSync(".env")) process.loadEnvFile(".env");
if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not set");
