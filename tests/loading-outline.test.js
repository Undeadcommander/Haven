import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import config from "../vite.config.js";

const { handler } = config.plugins.find(({ name }) => name === "outline-first").transformIndexHtml;

test("the built page shows its outline before the stylesheet arrives", async () => {
  const link = '<link rel="stylesheet" crossorigin href="/assets/index.css">';
  const page = (await readFile(new URL("../index.html", import.meta.url), "utf8")).replace("</head>", `${link}</head>`);
  const built = handler(page);
  assert.equal(built.split(link).length, 2);
  assert.ok(built.indexOf('class="start"') < built.indexOf(link));
  assert.throws(() => handler("<html></html>"), /no stylesheet/);
});

test("the outline uses no web font, which would download ahead of the app", async () => {
  const page = await readFile(new URL("../index.html", import.meta.url), "utf8");
  assert.doesNotMatch(page, /Inter Variable|Instrument Serif|@font-face/);
});
