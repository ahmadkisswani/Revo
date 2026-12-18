/** The widths the server makes smaller copies at (must match PHOTO_WIDTHS in the API). */
const WIDTHS = [320, 640, 960, 1600] as const;

/** Only Revo's own photo URLs have smaller copies; previews of picked files (blob:) do not. */
const resizable = (url: string) => url.startsWith("/api/v1/photos/");

/**
 * `srcSet` and `sizes` for a Revo photo, so a phone downloads a 320–640 px copy instead of the
 * full photo. `sizes` says how wide the photo is shown, so the browser can pick.
 */
export function photoSources(url: string, sizes: string) {
  if (!resizable(url)) return { src: url };
  return {
    src: `${url}?w=640`,
    srcSet: WIDTHS.map((width) => `${url}?w=${width} ${width}w`).join(", "),
    sizes,
  };
}

/** How wide photos are shown, per layout (see the CSS breakpoints). */
export const SIZES = {
  /** Full-width gallery: the screen on phones, the content column on computers. */
  gallery: "(min-width: 840px) 640px, 100vw",
  /** Cards in a grid: 2 columns on phones, 3 then 4 on wider screens. */
  card: "(min-width: 1180px) 260px, (min-width: 720px) 33vw, 50vw",
  /** Small squares (photo picker, owner's thumbnails). */
  thumb: "96px",
} as const;
