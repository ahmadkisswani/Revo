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

/**
 * Up to `count` landscape JPEG photos for a search, as { bytes, credit }. `titleMust` keeps
 * only files whose name contains every word in it, so a search never returns a lake or a plane.
 */
export async function commonsPhotos(search, count = 1, titleMust = []) {
  const params = new URLSearchParams({
    action: "query",
    format: "json",
    generator: "search",
    gsrnamespace: "6",
    gsrsearch: `${search} filetype:bitmap`,
    iilimit: "1",
    gsrlimit: "40",
    prop: "imageinfo",
    iiprop: "url|size|mime|extmetadata",
    iiurlwidth: "1600",
  });
  // The search sometimes answers empty under load, so it is retried a few times.
  let pages = [];
  for (let attempt = 0; attempt < 4 && pages.length === 0; attempt++) {
    if (attempt > 0) await new Promise((resolve) => setTimeout(resolve, 3_000 * attempt));
    const response = await fetch(`${API}?${params}`, { headers: HEADERS });
    if (!response.ok) throw new Error(`Commons search failed: ${response.status}`);
    pages = Object.values((await response.json()).query?.pages ?? {}).sort((a, b) => a.index - b.index);
  }

  const photos = [];
  const skipped = { title: 0, format: 0, license: 0, noInfo: 0 };
  for (const page of pages) {
    const name = page.title.toLowerCase();
    if (!titleMust.every((word) => name.includes(word.toLowerCase()))) {
      skipped.title++;
      continue;
    }
    const info = page.imageinfo?.[0];
    if (!info) {
      skipped.noInfo++;
      continue;
    }
    const meta = info?.extmetadata ?? {};
    const license = meta.LicenseShortName?.value ?? "";
    if (info.mime !== "image/jpeg" || info.width < 1000 || info.width < info.height * 1.15) {
      skipped.format++;
      continue;
    }
    if (!ALLOWED.test(license)) {
      skipped.license++;
      continue;
    }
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
  if (process.env.REVO_SEED_DRY === "1") {
    console.log(`  "${search}": ${pages.length} results, skipped ${JSON.stringify(skipped)}`);
  }
  return photos;
}
