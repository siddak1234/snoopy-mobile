import React from 'react';
import Svg, { Path, Polygon } from 'react-native-svg';

import { vendorMarkColor } from '@/constants/theme';

/**
 * Epic's red logo, a connection row's mark for `EpicLogo` (Round 22, backend
 * ADR-0055; how a mark is drawn: `snoopy-backend/providers/README.md`, "The
 * face"). Its polygon and path are those of "Epic Logo.svg" in the open.epic
 * press kit's "Epic" folder, unchanged and in the file's order, in its one fill
 * (`vendorMarkColor.epicRed`) — kept as `assets/vendors/epic-logo.svg`, which
 * `__tests__/vendor-logos.test.tsx` holds these to, with the file's source and
 * sha256. Epic's rule: "The red Epic logo should only be used in a list of EHRs
 * you integrate with, where all logos are the same size." So it is drawn in
 * the row's square mark box, `size` on a side, fitted by the view box (never
 * stretched, never cropped), as every connection's mark is.
 */
export const EPIC_LOGO_VIEW_BOX = '0 0 304.01 115.23';
export const EPIC_LOGO_POINTS = '222.87 0 196.55 0 193.17 15.89 219.49 15.89 222.87 0';
export const EPIC_LOGO_PATH =
  'M261.33,38.24c10.03,0,14.74,3.4,15.37,9.4h27.29c.89-19.72-15.11-26.79-39.33-26.79s-44.02,9.04-52.01,27.28l5.22-24.55h-26.33l-4.85,22.8c-1.14-15.83-13.18-24.54-32.58-24.54-10.68,0-20.81,3.85-27.85,10.68h-.25l1.9-8.94h-25.58l-10.24,48.18h-58.48l2.8-15.11h52.21l3.91-18.38h-52.21l2.82-14.8h59.23l4.06-19.12H17.66L0,90.89h88.03l-5.17,24.34h26.32l6.46-30.42h.25c3.41,4.97,11.54,8.82,23.21,8.82,19.96,0,35.38-10.3,42.76-24.53l-4.63,21.8h26.32l5.15-24.22c.13,18.33,14.76,26.95,40.48,26.95,29.01,0,44.34-10.54,52.52-29.12h-27.84c-3.72,7.86-10.98,11.74-20.49,11.74-12.66,0-18.41-6.83-15.83-19,2.59-12.17,11.49-19,23.78-19M158.86,57.37c-2.38,11.18-10.22,17.13-22.27,17.13s-17.33-6.71-15.11-17.13c2.22-10.43,10.1-17.13,22.39-17.13s17.36,5.96,14.98,17.13Z';

export function EpicLogo({ size, testID }: { size: number; testID?: string }) {
  return (
    <Svg width={size} height={size} viewBox={EPIC_LOGO_VIEW_BOX} testID={testID}>
      <Polygon points={EPIC_LOGO_POINTS} fill={vendorMarkColor.epicRed} />
      <Path d={EPIC_LOGO_PATH} fill={vendorMarkColor.epicRed} />
    </Svg>
  );
}
