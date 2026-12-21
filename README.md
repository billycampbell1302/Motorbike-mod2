# Ipswich Mod 2 Ride

Virtual Street View ride of sample Ipswich motorcycle Module 2 test routes, with speed limits and mirror/lifesaver prompts.

Open: https://billycampbell1302.github.io/Motorbike-mod2/

Routes are unofficial. Speed limits from OpenStreetMap; always read the real signs.

## Bike Finder (`/finder/`)

https://billycampbell1302.github.io/Motorbike-mod2/finder/

- **Check a bike:** upload the gov.uk MOT history PDF (or paste the text). It's read on your phone and reviewed for clocking, gaps, fails, repeat advisories and MOT left, then scored.
- **Scores:** *Fits you* (your requirements, editable under "Your wants"), *Deal & condition*, and *Overall*.
- **eBay finds:** `.github/workflows/bike-finder.yml` runs every 3 hours. It needs repo secrets `EBAY_CLIENT_ID` and `EBAY_CLIENT_SECRET`. Optional: `NTFY_TOPIC` for push alerts, and `MOT_CLIENT_ID` / `MOT_CLIENT_SECRET` / `MOT_API_KEY` / `MOT_TOKEN_URL` for automatic MOT lookups.
- Search list, price range and alert threshold are in `finder/config.json`.
