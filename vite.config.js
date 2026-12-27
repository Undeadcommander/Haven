import { defineConfig } from "vite";

// Publishes /version.json, naming the commit a build came from, so anyone can check what the live site is running.
const buildVersion = {
  name: "build-version",
  apply: "build",
  generateBundle() {
    this.emitFile({ type: "asset", fileName: "version.json", source: `${JSON.stringify({ commit: process.env.GITHUB_SHA || "local" })}\n` });
  },
};

// Moves the stylesheet from the head to below the loading outline in index.html, or
// browsers would show nothing until it arrives. The app still waits for it.
const outlineFirst = {
  name: "outline-first",
  apply: "build",
  transformIndexHtml: {
    order: "post",
    handler(html) {
      const [link] = html.match(/<link rel="stylesheet"[^>]*>/) || [];
      if (!link) throw Error("The built page has no stylesheet to move.");
      return html.replace(link, "").replace("</body>", () => `${link}</body>`);
    },
  },
};

export default defineConfig({
  plugins: [buildVersion, outlineFirst],
  optimizeDeps: {
    include: [
      "three",
      "three/addons/controls/OrbitControls.js",
      "three/addons/loaders/GLTFLoader.js",
      "three/addons/loaders/OBJLoader.js",
    ],
  },
});
