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


### Bike Finder discovery settings

- Search centre: CO5, maximum 100 miles. Known distances beyond 100 miles are excluded; listings without a reliable location remain visible and are labelled distance unknown.
- Discovery budget: £500–£2,500. Unknown prices remain visible for manual checking; known prices above £2,500 are excluded.
- ABS: unknown/likely adverts remain visible as potential matches. Explicit non-ABS bikes are excluded from the automatic shortlist when ABS is required. Verify ABS physically before purchase.
- Apify marketplace sweeps run every 12 hours; eBay runs every three hours when the EBAY_CLIENT_ID and EBAY_CLIENT_SECRET secrets are configured.
- Seller messages are generated per advert. The app copies the draft and opens the advert; you review and send it manually. No automatic sending is performed.
- Scanner diagnostics record source success, result counts and failure messages. AutoTrader currently has a known HTTP 403 connection issue.


### Auto Trader source

Auto Trader scraping is currently paused in the automated scan to keep the finder free. The previous scraper returned HTTP 403, and replacement Apify actors charge per result. No paid actor is enabled. You can still search Auto Trader directly: https://www.autotrader.co.uk/bikes


### Manual Auto Trader advert import

Auto Trader is deliberately excluded from automated scraping. In the Bike Finder, open **Check → Import an Auto Trader advert**, paste the advert URL, then enter the title, asking price, mileage, ABS status, distance and any other details visible on the advert. Add the MOT history PDF if available, choose **Check this bike**, then **＋ Shortlist**. The advert is saved locally on that device and also appears under **Finds → AutoTrader**. The app does not fetch Auto Trader pages, use a scraper, or incur an Auto Trader scraping charge. Local imports are stored in browser storage, so they do not automatically sync to another device or browser.
