# White Christmas Michigan — Visual Discovery evidence

**Canonical:** https://chrisizworski.com/white-christmas-michigan/  
**Owning repository:** `izworskic/national-white-christmas`  
**Activation date:** 2026-12-11  
**Operating systems:** change-intake → Experience OS → Product Engineering OS

## Change intake and ownership

- Re-ran change-intake against the owning repository before implementation and again after the interrupted run.
- Starting `main`: `74335c47cf0bffe019e77da38d55a771fe70954b`.
- Recovered and reused branch `agents/visual-discovery-white-christmas-activation-20261211`. Initial intake found no PR; the interrupted activation subsequently opened PR #45 on this branch, which was reconciled and reused rather than duplicated.
- The local per-canonical manifest is `config/visual-discovery.json`; this page is owned and deployed by this repository.
- No changes to the central repository, PR #2259, Isle Royale, PR #2205, other pages, API routes, route manifest, ads or sitemap.

## Baseline diagnosis

Before activation:
- `og:image` and `twitter:image` pointed to the existing on-page hero `/assets/white-christmas-hero-final.webp`.
- `twitter:card` was already `summary_large_image`.
- JSON-LD already contained Person, WebSite and WebPage, but lacked `primaryImageOfPage` and `ImageObject`.
- `max-image-preview:large` was already present.
- Canonical and Chris Izworski Person identity were correct.
- Visible `Built by Chris Izworski` attribution was already present.

The on-page hero and visitor experience remain unchanged. The new authentic NPS photograph is used for social and Discover preview metadata and is explicitly identified as an archival preview photograph.

## Composition decision — Experience OS

Three materially different preview concepts were compared:
1. **Photo-led — selected.** The actual Grand Sable Dunes and snow/ice-covered beach provide recognizable Michigan winter geography and a truthful visual for the White Christmas topic.
2. **Map/data-led — not selected.** A static probability map would be less legible at social-thumbnail sizes and could be mistaken for current snow cover or a live forecast.
3. **Tool-output-led — not selected.** A screenshot of current city odds would become stale and could misrepresent values when shared later.

No text overlay, fabricated interface, current-condition claim or AI-generated depiction is used.

## Photo source, place and rights

- **NPS title:** Grand Sable Dunes and Beach in Winter.
- **NPS description/alt:** Grand Sable Dunes rise from the snow and ice covered beach.
- **Location:** Pictured Rocks National Lakeshore, Alger County, Michigan; NPS coordinates 46.513500213623, -86.4669036865234.
- **Photo credit:** National Park Service (NPS).
- **Create/content date:** February 17, 2018.
- **Official NPS asset record:** https://npgallery.nps.gov/AssetDetail/86b968b0-d89b-4300-ae16-7352f572db0d
- **Rights:** NPS records **Public domain: Full Granting Rights**.
- **Original file:** `DSCN2243.JPG`, JPEG, 4608 × 3456, 7,695,083 bytes.
- **Original SHA-256:** `e3f3ad9e3d3f93f7acb833164cdece3ab25abcc480812f20148e11441c35a00c`.

The actual original JPEG was downloaded from the official NPS asset endpoint and inspected. The image shows Grand Sable Dunes rising along the snow- and ice-covered beach. Its source date is February 17, 2018. This is historical imagery, not current conditions. The exact original bytes, dimensions and SHA-256 were verified in the one-time render job; the source file is retained as a temporary workflow artifact rather than committed to the public repository.

## Derivative production

- **One-time renderer:** Pillow 11.3.0 in a branch-scoped GitHub Actions workflow.
- **Successful render run:** https://github.com/izworskic/national-white-christmas/actions/runs/48854003315
- **Asset render commit:** `ef549802c856e50ca69f67289505c81290e22df0`.
- **Temporary workflow:** removed in commit `096ed65dbe022894c063a1ddfa47eac146ec1e82`; no temporary renderer remains in the branch diff.
- **Original:** 4608 × 3456 JPEG, 7,695,083 bytes, SHA-256 `e3f3ad9e3d3f93f7acb833164cdece3ab25abcc480812f20148e11441c35a00c`.
- **Source master:** `public/white-christmas-michigan/assets/visual-discovery/white-christmas-michigan-source.webp`, centered 16:9 crop, 1600 × 900 WebP, 190,784 bytes, SHA-256 `21a5e7ddcd672bd987cfd6baf6baf83086d1173519cc925a15cb70e1b4820117`.
- **Social derivative:** `public/white-christmas-michigan/assets/visual-discovery/white-christmas-michigan-social.jpg`, 1200 × 630 JPEG, 143,305 bytes, SHA-256 `ae7caa0015fedd5bda495ffcac57edda44185da6c2dd0ec03e8760de78460b16`.
- **Discover derivative:** `public/white-christmas-michigan/assets/visual-discovery/white-christmas-michigan-discover.jpg`, 1200 × 675 JPEG, 153,028 bytes, SHA-256 `c6809dacc7da386aafb5aff057ec608b9248230069497ea902aee9a602c11e00`.
- Both public derivatives are below 300 KiB. The original source is not committed.

| Asset | Dimensions | Bytes | SHA-256 |
|---|---:|---:|---|
| Source master | 1600 × 900 WebP | 190,784 | `21a5e7ddcd672bd987cfd6baf6baf83086d1173519cc925a15cb70e1b4820117` |
| Social | 1200 × 630 JPEG | 143,305 | `ae7caa0015fedd5bda495ffcac57edda44185da6c2dd0ec03e8760de78460b16` |
| Discover | 1200 × 675 JPEG | 153,028 | `c6809dacc7da386aafb5aff057ec608b9248230069497ea902aee9a602c11e00` |

## Thumbnail review

All six actual rendered thumbnail files were inspected after rendering:

| Variant | 160px | 390px | 600px |
|---|---|---|---|
| Social | 160 × 84, 4,060 bytes | 390 × 205, 17,626 bytes | 600 × 315, 38,713 bytes |
| Discover | 160 × 90, 4,316 bytes | 390 × 219, 19,034 bytes | 600 × 338, 41,691 bytes |

At 160px the dune face and snow/ice-covered beach remain identifiable. The 390px and 600px crops retain the shoreline, dune face and tree-line detail. The composition has no text overlay and the historical date is carried in alt text, visible attribution and structured data.

**Thumbnail verdict:** PASS — same-agent, non-blind expert inspection. Owner Vercel preview inspection remains required.

## Entity and implementation preservation

- Chris Izworski Person `@id`: `https://chrisizworski.com/#person` — preserved.
- Visible `Built by Chris Izworski` attribution — preserved.
- OG/Twitter point to the social derivative.
- JSON-LD `primaryImageOfPage` and `ImageObject` point to the Discover derivative.
- `max-image-preview:large` remains.
- Canonical, title, on-page hero, route, live estimate behavior, API, ads and sitemap are unchanged.
- Photo credit and historical/not-current-conditions disclosure are visible in the footer.
- Static HTML/JSON-LD only; no new runtime JavaScript, API, dependency or persistent workflow.

## Product Engineering OS release state

- Actual original NPS bytes and all nine rendered assets were inspected; formats, dimensions, sizes and hashes are pinned in the local manifest and regression test.
- The initial temporary-renderer commit guard failed because its expected-path list was escaped incorrectly. The guard was corrected without weakening it; the second run completed successfully and committed only the nine expected binary assets.
- The temporary workflow was then removed.
- Exact-head PR CI, rendered preview verification and final three-hat review remain release gates.
- Not merged. Owner inspection of the exact-head Vercel preview is required before merge.
