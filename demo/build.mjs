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
const examples = join(project, "examples");
const output = join(project, "dist", "web-demo");
const chosenFiles = new Set([
  "index.html",
  "styles.css",
  "app.js",
  "third-party-notices.txt",
]);

async function readScenario(directory) {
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
    "GitHub REST API description, excerpts from commit 969698b2f8d0d511d3ed208a3868d0772d4f5df6",
    (
      await readFile(join(examples, "github-dependabot", "LICENSE"), "utf8")
    ).trim(),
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

async function readExample(caseName, current, proposed) {
  const directory = join(examples, caseName);
  return {
    current: {
      label: current,
      source: await readFile(join(directory, current), "utf8"),
    },
    proposed: {
      label: proposed,
      source: await readFile(join(directory, proposed), "utf8"),
    },
    before: await readScenario(join(directory, "before")),
    after: await readScenario(join(directory, "after")),
  };
}

const demoCases = {
  github: await readExample(
    "github-dependabot",
    "2022-11-28.json",
    "2026-03-10.json",
  ),
  orders: await readExample("orders", "current.yaml", "proposed.yaml"),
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
  define: { DEMO_CASES: JSON.stringify(demoCases) },
});
await Promise.all([
  copyFile(join(demo, "index.html"), join(output, "index.html")),
  copyFile(join(demo, "styles.css"), join(output, "styles.css")),
  writeFile(
    join(output, "third-party-notices.txt"),
    await dependencyNotices(metafile),
  ),
]);
