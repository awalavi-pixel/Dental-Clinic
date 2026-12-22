import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

const BUCKET = "patient-files";

/** A minimal S3-compatible server in this process, so the real storage client is tested without an account. */
export async function startStorage() {
  const files = new Map<string, { body: Buffer; type: string }>();
  const server = createServer(async (request, response) => {
    const key = decodeURIComponent(new URL(request.url!, "http://storage").pathname);
    if (request.method === "PUT") {
      const chunks: Buffer[] = [];
      for await (const chunk of request) chunks.push(chunk);
      files.set(key, { body: Buffer.concat(chunks), type: request.headers["content-type"] ?? "" });
      response.end();
      return;
    }
    if (key === `/${BUCKET}/`) {
      response.end();
      return;
    }
    const file = files.get(key);
    if (!file) {
      response.writeHead(404, { "Content-Type": "application/xml" });
      response.end("<Error><Code>NoSuchKey</Code><Message>The specified key does not exist.</Message></Error>");
      return;
    }
    response.writeHead(200, { "Content-Type": file.type, "Content-Length": file.body.length });
    response.end(file.body);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return {
    files,
    environment: { STORAGE_ENDPOINT: `http://127.0.0.1:${port}`, STORAGE_REGION: "auto", STORAGE_BUCKET: BUCKET, STORAGE_ACCESS_KEY_ID: "test", STORAGE_SECRET_ACCESS_KEY: "test" },
    stop: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}
