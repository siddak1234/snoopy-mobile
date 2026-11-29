import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import React from 'react';

import WorkflowDetailScreen from '@/app/(tabs)/flows/detail';
import SetupScreen from '@/app/(tabs)/flows/setup';
import type { Subscription } from '@/lib/platform/automations';
import type { CatalogEntry, Connection } from '@/lib/platform/catalog';
import type { ConnectionProvider } from '@/lib/platform/connections';
import { PlatformError } from '@/lib/platform/problem';
import { resetSnapshot } from '@/lib/platform/snapshot';
import { expectEveryConnectionMarked } from '@/test/connection-marks';
import { fakePlatform } from '@/test/fake-platform';
import { TEST_WORKSPACE, invoiceProcessingV4Entry, planSubscriptionsPayload, recipientsPayload, sessionAs } from '@/test/platform';
import { mockRouter, renderWithProviders, setMockParams } from '@/test/render';

jest.mock('@/lib/platform/client', () => ({
  platformOperation: jest.fn(),
  newIdempotencyKey: jest.fn(() => 'key'),
}));
// The sign-in's hand-off is `platform-mutations.test.ts`'s; here, what it came back with.
jest.mock('@/lib/platform/connections', () => ({
  ...jest.requireActual('@/lib/platform/connections'),
  connectOAuthProvider: jest.fn(),
}));
const { platformOperation } = jest.requireMock('@/lib/platform/client');
const { connectOAuthProvider } = jest.requireMock('@/lib/platform/connections');

/**
 * Round 22 (backend ADR-0053 "As built" 3, ADR-0054): a flow started by an
 * upload or by its clinic's EHR declares the EHR an OPTIONAL connection, and
 * its setup a connection field that chooses it — the hook starts the flow
 * only for a setup that chose it. ICD-10 Code Check v6 is that shape: the
 * fixture below is its manifest's
 * (`snoopy-automations/manifests/icd10-code-check.v6.json`, branch
 * round-22/icd10-v6) — its connections,
 * its four sections, and its setup, the field verbatim (`providers:
 * ["ehr-fhir"]`, in "Connections", "Your EHR"), the specialties' 695 options
 * cut to two. It is drawn by the existing connection field and saved as any
 * vendor choice is. Since Round 22's four EHRs (backend ADR-0055) its rows are
 * the EHR's vendors (`vendorChoices`), each its mark, its label, its state,
 * then None — never "EHR"; the saved choice stays the provider, `ehr-fhir`,
 * and a flow uses only the EHR chosen in it, or None. A vendor not signed in
 * to is signed in to on Set up itself, in its connect dialog, and comes back
 * chosen (the session's parity decision D4).
 */

const ADDRESS = 'https://fhir.clinic.example/api/FHIR/R4';
const EHR: ConnectionProvider = {
  providerId: 'ehr-fhir',
  displayName: 'EHR',
  description: 'Reads and writes visit notes in your EHR, once someone at your clinic signs in.',
  icon: 'FirstAid',
  scopes: ['openid', 'fhirUser', 'offline_access'],
  authType: 'smart-launch',
  credentialFields: [{ name: 'fhirBaseUrl', label: 'FHIR address', secret: false, help: 'Your EHR team gives you this address.' }],
  // As the platform lists it today (ADR-0055, "What is held now"): Epic's test system alone available.
  vendors: [{ id: 'epic-test', label: 'Epic (test system)', icon: 'EpicLogo', test: true, fhirBaseUrl: 'https://fhir.epic.example/api/FHIR/R4' }],
  vendorChoices: [
    { id: 'epic-test', label: 'Epic (test system)', icon: 'EpicLogo', available: true },
    { id: 'epic', label: 'Epic', icon: 'EpicLogo', available: false },
    { id: 'oracle-health', label: 'Oracle Health', icon: 'OracleHealthLogo', available: false },
    { id: 'eclinicalworks', label: 'eClinicalWorks', icon: 'EClinicalWorksLogo', available: false },
    { id: 'athenahealth', label: 'athenahealth', icon: 'AthenahealthLogo', available: false },
  ],
};
/** Epic's live entry held too, with its card: a vendor with steps before its sign-in. */
const EHR_WITH_EPIC: ConnectionProvider = {
  ...EHR,
  vendors: [
    ...EHR.vendors!,
    {
      id: 'epic',
      label: 'Epic',
      icon: 'EpicLogo',
      card: { title: 'Before you sign in', steps: ['Your Epic team downloads Autom8x Code Check.'], copy: 'Download it.' },
    },
  ],
  vendorChoices: EHR.vendorChoices!.map((choice) => (choice.id === 'epic' ? { ...choice, available: true } : choice)),
};
const SIGNED_IN: Connection = {
  id: 'c-ehr',
  providerId: 'ehr-fhir',
  workspaceId: TEST_WORKSPACE,
  externalAccount: { displayName: 'fhir.clinic.example' },
  status: 'connected',
  requiredScopes: [],
  grantedScopes: [],
  usedByCount: 0,
  vendor: 'epic-test',
};

/** ICD-10 Code Check v6, as the catalog projects its manifest. */
function v6Entry(): CatalogEntry {
  return {
    ...invoiceProcessingV4Entry(),
    templateId: 'icd10-code-check',
    name: 'ICD-10 Code Check',
    description: "Checks each visit's diagnosis codes against its note. You accept or deny each change. For doctors and coders. Test charts only for now.",
    category: 'Healthcare',
    version: 6,
    healthData: true,
    requiredConnections: [
      { providerId: 'nppes', displayName: 'NPI Registry', purpose: 'Reads your specialties from your NPI when none are picked.', optional: false },
      {
        providerId: 'ehr-fhir',
        displayName: 'EHR',
        purpose:
          "Optional. Reads a visit's notes when its chart opens, to suggest codes. After your review of an upload, adds a note with the codes you approved to the visit.",
        optional: true,
      },
    ],
    setupSections: [
      { id: 'npi', title: 'NPI' },
      { id: 'specialty', title: 'Specialty' },
      { id: 'connections', title: 'Connections' },
      { id: 'improvement', title: 'Continuous improvement' },
    ],
    setup: [
      {
        section: 'rules',
        sectionId: 'npi',
        key: 'npi',
        title: 'NPI',
        description: 'Fills your specialties when none are picked. Optional.',
        example: '10 digits, e.g. 1234567893',
        control: 'text',
        required: false,
        group: 'check',
      },
      {
        section: 'rules',
        sectionId: 'specialty',
        key: 'specialties',
        title: 'Specialties',
        description: 'The specialties your clinic treats. Their codes are listed first when a code is picked.',
        control: 'select',
        options: [
          { value: '207K00000X', label: 'Allergy & Immunology Physician', group: 'Allopathic & Osteopathic Physicians' },
          { value: '207KA0200X', label: 'Allergy Physician', group: 'Allopathic & Osteopathic Physicians' },
        ],
        multiple: true,
        required: false,
        group: 'check',
      },
      {
        section: 'connections',
        sectionId: 'connections',
        key: 'ehr',
        title: 'Your EHR',
        description:
          "Optional. Pick your EHR to suggest codes when a visit's chart opens, and to add a note with your approved codes to each uploaded visit.",
        control: 'connection',
        providers: ['ehr-fhir'],
        defaultValue: 'none',
        required: false,
      },
      {
        section: 'rules',
        sectionId: 'improvement',
        key: 'learn',
        title: "Learn from this clinic's reviews",
        description:
          'On by default. Each accepted or denied change, without names, numbers or dates, guides later picks. Turn it off to stop and clear what was learned.',
        control: 'toggle',
        defaultValue: true,
        required: false,
        group: 'check',
      },
    ],
  };
}

const DRAFT: Subscription = {
  ...planSubscriptionsPayload().subscriptions[0]!,
  id: 'icd-1',
  templateId: 'icd10-code-check',
  templateVersion: 6,
  status: 'draft',
  config: {},
  unmetConnections: [],
  setup: v6Entry().setup,
  setupSections: v6Entry().setupSections,
  triggerKind: 'manual',
  projectId: null,
};

const ADD = 'POST /v1/workspaces/{workspaceId}/subscriptions';
const CONNECTIONS = 'GET /v1/workspaces/{workspaceId}/connections';
const PATCH = 'PATCH /v1/workspaces/{workspaceId}/subscriptions/{subscriptionId}';

function routeSetup(
  fake: ReturnType<typeof fakePlatform>,
  connections: Connection[],
  entry: CatalogEntry = v6Entry(),
  ehr: ConnectionProvider = EHR,
) {
  let held: Subscription[] = [];
  const workspace = { connections };
  fake.always('GET /v1/workspaces/{workspaceId}/automations', { automations: [entry], categories: ['All', 'Healthcare'] });
  fake.always('GET /v1/connections/providers', {
    providers: [ehr],
    publicProviders: [{ providerId: 'nppes', displayName: 'NPI Registry', description: 'Looks up a clinician by NPI.', icon: 'IdentificationCard' }],
  });
  fake.always(CONNECTIONS, () => ({ connections: workspace.connections }));
  fake.always('GET /v1/workspaces/{workspaceId}/projects', { projects: [] });
  fake.always('GET /v1/workspaces/{workspaceId}/subscriptions', () => ({ subscriptions: held }));
  // The workspace accepted the health data agreement already: Turn on is not held for it.
  fake.always('GET /v1/workspaces/{workspaceId}/agreements/health-data', {
    kind: 'health-data',
    current: { version: 1, sha256: 'a'.repeat(64) },
    acceptance: {
      id: '00000000-0000-4000-8000-0000000000d1',
      kind: 'health-data',
      version: 1,
      signerName: 'Dana Reyes',
      signerTitle: 'Practice manager',
      acceptedAt: '2026-11-04T12:00:00Z',
    },
  });
  fake.always(ADD, () => {
    held = [DRAFT];
    return { subscription: DRAFT };
  });
  fake.always(PATCH, { subscription: { ...DRAFT, status: 'live' } });
  /** What the workspace holds from now on: what a sign-in made. */
  return { hold: (next: Connection[]) => (workspace.connections = next) };
}

async function openSetup() {
  setMockParams({ template: 'icd10-code-check' });
  await renderWithProviders(<SetupScreen />, sessionAs('owner'));
  await screen.findByText('Set up ICD-10 Code Check');
}

beforeEach(() => {
  resetSnapshot();
  platformOperation.mockReset();
  connectOAuthProvider.mockReset();
  mockRouter.push.mockReset();
});

/** The EHR's row on Set up's field. */
const ehrField = () => within(screen.getByTestId('setup-vendor-ehr'));
const signInForm = () => within(screen.getByTestId('connection-dialog'));

describe("a flow's optional EHR connection field (the v6 shape)", () => {
  it('is drawn in the section its manifest names — "3 · CONNECTIONS" — by the existing connection field: the EHR and None, None chosen; Turn on saves None', async () => {
    const fake = fakePlatform(platformOperation);
    routeSetup(fake, []);
    await openSetup();
    expect(screen.getAllByText(/^\d+ · /u).map((label) => label.props.children)).toEqual(
      expect.arrayContaining(['1 · NPI', '2 · SPECIALTY', '3 · CONNECTIONS', '4 · CONTINUOUS IMPROVEMENT']),
    );
    // The public NPI Registry asks for nothing, and the optional EHR is no account owed: no CONNECT step.
    expect(screen.queryByTestId('setup-connect')).toBeNull();
    const field = within(within(screen.getByTestId('setup-section-3')).getByTestId('setup-vendor-ehr'));
    // Its vendors' rows, each its mark then its label then its state, and None — never "EHR".
    expect(field.queryByText('EHR')).toBeNull();
    expectEveryConnectionMarked();
    expect(within(field.getByTestId('vendor-ehr-fhir-epic-test')).getByText('Epic (test system)')).toBeTruthy();
    expect(within(field.getByTestId('vendor-ehr-fhir-epic-test')).getByText('Not connected')).toBeTruthy();
    for (const vendor of ['epic', 'oracle-health', 'eclinicalworks', 'athenahealth']) {
      const row = field.getByTestId(`vendor-ehr-fhir-${vendor}`);
      expect([vendor, within(row).getByText('Not available yet')]).toBeTruthy();
      // No choice: not available yet.
      expect([vendor, row.props.accessibilityState]).toEqual([vendor, { selected: false, disabled: true }]);
    }
    expect(field.getByText('None')).toBeTruthy();
    expect(field.getByTestId('vendor-chosen-none')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('setup-turn-on'));
    await waitFor(() => expect(fake.to(PATCH)).toHaveLength(1));
    expect(fake.to(PATCH)[0]!.body).toMatchObject({ config: { ehr: 'none' }, status: 'live' });
  });

  it("chooses only among the connections it names (`providers`): another optional connection of the flow is not the EHR field's", async () => {
    const fake = fakePlatform(platformOperation);
    const entry = v6Entry();
    entry.requiredConnections = [
      ...entry.requiredConnections,
      { providerId: 'google-drive', displayName: 'Google Drive', purpose: 'Saves each review to a folder.', optional: true },
    ];
    routeSetup(fake, [], entry);
    await openSetup();
    expect(ehrField().getByTestId('vendor-ehr-fhir-epic-test')).toBeTruthy();
    expect(ehrField().queryByTestId('vendor-google-drive')).toBeNull();
    expect(ehrField().queryByText('Google Drive')).toBeNull();
  });

  it("a signed-in EHR is its vendor's row, chosen at a tap and saved as the choice — the clinic's host on its row", async () => {
    const fake = fakePlatform(platformOperation);
    routeSetup(fake, [SIGNED_IN]);
    await openSetup();
    expect(within(ehrField().getByTestId('vendor-ehr-fhir-epic-test')).getByText('fhir.clinic.example')).toBeTruthy();
    await fireEvent.press(ehrField().getByTestId('vendor-ehr-fhir-epic-test'));
    expect(ehrField().getByTestId('vendor-chosen-ehr-fhir-epic-test')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('setup-turn-on'));
    await waitFor(() => expect(fake.to(PATCH)).toHaveLength(1));
    expect(fake.to(PATCH)[0]!.body).toMatchObject({ config: { ehr: 'ehr-fhir' }, status: 'live' });
  });

  it("a vendor not signed in to signs in here, on Set up — Epic's test system at once, its fixed address — and comes back to this Set up with it chosen and its host on its row (D4)", async () => {
    const fake = fakePlatform(platformOperation);
    const workspace = routeSetup(fake, []);
    connectOAuthProvider.mockImplementation(async () => {
      workspace.hold([SIGNED_IN]);
      return { status: 'connected', connection: SIGNED_IN };
    });
    await openSetup();
    const reads = fake.to(CONNECTIONS).length;
    await fireEvent.press(ehrField().getByTestId('vendor-ehr-fhir-epic-test'));
    // Nowhere else to go: the sign-in is over this Set up.
    expect(mockRouter.push).not.toHaveBeenCalled();

    await waitFor(() => expect(screen.queryByTestId('connection-dialog')).toBeNull());
    expect(connectOAuthProvider).toHaveBeenCalledWith(TEST_WORKSPACE, EHR, { credentials: { vendor: 'epic-test' } });
    await waitFor(() => expect(fake.to(CONNECTIONS).length).toBeGreaterThan(reads));
    expect(await within(screen.getByTestId('setup-vendor-ehr')).findByText('fhir.clinic.example')).toBeTruthy();
    expect(ehrField().getByTestId('vendor-chosen-ehr-fhir-epic-test')).toBeTruthy();
    expect(mockRouter.push).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByTestId('setup-turn-on'));
    await waitFor(() => expect(fake.to(PATCH)).toHaveLength(1));
    expect(fake.to(PATCH)[0]!.body).toMatchObject({ config: { ehr: 'ehr-fhir' }, status: 'live' });
  });

  it("Not now closes a vendor's card and chooses nothing; the EHR's page closed by the person closes it too, reads the connections again and chooses nothing", async () => {
    const fake = fakePlatform(platformOperation);
    routeSetup(fake, [], v6Entry(), EHR_WITH_EPIC);
    connectOAuthProvider.mockResolvedValue({ status: 'cancelled' });
    await openSetup();
    await fireEvent.press(ehrField().getByTestId('vendor-ehr-fhir-epic'));
    expect(signInForm().getByText('Before you sign in')).toBeTruthy();
    await fireEvent.press(signInForm().getByText('Not now'));
    expect(screen.queryByTestId('connection-dialog')).toBeNull();
    expect(connectOAuthProvider).not.toHaveBeenCalled();
    expect(ehrField().getByTestId('vendor-chosen-none')).toBeTruthy();

    const reads = fake.to(CONNECTIONS).length;
    await fireEvent.press(ehrField().getByTestId('vendor-ehr-fhir-epic'));
    await fireEvent.press(signInForm().getByText('Continue'));
    await fireEvent.press(signInForm().getByText('Type the address your EHR team gave you'));
    await fireEvent.changeText(signInForm().getByLabelText('FHIR address'), ADDRESS);
    await fireEvent.press(signInForm().getByText('Sign in with Epic'));
    await waitFor(() => expect(screen.queryByTestId('connection-dialog')).toBeNull());
    await waitFor(() => expect(fake.to(CONNECTIONS).length).toBeGreaterThan(reads));
    expect(ehrField().getByTestId('vendor-chosen-none')).toBeTruthy();
    expect(mockRouter.push).not.toHaveBeenCalled();
  });

  it('a sign-in Replace cannot answer (another 409): Refresh connections closes the form and reads the connections again', async () => {
    const fake = fakePlatform(platformOperation);
    routeSetup(fake, []);
    connectOAuthProvider.mockRejectedValue(new PlatformError('The connection changed before replacement began', 409, 'CONFLICT', { reason: 'stale_connection' }));
    await openSetup();
    await fireEvent.press(ehrField().getByTestId('vendor-ehr-fhir-epic-test'));
    expect(await screen.findByText('The connection changed before replacement began')).toBeTruthy();
    const reads = fake.to(CONNECTIONS).length;
    await fireEvent.press(signInForm().getByText('Refresh connections'));
    expect(screen.queryByTestId('connection-dialog')).toBeNull();
    await waitFor(() => expect(fake.to(CONNECTIONS).length).toBeGreaterThan(reads));
    expect(ehrField().getByTestId('vendor-chosen-none')).toBeTruthy();
  });

  it.each([
    ['names its vendor', 'epic-test', 'Connect Epic (test system) first.'],
    ['made before the platform kept its vendor, keeps the flow\'s name', undefined, 'Connect EHR first.'],
  ])('an EHR the flow cannot run without, needing a new sign-in, whose connection %s: Turn on says it in those words and sends nothing', async (_case, vendor, words) => {
    const fake = fakePlatform(platformOperation);
    const entry = v6Entry();
    // No field chooses it: an account the flow cannot run without.
    entry.setup = entry.setup.filter((field) => field.control !== 'connection');
    routeSetup(fake, [{ ...SIGNED_IN, status: 'reauthorization-required', errorCode: 'no_refresh_token', vendor }], entry);
    await openSetup();
    await fireEvent.press(screen.getByTestId('setup-turn-on'));
    expect(await screen.findByText(words)).toBeTruthy();
    expect(fake.to(ADD)).toHaveLength(0);
    expect(fake.to(PATCH)).toHaveLength(0);
  });

  it('an EHR a draft is still owed that the catalog does not name (`unmetConnections`), its connection signed in to a vendor: Turn on names that vendor', async () => {
    const fake = fakePlatform(platformOperation);
    const entry = v6Entry();
    entry.requiredConnections = entry.requiredConnections.filter((connection) => connection.providerId !== 'ehr-fhir');
    entry.setup = entry.setup.filter((field) => field.control !== 'connection');
    routeSetup(fake, [{ ...SIGNED_IN, status: 'reauthorization-required', errorCode: 'no_refresh_token' }], entry);
    fake.always('GET /v1/workspaces/{workspaceId}/subscriptions', {
      subscriptions: [{ ...DRAFT, setup: entry.setup, unmetConnections: ['ehr-fhir'] }],
    });
    await openSetup();
    await fireEvent.press(screen.getByTestId('setup-turn-on'));
    expect(await screen.findByText('Connect Epic (test system) first.')).toBeTruthy();
    expect(fake.to(PATCH)).toHaveLength(0);
  });

  it("one EHR a workspace: another vendor while one is signed in asks Replace first, in today's words, and goes on naming the connection it replaces", async () => {
    const fake = fakePlatform(platformOperation);
    routeSetup(fake, [SIGNED_IN], v6Entry(), EHR_WITH_EPIC);
    connectOAuthProvider.mockResolvedValue({ status: 'cancelled' });
    await openSetup();
    await fireEvent.press(ehrField().getByTestId('vendor-ehr-fhir-epic'));
    expect(signInForm().getByText('This workspace is signed in to another EHR address. Replace it?')).toBeTruthy();
    await fireEvent.press(signInForm().getByText('Replace'));
    await fireEvent.press(signInForm().getByText('Continue'));
    await fireEvent.press(signInForm().getByText('Type the address your EHR team gave you'));
    await fireEvent.changeText(signInForm().getByLabelText('FHIR address'), ADDRESS);
    await fireEvent.press(signInForm().getByText('Sign in with Epic'));
    await waitFor(() => expect(connectOAuthProvider).toHaveBeenCalledTimes(1));
    expect(connectOAuthProvider.mock.calls[0][2]).toEqual({
      credentials: { vendor: 'epic', fhirBaseUrl: ADDRESS },
      replaceConnectionId: 'c-ehr',
    });
  });
});

/**
 * Round 22's four EHRs (backend ADR-0055): wherever a connection is named, one
 * that names its vendor is that vendor — "Epic (test system)", not the flow's
 * "EHR" — which fixes ICD-10 v6 with no new flow version; one made before the
 * platform kept it (no `vendor`) keeps the flow's name.
 */
describe("the flow's page names its EHR by the vendor signed in to (ADR-0055)", () => {
  const LIVE: Subscription = { ...DRAFT, status: 'live', config: { ehr: 'ehr-fhir' } };

  function routeFlow(connection: Connection, flow: Subscription = LIVE) {
    const fake = fakePlatform(platformOperation);
    const counts = { total: 0, pending: 0, running: 0, held: 0, succeeded: 0, failed: 0, cancelled: 0 };
    fake.always('GET /v1/workspaces/{workspaceId}/automations', { automations: [v6Entry()], categories: ['All', 'Healthcare'] });
    fake.always('GET /v1/workspaces/{workspaceId}/subscriptions', (sent) => ({
      subscriptions: sent.query?.status === 'archived' ? [] : [flow],
    }));
    fake.always('GET /v1/workspaces/{workspaceId}/subscriptions/{subscriptionId}', { subscription: flow });
    fake.always('GET /v1/workspaces/{workspaceId}/run-stats', { workspace: counts, subscriptions: [] });
    fake.always('GET /v1/connections/providers', { providers: [EHR] });
    fake.always('GET /v1/workspaces/{workspaceId}/projects', { projects: [] });
    fake.always('GET /v1/workspaces/{workspaceId}/project-directory', { projects: [] });
    fake.always(CONNECTIONS, { connections: [connection] });
    fake.always('GET /v1/workspaces/{workspaceId}/subscriptions/{subscriptionId}/email-recipients', recipientsPayload());
    setMockParams({ flow: flow.id });
  }

  it("an EHR signed in to a vendor: the setting step's row is that vendor — its label, Epic's mark named \"Epic\" — never the flow's \"EHR\" or its icon", async () => {
    // The EHR field in the step "2 · Connect integration" (`group`), so the step draws its row.
    const setup = v6Entry().setup.map((field) => (field.key === 'ehr' ? { ...field, group: 'connect' } : field));
    routeFlow(SIGNED_IN, { ...LIVE, setup });
    await renderWithProviders(<WorkflowDetailScreen />, sessionAs('owner'));
    const row = within(await screen.findByTestId('flow-vendor-ehr'));
    expect(row.getByText('Epic (test system)')).toBeTruthy();
    expect(row.getByText('Connected')).toBeTruthy();
    expect(row.queryByText('EHR')).toBeNull();
    expect(screen.getByTestId('flow-vendor-mark-ehr').props.accessibilityLabel).toBe('Epic');
    expectEveryConnectionMarked();
  });

  it.each([
    ['names its vendor', 'epic-test', 'Connect Epic (test system) first.'],
    ['made before the platform kept its vendor, keeps the provider\'s name', undefined, 'Connect EHR first.'],
  ])('an EHR the flow cannot run without, needing a new sign-in, whose connection %s, is owed in those words', async (_case, vendor, words) => {
    // No field chooses it: an account the flow is owed, said with Settings › Connections' link.
    const setup = v6Entry().setup.filter((field) => field.control !== 'connection');
    routeFlow({ ...SIGNED_IN, status: 'reauthorization-required', errorCode: 'no_refresh_token', vendor }, { ...LIVE, setup, config: {}, unmetConnections: ['ehr-fhir'] });
    await renderWithProviders(<WorkflowDetailScreen />, sessionAs('owner'));
    expect((await screen.findByTestId('flow-owed')).props.children).toBe(words);
  });

  it.each([
    ['names its vendor', 'epic-test', 'Connect Epic (test system) first, or choose None.'],
    ['made before the platform kept its vendor, keeps the flow\'s name', undefined, 'Connect EHR first, or choose None.'],
  ])('an EHR needing a new sign-in, whose connection %s, is owed in those words', async (_case, vendor, words) => {
    routeFlow({ ...SIGNED_IN, status: 'reauthorization-required', errorCode: 'no_refresh_token', vendor });
    await renderWithProviders(<WorkflowDetailScreen />, sessionAs('owner'));
    expect((await screen.findByTestId('flow-vendor-owed')).props.children).toBe(words);
  });
});
