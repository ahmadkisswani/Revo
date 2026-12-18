/**
 * Real, freely licensed photos for the demo data, from Wikimedia Commons. The files are picked
 * by hand (so every photo shows the right car or part) and fetched at seed time. Only files whose
 * licence allows reuse are used, and each comes back with its author and licence for the credit.
 */
const API = "https://commons.wikimedia.org/w/api.php";
const ALLOWED = /^(CC0|Public domain|PD|CC BY(-SA)? [0-9.]+)/i;
const HEADERS = { "User-Agent": "RevoDemoSeed/1.0 (https://github.com/ahmadkisswani/Revo)" };

const plain = (html = "") =>
  html
    .replace(/<[^>]*>/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);

/** The named Commons files as { bytes, type, credit, title }, resized to 1600 px wide. */
export async function commonsFiles(titles) {
  const params = new URLSearchParams({
    action: "query",
    format: "json",
    titles: titles.join("|"),
    prop: "imageinfo",
    iiprop: "url|mime|extmetadata",
    iiurlwidth: "1600",
  });
  const response = await fetch(`${API}?${params}`, { headers: HEADERS });
  if (!response.ok) throw new Error(`Commons lookup failed: ${response.status}`);
  const pages = Object.values((await response.json()).query?.pages ?? {});

  const photos = [];
  for (const title of titles) {
    const page = pages.find((p) => p.title === title.replace(/_/g, " "));
    const info = page?.imageinfo?.[0];
    const license = info?.extmetadata?.LicenseShortName?.value ?? "";
    if (!info || info.mime !== "image/jpeg" || !ALLOWED.test(license)) {
      console.log(`  skipped ${title}: ${info ? `${info.mime}, ${license}` : "not found"}`);
      continue;
    }
    const image = await fetch(info.thumburl ?? info.url, { headers: HEADERS });
    if (!image.ok) continue;
    photos.push({
      bytes: new Uint8Array(await image.arrayBuffer()),
      type: "image/jpeg",
      credit: `${plain(info.extmetadata.Artist?.value) || "Unknown author"}, ${license}, via Wikimedia Commons`,
      title,
    });
  }
  return photos;
}
