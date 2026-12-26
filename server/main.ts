import path from "node:path";
import { version } from "../package.json" with { type: "json" };
import { pageFiles } from "./pageFiles.ts";
import { start } from "./start.ts";
import { HELP, startOptions } from "./startOptions.ts";

// The entry of the image. The build puts it into one file, server/main.js,
// beside the built page.

async function main(): Promise<void> {
  const options = startOptions(process.argv.slice(2), process.env);
  if (options.help) {
    console.log(HELP);
    return;
  }
  const page = pageFiles(path.resolve(import.meta.dirname, "../page"));
  await start(options, process.env, page, version, console.log);
  for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => process.exit(0));
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
