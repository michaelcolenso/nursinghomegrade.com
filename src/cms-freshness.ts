import { normalizeCmsDate } from "./cms-dataset-metadata";

/**
 * The production data refresh is a manual workflow, so nothing notices when
 * CMS publishes a new release and the site quietly falls behind (it sat on the
 * 2026-10-08 release until December). This compares what production D1 says it
 * loaded with what CMS says is current, so a scheduled job can fail loudly.
 */

export interface LoadedRelease {
  source_key: string;
  cms_release_date: string | null;
  source_url: string | null;
}

export interface LatestRelease {
  sourceKey: string;
  released: string;
}

export interface FreshnessFinding {
  sourceKey: string;
  loaded: string | null;
  latest: string;
  daysSinceLatest: number;
}

export interface FreshnessReport {
  stale: FreshnessFinding[];
  current: string[];
}

/** Dataset ids come from the stored landing-page URL, so new sources need no list here. */
export function datasetIdFromSourceUrl(sourceUrl: string | null): string | null {
  if (!sourceUrl) return null;
  const match = /\/provider-data\/dataset\/([a-z0-9]{4}-[a-z0-9]{4})\/?$/i.exec(sourceUrl.trim());
  return match ? match[1]!.toLowerCase() : null;
}

function daysBetween(fromIsoDate: string, to: Date): number {
  const from = Date.parse(`${fromIsoDate}T00:00:00Z`);
  const today = Date.UTC(to.getUTCFullYear(), to.getUTCMonth(), to.getUTCDate());
  return Math.floor((today - from) / 86_400_000);
}

/**
 * A source is stale when CMS has released something newer than what was loaded
 * (or nothing valid was recorded) and that release is older than the grace
 * period. The grace period keeps release day itself from paging anyone.
 */
export function compareCmsFreshness(
  loaded: LoadedRelease[],
  latest: LatestRelease[],
  now: Date,
  graceDays = 3,
): FreshnessReport {
  if (latest.length === 0) throw new Error("No CMS release metadata to compare against");
  const loadedByKey = new Map(loaded.map((row) => [row.source_key, normalizeCmsDate(row.cms_release_date)]));
  const stale: FreshnessFinding[] = [];
  const current: string[] = [];

  for (const { sourceKey, released } of latest) {
    const latestDate = normalizeCmsDate(released);
    if (!latestDate) throw new Error(`CMS release date for ${sourceKey} is invalid: ${released}`);
    const loadedDate = loadedByKey.get(sourceKey) ?? null;
    const behind = loadedDate === null || latestDate > loadedDate;
    const daysSinceLatest = daysBetween(latestDate, now);
    if (behind && daysSinceLatest > graceDays) {
      stale.push({ sourceKey, loaded: loadedDate, latest: latestDate, daysSinceLatest });
    } else {
      current.push(sourceKey);
    }
  }

  return { stale, current };
}

export function formatFreshnessReport(report: FreshnessReport): string {
  if (report.stale.length === 0) {
    return `CMS data is current for ${report.current.length} source(s).`;
  }
  const lines = report.stale.map(
    (s) => `- ${s.sourceKey}: loaded ${s.loaded ?? "nothing"}, CMS released ${s.latest} (${s.daysSinceLatest} days ago)`,
  );
  return [
    `Production is behind CMS on ${report.stale.length} source(s):`,
    ...lines,
    "Run the \"Production data refresh\" workflow to load the new release.",
  ].join("\n");
}
