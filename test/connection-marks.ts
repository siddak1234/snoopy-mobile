import { screen, within } from '@testing-library/react-native';

/** A connection row a screen draws: Connections' (`connection-row-…`), a vendor choice's (`vendor-…`), the flow page's (`flow-vendor-…`). */
const ROW = /^(?:connection-row|vendor|flow-vendor)-(?!(?:mark|chosen)-|none$|owed$|choice$|read-only$)/u;
/** A vendor's mark, as a row tags it. */
const MARK = /^(?:connection|vendor|flow-vendor)-mark-/u;

/**
 * The face (`snoopy-backend/providers/README.md`, "The face", its one home;
 * Round 22, backend ADR-0055): every connection a screen draws is drawn by its
 * vendor's own mark — an image or vector the registry resolves
 * (`brandMarkFor`), named for the vendor — never the icon set's glyph, which
 * carries no name. Row by row: each `connection-row-…`, `vendor-…` and
 * `flow-vendor-…` row holds exactly one mark tagged `connection-mark-…`,
 * `vendor-mark-…` or `flow-vendor-mark-…`, an image with a name; and the
 * screen draws at least one such row. A row naming None draws no connection
 * (None's own glyph) and is passed over.
 */
export function expectEveryConnectionMarked(): void {
  const rows = screen.queryAllByTestId(ROW);
  expect(rows.length).toBeGreaterThan(0);
  for (const row of rows) {
    const rowID = (row.props as { testID?: string }).testID;
    if (within(row).queryByText('None') !== null) continue;
    const marks = within(row).queryAllByTestId(MARK);
    expect([rowID, marks.length]).toEqual([rowID, 1]);
    const { accessibilityRole, accessibilityLabel } = marks[0]!.props as Record<string, unknown>;
    expect([rowID, accessibilityRole, typeof accessibilityLabel]).toEqual([rowID, 'image', 'string']);
  }
}
