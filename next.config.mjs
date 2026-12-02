import { execSync } from "node:child_process";

// Build stamp: git short hash (+dirty) and the time this server process started / this build ran. Shown in a small corner label and compared between host and
// friends (src/lib/buildInfo.ts). Stored in process.env first so Next's worker processes (which re-load this file) inherit the SAME values.
function git(args) {
  try {
    return execSync(`git ${args}`, { stdio: ["ignore", "pipe", "ignore"], timeout: 5000 }).toString().trim();
  } catch {
    return "";
  }
}
if (!process.env.MTG_BUILD_ID) {
  const hash = git("rev-parse --short HEAD");
  process.env.MTG_BUILD_ID = hash ? `${hash}${git("status --porcelain --untracked-files=no") ? "+dirty" : ""}` : "unknown";
}
if (!process.env.MTG_BUILD_TIME) process.env.MTG_BUILD_TIME = new Date().toISOString();

/** @type {import('next').NextConfig} */
const nextConfig = {
  typedRoutes: true,
  // Lets a second dev server run beside a production `next start` without overwriting its .next folder (NEXT_DIST_DIR=.next-mp-test).
  distDir: process.env.NEXT_DIST_DIR || ".next",
  env: { NEXT_PUBLIC_BUILD_ID: process.env.MTG_BUILD_ID, NEXT_PUBLIC_BUILD_TIME: process.env.MTG_BUILD_TIME }
};

export default nextConfig;
