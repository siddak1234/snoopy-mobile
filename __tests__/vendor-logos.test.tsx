import { render, screen } from '@testing-library/react-native';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import React from 'react';
import { StyleSheet, processColor } from 'react-native';

import { HuggingFaceLogo } from '@/components/blocks/hugging-face-logo';
import { ConnectionMark } from '@/components/connection-row';
import { EPIC_LOGO_PATH, EPIC_LOGO_POINTS, EPIC_LOGO_VIEW_BOX, EpicLogo } from '@/components/epic-logo';
import { nocturneDark, nocturneLight, vendorMarkColor } from '@/constants/theme';
import { BRAND_MARK_NAMES, QUICKBOOKS_SYMBOL, brandMarkFor } from '@/lib/view/brand-logos';
import { iconFor } from '@/lib/view/icon-registry';
import { renderWithProviders } from '@/test/render';

/**
 * The vendors' own marks (Build 21, spec A4; the session's S12): every
 * connection row is the same — a 24 × 24 mark — so QuickBooks is drawn by its
 * round symbol, cropped square from Intuit's preferred logo file the app
 * already bundled, its pixels unchanged, and Google by the design's own glyph.
 * ~~Intuit's "Connect to QuickBooks" button images~~ are gone (the owner,
 * ~04:15Z: "we will list on apples app store not intuits. so we do not need
 * that"): every connection has our own Connect and Disconnect.
 */

const VENDORS = join(__dirname, '..', 'assets', 'vendors');

/**
 * The four EHR vendors' marks (Round 22, backend ADR-0055; the owner's D3 and
 * D4, 2026-11-29: "we have permission, we are just showing the logo and name",
 * "see if there are other official logos allowed if not use that but ensure
 * ui/ux standard"). How each is drawn has one home,
 * `snoopy-backend/providers/README.md`, "The face"; each vendor's rules are its
 * `providers/ehr/<vendor>.md` section 9. Chosen in this order — Epic's red
 * logo; else the vendor's own square mark, the icon its site serves; else its
 * logo — each fetched with curl on 2026-11-29, viewed before it was kept, and
 * bundled byte for byte. The session's choices, each with why.
 */
const EHR_MARK_FILES: Record<string, { source: string; read: string; sha256: string; why: string }> = {
  'epic-logo.svg': {
    source: 'https://fhir.epic.com/Resources/openepic_marketing (the zip\'s "open epic Press Kit/Epic/Epic Logo.svg")',
    read: '2026-11-29',
    sha256: '6fe2bf6f52e7088b13213df058522e53390e8e349c103cc797af2913df27a2f3',
    why: 'Epic publishes no square mark; its rule names this red logo for "a list of EHRs you integrate with, where all logos are the same size". One fill, #d31e47, view box 304.01 x 115.23: no script, no external reference, no event attribute. No reversed version is published, so dark draws it unaltered.',
  },
  'oracle-icon.png': {
    source: 'https://www.oracle.com/asset/web/favicons/favicon-192.png',
    read: '2026-11-29',
    sha256: 'b3ad291d75a80c3514e5b056da003553d9cfee21d136fa310f72a0d69ad029e6',
    why: "Oracle's own square mark, the O: the largest icon oracle.com serves (<link rel=\"icon\" sizes=\"192x192\">; its favicon.ico, the same O, is what oracle.com/health serves). 192 x 192 PNG, transparent, unaltered; no background rule read.",
  },
  'eclinicalworks-icon.png': {
    source: 'https://www.eclinicalworks.com/wp-content/uploads/2024/02/favicon_new.png',
    read: '2026-11-29',
    sha256: '13e563a2b15be7f53dddc25560e9ec449db304381cb162b4b432febf77520ead',
    why: "eClinicalWorks' own square mark, 'eCW' on its navy circle: the icon its home page serves at 32, 192 and as its apple-touch icon. The only size served is 32 x 32. It publishes no colour or background rule.",
  },
  'athenahealth-symbol.png': {
    source: 'https://docs.athenahealth.com/athena.png',
    read: '2026-11-29',
    sha256: '54ab26235a196a0ff0efe35ca1102a136ee97555cb6c847bc1e769ed2c4d0c6f',
    why: "athenahealth's brand symbol, the leaf, which its brand page reserves for \"app icons, favicons\": the clean icon its developer site serves, pixel for pixel the 32 x 32 of brand.athenahealth.com's own favicon.ico. On white, cream or hero purple only, in no holding shape: on the dark palette its 24 x 24 box is white (vendorMarkColor.athenahealthBacking).",
  },
};

/**
 * Every bundled vendor file and its sha256. The logos are Intuit's "QuickBooks
 * Logo" page downloads (the Invoice Processing update, spec §4.1: preferred
 * `…-black-external.png`, reversed `…-white-external.png`), kept as the
 * symbol's source; the symbol is the preferred logo's top-left 536 × 536 —
 * the round symbol's own square, measured: its pixels span columns and rows
 * 0–535 and the wordmark begins at column 610 — cut with nothing recoloured or
 * rescaled (checked pixel for pixel against the source when it was cut,
 * 2026-10-15/16; DESIGN-GAPS "Build 21").
 */
const VENDOR_FILES: Record<string, string> = {
  'quickbooks-logo.png': '67fcdc67a032a068feeecddecb0cd9f4d12020dddb199a3c155837abef3cc2eb',
  'quickbooks-logo-reversed.png': '3837c7d32394cc53f9785d02a307cfa71fa5b602b2be159964e02cdcd735b21e',
  'quickbooks-symbol.png': '616e1f163e195b6267d2ff92735a40db13f83ca04c42af97060b702694ecaf9b',
  // Hugging Face's official monochrome logo (the owner's F3, 2026-11-04), as drawn from
  // https://huggingface.co/datasets/huggingface/brand-assets/resolve/233827f481bf0f0f413795f1f3cd1b131f77e55a/hf-logo-monochrome.svg
  // (its sha256 is the dataset's own LFS oid); components/blocks/hugging-face-logo.tsx's paths are held to it.
  'hf-logo-monochrome.svg': '87ac947dc4f0a9146fcd42aad52b657909bef9860eb284c651a6690e935e0595',
  ...Object.fromEntries(Object.entries(EHR_MARK_FILES).map(([file, { sha256 }]) => [file, sha256])),
};

const sha256 = (file: string) => createHash('sha256').update(readFileSync(join(VENDORS, file))).digest('hex');
/** An SVG file's own paths, in order, as written: `d`, and `fill-rule`/`clip-rule` where it has them. */
const svgPaths = (file: string) =>
  [...readFileSync(join(VENDORS, file), 'utf8').matchAll(/<path\b([^>]*?)\/>/gu)].map(([, attrs]) => {
    const attr = (name: string) => attrs!.match(new RegExp(`(?:^|\\s)${name}="([^"]*)"`, 'u'))?.[1];
    return { d: attr('d'), fillRule: attr('fill-rule'), clipRule: attr('clip-rule') };
  });
const size = (file: string) => {
  const png = readFileSync(join(VENDORS, file));
  return [png.readUInt32BE(16), png.readUInt32BE(20)];
};

describe("the vendors' files (spec A4; guard M2 of the Invoice Processing update)", () => {
  it.each(Object.entries(VENDOR_FILES))('%s is the file recorded, byte for byte', (file, expected) => {
    expect(sha256(file)).toBe(expected);
  });

  it('bundles no vendor file the guard does not hold — no Connect button image', () => {
    expect(readdirSync(VENDORS).sort()).toEqual(Object.keys(VENDOR_FILES).sort());
  });

  it('the symbol is the square the registry records, cut from the file it names', () => {
    expect(QUICKBOOKS_SYMBOL.source).toBe('assets/vendors/quickbooks-logo.png');
    expect(QUICKBOOKS_SYMBOL.sourceSha256).toBe(sha256('quickbooks-logo.png'));
    expect(QUICKBOOKS_SYMBOL.file).toBe('assets/vendors/quickbooks-symbol.png');
    expect(QUICKBOOKS_SYMBOL.crop).toEqual({ left: 0, top: 0, width: 536, height: 536 });
    expect(size('quickbooks-symbol.png')).toEqual([536, 536]);
    expect(size('quickbooks-logo.png')).toEqual([2345, 600]);
  });

  it("Hugging Face's logo is the file's five paths, unchanged and in order, in the colour and at the size it is given (the owner's F3)", async () => {
    await render(<HuggingFaceLogo size={20} color="tomato" />);
    const [svg, ...more] = screen.container.queryAll((node) => node.type === 'RNSVGSvgView');
    expect(more).toEqual([]);
    // viewBox="0 0 1500 1500", as the file's; 20 wide and high.
    expect(svg!.props).toMatchObject({ minX: 0, minY: 0, vbWidth: 1500, vbHeight: 1500, width: 20, height: 20 });
    const file = svgPaths('hf-logo-monochrome.svg');
    expect(file.map((path) => [path.fillRule, path.clipRule])).toEqual([
      ['evenodd', 'evenodd'],
      [undefined, undefined],
      [undefined, undefined],
      [undefined, undefined],
      ['evenodd', 'evenodd'],
    ]);
    // react-native-svg hands its native view 0 for "evenodd" (src/lib/extract/extractFill.ts, extractProps.ts).
    const evenodd = (rule: string | undefined) => (rule === 'evenodd' ? 0 : undefined);
    const drawn = screen.container
      .queryAll((node) => node.type === 'RNSVGPath')
      .map(({ props }) => ({ d: props.d, fillRule: props.fillRule, clipRule: props.clipRule, fill: props.fill }));
    expect(drawn).toEqual(
      file.map((path) => ({
        d: path.d,
        fillRule: evenodd(path.fillRule),
        clipRule: evenodd(path.clipRule),
        fill: { type: 0, payload: processColor('tomato') },
      })),
    );
  });
});

describe("the four EHR vendors' marks (Round 22, backend ADR-0055)", () => {
  it('each file says where it came from, when it was read and why it was chosen', () => {
    for (const [file, { source, read, why }] of Object.entries(EHR_MARK_FILES)) {
      expect([file, source]).toEqual([file, expect.stringMatching(/^https:\/\/[a-z.]+\.com\//u)]);
      expect([file, read]).toEqual([file, '2026-11-29']);
      expect(why.length).toBeGreaterThan(40);
    }
  });

  it("each vendor's own square mark is square, as served — Oracle's 192, eClinicalWorks' and athenahealth's 32", () => {
    expect(size('oracle-icon.png')).toEqual([192, 192]);
    expect(size('eclinicalworks-icon.png')).toEqual([32, 32]);
    expect(size('athenahealth-symbol.png')).toEqual([32, 32]);
  });

  it("Epic's logo is the file's polygon and path, unchanged and in order, in its one red, fitted in the row's square box", async () => {
    const file = readFileSync(join(VENDORS, 'epic-logo.svg'), 'utf8');
    expect(file).not.toMatch(/<script|href=|\son[a-z]+=|url\(/iu);
    expect(file.match(/viewBox="([^"]+)"/u)?.[1]).toBe(EPIC_LOGO_VIEW_BOX);
    expect(file.match(/fill: (#[0-9a-f]{6});/u)?.[1]).toBe(vendorMarkColor.epicRed);
    expect([...file.matchAll(/<(polygon|path)\b/gu)].map(([, tag]) => tag)).toEqual(['polygon', 'path']);
    expect(file.match(/<polygon[^>]* points="([^"]+)"/u)?.[1]).toBe(EPIC_LOGO_POINTS);
    expect(file.match(/<path[^>]* d="([^"]+)"/u)?.[1]).toBe(EPIC_LOGO_PATH);

    await render(<EpicLogo size={24} />);
    const [svg, ...more] = screen.container.queryAll((node) => node.type === 'RNSVGSvgView');
    expect(more).toEqual([]);
    // Fitted, never stretched: the file's view box in a 24 × 24 box, xMidYMid meet (react-native-svg's default).
    expect(svg!.props).toMatchObject({ minX: 0, minY: 0, vbWidth: 304.01, vbHeight: 115.23, width: 24, height: 24, align: 'xMidYMid', meetOrSlice: 0 });
    const drawn = screen.container.queryAll((node) => node.type === 'RNSVGPath').map(({ props }) => props);
    expect(drawn.map((props) => props.fill)).toEqual([
      { type: 0, payload: processColor(vendorMarkColor.epicRed) },
      { type: 0, payload: processColor(vendorMarkColor.epicRed) },
    ]);
    expect(drawn[0]!.d).toBe(`M${EPIC_LOGO_POINTS}z`);
    expect(drawn[1]!.d).toBe(EPIC_LOGO_PATH);
  });

  it.each([
    ['dark', { backgroundColor: '#ffffff' }],
    ['light', {}],
  ] as const)(
    "athenahealth's symbol sits on white: on the %s palette, %j in its 24 × 24 box — the light card is white already — and no other shape",
    async (mode, backing) => {
      expect(nocturneLight.surface).toBe(vendorMarkColor.athenahealthBacking);
      expect(nocturneDark.surface).not.toBe(vendorMarkColor.athenahealthBacking);
      await renderWithProviders(<ConnectionMark icon="AthenahealthLogo" testID="mark" />, undefined, mode);
      expect(StyleSheet.flatten(screen.getByTestId('mark').props.style)).toEqual({
        width: 24,
        height: 24,
        alignItems: 'center',
        justifyContent: 'center',
        ...backing,
      });
      expect(screen.getByLabelText('athenahealth')).toBeTruthy();
    },
  );

  it('every other mark draws on the card as it is, on the dark palette too', async () => {
    await renderWithProviders(<ConnectionMark icon="EClinicalWorksLogo" testID="mark" />, undefined, 'dark');
    expect(StyleSheet.flatten(screen.getByTestId('mark').props.style)).toEqual({ width: 24, height: 24 });
  });
});

describe('the registry (lib/view/brand-logos.ts)', () => {
  it('resolves the names the platform sends — a brand before the icon set — and nothing else', () => {
    // The six of the backend's CONNECTION_MARKS (packages/contracts/src/connection-marks.ts, ADR-0055).
    expect([...BRAND_MARK_NAMES].sort()).toEqual([
      'AthenahealthLogo',
      'EClinicalWorksLogo',
      'EpicLogo',
      'GoogleLogo',
      'OracleHealthLogo',
      'QuickBooksLogo',
    ]);
    expect(brandMarkFor('EpicLogo')).toEqual({ kind: 'vector', vector: 'epic', alt: 'Epic' });
    expect(brandMarkFor('OracleHealthLogo')).toMatchObject({ kind: 'image', alt: 'Oracle Health' });
    expect(brandMarkFor('EClinicalWorksLogo')).toMatchObject({ kind: 'image', alt: 'eClinicalWorks' });
    expect(brandMarkFor('AthenahealthLogo')).toMatchObject({ kind: 'image', alt: 'athenahealth', backing: '#ffffff' });
    // The EHR provider's own icon is never a vendor's mark: its rows are its vendors' (ADR-0055).
    expect(brandMarkFor('FirstAid')).toBeNull();
    expect(brandMarkFor(' QuickBooksLogo ')).toMatchObject({ kind: 'image', alt: 'QuickBooks' });
    expect(brandMarkFor('GoogleLogo')).toEqual({ kind: 'glyph', provider: 'google', alt: 'Google' });
    for (const name of [undefined, null, '', 'PlugsConnected', 'quickbookslogo', 'constructor', 'toString']) {
      expect([name, brandMarkFor(name)]).toEqual([name, null]);
    }
    // Any other name still falls back in the icon set, as before.
    expect(iconFor('QuickBooksLogo')).toBe(iconFor('no-such-icon'));
  });

  it("names no vendor button, label or size — Connect and Disconnect are the app's own", () => {
    const quickbooks = brandMarkFor('QuickBooksLogo')!;
    expect(Object.keys(quickbooks).sort()).toEqual(['alt', 'kind', 'source']);
  });
});
