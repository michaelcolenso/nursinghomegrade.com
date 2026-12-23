import { describe, expect, it } from "vitest";
import {
  CMS_USER_AGENT,
  buildDataReleaseUpsert,
  cmsRequestInit,
  fetchCmsDatasetMetadata,
  normalizeCmsDate,
  parseCmsDatasetMetadata,
} from "../src/cms-dataset-metadata";

describe("CMS dataset metadata", () => {
  it("keeps modified, public release and next-update dates separate", () => {
    const metadata = parseCmsDatasetMetadata(
      {
        identifier: "4pq5-n9py",
        title: "Provider Information",
        modified: "2026-08-01",
        released: "2026-08-26",
        nextUpdateDate: "2026-09-30",
      },
      "4pq5-n9py",
    );

    expect(metadata.modified).toBe("2026-08-01");
    expect(metadata.released).toBe("2026-08-26");
    expect(metadata.nextUpdateDate).toBe("2026-09-30");
    expect(metadata.sourceUrl).toBe("https://data.cms.gov/provider-data/dataset/4pq5-n9py");
  });

  it("normalizes full timestamps without changing the calendar date", () => {
    expect(normalizeCmsDate("2026-08-26T23:15:00Z")).toBe("2026-08-26");
  });

  it("fails closed when CMS does not supply a real modified or release date", () => {
    expect(() =>
      parseCmsDatasetMetadata({ identifier: "4pq5-n9py", title: "Provider Information" }, "4pq5-n9py"),
    ).toThrow(/modified date/);
  });

  it("builds an upsert that preserves all three freshness concepts", () => {
    const metadata = parseCmsDatasetMetadata(
      {
        identifier: "4pq5-n9py",
        title: "Provider Information",
        modified: "2026-08-01",
        released: "2026-08-26",
        nextUpdateDate: "2026-09-30",
      },
      "4pq5-n9py",
    );
    const sql = buildDataReleaseUpsert(
      [{ sourceKey: "provider_info", label: "Provider Information", metadata }],
      "2026-09-04T20:30:00.000Z",
    );

    expect(sql).toContain("cms_modified_date");
    expect(sql).toContain("cms_release_date");
    expect(sql).toContain("next_update_date");
    expect(sql).toContain("ingested_at");
    expect(sql).toContain("'2026-08-01'");
    expect(sql).toContain("'2026-08-26'");
    expect(sql).toContain("'2026-09-04T20:30:00.000Z'");
  });

  it("sends an explicit User-Agent to CMS, because data.cms.gov refuses Node's default", async () => {
    const seen: RequestInit[] = [];
    const fakeFetch = async (_input: string | URL | Request, init?: RequestInit) => {
      seen.push(init ?? {});
      return new Response(
        JSON.stringify({ identifier: "g6vv-u9sr", title: "Penalties", modified: "2026-11-01", released: "2026-12-02" }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    };

    const metadata = await fetchCmsDatasetMetadata("g6vv-u9sr", fakeFetch);

    expect(metadata.released).toBe("2026-12-02");
    expect(seen).toHaveLength(1);
    const headers = new Headers(seen[0].headers);
    expect(headers.get("Accept")).toBe("application/json");
    expect(headers.get("User-Agent")).toBe(CMS_USER_AGENT);
    expect(headers.get("User-Agent")).not.toMatch(/^node/i);
  });

  it("lets CMS_USER_AGENT override the default and ignores a blank override", () => {
    expect(new Headers(cmsRequestInit({ CMS_USER_AGENT: "custom-agent/2.0" }).headers).get("User-Agent")).toBe(
      "custom-agent/2.0",
    );
    expect(new Headers(cmsRequestInit({ CMS_USER_AGENT: "  " }).headers).get("User-Agent")).toBe(CMS_USER_AGENT);
    expect(new Headers(cmsRequestInit({}).headers).get("User-Agent")).toBe(CMS_USER_AGENT);
  });

  it("still reports a CMS refusal as an error", async () => {
    const refused = async () => new Response("Access Denied", { status: 403 });
    await expect(fetchCmsDatasetMetadata("g6vv-u9sr", refused)).rejects.toThrow(/403 for dataset g6vv-u9sr/);
  });
});
