# Eskivoski Games Website

Use [Coordination](https://github.com/Eskivoski/Coordination) to ask questions, report bugs, and track development tasks.

[Master 5.6.2](https://github.com/Eskivoski/Core/tree/main/docs/master) · [Pinned documentation](https://github.com/Eskivoski/Core/tree/master-v5.6.2/docs/master) · [Playtest](https://github.com/Eskivoski/Core/blob/main/docs/master/PLAYTEST.md)

Website owns the browser shell, Play, sign-in and My Games. Core owns the room, seat permissions, orders and simulation. Library supplies the scenario. See the [Edition 1 baseline](https://github.com/Eskivoski/Core/blob/main/docs/master/BASELINE.md).

## Installable Midway website

Serve the release's `Website/` directory as the static root of an HTTPS
origin, with `index.html` served at `/`. Route `/play/midway/` and its
descendants to Core on the same origin, keeping the prefix in proxied requests.
Core uses `PUBLIC_BASE_PATH=/play/midway` and an external configuration for
verified email sign-in, P1 authorization and persistence.

[The runtime inventory](scripts/midway-runtime-files.json) lists the exact
source files used for this installation, including the two font licenses. The
release builder installs `midway-settings.js` as `Website/pilot-settings.js`.
The installed site derives the fixed game path from the current HTTPS origin.
Keep the files byte-identical across installations. The development checkout
continues to use its original `pilot-settings.js` and preview scripts.

Play requires a matching Midway P1 service with email sign-in and both demo-only
and pilot-reference login disabled. My Games uses the verified session and its
view tag to load Core's authorized room list. A sponsored guest can reopen a
room listed for their account. The Welcome Pack and policies are available
with subscriptions shown as unavailable in this installation.

After creating a multiplayer game, open **My Games** and find it under
**Games I host**. Choose **Copy invitation** to invite the first opponent.
Once the seat is taken, **Copy return link** lets the same opponent sign
back in. The check mark confirms a successful clipboard write. Select the
game itself to reopen your own seat. Guests can also return through
**Games I joined** without using a link.

Hosts can delete a game in any mode or phase. Choose the trash button in
**Games I host** and review the warning in that row. **Cancel** or Escape
keeps the game. **Delete** permanently removes it for both players. Website
checks the current session, sends a confirmed request with its view tag and
reloads the authorized list after Core confirms deletion.

The installed list groups Midway rows by `role` and uses `joined` and `paused`
from Core. Rows without a role retain their original re-entry link. Only a
host's unfinished multiplayer game offers a copy action. It posts the
scenario ID to `api/partida/<id>/link` with the verified view tag and rechecks
that session before copying. The token stays in the direct Core URL fragment
on the clipboard. Website never puts it in a bookmark or the page.

If a game loses access, return with the email used to take that seat. Play
keeps the room bookmark while you sign in. Use **Change account** to sign out
and try another email, or **Retry** to recheck the current account. The same
actions are available in My Games, including when the list is empty. Website
checks the current session and authorized room list before reopening a game.
Re-entry uses the saved seat and does not redeem an invitation.

Run the selected-file browser check with Node 24, Playwright, Chrome and
OpenSSL. Set `L02_SCRATCH` to an absolute, existing temporary directory outside
the checkout. Set `CHROME_BIN` and `OPENSSL_BIN` if needed. The test copies
the exact inventory once, creates a disposable TLS certificate and serves the
same copy from two loopback HTTPS origins with dynamically allocated ports.
The test simulates P1 responses, existing room memberships and clipboard writes. Use the
integrated Core acceptance test to verify real room creation and invitations.

```sh
node --test --test-concurrency=1 tests/midway-install-browser.cjs tests/scenario-routes.test.mjs tests/scenario-browser.cjs tests/family-pilot-browser.cjs
```

## Interactive preview

Serve this checkout with any static HTTP server. The homepage does not require a build step.

```sh
python -m http.server 8000 --bind 127.0.0.1
```

Open [http://127.0.0.1:8000](http://127.0.0.1:8000). Narrow the window to try the mobile menu and single-column catalog. The header and footer stay visible as the page scrolls. The preview links to the policies and scenario summaries. Account and demo buttons lead to a notice while those features are unavailable.

Add entries to [scenarios.js](scenarios.js) to extend the catalog. Standalone high-resolution image assets for the hero, four scenario cards, and access-pack panel are available in [assets/artwork](assets/artwork/README.md). These are separate illustrative assets generated to match the design mockup. The page layout should place them as independent image elements, with the text and controls rendered as live HTML.

## Private Midway pilot

Stage the Website on a new path and set `MIDWAY_WEBSITE_PREVIEW_DIR` on the Supabase-enabled Midway pilot to that path.

```sh
node scripts/stage-midway-pilot.cjs /path/to/new-pilot-website
```

Open `/web/` on the pilot origin, including its base path if configured. Sign In sends an email code for both new and returning players. After signing in, My Games lists the signed-in player's Midway rooms. The Midway card opens the pilot lobby. To enable the Play flow in an isolated preview, export `scenarioPlay = true` from `pilot-settings.js` alongside `midwayPilot = true`. Set each connected scenario’s `id` to its canonical Library ID and `launchBase` to its service path relative to the pilot game base. The service must return the same `scenarioId` in `api/access` and expose the existing email sign-in routes. The Play button rechecks the verified session and opens the demo or full lobby according to the response. Core checks account, seat and scenario permissions. An ordinary static preview keeps the account notice.

### Scenario routing and saved games

Give each connected card a unique Library ID and a distinct same-origin directory relative to the game base, ending in `/`. The current catalog connects only Midway. Directory paths can belong to one Core process. Website never uses a destination supplied in a saved-game row.

Play calls the selected directory's `api/access?scenarioId=…`. The embedded link uses `#play=` followed by the encoded path and query, e.g. `/pilot/demo?scenarioId=midway-1942`. The same query accompanies the lobby and `partida/<room-id>`. Keep the account session valid at the game base and each directory. Core must validate the route and bind new rooms to the selected scenario.

At the game base, `GET api/partidas` must aggregate rooms authorized for the current player. Include `scenario: { id, version, ruleset, rulesVersion }` per row. A compact `scenarioId` is also understood and must agree if both appear. Only the single Midway catalog accepts legacy rows without either field. Embedded re-entry rechecks membership by scenario and room, independently of creation modes. Core remains responsible for authorization, guest sponsorship and selecting the room’s saved revision.

Run the routing tests with Node 24. The browser suite also requires Playwright and Chromium, or set `CHROME_BIN` to an installed Chrome executable. It intercepts all page requests and injects test scenarios in memory. It does not exercise a live Core service.

```sh
node --test tests/scenario-routes.test.mjs
node --test tests/scenario-browser.cjs
```

## Local two-family pilot

From the Website checkout, stage a copy into a new directory outside the checkout. The parent directory must already exist. Use the resulting directory after the command succeeds.

```sh
node scripts/stage-family-pilot.cjs NEW_DIRECTORY
```

Set Core's `MIDWAY_WEBSITE_PREVIEW_DIR` to the generated directory and open `/pilot/web/` on the same loopback origin as Core. `/pilot` is the example `PUBLIC_BASE_PATH`. The Website derives the account and game paths from the location of `web/`, so other account bases work the same way.

Use the Core circuit pilot server (T05H) and circuit client (T05I), the Midway Library, and Core's fictional `tests/fixtures/t05a` Library. Configure `SCENARIO_CATALOG_FILE` with `midway-1942` at `./` and `t05a-circuit` at `circuit/` with the fixture as its `libraryDir`. Set `CIRCUIT_PILOT_PLAYERS_FILE` in Core with the two test account bindings for `luna` and `sol`, and grant those accounts access to the circuit in Core's authorization store. Use Core's loopback email authentication fixture. Keep account bindings and authorization files outside the Website directory.

The generated homepage adds the fictional Glider Circuit card alongside the regular cards. It has no Welcome Pack demo. To enter the circuit lobby or reopen a circuit room, Website requires a verified account and a matching `api/access?scenarioId=t05a-circuit` response that includes `local`. Re-entry also requires the circuit and room pair in the account's `GET api/partidas` response. Core uses the signed-in account to select the seat and authorizes room creation and access independently. The Website sends Core's `X-Midway-View` back on the account list request when the service provides it, to bind the list to the session already checked.

The following command stages fresh copies and tests them in Chrome on loopback using a simulated Core HTTP service. Use the same Node, Playwright and Chrome configuration as the existing browser suite.

```sh
node --test tests/family-pilot-browser.cjs
```

## Local historical pilot

Stage a copy in a new directory with an existing parent directory.

```sh
node scripts/stage-historical-pilot.cjs NEW_DIRECTORY
```

Set Core's `MIDWAY_WEBSITE_PREVIEW_DIR` to that copy and open `/web/` on the same loopback origin, under `PUBLIC_BASE_PATH` when configured. Use H03's historical pilot configuration with `SCENARIO_CATALOG_FILE` mapping Midway to `./` and `battle-of-britain-1940` to `britain/`. Use the historical Library definition from H01, the Core rules from H02, and the historical client from H04. Configure H03's `HISTORICAL_PILOT_PLAYERS_FILE` for the two disposable `raf` and `lw` accounts with loopback authentication. Keep the player bindings outside the generated Website directory.

Play uses the existing Battle of Britain card and checks `britain/api/access?scenarioId=battle-of-britain-1940` before opening the lobby. My Games gets the current account's room summaries from the shared `api/partidas` endpoint. For local scenarios it verifies current launch permission with the same session tag before showing saved-game links. Battle of Britain summaries use the T05H `side` field, `local` mode and `play` or `finished` phase. Re-entry checks the scenario, entitlement and room membership again.

For joint verification, run Core's H06 browser test with `WEBSITE_DIR` pointing to this checkout and the published H01 through H04 revisions in the Library and Core used for that run. The Website browser tests above exercise the generated copy with a loopback simulation of the HTTP contract, including a service restart and session changes.

### Play browser coverage

Use Node 24 and Playwright. Run the existing routing and simulated-service suites with an installed Chrome or Edge executable in `CHROME_BIN`.

```sh
node --test --test-concurrency=1 tests/scenario-routes.test.mjs tests/scenario-browser.cjs tests/family-pilot-browser.cjs
```

For Gecko coverage, set `WEBSITE_BROWSER=firefox` and run `tests/family-pilot-browser.cjs`. Set `PLAYWRIGHT_BROWSERS_PATH` to a disposable directory before installing and running the matching Playwright Firefox. Both Chrome and Edge use Chromium.

Run the separate Website integration check against published H06 Core (`1e32482190e807b40f20a97e59e6e9efd043c59e`) and Library (`6ab9810c555171619bfdcbc914edb0526456d0c6`). Set `H06_CORE_DIR` and `LIBRARY_DIR` to their source directories and `WEBSITE_DIR` to this checkout. Repeat with `H06_BASE_PATH=/pilot` and `H06_BASE_PATH=/review/pilot`.

```sh
node --test tests/play-core-browser.cjs
```

The integration test stages Website and runs the actual Core service and game clients on loopback. H06 supplies disposable rooms, test OTP and local entitlements. Optional `V04_OUTPUT` stores screenshots. The test checks keyboard focus and the mobile layout at 320 pixels with emulated touch. Run Core's `tests/h06-browser.cjs` separately to exercise engine results and restarts.

Run the account-switching suite with the published eighth-round Core
(`9543c5325e5b9f5be7bb8084eff0e3f276a82ed9`) and Library
(`6ab9810c555171619bfdcbc914edb0526456d0c6`). Set `H06_CORE_DIR`,
`LIBRARY_DIR` and `WEBSITE_DIR` as above, and use a nested `H06_BASE_PATH`
(default `/review/pilot`). Repeat for Chrome, Edge and Playwright Firefox.

```sh
node --test tests/play-account-switch-browser.cjs
```

The suite covers both scenarios at desktop width and with emulated touch. It
changes accounts through the Website in a separate tab and checks the frame,
login form, saved links and both seats. The delayed-response tests hold real Core
responses at the browser boundary until the new account is active. The history
tests record native `pageshow.persisted` and the navigation type. The simulated
service in `tests/family-pilot-browser.cjs` also exercises an actual restoration
on browsers that cache its pages. Set `WEBSITE_REQUIRE_BFCACHE=1` when running
that suite to require an observed restoration for both Play and My Games.

For a manual pass, use the same local pilot with disposable accounts. Open Play for both scenarios, move from the Play heading into the named game frame and back with Tab and Shift+Tab, then return to My Games and reopen both saved links. Check Skip to content from both views. With a screen reader, listen for the headings, frame name and access messages after revocation and after signing out in another tab. On a physical phone connected to an isolated test pilot, repeat with touch and verify the host toolbar and room links at a narrow width. Use the same non-root prefix for bookmarks and check that RAF revocation still leaves the Midway entry available.

## Public Midway demo accounts

The public Website looks for Midway under `/play/midway/` on `https://eskivoski.infotec.cc`. Deploy a separate Core service on that path with email authentication and the public demo restriction enabled. Website offers signup and saved demos only when the service reports email authentication, the server-side demo restriction and no pilot reference login. A missing or incompatible service leaves the existing catalog and account notice available.

## Policies and preferences

The [policy preview](policies.html) covers legal notice, privacy, cookies, purchase and renewal, and browser preferences. Before commercial launch, confirm the operator and contact details, the applicable consumer terms, the checkout configuration and the final privacy disclosures. PayPal checkout and optional partner tools are currently unavailable.

The preview stores an essential-only preference locally. Before adding optional tools, document the vendors, purposes and durations, implement prior consent and withdrawal controls for each purpose, and invalidate older choices when the disclosed purposes or providers change.

## Homepage design

- [Original mockup (PNG, 1199 × 1312)](assets/homepage-mockup.png) — full-quality reference.
- [Mockup preview (WebP)](assets/homepage-mockup.webp) — lighter preview of the same design.
- [Standalone artwork files](assets/artwork/README.md) — six independent PNG illustrations for page layout work.

[![Eskivoski Games homepage mockup showing the scenario catalog, access pack, and cookie preferences](assets/homepage-mockup.webp)](assets/homepage-mockup.png)
