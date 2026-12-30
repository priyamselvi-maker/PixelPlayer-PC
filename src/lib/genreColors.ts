/** Exact 20-color palette from PixelPlayer ui/theme/GenreColors.kt */
export interface GenreColorPair {
  container: string;
  onContainer: string;
}

const DARK_GENRE_COLORS: GenreColorPair[] = [
  { container: "#004A77", onContainer: "#C2E7FF" },
  { container: "#7D5260", onContainer: "#FFD8E4" },
  { container: "#633B48", onContainer: "#FFD8EC" },
  { container: "#004F58", onContainer: "#88FAFF" },
  { container: "#324F34", onContainer: "#CBEFD0" },
  { container: "#6E4E13", onContainer: "#FFDEAC" },
  { container: "#3F474D", onContainer: "#DEE3EB" },
  { container: "#4A4458", onContainer: "#E8DEF8" },
  { container: "#7D2B2B", onContainer: "#FFB4AB" },
  { container: "#5B6300", onContainer: "#DDF669" },
  { container: "#005047", onContainer: "#8CF4E6" },
  { container: "#4F378B", onContainer: "#EADDFF" },
  { container: "#8B4A62", onContainer: "#FFD9E2" },
  { container: "#725C00", onContainer: "#FFE084" },
  { container: "#00213B", onContainer: "#99CBFF" },
  { container: "#23507D", onContainer: "#D1E4FF" },
  { container: "#93000A", onContainer: "#FFDAD6" },
  { container: "#45464F", onContainer: "#C4C6D0" },
  { container: "#5D3F75", onContainer: "#E8B6FF" },
  { container: "#7A5900", onContainer: "#FFDEA5" },
];

const LIGHT_GENRE_COLORS: GenreColorPair[] = [
  { container: "#D7E3FF", onContainer: "#005AC1" },
  { container: "#FFD8E4", onContainer: "#631835" },
  { container: "#FFD8EC", onContainer: "#631B4B" },
  { container: "#CCE8EA", onContainer: "#004F58" },
  { container: "#CBEFD0", onContainer: "#042106" },
  { container: "#FFDEAC", onContainer: "#281900" },
  { container: "#EFF1F7", onContainer: "#44474F" },
  { container: "#E8DEF8", onContainer: "#1D192B" },
  { container: "#FFB4AB", onContainer: "#690005" },
  { container: "#DDF669", onContainer: "#2F3300" },
  { container: "#8CF4E6", onContainer: "#00201C" },
  { container: "#EADDFF", onContainer: "#21005D" },
  { container: "#FFD9E2", onContainer: "#3B071D" },
  { container: "#FFE084", onContainer: "#231B00" },
  { container: "#99CBFF", onContainer: "#003258" },
  { container: "#D1E4FF", onContainer: "#051C36" },
  { container: "#FFDAD6", onContainer: "#410002" },
  { container: "#E2E2E9", onContainer: "#191C20" },
  { container: "#F2DAFF", onContainer: "#2C004F" },
  { container: "#FFDEA5", onContainer: "#261900" },
];

const UNKNOWN_LIGHT: GenreColorPair = { container: "#E5E5EA", onContainer: "#1B1B20" };
const UNKNOWN_DARK: GenreColorPair = { container: "#3A3B42", onContainer: "#F2F1F6" };

function javaHashCode(str: string): number {
  let h = 0;
  for (let i = 0; i < str.length; i++) {
    h = (Math.imul(31, h) + str.charCodeAt(i)) | 0;
  }
  return Math.abs(h);
}

export function getGenreColors(genre: string, isDark: boolean): GenreColorPair {
  const norm = genre.trim().toLowerCase();
  if (!norm || norm === "unknown" || norm === "unknown genre" || norm === "unknown_genre") {
    return isDark ? UNKNOWN_DARK : UNKNOWN_LIGHT;
  }
  const idx = javaHashCode(norm) % DARK_GENRE_COLORS.length;
  return isDark ? DARK_GENRE_COLORS[idx] : LIGHT_GENRE_COLORS[idx];
}

/** Dynamic GenreVariable typography axis settings based on name density (GenreTypography.kt) */
export function getGenreTypeStyle(genre: string): { fontVariationSettings: string; fontSize: string } {
  const len = genre.trim().length;
  if (len <= 6) {
    return { fontVariationSettings: '"wght" 820, "wdth" 135', fontSize: "28px" };
  }
  if (len <= 11) {
    return { fontVariationSettings: '"wght" 760, "wdth" 112', fontSize: "24px" };
  }
  if (len <= 18) {
    return { fontVariationSettings: '"wght" 700, "wdth" 92', fontSize: "21px" };
  }
  return { fontVariationSettings: '"wght" 660, "wdth" 74', fontSize: "18px" };
}
