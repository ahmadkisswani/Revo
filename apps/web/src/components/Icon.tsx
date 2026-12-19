/** Hand-drawn stroke icons, drawn for Revo (no icon kit). */
const PATHS = {
  home: "M4 11.5 12 5l8 6.5V20h-5.5v-5h-5v5H4z",
  post: "M12 5v14M5 12h14",
  alerts: "M6.5 16V11a5.5 5.5 0 0 1 11 0v5l1.5 2h-14zM10 20.5a2.2 2.2 0 0 0 4 0",
  me: "M12 12.5a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20.5c1.2-3.6 4-5.5 7.5-5.5s6.3 1.9 7.5 5.5",
  market: "M4 10.5 5.5 5h13l1.5 5.5M4 10.5h16M4 10.5V19h16v-8.5M9.5 19v-5h5v5",
  inbox: "M4.5 5.5h15v10h-9l-4.5 3.5v-3.5h-1.5z",
  phone: "M7 4h3l1.5 4-2 1.5a10 10 0 0 0 5 5l1.5-2 4 1.5v3a2 2 0 0 1-2 2A15 15 0 0 1 5 6a2 2 0 0 1 2-2z",
  chat: "M12 4.5a7.5 7.5 0 0 0-6.5 11.2L4.5 19.5l3.9-1a7.5 7.5 0 1 0 3.6-14z",
  part: "M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7zM12 3.5v2.5M12 18v2.5M3.5 12H6M18 12h2.5M6 6l1.8 1.8M16.2 16.2 18 18M6 18l1.8-1.8M16.2 7.8 18 6",
  key: "M15 3.5a5.5 5.5 0 1 1-4.6 8.5L3.5 19v2h3v-2h2v-2h2l1.9-1.9A5.5 5.5 0 0 1 15 3.5zM16.5 7.5h.01",
  heart: "M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z",
  comment: "M4.5 5.5h15v10h-8l-4 3.5v-3.5h-3z",
  plus: "M12 5v14M5 12h14",
  settings:
    "M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM19.4 13.5l1.6 1.2-2 3.4-1.9-.7a7.5 7.5 0 0 1-2 1.2L14.8 21h-4l-.3-2.4a7.5 7.5 0 0 1-2-1.2l-1.9.7-2-3.4 1.6-1.2a7.6 7.6 0 0 1 0-2.4L4.6 9.9l2-3.4 1.9.7a7.5 7.5 0 0 1 2-1.2L10.8 3h4l.3 2.4a7.5 7.5 0 0 1 2 1.2l1.9-.7 2 3.4-1.6 1.2a7.6 7.6 0 0 1 0 2.4z",
  globe:
    "M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17zM3.5 12h17M12 3.5c2.3 2.3 3.5 5.2 3.5 8.5s-1.2 6.2-3.5 8.5c-2.3-2.3-3.5-5.2-3.5-8.5s1.2-6.2 3.5-8.5z",
  logout: "M14 4.5H6.5v15H14M10 12h10M16.5 8.5 20 12l-3.5 3.5",
  edit: "M4.5 19.5h4l10-10-4-4-10 10zM13 7l4 4",
  search: "M10.5 4.5a6 6 0 1 0 0 12 6 6 0 0 0 0-12zM15 15l5 5",
  garage: "M3.5 10 12 4.5l8.5 5.5V19.5h-17zM7.5 19.5v-6h9v6M7.5 16.5h9",
  car: "M3.5 15.5v-3l2-5h13l2 5v3zM3.5 15.5V18h3v-2.5M17.5 15.5V18h3v-2.5M7 12.5h.5M16.5 12.5h.5",
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 24 }: { name: IconName; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
