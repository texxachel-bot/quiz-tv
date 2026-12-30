import { cp, mkdir } from "node:fs/promises";

await mkdir("server/client-dist", { recursive: true });
await cp("client/dist", "server/client-dist", { recursive: true, force: true });
console.log("React client copied into server/client-dist");
