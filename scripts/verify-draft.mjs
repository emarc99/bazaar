import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const DRAFT_PATH = path.join(ROOT, "docs", "dev-submission-draft.md");
const ABLATION_PATH = path.join(ROOT, "src", "data", "ablation-results.json");

if (!fs.existsSync(DRAFT_PATH)) {
  console.log("Skipping draft audit: docs/dev-submission-draft.md is local-only and not checked into git.");
  process.exit(0);
}

const md = fs.readFileSync(DRAFT_PATH, "utf8");
const ablation = JSON.parse(fs.readFileSync(ABLATION_PATH, "utf8"));

const errors = [];
const notes = [];

// 1. FACT-LOCK GATE
const lockedFacts = [
  "ai@7.1.5",
  "@sentry/nextjs@11.27.0",
  "@sentry/server-utils@11.27.0",
  "Next.js",
  "16.5.1",
  "21,221",
  "16,728",
  "11,620",
  "7,988",
  "25.6%",
  "10/39",
  "0.0%",
  "0/30",
  "43.9%",
  "18/41",
  "0/24",
  "-21.2%",
  "-45.2%",
  "-62.4%",
  "-58.6%",
  "$0.011476",
  "$0.004755",
  "11.1%",
  "16.9%",
  "331c975c9ed34bc0bd735a829fa2630d",
  "49342ecdb91a4374a74131a8040f60ef",
  "f61af4aeb19c4985a1a9b20b6ab59cf4",
  "f19b3d7dc2354b5ea75394236847a923",
  "388a405858f04b08b5132fb281d8ce93",
  "57d32e9a1015415abfd9061e549e3390",
  "93ef4c6a6b964d618ccf3d749e51bd06",
  "414",
  "157",
  "BAZAAR-2",
  "15/15",
  "20/20",
  "https://bazaar-roan-mu.vercel.app",
  "https://www.youtube.com/watch?v=SBhmbWSixvY",
  "https://github.com/emarc99/bazaar",
  "https://github.com/getsentry/sentry-javascript/issues/27864",
  "0e3c65488d9840adbdb19539e6c720a5",
  "a30f07dbd0394ae1ab5c08a0cea3ddb9",
  "43,403",
  "8,722",
  "-79.9%",
  "createBoundedSpanMap",
  "recovered_tool_error_type",
  "extractSpanError",
];

// Dynamically verify ablation averages from committed JSON still match locked strings
for (const cfg of ablation.configs || []) {
  const avgTok = Math.round(cfg.summary.avgTotalTokens).toLocaleString("en-US");
  if (!md.includes(avgTok)) {
    errors.push(`FACT_LOCK_JSON: ablation ${cfg.mode} avgTotalTokens (${avgTok}) missing from draft`);
  }
}

const missingFacts = lockedFacts.filter((f) => !md.includes(f));
if (missingFacts.length > 0) {
  errors.push(`FACT_LOCK: missing locked facts: ${missingFacts.join(", ")}`);
} else {
  notes.push(`Gate 1 (Fact Lock): PASS (${lockedFacts.length}/${lockedFacts.length} facts + JSON cross-check intact)`);
}

// 2. BANNED AI-ISM & HYGIENE GATE
const bannedPatterns = [
  /\bleverage(d|s|ing)?\b/i,
  /\brobust\b/i,
  /\bdelve(d|s|ing)?\b/i,
  /\bseamless(ly)?\b/i,
  /\belevate(d|s|ing)?\b/i,
  /\bgame[- ]changer\b/i,
  /\bcutting[- ]edge\b/i,
  /\brevolutionize(d|s|ing)?\b/i,
  /\btapestry\b/i,
  /\bunlock(ed|s|ing)?\b/i,
  /\bcomprehensive\b/i,
  /\bmoreover\b/i,
  /\bfurthermore\b/i,
  /\bin conclusion\b/i,
  /\btestament\b/i,
  /\bparamount\b/i,
  /\bharness the power\b/i,
  /\[TODO_BEFORE_PUBLISH/i,
  /C:\/Users\//i,
];

// Strip fenced code blocks and URLs before scanning prose for AI-isms
const proseOnlyRaw = md
  .replace(/```[\s\S]*?```/g, "")
  .replace(/`[^`]+`/g, "")
  .replace(/https?:\/\/\S+/g, "");

const bannedHits = [];
for (const re of bannedPatterns) {
  const m = proseOnlyRaw.match(re);
  if (m) bannedHits.push(`${m[0]} (${re})`);
}
if (bannedHits.length > 0) {
  errors.push(`BANNED_SCAN: found ${bannedHits.length} banned phrase(s): ${bannedHits.join("; ")}`);
} else {
  notes.push(`Gate 2 (Banned AI-isms): PASS (0/${bannedPatterns.length} patterns matched)`);
}

// 3. SENTENCE RHYTHM & VARIANCE GATE
const proseLines = md
  .replace(/^---[\s\S]*?---\s*/m, "")
  .replace(/```[\s\S]*?```/g, "")
  .split(/\r?\n/)
  .filter((line) => {
    const t = line.trim();
    if (!t) return false;
    if (t.startsWith("#")) return false;
    if (t.startsWith("|")) return false;
    if (t.startsWith("![")) return false;
    if (t.startsWith("*Sources:")) return false;
    if (t.startsWith("*This is a submission")) return false;
    if (t.startsWith("---")) return false;
    return true;
  })
  .map((line) =>
    line
      .replace(/^[-*]\s+/, "")
      .replace(/^\d+\.\s+/, "")
      .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
      .replace(/`[^`]+`/g, "CODE")
      .replace(/[*_]/g, "")
      .trim()
  );

const sentences = [];
for (const line of proseLines) {
  const parts = line
    .split(/(?<=[.!?])\s+(?=[A-Z0-9"'])/)
    .map((s) => s.trim())
    .filter(Boolean);
  for (const p of parts) {
    const words = p.split(/\s+/).filter((w) => /[a-zA-Z0-9]/.test(w));
    if (words.length >= 4) {
      sentences.push({ text: p, count: words.length });
    }
  }
}

const counts = sentences.map((s) => s.count);
const mean = counts.reduce((a, b) => a + b, 0) / Math.max(1, counts.length);
const variance =
  counts.reduce((a, c) => a + (c - mean) ** 2, 0) / Math.max(1, counts.length);
const std = Math.sqrt(variance);

let flatRun = 1;
let maxFlatRun = 1;
for (let i = 1; i < counts.length; i += 1) {
  if (Math.abs(counts[i] - counts[i - 1]) <= 2) {
    flatRun += 1;
    if (flatRun > maxFlatRun) maxFlatRun = flatRun;
  } else {
    flatRun = 1;
  }
}

const shortCount = counts.filter((c) => c <= 12).length;
const longCount = counts.filter((c) => c >= 22).length;

if (mean < 9 || mean > 26) {
  errors.push(`RHYTHM: mean sentence length ${mean.toFixed(1)} outside [9..26] words`);
}
if (std < 4.5) {
  errors.push(`RHYTHM: sentence length std ${std.toFixed(2)} < 4.5 (too uniform/robotic)`);
}
if (maxFlatRun >= 4) {
  errors.push(`RHYTHM: found ${maxFlatRun} consecutive sentences within ±2 words of each other`);
}
if (shortCount < 4 || longCount < 4) {
  errors.push(`RHYTHM: need varied cadence (>=4 short <=12w and >=4 long >=22w; got short=${shortCount}, long=${longCount})`);
}
if (!errors.some((e) => e.startsWith("RHYTHM:"))) {
  notes.push(
    `Gate 3 (Sentence Rhythm): PASS (${sentences.length} sentences, mean=${mean.toFixed(
      1
    )}w, std=${std.toFixed(2)}w, maxFlatRun=${maxFlatRun}, short=${shortCount}, long=${longCount})`
  );
} else {
  notes.push(
    `Gate 3 (Sentence Rhythm) stats: ${sentences.length} sentences, mean=${mean.toFixed(
      1
    )}w, std=${std.toFixed(2)}w, maxFlatRun=${maxFlatRun}, short=${shortCount}, long=${longCount}`
  );
}

// 4. STRUCTURE & SAFETY GATE
const requiredHeadings = [
  "## What I Built",
  "## Demo",
  "## Code",
  "## How I Traced My Agent with Sentry",
  "## What the Traces Showed",
  "## Traces and Screenshots",
  "## Bonus",
  "## Limitations",
];
const missingHeadings = requiredHeadings.filter((h) => !md.includes(h));
if (missingHeadings.length > 0) {
  errors.push(`STRUCTURE: missing required headings: ${missingHeadings.join(", ")}`);
}

const titleLine = md.split(/\r?\n/).find((l) => l.startsWith("**Proposed DEV Title:**")) || "";
if (titleLine.includes("→")) {
  errors.push("STRUCTURE: Proposed DEV Title contains Unicode arrow '→' which DEV strips");
}

const relativeImgs = [...md.matchAll(/!\[[^\]]*\]\(([^)]+)\)/g)]
  .map((m) => m[1])
  .filter((url) => !url.startsWith("https://raw.githubusercontent.com/emarc99/bazaar/main/"));
if (relativeImgs.length > 0) {
  errors.push(`STRUCTURE: non-raw-GitHub image URLs found: ${relativeImgs.join(", ")}`);
}

if (/(AIza[0-9A-Za-z_-]{20,}|sntryu_|sntrys_|sk-[A-Za-z0-9]{20,})/.test(md)) {
  errors.push("SAFETY: potential secret token detected in draft");
}

if (!errors.some((e) => e.startsWith("STRUCTURE:") || e.startsWith("SAFETY:"))) {
  notes.push("Gate 4 (Structure & Safety): PASS (all 8 headings, clean title, raw GitHub images, zero secrets)");
}

for (const n of notes) console.log(n);
if (errors.length > 0) {
  console.error("\nFAILED CHECKS:");
  for (const e of errors) console.error(" - " + e);
  process.exit(1);
}
console.log("\nALL 4 DRAFT GATES PASSED.");
