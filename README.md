# Eskivoski Games Website

Working repository for building the Eskivoski Games website.

## Interactive preview

Serve this checkout with any static HTTP server. The homepage does not require a build step.

```sh
python -m http.server 8000 --bind 127.0.0.1
```

Open [http://127.0.0.1:8000](http://127.0.0.1:8000). Narrow the window to try the mobile menu and single-column catalog. The header and footer stay visible as the page scrolls. The preview links to the policies and scenario summaries. Account and demo buttons lead to a notice while those features are unavailable.

Add entries to [scenarios.js](scenarios.js) to extend the catalog. Each record provides a `title` and can use `artwork` to point to a separate image. The original mockup supplies the artwork for the initial four cards.

## Policies and preferences

The [policy preview](policies.html) covers legal notice, privacy, cookies, purchase and renewal, and browser preferences. Before commercial launch, confirm the operator and contact details, the applicable consumer terms, the checkout configuration and the final privacy disclosures. PayPal checkout and optional partner tools are currently unavailable.

The preview stores an essential-only preference locally. Before adding optional tools, document the vendors, purposes and durations, implement prior consent and withdrawal controls for each purpose, and invalidate older choices when the disclosed purposes or providers change.

## Homepage design

- [Design reference](docs/homepage-design-reference.md) — typography, sampled web colors, approximate Pantone references, layout, and player access.
- [Original mockup (PNG, 1199 × 1312)](assets/homepage-mockup.png) — full-quality reference.
- [Mockup preview (WebP)](assets/homepage-mockup.webp) — lighter preview of the same design.

[![Eskivoski Games homepage mockup showing the scenario catalog, access pack, and cookie preferences](assets/homepage-mockup.webp)](assets/homepage-mockup.png)
