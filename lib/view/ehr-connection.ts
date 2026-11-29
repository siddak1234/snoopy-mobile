import { signInWith } from '@/lib/content/ehr-connect';
import {
  CONNECTION_NOT_AVAILABLE,
  CONNECTION_NOT_CONNECTED,
  CONNECT_LABEL,
  DISCONNECT_LABEL,
  SIGN_IN_AGAIN_LABEL,
} from '@/lib/content/screen-states';
import type { Connection, ConnectionProvider } from '@/lib/platform/catalog';
import { connectionLine, connectionState, type ConnectionRowState } from './catalog';

/**
 * An EHR's rows and its connect steps (Round 21 stage 2, D1; backend ADR-0050;
 * Round 22, ADR-0054, and the four vendors of ADR-0055). How every connection
 * is drawn — its vendor's mark, then its name — has one home,
 * `snoopy-backend/providers/README.md`, "The face"; this file applies it to the EHR, whose
 * provider (`ehr-fhir`) serves several vendors, and whose own name ("EHR") and
 * icon are never a vendor's: its rows are its vendors' (`vendorChoices`).
 *
 * - **One row per vendor** (`ehrRows`), in the platform's order: its mark, its
 *   label, its state — "Not available yet" (no key held, no button), "Not
 *   connected", or, for the workspace's EHR connection, the clinic's host (the
 *   account) or "Needs attention" (`connectionLine`). One EHR connection serves
 *   the workspace at a time (ADR-0019, ADR-0055): only the row it signed in to
 *   (`Connection.vendor`) is connected. A live connection whose vendor no row
 *   names — one made before the platform kept it — is drawn first, as today:
 *   the provider's name (the session's choice: its button Disconnect).
 * - **A connection is named by its vendor** (`connectionFace`) wherever a screen
 *   names it — the flow page, Set up, the run — ahead of the flow's "EHR"; one
 *   with no `vendor` keeps that name.
 * - **Tapping a vendor's row** (`ehrSteps`): Replace first while another EHR
 *   connection is live; the vendor's card (its clinic's steps) unless it is
 *   the same vendor signing in again (the session's choice); then the sign-in —
 *   at once for a vendor with a fixed address, else behind the address link
 *   (`components/settings/ehr-sign-in-dialog.tsx`).
 */

type SmartProvider = Pick<ConnectionProvider, 'authType' | 'vendors' | 'vendorChoices' | 'displayName' | 'icon'>;
export type EhrVendor = NonNullable<ConnectionProvider['vendors']>[number];
export type EhrChoice = NonNullable<ConnectionProvider['vendorChoices']>[number];

/** A provider whose Connect opens the sign-in: an EHR a person signs in to (ADR-0054). */
export function opensSignInForm(authType: ConnectionProvider['authType'] | undefined): boolean {
  return authType === 'smart-launch';
}

function isSmart(authType: ConnectionProvider['authType'] | undefined): boolean {
  return authType === 'smart-backend' || opensSignInForm(authType);
}

/** The vendors the platform holds a key for (`vendors`), each with its address, card and abilities. */
export function smartVendors(provider: Pick<SmartProvider, 'authType' | 'vendors'>): EhrVendor[] {
  return isSmart(provider.authType) ? (provider.vendors ?? []) : [];
}

/**
 * The rows a SMART provider draws (`vendorChoices`, ADR-0055): every live
 * vendor, available or not, and each test system whose key is held. From a
 * platform before them, its `vendors`, each available. None for any other
 * provider.
 */
export function vendorChoicesOf(provider: SmartProvider): EhrChoice[] {
  if (!isSmart(provider.authType)) return [];
  if (provider.vendorChoices) return provider.vendorChoices;
  return (provider.vendors ?? []).map((vendor) => ({
    id: vendor.id,
    label: vendor.label,
    icon: vendor.icon ?? '',
    available: true,
  }));
}

/** Whether a provider is drawn as its vendors' rows, never as its own. */
export function drawsVendorRows(provider: SmartProvider | undefined): boolean {
  return provider !== undefined && vendorChoicesOf(provider).length > 0;
}

/** The vendor a connection signed in to, as the providers read names it; null when it names none the read lists. */
export function connectedVendor(
  provider: SmartProvider | undefined,
  connection: Pick<Connection, 'vendor'> | undefined,
): { id: string; label: string; icon: string } | null {
  const id = connection?.vendor;
  if (!id || !provider) return null;
  const choice = vendorChoicesOf(provider).find((each) => each.id === id);
  return choice ? { id, label: choice.label, icon: choice.icon } : null;
}

/**
 * How a connection is named and marked: its vendor's label and mark when it
 * names one (ADR-0055: "ICD-10 v6" draws "Epic", not "EHR", with no new flow
 * version); else `fallbackName` — the flow's or the provider's, today's — and
 * the provider's icon, but never an EHR provider's own (backend
 * `CONNECTION_MARK_EXCEPTIONS`: "Its provider-level icon is never drawn: its
 * vendors are."), whose place keeps the icon set's neutral placeholder.
 */
export function connectionFace(
  provider: SmartProvider | undefined,
  connection: Pick<Connection, 'vendor'> | undefined,
  fallbackName: string,
): { name: string; icon: string | undefined } {
  const vendor = connectedVendor(provider, connection);
  if (vendor) return { name: vendor.label, icon: vendor.icon };
  return { name: fallbackName, icon: drawsVendorRows(provider) ? undefined : provider?.icon };
}

export type EhrRowState = ConnectionRowState | 'unavailable';

/** One EHR vendor's row. */
export type EhrRow = {
  /** The vendor's id; for a connection whose vendor no row names, its own (or ''). */
  vendorId: string;
  label: string;
  /** Its mark's name (`brandMarkFor`); undefined for a connection whose vendor is unknown. */
  icon: string | undefined;
  /** Whether a sign-in to it can begin: its key is held. */
  available: boolean;
  /** Whether it is the workspace's EHR connection. */
  current: boolean;
  state: EhrRowState;
  line: string;
  lineTone: 'muted' | 'warn';
};

/** An EHR provider's rows, with the workspace's connection to it (see the file's note). */
export function ehrRows(provider: SmartProvider, connection: Connection | undefined): EhrRow[] {
  const choices = vendorChoicesOf(provider);
  const state = connectionState(connection);
  const live = state === 'not-connected' ? undefined : connection;
  const rows: EhrRow[] = choices.map((choice) => {
    if (live && live.vendor === choice.id) {
      const line = connectionLine(live, choice.label, provider.authType);
      return { vendorId: choice.id, label: choice.label, icon: choice.icon, available: choice.available, current: true, state, line: line.text, lineTone: line.tone };
    }
    return {
      vendorId: choice.id,
      label: choice.label,
      icon: choice.icon,
      available: choice.available,
      current: false,
      state: choice.available ? 'not-connected' : 'unavailable',
      line: choice.available ? CONNECTION_NOT_CONNECTED : CONNECTION_NOT_AVAILABLE,
      lineTone: 'muted',
    };
  });
  if (live && !rows.some((row) => row.current)) {
    const line = connectionLine(live, provider.displayName, provider.authType);
    rows.unshift({
      vendorId: live.vendor ?? '',
      label: provider.displayName,
      icon: undefined,
      available: false,
      current: true,
      state,
      line: line.text,
      lineTone: line.tone,
    });
  }
  return rows;
}

/**
 * A row's one button, for an owner or admin: Connect; "Sign in again" for its
 * connection needing attention, while its vendor can be signed in to;
 * Disconnect for its connection otherwise; none for a vendor not available yet.
 */
export function ehrAction(row: Pick<EhrRow, 'state' | 'available'>): 'Connect' | 'Sign in again' | 'Disconnect' | null {
  if (row.state === 'unavailable') return null;
  if (row.state === 'connected') return DISCONNECT_LABEL;
  if (row.state === 'attention') return row.available ? SIGN_IN_AGAIN_LABEL : DISCONNECT_LABEL;
  return CONNECT_LABEL;
}

/** The pages a vendor's connect shows, in order; the last, `sign-in`, starts at once for a fixed address. */
export type EhrStep = 'replace' | 'card' | 'sign-in';

export function ehrSteps(
  provider: Pick<SmartProvider, 'authType' | 'vendors'>,
  connection: Connection | undefined,
  vendorId: string,
): EhrStep[] {
  const vendor = smartVendors(provider).find((each) => each.id === vendorId);
  const live = connectionState(connection) !== 'not-connected';
  const again = live && connection?.vendor === vendorId;
  return [...(live && !again ? (['replace'] as const) : []), ...(vendor?.card && !again ? (['card'] as const) : []), 'sign-in'];
}

/** Whether a vendor's sign-in asks for the clinic's address: it has no fixed one (`fhirBaseUrl`). */
export function asksAddress(vendor: Pick<EhrVendor, 'fhirBaseUrl'> | undefined): boolean {
  return !vendor?.fhirBaseUrl;
}

/** The sign-in's button, named by the vendor: "Sign in with Epic (test system)". */
export function signInLabel(vendor: Pick<EhrVendor, 'label'>): string {
  return signInWith(vendor.label);
}
