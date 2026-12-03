import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function syncDistToRepoRootPlugin() {
  return {
    name: "focusflow-sync-dist-to-root",
    closeBundle() {
      const distDir = path.resolve(__dirname, "dist");
      const distIndex = path.join(distDir, "index.html");
      const distAssets = path.join(distDir, "assets");
      const rootIndex = path.resolve(__dirname, "index.html");
      const rootAssets = path.resolve(__dirname, "assets");

      if (fs.existsSync(distIndex)) {
        fs.copyFileSync(distIndex, rootIndex);
      }
      if (fs.existsSync(rootAssets)) {
        fs.rmSync(rootAssets, { recursive: true, force: true });
      }
      if (fs.existsSync(distAssets)) {
        fs.cpSync(distAssets, rootAssets, { recursive: true });
      }
    }
  };
}

export default defineConfig({
  root: "src",
  base: "./",
  plugins: [react(), syncDistToRepoRootPlugin()],
  build: {
    outDir: "../dist",
    emptyOutDir: true,
    assetsDir: "assets",
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("node_modules/firebase") || id.includes("node_modules/@firebase")) {
            return "vendor-firebase";
          }
          if (id.includes("node_modules/react") || id.includes("node_modules/scheduler")) {
            return "vendor-react";
          }
        }
      }
    }
  }
});
