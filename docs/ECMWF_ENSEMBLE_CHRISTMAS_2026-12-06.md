# ECMWF 15-day ensemble in the White Christmas estimate (Dec 6, 2026)

## Why
Christmas snow searches peak in mid-December, but the estimate only added a real weather forecast 8 days out (NWS, from Dec 17). ECMWF's free 15-day ensemble reaches Christmas morning from the 12z run on December 10.

## What it adds
- `.github/workflows/ecmwf-christmas-forecast.yml`: runs at 08:50 and 20:50 UTC on December 1-25 (and by hand). It reads only the snow fields it needs from the newest 00z/12z ENS run that reaches 12 UTC on December 25, using byte-range downloads from the AWS mirror (Google and ECMWF as fallbacks). About 22 MB in, a few seconds of work, $0 on a public repo. Before the 12z run on Dec 10 it finds nothing in range and exits green without publishing.
- It publishes one gzipped file (about 30 KB) as the asset `christmas-snow-ensemble.json.gz` on the prerelease `ecmwf-christmas-forecast`. Publishing to a release, not a commit to main, means **no Vercel build** and no push to main.
- `lib/ecmwf-christmas-ensemble.js`: the existing estimate function reads that file (once per warm instance every 20 minutes) inside 16 days of Christmas and answers the nearest land grid point. **No new Vercel function.** Outside those 16 days it doesn't fetch anything.
- Estimator page: a "15-day ensemble" signal card and a "15-day ensemble forecast" detail panel with the ECMWF credit and license link.

## The math
- Snow depth per member = `sd` (snow water, m) x 1000 / `rsn` (snow density, kg/m3). A member is "white" at 1 inch or more on the ground at 12 UTC Dec 25 (7 a.m. Eastern), the same 1-inch definition the page uses.
- The estimate moves toward the share of the 50 members that are white: `estimate = (1 - w) x before + w x share`, where `w` is 35% for a run 15 days before Christmas, rising in a straight line to 60% at 6 days and staying there. Inside 8 days the NWS forecast still leads; the blend comes after its adjustment.
- These weights are judgment, not calibration. The page keeps saying the percentage is a site estimate, not a calibrated forecast.

## Honest limits shown to visitors
- The ensemble's grid boxes are about 15 miles across, so hills, valleys and lake-effect bands are smoothed out.
- 10-15 day forecasts often change a lot; the page says so and shows the spread (10th to 90th percentile depth).
- A run older than 42 hours, a run for another date, or a missing file is ignored, and the estimate falls back to the other signals.

## License
ECMWF open data is CC BY 4.0. The page shows: "Contains modified ECMWF open data (IFS ensemble forecast). (c) European Centre for Medium-Range Weather Forecasts (ECMWF), 2026. Licensed under CC BY 4.0." with a license link, and the source list names ECMWF.

## Turning it off
Set `WC_ECMWF_ENSEMBLE_URL=off` in the Vercel project, or disable the workflow. `WC_ECMWF_ENSEMBLE_URL` can also point at another copy of the file.

## Reuse
`scripts/ecmwf_open_data.py` has no White Christmas logic (run selection, index parsing, byte-range download, GRIB decode, box subsetting). If another repo needs ECMWF open data, it can move to `national-outdoor-core` rather than being copied.
