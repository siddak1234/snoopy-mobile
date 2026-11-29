/**
 * Nocturne design-system tokens, translated 1:1 from the Claude Design project
 * "Autom8x.ai iOS App Design":
 * - dark values: _ds/nocturne-…/styles.css `:root`
 * - light values: Screen.dc.html `.thm-light` overrides (unlisted steps
 *   intentionally inherit the dark ramp value, matching the CSS cascade)
 * - status colors: Screen.dc.html screen logic (ok/warn/err + pill triples)
 * - type sizes: NOT the design's — the app's own scale, `typeScale` below, since
 *   the owner's decision 11 (2026-10-02, 24.12)
 *
 * Adherence rule (from _ds/_adherence.oxlintrc.json): no raw hex colors and no
 * ad-hoc font families outside this file — screens and components must consume
 * these tokens. Since 24.12 no font size either: `audit:type` fails one written
 * outside this file.
 */
import type { TextStyle, ViewStyle } from 'react-native';

import { BLOCK_SPACING } from '@/lib/generated/platform-contracts/block-rules';

/** CSS color-mix(in srgb, <hex> N%, transparent) equivalent. */
export function withAlpha(hex: string, alpha: number): string {
  const h = hex.replace('#', '');
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}

/**
 * How far down an icon of `size` sits to centre on the first line of words
 * `lineHeight` tall (round 24 P7): the type's geometry, not a spacing.
 */
export function centredOn(lineHeight: number, size: number): number {
  return (lineHeight - size) / 2;
}

/** CSS letter-spacing in em → RN points (em × font size). */
export function em(track: number, fontSize: number): number {
  return track * fontSize;
}

type Ramp = {
  100: string; 200: string; 300: string; 400: string; 500: string;
  600: string; 700: string; 800: string; 900: string;
};

export type NocturnePalette = {
  scheme: 'dark' | 'light';
  bg: string;
  surface: string;
  text: string;
  accent: string;
  divider: string;
  neutral: Ramp;
  accentRamp: Ramp;
  /** Brand mark tint, in BOTH palettes: the PNG's own white on dark, the
   *  design's invert(.87) on light: #212121, 13% of the PNG's pure white
   *  (~~#383838~~, which the design never gave). Never none: iOS makes an image
   *  tintable only when it loads with a tint (React Native 0.86's
   *  RCTImageComponentView), so a mark that loaded untinted on dark stayed white
   *  after a switch to light (the owner's build 24 item 2). */
  brandTint: string;
  /**
   * An action that removes or ends something and cannot be undone with a tap —
   * Delete account, Delete or Leave team, Cancel run, Archive flow, Unlink, Sign
   * out — on its page and in the button that confirms it (the owner's build 12
   * item 5). Dark is the design's red, `status.err`; the design gives light no
   * red of its own, and #f87171 on a white card is 2.77:1, so light takes the
   * website's light `--error-text` (snoopy app/globals.css), 4.83:1 on a card.
   */
  danger: string;
};

const darkNeutral: Ramp = {
  100: '#f3f5fe', 200: '#e4e7f5', 300: '#cfd3e5', 400: '#b2b6ca', 500: '#9397ab',
  600: '#75798c', 700: '#595d6c', 800: '#3f424d', 900: '#292b31',
};

const darkAccent: Ramp = {
  100: '#f5f4ff', 200: '#e7e5fe', 300: '#d2cefd', 400: '#b5abfc', 500: '#968ae0',
  600: '#796cbf', 700: '#5d5294', 800: '#423a6a', 900: '#2b2741',
};

export const nocturneDark: NocturnePalette = {
  scheme: 'dark',
  bg: '#161826',
  surface: '#232532',
  text: '#e9e9ed',
  accent: '#9184d9',
  divider: withAlpha('#e9e9ed', 0.16),
  neutral: darkNeutral,
  accentRamp: darkAccent,
  brandTint: '#ffffff',
  // status.err, the design's own red.
  danger: '#f87171',
};

export const nocturneLight: NocturnePalette = {
  scheme: 'light',
  bg: '#f5f5f8',
  surface: '#ffffff',
  text: '#20222f',
  accent: '#6a5cc4',
  divider: '#dcdde6',
  neutral: {
    ...darkNeutral,
    300: '#535770', 400: '#666a82', 500: '#7c8095', 600: '#5d617a',
    700: '#c9cbdb', 800: '#dfe0ea', 900: '#ebecf2',
  },
  accentRamp: {
    ...darkAccent,
    200: '#453a91', 300: '#5548ab', 400: '#5d50b5',
    700: '#c3bcec', 800: '#dcd8f4', 900: '#e9e6f8',
  },
  brandTint: '#212121',
  danger: '#dc2626',
};

/** Run/status colors from the design's screen logic. */
export const status = {
  ok: '#34d399',
  okBg: 'rgba(52,211,153,0.1)',
  okBorder: 'rgba(52,211,153,0.35)',
  /** "All caught up" banner (design apprAllDone). */
  okBannerBg: 'rgba(52,211,153,0.07)',
  okBannerBorder: 'rgba(52,211,153,0.3)',
  warnText: '#fbbf24',
  warnBg: 'rgba(245,158,11,0.1)',
  warnBorder: 'rgba(245,158,11,0.35)',
  warnCalloutBg: 'rgba(245,158,11,0.08)',
  warnCalloutBorder: 'rgba(245,158,11,0.25)',
  err: '#f87171',
  errBg: 'rgba(248,113,113,0.1)',
  errBorder: 'rgba(248,113,113,0.35)',
  errCalloutBg: 'rgba(248,113,113,0.08)',
  errCalloutBorder: 'rgba(248,113,113,0.3)',
  /** Dialog backdrop (design: rgba(12,13,22,.62) + blur). */
  overlay: 'rgba(12,13,22,0.62)',
  /**
   * Toggle knob + its drop shadow (the design's only pure white + black).
   *
   * The design writes the shadow as a single `rgba(0,0,0,.3)`. React Native
   * cannot consume that form: `shadowOpacity` is iOS-only, and Android tints its
   * elevation shadow with the colour's own alpha, so a combined value dims the
   * Android shadow. The one design value is therefore carried as a colour and an
   * alpha, which recombine to exactly `rgba(0,0,0,.3)` on iOS.
   */
  knob: '#ffffff',
  knobShadowColor: '#000000',
  knobShadowOpacity: 0.3,
} as const;

/**
 * Vendors' own colours, drawn only inside their marks, never as the app's
 * (Round 22, backend ADR-0055; the face's one home is
 * `snoopy-backend/providers/README.md`, "The face"; each vendor's rules are its
 * `providers/ehr/<vendor>.md` section 9).
 */
export const vendorMarkColor = {
  /** The one fill of Epic's "Epic Logo.svg" (the open.epic press kit), unaltered (`components/epic-logo.tsx`). */
  epicRed: '#d31e47',
  /**
   * White behind athenahealth's brand symbol where the card is not white — the
   * dark palette's: "The brand symbol should only ever be used on white, cream
   * or hero purple backgrounds." No reversed symbol is published. The
   * session's choice of the three: white, athenahealth's own first example.
   */
  athenahealthBacking: '#ffffff',
} as const;

/** Inter, loaded via @expo-google-fonts/inter (design: --font-heading/body,
 *  heading weight 500 — hierarchy is size and space, never bolder). */
export const fonts = {
  regular: 'Inter_400Regular',
  medium: 'Inter_500Medium',
  semibold: 'Inter_600SemiBold',
} as const;

/**
 * The app's type scale: every font size in `app/` and `components/` is one of
 * these steps, each with the line height a paragraph at that size takes.
 *
 * The design wrote text at 10–16 pt and titles at 18–34, and the app carried
 * them over 1:1 until the owner's build 9 ("Why is everything so small"):
 * decision 11 of 2026-10-02 is bigger type across the whole app — easy to read
 * (24.12). Each step is about 2 pt over the design sizes it replaces for text
 * and 3 for titles; the comment on a step names them. Text leads at about 1.45
 * (the design's paragraphs use 1.45–1.55) and titles at about 1.25, never under
 * Inter's own line box of 1.21 em. `audit:type` fails a size written anywhere
 * else, so tuning the type is this table.
 */
export const typeScale = {
  /** The design's 10–10.5. */
  micro: { fontSize: 12, lineHeight: 17 },
  /** 11–11.5. */
  caption: { fontSize: 13, lineHeight: 19 },
  /** 12–12.5. */
  small: { fontSize: 14, lineHeight: 20 },
  /** 13–13.5. */
  body: { fontSize: 15, lineHeight: 22 },
  /** 14–14.5. */
  label: { fontSize: 16, lineHeight: 23 },
  /** 15–16. */
  lead: { fontSize: 17, lineHeight: 25 },
  /** 18–20. */
  title: { fontSize: 21, lineHeight: 26 },
  /** 21–22. */
  heading: { fontSize: 24, lineHeight: 30 },
  /** 24–26. */
  display: { fontSize: 29, lineHeight: 36 },
  /** 34. */
  hero: { fontSize: 37, lineHeight: 46 },
} as const;

/**
 * How far text follows the phone's text size (round 24 P3; the owner's build 23
 * F14: "based on the users phone size and font size from their native ios
 * system"). Every `Text` and `TextInput` (`components/text.tsx`) follows iOS's
 * size up to `content` × the scale's size (2.0, iOS AX2: 15 pt body prints at
 * 30 pt); text in a fixed bar — the tab labels, pills, badges, a title row's
 * title — up to `chrome` (1.35, xxxLarge), as Apple's own tab bar stops. Session's
 * choice S4: beyond AX2 a 375-pt phone holds ~12 characters a line.
 */
export const fontScaleLimit = { content: 2, chrome: 1.35 } as const;

/**
 * The first of iOS's accessibility text sizes: Accessibility Medium, ×1.786 in
 * React Native's `RCTAccessibilityManager` (xxxLarge, the largest standard
 * size, is ×1.353). From here what sits side by side stacks
 * (`useAccessibilityTextSize`), as Apple's guidance has it, so no word breaks
 * inside itself (round 24's simulator audit; the owner's build 23 F14).
 */
export const ACCESSIBILITY_TEXT_SCALE = 1.786;

/**
 * Icon sizes (the Invoice Processing update, 2026-10-14; the owner's build 19
 * item 8: "Small icons"): 24 for anything that labels a row, a field, a vendor,
 * a step group or a detail, 20 inside a button. A screen takes its glyph size
 * from here, never a number of its own.
 */
export const iconSize = { row: 24, button: 20 } as const;

/** DS radius scale + the specific radii the screens are drawn with. */
export const radius = {
  sm: 4,
  md: 8,
  lg: 14,
  input: 12,
  tile: 11,
  card: 14,
  seg: 9,
  faceid: 26,
  hero: 32,
  pill: 999,
} as const;

/**
 * The spacing table (backend `BLOCK_SPACING`, ADR-0048 amendment 1 point 14;
 * the owner's Q8, 2026-10-26), in points: the platform publishes the names and
 * numbers, the generator copies them, and every padding, margin and gap a
 * screen draws is one of them (`audit:spacing`). `edge` the page's sides;
 * `group` between groups — block to block, a header to its first block, the
 * last block to a footer button; `title` a title to what it heads; `inner`
 * between things inside one card or one row; `rowY`/`rowX` a row's padding,
 * at least `rowMinHeight` tall; `card` inside a card; `bottom` below the last
 * thing on a page. `edgeWide` and `cardWide` are the website's wide screen.
 */
export const space = BLOCK_SPACING;

/**
 * Below the table's smallest step (`space.inner`, 8): the inside of one
 * control only — a chip's own padding, an icon beside its word, a line that
 * hangs under the line above it. Never between rows, cards or groups: those
 * are the table's (`audit:spacing` passes these names only in the files and
 * the number of times its `INSET` list holds; `__tests__/audit-gates.test.js`
 * holds each under `space.inner`). The app's alone: the website has no step
 * below 8.
 */
export const inset = { hair: 1, xxs: 2, xs: 4, sm: 6 } as const;

/** Recurring screen-layout metrics measured from Screen.dc.html. The design
 *  canvas is 402×874 (iPhone 16 Pro pt grid) and bakes a ~59pt status area
 *  into its fixed top paddings; live screens use safe-area insets instead:
 *  paddingTop = insets.top + (designTop − 59). The spacing among them reads
 *  from the table since Round 21 (the owner's Q8): ~~screenX 20, authX 24,
 *  welcomeX 28, cardPad 15, rowPadV 13, rowPadH 14~~. */
export const layout = {
  screenX: space.edge,
  authX: space.edge,
  welcomeX: space.edge,
  cardPad: space.card,
  /** Every row, the Settings index's too (~~`rowPadVRoomy` 17, then 18~~ until
   *  Round 21's review: Q8's row is 12/16 everywhere; a roomier Settings row is
   *  the owner's question, not a default). */
  rowPadV: space.rowY,
  rowPadH: space.rowX,
  statusArea: 59,
  designTop: { app: 74, auth: 78, onboarding: 82, welcome: 120 },
} as const;

export type Elevation = { sm: ViewStyle; md: ViewStyle };

/** --shadow-sm/md. On dark these are a hairline ring (+ ambient darkness for
 *  md); on light (.thm-light) they are soft ink shadows. */
export function elevation(p: NocturnePalette): Elevation {
  if (p.scheme === 'dark') {
    return {
      sm: { borderWidth: 1, borderColor: p.neutral[800] },
      md: {
        borderWidth: 1,
        borderColor: p.neutral[700],
        shadowColor: '#000000',
        shadowOpacity: 0.55,
        shadowRadius: 9,
        shadowOffset: { width: 0, height: 6 },
        elevation: 8,
      },
    };
  }
  return {
    sm: {
      shadowColor: '#1e1e3c',
      shadowOpacity: 0.12,
      shadowRadius: 1.5,
      shadowOffset: { width: 0, height: 1 },
      elevation: 1,
    },
    md: {
      shadowColor: '#1e1e3c',
      shadowOpacity: 0.14,
      shadowRadius: 9,
      shadowOffset: { width: 0, height: 6 },
      elevation: 6,
    },
  };
}

/** Kicker/section-label text style ("AUTOMATION × AI", "RECENT RUNS", …). */
export function kicker(p: NocturnePalette, size: number = typeScale.caption.fontSize, track = 0.14): TextStyle {
  return {
    fontFamily: fonts.regular,
    fontSize: size,
    letterSpacing: em(track, size),
    color: p.neutral[400],
  };
}

/**
 * The tint a Liquid Glass surface takes (`components/glass-surface.tsx`; the
 * owner's build 22 items 5–6): the card colour lightly for a neutral surface,
 * the accent a little for an accent one (New's circle).
 */
export function glassTint(p: NocturnePalette, tone: 'neutral' | 'accent' = 'neutral'): string {
  return tone === 'accent' ? withAlpha(p.accent, 0.22) : withAlpha(p.surface, 0.35);
}

/**
 * How solid a glass surface's backing is (`GlassSurface backing`; round 24 P1,
 * the owner's build 23 F1/F13/F14): opaque — the card colour (a drop-down
 * panel) or the page colour (the status-bar strip) under the surface's content,
 * so a panel reads over a busy page as it does over an empty one, as the
 * website's switcher panel does, while the glass edge stays. ~~94%, the
 * session's choice S3~~ until the round's simulator audit: on iOS 26.1 a busy
 * page still showed through at 3–6%, Home's headline readable under the panel.
 */
export const GLASS_BACKING_ALPHA = 1;
