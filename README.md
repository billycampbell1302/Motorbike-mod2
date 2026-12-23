# MotoScout

A UK used-motorbike finder. It searches the marketplaces, reads each advert, works out what the bike is really worth and how well it fits the rider, then helps with the MOT history, the seller, the viewing and the offer.

**Open the app:** https://billycampbell1302.github.io/Motorbike-mod2/

## What it does
- **Discover:** bikes from eBay, Gumtree and Facebook within range, scored and sorted. Filters say how many bikes they hide and why.
- **Bike page:** a plain summary, which facts are confirmed and which are still missing, price against similar adverts, what to offer, first-year cost, MOT review, seller messages and replies, and a viewing checklist that changes the score and the offer.
- **Check:** paste any advert (Auto Trader, MCN, Facebook) and the app fills in the details.
- **Shortlist:** your picks, topped up with the best matches, compared side by side.
- **Your wants:** budget, ABS, engine size, insurance and which fixes count, plus moving everything to another device.

## Rules it keeps to
- Search centre CO5, 100 miles at most, £500 to £2,500. Known prices or distances outside that are left out; unknown ones are flagged.
- ABS is a key requirement. A bike only counts as having ABS when the advert says so, or when every UK bike of that model and year had it. The app shows which of the two it is. Anything else is marked as unconfirmed, or as "probably no ABS" when the advert gives the maker's code for the version without it.
- A write-off is judged against write-off prices. A price 30% or more under the usual one is a warning, not a bargain.
- Bikes that are reserved, not running or sold as spares can't score above 25.
- Seller messages are drafts. The app never sends anything.
- Everything you add (MOT histories, quotes, notes, replies) stays on your device.
- This repository is public, so scans leave out private sellers' names, phone numbers and email addresses.

## Where the information comes from
| Source | How | Needs |
|---|---|---|
| eBay | Official Browse API, every three hours | `EBAY_CLIENT_ID`, `EBAY_CLIENT_SECRET` |
| Gumtree, Facebook | Apify searches, only inside the free monthly allowance | `APIFY_TOKEN` |
| MOT histories | Apify lookup for bikes with a reg, capped at $0.60 a month inside the same allowance; or a gov.uk PDF added in the app | `APIFY_TOKEN` |
| Year, engine size, colour, MOT date | DVLA Vehicle Enquiry Service (free key, optional) | `DVLA_API_KEY` |
| Auto Trader, MCN | Not scanned: paste adverts into Check, or save email alerts (optional) | `ALERTS_EMAIL`, `ALERTS_APP_PASSWORD` |
| Phone alerts | ntfy.sh (optional) | `NTFY_TOPIC` |

Secrets go in Settings, Secrets and variables, Actions.

**Usual prices** come from every sound advert the scanner has seen in the last 90 days, near or far, up to £6,000. Bikes up to four years older or newer count too. The figure then allows for what our own 523 adverts showed on 23 December 2026:
- about 6% for each year of age;
- private sellers ask about 15% less than dealers, and nine in ten of eBay's bike adverts are from dealers;
- high mileage takes off about 10% over 40,000 miles, 25% over 50,000 and 35% over 60,000 (a small sample, so worth measuring again).

Tried on 168 of those adverts for 2004 to 2016 bikes, each priced from the others, it was typically within 12% of the asking price. They are asking prices, not sale prices. With fewer than six similar adverts the app uses a rough guide and says so.

**eBay dealers' adverts** carry eBay's own vehicle-history panel. It lists every check ("Not Cat S/N") and adds an explanation under a line only when that check found something, so that is what the scanner looks for.

## How it is put together
- `finder/index.html`: the app. `finder/analyse.js`: reads and scores adverts; the app and the scanner share it, so both always agree.
- `tools/finder.mjs`, `tools/apify.mjs`, `tools/email-alerts.mjs`, `tools/plates.py`: the scanner, run by `.github/workflows/bike-finder.yml`.
- `finder/data/listings.json` and `market.json`: the latest results and price points, written by the scanner.
- `sw.js`: offline support.
- `cloudflare/`: answers eBay's account-deletion notices.

## Tests
```
npm install --prefix tools
node tools/smoke-test.mjs
node --test tools/engine.test.mjs tools/scanner.test.mjs
```
The engine tests use wording from real adverts. The scanner tests run a whole scan against stand-ins for eBay, Apify and DVLA, so they need no keys and cost nothing. Both run on every push.

When you change how adverts are read, raise `ENGINE` in `finder/analyse.js` and every saved bike is read again.

## Credits
Ideas, not code, from public projects: [undercut](https://github.com/Chr1spu/undercut) (price history, spotting ended adverts, not guessing from too few prices), [used-car-deal-finder](https://github.com/Dropio12/used-car-deal-finder) (reading "no damage" correctly, alerting again on a price drop), [used-car-finder](https://github.com/pjdoland/used-car-finder) (treating far-too-cheap as a warning, offers built from known faults) and [ai-marketplace-monitor](https://github.com/BoPeng/ai-marketplace-monitor) (saying what hasn't been checked).

MOT data contains public sector information licensed under the [Open Government Licence v3.0](https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/).
