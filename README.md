# Motorbike Marketplace Finder

A UK-focused motorbike discovery and buying-intelligence app. Find, filter, compare and shortlist used bikes across marketplace sources, then assess advert details and MOT history before contacting a seller.

**Open the app:** https://billycampbell1302.github.io/Motorbike-mod2/

## Core features
- Marketplace discovery and scanner diagnostics.
- Search, filters, newest listings and duplicate handling.
- Bike fit, deal and condition scoring.
- MOT history review from a GOV.UK PDF or pasted text.
- ABS status checks, with unknown status clearly treated as unconfirmed.
- Shortlists, saved searches, seller-message drafts and alerts.

## Current discovery settings
- Search centre: CO5; maximum radius: 100 miles.
- Budget: £500–£2,500.
- Known prices above £2,500 and known distances beyond 100 miles are excluded.
- Unknown price/location details are flagged for manual checking rather than silently treated as confirmed.
- ABS is a key requirement; an advert that does not confirm ABS must not be presented as ABS-confirmed.
- Seller messages are drafted for review. The app does not send messages automatically.

## Marketplace sources
- eBay scanning runs every three hours when `EBAY_CLIENT_ID` and `EBAY_CLIENT_SECRET` are configured.
- Apify marketplace sweeps can run when `APIFY_TOKEN` is configured and the selected actors have available free usage.
- Auto Trader automated scraping is paused because the previous source returned HTTP 403 and replacement actors incur charges. Manual advert import remains available in the app.
- Optional notifications and MOT API integration are configured through repository Actions secrets. See the scanner workflow for the exact secret names.

## Development
The marketplace app lives in `finder/`. Scanner automation lives in `.github/workflows/bike-finder.yml` and `tools/`.

The root URL opens the marketplace app directly. The former Mod 2 route simulator, route data, examiner audio and their build workflows have been retired from the active project.