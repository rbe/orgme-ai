import { defineConfig } from "vite";

// Puts the server into one file, so that the image needs no node_modules.
export default defineConfig({
  build: {
    ssr: "server/main.ts",
    outDir: "build/dist/server",
    emptyOutDir: true,
    target: "node24",
  },
  ssr: { noExternal: true },
});
