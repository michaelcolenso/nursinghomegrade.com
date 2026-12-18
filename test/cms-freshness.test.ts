import { describe, expect, it } from "vitest";
import {
  compareCmsFreshness,
  datasetIdFromSourceUrl,
  formatFreshnessReport,
} from "../src/cms-freshness";

const loaded = [
  { source_key: "provider_info", cms_release_date: "2026-10-08", source_url: "https://data.cms.gov/provider-data/dataset/4pq5-n9py" },
  { source_key: "penalties", cms_release_date: "2026-10-08", source_url: "https://data.cms.gov/provider-data/dataset/g6vv-u9sr" },
];

describe("CMS freshness check", () => {
  it("flags the December 2026 stall: CMS released Dec 2, production still on Oct 8", () => {
    const report = compareCmsFreshness(
      loaded,
      [
        { sourceKey: "provider_info", released: "2026-12-02" },
        { sourceKey: "penalties", released: "2026-12-02" },
      ],
      new Date("2026-12-07T15:00:00Z"),
    );
    expect(report.stale.map((s) => s.sourceKey)).toEqual(["provider_info", "penalties"]);
    expect(report.stale[0]).toMatchObject({ loaded: "2026-10-08", latest: "2026-12-02", daysSinceLatest: 5 });
    expect(formatFreshnessReport(report)).toContain("Production data refresh");
  });

  it("passes when production holds the current release", () => {
    const report = compareCmsFreshness(
      loaded,
      [{ sourceKey: "provider_info", released: "2026-10-08" }],
      new Date("2026-12-07T00:00:00Z"),
    );
    expect(report.stale).toEqual([]);
    expect(formatFreshnessReport(report)).toBe("CMS data is current for 1 source(s).");
  });

  it("does not fail within the grace period after a release", () => {
    const latest = [{ sourceKey: "provider_info", released: "2026-12-02" }];
    expect(compareCmsFreshness(loaded, latest, new Date("2026-12-05T23:00:00Z")).stale).toEqual([]);
    expect(compareCmsFreshness(loaded, latest, new Date("2026-12-06T00:00:00Z")).stale).toHaveLength(1);
    expect(compareCmsFreshness(loaded, latest, new Date("2026-12-03T00:00:00Z"), 0).stale).toHaveLength(1);
  });

  it("treats a missing or invalid loaded date as stale rather than current", () => {
    const report = compareCmsFreshness(
      [{ source_key: "provider_info", cms_release_date: null, source_url: null }],
      [
        { sourceKey: "provider_info", released: "2026-12-02" },
        { sourceKey: "ownership", released: "2026-12-02" },
      ],
      new Date("2026-12-10T00:00:00Z"),
    );
    expect(report.stale.map((s) => [s.sourceKey, s.loaded])).toEqual([
      ["provider_info", null],
      ["ownership", null],
    ]);
  });

  it("refuses to pass silently on bad CMS metadata", () => {
    expect(() => compareCmsFreshness(loaded, [], new Date())).toThrow();
    expect(() =>
      compareCmsFreshness(loaded, [{ sourceKey: "provider_info", released: "soon" }], new Date()),
    ).toThrow(/invalid/);
  });

  it("reads dataset ids from stored CMS landing-page URLs", () => {
    expect(datasetIdFromSourceUrl("https://data.cms.gov/provider-data/dataset/4pq5-n9py")).toBe("4pq5-n9py");
    expect(datasetIdFromSourceUrl("https://data.cms.gov/provider-data/dataset/IJH5-NB2V/")).toBe("ijh5-nb2v");
    expect(datasetIdFromSourceUrl("https://example.com/other")).toBeNull();
    expect(datasetIdFromSourceUrl(null)).toBeNull();
  });
});
