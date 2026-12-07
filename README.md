# Eskivoski Games Website

Working repository for building the Eskivoski Games website.

## Interactive preview

Serve this checkout with any static HTTP server. The homepage does not require a build step.

```sh
python -m http.server 8000 --bind 127.0.0.1
```

Open [http://127.0.0.1:8000](http://127.0.0.1:8000). Narrow the window to try the mobile menu and single-column catalog. The header and footer stay visible as the page scrolls. The preview links to the policies, scenario summaries and the current [Midway demo](https://midway.infotec.cc/demo). Account buttons and demos that have yet to launch lead to the player access notice.

Add entries to [scenarios.js](scenarios.js) to extend the catalog. Standalone high-resolution image assets for the hero, four scenario cards, and access-pack panel are available in [assets/artwork](assets/artwork/README.md). These are separate illustrative assets generated to match the design mockup. The page layout should place them as independent image elements, with the text and controls rendered as live HTML.

## Policies and preferences

The [policy preview](policies.html) covers legal notice, privacy, cookies, purchase and renewal, and browser preferences. Before commercial launch, confirm the operator and contact details, the applicable consumer terms, the checkout configuration and the final privacy disclosures. PayPal checkout and optional partner tools are currently unavailable.

The preview stores an essential-only preference locally. Before adding optional tools, document the vendors, purposes and durations, implement prior consent and withdrawal controls for each purpose, and invalidate older choices when the disclosed purposes or providers change.

## Homepage design

- [Design reference](docs/homepage-design-reference.md) — typography, sampled web colors, approximate Pantone references, layout, and player access.
- [Original mockup (PNG, 1199 × 1312)](assets/homepage-mockup.png) — full-quality reference.
- [Mockup preview (WebP)](assets/homepage-mockup.webp) — lighter preview of the same design.
- [Standalone artwork files](assets/artwork/README.md) — six independent PNG illustrations for page layout work.

[![Eskivoski Games homepage mockup showing the scenario catalog, access pack, and cookie preferences](assets/homepage-mockup.webp)](assets/homepage-mockup.png)
