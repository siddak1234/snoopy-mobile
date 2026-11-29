jest.mock('@/lib/platform/client', () => ({ platformOperation: jest.fn() }));
jest.mock('@/lib/platform/native-auth', () => ({
  nativeRedirectUri: jest.fn(() => 'https://app.example.test/auth/native/callback'),
  matchesNativeCallback: jest.fn(
    (returned: URL, configured: string) =>
      `${returned.origin}${returned.pathname}` === configured && returned.hash === '',
  ),
  // The real one: the connect flow shares login's browser wrapper, and its
  // browserless refusal is what the last case below exercises.
  openSystemAuthSession: jest.requireActual('@/lib/platform/native-auth').openSystemAuthSession,
}));
jest.mock('expo-web-browser', () => ({ openAuthSessionAsync: jest.fn() }));

import * as WebBrowser from 'expo-web-browser';

import {
  createSubscription,
  decideApproval,
  decideReview,
  updateSubscription,
} from '@/lib/platform/automations';
import {
  connectOAuthProvider,
  connectProviderWithKey,
  disconnectConnection,
} from '@/lib/platform/connections';
import { PlatformError } from '@/lib/platform/problem';
import { readWorkspaces, selectActiveWorkspace } from '@/lib/platform/workspaces';

const { platformOperation } = jest.requireMock('@/lib/platform/client');
const automationsPost = jest.fn();
const automationsPatch = jest.fn();
const connectionsPost = jest.fn();
const connectionsDelete = jest.fn();
const platformGet = jest.fn();
const platformPatch = jest.fn();
const signal = new AbortController().signal;

beforeEach(() => {
  platformOperation.mockReset();
  automationsPost.mockReset();
  automationsPatch.mockReset();
  connectionsPost.mockReset();
  connectionsDelete.mockReset();
  platformGet.mockReset();
  platformPatch.mockReset();
  (WebBrowser.openAuthSessionAsync as jest.Mock).mockReset();

  platformOperation.mockImplementation(async (_key: string, execute: Function) => {
    const result = await execute(
      {
        automations: { POST: automationsPost, PATCH: automationsPatch },
        connections: { POST: connectionsPost, DELETE: connectionsDelete },
        platform: { GET: platformGet, PATCH: platformPatch },
      },
      signal,
    );
    return result.data ?? null;
  });
});

describe('workspace operations', () => {
  it('reads the published workspace collection, not the bounded session list', async () => {
    const list = { workspaces: [{ id: 'ws-1' }], activeWorkspaceId: 'ws-1' };
    platformGet.mockResolvedValue({ data: list, response: { ok: true } });
    await expect(readWorkspaces()).resolves.toBe(list);
    expect(platformOperation.mock.calls[0][0]).toBe('/v1/workspaces');
    expect(platformGet).toHaveBeenCalledWith('/v1/workspaces', { signal });
  });

  it('selects the active workspace through the session operation with an idempotency key', async () => {
    // The same operation the web switcher drives (snoopy PR #6). The backend
    // session owns "active"; the app sends one intent and reads the answer.
    const answer = { activeWorkspaceId: 'ws-2' };
    platformPatch.mockResolvedValue({ data: answer, response: { ok: true } });
    await expect(selectActiveWorkspace('ws-2', 'workspace-activate-1')).resolves.toBe(answer);
    expect(platformOperation.mock.calls[0][0]).toBe('/v1/session/active-workspace');
    expect(platformPatch).toHaveBeenCalledWith('/v1/session/active-workspace', {
      params: { header: { 'Idempotency-Key': 'workspace-activate-1' } },
      body: { workspaceId: 'ws-2' },
      signal,
    });
  });
});

describe('automation mutations', () => {
  it('creates and updates a subscription with an idempotency key', async () => {
    const created = { subscription: { id: 'sub-1' } };
    automationsPost.mockResolvedValue({ data: created, response: { ok: true } });
    await expect(
      createSubscription('workspace-1', { templateId: 'invoice' }, 'intent-1'),
    ).resolves.toBe(created);
    expect(automationsPost).toHaveBeenCalledWith(
      '/v1/workspaces/{workspaceId}/subscriptions',
      expect.objectContaining({
        params: {
          path: { workspaceId: 'workspace-1' },
          header: { 'Idempotency-Key': 'intent-1' },
        },
        body: { templateId: 'invoice' },
        signal,
      }),
    );

    const updated = { subscription: { id: 'sub-1', status: 'live' } };
    automationsPatch.mockResolvedValue({ data: updated, response: { ok: true } });
    await expect(
      updateSubscription('workspace-1', 'sub-1', { status: 'live' }, 'intent-2'),
    ).resolves.toBe(updated);
    expect(automationsPatch).toHaveBeenCalledWith(
      '/v1/workspaces/{workspaceId}/subscriptions/{subscriptionId}',
      expect.objectContaining({
        params: {
          path: { workspaceId: 'workspace-1', subscriptionId: 'sub-1' },
          header: { 'Idempotency-Key': 'intent-2' },
        },
        body: { status: 'live' },
      }),
    );
  });

  it('posts an approval decision to that approval, never to a list index', async () => {
    const answer = { approval: { id: 'approval-9', status: 'approved' } };
    automationsPost.mockResolvedValue({ data: answer, response: { ok: true } });
    await expect(
      decideApproval('workspace-1', 'approval-9', 'approved', 'decision-1'),
    ).resolves.toBe(answer);
    expect(automationsPost).toHaveBeenCalledWith(
      '/v1/workspaces/{workspaceId}/approvals/{approvalId}/decision',
      expect.objectContaining({
        params: {
          path: { workspaceId: 'workspace-1', approvalId: 'approval-9' },
          header: { 'Idempotency-Key': 'decision-1' },
        },
        body: { decision: 'approved' },
      }),
    );
  });

  it('saves a review as every offered change answered once, never a decision — the same route and key (F2)', async () => {
    const answer = { approval: { id: 'approval-9', status: 'approved' } };
    automationsPost.mockResolvedValue({ data: answer, response: { ok: true } });
    await expect(
      decideReview(
        'workspace-1',
        'approval-9',
        [
          { id: 'n18-4-remove', decision: 'accepted' },
          { id: 'add-z99-2', decision: 'denied' },
        ],
        'review-1',
      ),
    ).resolves.toBe(answer);
    expect(automationsPost).toHaveBeenCalledWith(
      '/v1/workspaces/{workspaceId}/approvals/{approvalId}/decision',
      expect.objectContaining({
        params: {
          path: { workspaceId: 'workspace-1', approvalId: 'approval-9' },
          header: { 'Idempotency-Key': 'review-1' },
        },
        body: {
          decisions: [
            { id: 'n18-4-remove', decision: 'accepted' },
            { id: 'add-z99-2', decision: 'denied' },
          ],
        },
      }),
    );
    // Only the answers: no `decision` beside them.
    expect(automationsPost.mock.calls[0][1].body).not.toHaveProperty('decision');
  });

  it("sends a change answered with another value as `{ id, other }`, never with a decision beside it (backend ADR-0048 amendment 5)", async () => {
    automationsPost.mockResolvedValue({ data: { approval: { id: 'approval-9' } }, response: { ok: true } });
    await decideReview(
      'workspace-1',
      'approval-9',
      [
        { id: 'n18-4-change', other: 'N18.31' },
        { id: 'i10-keep', decision: 'accepted' },
      ],
      'review-2',
    );
    expect(automationsPost.mock.calls[0][1].body).toEqual({
      decisions: [
        { id: 'n18-4-change', other: 'N18.31' },
        { id: 'i10-keep', decision: 'accepted' },
      ],
    });
  });
});

describe('connection mutations', () => {
  it('completes OAuth through the claimed HTTPS return and sealed handoff', async () => {
    connectionsPost
      .mockResolvedValueOnce({
        data: { outcome: 'authorization-required', authorizationUrl: 'https://provider.example.test/authorize' },
        response: { ok: true },
      })
      .mockResolvedValueOnce({
        data: { connection: { id: 'connection-1' } },
        response: { ok: true },
      });
    (WebBrowser.openAuthSessionAsync as jest.Mock).mockResolvedValue({
      type: 'success',
      url: 'https://app.example.test/auth/native/callback?code=sealed-connection-code',
    });

    await expect(
      connectOAuthProvider('workspace-1', {
        providerId: 'quickbooks',
        displayName: 'QuickBooks',
        description: 'Accounting',
        authType: 'oauth2',
        scopes: ['accounting'],
        icon: 'plugs',
      }),
    ).resolves.toMatchObject({ status: 'connected' });

    expect(connectionsPost.mock.calls[0]).toEqual([
      '/v1/workspaces/{workspaceId}/connections/authorize',
      expect.objectContaining({
        body: {
          providerId: 'quickbooks',
          scopes: ['accounting'],
          returnTo: 'https://app.example.test/auth/native/callback',
        },
      }),
    ]);
    expect(WebBrowser.openAuthSessionAsync).toHaveBeenCalledWith(
      'https://provider.example.test/authorize',
      'https://app.example.test/auth/native/callback',
      { preferUniversalLinks: true },
    );
    expect(connectionsPost.mock.calls[1][1].body).toEqual({ code: 'sealed-connection-code' });
  });

  it('reads a reused answer as connected and opens no consent page (22.8.1)', async () => {
    // ADR-0019 §2: the live connection already holds every requested scope, so
    // the platform started nothing. The answer carries no authorizationUrl.
    connectionsPost.mockResolvedValueOnce({
      data: {
        outcome: 'reused',
        connection: { id: 'connection-1', providerId: 'google', status: 'connected' },
      },
      response: { ok: true },
    });

    await expect(
      connectOAuthProvider('workspace-1', {
        providerId: 'google',
        displayName: 'Google',
        description: 'Mail',
        authType: 'oauth2',
        scopes: ['gmail.send'],
        icon: 'plugs',
      }),
    ).resolves.toEqual({
      status: 'connected',
      connection: { id: 'connection-1', providerId: 'google', status: 'connected' },
      // Said, so a Replace that was answered with the SAME connection is not
      // reported as a replacement (24.4.3).
      reused: true,
    });
    expect(WebBrowser.openAuthSessionAsync).not.toHaveBeenCalled();
    expect(connectionsPost).toHaveBeenCalledTimes(1);
  });

  it('does not exchange a connection code returned to a different address', async () => {
    connectionsPost.mockResolvedValueOnce({
      data: { outcome: 'authorization-required', authorizationUrl: 'https://provider.example.test/authorize' },
      response: { ok: true },
    });
    (WebBrowser.openAuthSessionAsync as jest.Mock).mockResolvedValue({
      type: 'success',
      url: 'https://attacker.example/auth/native/callback?code=sealed-code',
    });

    await expect(
      connectOAuthProvider('workspace-1', {
        providerId: 'quickbooks',
        displayName: 'QuickBooks',
        description: 'Accounting',
        authType: 'oauth2',
        scopes: [],
        icon: 'plugs',
      }),
    ).resolves.toEqual({
      status: 'failed',
      message: 'The connection returned to an unexpected address.',
    });
    expect(connectionsPost).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['the provider reported an error', 'https://app.example.test/auth/native/callback?status=error&reason=denied'],
    ['no code came back', 'https://app.example.test/auth/native/callback?state=attempt-1'],
  ])('reads a return without the connection — %s — as incomplete, and exchanges nothing (Gate 24 parity: the website reads its status, never the reason)', async (_case, url) => {
    connectionsPost.mockResolvedValueOnce({
      data: { outcome: 'authorization-required', authorizationUrl: 'https://provider.example.test/authorize' },
      response: { ok: true },
    });
    (WebBrowser.openAuthSessionAsync as jest.Mock).mockResolvedValue({ type: 'success', url });

    await expect(
      connectOAuthProvider('workspace-1', {
        providerId: 'quickbooks',
        displayName: 'QuickBooks',
        description: 'Accounting',
        authType: 'oauth2',
        scopes: [],
        icon: 'plugs',
      }),
    ).resolves.toEqual({ status: 'incomplete' });
    expect(connectionsPost).toHaveBeenCalledTimes(1);
  });

  /** The EHR as the platform lists it since ADR-0054 (Round 22): a clinic user's sign-in. */
  const EHR_SIGN_IN = {
    providerId: 'ehr-fhir',
    displayName: 'EHR',
    description: 'Reads and writes visit notes in your EHR, once someone at your clinic signs in.',
    authType: 'smart-launch' as const,
    scopes: ['openid', 'fhirUser', 'offline_access'],
    icon: 'FirstAid',
    vendors: [{ id: 'epic-test', label: 'Epic (test system)' }],
  };
  const EHR_CREDENTIALS = { vendor: 'epic-test', fhirBaseUrl: 'https://fhir.clinic.example/api/FHIR/R4' };

  it("an EHR sign-in (smart-launch, ADR-0054) sends its vendor and address as authorize's credentials and no scopes (the platform asks the vendor's own, ADR-0055), opens the EHR's sign-in page in the system auth session, and completes through the claimed return's sealed hand-off", async () => {
    connectionsPost
      .mockResolvedValueOnce({
        data: { outcome: 'authorization-required', authorizationUrl: 'https://fhir.clinic.example/oauth2/authorize?aud=x' },
        response: { ok: true },
      })
      .mockResolvedValueOnce({ data: { connection: { id: 'c-ehr' } }, response: { ok: true } });
    (WebBrowser.openAuthSessionAsync as jest.Mock).mockResolvedValue({
      type: 'success',
      url: 'https://app.example.test/auth/native/callback?code=sealed-ehr-code',
    });

    await expect(
      connectOAuthProvider('workspace-1', EHR_SIGN_IN, { credentials: EHR_CREDENTIALS }),
    ).resolves.toEqual({ status: 'connected', connection: { id: 'c-ehr' } });

    expect(connectionsPost.mock.calls[0]).toEqual([
      '/v1/workspaces/{workspaceId}/connections/authorize',
      expect.objectContaining({
        params: { path: { workspaceId: 'workspace-1' } },
        body: {
          providerId: 'ehr-fhir',
          credentials: EHR_CREDENTIALS,
          returnTo: 'https://app.example.test/auth/native/callback',
        },
      }),
    ]);
    // The EHR's own page, in the same system session an OAuth consent opens in, back to the app's claimed callback.
    expect(WebBrowser.openAuthSessionAsync).toHaveBeenCalledWith(
      'https://fhir.clinic.example/oauth2/authorize?aud=x',
      'https://app.example.test/auth/native/callback',
      { preferUniversalLinks: true },
    );
    expect(connectionsPost.mock.calls[1]).toEqual([
      '/v1/connections/native/complete',
      expect.objectContaining({ body: { code: 'sealed-ehr-code' } }),
    ]);
  });

  it('an EHR sign-in that replaces the workspace\'s other address names the connection it replaces, beside its credentials', async () => {
    connectionsPost.mockResolvedValueOnce({
      data: { outcome: 'reused', connection: { id: 'c-ehr', providerId: 'ehr-fhir', status: 'connected' } },
      response: { ok: true },
    });
    await connectOAuthProvider('workspace-1', EHR_SIGN_IN, { credentials: EHR_CREDENTIALS, replaceConnectionId: 'c-old' });
    expect(connectionsPost.mock.calls[0][1].body).toEqual({
      providerId: 'ehr-fhir',
      replaceConnectionId: 'c-old',
      credentials: EHR_CREDENTIALS,
      returnTo: 'https://app.example.test/auth/native/callback',
    });
    expect(WebBrowser.openAuthSessionAsync).not.toHaveBeenCalled();
  });

  it("a vendor with a fixed address (ADR-0055) signs in with its vendor alone — the platform uses that address — and the EHR's scopes are never sent: the platform asks the chosen vendor's", async () => {
    connectionsPost.mockResolvedValueOnce({
      data: { outcome: 'reused', connection: { id: 'c-ehr', providerId: 'ehr-fhir', status: 'connected' } },
      response: { ok: true },
    });
    const manyScopes = Array.from({ length: 72 }, (_, index) => `user/Resource${index}.read`);
    await connectOAuthProvider('workspace-1', { ...EHR_SIGN_IN, scopes: manyScopes }, { credentials: { vendor: 'epic-test' } });
    expect(connectionsPost.mock.calls[0][1].body).toEqual({
      providerId: 'ehr-fhir',
      credentials: { vendor: 'epic-test' },
      returnTo: 'https://app.example.test/auth/native/callback',
    });
  });

  it('an OAuth connect sends no credentials', async () => {
    connectionsPost.mockResolvedValueOnce({
      data: { outcome: 'reused', connection: { id: 'c1', providerId: 'quickbooks', status: 'connected' } },
      response: { ok: true },
    });
    await connectOAuthProvider('workspace-1', {
      providerId: 'quickbooks',
      displayName: 'QuickBooks',
      description: 'Accounting',
      authType: 'oauth2',
      scopes: [],
      icon: 'plugs',
    });
    expect(connectionsPost.mock.calls[0][1].body).not.toHaveProperty('credentials');
  });

  it("a sign-in the completion refuses (401 no_refresh_token) reaches the caller with its reason, so the form can say it", async () => {
    connectionsPost
      .mockResolvedValueOnce({
        data: { outcome: 'authorization-required', authorizationUrl: 'https://fhir.clinic.example/oauth2/authorize' },
        response: { ok: true },
      })
      .mockResolvedValueOnce({
        error: { title: 'That authorization could not be completed', code: 'UNAUTHENTICATED', details: { reason: 'no_refresh_token' } },
        response: { ok: false, status: 401 },
      });
    platformOperation.mockImplementation(async (_key: string, execute: Function) => {
      const result = await execute({ connections: { POST: connectionsPost } }, signal);
      if (!result.response.ok) throw new PlatformError(result.error.title, result.response.status, result.error.code, result.error.details);
      return result.data;
    });
    (WebBrowser.openAuthSessionAsync as jest.Mock).mockResolvedValue({
      type: 'success',
      url: 'https://app.example.test/auth/native/callback?code=sealed-ehr-code',
    });
    await expect(connectOAuthProvider('workspace-1', EHR_SIGN_IN, { credentials: EHR_CREDENTIALS })).rejects.toMatchObject({
      status: 401,
      details: { reason: 'no_refresh_token' },
    });
  });

  it('sends pasted credentials once with idempotency and can disconnect by connection id', async () => {
    connectionsPost.mockResolvedValue({ data: { connection: { id: 'c1' } }, response: { ok: true } });
    await connectProviderWithKey('workspace-1', 'api-provider', { apiKey: 'secret' }, 'key-intent');
    expect(connectionsPost).toHaveBeenCalledWith(
      '/v1/workspaces/{workspaceId}/connections/key',
      expect.objectContaining({
        params: {
          path: { workspaceId: 'workspace-1' },
          header: { 'Idempotency-Key': 'key-intent' },
        },
        body: { providerId: 'api-provider', credentials: { apiKey: 'secret' } },
      }),
    );

    connectionsDelete.mockResolvedValue({ data: { connection: { id: 'c1' } }, response: { ok: true } });
    await disconnectConnection('workspace-1', 'c1');
    expect(connectionsDelete).toHaveBeenCalledWith(
      '/v1/workspaces/{workspaceId}/connections/{connectionId}',
      expect.objectContaining({
        params: { path: { workspaceId: 'workspace-1', connectionId: 'c1' } },
      }),
    );
  });

  it('reports a device with no browser as a failed connect, not a crash', async () => {
    // expo-web-browser rejects with `NoMatchingActivityException` when no
    // Custom Tabs provider exists. Before Round 7.5M that rejection escaped
    // `connectOAuthProvider` (and `signInWithProvider`) uncaught.
    connectionsPost.mockResolvedValueOnce({
      data: { outcome: 'authorization-required', authorizationUrl: 'https://provider.example.test/authorize' },
      response: { ok: true },
    });
    (WebBrowser.openAuthSessionAsync as jest.Mock).mockRejectedValue(
      Object.assign(new Error('No matching browser activity found'), {
        code: 'ERR_NO_MATCHING_ACTIVITY',
      }),
    );

    await expect(
      connectOAuthProvider('workspace-1', {
        providerId: 'quickbooks',
        displayName: 'QuickBooks',
        description: 'Accounting',
        authType: 'oauth2',
        scopes: [],
        icon: 'plugs',
      }),
    ).resolves.toEqual({
      status: 'failed',
      message: 'No web browser is available on this device to continue.',
    });
    // The attempt was minted; nothing was completed against it.
    expect(connectionsPost).toHaveBeenCalledTimes(1);
  });
});
