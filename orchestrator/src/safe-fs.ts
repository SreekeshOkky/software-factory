// File access in workspaces, which a repo's commits and the agent user control.
// The factory can read things they must not (its tokens in /proc/self/environ,
// /data), so its own reads and writes under /work never follow a symlink or
// leave the directory they are meant for. Use these instead of node:fs there.
//
// `root` must be a canonical path (no symlinks in it): the factory resolves
// WORK_DIR at startup, so a symlink in a root was put there afterwards.
import { closeSync, constants, fstatSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

/** A workspace path the factory refuses to follow. The message never includes file contents. */
export class UnsafePath extends Error {
  constructor(path: string, why: string) {
    super(`refusing to use \`${path}\` in the workspace: ${why}`);
  }
}

const errorCode = (e: unknown) => (e as NodeJS.ErrnoException).code;

/** The absolute path of `rel` under `root`; refuses absolute paths and `..` that leaves it. */
function inside(root: string, rel: string): string {
  if (isAbsolute(rel)) throw new UnsafePath(rel, "it is an absolute path");
  const full = resolve(root, rel);
  const back = relative(resolve(root), full);
  if (back === ".." || back.startsWith(`..${sep}`)) throw new UnsafePath(rel, "it points outside the workspace");
  return full;
}

/**
 * Reads the regular file at `rel` under `root`. Returns null if there is none.
 * Throws UnsafePath for a symlink anywhere on the way, and for anything else
 * that isn't a plain file with a single name.
 */
export function readWorkspaceFile(root: string, rel: string): Buffer | null {
  const full = inside(root, rel);
  let fd: number;
  try {
    // Non-blocking, so a FIFO left here can't hang the factory.
    fd = openSync(full, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  } catch (e) {
    if (errorCode(e) === "ENOENT" || errorCode(e) === "ENOTDIR") return null;
    if (errorCode(e) === "ELOOP") throw new UnsafePath(rel, "it is a symlink");
    throw e;
  }
  try {
    const opened = fstatSync(fd, { bigint: true });
    if (!opened.isFile()) throw new UnsafePath(rel, "it is not a regular file");
    if (opened.nlink > 1n) throw new UnsafePath(rel, "it has other hard links");
    // O_NOFOLLOW only covers the last component. Checked after opening, and
    // against the open file, so swapping a directory meanwhile doesn't help.
    if (realpathSync(full) !== full) throw new UnsafePath(rel, "its path goes through a symlink");
    const named = lstatSync(full, { bigint: true });
    if (named.dev !== opened.dev || named.ino !== opened.ino) throw new UnsafePath(rel, "it changed while being read");
    return readFileSync(fd);
  } finally {
    closeSync(fd);
  }
}

export const readWorkspaceText = (root: string, rel: string): string | null => readWorkspaceFile(root, rel)?.toString("utf8") ?? null;

/**
 * Writes `data` to `rel` under `root` as a new file, creating directories. A
 * symlink in the way of a directory is refused; one at the file itself is
 * replaced, not written through. Call it only while no agent process is running.
 */
export function writeWorkspaceFile(root: string, rel: string, data: Buffer): void {
  const full = inside(root, rel);
  let dir = resolve(root);
  if (realpathSync(dir) !== dir) throw new UnsafePath(rel, "the workspace path goes through a symlink");
  for (const part of relative(dir, dirname(full)).split(sep).filter(Boolean)) {
    dir = join(dir, part);
    try {
      mkdirSync(dir);
    } catch (e) {
      if (errorCode(e) !== "EEXIST") throw e;
      if (!lstatSync(dir).isDirectory()) throw new UnsafePath(rel, "its path goes through a symlink or a file");
    }
  }
  rmSync(full, { force: true });
  writeFileSync(full, data, { flag: "wx" });
}

/**
 * Copies the PNG files under `from` into `to`, a directory only the factory can
 * write, and returns their paths relative to it. Use those copies from then on:
 * whatever happens to `from` later can't change them. Symlinks and anything
 * else that isn't a plain file are left out and listed in `skipped`.
 */
export function snapshotPngs(from: string, to: string): { files: string[]; skipped: string[] } {
  const files: string[] = [];
  const skipped: string[] = [];
  rmSync(to, { recursive: true, force: true });
  mkdirSync(to, { recursive: true });
  const target = realpathSync(to);

  const walk = (rel: string) => {
    for (const entry of readdirSync(join(from, rel), { withFileTypes: true })) {
      const path = join(rel, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (entry.isSymbolicLink()) skipped.push(path);
      else if (path.endsWith(".png")) {
        try {
          const data = readWorkspaceFile(from, path);
          if (!data) continue;
          writeWorkspaceFile(target, path, data);
          files.push(path);
        } catch (e) {
          if (!(e instanceof UnsafePath)) throw e;
          skipped.push(path);
        }
      }
    }
  };

  let root;
  try {
    root = lstatSync(from);
  } catch (e) {
    if (errorCode(e) === "ENOENT") return { files, skipped };
    throw e;
  }
  if (!root.isDirectory() || realpathSync(from) !== resolve(from)) throw new UnsafePath(from, "the screenshot directory is or goes through a symlink");
  walk("");
  return { files: files.sort(), skipped };
}
