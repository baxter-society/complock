import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  checkData,
  checkEnhanced,
  checkHitsound,
  checkHpBars,
  checkPaks,
  checkStagedSite,
  diffVpk,
  loadTsModule,
} from "./check_parity.mjs";

const REPO_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SCRIPT_PATH = path.join(REPO_DIR, "scripts", "check_parity.mjs");

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test("diffVpk detects identical, missing, extra, and modified .vcss_c entries", async () => {
  const hp = await loadTsModule(REPO_DIR, path.join(REPO_DIR, "web/src/hpbars/lib/hpbars.ts"));

  const vpkA = hp.buildVpk([
    { path: "panorama/styles/unit_status_v2.vcss_c", data: hp.cssC(".player{width:60px;}") },
    { path: "addoninfo.txt", data: new TextEncoder().encode("addon=1\n") },
  ]);
  const vpkSame = hp.buildVpk([
    { path: "panorama/styles/unit_status_v2.vcss_c", data: hp.cssC(".player{width:60px;}") },
    { path: "addoninfo.txt", data: new TextEncoder().encode("addon=1\n") },
  ]);

  const sameRes = diffVpk(vpkA, vpkSame);
  assert.equal(sameRes.identical, true);
  assert.equal(sameRes.firstDiffByte, null);
  assert.deepEqual(sameRes.missingInOurs, []);
  assert.deepEqual(sameRes.extraInOurs, []);
  assert.deepEqual(sameRes.modifiedEntries, []);

  const vpkModified = hp.buildVpk([
    { path: "panorama/styles/unit_status_v2.vcss_c", data: hp.cssC(".player{width:72px;}") },
    { path: "extra.txt", data: new TextEncoder().encode("hi") },
  ]);
  const diffRes = diffVpk(vpkA, vpkModified);
  assert.equal(diffRes.identical, false);
  assert.deepEqual(diffRes.missingInOurs, ["addoninfo.txt"]);
  assert.deepEqual(diffRes.extraInOurs, ["extra.txt"]);
  assert.equal(diffRes.modifiedEntries.length, 1);
  const mod = diffRes.modifiedEntries[0];
  assert.equal(mod.path, "panorama/styles/unit_status_v2.vcss_c");
  assert.ok(mod.cssDiff, "expected cssDiff details on modified .vcss_c entry");
  assert.equal(mod.cssDiff.index, ".player{width:".length);
  assert.match(mod.cssDiff.origSnippet, /60px/);
  assert.match(mod.cssDiff.ourSnippet, /72px/);
});

test("checkHpBars passes 100% against real repository", async () => {
  const res = await checkHpBars({ repoDir: REPO_DIR, live: false });
  assert.equal(res.name, "hpbars");
  assert.equal(res.ok, true, JSON.stringify(res.checks.filter((c) => !c.ok), null, 2));
  assert.equal(res.failed, 0);
  assert.ok(res.passed >= 17);
});

test("checkData and checkStagedSite pass on synced data/staged site and fail on mutations", async () => {
  const dataRes = await checkData({ repoDir: REPO_DIR, live: false });
  assert.equal(dataRes.ok, true, JSON.stringify(dataRes, null, 2));
  assert.equal(dataRes.passed, 7);

  const tmp = makeTempDir("complock-parity-site-");
  try {
    const stagedDir = path.join(tmp, "_site");
    execFileSync(
      "python3",
      [
        path.join(REPO_DIR, "scripts", "build_pages.py"),
        "--repo-dir",
        REPO_DIR,
        "--web-dist",
        path.join(REPO_DIR, "web", "dist"),
        "--out-dir",
        stagedDir,
      ],
      { stdio: "pipe" },
    );

    const stagedPass = await checkStagedSite({
      repoDir: REPO_DIR,
      siteDir: stagedDir,
      explicit: true,
    });
    assert.equal(stagedPass.ok, true, JSON.stringify(stagedPass.checks.filter((c) => !c.ok), null, 2));
    assert.equal(stagedPass.failed, 0);

    // Mutate staged pack-data.json and verify failure detection
    const stagedPackPath = path.join(stagedDir, "pack-data.json");
    fs.writeFileSync(stagedPackPath, `${fs.readFileSync(stagedPackPath, "utf8")} `);
    const stagedFail = await checkStagedSite({
      repoDir: REPO_DIR,
      siteDir: stagedDir,
      explicit: true,
    });
    assert.equal(stagedFail.ok, false);
    const failedPackCheck = stagedFail.checks.find((c) => c.name === "_site/pack-data.json matches data/pack-data.json");
    assert.ok(failedPackCheck && !failedPackCheck.ok);

    // Mutate a copy of data/gameinfo.gi in a temp repo clone and verify checkData detects it
    const fakeRepo = path.join(tmp, "repo");
    fs.cpSync(path.join(REPO_DIR, "data"), path.join(fakeRepo, "data"), { recursive: true });
    fs.mkdirSync(path.join(fakeRepo, "site"), { recursive: true });
    fs.copyFileSync(path.join(REPO_DIR, "site", "index.html"), path.join(fakeRepo, "site", "index.html"));
    fs.writeFileSync(path.join(fakeRepo, "data", "gameinfo.gi"), "tampered\n");

    const dataFail = await checkData({ repoDir: fakeRepo, live: false });
    assert.equal(dataFail.ok, false);
    const giCheck = dataFail.checks.find((c) => c.name === "data/gameinfo.gi matches pack-data.gameinfo");
    assert.ok(giCheck && !giCheck.ok);

    // Tamper with data/pack-data.json and data/pack-data.json.sig and verify Ed25519 fails
    fs.writeFileSync(path.join(fakeRepo, "data", "gameinfo.gi"), fs.readFileSync(path.join(REPO_DIR, "data", "gameinfo.gi")));
    fs.writeFileSync(
      path.join(fakeRepo, "data", "pack-data.json"),
      `${fs.readFileSync(path.join(REPO_DIR, "data", "pack-data.json"), "utf8")} `,
    );
    const packSigFail = await checkData({ repoDir: fakeRepo, live: false });
    assert.equal(packSigFail.ok, false);
    const sigCheck1 = packSigFail.checks.find((c) =>
      c.name.includes("pack-data.json.sig verifies data/pack-data.json"),
    );
    assert.ok(sigCheck1 && !sigCheck1.ok);

    fs.copyFileSync(path.join(REPO_DIR, "data", "pack-data.json"), path.join(fakeRepo, "data", "pack-data.json"));
    const origSig = Buffer.from(fs.readFileSync(path.join(REPO_DIR, "data", "pack-data.json.sig"), "utf8").trim(), "base64");
    origSig[0] ^= 1;
    fs.writeFileSync(path.join(fakeRepo, "data", "pack-data.json.sig"), origSig.toString("base64"));
    const sigTamperFail = await checkData({ repoDir: fakeRepo, live: false });
    assert.equal(sigTamperFail.ok, false);
    const sigCheck2 = sigTamperFail.checks.find((c) =>
      c.name.includes("pack-data.json.sig verifies data/pack-data.json"),
    );
    assert.ok(sigCheck2 && !sigCheck2.ok);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("checkHitsound passes 100% against real repository and detects tampered assets", async () => {
  const res = await checkHitsound({ repoDir: REPO_DIR, live: false });
  assert.equal(res.name, "hitsound");
  assert.equal(res.ok, true, JSON.stringify(res.checks.filter((c) => !c.ok), null, 2));
  assert.equal(res.failed, 0);
  assert.equal(res.passed, 21);

  const tmp = makeTempDir("complock-parity-hitsound-");
  try {
    const fakeRepo = path.join(tmp, "repo");
    fs.mkdirSync(fakeRepo, { recursive: true });
    fs.cpSync(path.join(REPO_DIR, "data"), path.join(fakeRepo, "data"), { recursive: true });
    fs.mkdirSync(path.join(fakeRepo, "site/docs/hitsound"), { recursive: true });
    fs.copyFileSync(
      path.join(REPO_DIR, "site/docs/hitsound/index.html"),
      path.join(fakeRepo, "site/docs/hitsound/index.html"),
    );
    fs.symlinkSync(path.join(REPO_DIR, "web"), path.join(fakeRepo, "web"));

    // Tamper with a preset PCM file
    const pcmPath = path.join(fakeRepo, "data/hitsound/presets/dink.pcm");
    const pcmBuf = fs.readFileSync(pcmPath);
    pcmBuf[0] ^= 0xff;
    fs.writeFileSync(pcmPath, pcmBuf);

    const failRes = await checkHitsound({ repoDir: fakeRepo, live: false });
    assert.equal(failRes.ok, false);
    const presetsCheck = failRes.checks.find((c) => c.name.includes("presets.json"));
    assert.ok(presetsCheck && !presetsCheck.ok);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("checkPaks and checkEnhanced pass offline and detect SHA256SUMS/patches_sha256 mutations", async () => {
  const paksRes = await checkPaks({ repoDir: REPO_DIR, live: false });
  assert.equal(paksRes.name, "paks");
  assert.equal(paksRes.ok, true, JSON.stringify(paksRes.checks.filter((c) => !c.ok), null, 2));
  assert.equal(paksRes.failed, 0);
  assert.equal(paksRes.passed, 11);

  const enhRes = await checkEnhanced({ repoDir: REPO_DIR, live: false });
  assert.equal(enhRes.name, "enhanced");
  assert.equal(enhRes.ok, true, JSON.stringify(enhRes.checks.filter((c) => !c.ok), null, 2));
  assert.equal(enhRes.failed, 0);
  assert.equal(enhRes.passed, 6);

  const tmp = makeTempDir("complock-parity-paks-");
  try {
    const fakeRepo = path.join(tmp, "repo");
    fs.mkdirSync(fakeRepo, { recursive: true });
    fs.cpSync(path.join(REPO_DIR, "data"), path.join(fakeRepo, "data"), { recursive: true });
    fs.cpSync(path.join(REPO_DIR, "patches"), path.join(fakeRepo, "patches"), { recursive: true });

    // Mutate SHA256SUMS and patches_sha256
    const sumsPath = path.join(fakeRepo, "data/SHA256SUMS");
    const sumsText = fs.readFileSync(sumsPath, "utf8").replace("hud.8dd6e9da89.z", "hud.0000000000.z");
    fs.writeFileSync(sumsPath, sumsText);

    const enhPath = path.join(fakeRepo, "data/enhanced.json");
    const enhJson = JSON.parse(fs.readFileSync(enhPath, "utf8"));
    enhJson.patches_sha256 = "0".repeat(64);
    fs.writeFileSync(enhPath, `${JSON.stringify(enhJson, null, 2)}\n`);

    const paksFail = await checkPaks({ repoDir: fakeRepo, live: false });
    assert.equal(paksFail.ok, false);
    const enhFail = await checkEnhanced({ repoDir: fakeRepo, live: false });
    assert.equal(enhFail.ok, false);
    const patchCheck = enhFail.checks.find((c) => c.name.includes("patches_sha256"));
    assert.ok(patchCheck && !patchCheck.ok);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("CLI --only all groups (excluding site) --json and --diff-vpk return accurate exit codes", async () => {
  const passRun = spawnSync(
    process.execPath,
    [SCRIPT_PATH, "--only", "hpbars,hitsound,data,paks,enhanced", "--json"],
    { encoding: "utf8" },
  );
  assert.equal(passRun.status, 0, passRun.stderr);
  const parsed = JSON.parse(passRun.stdout);
  assert.equal(parsed.ok, true);
  assert.deepEqual(
    parsed.groups.map((g) => g.name),
    ["hpbars", "hitsound", "data", "paks", "enhanced"],
  );

  // Test --diff-vpk with identical and different VPK files
  const tmp = makeTempDir("complock-diff-cli-");
  try {
    const hp = await loadTsModule(REPO_DIR, path.join(REPO_DIR, "web/src/hpbars/lib/hpbars.ts"));
    const aPath = path.join(tmp, "a.vpk");
    const bPath = path.join(tmp, "b.vpk");
    const cPath = path.join(tmp, "c.vpk");
    const vpkA = hp.buildVpk([{ path: "a.txt", data: new TextEncoder().encode("same") }]);
    const vpkC = hp.buildVpk([{ path: "a.txt", data: new TextEncoder().encode("diff") }]);
    fs.writeFileSync(aPath, vpkA);
    fs.writeFileSync(bPath, vpkA);
    fs.writeFileSync(cPath, vpkC);

    const sameRun = spawnSync(
      process.execPath,
      [SCRIPT_PATH, "--diff-vpk", aPath, bPath, "--json"],
      { encoding: "utf8" },
    );
    assert.equal(sameRun.status, 0);
    assert.equal(JSON.parse(sameRun.stdout).identical, true);

    const diffRun = spawnSync(
      process.execPath,
      [SCRIPT_PATH, "--diff-vpk", aPath, cPath, "--json"],
      { encoding: "utf8" },
    );
    assert.equal(diffRun.status, 1);
    const diffParsed = JSON.parse(diffRun.stdout);
    assert.equal(diffParsed.identical, false);
    assert.equal(diffParsed.modifiedEntries[0]?.path, "a.txt");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
