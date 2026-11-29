# Autom8x Mobile (`snoopy-mobile`)

The Expo SDK 57 native client for Autom8x. It implements the frozen Nocturne
design on iOS and Android and consumes only the Edge's published OpenAPI
surface.

## Local run

```bash
npm ci
EXPO_PUBLIC_BACKEND_API_ORIGIN=http://localhost:8080 npm run ios
```

Use `http://10.0.2.2:8080` for the Android emulator. Native login additionally
requires an app-claimed HTTPS callback, and — whenever the Edge's callback is
served from a different host than the API, which is every deployment behind a
web proxy — the base the system browser opens the start leg on:

```bash
EXPO_PUBLIC_NATIVE_REDIRECT_URI=https://app.example.com/auth/native/callback
EXPO_PUBLIC_NATIVE_AUTH_BASE_URL=https://www.example.com/api/platform
```

The callback must exactly match the Edge's `NATIVE_APP_REDIRECT_URIS` entry.
`app.config.js` derives the iOS associated domains (`applinks`, and `webcredentials`, which is what `ASWebAuthenticationSession`'s HTTPS callback requires) and the Android verified app link
from this value. The sheet catches that HTTPS callback only with `preferUniversalLinks: true` (DESIGN-GAPS
"Hotfix: sign-in on iOS"). The auth base must share an origin with the Edge's
`AUTH_CALLBACK_URL`: the OAuth transaction lives in a host-only `__Host-`
cookie, so the start leg and the callback have to land on one host. Unset, the
browser opens the start leg on the API origin, which is right only for a
single-origin stack such as local Compose. `app.config.js` rejects custom
schemes, malformed values, insecure release values, and preview/production
builds missing any of the three — and pins the release redirect URI and auth
base to the deployment's exact strings.
The iOS deployment target is 17.4 because that is the first version whose
`ASWebAuthenticationSession` can match an HTTPS callback by associated host and
path; with `preferUniversalLinks: true` (`lib/platform/native-auth.ts`) no supported build falls back to
scheme-only matching, which TestFlight 37 and 38 did without it (DESIGN-GAPS "Hotfix: sign-in on iOS").
The JavaScript engine is Hermes v1, Expo's default, which nothing here turns
off: React Native 0.86.2 and later carry the Hermes V1 that fixes its memory
bug with Reanimated and Worklets (DESIGN-GAPS "Round E step 2").

## Verification

```bash
npm run verify                    # lint, docs checks, types, all architecture gates, contracts, tests
node scripts/change-class.mjs     # this change's class (docs, code, full) and its pre-push gate
npm run audit:dependencies        # production dependencies: high or critical fails, but for dated exceptions
npm run export:ios                # production JS/native asset bundle
npm run export:android
```

The individual architecture gates are:

- `audit:credentials`: no pinned demo credentials.
- `audit:tokens`: no raw colour literals outside the theme.
- `audit:type`: no font size outside the type scale — every `fontSize`,
  `lineHeight` and `em()` size is a step of `typeScale` in
  `constants/theme.ts`, followed through a `const`, a default or a local table
  of sizes (24.12); and no `Text` or `TextInput` imported from react-native
  outside `components/text.tsx`, the text-size limit (round 24 P3).
- `audit:spacing`: no padding, margin or gap typed as a number under app/ or
  components/ — every one is a name from the spacing table the platform
  publishes (`space` in `constants/theme.ts`, `BLOCK_SPACING`; the owner's Q8,
  Round 21), or `inset` inside one control, or 0; followed through a `const`, a
  default or a local table, as `audit:type` follows a size. `inset` is the
  app's alone, so its `INSET` list holds each file that may use it and how many
  times: one more, or one in a file not listed, fails (Round 21's review).
- `audit:vocabulary`: no copy says "project" or "automation" — the app says
  team and flow; the code keeps the contract's names (24.11.7). "EHR team",
  the clinic's own EHR staff, is the one "team" copy may say (Round 21 stage 2,
  the EHR's connect refusals).
- `audit:haptics`: every press ticks through `components/pressable.tsx` (build
  11, D7) — no Pressable, Touchable or Button imported from react-native
  outside it, no default or namespace import of react-native, no expo-haptics
  import elsewhere, and no Text/View/Image/ScrollView/Animated `onPress` (or
  `onLongPress`, `onPressIn`, `onPressOut`) that is not `pressed(…)`.
- `audit:fixtures`: zero prototype fixture data inside the runtime roots — both
  zero imports (static, dynamic, alias, side-effect and CommonJS forms, in every
  extension Metro resolves) and zero occurrences of the module itself. Design
  data that the suites need lives in `test/design-data.ts`, where nothing under
  `app/`, `components/`, `constants/`, `hooks/` or `lib/` can reach it.
- `audit:platform`: no raw network primitive, alternate network library,
  AsyncStorage, runtime console call, or `openapi-fetch` import outside the
  transport boundary; the transport's one signed upload and one native
  download (`downloadFileAsync`, 24.12) are each budgeted to a single call,
  and so is the one log line, `console.error` in
  `components/blocks/not-drawn.ts` (round 21: a part not drawn, its type and
  the error).
- `verify:platform-contracts`: never skips (Round 21 hardening, M1). It reads
  the contract from `SNOOPY_BACKEND_ROOT`, else the sibling `../snoopy-backend`
  when present, else the committed copy `lib/generated/snoopy-backend/` — the
  backend's six inputs (the three OpenAPI documents, `repo-facts.schema.json`,
  the block fixtures and the block rules) at their backend paths, plus
  `SHA256SUMS`, written by `generate:platform-contracts` whenever it reads a
  real backend. Every run checks the copy against `SHA256SUMS` (a hand edit is
  red), then the generated headers, then regenerates and rejects a diff of
  the declarations or of the copy — the block fixtures' `block-fixtures.ts`
  too, its header one sha256 over the fixtures' bytes in filename order, the
  website's rule (backend ADR-0048 decision 9), and `block-required.ts` (round
  21), headed by automations.yaml's sha256. No contract anywhere, or a
  `SNOOPY_BACKEND_ROOT` that does not exist, fails. `SNOOPY_CONTRACT_COPY`
  names another copy, so a test edits a temporary one, never the committed
  copy. The repo-facts schema test
  and the block-rules hash test read the copy, so public CI runs them too.
- No skipped tests (M4): `test:coverage` writes jest's JSON report to
  `coverage/jest-results.json`, and `scripts/no-skipped-tests.mjs` (in
  `verify` and CI's Test job) fails on any skipped, todo or `.only`-shadowed
  test.
- `audit:presses` (`scripts/audit-presses.mjs`, coverage-based, in `verify`
  and CI): **every press has a test that presses it and asserts its outcome**
  (build 13, B9) — the screen and params it opens, the request it sends
  (method, path, body), the dialog it opens or closes, what changes on screen,
  or the refusal it says — never only that a mock was called. It resolves
  every `onPress` and `onLongPress` in `app/` and `components/` to the
  function it runs and fails when no test ran it, or when it cannot tell
  which function that is (write a hook's function as `() => x.reload()`). A
  press repeated across screens — Retry, Back, a dialog's Cancel — is one
  table-driven test (`it.each`), not a copy per screen. The register is
  `DESIGN-GAPS.archive.md`, "Every press, its test (build 13)", and each later
  build's presses are in its own `DESIGN-GAPS.md` section.
- `check:docs` (`scripts/kit/check-docs.mjs`), `map -- --check`
  (`scripts/kit/map.mjs`) and `audit:docs`
  (`scripts/audit-doc-references.mjs`), right after lint: a code change
  without the doc `docs/docs-map.json` maps it to, a stale `docs/MAP.md`, or a
  document naming a file that does not exist fails the gate. The rule they
  enforce is the backend's engineering standard, section (e), linked from
  `CLAUDE.md`.

**Where a screen goes is proved under the real router** (build 13, the
owner's build 12 item 6). Jest runs two projects (`package.json`
`jest.projects`), and `npm test`, so `verify` and CI, runs both: `unit` maps
expo-router to `test/mocks/expo-router.tsx`, which records an href and runs
no navigator — how build 8–12's Sign out passed every test while it was
dropped on the phone — and `real-router` (`__tests__/real-router/`, harness
`test/real-router.tsx`) runs the app's own tree under the real expo-router.
A change to sign-in, sign-out, the guard, a redirect, or the params a screen
takes on arrival gets a test there. The auth boundary is the root layout's
`Stack.Protected`, which admits the tabs only signed in and past the Face
ID lock (`locked`, `hooks/use-session.tsx`; the build 13 review); nothing
inside the tabs navigates to "/", which there names Home, not the cover.

The gate suites include negative tests that inject forbidden source and prove
the audits fail. `__tests__/nocturne-visual.test.tsx` snapshots all 17 Nocturne
components in dark and light palettes. Do not update those snapshots unless a
visual change is explicitly authorized. Each authorized re-pin is recorded in
`DESIGN-GAPS.md`: the owner's bigger type (decision 11, 2026-10-02, "whole app —
easy to read"), re-pinned in build 10 (24.12) — 48 of the 64 Nocturne entries and
10 of the 14 in `screen-state.test.tsx`; the other 20 set no font size —
round 23's Liquid Glass (the owner's build 22 items 5–6: the tab bar, the back
circle and the screen states that draw it; "Round 23 — build 22's feedback"),
and round 24's text-size limit (the owner's build 23 F14: every text gains
`maxFontSizeMultiplier`, a fixed height that holds text becomes `minHeight`) —
50 of the 66 Nocturne entries, 10 of the 14 screen states and both connection
rows, props only ("Round 24 — build 23's feedback") — and round 24's opaque
drop-down backing (the owner's build 23 F1, found see-through on the simulator):
8 Nocturne entries, the backed panel and the status-bar strip in both palettes
with and without Liquid Glass, `backgroundColor` alpha 0.94 → 1 only ("Round 24
— the second review") — and round 25's mark tinted in both palettes (the owner's
build 24 item 2): the BrandMark entries, `tintColor` only: dark none → `#ffffff`, light `#383838` →
`#212121`, the design's invert(.87)
("Round 25 — build 24's feedback") — and Round 21's spacing table (the owner's
Q8 and build 30 note F3; plan Open 11, one pill height): 52 of the 90 Nocturne
entries, the 14 screen states and both connection rows, the table's paddings
and gaps, the pill's least height 52 → 44 and its default type 17 → 16 only
("Round 21 — block set v2") — and that round's review: 6 Nocturne entries
(TextField and its secure form, the offer screen, in both palettes) and 2 screen
states (ActionFailure), a label's gap 6 → `title` 8 and a card's 6 → `inner` 8,
the offer glyph's extra 4 dropped, only ("The review's fixes") — and the Expo
SDK 55 upgrade's, which is no visual change and which the owner authorised on
2026-11-04 ("A1. approve"): the 2 GlowBackground entries (both palettes), whose `RNSVGSvgView`
loses `bbWidth`/`bbHeight` and the 100% size react-native-svg gave an
absolutely placed Svg until 15.13 (its #2752), host props only ("Round E step
1: Expo SDK 54 → 55") — and the Expo SDK 55 → 57 upgrade's, also no visual
change, which the owner approved on 2026-11-05 ("Approve the 10 updates"): 6
Nocturne entries (NocToggle on and off and Skeleton, both palettes) and 4 screen
states (ScreenLoading and ScreenLoading/tiles, both palettes), each updated by
its own test name, a removed `nativeID` on an Animated view only, which
Reanimated 4.3 and later set outside Jest alone ("Round E step 2: Expo SDK 55 →
57").

CI runs lint, typecheck, Jest, all architecture/dependency gates (the docs
checks among them, on the PR's whole range: `fetch-depth: 0` and
`DOCS_BASE`), contract verification, and both platform exports; `all-green` is the one check that
needs every one of them and is red on any failure, cancellation or skip.
Every action is pinned by commit SHA with its `# vX.Y.Z` comment (nightly.yml
calls ci.yml as `$/.github/workflows/ci.yml`, GitHub's self-repository form:
this repository at the running commit), every checkout drops its token
(`persist-credentials: false`: no step fetches or pushes with git), and every
job's Node is the exact version in `.nvmrc` (`node-version-file`); a guard test
(`release-and-ci-guards`) holds all three. Nothing updates `.nvmrc`: Node is moved by
hand with each Node 22.x security release; package.json's `engines` is `22.x`,
the major every repository's `.nvmrc` pins, and the same guard test holds
that they agree. `audit:dependencies`
(`scripts/audit-dependencies.mjs`) fails on a high or critical advisory in a
production dependency unless `scripts/audit-allowlist.json` names it with its
package, a reason and a `reviewBy` date, and on an entry past that date; it
prints advisory ids only. A vulnerability is reported privately by email,
never in a public issue ([SECURITY.md](SECURITY.md)); `.github/CODEOWNERS`
names the owner, whose review the ruleset does not require. `.github/dependabot.yml`
opens one grouped pull request a week for the actions, and no npm version updates
(the app's dependency bumps are each a round of their own, §12.1 #278; Dependabot's
npm security-fix pull requests still open) (the
kit's `check-docs` lets a Dependabot commit that touches only those files
through). Every job has a `timeout-minutes`, sized in ci.yml from measured runs;
ci.yml's jobs hold `contents: read` only. CI also runs nightly on main:
`.github/workflows/nightly.yml` (`schedule`, 09:32 UTC) calls ci.yml whole
(`workflow_call`), so GitHub's disabling of a scheduled workflow after 60 days
without activity stops only the nightly, never the merge gate (`gh workflow
enable nightly.yml` resumes it); a red nightly opens, or comments on, one open
"Nightly red" issue from nightly.yml's own `report` job, the one job with
`issues: write`.
`contract-deployed` (`scripts/verify-deployed-contracts.mjs`) compares each
generated file's sha256 header with the hash the live
`https://api.autom8x.ai/health/live` reports for its document and fails closed
— an unreachable host or an answer with no marker is red;
`platform-requirement.json` (`{"aheadOfDeployed": true}`) is the one reviewed
escape for a change that must land before the platform's, and `release:ios`
refuses any mismatch, escape or not.
The private-data scan (the kit's `node scripts/kit/private-data-scan.mjs`;
what it refuses, CLAUDE.md "Test data") runs on every commit (`--staged`,
`.githooks/pre-commit`), on every push (`--push`, `.githooks/pre-push`, over
the pushed commits; a finding or a scanner error refuses the push), and in the
change class's gate and ci.yml's "No private data" step (`--tree`). A pull
request from a fork gets no secrets, so its scan is red by design; the owner's
pull requests and pushes are scanned.
The kit's workflow lint (`node scripts/kit/workflow-lint.mjs`: zizmor 1.32.0,
pinned by sha256, offline and with no token, over `.github/workflows/`; it fails
closed, `--strict-collection`: a workflow zizmor cannot load is a failure) runs on
every push (`.githooks/pre-push`, after the scan, as `--pre-push` with git's ref
lines: the `.github/` of each commit the push names, each ref's tip, never the working tree; a tip with no `.github/workflows` is clean, a symlink or submodule there is named, not linted, and a `.github/workflows` that is one, or holds only those, fails), in the full class, and in
ci.yml's "Workflow lint" step; a finding is fixed by its rule, or ignored with
its reason in zizmor's config file beside the workflows (none yet).
`npm run hooks:install` (once per clone; `git config core.hooksPath
.githooks`) installs both hooks. Before every push, after the scan and the
workflow lint, `.githooks/pre-push` runs a gate chosen by change class (Round 21):
`node scripts/change-class.mjs --run --worktree`,
which reads the change against the merge base with `origin/main` (the working
tree included), prints its class, the commands and what it skips, then runs
them and refuses the push at the first red one, naming it. **docs** (Markdown
outside the full-class paths below): `check:docs`, `map -- --check`,
`audit:docs` and the records tests (the jest tests whose source reads a
Markdown path, found by a source search; full when that search finds none).
**code** (`app/`, `components/`,
`constants/`, `hooks/`, `lib/` but `lib/generated/`, `assets/`,
`__tests__/`): lint, the docs checks, typecheck, every static audit,
`verify:platform-contracts`, the private-data scan (ci.yml's "No private data"
step, the same command: `node scripts/kit/private-data-scan.mjs --tree`) and jest's `--findRelatedTests` for the changed files with the
no-skipped check — the whole `test:coverage` when a code file has no related
test or more than 15 code files change; a screen (`app/`) change adds the
real-router proofs (`__tests__/real-router/`), which the router loads by
directory, so jest relates none to a route file; `audit:presses` needs the
whole suite's coverage, so this class skips it
and says so; CI's Test job runs it on every pull request. **full** — `CI=1 npm run verify`,
`audit:dependencies`, the private-data scan and the workflow lint, everything CI runs but the exports
(111 s to green, 3 s to refuse a lint error, measured 2026-10-03) — for a
dependency file, the contracts, the kit, CI config and hooks, test tooling and
every script, the classifier itself, a deleted or renamed non-Markdown file, an
unrecognised path, an empty change, and any error the classifier catches (it
plans and runs the full set itself); `--full` forces it. The hook runs the full
set itself only when the classifier exits with anything but 0 (green) or 10
(red). CI runs the whole suite on every pull request
whatever the class; `git push --no-verify` is the bypass for a by-design red push,
the owner's by hand: in a Claude Code session `.claude/hooks/guard.mjs`
refuses it.
`npm run release:ios` (`scripts/release-ios.sh`; `--dry-run` rehearses the
refusals) builds and submits only `origin/main`, clean, with the `all-green`
of ci.yml's push run on HEAD concluded success — read in that run's check
suite (`scripts/all-green-on-head.mjs`), so the nightly's own `CI / all-green`
on the same commit is never counted — and the live AASA naming the app, and only a
build whose `gitCommitHash` is HEAD with the release's entitlements; `eas.json`
`cli.requireCommit` refuses an uncommitted tree. eas-cli is no dependency of
the app (Expo's version policy discourages one): its one exact version is
`eas.json` `cli.version`, which eas-cli enforces. The script reads it once, runs
every call as `npx --yes eas-cli@<that version>`, so a release never runs a
newer one, prints it beside the tree line and refuses when eas-cli reports
another. Bump it by hand there; a guard test refuses a range.
Both paths, each dry run included, then run expo-doctor on the tree, after the
contract check and before the Mac's toolchain: `npx --yes
expo-doctor@<EXPO_DOCTOR_VERSION>`, one exact version pinned in the script as
eas-cli's is (a guard test refuses a range), its output in
`.autom8x/release-ios/expo-doctor.log`. The script prints the doctor's "checks
passed" line and each failed check, and any non-zero exit refuses (`REFUSED:
expo-doctor failed: …`). EAS's cloud build runs the same doctor in its
`RUN_EXPO_DOCTOR` phase but ends a failed check as a warning, never a failed
build: build 46 shipped "20/21 checks passed", read by no one. By rule the
doctor is in neither `verify` nor CI: its version check asks Expo's server for
the SDK's newest patches, so a tree no commit has touched goes red whenever Expo
publishes one, and every pull request would go red on Expo's patch calendar,
against one round per dependency bump (`.github/dependabot.yml`, §12.1 #278). A
failed check is fixed by a reviewed pull request (`npx expo install --fix`, a
round of its own). The one escape is `package.json` `expo.install.exclude`,
Expo's own skip, which the doctor's version check honours: an entry lands only
through a reviewed pull request, and the release builds only clean `main`, so an
escape is reviewed and recorded by construction, as `platform-requirement.json`
is. No flag skips the doctor. A guard test holds the list below to `package.json`.

Excluded from the doctor's version check (`expo.install.exclude`), each with its reason:

- `typescript`: stays on 5.9 (Round E step 2, 0a98110): under 6.0.3 `tsc` gave
  9,113 errors outside the upgrade (TypeScript 6 no longer loads `@types/jest`
  and `@types/node` unasked), and npm refuses it (openapi-typescript 7.13.0, the
  latest then, asks for typescript ^5.x: `npm install` stops with ERESOLVE).

After a cloud build the script reads EAS's own logs of it
(`scripts/eas-build-findings.mjs`). The final `build:view --json`, saved as
`.autom8x/release-ios/build-final.json`, lists them in `logFiles`: signed URLs,
downloaded into `build-logs/` there and never printed. EAS's storage serves them
brotli-encoded, which macOS's curl cannot decode, so the reader decodes them;
the JSON log has one object a line, each phase's last line carrying its result.
The script prints the build environment (`EAS build environment:`, the VM image
and its Xcode), `EAS phase <NAME>: <result>` for each phase that did not end in
success, and EAS's doctor summary and failed checks. It refuses, before the ipa
is downloaded or anything is submitted, when the logs are empty or cannot be
read, or EAS's doctor phase is missing or did not end in success; the build is
kept, not cancelled. An ERRORED build prints the same findings before the script
exits. After the submit, the submission's own `logFiles` are read the same way:
its warn and error lines and any line naming an `ITMS-` code are printed, and
this never refuses, the upload being done. EAS listed no submission log for the
last three submissions (read 2026-11-27), so an ITMS code reaches us through
Apple's delivery email (the `testflight` skill's step 4).
`npm run release:ios -- --local` (Round 17, 2026-10-08) builds the same release on
this Mac instead of EAS's cloud — `eas build --local`, with Xcode (26.4 or later
for SDK 57, Expo's SDK 57 table, and before 27), CocoaPods and fastlane, which it
refuses without — and a CocoaPods whose `pod --version` gives no version number, as an
Xcode licence not yet accepted makes it (2026-11-04) — and so uses no EAS build
quota; every gate
above still applies, nothing moves HEAD or the tree during the build, the ipa's
entitlements are checked as the cloud build's are, and it is submitted with
`eas submit --path`. `--local --dry-run` proves the Mac's toolchain as well. It
refuses Xcode 27 and later: an app Xcode 27 builds launches on iOS 27 only with
the scene life cycle, which SDK 57 has only as an opt-in
(`expo-build-properties`' `ios.enableSceneSupport`) this app does not set, and
Xcode 27.2 could not archive SDK 55's pods (DESIGN-GAPS "Round 21's close").
`eas.json` names no build image, so the cloud path takes EAS's `auto` one:
build 46's log names it, `Using VM template "macos-tahoe-26.5-xcode-26.6"`, with
Xcode 26.6 (17F113), and each cloud build now prints its own (`EAS build
environment:`, above). Apple's ITMS-90725 on that build (Xcode 26.6's iOS 26.5
SDK): from April 2027 every upload, TestFlight's included, must be built with
the iOS 27 SDK. SDK 57 reaches Xcode 27 only through the scene opt-in above, so
the plan is Expo SDK 58, scenes on by default, before then (BUILD-PLAN 29.4.9
(6)), a round of its own. Preview and production EAS values are
supplied by the build environment; they are intentionally not committed to
`eas.json`. Since Round 7.5 that means the EAS-hosted `preview` and
`production` environments on the linked project (`@autom8x.ai/snoopy-mobile`):
each release profile names its environment in `eas.json`, both environments
carry the three values, and `app.config.js` refuses a release build missing
any one of them at config time, so a misconfigured cloud build fails before
anything ships. Since Round 7.5M the redirect URI and the auth base stored
there are also compared byte-for-byte against the deployment's strings, so a
well-formed value for the wrong host cannot ship either. One `eas.json` absence remains deliberate: no `channel` keys,
because the app has no update runtime (`expo-updates` is not a dependency and
a channel would route an OTA update to a build that cannot receive one). The
`submit.production` block exists since Round 16 (BUILD-PLAN 24.7.1): the App
Store Connect record's Apple ID and the Team ID, both public identifiers. The
upload itself authenticates with the App Store Connect API key EAS holds for
the project, created by the owner through `eas credentials` on 2026-09-30, so
no Apple account name or password is written anywhere. The history is in
`ROUND-7.5-OBSERVATIONS.md`. The release's steps are the `testflight` skill
(`.claude/skills/testflight/SKILL.md`).

The fresh audit must also inspect the simulator or device, exercise reachable
refusal and auth states, compare every screen with the website's page list,
validate EAS configuration, and report any live journey that external
configuration makes NOT OBSERVED. It must not convert NOT OBSERVED into PASS.

## Release configuration, pinned

Three values differ between a simulator, a preview build and production, and
`app.config.js` refuses a preview or production build that lacks any of them
or carries a wrong one:

- `EXPO_PUBLIC_BACKEND_API_ORIGIN` — the Edge origin the bearer calls use,
  HTTPS in release.
- `EXPO_PUBLIC_NATIVE_REDIRECT_URI` — must equal
  `https://app.autom8x.ai/auth/native/callback` byte-for-byte (ADR-0017; the
  Edge's `NATIVE_APP_REDIRECT_URIS` compares by exact string). The iOS
  associated domain and the Android verified app link are derived from it.
- `EXPO_PUBLIC_NATIVE_AUTH_BASE_URL` — where the SYSTEM BROWSER opens the
  ADR-0017 start leg; must equal `https://www.autom8x.ai/api/platform`. The
  Edge keeps the OAuth transaction in a `__Host-` cookie, which is host-only,
  and its deployed callback sits on the public web origin behind the website's
  `/api/platform` rewrite (manifest §12.1 #79). A start leg opened on the API
  origin sets a cookie the callback never receives and every native login ends
  at the website with `exchange_failed`. Measured 2026-09-03; the evidence is
  in `ROUND-7.5-OBSERVATIONS.md`.

All three live in the EAS-hosted `preview` and `production` environments of
the linked project `@autom8x.ai/snoopy-mobile` (`extra.eas.projectId` in
`app.json`, pinned by `__tests__/app-config.test.js` through the real config).

## App Store listing (BUILD-PLAN 24.7.4)

The text the owner pastes into App Store Connect, drafted from this repository on
2026-10-05 and approved through its pull request. No tool pushes it: EAS Metadata
has no App Privacy fields, and the demo account is typed into App Store Connect,
never committed. The record already holds the category (Business), United States
availability and a free price (BUILD-PLAN 24.8.6).

| Field                  | Text                                                                                                                          |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Subtitle (30)          | Run and approve your workflows                                                                                                |
| Promotional text (170) | Start your workflows, approve the ones that wait for you, and see every run, from your phone, on the same account as the web. |
| Keywords (100)         | workflow,automation,approvals,invoices,documents,operations,business,teams,AI                                                 |
| Support URL            | https://www.autom8x.ai/contact                                                                                                |
| Marketing URL          | https://www.autom8x.ai                                                                                                        |
| Privacy Policy URL     | https://www.autom8x.ai/privacy                                                                                                |
| Screenshots            | iPhone and iPad sizes both: `app.json` sets `ios.supportsTablet`                                                              |

**Description**

> Autom8x runs the workflows your business sets up, such as checking invoices against
> your rules, and puts them in your pocket.
>
> - Flows: add one from the catalog, set it up, and run it with its details and a file.
>   Pause or archive it when you need to.
> - Activity: every run and each of its steps. Approve or reject the runs that wait
>   for a person.
> - Notifications: a push when a run needs your approval or fails. Optional.
> - Connections: connect the accounts a flow uses, such as Google.
> - Teams and organization: create teams, approve requests to join, and verify your
>   organization's email domain.
> - Billing: see your plan. Upgrading or managing it opens our billing page in your
>   browser.
> - Account: sign in with Google, Microsoft or Apple and link them; export your data;
>   delete your account.
> - An optional Face ID lock.
>
> The same account works on autom8x.ai.

**Review notes** (the demo Google account goes in Sign-In Information, never here)

> Sign-in is with Google, Microsoft or Apple only; there is no email and password. The
> demo account is a Google account, in Sign-In Information. The app is offered in the
> United States only, and has no in-app purchase: Upgrade and Manage billing open our
> billing page, run by Stripe, in the browser. Account deletion is in Settings ›
> Account. Notifications are optional (Settings › Notifications). The demo workspace
> has the flow Invoice check: run it with a vendor, an amount and a reference; an
> amount above 500 waits for approval in Activity.

Invoice check, the demo flow these notes name, leaves production with the backend
release that carries BUILD-PLAN 25.4.5 (the two test automations retired the day
Invoice Processing is live), so these notes are redrafted before submission (24.7.4).

**App Privacy answers.** As published in App Store Connect by the owner on 2026-10-13,
in three publishes, the first and the last from answers a session recommended that day. The
first, at about 16:02Z, gave the Privacy Policy URL https://www.autom8x.ai/privacy, Yes to "Do
you or your third-party partners collect data from this app?", and nine types, each for "App
Functionality" only, "Linked to the user's identity" and not used for tracking. The
second, at about 17:46Z, was an intermediate publish that the owner corrected. The last, at
about 17:53Z, after a review of this record, added Payment Info and Purchase
History on the same terms, and Analytics as a second purpose of Other Diagnostic Data:
the eleven types below. After it, the owner's screenshot of App Store Connect's product
page preview shows six categories under "Data Linked to You" (User Content,
Identifiers, Contact Info, Purchases, Diagnostics, Financial Info) and no "Data Not
Linked to You" column; the preview names categories only, so Payment Info, Purchase
History and the Analytics purpose are on the owner's word. No advertising or analytics
SDK is among `package.json`'s dependencies, and nothing is shared with a data broker.

| Apple's data type                     | Answer        | Why                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ------------------------------------- | ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Contact Info › Name                   | Collected     | Google, Microsoft or Apple return it at sign-in, to the platform account                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Contact Info › Email Address          | Collected     | Sign-in, and the support form's email, the one field the platform requires (`app/(tabs)/settings/support.tsx`, `lib/platform/support.ts`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Financial Info › Payment Info         | Collected     | Bills & Receipts (`automations/invoice-processing` in `snoopy-automations`) reads from a run's file how a receipt was paid — card, cash, check, bank transfer or other (`paymentMethod`) — and a card's last four digits when they are printed (`cardLast4`), both in `snoopy-automations/automations/invoice-processing/prompts/extract-documents.v1.json`; its setup takes the company card's last four digits (`companyCardLast4`, `snoopy-automations/manifests/invoice-processing.v1.json`): "A receipt that shows another card waits for approval". This app uploads the file (`components/automations/run-file-field.tsx`) and sends the setup (`lib/platform/automations.ts`)                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Financial Info › Other Financial Info | Collected     | From the same file, Bills & Receipts reads a bill's or receipt's amounts — subtotal, tax, total, amount due — a bill's due date and payment terms, and a supplier statement's balance and the invoices, payments and credits it lists; its setup names the company's QuickBooks accounts, such as Paid from, "The bank or credit card account the company pays receipts from"                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| User Content › Photos or Videos       | Collected     | Take photo (25.8.3): a camera photo, re-encoded as a JPEG, is uploaded as a run's file; declaring it is the conservative answer                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| User Content › Customer Support       | Collected     | The support form's text                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| User Content › Other User Content     | Collected     | Files given to a run (`components/automations/run-file-field.tsx`), a flow's setup, approval decisions                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Identifiers › User ID                 | Collected     | The Autom8x account every request acts as                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Identifiers › Device ID               | Collected     | The push token, sent to `PUT /v1/session/devices` (`lib/platform/devices.ts`); declaring it is the conservative answer                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Purchases › Purchase History          | Collected     | Bills & Receipts records the business's purchases in its QuickBooks Online company, "a bill as a bill, a receipt as an expense, a credit note as a vendor credit" (`snoopy-automations/manifests/invoice-processing.v1.json`), each naming its seller, with its date, its amount and a category chosen by what the purchase was for, `spendType` (`snoopy-automations/automations/invoice-processing/src/decide/plan.ts`, `snoopy-automations/automations/invoice-processing/src/writes/bodies.ts`); each run keeps what it recorded with its results                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Diagnostics › Other Diagnostic Data   | Collected     | No crash-reporting or analytics SDK is in `package.json`, but the platform's servers keep operational logs of the requests the app makes — in the Privacy Policy's words, "Standard operational logs (request metadata, IP addresses, timestamps, errors) used to run, secure, and debug the service" — so declaring it is the conservative answer. Its purposes are App Functionality and Analytics, since the policy also says "To improve it: aggregate, de-identified usage analysis."                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Every other type                      | Not collected | Phone Number, Physical Address, Health & Fitness, Credit Info, Location, Sensitive Info, Contacts, Emails or Text Messages, Audio Data, Gameplay Content, Browsing History, Search History, Surroundings, Body, Other Data Types: nothing in the app asks for or reads them (no screen and no flow asks for a phone number or a postal address; nothing reads a credit score; Face ID stays on the device, `expo-local-authentication`; Search flows filters on the phone; the camera's microphone is off, `app.json`). Other User Contact Info: the app sends none besides the email address; the push token, which reaches the phone, is declared as Device ID. Usage Data (Product Interaction, Advertising Data, Other Usage Data): no analytics or advertising SDK in `package.json`, and the app shows no ads; the Privacy Policy's "Usage and log data", the platform's request logs, are declared once, under Diagnostics, for App Functionality and Analytics. Crash Data, Performance Data: no crash-reporting SDK in `package.json` |

## Runtime architecture

- `lib/generated/platform-contracts/` is generated from the Edge, automations,
  and connections OpenAPI documents, `block-fixtures.ts` from the
  backend's `packages/contracts/fixtures/blocks/*.json` (all read from the
  backend or its committed copy, `lib/generated/snoopy-backend/`), and
  `block-required.ts` (each block type's required fields) from the `Block`
  schema in automations.yaml. Do not hand-edit it.
- The run, item and file pages draw the platform's page body (backend
  ADR-0048): `readRun` and `readItem` send `shape=blocks`, and
  `components/blocks/block-list.tsx` draws each block by its type's renderer
  — one per type of the generated `Block` union, each made from a component
  the app has — and `FALLBACK` (`lib/content/screen-states.ts`) for a type,
  form or part this build does not know — and for a known block missing a
  required field, or whose renderer throws. Every fallback is logged once,
  through `NotDrawnFallback` or `Catch` (round 21; the reasons are listed in
  DESIGN-CONTRACT.md, "A block that cannot be drawn"). Blocks are text, never markup
  (`__tests__/no-flow-code.test.ts`). An installed build that predates this
  never sends the parameter and keeps the legacy answer.
- `lib/platform/client.ts` is the sole runtime transport boundary. It uses
  `openapi-fetch`, attaches the current bearer token through middleware,
  applies a timeout and `no-store`, and maps RFC problem responses. A 429 is
  said as "busy, try again in N seconds" from its `retry-after` and never as
  signed out; its public `details` travel with it, so a run refused for a full
  queue (`queue_full`) is said in the owner's words. A 403 naming
  `outside_org_domain` is told to the tabs' layout once, here, through
  `lib/platform/session-recovery.ts` (`onOutsideSignIn`; S1-11), whichever
  read it answers. A 401 is renewed once and sent once more, but for one
  that is an answer about the attempt: `/v1/connections/native/complete`'s
  401 naming a `details.reason` — the completion refused after the bearer was
  accepted, such as an EHR sign-in's `no_refresh_token` (backend ADR-0054,
  Round 22) — goes back to its caller as it came, so the reason is said and
  the spent code is not sent again (`answersTheAttempt`). An EHR sign-in
  (`smart-launch`) goes through `connectOAuthProvider` with its `credentials`
  (DESIGN-CONTRACT "Settings › Connections") — `{vendor}` alone for a vendor
  with a fixed address — and no `scopes`: the platform asks the chosen
  vendor's own (backend ADR-0055), and the EHR's whole list, 72 since then,
  is past the 32 `authorize` takes. Its one raw `fetch` is `putFileToSignedUrl`, the credential-less
  PUT of a file's bytes to the URL the platform signed; `audit:platform` admits
  exactly that one. Since 24.12 its one native download is
  `downloadSignedFile`, the credential-less save of a signed file's link into
  the app's cache (the complete export, each of its parts since §12.1 #181;
  the run package's PDF and Excel since round 24); `audit:platform` admits exactly one `downloadFileAsync(`, there.
- `lib/platform/*.ts` exposes typed reads and mutations. Screens do not call a
  network primitive. `readConnectionProviders` is the one provider list: the
  platform's `providers`, then its `publicProviders` (public services, no key)
  as rows with `authType` `none` (`keylessProviders`), so every screen reads a
  public service as connected.
- `lib/platform/agreements.ts` (Round 21 stage 2, C3; backend ADR-0049) reads the
  health data agreement (`GET /v1/agreements/health-data`) and accepts it
  (`POST /v1/workspaces/{workspaceId}/agreements`) — in Set up's "Contract and
  accept" section for a `healthData` flow, with the workspace's acceptance
  (`GET …/agreements/health-data`, owner or admin; ADR-0049 amendment 2, builds
  37 and 39 wave 2), and after a run's start, or a turn-on on the flow's own
  page, was refused `agreement_required` (~~an add's~~ until wave 2); and the
  workspace's signed documents
  (`GET …/documents`, with Organization; one copy, `GET …/documents/{documentId}`,
  only when its row is opened), both the workspace's owner's or admin's only, a
  member answered 403 (backend ADR-0049 amendment 1, `snoopy-backend` #269).
  What the screens draw is DESIGN-CONTRACT's (Setup/configure, Flows/agreement,
  Organization, Organization › a document).
- `lib/platform/session-store.ts` stores access/refresh credentials only in
  `expo-secure-store` with `WHEN_UNLOCKED_THIS_DEVICE_ONLY` — and beside them
  push's device id and its "Not now", cleared with them.
- Device push (build 11, D8; BUILD-PLAN 24.13.6): `expo-notifications` and
  `expo-device` at the SDK 57 pins, and the `expo-notifications` plugin in
  `app.json`, whose prebuild writes the `aps-environment` entitlement — none is
  hand-written, which `__tests__/app-config.test.js` holds.
  `lib/platform/devices.ts` registers the phone with `PUT /v1/session/devices`
  and, on sign-out and before the logout, unregisters it with
  `DELETE /v1/session/devices/{deviceId}`. `hooks/use-push-registration.tsx`
  keeps an iOS phone that already allows notifications registered (every
  sign-in, every token change), shows the banner in the foreground and opens a
  tap's run or Approvals — and since round 23 an email's or a push's link,
  `https://<the callback's host>/runs/<id>?workspace=<id>` or
  `/approvals/<id>?workspace=<id>`, in the workspace it names
  (`linkTargetOf`; `app/+native-intent.tsx` sends both paths to the splash when
  they start the app, and leaves the open screen when it is already open;
  `app.config.js` adds the two Android path prefixes, iOS's `applinks` claim
  covers them); the inbox's card and the notifications offer
  (`app/(auth)/notifications-offer.tsx`) — once after a sign-in (round 24 P8), and
  at a kept session's cold start past the cover or the Face ID lock
  (`nextAfterColdStart`, backend §12.1 #301) — are the only asks, each only where
  iOS can still ask and no Not now is kept (`offersPushAsk`).
  `lib/platform/notifications.ts` reads the inbox, marks rows read, dismisses
  one and — since round 24 — empties it (`clearInbox`,
  `POST …/notifications/clear`, Clear all). Android and a simulator register
  nothing. The library's own request to Expo's token service
  (`getExpoPushTokenAsync`, since build 11, D8) is the transport's third
  credential-less exception, in no file of this repository, which
  `audit:platform` does not see because it reads this repository's source. No
  session credential goes with it, and the token it answers reaches the
  platform only through `lib/platform/devices.ts`, in the
  `PUT /v1/session/devices` body — never a log, a URL or the enclave.
- The A8X run package (round 24 P12; backend ADR-0045): `lib/platform/runs.ts`
  `createRunPackageFile` (`POST …/runs/{runId}/package`) answers a signed link,
  never bytes; `requestRunPackageFile` asks once more after any 503, waiting
  `packageRetryWaitMs` — its `retry-after` up to 10 s, 2 s when it names none,
  no retry past 10 s (the website's rule; a 503 with `retry-after` is
  `PlatformBusyError` in the transport, `lib/platform/client.ts`, still a 503) —
  and refuses a file in another format than asked or over
  `RUN_PACKAGE_MAXIMUM_BYTES` (25 MiB, the platform's bound) with
  `RunPackageFileRefusedError`. The file is saved through `downloadSignedFile`.
  A link that is not https (`SignedLinkUnusableError`) or a file not saved
  (`FileNotSavedError`, both `lib/platform/problem.ts`) is said in those words
  on Settings › Data and as the website's "Could not open the package. Try
  again." on the package page (`packageNotOpened`). `lib/platform/signed-file.ts` holds the
  ways a signed file is handed on, for the file pages, the run package and
  Settings › Data's export alike (Round 21, the owner's Q7: Download, then Share,
  `components/files/file-actions.tsx`): `signedLink` (https only);
  `saveSignedFile`, Download — on iOS saved into the cache, then into the folder
  picked in Files (expo-file-system's `Directory.pickDirectoryAsync`, no new
  module, no share sheet) under the file's name without any folder it carries,
  the cache's copy removed; on Android the link
  opened; and `shareSignedFile`, Share — on iOS only (`sharesFiles`) the file
  itself to the share sheet, never the link, then removed (~~iOS saves, shares
  and removes it; Android opens the link~~, Download until Round 21). The package page draws
  the saved PDF in `react-native-webview` (13.16.1, MIT, the SDK 57 pin; a new
  native module, so build 24 is a new build): the cached file only, its folder
  the only one it may read — it loads nothing over the network.
- Liquid Glass (round 23, A3): `expo-glass-effect` at the SDK 57 pin, drawn
  only through `components/glass-surface.tsx` — the system's glass on iOS 26,
  `expo-blur` under a tint below it, the opaque card on Android — on the tab
  bar's capsule, the header circles and the drop-down panels. It makes no
  request.
- A run's file (BUILD-PLAN 25.8.3): `expo-image-picker` and
  `expo-image-manipulator` at the SDK 57 pins. Take photo is the camera, asked
  for at the press; Upload is `expo-document-picker`, held to a PDF, a JPEG or
  a PNG — or, for a field that names its types (`acceptedContentTypes`, backend
  ADR-0046), to those, a Word file sent as it is, and Take photo only where a
  JPEG is taken (`takesPhotos`). Every image is re-encoded once on the phone —
  upright, its long side at most 2,576 px, a JPEG at 0.9
  (`lib/platform/run-image.ts`) — and sent by the same signed upload as any
  file; neither library makes a request. An item's file (Round 19) is sent the
  same way, then named in `createItem` (`lib/platform/automations.ts`: `readItems`,
  `createItem`, `readItem`, `archiveItem`, and `createRun`'s `itemId`). The
  `expo-image-picker` plugin in `app.json` gives the camera the app's own
  sentence and turns the microphone and the photo library off, which
  `__tests__/app-config.test.js` holds through Expo's own mod compiler. Home's
  card on iOS also offers Photo Library (build 43 item 3): Apple's photo picker
  (`launchImageLibraryAsync`, which Expo's SDK 57 presents as
  `PHPickerViewController`), which needs no photo-library permission, so the
  library stays off; since the owner's decision 19 (a) of 2026-11-15 every file
  field's Upload on iOS offers it, through the same sheet. A file a field lets
  go of before a run takes it — its x, a choice that replaces it, the job
  card's Cancel — is discarded at once (decision 17): `discardUpload`
  (`lib/platform/automations.ts`, `DELETE
  /v1/workspaces/{workspaceId}/uploads/{artifactId}`), in the background,
  saying nothing whatever it answers. Its route is typed in that file until
  the platform's contract publishes it, then regenerated
  (`npm run generate:platform-contracts`; DESIGN-GAPS "Round 22 phase A").
- A phone number or email in a list row (builds 37 and 39, the owner's item 11;
  `components/blocks/contact-text.tsx`): `expo-contacts` (~57.0.9) and
  `expo-clipboard` (~57.0.2), native modules, so they ship in a new TestFlight
  build, never an update. A tap opens Apple's own unknown-contact card with the
  value filled — `presentFormAsync(null, contact, { allowsActions: true })`
  from `expo-contacts/legacy` (SDK 57's `presentFormAsync` from
  "expo-contacts" throws) — whose call, message, FaceTime and mail buttons and
  Create New Contact / Add to Existing Contact are Apple's. On Android, or if
  the card fails, a sheet: Call (`tel:`), Message (`sms:`) or Email
  (`mailto:`), Copy (`setStringAsync`), Cancel. The `expo-contacts` plugin in
  `app.json` sets `NSContactsUsageDescription` to "Autom8x adds a candidate's
  phone or email to your contacts when you ask." (and adds Android's contacts
  permissions), which `__tests__/app-config.test.js` holds. Neither module
  makes a request; whether Apple's card saves without the Contacts permission
  is not documented — a device check (DESIGN-GAPS, builds 37 and 39).
- `hooks/use-session.tsx` resolves `/v1/session` before routing. Protected tabs
  fail closed unless that response positively establishes `signed-in`. A 401
  clears the local credential; an outage does not.
- `lib/platform/native-auth.ts` implements ADR-0017's backend-mediated sealed
  handoff. `expo-web-browser.openAuthSessionAsync` opens the external system
  user-agent at the configured auth base (falling back to the API origin); the
  app owns only its device PKCE pair and never receives provider tokens. A
  device with no browser gets a `failed` outcome, not an uncaught rejection.
  `expo-auth-session` is deliberately not used because its `AuthRequest`
  models an app-owned OAuth authorization request with a required client ID,
  while this app is not the OAuth client.
- `lib/platform/workspaces.ts` backs the workspace switcher (Settings'
  WORKSPACE row and the scope control) with the two published operations the web
  switcher uses: `GET /v1/workspaces` and `PATCH /v1/session/active-workspace`.
  The backend session owns "active"; the app mutates, then re-reads
  `/v1/session` through `useSession().reload()`. A rename, a new organization
  and a join drop the shared snapshot's copy of the list, and the whole
  snapshot is emptied when a session ends or begins (24.12).
- `lib/platform/runs.ts`'s `readAllApprovalsNow` reads the approvals past the
  shared snapshot. A run's page or its Run details (`useRunDetail()`, below)
  whose run is held with no approval form in its blocks yet reads the run
  again, and its approvals that way, every 2 s and at most ten times, until the
  form comes or the run leaves held (backend ADR-0048). The read that saw the run turn
  held took the approvals from the 15 s snapshot, from before the approval was
  asked (round 25, the review's R5c 1).
- `lib/platform/automations.ts`'s `decideApproval` drops the snapshot's
  approvals when an Approve is refused 409 `approval_expired` with `expiredBy`
  (S1-8b; backend §12.1 #252): the platform expired the approval before it
  refused, so Approvals and the run's page read it again; no other refusal
  drops anything (DESIGN-CONTRACT "Approvals").
- `lib/platform/automations.ts`'s `readItemFile` and `readRunFile` answer a
  file's short-lived signed link, never its bytes (build 28): an item's own file
  and each file a run's job uploaded. The link downloads the file as an
  attachment, so the app fetches the bytes from it itself to show or share it. `components/files/file-view.tsx` draws a
  PDF, a JPEG or a PNG by its type, saved in a folder made for that one view
  (`downloadSignedFile`'s `freshFolder`) for a WebView with no JavaScript
  (`components/files/file-frame.tsx`, which a picture block's scanned page
  shares), and its Download and Share each take a fresh link (`FileActions`;
  ~~its Download hands a fresh link to `shareSignedFile`~~ until Round 21).
- `lib/platform/runs.ts`'s `readRunsPage` asks the runs list as Activity
  shows it (Round 21, backend ADR-0048 amendment 1): `q`, `status` or
  `needsReview` (never both), `since`, the flow, `sort` and `page`, answered as
  one page of 25 and `total`; `readRuns` keeps today's newest 100 for Home.
- `hooks/use-resource.tsx` and `components/screen-state.tsx` provide explicit
  loading, offline, platform-error, and empty states.
- `lib/view/` performs the published wire-to-Nocturne mapping and owns no
  workspace truth.
- The rules every screen shares (ADR-0032, BUILD-PLAN 24.3.6):
  - `administers()` in `lib/view/roles.ts` decides owner and admin controls.
  - `workspaceIfShown()` in `hooks/use-session.tsx`, with a resource's
    `loadedFor`, binds an action to the workspace its screen loaded, or it is
    refused with `WORKSPACE_CHANGED`.
  - `useIntentKeys()` keeps a resubmission's idempotency key.
  - `refusalMessage()` in `lib/content/refusals.ts` says a refusal in the
    website's words.
  - `withoutArchived()` (`lib/view/catalog.ts`): an archived subscription is
    absent — never a workflow, never Added. The catalog's `subscribed` counts
    one, so it never answers Added.
  - `deletionOutcome()` (`lib/content/deletion.ts`): every answer
    `DELETE /v1/account` gives a bearer caller, in ADR-0028's words. Never
    say "deleted" for a lost answer, and never read the session after a
    failed delete (DESIGN-CONTRACT "Mutations", Account).
  - `hostedAddress()` (`lib/platform/billing.ts`) and `websiteOrigin()`: the
    only addresses the app opens outside itself, https only.
  - `Pressable` and `pressed()` (`components/pressable.tsx`): every press
    ticks, through the one helper; a press with no handler, a disabled
    control and the signed-out cover give none (build 11, D7).
  - `heldAs()` (`lib/view/catalog.ts`): a workspace holds a flow once (the
    owner's build 12 item 9) — any subscription of its template that is not
    archived, in any team or the whole workspace. Add reads a held flow
    "Added ✓" and Setup configures it, never adding a second; a copy Setup
    has just added is held from that moment (the build 13 review).
  - `addedAgainAs()` (`lib/view/catalog.ts`): an archived flow's live twin —
    the same template in any team or the whole workspace (`heldAs`, the
    owner's build 12 item 9) — and with one, no "Unarchive" (D3).
    `scopeLabels()` labels every flow (D4).
  - `OpenRow` (`components/open-row.tsx`): every row that opens a page from a
    run or an item — a list block's rows, a file block, a run's "Run details" —
    the height of a drop-down's row, its arrow on the right (build 28, F5 and
    F9).
  - `useRunDetail()` (`hooks/use-run-detail.ts`): one run as its page and its
    Run details read it, bound to the workspace it was opened in.
- Billing (ADR-0032; the contract's rule, with Free's and Pro's drawn prices,
  is `DESIGN-CONTRACT.md`, Round 16 (24.6), Billing): the app re-reads
  billing when it returns to the foreground. The enrolled plan is one rule,
  `lib/view/billing.ts`, shared with the plan's name on the Settings index —
  Billing's value, before the arrow (the owner's build 12 item 2) — which
  reads the workspace's billing quietly through the shared snapshot for an
  owner or admin (D1). The app is offered in the United States App Store
  storefront only; selling elsewhere needs a storefront check first.
- `npm run verify` ends by emitting `.autom8x/repo-facts/snoopy-mobile.json`
  (gitignored). The backend's round close commits it, so the manifest quotes
  this repository's counts rather than reading its files.

## Platform observations

The Round 6 audit (2026-08-18) ran against a local Compose stack whose public
readiness was 503; Round 7.5 (2026-08-27) observed the Android launch and the
EAS cloud build against the deployed Edge; Round 7.5M (2026-09-03) found and
fixed the start-leg cookie topology and staged the authenticated §1 journey.
The live record for all three, including what remains NOT OBSERVED and why, is
`ROUND-7.5-OBSERVATIONS.md`. The client renders every live refusal it meets and
does not substitute fixtures or bypass the guard.

An exact copy of this checkout produced an iOS Release build with **zero errors
and zero warnings from the app target**. The build emits ~2,700 warnings in
total, every one of them from third-party headers under `ios/Pods/` (React
Native and Expo), and none from any file in this repository. The earlier
"zero errors or warnings" wording overstated that and is corrected here.
That build was installed and launched as
`ai.autom8x.snoopy` on the iPhone 16 Pro / iOS 18.6 simulator, where the real
onboarding screen was observed. The copy used a path without spaces because the
current Expo/React Native CocoaPods scripts split the checkout path at the
space in `Business Infra`; the direct build from this checkout therefore fails
before app code runs. No source or generated native file was patched to hide
that upstream limitation. Both platform exports passed, but an Android native
launch remains unobserved because this host has neither `adb` nor `emulator`;
an EAS cloud build also remains unobserved.

That observation is not a claim about a future environment; the Round 6 audit
rechecked it and Round 7.5 superseded it with the cloud build.

## Scope and handoff

The current contract and screen-to-operation map are in
[`DESIGN-CONTRACT.md`](DESIGN-CONTRACT.md). The process records live only in
the private `snoopy-backend`, under `docs/records/snoopy-mobile/`, each at the
path it had here (CLAUDE.md "Records"; moved 2026-11-15): the current findings,
with the items carried open from earlier rounds, in `DESIGN-GAPS.md`; the
Round 6 audit record and its deliberate gaps, and Round 16's findings, in
`DESIGN-GAPS.archive.md`; each round's preamble in
`snoopy-backend/docs/records/snoopy-mobile/docs/records/round-record.md`; the
Round 7.5 and 7.5M observations, findings and the state of 19c in
`ROUND-7.5-OBSERVATIONS.md`. This repository's documents and comments cite
them by name.

The governing master plan and round playbook live in the sibling private
`snoopy-backend` repository. This repository may read them and must never edit
that repository during a mobile session.
