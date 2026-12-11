# White Christmas Michigan — Visual Discovery evidence

**Canonical:** https://chrisizworski.com/white-christmas-michigan/  
**Owning repository:** `izworskic/national-white-christmas`  
**Activation date:** 2026-12-11  
**Operating systems:** change-intake → Experience OS → Product Engineering OS

## Change intake and ownership

- Re-ran change-intake against the owning repository before implementation.
- Starting `main`: `74335c47cf0bffe019e77da38d55a771fe70954b`.
- No open PRs at intake; no overlapping work.
- The central `chrisizworski-com/config/visual-discovery.json` catalog intentionally excludes this independently owned page. Its canonical was verified against the existing page canonical and the central tool-network registry. This repository now carries the local per-canonical manifest at `config/visual-discovery.json`.
- No changes to the central repository, PR #2259, Isle Royale, PR #2205, other pages, API routes, the route manifest, ads, or sitemap.

## Baseline diagnosis

Before implementation, the live page had:

- `og:image` and `twitter:image`: `/assets/white-christmas-hero-final.webp`.
- `twitter:card`: `summary_large_image`.
- JSON-LD: Person, WebSite and WebPage; no `primaryImageOfPage` or `ImageObject`.
- `max-image-preview:large`: already present.
- Canonical and Chris Izworski Person identity: already correct.
- Visible `Built by Chris Izworski` attribution: already present.

The existing on-page hero image and visitor experience remain unchanged. The new photograph is specifically the social/Discover preview image and is identified as such in the visible credit. Derivative paths are nested under the existing main-domain rewrite `/white-christmas-michigan/:path*`, so both canonical-domain image URLs route to this owning repository without a central-repository change.

## Composition decision — Experience OS

Three alternatives were compared:

1. **Photo-led — selected.** A genuine NPS winter photograph of snow-covered pines at Pictured Rocks reads as a Michigan winter scene at thumbnail size, gives the statewide hub a distinctive visual, and does not imply live conditions.
2. **Map/data-led — not selected.** A static probability map would be less legible at social-thumbnail sizes and could be mistaken for current snow cover or a current forecast.
3. **Tool-output-led — not selected.** A screenshot of city odds or a live estimate would become stale and could misrepresent current values when shared later.

No text overlay, fabricated interface, current-condition claim, or AI-generated depiction is used.

## Photo source and rights

- **Photograph:** Snow-covered pine trees at sunrise, Pictured Rocks National Lakeshore, Alger County, Michigan.
- **Photographer / credit:** H. Bradburn / National Park Service (NPS).
- **Date:** December 15, 2024.
- **NPS asset record:** https://npgallery.nps.gov/AssetDetail/b8c29a8e-c41f-4c33-acef-847344717bfa
- **Rights:** NPS records **Public domain: Full Granting Rights**.
- **Original:** 4497 × 3274 JPEG, 10,016,351 bytes.
- **Original SHA-256:** `16f61d01735b6dce7003f72c584da5ee75ee7e1d16cbd33b1876e54c3e2a02cc`.

The original file was downloaded from the official NPS asset endpoint, inspected as image bytes, and verified as a 4497 × 3274 JPEG. The photo shows the intended subject: snow-covered pine trees and snow on the ground at Pictured Rocks. It is archival, not current conditions.

## Derivative production

- One-time renderer: Pillow 11.3.0 in a branch-scoped GitHub Actions workflow.
- Workflow run: https://github.com/izworskic/national-white-christmas/actions/runs/48851073830
- Asset render commit: `8745240829fcbb2703b08a4b9e89fe8323d5c125`.
- The temporary workflow was removed after the binary assets were committed; no temporary workflow remains in the final diff.
- Source master: centered 16:9 crop from the NPS original, 1600 × 900 WebP.
- Social derivative: centered crop `[0,30,1600,870]`, 1200 × 630 JPEG.
- Discover derivative: full 16:9 master crop `[0,0,1600,900]`, 1200 × 675 JPEG.
- Both public derivatives are below 300 KiB.
- Original source image is not committed; source page, original SHA-256, dimensions and byte count are retained in the local manifest and photo-credit record.

| Asset | Dimensions | Bytes | SHA-256 |
|---|---:|---:|---|
| Source master | 1600 × 900 WebP | 320,592 | `acddf3b439c6340ccb8e934e03954ed4f468fb6a243f6afa7b6aa304f67332e7` |
| Social | 1200 × 630 JPEG | 228,131 | `7bba24eae3033942c0cd76193678145be159f02e1d8ad01decb2552fbd3ae107` |
| Discover | 1200 × 675 JPEG | 234,769 | `1768058e6edfb69bf3a4e33334fb629fe47ce3264e34f7f285994ef9d130e049` |

## Thumbnail review

All six actual thumbnails were reviewed after rendering. The snow-covered trees and ground remain recognizable at 160px; the 390px and 600px versions retain the forest detail and sunrise atmosphere.

| Variant | 160px | 390px | 600px |
|---|---|---|---|
| Social | ![Social 160px](white-christmas-michigan/social-160.jpg) | ![Social 390px](white-christmas-michigan/social-390.jpg) | ![Social 600px](white-christmas-michigan/social-600.jpg) |
| Discover | ![Discover 160px](white-christmas-michigan/discover-160.jpg) | ![Discover 390px](white-christmas-michigan/discover-390.jpg) | ![Discover 600px](white-christmas-michigan/discover-600.jpg) |

**Thumbnail verdict:** PASS — same-agent, non-blind expert inspection. Owner preview review is still required.

## Entity and implementation preservation

- Chris Izworski Person `@id`: `https://chrisizworski.com/#person` — retained.
- Visible `Built by Chris Izworski` attribution — retained.
- OG/Twitter point to the social derivative.
- JSON-LD `primaryImageOfPage` and `ImageObject` point to the Discover derivative.
- `max-image-preview:large` remains.
- Canonical, page title, on-page hero, route, live estimate behavior, API, ads and sitemap are unchanged.
- Photo credit and the historical/not-current-conditions disclosure are visible in the footer.
- Static HTML/JSON-LD only; no new runtime JavaScript, APIs, or dependencies.

## Product Engineering OS release state

- Binary source and derivatives verified; image dimensions and SHA-256 values pinned in the local manifest and regression test.
- Exact-head CI and Vercel preview verification remain release gates.
- This change is not merged. Owner inspection of the Vercel preview is required before any merge.
