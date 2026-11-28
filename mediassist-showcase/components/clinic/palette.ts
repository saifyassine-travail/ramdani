/**
 * Ligne Claire palette, sampled from the art direction references.
 * Flat tints, one confident ink colour, no gradients in the line work.
 */
export const C = {
  ink: "#14283C", // deep navy outline
  inkSoft: "#2B4257", // secondary line / detail
  teal: "#0D9488",
  tealDeep: "#0B6F6A",
  mint: "#B9EAE2",
  mintPale: "#DCF2EE",
  ivory: "#F8F6F1",
  ivoryWarm: "#F1EBE0",
  paper: "#FFFFFF",
  timber: "#A87952",
  timberLight: "#C79A6E",
  timberPale: "#E0C9AE",
  floor: "#F3EFE8",
  floorShade: "#E6DFD4",
  wall: "#FAF7F2",
  wallShade: "#EFE9DF",
  glass: "#DCEEF0",
  glassDeep: "#BFDFE3",
  leaf: "#3F8F6B",
  leafDark: "#2E6B50",
  leafLight: "#67B189",
  sky: "#CFE6F2",
  skyPale: "#E6F2F8",
  sun: "#FFF3DC",
  shadow: "#D9D2C6",
  scrub: "#7FBFC6",
  scrubDark: "#5FA3AB",
  coat: "#FFFFFF",
  skin: "#E8B48E",
  skinShade: "#D29A72",
  hair: "#3A2A22",
} as const;

/** Standard ink stroke for the illustration. */
export const INK = {
  stroke: C.ink,
  strokeWidth: 2.6,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  fill: "none",
};

/** A lighter interior detail stroke. */
export const INK_THIN = {
  stroke: C.inkSoft,
  strokeWidth: 1.7,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  fill: "none",
};
