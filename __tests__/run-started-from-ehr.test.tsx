import { screen, within } from '@testing-library/react-native';
import React from 'react';

import ActivityScreen from '@/app/(tabs)/activity/index';
import RunScreen from '@/app/(tabs)/activity/run';
import RunDetailsScreen from '@/app/(tabs)/activity/run-details';
import type { Subscription } from '@/lib/platform/automations';
import type { Run } from '@/lib/platform/runs';
import type { Connection, ConnectionProvider } from '@/lib/platform/catalog';
import { resetSnapshot } from '@/lib/platform/snapshot';
import { catalogIndex, providerNameIn, startedFromEhr, toRunFacts, toRunRow } from '@/lib/view/runs';
import { fakePlatform } from '@/test/fake-platform';
import {
  TEST_WORKSPACE,
  approvalsPayload,
  catalogPayload,
  flowCatalogPayload,
  invoiceProcessingV4Entry,
  planSubscriptionsPayload,
  routePlatform,
  runDetailPayload,
  runsPayload,
  signedInSession,
} from '@/test/platform';
import { renderWithProviders, setMockParams } from '@/test/render';

jest.mock('@/lib/platform/client', () => ({
  platformOperation: jest.fn(),
  newIdempotencyKey: jest.fn((prefix: string) => `${prefix}-key`),
}));
const { platformOperation } = jest.requireMock('@/lib/platform/client');

/**
 * Round 22 (backend ADR-0053): a run carries `startedBy`, which of its flow's
 * ways to start started it. One a clinic's EHR started (`provider-event`, a
 * CDS Hooks call) says so in plain words — "Started from your EHR", the
 * session's — on its Activity row and as its run page's own line over the
 * body, as the website's; Run details' Trigger keeps its origin's words, so a
 * follow-on run is still "After approval" (the session's parity decision D5).
 * Every other way, and a run made before the platform kept it, says what it
 * said.
 */

const at = new Date(2026, 10, 25, 9, 5).toISOString();
const base: Run = { ...runsPayload().runs[0]!, id: 'run-ehr', createdAt: at, updatedAt: at, origin: 'trigger' };

beforeEach(() => {
  platformOperation.mockReset();
});

describe('a run its EHR started', () => {
  it('says "Started from your EHR" on its Activity row, between when and the run', async () => {
    routePlatform(platformOperation, {
      '/automations': flowCatalogPayload(),
      '/runs': { runs: [{ ...base, startedBy: 'provider-event' }, { ...base, id: 'run-manual', startedBy: 'manual' }] },
      '/approvals': { approvals: [] },
    });
    await renderWithProviders(<ActivityScreen />, signedInSession);
    const row = within(await screen.findByTestId('activity-row-run-ehr'));
    expect(row.getByText('Nov 25, 2026, 9:05 AM · Started from your EHR · Run run-ehr')).toBeTruthy();
    const manual = within(screen.getByTestId('activity-row-run-manual'));
    expect(manual.getByText('Nov 25, 2026, 9:05 AM · Run run-manual')).toBeTruthy();
    expect(manual.queryByText(/EHR/u)).toBeNull();
  });

  /** One run's reads, the run as given. */
  function routeRun(run: Partial<Run>) {
    const fake = fakePlatform(platformOperation);
    const detail = runDetailPayload('run-0');
    fake.always('GET /v1/workspaces/{workspaceId}/automations', catalogPayload());
    fake.always('GET /v1/workspaces/{workspaceId}/approvals', { approvals: [] });
    fake.always('GET /v1/workspaces/{workspaceId}/runs/{runId}', { ...detail, run: { ...detail.run, ...run } });
    setMockParams({ runId: 'run-0' });
  }

  it("keeps its origin's words as its Trigger on Run details — a follow-on run is still \"After approval\" — and says the EHR nowhere there", async () => {
    routeRun({ startedBy: 'provider-event', origin: 'approval-continuation' });
    await renderWithProviders(<RunDetailsScreen />, signedInSession);
    const trigger = within(await screen.findByTestId('run-fact-Trigger'));
    expect(trigger.getByText('After approval')).toBeTruthy();
    expect(screen.queryByText('Started from your EHR')).toBeNull();
  });

  it('says it on its run page, its own line over the body', async () => {
    routeRun({ startedBy: 'provider-event', origin: 'approval-continuation' });
    await renderWithProviders(<RunScreen />, signedInSession);
    expect((await screen.findByTestId('run-started-by')).props.children).toBe('Started from your EHR');
    expect(screen.getAllByText('Started from your EHR')).toHaveLength(1);
  });

  it('a run any other way started has no such line on its page', async () => {
    routeRun({ startedBy: 'manual' });
    await renderWithProviders(<RunScreen />, signedInSession);
    await screen.findByTestId('run-blocks');
    expect(screen.queryByTestId('run-started-by')).toBeNull();
    expect(screen.queryByText('Started from your EHR')).toBeNull();
  });

  it.each([
    ['a person', 'manual' as const, 'Triggered'],
    ['a schedule', 'schedule' as const, 'Triggered'],
    ['a webhook', 'webhook' as const, 'Triggered'],
    ['a run made before the platform kept it', undefined, 'Triggered'],
  ])('started by %s, nothing new: its row and its Trigger as before', (_case, startedBy, trigger) => {
    const run: Run = { ...base, ...(startedBy ? { startedBy } : {}) };
    expect(startedFromEhr(run)).toBe(false);
    expect(toRunRow(run, catalogIndex([])).stamp).toBe('Nov 25, 2026, 9:05 AM · Run run-ehr');
    expect(toRunFacts(run).find((fact) => fact.label === 'Trigger')?.value).toBe(trigger);
  });

  it("its EHR's start leaves Trigger its origin's: Triggered, or After approval", () => {
    const started: Run = { ...base, startedBy: 'provider-event' };
    const followOn: Run = { ...started, origin: 'approval-continuation' };
    expect(toRunFacts(started).find((fact) => fact.label === 'Trigger')?.value).toBe('Triggered');
    expect(toRunFacts(followOn).find((fact) => fact.label === 'Trigger')?.value).toBe('After approval');
  });
});

/**
 * Round 22's four EHRs (backend ADR-0055): a run's page names a connection —
 * a setting step's line, an approval a disconnect expired — by the vendor the
 * workspace's connection signed in to, from the providers and connections read
 * beside the run (`useRunDetail`): "Epic (test system)", not the flow's "EHR".
 * Unread, or a connection with no vendor, the catalog's name, as before.
 */
describe("a run's page names its EHR by the vendor signed in to", () => {
  const entry = { requiredConnections: [{ providerId: 'ehr-fhir', displayName: 'EHR', purpose: 'Reads visit notes.', optional: true }] };
  const ehr = {
    providerId: 'ehr-fhir',
    displayName: 'EHR',
    description: 'Reads and writes visit notes in your EHR.',
    icon: 'FirstAid',
    scopes: [],
    authType: 'smart-launch',
    vendorChoices: [{ id: 'epic-test', label: 'Epic (test system)', icon: 'EpicLogo', available: true }],
  } as ConnectionProvider;
  const connection = {
    id: 'c-ehr',
    providerId: 'ehr-fhir',
    workspaceId: 'w',
    externalAccount: { displayName: 'fhir.epic.example' },
    status: 'connected',
    requiredScopes: [],
    grantedScopes: [],
    usedByCount: 0,
    vendor: 'epic-test',
  } as Connection;

  it('its vendor when its connection names one; else the catalog\'s name; unread, the catalog\'s name', () => {
    expect(providerNameIn(entry, 'ehr-fhir', { providers: [ehr], connections: [connection] })).toBe('Epic (test system)');
    expect(providerNameIn(entry, 'ehr-fhir', { providers: [ehr], connections: [{ ...connection, vendor: undefined }] })).toBe('EHR');
    expect(providerNameIn(entry, 'ehr-fhir', null)).toBe('EHR');
    expect(providerNameIn(entry, 'ehr-fhir')).toBe('EHR');
    // Any other provider: as the catalog names it.
    expect(providerNameIn(entry, 'quickbooks', { providers: [ehr], connections: [connection] })).toBe('quickbooks');
  });

  it("on the page: a held run's setting step says \"Epic (test system)\", and so does its approval a disconnect expired", async () => {
    resetSnapshot();
    // Invoice Processing v4's shape, its step 2 choosing the EHR: the flow holds it, and the run started with it.
    const v4 = invoiceProcessingV4Entry();
    const flowEntry = {
      ...v4,
      requiredConnections: [{ providerId: 'ehr-fhir', displayName: 'EHR', purpose: 'Reads visit notes.', optional: true }],
      setup: v4.setup.map((field) => (field.control === 'connection' ? { ...field, providers: ['ehr-fhir'] } : field)),
    };
    const flow: Subscription = {
      ...planSubscriptionsPayload().subscriptions[0]!,
      id: 'ip-1',
      templateId: v4.templateId,
      templateVersion: 4,
      status: 'live',
      config: { vendor: 'ehr-fhir', holdAboveAmount: 500 },
      unmetConnections: [],
      setup: flowEntry.setup,
      projectId: null,
    };
    const detail = runDetailPayload('run-0');
    const fake = fakePlatform(platformOperation);
    fake.always('GET /v1/workspaces/{workspaceId}/runs/{runId}', {
      ...detail,
      run: { ...detail.run, id: 'run-ehr', subscriptionId: 'ip-1', templateId: v4.templateId, templateVersion: 4, status: 'held', endedAt: undefined },
      steps: [],
    });
    fake.always('GET /v1/workspaces/{workspaceId}/automations', { automations: [flowEntry], categories: ['All'] });
    fake.always('GET /v1/workspaces/{workspaceId}/approvals', {
      approvals: [
        {
          ...approvalsPayload().approvals[0]!,
          id: 'h1',
          runId: 'run-ehr',
          status: 'expired',
          expiredBy: { reason: 'connection-disconnected', providerId: 'ehr-fhir' },
        },
      ],
    });
    fake.always('GET /v1/workspaces/{workspaceId}/subscriptions', (sent) => ({ subscriptions: sent.query?.status === 'archived' ? [] : [flow] }));
    fake.always('GET /v1/connections/providers', { providers: [{ ...ehr, authType: 'smart-launch' }] });
    fake.always('GET /v1/workspaces/{workspaceId}/connections', { connections: [{ ...connection, workspaceId: TEST_WORKSPACE }] });
    setMockParams({ runId: 'run-ehr' });
    await renderWithProviders(<RunScreen />, signedInSession);
    const step = within(await screen.findByTestId('run-step-group:connect'));
    expect(step.getAllByText(/./u).map((node) => node.props.children)).toEqual(['2 · Connect integration', 'Epic (test system)']);
    const expired = within(screen.getByTestId('run-expired'));
    expect(expired.getAllByText(/./u).map((node) => node.props.children)).toEqual([
      'Expired · Epic (test system) was disconnected',
      'Reconnect Epic (test system), then start the run again.',
    ]);
    expect(screen.queryByText(/\bEHR\b/u)).toBeNull();
  });
});
