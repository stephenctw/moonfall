import { defineConfig } from "vite";
export default defineConfig({
  optimizeDeps: { include: ["viem/accounts"] },
  build: {
    rollupOptions: {
      output: { manualChunks: { chain: ["viem", "viem/chains"] } },
    },
  },
});
