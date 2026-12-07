// File access in workspaces, which a repo's commits and the agent user control.
// The factory can read things they must not (its tokens in /proc/self/environ,
// /data), so these never follow a symlink or leave the directory they are meant
// for. Use them instead of node:fs on files in a workspace.
//
// `root` must be a canonical path (no symlinks in it): the factory resolves
// WORK_DIR at startup, so a symlink in a root was put there afterwards.
import { closeSync, constants, fstatSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, readlinkSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

/** A workspace path the factory refuses to follow. The message never includes file contents. */
export class UnsafePath extends Error {
  constructor(
    path: string,
    readonly why: string,
  ) {
    super(`refusing to use \`${path}\` in the workspace: ${why}`);
  }
}

const errorCode = (e: unknown) => (e as NodeJS.ErrnoException).code;

// macOS has O_NOFOLLOW_ANY, which Node doesn't name: open() refuses a symlink
// anywhere on the path. Elsewhere O_NOFOLLOW covers only the last component.
const NO_SYMLINKS = process.platform === "darwin" ? 0x20000000 : constants.O_NOFOLLOW;

/** The absolute path of `rel` under `root`; refuses absolute paths and `..` that leaves it. */
function inside(root: string, rel: string): string {
  if (isAbsolute(rel)) throw new UnsafePath(rel, "it is an absolute path");
  const full = resolve(root, rel);
  const back = relative(resolve(root), full);
  if (back === ".." || back.startsWith(`..${sep}`)) throw new UnsafePath(rel, "it points outside the workspace");
  return full;
}

/**
 * Reads the regular file at `rel` under `root`. Returns null if nothing can be
 * opened there. Throws UnsafePath if what opens was reached through a symlink,
 * or isn't a plain file with a single name. Holds up against a process swapping
 * directories during the call.
 */
export function readWorkspaceFile(root: string, rel: string): Buffer | null {
  const full = inside(root, rel);
  let fd: number;
  try {
    // Non-blocking, so a FIFO left here can't hang the factory.
    fd = openSync(full, constants.O_RDONLY | NO_SYMLINKS | constants.O_NONBLOCK);
  } catch (e) {
    if (errorCode(e) === "ENOENT" || errorCode(e) === "ENOTDIR") return null;
    if (errorCode(e) === "ELOOP") throw new UnsafePath(rel, "it is, or goes through, a symlink");
    throw e;
  }
  try {
    const opened = fstatSync(fd, { bigint: true });
    if (!opened.isFile()) throw new UnsafePath(rel, "it is not a regular file");
    if (opened.nlink > 1n) throw new UnsafePath(rel, "it has other hard links");
    // Linux says where the open file really is. Looking the name up again instead
    // could be raced: each lookup can see a different directory.
    if (process.platform === "linux" && readlinkSync(`/proc/self/fd/${fd}`) !== full) {
      throw new UnsafePath(rel, "it is, or goes through, a symlink");
    }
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

export interface Skipped {
  path: string;
  why: string;
}

/**
 * Copies the PNG files under `from` into `to`, a directory only the factory can
 * write (it is emptied first), and returns the absolute paths of the copies. Use
 * those from then on: whatever happens to `from` later can't change them.
 * Symlinks, other special files and hard-linked PNGs are listed in `skipped`.
 * Call it only while no agent process is running.
 */
export function snapshotPngs(from: string, to: string): { files: string[]; skipped: Skipped[] } {
  const files: string[] = [];
  const skipped: Skipped[] = [];
  rmSync(to, { recursive: true, force: true });
  mkdirSync(to, { recursive: true });
  const target = realpathSync(to);

  const walk = (rel: string) => {
    for (const entry of readdirSync(join(from, rel), { withFileTypes: true })) {
      const path = join(rel, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (!entry.isFile()) skipped.push({ path, why: entry.isSymbolicLink() ? "it is a symlink" : "it is not a regular file" });
      else if (path.endsWith(".png")) {
        try {
          const data = readWorkspaceFile(from, path);
          if (!data) continue;
          writeWorkspaceFile(target, path, data);
          files.push(join(target, path));
        } catch (e) {
          if (!(e instanceof UnsafePath)) throw e;
          skipped.push({ path, why: e.why });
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

/** A line for the ticket and PR naming what was refused, or "" if nothing was. */
export function skippedNote(skipped: Skipped[]): string {
  if (!skipped.length) return "";
  // The agent chose these names, so nothing in them may act as markdown.
  const names = skipped.slice(0, 10).map((s) => `\`${s.path.replace(/[^\w./ -]/g, "_").slice(0, 80)}\` (${s.why})`);
  const more = skipped.length > names.length ? `, and ${skipped.length - names.length} more` : "";
  return `**The factory refused ${skipped.length} file(s) in the screenshot folder:** ${names.join(", ")}${more}.`;
}
