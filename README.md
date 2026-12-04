# Eskivoski Games Website

Working repository for building the Eskivoski Games website.

## Interactive preview

Serve this checkout with any static HTTP server. The homepage does not require a build step.

```sh
python -m http.server 8000 --bind 127.0.0.1
```

Open [http://127.0.0.1:8000](http://127.0.0.1:8000). Narrow the window to try the mobile menu and single-column catalog. The header and footer stay visible as the page scrolls. Action links use `#` until their destinations are ready.

Add entries to [scenarios.js](scenarios.js) to extend the catalog. Each record provides a `title` and can use `artwork` to point to a separate image. The original mockup supplies the artwork for the initial four cards.

## Homepage design

- [Design reference](docs/homepage-design-reference.md) — typography, sampled web colors, approximate Pantone references, layout, and player access.
- [Original mockup (PNG, 1199 × 1312)](assets/homepage-mockup.png) — full-quality reference.
- [Mockup preview (WebP)](assets/homepage-mockup.webp) — lighter preview of the same design.

[![Eskivoski Games homepage mockup showing the scenario catalog, access pack, and cookie preferences](assets/homepage-mockup.webp)](assets/homepage-mockup.png)
