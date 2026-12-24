import {
  copyFile,
  mkdir,
  readFile,
  readdir,
  writeFile,
} from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { URL, fileURLToPath } from "node:url";
import { build } from "esbuild";

const project = dirname(
  fileURLToPath(new URL("../package.json", import.meta.url)),
);
const demo = join(project, "demo");
const example = join(project, "examples", "orders");
const output = join(project, "dist", "web-demo");
const chosenFiles = new Set([
  "index.html",
  "styles.css",
  "app.js",
  "third-party-notices.txt",
]);

async function readScenario(name) {
  const directory = join(example, name);
  const names = (await readdir(directory))
    .filter((file) => file.endsWith(".json"))
    .sort();
  return Promise.all(
    names.map(async (file) => ({
      name: file,
      source: await readFile(join(directory, file), "utf8"),
    })),
  );
}

async function dependencyNotices(metafile) {
  const packages = new Set();
  for (const artifact of Object.values(metafile.outputs)) {
    for (const [file, input] of Object.entries(artifact.inputs)) {
      if (input.bytesInOutput === 0) continue;
      const match =
        /(?:^|\/)(node_modules\/(?:@[^/]+\/)?[^/]+)\/(?!.*node_modules\/)/u.exec(
          file,
        );
      if (match)
        packages.add(resolve(project, file.slice(0, match.index) + match[0]));
    }
  }
  const notices = [
    "Third-party licenses for the API Upgrade Checker browser demo.",
  ];
  for (const directory of [...packages].sort()) {
    const { name, version } = JSON.parse(
      await readFile(join(directory, "package.json"), "utf8"),
    );
    const files = (await readdir(directory))
      .filter((name) => /^(?:licen[cs]e|copying)(?:\.[\w.-]+)?$/iu.test(name))
      .sort();
    if (files.length === 0)
      throw new Error("Missing browser dependency license for " + name);
    notices.push(name + " " + version);
    for (const notice of files)
      notices.push((await readFile(join(directory, notice), "utf8")).trim());
  }
  return notices.join("\n\n") + "\n";
}

await mkdir(output, { recursive: true });
const stray = (await readdir(output)).filter((file) => !chosenFiles.has(file));
if (stray.length)
  throw new Error(
    "Unexpected files in the static demo output: " + stray.join(", "),
  );

const orders = {
  current: {
    label: "current.yaml",
    source: await readFile(join(example, "current.yaml"), "utf8"),
  },
  proposed: {
    label: "proposed.yaml",
    source: await readFile(join(example, "proposed.yaml"), "utf8"),
  },
  before: await readScenario("before"),
  after: await readScenario("after"),
};
const { metafile } = await build({
  absWorkingDir: project,
  entryPoints: ["src/demo.ts"],
  outfile: join(output, "app.js"),
  bundle: true,
  minify: true,
  sourcemap: false,
  format: "iife",
  platform: "browser",
  target: "es2022",
  legalComments: "eof",
  metafile: true,
  define: { ORDERS_DEMO: JSON.stringify(orders) },
});
await Promise.all([
  copyFile(join(demo, "index.html"), join(output, "index.html")),
  copyFile(join(demo, "styles.css"), join(output, "styles.css")),
  writeFile(
    join(output, "third-party-notices.txt"),
    await dependencyNotices(metafile),
  ),
]);
