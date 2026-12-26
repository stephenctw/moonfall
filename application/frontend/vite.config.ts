import { defineConfig } from "vite";
export default defineConfig(({ mode }) => ({
  envDir: mode === "showcase" ? false : undefined,
  publicDir: mode === "showcase" ? false : undefined,
  plugins:
    mode === "showcase"
      ? [
          {
            name: "standalone-demo",
            transformIndexHtml: {
              order: "pre",
              handler(html) {
                return html.replace("/main.tsx", "/demo.tsx");
              },
            },
          },
        ]
      : [],
  optimizeDeps: { include: ["viem/accounts"] },
  build: {
    rollupOptions: {
      output:
        mode === "showcase"
          ? {}
          : { manualChunks: { chain: ["viem", "viem/chains"] } },
    },
  },
}));
