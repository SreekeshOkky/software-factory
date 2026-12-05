import { execFileSync } from "node:child_process";
import { linkSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { loadRepoFactoryYml } from "../src/repo.js";
import { readWorkspaceText, snapshotPngs, UnsafePath, writeWorkspaceFile } from "../src/safe-fs.js";

const SECRET = "GH_TOKEN=factory-only";
let tmp: string;
let ws: string;
let secret: string;
let outside: string;

beforeEach(() => {
  tmp = realpathSync(mkdtempSync(join(tmpdir(), "safe-")));
  ws = join(tmp, "ws");
  outside = join(tmp, "outside");
  secret = join(outside, "secret.png");
  mkdirSync(join(ws, "docs"), { recursive: true });
  mkdirSync(outside);
  writeFileSync(secret, SECRET);
});

describe("readWorkspaceText", () => {
  it("reads a regular file, also by a path with `..` that stays inside", () => {
    writeFileSync(join(ws, "docs/nav.md"), "notes");
    expect(readWorkspaceText(ws, "docs/nav.md")).toBe("notes");
    expect(readWorkspaceText(ws, "docs/../docs/nav.md")).toBe("notes");
  });
  it("returns null for a missing file", () => {
    writeFileSync(join(ws, "file"), "");
    expect(readWorkspaceText(ws, "docs/none.md")).toBeNull();
    expect(readWorkspaceText(ws, "none/none.md")).toBeNull();
    expect(readWorkspaceText(ws, "file/under-a-file")).toBeNull();
  });
  it("refuses `..` out of the workspace and absolute paths", () => {
    for (const rel of ["../outside/secret.png", "docs/../../outside/secret.png", "..", secret, "/etc/hosts"]) {
      expect(() => readWorkspaceText(ws, rel), rel).toThrow(UnsafePath);
    }
  });
  it("refuses a symlinked file, wherever it points", () => {
    writeFileSync(join(ws, "docs/real.md"), "notes");
    symlinkSync(secret, join(ws, "docs/out.md"));
    symlinkSync("../../outside/secret.png", join(ws, "docs/relative.md"));
    symlinkSync("real.md", join(ws, "docs/in.md"));
    symlinkSync("/proc/self/environ", join(ws, "docs/environ.md"));
    symlinkSync(join(tmp, "nowhere"), join(ws, "docs/dangling.md"));
    for (const f of ["out", "relative", "in", "environ", "dangling"]) expect(() => readWorkspaceText(ws, `docs/${f}.md`), f).toThrow(/symlink/);
  });
  it("refuses a symlinked directory on the way, and a symlinked root", () => {
    symlinkSync(outside, join(ws, "link"));
    expect(() => readWorkspaceText(ws, "link/secret.png")).toThrow(/symlink/);
    symlinkSync(outside, join(tmp, "ws-link"));
    expect(() => readWorkspaceText(join(tmp, "ws-link"), "secret.png")).toThrow(/symlink/);
  });
  it("refuses directories, FIFOs (without hanging) and hard links", () => {
    execFileSync("mkfifo", [join(ws, "pipe")]);
    linkSync(secret, join(ws, "hard"));
    expect(() => readWorkspaceText(ws, "docs")).toThrow(/regular file/);
    expect(() => readWorkspaceText(ws, "pipe")).toThrow(/regular file/);
    expect(() => readWorkspaceText(ws, "hard")).toThrow(/hard links/);
  });
  it("never puts the target's contents in the error", () => {
    symlinkSync(secret, join(ws, "factory.yml"));
    expect(() => loadRepoFactoryYml(ws)).toThrow(UnsafePath);
    expect(() => loadRepoFactoryYml(ws)).not.toThrow(/factory-only/);
  });
});

describe("writeWorkspaceFile", () => {
  const data = Buffer.from("png");
  it("creates directories and replaces a file", () => {
    writeWorkspaceFile(ws, "a/b/c.png", Buffer.from("old"));
    writeWorkspaceFile(ws, "a/b/c.png", data);
    expect(readFileSync(join(ws, "a/b/c.png"), "utf8")).toBe("png");
  });
  it("replaces a symlink instead of writing through it", () => {
    symlinkSync(secret, join(ws, "docs/x.png"));
    writeWorkspaceFile(ws, "docs/x.png", data);
    expect(readFileSync(secret, "utf8")).toBe(SECRET);
    expect(readFileSync(join(ws, "docs/x.png"), "utf8")).toBe("png");
  });
  it("refuses a symlinked directory and paths outside", () => {
    symlinkSync(outside, join(ws, "link"));
    expect(() => writeWorkspaceFile(ws, "link/new/x.png", data)).toThrow(UnsafePath);
    expect(() => writeWorkspaceFile(ws, "link/x.png", data)).toThrow(UnsafePath);
    expect(() => writeWorkspaceFile(ws, "../outside/x.png", data)).toThrow(UnsafePath);
    expect(existsSync(join(outside, "new"))).toBe(false);
    expect(existsSync(join(outside, "x.png"))).toBe(false);
  });
});

describe("snapshotPngs", () => {
  it("copies only plain PNG files, and keeps the copies whatever happens to the source", () => {
    const shots = join(tmp, "shots");
    const copies = join(tmp, "copies");
    mkdirSync(join(shots, "sub"), { recursive: true });
    writeFileSync(join(shots, "a.png"), "a");
    writeFileSync(join(shots, "sub/b.png"), "b");
    writeFileSync(join(shots, "notes.txt"), "no");
    symlinkSync(secret, join(shots, "leak.png"));
    symlinkSync("/proc/self/environ", join(shots, "environ.png"));
    symlinkSync(outside, join(shots, "linkdir"));
    linkSync(secret, join(shots, "hard.png"));
    execFileSync("mkfifo", [join(shots, "pipe.png")]);

    const r = snapshotPngs(shots, copies);
    expect(r.files).toEqual(["a.png", "sub/b.png"]);
    expect(r.skipped.sort()).toEqual(["environ.png", "hard.png", "leak.png", "linkdir", "pipe.png"]);

    rmSync(join(shots, "a.png"));
    symlinkSync(secret, join(shots, "a.png"));
    expect(readFileSync(join(copies, "a.png"), "utf8")).toBe("a");
  });
  it("refuses a screenshot directory that is, or is under, a symlink", () => {
    symlinkSync(outside, join(tmp, "shots"));
    expect(() => snapshotPngs(join(tmp, "shots"), join(tmp, "copies"))).toThrow(UnsafePath);
    mkdirSync(join(outside, "shots"));
    symlinkSync(outside, join(tmp, "evidence"));
    expect(() => snapshotPngs(join(tmp, "evidence/shots"), join(tmp, "copies"))).toThrow(UnsafePath);
  });
  it("has nothing to copy without a screenshot directory", () => {
    expect(snapshotPngs(join(tmp, "none"), join(tmp, "copies"))).toEqual({ files: [], skipped: [] });
  });
});
