import { execFile } from "node:child_process";
import { defineConfig } from "vite";
export default defineConfig({
  plugins: [
    {
      name: "local-match-review",
      apply: "serve",
      configureServer(server) {
        if (server.config.mode !== "devnet") return;
        let busy = false;
        server.middlewares.use("/verify-match", async (req, res) => {
          const host = req.headers.host ?? "";
          const length = Number(req.headers["content-length"]);
          if (
            !/^(127[.]0[.]0[.]1|localhost):[0-9]+$/.test(host) ||
            req.headers.origin !== "http://" + host ||
            req.method !== "POST" ||
            req.headers["content-type"] !== "application/json" ||
            !Number.isSafeInteger(length) ||
            length < 1 ||
            length > 4194304 ||
            busy
          ) {
            res.writeHead(400).end();
            return;
          }
          busy = true;
          try {
            const chunks: Buffer[] = [];
            for await (const chunk of req) chunks.push(chunk);
            const child = execFile(
              "python3",
              ["-m", "infrastructure.cartesi.verify_match", "-"],
              { timeout: 15000 },
              (err, output) => {
                busy = false;
                res
                  .writeHead(err ? 422 : 200, {
                    "Content-Type": "application/json",
                    "Cache-Control": "no-store",
                  })
                  .end(err ? "{}" : output);
              },
            );
            child.stdin?.on("error", () => {}).end(Buffer.concat(chunks));
          } catch {
            busy = false;
            res.writeHead(400).end();
          }
        });
      },
    },
  ],
  optimizeDeps: { include: ["viem/accounts"] },
  build: {
    rollupOptions: {
      output: { manualChunks: { chain: ["viem", "viem/chains"] } },
    },
  },
});
