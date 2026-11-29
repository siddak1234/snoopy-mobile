import * as Clipboard from 'expo-clipboard';
import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet } from 'react-native';

import { Dialog, DialogButton, DialogText } from '@/components/dialog';
import { TextField } from '@/components/nocturne/text-field';
import { pressed } from '@/components/pressable';
import { Text } from '@/components/text';
import { fonts, typeScale } from '@/constants/theme';
import { useSession, workspaceIfShown } from '@/hooks/use-session';
import { useTheme } from '@/hooks/use-theme';
import {
  EHR_ACCOUNT_MISMATCH,
  EHR_ACCOUNT_MISMATCH_REFUSAL,
  EHR_ADDRESS_LINK,
  EHR_CARD_CONTINUE,
  EHR_CARD_NOT_NOW,
  EHR_REPLACE,
  EHR_SIGN_IN_REFUSALS,
  EHR_WORKING,
  copyForTeam,
} from '@/lib/content/ehr-connect';
import { WORKSPACE_CHANGED, connectionIncomplete, refusalMessage } from '@/lib/content/refusals';
import { connectOAuthProvider, type ConnectionOutcome } from '@/lib/platform/connections';
import { PlatformError } from '@/lib/platform/problem';
import type { ConnectionView } from '@/lib/view/catalog';
import { asksAddress, ehrSteps, signInLabel, smartVendors, vendorChoicesOf, type EhrStep } from '@/lib/view/ehr-connection';

/** What ends the connect: signed in (or the live sign-in reused), or the EHR's page closed by the person. */
export type SignInEnded = Extract<ConnectionOutcome, { status: 'connected' | 'cancelled' }>;

/**
 * Connecting one EHR vendor (`smart-launch`, Round 22; backend ADR-0054 and
 * the four vendors of ADR-0055): the one dialog wherever a vendor's row is
 * tapped — a Connections row (`ConnectionsCard`: Settings › Connections, Set
 * up's CONNECT) and a flow's EHR field (`VendorChoice`: Set up, Connect
 * integration) — so it comes back to the screen it started on, as an OAuth
 * connect does (the session's parity decision D4). Its pages, in order
 * (`ehrSteps`), in the owner's approved words (D6, 2026-11-28):
 *
 * 1. **Replace first** while the workspace's EHR connection is another vendor's
 *    (one EHR connection a workspace, ADR-0055): "This workspace is signed in
 *    to another EHR address. Replace it?" — Replace goes on naming that
 *    connection (`replaceConnectionId`); Cancel sends nothing.
 * 2. **The vendor's card** (a live vendor's `card`): its title, its steps
 *    numbered "1." to "3.", "Copy for your {label} team" (copies the card's
 *    `copy`, the client id already filled in by the platform), Continue, Not
 *    now (closes). Not drawn for the same vendor signing in again (the
 *    session's choice: the clinic has done its steps).
 * 3. **The sign-in**: for a vendor with a fixed address (`fhirBaseUrl`: a test
 *    system, athenahealth) it starts at once, nothing to type; for any other,
 *    the address box only behind "Type the address your EHR team gave you",
 *    and the button "Sign in with {label}", "Working…" while it goes (D2).
 *    `credentials` go to `authorize` and the EHR's own sign-in page opens in
 *    the system auth session (`connectOAuthProvider`).
 *
 * Every refusal is said on the sign-in page, by its reason
 * (`EHR_SIGN_IN_REFUSALS`). A 409 `account_mismatch` that still comes — the
 * rows were stale — asks "Replace it?" there when `row` holds the workspace's
 * connection, and Replace begins again naming it; a change to the address takes
 * the offer back. Without the connection's id, the refusal alone and Refresh
 * connections, as for any other 409 (the session's parity decision D3).
 */
export function EhrSignInDialog({
  row,
  vendorId,
  loadedFor,
  onClose,
  onEnded,
  onRefresh,
  testID = 'connection-dialog',
}: {
  /** The EHR's row as the screen's last read holds it: its connection is the one Replace names. */
  row: ConnectionView;
  /** The vendor whose row was tapped. */
  vendorId: string;
  /** The workspace the screen read; a sign-in is refused, not sent, once it is not the active one. */
  loadedFor: string | null;
  /** Cancel, Not now. */
  onClose: () => void;
  /** Signed in, or the EHR's page closed: the caller closes the dialog, says what came back and reads its connections again. */
  onEnded: (outcome: SignInEnded) => void;
  /** Refresh connections, after a 409 Replace cannot answer: the caller closes the dialog and reads its connections again. */
  onRefresh: () => void;
  testID?: string;
}) {
  const session = useSession();
  const { palette } = useTheme();
  const vendor = smartVendors(row.provider).find((each) => each.id === vendorId);
  const label = vendor?.label ?? vendorChoicesOf(row.provider).find((each) => each.id === vendorId)?.label ?? row.name;
  const [steps] = useState<EhrStep[]>(() => ehrSteps(row.provider, row.connection, vendorId));
  const [page, setPage] = useState<EhrStep>(steps[0]!);
  const typesAddress = asksAddress(vendor);
  const [addressShown, setAddressShown] = useState(false);
  const [address, setAddress] = useState('');
  const [error, setError] = useState<string | null>(null);
  // Replace answered on the first page, or offered again after a 409 `account_mismatch`.
  const [replacing, setReplacing] = useState(false);
  const [replaceOffered, setReplaceOffered] = useState(false);
  // Another 409, or a mismatch whose connection the row does not hold: the rows must be read again.
  const [refreshOwed, setRefreshOwed] = useState(false);
  const [busy, setBusy] = useState(false);
  // Counts every change to the address, so a 409 that arrives after one answers an address the
  // dialog no longer holds and offers no Replace (the session's D3, as the website's form).
  const edits = useRef(0);
  const started = useRef(false);
  const field = row.credentialFields.find((each) => each.name === 'fhirBaseUrl') ?? row.credentialFields[0];

  const next = () => setPage(steps[steps.indexOf(page) + 1] ?? 'sign-in');

  const signIn = async (replace = replacing || replaceOffered) => {
    if (busy) return;
    const workspaceId = workspaceIfShown(session, loadedFor);
    if (!workspaceId) {
      setError(WORKSPACE_CHANGED);
      return;
    }
    const typed = address.trim();
    if (typesAddress && !typed) {
      setAddressShown(true);
      setError('Complete every credential field before connecting.');
      return;
    }
    const replaceConnectionId = replace ? row.connectionId : undefined;
    const asked = edits.current;
    setBusy(true);
    setError(null);
    setRefreshOwed(false);
    try {
      const outcome = await connectOAuthProvider(workspaceId, row.provider, {
        credentials: { vendor: vendorId, ...(typesAddress ? { fhirBaseUrl: typed } : {}) },
        ...(replaceConnectionId ? { replaceConnectionId } : {}),
      });
      setReplaceOffered(false);
      if (outcome.status === 'failed') setError(outcome.message);
      else if (outcome.status === 'incomplete') setError(connectionIncomplete(row.active));
      // `cancelled` is not proof nothing happened, as an OAuth connect's: the caller reads again.
      else onEnded(outcome);
    } catch (caught) {
      const conflict = caught instanceof PlatformError && caught.status === 409;
      const mismatched = conflict && caught.details?.reason === 'account_mismatch';
      if (mismatched && edits.current !== asked) return;
      // Already replacing, a mismatch means the connection changed since the read: read it again.
      const replaceable = mismatched && !replace && row.connectionId !== undefined;
      setReplaceOffered(replaceable);
      setRefreshOwed(conflict && !replaceable);
      setError(
        replaceable
          ? EHR_ACCOUNT_MISMATCH
          : mismatched
            ? EHR_ACCOUNT_MISMATCH_REFUSAL
            : refusalMessage(caught, EHR_SIGN_IN_REFUSALS, 'The connection was not changed.'),
      );
    } finally {
      setBusy(false);
    }
  };

  // A vendor with a fixed address signs in at once: nothing to type, no extra step.
  useEffect(() => {
    if (page !== 'sign-in' || typesAddress || started.current) return;
    started.current = true;
    void signIn();
    // Once, on reaching the sign-in; a retry is its button.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page]);

  if (page === 'replace') {
    return (
      <Dialog
        visible
        onRequestClose={onClose}
        testID={testID}
        title={`Connect ${label}`}
        actions={
          <>
            <DialogButton label="Cancel" onPress={onClose} />
            <DialogButton
              testID="ehr-replace"
              tone="accent"
              label={EHR_REPLACE}
              onPress={() => {
                setReplacing(true);
                next();
              }}
            />
          </>
        }>
        <DialogText>{EHR_ACCOUNT_MISMATCH}</DialogText>
      </Dialog>
    );
  }

  if (page === 'card' && vendor?.card) {
    const { card } = vendor;
    return (
      <Dialog
        visible
        onRequestClose={onClose}
        testID={testID}
        title={card.title}
        actionsLayout="stack"
        actions={
          <>
            <DialogButton
              testID="ehr-card-copy"
              label={copyForTeam(label)}
              onPress={() => void Clipboard.setStringAsync(card.copy).catch(() => undefined)}
            />
            <DialogButton testID="ehr-card-continue" tone="accent" label={EHR_CARD_CONTINUE} onPress={next} />
            <DialogButton testID="ehr-card-not-now" label={EHR_CARD_NOT_NOW} onPress={onClose} />
          </>
        }>
        {card.steps.map((step, index) => (
          <DialogText key={step} testID={`ehr-card-step-${index + 1}`}>{`${index + 1}. ${step}`}</DialogText>
        ))}
      </Dialog>
    );
  }

  return (
    <Dialog
      visible
      onRequestClose={busy ? () => undefined : onClose}
      testID={testID}
      actionsLayout={refreshOwed ? 'stack' : 'row'}
      title={`Connect ${label}`}
      actions={
        <>
          <DialogButton label="Cancel" disabled={busy} onPress={onClose} />
          <DialogButton
            tone="accent"
            disabled={busy}
            onPress={() => void signIn()}
            label={busy ? EHR_WORKING : replaceOffered ? EHR_REPLACE : signInLabel({ label })}
          />
          {refreshOwed ? <DialogButton label="Refresh connections" disabled={busy} onPress={onRefresh} /> : null}
        </>
      }>
      {typesAddress && !addressShown ? (
        <Text
          testID="ehr-address-link"
          accessibilityRole="link"
          onPress={pressed(() => setAddressShown(true))}
          suppressHighlighting
          style={[styles.link, { color: palette.accentRamp[300] }]}>
          {EHR_ADDRESS_LINK}
        </Text>
      ) : null}
      {typesAddress && addressShown && field ? (
        <TextField
          label={field.label}
          value={address}
          onChangeText={(value) => {
            setAddress(value);
            edits.current += 1;
            // A change takes back the 409's question, and its words, as the website's form does.
            setReplaceOffered(false);
            setError((shown) => (shown === EHR_ACCOUNT_MISMATCH || shown === EHR_ACCOUNT_MISMATCH_REFUSAL ? null : shown));
          }}
          secure={field.secret}
          placeholder={field.help}
        />
      ) : null}
      {error ? <DialogText tone="error">{error}</DialogText> : null}
    </Dialog>
  );
}

const styles = StyleSheet.create({
  link: { fontFamily: fonts.medium, ...typeScale.body },
});
