jest.mock('@/lib/platform/client', () => ({
  platformOperation: jest.fn(),
  newIdempotencyKey: jest.fn(() => 'test-intent'),
}));
jest.mock('@/lib/platform/connections', () => ({
  connectOAuthProvider: jest.fn(),
  connectProviderWithKey: jest.fn(),
  disconnectConnection: jest.fn(),
}));

import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import React from 'react';

import ConnectionsScreen from '@/app/(tabs)/settings/connections';
import type { Connection, ConnectionProvider } from '@/lib/platform/connections';
import { PlatformError } from '@/lib/platform/problem';
import { resetSnapshot } from '@/lib/platform/snapshot';
import { expectEveryConnectionMarked } from '@/test/connection-marks';
import { TEST_WORKSPACE, sessionAs } from '@/test/platform';
import { renderWithProviders } from '@/test/render';

const { platformOperation } = jest.requireMock('@/lib/platform/client');
const { connectOAuthProvider, connectProviderWithKey, disconnectConnection } = jest.requireMock('@/lib/platform/connections');
const Clipboard = jest.requireMock('expo-clipboard') as { setStringAsync: jest.Mock };

/**
 * Round 22's four EHRs (backend ADR-0055, on ADR-0054's sign-in): Settings ›
 * Connections draws the EHR as its vendors' rows — `vendorChoices`, each its
 * mark, its label and its state, as `snoopy-backend/providers/README.md`, "The
 * face", says — never the provider's own "EHR". The owner's approved words
 * (D6): "Not available yet" (no button), "Not connected", "Connected", "Needs
 * attention"; Connect, "Sign in again", Disconnect. A tap on a vendor's Connect
 * opens its connect dialog: "This workspace is signed in to another EHR
 * address. Replace it?" first while another vendor's connection is live; a live
 * vendor's card ("Before you sign in", its steps numbered, "Copy for your Epic
 * team", Continue, Not now); then its sign-in — at once for a fixed address
 * (Epic's test system, athenahealth), else the address behind "Type the address
 * your EHR team gave you". The sign-in goes to `authorize` as `credentials`
 * through `connectOAuthProvider` (`platform-mutations.test.ts` holds the
 * hand-off). Each refusal is said in `snoopy-backend/docs/openapi/connections.yaml`'s
 * words.
 */

const ADDRESS = 'https://fhir.clinic.example/api/FHIR/R4';
const EPIC_COPY = 'Please download the Epic app "Autom8x Code Check" (client ID 0000-test). Then give the users who will sign in its security points.';
const EHR: ConnectionProvider = {
  providerId: 'ehr-fhir',
  displayName: 'EHR',
  description: 'Reads and writes visit notes in your EHR, once someone at your clinic signs in.',
  icon: 'FirstAid',
  scopes: ['openid', 'fhirUser', 'offline_access', 'user/DocumentReference.read'],
  authType: 'smart-launch',
  credentialFields: [{ name: 'fhirBaseUrl', label: 'FHIR address', secret: false, help: 'Your EHR team gives you this address.' }],
  // What the platform holds a key for: here Epic's test system and, for these tests, Epic and athenahealth.
  vendors: [
    { id: 'epic-test', label: 'Epic (test system)', icon: 'EpicLogo', test: true, fhirBaseUrl: 'https://fhir.epic.example/api/FHIR/R4' },
    {
      id: 'epic',
      label: 'Epic',
      icon: 'EpicLogo',
      card: {
        title: 'Before you sign in',
        steps: [
          'Your Epic team downloads Autom8x Code Check.',
          'They give Epic access to the people who will sign in.',
          'Sign in with the Epic account your flows should use.',
        ],
        copy: EPIC_COPY,
      },
    },
    {
      id: 'athenahealth',
      label: 'athenahealth',
      icon: 'AthenahealthLogo',
      fhirBaseUrl: 'https://api.athena.example/fhir/r4',
      card: { title: 'Before you sign in', steps: ['A Practice Manager turns it on.'], copy: 'Turn on Autom8x Code Check.' },
    },
  ],
  vendorChoices: [
    { id: 'epic-test', label: 'Epic (test system)', icon: 'EpicLogo', available: true },
    { id: 'epic', label: 'Epic', icon: 'EpicLogo', available: true },
    { id: 'oracle-health', label: 'Oracle Health', icon: 'OracleHealthLogo', available: false },
    { id: 'eclinicalworks', label: 'eClinicalWorks', icon: 'EClinicalWorksLogo', available: false },
    { id: 'athenahealth', label: 'athenahealth', icon: 'AthenahealthLogo', available: true },
  ],
};
/** The platform as it is today (ADR-0055 "What is held now"): Epic's test system alone available. */
const EHR_TODAY: ConnectionProvider = {
  ...EHR,
  vendors: [EHR.vendors![0]!],
  vendorChoices: EHR.vendorChoices!.map((choice) => ({ ...choice, available: choice.id === 'epic-test' })),
};
const SIGNED_IN: Connection = {
  id: 'c-ehr',
  providerId: 'ehr-fhir',
  workspaceId: TEST_WORKSPACE,
  externalAccount: { displayName: 'fhir.epic.example' },
  status: 'connected',
  requiredScopes: [],
  grantedScopes: [],
  usedByCount: 1,
  vendor: 'epic-test',
};
/** Signed in to Epic, a clinic's own address. */
const SIGNED_IN_EPIC: Connection = { ...SIGNED_IN, externalAccount: { displayName: 'fhir.clinic.example' }, vendor: 'epic' };
/** One the platform asks to be signed in again. */
const SIGN_IN_AGAIN: Connection = { ...SIGNED_IN, status: 'reauthorization-required', errorCode: 'no_refresh_token' };
/** An OAuth provider beside it, needing attention too: its button stays Reconnect. */
const QUICKBOOKS: ConnectionProvider = {
  providerId: 'quickbooks',
  displayName: 'QuickBooks',
  description: 'Reads and writes your books.',
  icon: 'QuickBooksLogo',
  scopes: ['com.intuit.quickbooks.accounting'],
  authType: 'oauth2',
};
const QUICKBOOKS_ATTENTION: Connection = {
  ...SIGNED_IN,
  id: 'c-qb',
  providerId: 'quickbooks',
  externalAccount: { displayName: 'Books' },
  status: 'reauthorization-required',
  vendor: undefined,
};

/** The screen's reads: the providers, and the connections — each read in turn, the last kept. */
function route(connections: Connection[][] = [[]], provider: ConnectionProvider | ConnectionProvider[] = EHR) {
  const reads: string[] = [];
  platformOperation.mockImplementation((path: string) => {
    reads.push(path);
    if (path === '/v1/connections/providers') return Promise.resolve({ providers: [provider].flat() });
    return Promise.resolve({ connections: connections.length > 1 ? connections.shift() : connections[0] });
  });
  return { connectionReads: () => reads.filter((path) => path.endsWith('/connections')).length };
}

async function draw(connections: Connection[][] = [[]], provider: ConnectionProvider | ConnectionProvider[] = EHR) {
  const reads = route(connections, provider);
  await renderWithProviders(<ConnectionsScreen />, sessionAs('owner'));
  await screen.findByTestId('connection-vendors-ehr-fhir');
  return reads;
}

/** A vendor's row's button pressed: its connect dialog. */
async function tap(vendor: string) {
  await fireEvent.press(screen.getByTestId(`connection-action-ehr-fhir-${vendor}`));
}

/** The dialog, as the last render draws it. */
const dialog = () => within(screen.getByTestId('connection-dialog'));
const row = (vendor: string) => within(screen.getByTestId(`connection-row-ehr-fhir-${vendor}`));

/** Epic: past its card, the address typed behind its link. */
async function epicAddress(address = ADDRESS) {
  await tap('epic');
  await fireEvent.press(dialog().getByText('Continue'));
  await fireEvent.press(dialog().getByText('Type the address your EHR team gave you'));
  await fireEvent.changeText(dialog().getByLabelText('FHIR address'), address);
}

beforeEach(() => {
  resetSnapshot();
  platformOperation.mockReset();
  connectOAuthProvider.mockReset();
  connectProviderWithKey.mockReset();
  disconnectConnection.mockReset();
  Clipboard.setStringAsync.mockClear();
});

describe("the EHR's rows: its vendors (ADR-0055)", () => {
  it('one row per vendor in the platform\'s order — its mark, its label, its state — never "EHR"; a vendor not available yet says so and has no button', async () => {
    await draw([[]], EHR_TODAY);
    const rows = within(screen.getByTestId('connection-vendors-ehr-fhir'));
    expect(rows.getAllByText(/^(Epic \(test system\)|Epic|Oracle Health|eClinicalWorks|athenahealth)$/u).map((node) => node.props.children)).toEqual([
      'Epic (test system)',
      'Epic',
      'Oracle Health',
      'eClinicalWorks',
      'athenahealth',
    ]);
    expect(screen.queryByText('EHR')).toBeNull();
    expectEveryConnectionMarked();
    expect(screen.getByTestId('connection-mark-ehr-fhir-epic-test').props.accessibilityLabel).toBe('Epic');
    expect(screen.getByTestId('connection-mark-ehr-fhir-oracle-health').props.accessibilityLabel).toBe('Oracle Health');
    expect(screen.getByTestId('connection-mark-ehr-fhir-eclinicalworks').props.accessibilityLabel).toBe('eClinicalWorks');
    expect(screen.getByTestId('connection-mark-ehr-fhir-athenahealth').props.accessibilityLabel).toBe('athenahealth');

    expect(row('epic-test').getByText('Not connected')).toBeTruthy();
    expect(within(screen.getByTestId('connection-action-ehr-fhir-epic-test')).getByText('Connect')).toBeTruthy();
    for (const vendor of ['epic', 'oracle-health', 'eclinicalworks', 'athenahealth']) {
      expect([vendor, row(vendor).getByText('Not available yet')]).toBeTruthy();
      expect([vendor, screen.queryByTestId(`connection-action-ehr-fhir-${vendor}`)]).toEqual([vendor, null]);
    }
  });

  it("a member sees the rows, and no button", async () => {
    route([[SIGNED_IN]]);
    await renderWithProviders(<ConnectionsScreen />, sessionAs('member'));
    await screen.findByTestId('connection-vendors-ehr-fhir');
    expect(row('epic-test').getByText('fhir.epic.example')).toBeTruthy();
    expect(screen.queryByTestId(/^connection-action-/u)).toBeNull();
  });

  it("signed in, its vendor's row says the clinic's host and its button is Disconnect, which ends that connection; the other vendors stay Not connected", async () => {
    disconnectConnection.mockResolvedValue({});
    await draw([[SIGNED_IN]]);
    expect(row('epic-test').getByText('fhir.epic.example')).toBeTruthy();
    expect(within(screen.getByTestId('connection-action-ehr-fhir-epic-test')).getByText('Disconnect')).toBeTruthy();
    expect(row('epic').getByText('Not connected')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('connection-action-ehr-fhir-epic-test'));
    expect(await screen.findByText('Disconnect Epic (test system)?')).toBeTruthy();
    await fireEvent.press(within(screen.getByTestId('disconnect-dialog')).getByText('Disconnect'));
    await waitFor(() => expect(disconnectConnection).toHaveBeenCalledWith(TEST_WORKSPACE, 'c-ehr'));
  });

  it("a connection made before the platform kept its vendor is drawn as today — the provider's name — with Disconnect, above the vendors", async () => {
    await draw([[{ ...SIGNED_IN, vendor: undefined }]]);
    const earlier = within(screen.getByTestId('connection-row-ehr-fhir-connection'));
    expect(earlier.getByText('EHR')).toBeTruthy();
    expect(earlier.getByText('fhir.epic.example')).toBeTruthy();
    expect(within(screen.getByTestId('connection-action-ehr-fhir-connection')).getByText('Disconnect')).toBeTruthy();
    expect(row('epic-test').getByText('Not connected')).toBeTruthy();
  });

  it('needing a new sign-in to a vendor no longer offered — its key not held, or a test system gone from the list — draws Disconnect alone, never a "Sign in again" with nothing to sign in to', async () => {
    // Epic listed, not available: the providers read holds no `vendors` entry for it.
    await draw([[{ ...SIGN_IN_AGAIN, vendor: 'epic' }]], EHR_TODAY);
    expect(row('epic').getByText('Needs attention')).toBeTruthy();
    expect(within(screen.getByTestId('connection-action-ehr-fhir-epic')).getByText('Disconnect')).toBeTruthy();
    expect(screen.queryByText('Sign in again')).toBeNull();
    await screen.unmount();

    // Epic's test system gone from both lists: its connection is drawn as the provider's row.
    resetSnapshot();
    const gone: ConnectionProvider = {
      ...EHR_TODAY,
      vendors: [],
      vendorChoices: EHR_TODAY.vendorChoices!.filter((choice) => choice.id !== 'epic-test'),
    };
    await draw([[SIGN_IN_AGAIN]], gone);
    const earlier = within(screen.getByTestId('connection-row-ehr-fhir-epic-test'));
    expect(earlier.getByText('EHR')).toBeTruthy();
    expect(earlier.getByText('Needs attention')).toBeTruthy();
    expect(within(screen.getByTestId('connection-action-ehr-fhir-epic-test')).getByText('Disconnect')).toBeTruthy();
    expect(screen.queryByText('Sign in again')).toBeNull();
  });
});

describe("a vendor's Connect (ADR-0055; the owner's approved words)", () => {
  it("Epic's test system — a fixed address, no card — signs in at once: its vendor alone, no address, no card; signed in, said, and the rows read again", async () => {
    connectOAuthProvider.mockResolvedValue({ status: 'connected', connection: SIGNED_IN });
    const { connectionReads } = await draw([[], [SIGNED_IN]]);
    await tap('epic-test');
    await waitFor(() => expect(connectOAuthProvider).toHaveBeenCalledTimes(1));
    expect(connectOAuthProvider).toHaveBeenCalledWith(TEST_WORKSPACE, EHR, { credentials: { vendor: 'epic-test' } });
    expect(screen.queryByText('Type the address your EHR team gave you')).toBeNull();
    expect(screen.queryByText('Before you sign in')).toBeNull();
    expect(await screen.findByText('Connection completed successfully.')).toBeTruthy();
    expect(screen.queryByTestId('connection-dialog')).toBeNull();
    await waitFor(() => expect(connectionReads()).toBe(2));
    expect(row('epic-test').getByText('fhir.epic.example')).toBeTruthy();
  });

  it('Epic: its card first — its title, its steps numbered, Copy for your Epic team copying its words — then Continue, the address only behind its link, and "Sign in with Epic"', async () => {
    connectOAuthProvider.mockResolvedValue({ status: 'connected', connection: SIGNED_IN_EPIC });
    await draw();
    await tap('epic');
    expect(dialog().getByText('Before you sign in')).toBeTruthy();
    expect(dialog().getByText('1. Your Epic team downloads Autom8x Code Check.')).toBeTruthy();
    expect(dialog().getByText('2. They give Epic access to the people who will sign in.')).toBeTruthy();
    expect(dialog().getByText('3. Sign in with the Epic account your flows should use.')).toBeTruthy();
    await fireEvent.press(dialog().getByText('Copy for your Epic team'));
    expect(Clipboard.setStringAsync).toHaveBeenCalledWith(EPIC_COPY);
    expect(connectOAuthProvider).not.toHaveBeenCalled();

    await fireEvent.press(dialog().getByText('Continue'));
    expect(dialog().getByText('Connect Epic')).toBeTruthy();
    // The address box only behind its link (~~always drawn~~ until ADR-0055).
    expect(dialog().queryByLabelText('FHIR address')).toBeNull();
    await fireEvent.press(dialog().getByText('Type the address your EHR team gave you'));
    expect(dialog().getByPlaceholderText('Your EHR team gives you this address.')).toBeTruthy();
    await fireEvent.changeText(dialog().getByLabelText('FHIR address'), ` ${ADDRESS} `);
    expect(dialog().queryByText('Sign in')).toBeNull();
    await fireEvent.press(dialog().getByText('Sign in with Epic'));
    await waitFor(() => expect(connectOAuthProvider).toHaveBeenCalledTimes(1));
    expect(connectOAuthProvider.mock.calls[0][2]).toEqual({ credentials: { vendor: 'epic', fhirBaseUrl: ADDRESS } });
  });

  it('Not now closes the card and sends nothing', async () => {
    await draw();
    await tap('epic');
    await fireEvent.press(dialog().getByText('Not now'));
    expect(screen.queryByTestId('connection-dialog')).toBeNull();
    expect(connectOAuthProvider).not.toHaveBeenCalled();
  });

  it('athenahealth — a card and a fixed address — signs in at once after Continue, with no address', async () => {
    connectOAuthProvider.mockResolvedValue({ status: 'cancelled' });
    await draw();
    await tap('athenahealth');
    expect(dialog().getByText('Copy for your athenahealth team')).toBeTruthy();
    await fireEvent.press(dialog().getByText('Continue'));
    await waitFor(() => expect(connectOAuthProvider).toHaveBeenCalledTimes(1));
    expect(connectOAuthProvider.mock.calls[0][2]).toEqual({ credentials: { vendor: 'athenahealth' } });
  });

  it('an empty address asks for it, and nothing is sent', async () => {
    await draw();
    await tap('epic');
    await fireEvent.press(dialog().getByText('Continue'));
    await fireEvent.press(dialog().getByText('Sign in with Epic'));
    expect(await screen.findByText('Complete every credential field before connecting.')).toBeTruthy();
    expect(dialog().getByLabelText('FHIR address')).toBeTruthy();
    expect(connectOAuthProvider).not.toHaveBeenCalled();
  });

  it('while it goes the button says "Working…", the website\'s word, and nothing can be pressed twice', async () => {
    let finish: (outcome: unknown) => void = () => undefined;
    connectOAuthProvider.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    await draw();
    await epicAddress();
    await fireEvent.press(dialog().getByText('Sign in with Epic'));
    expect(await screen.findByText('Working…')).toBeTruthy();
    await fireEvent.press(dialog().getByText('Working…'));
    expect(connectOAuthProvider).toHaveBeenCalledTimes(1);
    finish({ status: 'cancelled' });
    await waitFor(() => expect(screen.queryByTestId('connection-dialog')).toBeNull());
  });

  it.each([
    ['authorize refused fhir_address_refused', 400, 'fhir_address_refused', 'Use the https address your EHR team gave you.'],
    ['authorize refused fhir_not_answering', 400, 'fhir_not_answering', "That address didn't answer as a FHIR server."],
    ['authorize refused ehr_sign_in_unsupported', 400, 'ehr_sign_in_unsupported', "That EHR doesn't offer the sign-in Autom8x uses. Ask your EHR team."],
    ['the sign-in came back no_refresh_token', 401, 'no_refresh_token', 'Your EHR team needs to allow a lasting sign-in for Autom8x. Ask them, then sign in again.'],
  ])("%s: said in the contract's words, never the platform's title; the dialog stays to try again", async (_case, status, reason, words) => {
    connectOAuthProvider.mockRejectedValue(new PlatformError('That authorization could not be completed', status, 'X', { reason }));
    await draw();
    await epicAddress();
    await fireEvent.press(dialog().getByText('Sign in with Epic'));
    expect(await screen.findByText(words)).toBeTruthy();
    expect(screen.queryByText('That authorization could not be completed')).toBeNull();
    expect(dialog().getByText('Sign in with Epic')).toBeTruthy();
  });

  it("a refusal with no words of its own keeps the platform's (credential_invalid), and a vendor signed in at once says it in its dialog", async () => {
    connectOAuthProvider.mockRejectedValue(new PlatformError('The vendor is not listed', 400, 'BAD_REQUEST', { reason: 'credential_invalid' }));
    await draw();
    await tap('epic-test');
    expect(await screen.findByText('The vendor is not listed')).toBeTruthy();
    expect(dialog().getByText('Sign in with Epic (test system)')).toBeTruthy();
  });

  it("back without the connection: the website's words; the system browser not opened: its words; closed by the person: the dialog closes and the rows are read again", async () => {
    connectOAuthProvider
      .mockResolvedValueOnce({ status: 'incomplete' })
      .mockResolvedValueOnce({ status: 'failed', message: 'This device has no browser to sign in with.' })
      .mockResolvedValueOnce({ status: 'cancelled' });
    const { connectionReads } = await draw();
    await tap('epic-test');
    expect(await screen.findByText('The connection could not be completed. Try again or contact an owner.')).toBeTruthy();
    await fireEvent.press(dialog().getByText('Sign in with Epic (test system)'));
    expect(await screen.findByText('This device has no browser to sign in with.')).toBeTruthy();
    await fireEvent.press(dialog().getByText('Sign in with Epic (test system)'));
    await waitFor(() => expect(screen.queryByTestId('connection-dialog')).toBeNull());
    await waitFor(() => expect(connectionReads()).toBe(2));
  });
});

describe('one EHR connection a workspace: Replace first (ADR-0055)', () => {
  it('another vendor while one is signed in asks first, in today\'s words; Cancel sends nothing; Replace goes on to the card and the sign-in, naming the connection it replaces', async () => {
    connectOAuthProvider.mockResolvedValue({ status: 'connected', connection: SIGNED_IN_EPIC });
    await draw([[SIGNED_IN]]);
    await tap('epic');
    expect(dialog().getByText('This workspace is signed in to another EHR address. Replace it?')).toBeTruthy();
    await fireEvent.press(dialog().getByText('Cancel'));
    expect(screen.queryByTestId('connection-dialog')).toBeNull();

    await tap('epic');
    await fireEvent.press(dialog().getByText('Replace'));
    expect(dialog().getByText('Before you sign in')).toBeTruthy();
    await fireEvent.press(dialog().getByText('Continue'));
    await fireEvent.press(dialog().getByText('Type the address your EHR team gave you'));
    await fireEvent.changeText(dialog().getByLabelText('FHIR address'), ADDRESS);
    await fireEvent.press(dialog().getByText('Sign in with Epic'));
    await waitFor(() => expect(connectOAuthProvider).toHaveBeenCalledTimes(1));
    expect(connectOAuthProvider.mock.calls[0][2]).toEqual({
      credentials: { vendor: 'epic', fhirBaseUrl: ADDRESS },
      replaceConnectionId: 'c-ehr',
    });
  });

  it('a vendor with a fixed address: Replace, then its sign-in at once, naming the connection it replaces', async () => {
    connectOAuthProvider.mockResolvedValue({ status: 'connected', connection: SIGNED_IN });
    await draw([[SIGNED_IN_EPIC]]);
    await tap('epic-test');
    expect(connectOAuthProvider).not.toHaveBeenCalled();
    await fireEvent.press(dialog().getByText('Replace'));
    await waitFor(() => expect(connectOAuthProvider).toHaveBeenCalledTimes(1));
    expect(connectOAuthProvider.mock.calls[0][2]).toEqual({ credentials: { vendor: 'epic-test' }, replaceConnectionId: 'c-ehr' });
  });

  it('a connection whose vendor is unknown is another: a vendor\'s Connect asks Replace first', async () => {
    await draw([[{ ...SIGNED_IN, vendor: undefined }]]);
    await tap('epic-test');
    expect(dialog().getByText('This workspace is signed in to another EHR address. Replace it?')).toBeTruthy();
    expect(connectOAuthProvider).not.toHaveBeenCalled();
  });

  it("its own vendor needing a new sign-in says \"Sign in again\": no Replace, no card, at once; an OAuth provider needing attention beside it still says Reconnect", async () => {
    connectOAuthProvider.mockResolvedValue({ status: 'cancelled' });
    await draw([[SIGN_IN_AGAIN, QUICKBOOKS_ATTENTION]], [EHR, QUICKBOOKS]);
    expect(row('epic-test').getByText('Needs attention')).toBeTruthy();
    expect(within(screen.getByTestId('connection-action-ehr-fhir-epic-test')).getByText('Sign in again')).toBeTruthy();
    expect(screen.getByLabelText('Sign in again Epic (test system)')).toBeTruthy();
    expect(within(screen.getByTestId('connection-action-quickbooks')).getByText('Reconnect')).toBeTruthy();
    expectEveryConnectionMarked();

    await tap('epic-test');
    await waitFor(() => expect(connectOAuthProvider).toHaveBeenCalledTimes(1));
    expect(connectOAuthProvider.mock.calls[0][2]).toEqual({ credentials: { vendor: 'epic-test' } });
    expect(screen.queryByText(/Replace it\?/u)).toBeNull();
  });

  it('a 409 account_mismatch that still comes (the rows were stale) asks "Replace it?" on the sign-in; Replace begins again naming the connection; a changed address takes the offer back', async () => {
    connectOAuthProvider
      .mockRejectedValueOnce(new PlatformError('Conflict', 409, 'CONFLICT', { reason: 'account_mismatch' }))
      .mockRejectedValueOnce(new PlatformError('Conflict', 409, 'CONFLICT', { reason: 'account_mismatch' }))
      .mockResolvedValueOnce({ status: 'connected', connection: SIGNED_IN_EPIC });
    await draw([[{ ...SIGN_IN_AGAIN, vendor: 'epic' }]]);
    await tap('epic');
    await fireEvent.press(dialog().getByText('Type the address your EHR team gave you'));
    await fireEvent.changeText(dialog().getByLabelText('FHIR address'), ADDRESS);
    await fireEvent.press(dialog().getByText('Sign in with Epic'));
    expect(await screen.findByText('This workspace is signed in to another EHR address. Replace it?')).toBeTruthy();
    await fireEvent.changeText(dialog().getByLabelText('FHIR address'), `${ADDRESS}/`);
    expect(dialog().queryByText('Replace')).toBeNull();
    expect(dialog().queryByText(/Replace it\?/u)).toBeNull();

    await fireEvent.press(dialog().getByText('Sign in with Epic'));
    await fireEvent.press(await screen.findByText('Replace'));
    await waitFor(() => expect(connectOAuthProvider).toHaveBeenCalledTimes(3));
    expect(connectOAuthProvider.mock.calls[2][2]).toEqual({
      credentials: { vendor: 'epic', fhirBaseUrl: `${ADDRESS}/` },
      replaceConnectionId: 'c-ehr',
    });
  });

  it('a Replace refused because the connection changed (another 409): its words, and Refresh connections reads the rows again', async () => {
    connectOAuthProvider.mockRejectedValueOnce(
      new PlatformError('The connection changed before replacement began', 409, 'CONFLICT', { reason: 'stale_connection' }),
    );
    const { connectionReads } = await draw([[SIGNED_IN_EPIC]]);
    await tap('epic-test');
    await fireEvent.press(dialog().getByText('Replace'));
    expect(await screen.findByText('The connection changed before replacement began')).toBeTruthy();
    expect(connectionReads()).toBe(1);
    await fireEvent.press(dialog().getByText('Refresh connections'));
    await waitFor(() => expect(connectionReads()).toBe(2));
    expect(screen.queryByTestId('connection-dialog')).toBeNull();
  });

  it('a mismatch whose connection these rows do not hold: the refusal without the question, and Refresh connections reads them again', async () => {
    connectOAuthProvider.mockRejectedValueOnce(new PlatformError('Conflict', 409, 'CONFLICT', { reason: 'account_mismatch' }));
    const { connectionReads } = await draw([[], [SIGNED_IN]]);
    await tap('epic-test');
    expect(await screen.findByText('This workspace is signed in to another EHR address.')).toBeTruthy();
    expect(screen.queryByText(/Replace it\?/u)).toBeNull();
    await fireEvent.press(dialog().getByText('Refresh connections'));
    await waitFor(() => expect(connectionReads()).toBe(2));
  });
});
