// A loader that puts a module on one line with a source map back to it, as tsx does with TypeScript.
import { register } from "node:module";
register(new URL("./minify-hooks.mjs", import.meta.url));
