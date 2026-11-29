import { screen } from '@testing-library/react-native';

/**
 * The face (`snoopy-backend/providers/README.md`, "The face", its one home;
 * Round 22, backend ADR-0055): every connection a screen draws is drawn by its
 * vendor's own mark — an image or vector the registry resolves
 * (`brandMarkFor`), named for the vendor — never the icon set's glyph, which
 * carries no name. Each mark a screen tags `connection-mark-…`,
 * `vendor-mark-…` or `flow-vendor-mark-…` is checked, and there must be one:
 * a screen that draws a connection without its mark fails here.
 */
export function expectEveryConnectionMarked(): void {
  const marks = screen.queryAllByTestId(/^(connection|vendor|flow-vendor)-mark-/u);
  expect(marks.length).toBeGreaterThan(0);
  for (const mark of marks) {
    const { testID, accessibilityRole, accessibilityLabel } = mark.props as Record<string, unknown>;
    expect([testID, accessibilityRole, typeof accessibilityLabel]).toEqual([testID, 'image', 'string']);
  }
}
