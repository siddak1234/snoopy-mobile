import type { Icon } from 'phosphor-react-native';

import type {
  CatalogEntry,
  CatalogResponse,
  Connection,
  ConnectionProvider,
} from '@/lib/platform/catalog';
import type { RunStatusCounts, RunSubscriptionCounts, Subscription } from '@/lib/platform/runs';
import {
  CONNECTION_ATTENTION,
  CONNECTION_CONNECTED,
  CONNECTION_NOT_CONNECTED,
  CONNECT_LABEL,
  DISCONNECT_LABEL,
  RECONNECT_LABEL,
  SIGN_IN_AGAIN_LABEL,
  disconnectedIn,
  disconnectedName,
} from '@/lib/content/screen-states';
import { EMPTY, calendarDate, count } from './format';
import { toPipelineSteps, type PipelineStep } from './pipeline';
import { iconFor } from './icon-registry';
import { statusLabel, type StatusPillLabel } from './status';

/**
 * Catalog and connection wire shapes, mapped to what the screens already draw.
 *
 * The prototype's fixtures carry a live phosphor component, a pre-formatted
 * price string and an invented filter list; the platform sends an icon *name*, a
 * number, and its own `categories`. This file is the whole of that difference,
 * which is what lets the screens keep rendering identical characters — the
 * frozen-UI rule is satisfied by absorbing the change here rather than by
 * reshaping a screen.
 */

/** A marketplace card, in the shape `solutionDefs` had. */
export type SolutionView = {
  icon: Icon;
  name: string;
  desc: string;
  cat: string;
  price: number;
  /** The version Add pins: the card says "v{N}", as the website's card does. */
  version: number;
  /**
   * Drives Add versus Added: the workspace holds a subscription to it that is
   * not archived (`withoutArchived`), rather than the catalog's own
   * `subscribed`, which still counts an archived one.
   */
  subscribed: boolean;
  /**
   * Evidence from the platform's reachability probe, never an assumption.
   *
   * `AutomationCatalogEntry.available` is a required published field and the
   * completed web client gates both Add and Go live on it
   * (`snoopy/app/account/automations/AutomationActions.tsx:92,116`). Dropping it
   * here would let the two clients offer different actions against the same
   * Edge, which is the divergence Gate 8's "both clients drive the §1 scenario"
   * line forbids.
   */
  available: boolean;
  /** Stable identity, which array-index fixtures could not express. */
  templateId: string;
};

/** A template card, in the shape `templates` had. */
export type TemplateView = {
  icon: Icon;
  name: string;
  cat: string;
  templateId: string;
  /** See `SolutionView.available` — the same probe, the same refusal. */
  available: boolean;
};

/**
 * A connection's state, as the one connection row says it (Build 21, spec A4):
 * connected; needing attention — the platform asks for a new sign-in
 * (`reauthorization-required`, backend §12.1 #175), holds an `errorCode`, or
 * was disconnected at the provider (`disconnectedAtProvider`, the stage 1
 * spec's S1-8); or not connected — no connection, one disconnected here, or
 * one still authorizing.
 */
export type ConnectionRowState = 'connected' | 'attention' | 'not-connected';

/**
 * A connection the platform retired because the provider would not renew it
 * (the stage 1 spec's S1-8; backend §12.1 #252): `disconnected`, with the
 * `errorCode` the refresh loop sets when it retires one. One disconnected
 * here carries no `errorCode` — as the website reads it.
 */
export function disconnectedAtProvider(connection: Connection | undefined): boolean {
  return connection?.status === 'disconnected' && Boolean(connection.errorCode);
}

export function connectionState(connection: Connection | undefined): ConnectionRowState {
  if (!connection) return 'not-connected';
  if (connection.status === 'reauthorization-required' || disconnectedAtProvider(connection)) return 'attention';
  if (connection.status === 'connected') return connection.errorCode ? 'attention' : 'connected';
  return 'not-connected';
}

/**
 * Whether a provider needs no Connect step (Round 21 platform round 2, B5): a
 * public service the platform lists in `publicProviders`, which
 * `readConnectionProviders` gives `authType` `none` — no key, nothing to sign in to.
 */
export function needsNoConnect(provider: Pick<ConnectionProvider, 'authType'> | undefined): boolean {
  return provider?.authType === 'none';
}

/** Whether a flow may use a provider now (B5): connected, or a provider that needs no connection. */
export function providerConnected(provider: Pick<ConnectionProvider, 'authType'> | undefined, connection: Connection | undefined): boolean {
  return needsNoConnect(provider) || connectionState(connection) === 'connected';
}

/**
 * Line 2 of the row (Build 21, spec A4; the owner's build 20 item 6: "Logo then
 * to the right name then below the account email"): the account's email when
 * the platform holds one — `externalAccount.displayName` carrying an `@` — else,
 * connected, the company the grant belongs to (`companyName`, read once at
 * connect, the stage 1 spec's S1-15, backend §12.1 #283: QuickBooks names no
 * email), else the state in a word; "Needs attention" in the warning colour. One
 * disconnected at the provider says "Disconnected in {provider}" in the warning
 * colour (S1-8, `disconnectedName`), its button Reconnect, when the provider's
 * name is given. An EHR (`authType` `smart-backend`, Round 21 stage 2, D1;
 * backend ADR-0050; or `smart-launch`, a person's sign-in, Round 22, ADR-0054),
 * connected, says the clinic's host — the platform keeps it as the account's
 * name — on Connections' row and on Set up's integration row alike, as the
 * website's `connectionLine`.
 */
export function connectionLine(
  connection: Connection | undefined,
  provider = '',
  authType?: ConnectionProvider['authType'],
): { text: string; tone: 'muted' | 'warn' } {
  if (connection && disconnectedAtProvider(connection) && provider) {
    return { text: disconnectedIn(disconnectedName(connection.providerId, provider)), tone: 'warn' };
  }
  const state = connectionState(connection);
  const name = connection?.externalAccount.displayName ?? '';
  if (state !== 'not-connected' && name.includes('@')) return { text: name, tone: 'muted' };
  if (state === 'connected' && (authType === 'smart-backend' || authType === 'smart-launch') && name) {
    return { text: name, tone: 'muted' };
  }
  if (state === 'connected' && connection?.companyName) return { text: connection.companyName, tone: 'muted' };
  if (state === 'connected') return { text: CONNECTION_CONNECTED, tone: 'muted' };
  if (state === 'attention') return { text: CONNECTION_ATTENTION, tone: 'warn' };
  return { text: CONNECTION_NOT_CONNECTED, tone: 'muted' };
}

/**
 * The row's one button, for an owner or admin: Connect, Reconnect, or
 * Disconnect (spec A4) — an EHR sign-in's Reconnect (`authType`
 * `smart-launch`, Round 22, backend ADR-0054) is "Sign in again", since that
 * is what it asks of the person: a connection the platform asks to be signed
 * in again (`reauthorization-required` — every EHR connection made before the
 * sign-in, the backend's migration 0015), or one with an `errorCode`. The
 * website's words.
 */
export function connectionAction(
  state: ConnectionRowState,
  authType?: ConnectionProvider['authType'],
): 'Connect' | 'Reconnect' | 'Sign in again' | 'Disconnect' {
  if (state === 'connected') return DISCONNECT_LABEL;
  if (state === 'attention') return authType === 'smart-launch' ? SIGN_IN_AGAIN_LABEL : RECONNECT_LABEL;
  return CONNECT_LABEL;
}

/** One connection row (Build 21, spec A4): a provider, annotated with the workspace's connection to it. */
export type ConnectionView = {
  provider: ConnectionProvider;
  providerId: string;
  connectionId?: string;
  /**
   * The workspace's connection to it, as read: an EHR's rows read its `vendor`
   * and state (`ehrRows`, `lib/view/ehr-connection.ts`; Round 22, backend ADR-0055).
   */
  connection?: Connection;
  authType: ConnectionProvider['authType'];
  credentialFields: NonNullable<ConnectionProvider['credentialFields']>;
  /** The provider's icon name: its own mark, or the icon set's. */
  iconName: string;
  name: string;
  state: ConnectionRowState;
  /** Line 2: the account's email, else the state in a word. */
  line: string;
  lineTone: 'muted' | 'warn';
  /** The live flows that use it (`usedByCount`): what Disconnect stops. */
  liveFlows: number;
  /** Whether the workspace holds a connection Reconnect renews: connected, or needing attention. */
  connected: boolean;
  /** Whether that connection is active now (`connected`), so a Reconnect that does not complete leaves it working. */
  active: boolean;
  /** A provider that needs no key (B5): connected for every workspace, and its row offers no button. */
  noConnect: boolean;
};

/**
 * The subscriptions a workspace still has.
 *
 * Archiving is one-way and gives the plan slot back; using that automation
 * again means adding it afresh. The list's contract does not promise to omit
 * archived rows, so every screen treats one as absent — the website's rule
 * (`snoopy/app/account/automations/page.tsx`). The catalog's `subscribed` is not
 * used for this: it is true for a template with ANY subscription row, archived
 * included (DESIGN-GAPS.archive.md, Round 16), so after an Archive it would still say
 * Added and offer Pause on a subscription the platform no longer runs.
 */
export function withoutArchived(subscriptions: Subscription[]): Subscription[] {
  return subscriptions.filter((subscription) => subscription.status !== 'archived');
}

/**
 * Team names to label every flow with (build 11, D4; the owner's build 10 item
 * 7: "What team is that flow part of?"): a map whatever the workspace holds,
 * so each card, archived row and flow page says "Team: {kind}" or "Whole
 * workspace", as the website labels each subscription. Until build 11 the
 * label was drawn only where the workspace had a team, so a workspace with
 * none could not answer the question. (A team is a project in the platform's
 * contract, 24.11.5.) A team is named by its kind (24.12).
 */
export function scopeLabels(
  projects: readonly { id: string; type: string; status: string }[],
): ReadonlyMap<string, string> {
  return new Map(projects.map((project) => [project.id, project.type]));
}

/** What a flow of no department says it belongs to (D4). */
export const WHOLE_WORKSPACE = 'Whole workspace';

/** One flow's label from `scopeLabels`: "Department: {kind}", or "Whole workspace" (D4; "Department" since round 23). */
export function scopeLabel(projectId: string | null | undefined, labels: ReadonlyMap<string, string>): string {
  return projectId ? `Department: ${labels.get(projectId) ?? 'a department'}` : WHOLE_WORKSPACE;
}

/** One group of the Flows list: its department's kind, "Whole workspace", or no name for a department not read. */
export type FlowGroup = { name: string | null; flows: FlowView[] };

/**
 * The Flows list by department (the owner's build 28 item F1: "sections in the
 * flow page … A-Z by department type"): the departments by their kind, A–Z,
 * then the flows of the whole workspace under "Whole workspace", then any whose
 * department was not read, under no name; each group's flows in their catalog
 * entries' order (`catalogOrder`, the templates as the catalog lists them — the
 * website's order), any the catalog does not list after them, as read. Two
 * departments of one kind are one group, as their cards say the same.
 */
export function groupFlows(
  flows: readonly FlowView[],
  labels: ReadonlyMap<string, string>,
  catalogOrder: readonly string[],
): FlowGroup[] {
  const position = (flow: FlowView) => {
    const at = catalogOrder.indexOf(flow.templateId);
    return at === -1 ? catalogOrder.length : at;
  };
  const inCatalogOrder = (group: FlowView[]) => [...group].sort((a, b) => position(a) - position(b));
  const byKind = new Map<string, FlowView[]>();
  const workspace: FlowView[] = [];
  const unread: FlowView[] = [];
  for (const flow of flows) {
    const kind = flow.projectId ? labels.get(flow.projectId) : undefined;
    if (!flow.projectId) workspace.push(flow);
    else if (kind === undefined) unread.push(flow);
    else byKind.set(kind, [...(byKind.get(kind) ?? []), flow]);
  }
  return [
    ...[...byKind.keys()]
      .sort((a, b) => a.localeCompare(b))
      .map((name) => ({ name, flows: inCatalogOrder(byKind.get(name)!) })),
    ...(workspace.length > 0 ? [{ name: WHOLE_WORKSPACE, flows: inCatalogOrder(workspace) }] : []),
    ...(unread.length > 0 ? [{ name: null, flows: inCatalogOrder(unread) }] : []),
  ];
}

/** One department's section of a list: its name and its entries, in the order given. */
export type DepartmentSection<T> = { department: string; entries: T[] };

/**
 * Entries in sections by department (the owner's build 34 F4: "When all
 * categories is selected flows should be listed in sections of departments in
 * alphabatical order"; F5): one section per department — a template's catalog
 * `category`, the team kind a flow goes to (backend ADR-0036) — the departments
 * A–Z, each section's entries in the order given (the catalog's). The website's
 * `byDepartment`.
 */
export function byDepartment<T>(entries: readonly T[], departmentOf: (entry: T) => string): DepartmentSection<T>[] {
  const sections = new Map<string, T[]>();
  for (const entry of entries) {
    const department = departmentOf(entry);
    sections.set(department, [...(sections.get(department) ?? []), entry]);
  }
  return [...sections.keys()]
    .sort((a, b) => a.localeCompare(b, 'en-US', { sensitivity: 'base' }))
    .map((department) => ({ department, entries: sections.get(department)! }));
}

/**
 * Where the workspace holds a flow (the owner's build 12 item 9: "Teams cannot
 * have the same flows. One flow per account type. Personal or org not multiple
 * of the same in account type."): its subscriptions that are not archived —
 * live, paused or draft — in any team or the whole workspace. A workspace holds
 * a flow once — Personal is one workspace, each organization one — so this is
 * one subscription, or two where a workspace added a flow to two teams before
 * the rule, both kept and both listed. Add reads a held flow as "Added ✓" and
 * Setup configures it rather than adding a second. The rule is the clients' in
 * build 13: the platform still accepts one copy per team (18.6.2) until its
 * own guard lands.
 */
export function heldAs(templateId: string, subscriptions: readonly Subscription[]): Subscription[] {
  return withoutArchived([...subscriptions]).filter((candidate) => candidate.templateId === templateId);
}

/**
 * The live twin of an archived subscription (build 11, D3; the owner's build
 * 10 items 5, 6 and 11: "I already added it back I shouldnt see add it again"):
 * the workspace holds its flow again (`heldAs`), in any team or the whole
 * workspace. Until the owner's build 12 item 9 it had to be in the same scope
 * too — the platform's per-team uniqueness. With a twin the archived page
 * offers no "Unarchive"; it opens the twin instead.
 */
export function addedAgainAs(
  archived: Pick<Subscription, 'templateId'>,
  subscriptions: readonly Subscription[],
): Subscription | undefined {
  return heldAs(archived.templateId, subscriptions)[0];
}

export function toSolution(entry: CatalogEntry, subscribed: boolean): SolutionView {
  return {
    icon: iconFor(entry.icon),
    name: entry.name,
    desc: entry.description,
    cat: entry.category,
    price: entry.monthlyPriceUsd,
    version: entry.version,
    subscribed,
    available: entry.available,
    templateId: entry.templateId,
  };
}

export function toTemplate(entry: CatalogEntry): TemplateView {
  return {
    icon: iconFor(entry.icon),
    name: entry.name,
    cat: entry.category,
    templateId: entry.templateId,
    available: entry.available,
  };
}

export function toSolutions(response: CatalogResponse, subscriptions: Subscription[]): SolutionView[] {
  const added = new Set(withoutArchived(subscriptions).map((subscription) => subscription.templateId));
  return response.automations.map((entry) => toSolution(entry, added.has(entry.templateId)));
}

export function toTemplates(response: CatalogResponse): TemplateView[] {
  return response.automations.map(toTemplate);
}

/**
 * The filter chips, from the server rather than from a constant.
 *
 * `categories` already includes "All"; the contract says so and says a client
 * must render what it is given. A hardcoded list would silently drop a category
 * the catalog gained.
 */
export function toCategories(response: CatalogResponse): string[] {
  return response.categories;
}

/**
 * Every provider, annotated with the workspace's connection to it — Settings ›
 * Connections and a flow page's CONNECTIONS (Build 21, spec A4).
 *
 * Driven by the provider list rather than the connection list, because the
 * connections read omits a provider with no connection — and that row ("Not
 * connected") is drawn too. ~~What connecting it lets flows do and "used by 2
 * live flows"~~ are no longer drawn (the owner's build 20 item 9: "It should be
 * short not an essay"); the count is kept, for Disconnect's question.
 */
export function toConnectionRows(
  providers: readonly ConnectionProvider[],
  connections: readonly Connection[],
): ConnectionView[] {
  const byProvider = new Map(connections.map((c) => [c.providerId, c]));
  return providers.map((provider) => toConnectionRow(provider, byProvider.get(provider.providerId)));
}

/** One provider's row, with the connection the workspace holds to it, or none. */
export function toConnectionRow(provider: ConnectionProvider, connection: Connection | undefined): ConnectionView {
  // A provider that needs no key (B5) is connected for every workspace, whatever the list holds.
  const noConnect = needsNoConnect(provider);
  const state = noConnect ? 'connected' : connectionState(connection);
  const line = noConnect
    ? { text: CONNECTION_CONNECTED, tone: 'muted' as const }
    : connectionLine(connection, provider.displayName, provider.authType);
  return {
    provider,
    providerId: provider.providerId,
    ...(connection ? { connectionId: connection.id, connection } : {}),
    authType: provider.authType,
    credentialFields: provider.credentialFields ?? [],
    iconName: provider.icon,
    name: provider.displayName,
    state,
    line: line.text,
    lineTone: line.tone,
    liveFlows: typeof connection?.usedByCount === 'number' ? connection.usedByCount : 0,
    connected: state !== 'not-connected',
    active: noConnect || connection?.status === 'connected',
    noConnect,
  };
}

/** A Home stat tile, in the shape `homeStats` had. */
export type StatTileView = { value: string; label: string; tone: 'text' | 'ok' | 'err' };

/**
 * The three tiles Home draws, from `run-stats`' workspace counts.
 *
 * §12.1 #73b names these three of the seven statuses and no others: `total` is
 * the runs, `succeeded` "Successes", `failed` "Failures". The other four —
 * pending, running, held, cancelled — are deliberately not shown; adding a
 * fourth tile would be a design change, and the UI is frozen.
 *
 * The window is today, and Home says so once, over the row (TODAY), so each tile
 * reads as a flow page's does — "Runs", not "Runs today" beside two that named
 * no window (the owner's build 12 item 1).
 *
 * `count()` rather than `String()` so 1284 reads "1,284" as the design draws it.
 */
export function toStatTiles(counts: RunStatusCounts): StatTileView[] {
  return [
    { value: count(counts.total), label: 'Runs', tone: 'text' },
    { value: count(counts.succeeded), label: 'Successes', tone: 'ok' },
    { value: count(counts.failed), label: 'Failures', tone: 'err' },
  ];
}

/** A workflow row, in the shape `flowDefs` had. */
export type FlowView = {
  key: string;
  /** The catalog identity, so a screen can name the automation to another. */
  templateId: string;
  icon: Icon;
  name: string;
  desc: string;
  status: StatusPillLabel;
  /**
   * Its run counts, for its own page's tiles. ~~`runs`, the cards' "{n} runs ·
   * {ok} ok · {failed} failed" line~~ until builds 37 and 39 (the owner's items
   * 1 and 4: no line under a flow card's description).
   */
  runCount: string;
  okCount: string;
  failCount: string;
  steps: PipelineStep[];
  /**
   * The workflow's connection rows.
   *
   * **Incomplete against a live workspace, and the reason is the contract.** No
   * published shape names the providers an automation *uses*: the catalog entry
   * has no providers field, and `Subscription.unmetConnections` lists only those
   * still to connect. So a live row set can show what is missing and cannot show
   * what is already satisfied — the design draws both. Filed in
   * DESIGN-CONTRACT.md rather than filled in by guessing at a provider set.
   */
  connections: FlowConnectionView[];
  /**
   * Where it applies — "Whole workspace" or "Team: …" (18.6.2; teams since
   * 24.11.7), as the website labels each subscription. Present when the
   * caller hands over the team names. Said on the flow's own page, under its
   * name; ~~on every card (D4)~~ until builds 37 and 39 (`FlowCard`).
   */
  scope?: string;
  /** The team it is scoped to, `null` for the whole workspace (24.9.2). */
  projectId: string | null;
  /** Removed (archived): kept with its history, read-only, addable again (24.11.8). */
  removed: boolean;
  /**
   * The day it was removed (24.11.8): its `updatedAt`, since archiving is the
   * last change anything in the app makes to it — a removed flow offers none.
   */
  removedOn?: string;
};

export type FlowConnectionView = {
  /** Stable provider identity from `unmetConnections`. */
  id: string;
  /** The provider's own icon name (`ConnectionProvider.icon`): a brand logo's, or the icon set's. */
  iconName?: string;
  icon: Icon;
  name: string;
  tone: 'ok' | 'warn' | 'neutral';
  /** "Not connected", the one line (spec §3.D; ~~"Required before publishing"~~ until 2026-10-14). */
  status: string;
};

/**
 * A workspace's workflows: subscriptions, joined to the catalog and their counts.
 *
 * Three sources, and each is the only one that can answer its part.
 * `Subscription` gives identity and status; the catalog gives the name,
 * description, icon and the declared `pipeline`; `run-stats` gives the run
 * totals the design's summary line and stat tiles draw.
 *
 * A subscription **absent from `run-stats.subscriptions` has no runs in the
 * window**, which is not the same as not existing — the endpoint returns only
 * those with at least one. So a missing entry means zeroes, and a Draft
 * subscription (which has never run) correctly shows the design's em dash rather
 * than "0". An archived subscription is not a workflow any more and is left
 * out (`withoutArchived`).
 */
export function toFlows(
  subscriptions: Subscription[],
  catalog: CatalogEntry[],
  perSubscription: RunSubscriptionCounts[],
  providers?: Map<string, ConnectionProvider>,
  /** Project names by id, to label each workflow's scope; absent, no label. */
  projectNames?: ReadonlyMap<string, string>,
): FlowView[] {
  return withoutArchived(subscriptions).map((sub) =>
    flowFrom(sub, catalog, perSubscription, providers, projectNames),
  );
}

/**
 * The flows removed from a workspace (24.11.8): the archived subscriptions,
 * built the same way, marked `removed`. A separate reader because every other
 * screen treats an archived row as absent, and only Removed and a run's own
 * page want to see one.
 */
export function toRemovedFlows(
  subscriptions: Subscription[],
  catalog: CatalogEntry[],
  perSubscription: RunSubscriptionCounts[],
  projectNames?: ReadonlyMap<string, string>,
): FlowView[] {
  return subscriptions
    .filter((subscription) => subscription.status === 'archived')
    .map((sub) => flowFrom(sub, catalog, perSubscription, undefined, projectNames));
}

function flowFrom(
  sub: Subscription,
  catalog: CatalogEntry[],
  perSubscription: RunSubscriptionCounts[],
  providers?: Map<string, ConnectionProvider>,
  projectNames?: ReadonlyMap<string, string>,
): FlowView {
  const entries = new Map(catalog.map((e) => [e.templateId, e]));
  const counts = new Map(perSubscription.map((c) => [c.subscriptionId, c]));
  {
    const entry = entries.get(sub.templateId);
    const c = counts.get(sub.id);
    const isDraft = sub.status === 'draft';
    return {
      key: sub.id,
      templateId: sub.templateId,
      projectId: sub.projectId ?? null,
      removed: sub.status === 'archived',
      ...(sub.status === 'archived' ? { removedOn: calendarDate(sub.updatedAt) } : {}),
      icon: iconFor(entry?.icon),
      name: sub.name ?? entry?.name ?? sub.templateId,
      desc: entry?.description ?? '',
      status: statusLabel(sub.status) as StatusPillLabel,
      // A Draft has never run: its counts are the em dash, never zeroes.
      runCount: isDraft ? EMPTY : count(c?.total ?? 0),
      okCount: isDraft ? EMPTY : count(c?.succeeded ?? 0),
      failCount: isDraft ? EMPTY : count(c?.failed ?? 0),
      steps: toPipelineSteps(entry?.pipeline),
      // Each account it is owed, drawn by the provider's own icon — never looked
      // up by its id, which drew a blank (the spec's U5; `iconFor(providerId)`
      // until 2026-10-14).
      connections: sub.unmetConnections.map((providerId) => {
        const provider = providers?.get(providerId);
        return {
          id: providerId,
          ...(provider ? { iconName: provider.icon } : {}),
          icon: iconFor(provider?.icon),
          name: provider?.displayName ?? providerId,
          tone: 'neutral' as const,
          status: 'Not connected',
        };
      }),
      ...(projectNames ? { scope: scopeLabel(sub.projectId, projectNames) } : {}),
    };
  }
}
