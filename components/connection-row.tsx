import { Prohibit, type Icon } from 'phosphor-react-native';
import React from 'react';
import { Image, StyleSheet, View, type AccessibilityRole, type AccessibilityState } from 'react-native';

import { EpicLogo } from '@/components/epic-logo';
import { ProviderGlyph } from '@/components/nocturne/oauth-button';
import { Pressable } from '@/components/pressable';
import { Text } from '@/components/text';
import { fonts, iconSize, inset, space, status, typeScale, withAlpha } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { DISCONNECT_LABEL } from '@/lib/content/screen-states';
import { brandMarkFor } from '@/lib/view/brand-logos';
import { iconFor } from '@/lib/view/icon-registry';

/** The row's least height (spec A4): the same for every provider, whatever its line says. */
export const CONNECTION_ROW_MIN_HEIGHT = 64;

/** How far past its edge the row's button answers a finger: Back's reach (`back-circle.tsx`). */
export const CONNECTION_BUTTON_REACH = 8;

/**
 * A vendor's mark in the row's 24 × 24 box (Build 21, spec A4; the session's
 * S12), the same box in every row: QuickBooks' round symbol, the design's
 * Google glyph, an EHR vendor's own mark (Round 22, backend ADR-0055 — how a
 * mark is drawn is `snoopy-backend/providers/README.md`, "The face"), or the
 * icon set's glyph for any other name. A mark that is no square — Epic's
 * wordmark — is fitted inside the box, never stretched or cropped; one whose
 * rules allow only certain backgrounds (`backing`, athenahealth's) has that
 * colour filling its box where the card is another colour, the dark palette's.
 */
export function ConnectionMark({ icon, testID }: { icon: string | null | undefined; testID?: string }) {
  const { palette } = useTheme();
  const mark = brandMarkFor(icon);
  if (mark?.kind === 'image' && !mark.backing) {
    return (
      <Image
        testID={testID}
        accessibilityRole="image"
        accessibilityLabel={mark.alt}
        source={mark.source}
        resizeMode="contain"
        style={styles.mark}
      />
    );
  }
  if (mark?.kind === 'image' && mark.backing) {
    const backed = palette.surface.toLowerCase() !== mark.backing.toLowerCase();
    return (
      <View
        testID={testID}
        accessible
        accessibilityRole="image"
        accessibilityLabel={mark.alt}
        style={[styles.markBox, backed && { backgroundColor: mark.backing }]}>
        <Image source={mark.source} resizeMode="contain" style={styles.mark} />
      </View>
    );
  }
  if (mark?.kind === 'vector') {
    return (
      <View testID={testID} accessibilityRole="image" accessibilityLabel={mark.alt} style={styles.markBox}>
        <EpicLogo size={iconSize.row} />
      </View>
    );
  }
  if (mark?.kind === 'glyph') {
    return (
      <View testID={testID} accessibilityRole="image" accessibilityLabel={mark.alt} style={styles.markBox}>
        <ProviderGlyph provider={mark.provider} color={palette.text} size={iconSize.row} />
      </View>
    );
  }
  const Glyph = iconFor(icon);
  return (
    <View testID={testID} style={styles.markBox}>
      <Glyph size={iconSize.row} color={palette.accentRamp[300]} />
    </View>
  );
}

/**
 * A glyph in the mark's 24 × 24 place, in the accent: None's Prohibit, and since
 * Build 22 the flow page's email row (EnvelopeSimple) and the email screen's
 * people (UserCircle) — so those rows line up with every connection row.
 */
export function GlyphMark({ icon: Glyph, testID }: { icon: Icon; testID?: string }) {
  const { palette } = useTheme();
  return (
    <View testID={testID} style={styles.markBox}>
      <Glyph size={iconSize.row} color={palette.accentRamp[300]} />
    </View>
  );
}

/** "None" (no vendor): its mark, the Prohibit glyph at 24. */
export function NoneMark({ testID }: { testID?: string }) {
  return <GlyphMark icon={Prohibit} testID={testID} />;
}

export type ConnectionLineTone = 'muted' | 'ok' | 'warn' | 'err';

/**
 * The one connection row (Build 21, spec A4; the owner's build 20 items 6 and
 * 7: "Logo then to the right name then below the account email", "Standard
 * format and size for each connection component on the list not random buttons
 * and such"): the mark, 24 × 24 · the name · under it one short line — the
 * account's email, or its state — and on the right one thing: our own button
 * (`ConnectionButton`), a check, a caret, or nothing. At least 64 tall for
 * every provider. Composed of the theme's tokens; a content component, not a
 * Nocturne primitive, snapshot-pinned in both palettes
 * (`__tests__/connection-row.test.tsx`).
 *
 * Used on Settings › Connections, on a flow page's integration and email rows,
 * on the choices page (Connect integration), where the whole row is the
 * control (`onPress`), and on a flow's email screen (Build 22). ~~A flow page's
 * CONNECTIONS~~ until Build 22.
 */
export function ConnectionRow({
  mark,
  name,
  line,
  lineTone = 'muted',
  right,
  onPress,
  disabled,
  divider = false,
  testID,
  accessibilityRole,
  accessibilityState,
  accessibilityLabel,
}: {
  mark: React.ReactNode;
  name: string;
  line?: string | null;
  lineTone?: ConnectionLineTone;
  right?: React.ReactNode;
  onPress?: () => void;
  disabled?: boolean;
  divider?: boolean;
  testID?: string;
  accessibilityRole?: AccessibilityRole;
  accessibilityState?: AccessibilityState;
  accessibilityLabel?: string;
}) {
  const { palette } = useTheme();
  const lineColor =
    lineTone === 'ok'
      ? status.ok
      : lineTone === 'warn'
        ? status.warnText
        : lineTone === 'err'
          ? status.err
          : palette.neutral[400];
  const body = (
    <>
      {mark}
      <View style={styles.body}>
        <Text style={[styles.name, { color: palette.text }]}>{name}</Text>
        {line ? <Text style={[styles.line, { color: lineColor }]}>{line}</Text> : null}
      </View>
      {right ?? null}
    </>
  );
  const rowStyle = [styles.row, divider && { borderBottomWidth: 1, borderBottomColor: palette.divider }];
  if (onPress) {
    return (
      <Pressable
        testID={testID}
        accessibilityRole={accessibilityRole ?? 'button'}
        accessibilityState={accessibilityState ?? (disabled ? { disabled: true } : undefined)}
        accessibilityLabel={accessibilityLabel}
        disabled={disabled}
        onPress={onPress}
        style={({ pressed }) => [rowStyle, pressed && !disabled && { backgroundColor: withAlpha(palette.text, 0.04) }]}>
        {body}
      </Pressable>
    );
  }
  // A row that is no control here — a vendor a member cannot connect — still says what it is, and that it waits.
  return (
    <View
      testID={testID}
      style={rowStyle}
      accessible={accessibilityRole !== undefined || undefined}
      accessibilityRole={accessibilityRole}
      accessibilityState={accessibilityState}
      accessibilityLabel={accessibilityLabel}>
      {body}
    </View>
  );
}

/**
 * The row's one button, ours (spec A4; the owner's ~04:15Z: no vendor's button
 * image): Connect or Reconnect in the accent, Disconnect in red — it ends
 * something, behind a question (the owner's build 12 item 5).
 */
export function ConnectionButton({
  label,
  onPress,
  disabled,
  testID,
  accessibilityLabel,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  testID?: string;
  accessibilityLabel?: string;
}) {
  const { palette } = useTheme();
  const tone = label === DISCONNECT_LABEL ? palette.danger : palette.accent;
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={disabled ? { disabled: true } : undefined}
      disabled={disabled}
      onPress={onPress}
      // Drawn about 35 tall in its 64 row; its reach is 44+ to a finger, as Back's is (the Build 21 review).
      hitSlop={CONNECTION_BUTTON_REACH}
      style={({ pressed }) => [
        styles.button,
        { borderColor: disabled ? palette.neutral[700] : tone },
        pressed && !disabled && { backgroundColor: withAlpha(tone, 0.12) },
      ]}>
      <Text style={[styles.buttonLabel, { color: disabled ? palette.neutral[500] : tone }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    minHeight: CONNECTION_ROW_MIN_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.inner,
    paddingVertical: space.rowY,
    paddingHorizontal: space.rowX,
  },
  mark: { width: iconSize.row, height: iconSize.row },
  markBox: { width: iconSize.row, height: iconSize.row, alignItems: 'center', justifyContent: 'center' },
  body: { flex: 1, minWidth: 0 },
  name: { fontFamily: fonts.medium, ...typeScale.body },
  line: { marginTop: inset.hair, fontFamily: fonts.regular, ...typeScale.small },
  button: { borderWidth: 1, borderRadius: 999, paddingVertical: inset.sm, paddingHorizontal: space.rowX },
  buttonLabel: { fontFamily: fonts.medium, fontSize: typeScale.body.fontSize },
});
