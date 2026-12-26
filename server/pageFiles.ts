import fs from "node:fs";
import path from "node:path";

// The built settings page: index.html and the files beside it.

const CONTENT_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
};

export interface PageFile {
  type: string;
  content: Buffer;
}

export type ReadPageFile = (pathname: string) => PageFile | null;

function filesBelow(folder: string): string[] {
  return fs
    .readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.join(entry.parentPath, entry.name));
}

/** Reads every file of the page once, so that no request names a path on the disk. */
export function pageFiles(folder: string): ReadPageFile {
  const files = new Map<string, PageFile>();
  for (const file of fs.existsSync(folder) ? filesBelow(folder) : []) {
    const pathname = `/${path.relative(folder, file).split(path.sep).join("/")}`;
    const type = CONTENT_TYPES[path.extname(file)] ?? "application/octet-stream";
    files.set(pathname, { type, content: fs.readFileSync(file) });
  }
  return (pathname) => files.get(pathname === "/" ? "/index.html" : pathname) ?? null;
}
