import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { CaretRight, EnvelopeSimple, Pause, Play, RocketLaunch } from 'phosphor-react-native';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AutomationActions } from '@/components/automations/automation-actions';
import { NotDrawnFallback } from '@/components/blocks/fallback';
import { pageParts } from '@/components/blocks/look';
import { StartRun, canStartRun } from '@/components/automations/start-run';
import { ConnectionMark, ConnectionRow, GlyphMark, NoneMark } from '@/components/connection-row';
import type { ArchivedFlowPath } from '@/components/flows/archived-flows';
import { DividedCard } from '@/components/group';
import { FlowItems } from '@/components/items/flow-items';
import { PillButton } from '@/components/nocturne/pill-button';
import { SectionTitle } from '@/components/nocturne/section-label';
import { StatusPill } from '@/components/nocturne/status-pill';
import { SurfaceCard } from '@/components/nocturne/surface-card';
import { Page } from '@/components/page';
import { PageHeader } from '@/components/page-header';
import { pressed } from '@/components/pressable';
import { chosenVendor, connectionFields } from '@/components/setup-field';
import { StatTileButton, StatTileRow } from '@/components/stat-tile-button';
import { Text } from '@/components/text';
import { fonts, iconSize, space, status, typeScale } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { ActionFailure, ScreenError, ScreenLoading, ScreenOffline, ScreenUnavailable } from '@/components/screen-state';
import { useHealthAgreement } from '@/hooks/use-health-agreement';
import { useIntentKeys } from '@/hooks/use-intent-keys';
import { useWorkspaceResource, busyBody } from '@/hooks/use-resource';
import { roleIn, useSession, workspaceIfShown } from '@/hooks/use-session';
import { statusAction, useWorkflows, type FlowStatus } from '@/hooks/use-workflows';
import { FLOW_CHANGE_ADMIN_ONLY, FLOW_CHANGE_REFUSALS, WORKSPACE_CHANGED, refusalMessage } from '@/lib/content/refusals';
import {
  DASHBOARD_LABEL,
  FIGURE_UNAVAILABLE,
  OPEN_LIVE_FLOW_LABEL,
  SETUP_TURNING_ON,
  SETUP_TURN_ON,
  STEPS_LABEL,
  UNARCHIVE_LABEL,
  UNAVAILABLE_NOTE,
  VENDOR_CONNECTED,
  VENDOR_NONE_SUB,
  VENDOR_NOT_CONNECTED,
  archivedFlowAddedAgainBody,
  archivedFlowBody,
  connectFirst,
  connectFirstOrNone,
  errorTitleFor,
} from '@/lib/content/screen-states';
import { readCatalog, readConnectionProviders, readConnections } from '@/lib/platform/catalog';
import { readFlowEmailRecipients, readSubscription, updateSubscription, type FlowPages, type Subscription } from '@/lib/platform/automations';
import { readProjects } from '@/lib/platform/projects';
import {
  readRemovedSubscriptionsOrNone,
  readRunStats,
  readRunStatsNow,
  readSubscriptions,
  type RunSubscriptionCounts,
} from '@/lib/platform/runs';
import {
  addedAgainAs,
  providerConnected,
  scopeLabels,
  toFlows,
  toRemovedFlows,
  type FlowView,
} from '@/lib/view/catalog';
import { connectionFace } from '@/lib/view/ehr-connection';
import { EMPTY, count } from '@/lib/view/format';
import { recipientsLine } from '@/lib/view/flow-email';
import { flowStepPlan } from '@/lib/view/pipeline';
import { administers } from '@/lib/view/roles';
import { FLOW_STATS_REREAD_MS } from '@/lib/view/runs';
import { statusLabel } from '@/lib/view/status';

const ACTION_ICON = { pause: Pause, play: Play, rocket: RocketLaunch } as const;

/**
 * A list with this flow's own read in place of its row; added where the list
 * did not carry it, to the list of its kind (archived or not).
 */
function withRead(rows: Subscription[], read: Subscription | undefined, archived: boolean): Subscription[] {
  if (!read) return rows;
  const replaced = rows.map((row) => (row.id === read.id ? read : row));
  const belongs = (read.status === 'archived') === archived;
  return rows.some((row) => row.id === read.id) || !belongs ? replaced : [...replaced, read];
}

/**
 * A flow page's parts in the order its flow's manifest gives them
 * (`Subscription.pages.flow`, backend ADR-0048), else today's: a flow with items
 * its items, any other its DASHBOARD and its STEPS. A part this build does not
 * know is null: the page draws the fallback sentence in its place.
 */
function flowParts(subscription: { pages?: FlowPages; items?: unknown } | undefined) {
  return pageParts(
    subscription?.pages?.flow,
    ['dashboard', 'steps', 'items'] as const,
    subscription?.items ? ['items'] : ['dashboard', 'steps'],
  );
}

/**
 * The flow page — the run page for a flow (Build 21, spec A6; the owner's AM4 of
 * 2026-10-15: "set up page is initial, after that flow page is the run page"),
 * with Build 22's steps (P1–P4; the owner's build 21 items 5–7). Top to bottom:
 *
 * 1. its name, its status and its team — no description (the session's S24);
 * 2. **DASHBOARD** — Runs, Successes, Failures, live: read again each time the
 *    page is shown and every 5 s while a run of this flow is pending or running
 *    (the owner's build 20 item 10: "Dashboard items should be updated too";
 *    the session's S30); a tile opens Activity for it;
 * 3. **STEPS** — numbered, titles only (the session's S20): "1 · Upload invoice"
 *    holds the document and Start run (Turn on while it is off); "2 · Connect
 *    integration" holds the integration row — its mark, its name, "Connected" or
 *    "Not connected", or None — which opens the choices; "3 · AI processing";
 *    "4 · QuickBooks updated" or "Details saved", by the flow's choice, nothing
 *    under it; "5 · Email sent", the first address and how many more, which
 *    opens who gets the email (`flowStepPlan`'s kinds, backend ADR-0041);
 * 4. at the bottom its actions: Pause while it is on (Turn on is Step 1's while
 *    it is off), **Edit setup** (Set up again), the webhook address, Archive.
 *
 * **A flow with items** (backend ADR-0046; Round 19, plan §3) — the version it
 * runs declares `items` — has no DASHBOARD and no STEPS (the owner's build 28
 * items F2–F3: "Just the jobs and upload job"): under its name, Turn on and
 * what it is owed while it is off — Step 1's controls standing alone, as for a
 * flow the catalog no longer lists — then its items (`FlowItems`), then its
 * actions. A run of it names an item, so it starts on the item's page
 * (`/(tabs)/flows/item`). ~~Its items under its steps, Turn on in Step 1~~
 * until build 28.
 *
 * Its parts — DASHBOARD, STEPS, items — come in the order its flow's manifest
 * gives (`Subscription.pages.flow`, backend ADR-0048; `flowParts`), else in
 * today's; a part this build does not know draws the fallback sentence.
 *
 * ~~CONNECTIONS~~ ("Remove the connections in the bottom as well") and ~~the
 * move to a newer version~~ ("I also dont want a move to vx number in the
 * flows. The user always gets the latest version") until Build 22 (the owner's
 * build 21 item 7): the platform moves every flow to the newest version
 * (backend ADR-0041), and Disconnect stays in Settings › Connections.
 *
 * Drawn in the Flows stack and, for an archived flow opened from Settings, in
 * the Settings stack (24.12); `detailPath` is where its live twin opens (build
 * 11, D3), in the same stack, as the archived list's rows open there.
 */
export function WorkflowDetail({ detailPath }: { detailPath: ArchivedFlowPath }) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { palette } = useTheme();
  const { record, settle, status: statusOf } = useWorkflows();
  const session = useSession();
  const { flow } = useLocalSearchParams<{ flow?: string }>();
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // One key per target status: a retry of Pause keeps its key, and a Resume
  // after a re-read is a different intent with its own.
  const statusKeys = useIntentKeys('status');
  const healthAgreement = useHealthAgreement('turn-on');

  /**
   * This flow, by subscription id: the subscription for its status, the catalog
   * for its name, steps and accounts, `run-stats` for its tiles, and the
   * workspace's connections for the integration row's state. The subscription
   * and its catalog entry are kept as read, for Step 1 (`StartRun`) and the
   * actions (`AutomationActions`).
   */
  const flows = useWorkspaceResource(async (workspaceId) => {
    const [listed, catalog, stats, providers, projects, removedListed, held, one] = await Promise.all([
      readSubscriptions(workspaceId),
      readCatalog(workspaceId),
      readRunStats(workspaceId),
      readConnectionProviders(),
      readProjects(workspaceId),
      readRemovedSubscriptionsOrNone(workspaceId),
      readConnections(workspaceId),
      // This flow by its own read (§12.1 #319 step 2): its setup is the version
      // it pins, whatever the list carries; it stands in for its list row. The
      // lists stay for what needs them: the archived twin (`addedAgainAs`).
      flow ? readSubscription(workspaceId, flow) : null,
    ]);
    const subs = { subscriptions: withRead(listed.subscriptions, one?.subscription, false) };
    const removed = { subscriptions: withRead(removedListed.subscriptions, one?.subscription, true) };
    const labels = scopeLabels(projects);
    const byProvider = new Map(providers.providers.map((p) => [p.providerId, p]));
    return {
      // An archived flow is read here too (24.11.8): its page stays, read-only,
      // so a run row that names it opens something rather than "Couldn't load".
      flows: [
        ...toFlows(subs.subscriptions, catalog.automations, stats.subscriptions, byProvider, labels),
        ...toRemovedFlows(removed.subscriptions, catalog.automations, stats.subscriptions, labels),
      ],
      // An archived flow's own row too, so its page can say what it was.
      subscriptions: [...subs.subscriptions, ...removed.subscriptions],
      automations: catalog.automations,
      providers: byProvider,
      connections: held.connections,
      counts: stats.subscriptions,
    };
  }, [flow]);

  // DASHBOARD, live (S30): this flow's counts as last read past the snapshot.
  const [live, setLive] = useState<{ flow: string; counts: RunSubscriptionCounts | null } | null>(null);
  const [statReads, setStatReads] = useState(0);
  const [focused, setFocused] = useState(true);
  const shownFor = flows.loadedFor;
  const readStats = useRef<() => void>(() => undefined);
  readStats.current = () => {
    if (!flow || !shownFor) return;
    readRunStatsNow(shownFor)
      .then((stats) => setLive({ flow, counts: stats.subscriptions.find((c) => c.subscriptionId === flow) ?? null }))
      // A read that fails leaves the tiles as they were; the next one may answer.
      .catch(() => undefined)
      .finally(() => setStatReads((n) => n + 1));
  };
  const focusedOnce = useRef(false);
  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      // The first showing has just read them; every return reads them again.
      if (focusedOnce.current) readStats.current();
      else focusedOnce.current = true;
      return () => setFocused(false);
    }, []),
  );
  const counts =
    live && live.flow === flow
      ? live.counts
      : flows.status === 'ready'
        ? (flows.data.counts.find((c) => c.subscriptionId === flow) ?? null)
        : null;
  const running = (counts?.pending ?? 0) + (counts?.running ?? 0) > 0;
  // A page without its DASHBOARD (a flow with items, by default) draws no tiles, so nothing to read again for them.
  const tiled =
    flows.status !== 'ready' || flowParts(flows.data.subscriptions.find((s) => s.id === flow)).includes('dashboard');
  useEffect(() => {
    if (!running || !focused || !tiled) return;
    const timer = setTimeout(() => readStats.current(), FLOW_STATS_REREAD_MS);
    return () => clearTimeout(timer);
  }, [running, focused, tiled, statReads]);

  const def: FlowView | undefined =
    flows.status === 'ready' ? flows.data.flows.find((f) => f.key === flow) : undefined;
  /**
   * Step 5's addresses (Build 22, the session's S22): who gets this flow's run
   * emails, read for a flow that is not archived — an archived flow's page reads
   * none — and read again each time the page is shown, so a change made on the
   * email screen shows on return. A read that fails costs the row its address
   * ("Unavailable"), never the page.
   */
  const emailFor = def !== undefined && !def.removed ? def.key : null;
  const recipients = useWorkspaceResource(
    async (workspaceId) => (emailFor ? readFlowEmailRecipients(workspaceId, emailFor) : null),
    [emailFor],
  );
  const subscription =
    flows.status === 'ready' && def ? flows.data.subscriptions.find((s) => s.id === def.key) : undefined;
  const entry =
    flows.status === 'ready' && subscription
      ? flows.data.automations.find((a) => a.templateId === subscription.templateId)
      : undefined;
  // An archived flow the workspace holds again, in any team (D3; any team since
  // the owner's build 12 item 9): its live twin, from the live list already
  // read here — no extra request.
  const twin =
    flows.status === 'ready' && subscription?.status === 'archived'
      ? addedAgainAs(subscription, flows.data.subscriptions)
      : undefined;
  // The platform's answer to this device's own change shows the moment it is
  // answered (`record`), until this screen's re-read lands and confirms it
  // (`settle` below). Showing "the status as last read" alone drew the old label
  // again between the PATCH and the re-read — a flip the owner read as a bug
  // (24.7.3 attempt 2, "it switches back then to the right state").
  const current = def ? statusOf(def.key, def.status as FlowStatus) : ('Draft' as FlowStatus);
  const landedStatus = flows.status === 'ready' ? def?.status : undefined;
  useEffect(() => {
    if (def && landedStatus) settle([def.key]);
    // `def` is derived from `flows.data`; the landed status is what settles.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [landedStatus, flows.status]);
  const action = statusAction(current);
  const ActionIcon = ACTION_ICON[action.icon];

  // Turn on is offered only where it can succeed, as the website offers it: every
  // required account connected, and the automation answering its probe.
  const canGoLive = subscription?.unmetConnections.length === 0 && entry?.available === true;
  const goingLive = current !== 'Live';

  const changeStatus = async () => {
    if (!def || busy || (goingLive && !canGoLive)) return;
    const workspaceId = workspaceIfShown(session, flows.loadedFor);
    if (!workspaceId) {
      setActionError(WORKSPACE_CHANGED);
      return;
    }
    setBusy(true);
    setActionError(null);
    const target = current === 'Live' ? 'paused' : 'live';
    try {
      const { subscription: answered } = await updateSubscription(
        workspaceId,
        def.key,
        { status: target },
        statusKeys.keyFor(target),
      );
      statusKeys.settle(target);
      // The list shows the platform's answer until it reads again.
      record(def.key, statusLabel(answered.status) as FlowStatus);
      // Re-read keeping the page: the status just answered is already shown,
      // and a skeleton here read as the screen going blank (feedback #6).
      flows.refresh();
    } catch (error) {
      // A flow that carries health data, turned on before the workspace's owner
      // accepted the agreement (403 `agreement_required`; backend ADR-0049
      // amendment 2): the owner accepts it, then the turn-on is sent again, its
      // key the same; anyone else is told the line. A pause is never refused for it.
      const agreement = target === 'live' ? await healthAgreement(error, workspaceId) : null;
      if (agreement) {
        if (agreement.accepted) await changeStatus();
        else setActionError(agreement.line);
        return;
      }
      setActionError(refusalMessage(error, FLOW_CHANGE_REFUSALS, 'The flow status was not changed.'));
    } finally {
      setBusy(false);
    }
  };

  // Below every hook on purpose — these return early.
  if (flows.status === 'loading') return <ScreenLoading tiles topInset={insets.top} />;
  if (flows.status === 'offline') {
    return <ScreenOffline onRetry={() => flows.reload()} onBack={() => router.back()} topInset={insets.top} />;
  }
  // An unconfigured build or an unresolved workspace cannot succeed on a
  // retry, so it does not get a Retry. A refused identity and a platform
  // refusal both can — a stale read is the common case — so they keep one.
  if (flows.status === 'unconfigured') {
    return <ScreenUnavailable title={errorTitleFor('detail')} onBack={() => router.back()} topInset={insets.top} />;
  }
  if (!def || !subscription || flows.status === 'error') {
    return (
      <ScreenError
        title={errorTitleFor('detail')}
        onRetry={() => flows.reload()}
        body={busyBody(flows)}
        onBack={() => router.back()}
        topInset={insets.top}
      />
    );
  }
  const { providers, connections: held } = flows.data;
  const canManage = administers(roleIn(session, flows.loadedFor));
  const connectionOf = (providerId: string) => held.find((connection) => connection.providerId === providerId);

  // A draft has never run: the design's em dash, never "0".
  const draft = subscription.status === 'draft';
  const tile = (value: number | undefined) => (draft ? EMPTY : count(value ?? 0));
  const dash = (v: string) => v === EMPTY;

  // Each step's vendor choice (backend ADR-0040), from the version the flow
  // runs; the catalog's, absent that. A connection is optional only where that
  // version has the choice: a flow on an older version without it (Invoice
  // Processing v1) still needs QuickBooks, and says so (the review of the
  // Invoice Processing screens).
  const setupFields = subscription.setup ?? entry?.setup ?? [];
  const vendorFields = connectionFields(setupFields);
  const declared = entry?.requiredConnections ?? [];
  const optional = new Set(vendorFields.length > 0 ? declared.filter((c) => c.optional).map((c) => c.providerId) : []);
  // A connection is named by its vendor where it names one — the EHR's "Epic", not "EHR" (Round 22,
  // backend ADR-0055; `connectionFace`) — else as the flow names it. "Connect {names} first." names
  // each account it is owed the same way, else by the provider's name, as before.
  const faceOf = (providerId: string) =>
    connectionFace(
      providers.get(providerId),
      connectionOf(providerId),
      declared.find((c) => c.providerId === providerId)?.displayName ?? providers.get(providerId)?.displayName ?? providerId,
    );
  const nameOf = (providerId: string) => faceOf(providerId).name;
  // What it is owed: a chosen vendor not connected, then each account it cannot run without.
  const vendorOwed = vendorFields
    .map((field) => chosenVendor(field, subscription.config))
    .filter((chosen) => chosen !== 'none' && !providerConnected(providers.get(chosen), connectionOf(chosen)));
  const owed = def.connections.filter((c) => !optional.has(c.id) && !vendorOwed.includes(c.id));
  const openVendor = (field: string) =>
    router.push({ pathname: '/(tabs)/flows/vendor', params: { flow: def.key, field } });

  // STEPS by the catalog's groups only for the version they were declared for;
  // a flow on another version gets its steps by title, as an ungrouped
  // manifest draws them (spec §3.D) — never another version's groups. Since
  // Build 22 every flow is moved to the newest version (backend ADR-0041), so
  // the two differ only for a flow the platform could not move.
  const plan = flowStepPlan(
    entry?.pipeline,
    entry?.version === subscription.templateVersion ? entry.groups : undefined,
    setupFields,
    subscription.config,
  );
  // An archived flow from before the newest version is never moved (spec §5): the catalog's
  // groups are not its version's, so its steps would be every internal step by title — the
  // list the owner's item 5 objected to. Its read-only page shows no steps (the session's S34).
  const olderArchived = def.removed && entry?.version !== subscription.templateVersion;

  /** A setting step's integration: its mark, its name, its state — the whole row opens the choices. */
  const vendorRow = (key: string) => {
    const field = vendorFields.find((candidate) => candidate.key === key);
    // A setting step's other fields (an amount, a text) are edited on Set up, not drawn here.
    if (!field) return null;
    const chosen = chosenVendor(field, subscription.config);
    const none = chosen === 'none';
    const connected = !none && providerConnected(providers.get(chosen), connectionOf(chosen));
    return (
      <View key={key} style={{ borderTopWidth: 1, borderTopColor: palette.divider }}>
        <ConnectionRow
          testID={`flow-vendor-${key}`}
          accessibilityLabel={`${none ? 'None' : nameOf(chosen)}: change the integration`}
          mark={none ? <NoneMark /> : <ConnectionMark icon={faceOf(chosen).icon} testID={`flow-vendor-mark-${key}`} />}
          name={none ? 'None' : nameOf(chosen)}
          line={none ? VENDOR_NONE_SUB : connected ? VENDOR_CONNECTED : VENDOR_NOT_CONNECTED}
          lineTone={none ? 'muted' : connected ? 'ok' : 'warn'}
          right={def.removed ? null : <CaretRight size={15} color={palette.neutral[500]} />}
          onPress={def.removed ? undefined : () => openVendor(key)}
        />
      </View>
    );
  };

  // Step 1: the run's fields and Start run (BUILD-PLAN 25.8.3, inside its step
  // since Build 21); Turn on in Start run's place while the flow is off; and
  // what it is owed, each a tap from where it is fixed.
  const startable = canStartRun(subscription, entry, current === 'Live');
  // The items the version it runs declares, when it declares them (ADR-0046).
  const declaredItems = subscription.items;
  const parts = flowParts(subscription);
  const turnOn = (
    <PillButton
      testID="flow-step-turn-on"
      label={busy ? SETUP_TURNING_ON : SETUP_TURN_ON}
      variant="primary"
      fontSize={typeScale.label.fontSize}
      icon={RocketLaunch}
      iconSize={iconSize.button}
      disabled={busy || !canGoLive || !canManage}
      onPress={changeStatus}
    />
  );
  // Only an owner or admin turns a flow on (S1-9): to a member, read-only, with the line.
  const memberLine = (testID: string) =>
    canManage ? null : (
      <Text testID={testID} style={[styles.note, { color: palette.neutral[400] }]}>
        {FLOW_CHANGE_ADMIN_ONLY}
      </Text>
    );
  // A run started here is pushed over this page (builds 37 and 39): in the Flows stack, Back to
  // this page. Drawn in Settings (an archived flow's live twin), it opens in
  // Activity, Back to Settings. ~~Activity with `returnTo: 'flows'`~~ until builds 37 and 39.
  const openStarted = (runId: string) =>
    detailPath === '/(tabs)/flows/detail'
      ? router.push({ pathname: '/(tabs)/flows/run', params: { runId } })
      : router.push({ pathname: '/(tabs)/activity/run', params: { runId, returnTo: 'settings' } }, { withAnchor: true });
  // One key whether the flow is on or off: Turn on keeps the form, and a file
  // given first stays given — as the website's form does (the Build 21 review).
  const stepOne = def.removed ? null : (
    <View>
      {declaredItems ? (
        current !== 'Live' ? (
          <View style={styles.stepAction}>{turnOn}</View>
        ) : null
      ) : startable ? (
        <StartRun
          key={`${subscription.id}:${subscription.templateVersion}`}
          subscriptionId={subscription.id}
          shownWorkspaceId={flows.loadedFor}
          runInput={subscription.runInput ?? []}
          onStarted={openStarted}
        />
      ) : current !== 'Live' ? (
        (subscription.runInput ?? []).length > 0 ? (
          <StartRun
            key={`${subscription.id}:${subscription.templateVersion}`}
            subscriptionId={subscription.id}
            shownWorkspaceId={flows.loadedFor}
            runInput={subscription.runInput ?? []}
            onStarted={openStarted}
            action={turnOn}
          />
        ) : (
          <View style={styles.stepAction}>{turnOn}</View>
        )
      ) : null}
      {current !== 'Live' ? memberLine('flow-turn-on-admin-only') : null}
      {vendorOwed.map((chosen) => {
        const field = vendorFields.find((candidate) => chosenVendor(candidate, subscription.config) === chosen)!;
        return (
          <Text
            key={`owed-${field.key}`}
            testID="flow-vendor-owed"
            accessibilityRole="link"
            onPress={pressed(() => openVendor(field.key))}
            suppressHighlighting
            style={[styles.owed, { color: palette.accentRamp[300] }]}>
            {connectFirstOrNone(nameOf(chosen))}
          </Text>
        );
      })}
      {owed.length > 0 ? (
        <Text
          testID="flow-owed"
          accessibilityRole="link"
          onPress={pressed(() => router.push('/(tabs)/settings/connections'))}
          suppressHighlighting
          style={[styles.owed, { color: palette.accentRamp[300] }]}>
          {connectFirst(owed.map((c) => connectionFace(providers.get(c.id), connectionOf(c.id), c.name).name).join(', '))}
        </Text>
      ) : null}
    </View>
  );

  // Step 5: who gets the run's email — the first address listed and how many
  // more (the session's S22), a tap from the screen that changes it. Unread,
  // the design's em dash; unreadable, "Unavailable", and it still opens.
  const emailLine =
    recipients.status === 'ready' && recipients.data
      ? recipientsLine(recipients.data)
      : { first: recipients.status === 'loading' ? EMPTY : FIGURE_UNAVAILABLE, more: null };
  const emailRow = def.removed ? null : (
    <View style={[styles.divided, { borderTopColor: palette.divider }]}>
      <ConnectionRow
        testID="flow-email"
        mark={<GlyphMark icon={EnvelopeSimple} />}
        name={emailLine.first}
        line={emailLine.more}
        right={<CaretRight size={15} color={palette.neutral[500]} />}
        onPress={() => router.push({ pathname: '/(tabs)/flows/email', params: { flow: def.key } })}
      />
    </View>
  );

  return (
    <Page testID="flow-screen">
      <PageHeader
        onBack={() => router.back()}
        title={def.name}
        subtitle={def.scope}
        subtitleTestID="flow-team"
        right={
          def.removed ? (
            <Text style={[styles.removedBadge, { color: palette.neutral[400] }]}>Archived</Text>
          ) : (
            <StatusPill label={current} />
          )
        }
      />

      {parts.map((part, at) => {
        // DASHBOARD: the three tiles open Activity for this flow and that outcome, over all time (24.11.9).
        if (part === 'dashboard') {
          return (
            <View key={part} testID="flow-dashboard">
              <SectionTitle>{DASHBOARD_LABEL}</SectionTitle>
              <StatTileRow>
                {(
                  [
                    ['Runs', tile(counts?.total), 'All', undefined],
                    ['Successes', tile(counts?.succeeded), 'Success', status.ok],
                    ['Failures', tile(counts?.failed), 'Failed', status.err],
                  ] as const
                ).map(([label, value, filter, tone]) => (
                  <StatTileButton
                    key={label}
                    testID={`flow-stat-${filter}`}
                    accessibilityLabel={`${label}: see these runs in Activity`}
                    onPress={() =>
                      router.push({ pathname: '/(tabs)/activity', params: { flow: def.key, flowName: def.name, filter } })
                    }
                    value={value}
                    label={label}
                    size="sm"
                    valueColor={dash(value) ? palette.neutral[500] : tone}
                  />
                ))}
              </StatTileRow>
            </View>
          );
        }
        if (part === 'steps') {
          return olderArchived ? null : (
            <View key={part} testID="flow-steps">
              <SectionTitle>{STEPS_LABEL}</SectionTitle>
              {/* The steps on one card, a divider between each (`DividedCard`; ~~drawn by hand~~ until Round 21). */}
              <DividedCard>
                {/* A flow whose template the catalog no longer lists has no steps to hold Step 1's controls: they stand alone. */}
                {plan.length === 0 ? stepOne : null}
                {plan.map((row) => (
                  <View key={row.id} testID={`flow-step-${row.id}`}>
                    {/* The step's title only — no line under it (the session's S20; P2: "After step 4 i dont want to see quickbooks"). */}
                    <View style={styles.stepRow}>
                      <Text style={[styles.stepLabel, { color: palette.text }]}>{row.label}</Text>
                    </View>
                    {row.input ? stepOne : null}
                    {row.kind === 'setting' ? row.fields.map(vendorRow) : null}
                    {row.kind === 'email' ? emailRow : null}
                  </View>
                ))}
              </DividedCard>
            </View>
          );
        }
        if (part === 'items') {
          return (
            <React.Fragment key={part}>
              {/* A flow with items: no steps — Step 1's controls on a card of their own while there is one and no STEPS hold them (F2–F3). */}
              {!parts.includes('steps') && stepOne && (current !== 'Live' || vendorOwed.length > 0 || owed.length > 0) ? (
                <View testID="flow-turn-on">
                  <SurfaceCard style={styles.alone}>{stepOne}</SurfaceCard>
                </View>
              ) : null}
              {!def.removed && declaredItems ? (
                <FlowItems
                  subscriptionId={subscription.id}
                  items={declaredItems}
                  shownWorkspaceId={flows.loadedFor}
                  canManage={canManage}
                  onOpen={(itemId) => router.push({ pathname: '/(tabs)/flows/item', params: { item: itemId } })}
                />
              ) : null}
            </React.Fragment>
          );
        }
        return <NotDrawnFallback key={`unknown-${at}`} type="unknown" error="unknown part" testID={`flow-part-${at}`} />;
      })}

      {def.removed ? (
        // Read-only (24.11.8): no status, no actions. The one thing to do with an
        // archived flow is unarchive it — "Add it again" until the owner's build
        // 12 item 4, the same action: Setup for its template, in the team it had,
        // a fresh setup — or, once the workspace holds it again in any team (D3;
        // item 9: one flow per workspace), open that copy instead.
        <SurfaceCard padded>
          {twin ? (
            <>
              <Text style={[styles.note, { color: palette.neutral[400] }]}>{archivedFlowAddedAgainBody(def.removedOn)}</Text>
              <PillButton
                label={OPEN_LIVE_FLOW_LABEL}
                variant="secondary"
                fontSize={typeScale.label.fontSize}
                onPress={() => router.push({ pathname: detailPath, params: { flow: twin.id } })}
              />
            </>
          ) : (
            <>
              <Text style={[styles.note, { color: palette.neutral[400] }]}>{archivedFlowBody(def.removedOn)}</Text>
              <PillButton
                label={UNARCHIVE_LABEL}
                variant="primary"
                fontSize={typeScale.label.fontSize}
                // Only an owner or admin adds it again (S1-9).
                disabled={!canManage}
                // Setup for its flow, a fresh setup; it goes to its category's team (ADR-0036).
                onPress={() => router.push({ pathname: '/(tabs)/flows/setup', params: { template: def.templateId } })}
              />
              {memberLine('flow-unarchive-admin-only')}
            </>
          )}
        </SurfaceCard>
      ) : null}
      {!def.removed && entry && !entry.available ? (
        <Text style={[styles.note, { color: status.warnText }]}>{UNAVAILABLE_NOTE}</Text>
      ) : null}
      {!def.removed && actionError ? (
        <ActionFailure message={actionError} retryLabel="Try again" onRetry={changeStatus} />
      ) : null}
      {def.removed ? null : (
        <AutomationActions
          name={def.name}
          subscription={subscription}
          entry={entry}
          shownWorkspaceId={flows.loadedFor}
          canAdminister={canManage}
          // To the list, whichever way detail was reached — a cross-tab replace
          // from Setup leaves nothing to go back to.
          onArchived={() => router.dismissTo('/(tabs)/flows')}
          // Pause while it is on; while it is off, Turn on is Step 1's (spec A6), never a second button here.
          statusRow={
            current !== 'Live' ? null : (
              <View style={styles.actions}>
                <PillButton
                  label={busy ? 'Working…' : action.label}
                  variant="secondary"
                  fontSize={typeScale.label.fontSize}
                  icon={ActionIcon}
                  iconSize={iconSize.button}
                  style={styles.actionBtn}
                  disabled={busy || (goingLive && !canGoLive) || !canManage}
                  onPress={changeStatus}
                />
              </View>
            )
          }
        />
      )}
    </Page>
  );
}

/** The Flows tab's own page: a live twin opens here too. */
export default function WorkflowDetailScreen() {
  return <WorkflowDetail detailPath="/(tabs)/flows/detail" />;
}

const styles = StyleSheet.create({
  removedBadge: { fontFamily: fonts.regular, fontSize: typeScale.small.fontSize },
  divided: { borderTopWidth: 1 },
  stepRow: { paddingVertical: space.rowY, paddingHorizontal: space.rowX },
  stepLabel: { fontFamily: fonts.medium, fontSize: typeScale.label.fontSize },
  stepAction: { paddingHorizontal: space.rowX, paddingBottom: space.card },
  alone: { paddingTop: space.card },
  owed: { paddingHorizontal: space.rowX, paddingBottom: space.rowY, fontFamily: fonts.medium, ...typeScale.small },
  actions: { flexDirection: 'row', gap: space.inner },
  note: { fontFamily: fonts.regular, fontSize: typeScale.small.fontSize },
  actionBtn: { flex: 1 },
});
