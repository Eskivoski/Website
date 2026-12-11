# Eskivoski Games Website

Working repository for building the Eskivoski Games website.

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

## Public Midway demo accounts

The public Website looks for Midway under `/play/midway/` on `https://eskivoski.infotec.cc`. Deploy a separate Core service on that path with email authentication and the public demo restriction enabled. Website offers signup and saved demos only when the service reports email authentication, the server-side demo restriction and no pilot reference login. A missing or incompatible service leaves the existing catalog and account notice available.

## Policies and preferences

The [policy preview](policies.html) covers legal notice, privacy, cookies, purchase and renewal, and browser preferences. Before commercial launch, confirm the operator and contact details, the applicable consumer terms, the checkout configuration and the final privacy disclosures. PayPal checkout and optional partner tools are currently unavailable.

The preview stores an essential-only preference locally. Before adding optional tools, document the vendors, purposes and durations, implement prior consent and withdrawal controls for each purpose, and invalidate older choices when the disclosed purposes or providers change.

## Homepage design

- [Design reference](docs/homepage-design-reference.md) — typography, sampled web colors, approximate Pantone references, layout, and player access.
- [Original mockup (PNG, 1199 × 1312)](assets/homepage-mockup.png) — full-quality reference.
- [Mockup preview (WebP)](assets/homepage-mockup.webp) — lighter preview of the same design.
- [Standalone artwork files](assets/artwork/README.md) — six independent PNG illustrations for page layout work.

[![Eskivoski Games homepage mockup showing the scenario catalog, access pack, and cookie preferences](assets/homepage-mockup.webp)](assets/homepage-mockup.png)
