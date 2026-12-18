/**
 * Real, freely licensed photos for the demo data, from Wikimedia Commons.
 * Only photos whose licence allows reuse are taken, and each one comes back with its author
 * and licence so the listing can credit it.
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

/** Up to `count` landscape JPEG photos for a search, as { bytes, credit }. */
export async function commonsPhotos(search, count = 1) {
  const params = new URLSearchParams({
    action: "query",
    format: "json",
    generator: "search",
    gsrnamespace: "6",
    gsrsearch: `${search} filetype:bitmap`,
    gsrlimit: "20",
    prop: "imageinfo",
    iiprop: "url|size|mime|extmetadata",
    iiurlwidth: "1600",
  });
  const response = await fetch(`${API}?${params}`, { headers: HEADERS });
  if (!response.ok) throw new Error(`Commons search failed: ${response.status}`);
  const pages = Object.values((await response.json()).query?.pages ?? {}).sort((a, b) => a.index - b.index);

  const photos = [];
  for (const page of pages) {
    const info = page.imageinfo?.[0];
    const meta = info?.extmetadata ?? {};
    const license = meta.LicenseShortName?.value ?? "";
    if (!info || info.mime !== "image/jpeg" || info.width < 1200 || info.width < info.height * 1.2) continue;
    if (!ALLOWED.test(license)) continue;
    const image = await fetch(info.thumburl ?? info.url, { headers: HEADERS });
    if (!image.ok) continue;
    photos.push({
      bytes: new Uint8Array(await image.arrayBuffer()),
      type: "image/jpeg",
      credit: `${plain(meta.Artist?.value) || "Unknown author"}, ${license}, via Wikimedia Commons`,
      title: page.title,
    });
    if (photos.length === count) break;
  }
  return photos;
}
