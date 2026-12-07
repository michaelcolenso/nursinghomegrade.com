// Read-only check: is production D1 behind the current CMS release?
//   npx tsx scripts/check-cms-freshness.ts [--grace-days 3]
// Reads data_releases from remote D1 (needs Wrangler auth) and each dataset's
// CMS metastore entry. Exits 1 when any source is stale, so a scheduled CI job
// turns red instead of the site silently falling a release behind.
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { fetchCmsDatasetMetadata } from "../src/cms-dataset-metadata";
import {
  compareCmsFreshness,
  datasetIdFromSourceUrl,
  formatFreshnessReport,
  type LatestRelease,
  type LoadedRelease,
} from "../src/cms-freshness";

function readLoadedReleases(): LoadedRelease[] {
  const out = execFileSync(
    "npx",
    [
      "wrangler", "d1", "execute", "nursinghomegrade", "--remote", "--json",
      "--command", "SELECT source_key, cms_release_date, source_url FROM data_releases ORDER BY source_key;",
    ],
    { encoding: "utf8" },
  );
  const parsed = JSON.parse(out) as Array<{ results: LoadedRelease[] }>;
  const rows = parsed[0]?.results ?? [];
  if (rows.length === 0) throw new Error("data_releases is empty in production D1");
  return rows;
}

function graceDaysFromArgs(argv: string[]): number {
  const i = argv.indexOf("--grace-days");
  if (i === -1) return 3;
  const value = Number(argv[i + 1]);
  if (!Number.isInteger(value) || value < 0) throw new Error("--grace-days needs a whole number of days");
  return value;
}

export async function main(argv = process.argv.slice(2)): Promise<number> {
  const graceDays = graceDaysFromArgs(argv);
  const loaded = readLoadedReleases();

  const latest: LatestRelease[] = [];
  for (const row of loaded) {
    const datasetId = datasetIdFromSourceUrl(row.source_url);
    if (!datasetId) throw new Error(`Cannot tell the CMS dataset for ${row.source_key} from ${row.source_url}`);
    const metadata = await fetchCmsDatasetMetadata(datasetId);
    latest.push({ sourceKey: row.source_key, released: metadata.released });
  }

  const report = compareCmsFreshness(loaded, latest, new Date(), graceDays);
  console.log(formatFreshnessReport(report));
  return report.stale.length === 0 ? 0 : 1;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  main().then(
    (code) => process.exit(code),
    (err) => {
      console.error(err);
      process.exit(2);
    },
  );
}
