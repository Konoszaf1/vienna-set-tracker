import { existsSync, readFileSync } from "node:fs";
import { writeJsonAtomic } from "./atomicJson.mjs";

// Archive first so a failed write leaves closed listings in the active feed for retry.
export function archiveClosedJobs(closed, checkedAt, path = "public/job-archive.json") {
  if (closed.length === 0) return;
  const archive = existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : { jobs: [] };
  const byId = new Map(archive.jobs.map(job => [job.id || job.url, job]));
  for (const job of closed) byId.set(job.id || job.url, job);
  archive.jobs = [...byId.values()].sort((a, b) => String(b.closedAt).localeCompare(String(a.closedAt)));
  archive.lastUpdated = checkedAt;
  writeJsonAtomic(path, archive);
}
