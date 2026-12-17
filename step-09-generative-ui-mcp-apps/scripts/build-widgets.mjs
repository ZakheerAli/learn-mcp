import { mkdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const widgetDirectory = new URL("../widgets/", import.meta.url);
const dist = new URL("../dist/", import.meta.url);
const css = await readFile(new URL("widget.css", widgetDirectory), "utf8");
const pages = {};
for (const name of ["orders", "sales", "order-form"]) {
  const bundle = await build({
    stdin: {
      contents: 'import { start } from "./app"; start(' + JSON.stringify(name) + ');',
      resolveDir: fileURLToPath(widgetDirectory),
    },
    bundle: true,
    format: "iife",
    jsx: "automatic",
    minify: true,
    write: false,
    define: { "process.env.NODE_ENV": '"production"' },
  });
  const script = bundle.outputFiles[0].text.replace(/<\/script/gi, "<\\/script");
  pages[name] = '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>' +
    css + '</style><div id="root"></div><script>' + script + '</script></html>';
}
await mkdir(dist, { recursive: true });
await writeFile(new URL("widgets.ts", dist), "export const widgets = " + JSON.stringify(pages) + " as const;\n");
console.log("Built " + Object.keys(pages).length + " self-contained MCP Apps widgets.");
