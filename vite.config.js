import { defineConfig } from "vite";

// Publishes /version.json, naming the commit a build came from, so anyone can check what the live site is running.
const buildVersion = {
  name: "build-version",
  apply: "build",
  generateBundle() {
    this.emitFile({ type: "asset", fileName: "version.json", source: `${JSON.stringify({ commit: process.env.GITHUB_SHA || "local" })}\n` });
  },
};

export default defineConfig({
  plugins: [buildVersion],
  optimizeDeps: {
    include: [
      "three",
      "three/addons/controls/OrbitControls.js",
      "three/addons/loaders/GLTFLoader.js",
      "three/addons/loaders/OBJLoader.js",
    ],
  },
});
