// Bundles functions + the shared workspace package into lib/index.js so the
// functions directory deploys on its own (firebase deploy uploads only functions/).
import { build } from "esbuild";

await build({
  entryPoints: ["src/index.ts"],
  bundle: true,
  platform: "node",
  target: "node22",
  format: "cjs",
  outfile: "lib/index.js",
  sourcemap: true,
  external: ["firebase-admin", "firebase-admin/*", "firebase-functions", "firebase-functions/*"],
});
console.log("functions built → lib/index.js");
