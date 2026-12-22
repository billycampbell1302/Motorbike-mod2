# MotoScout private storage setup

This Worker uses Cloudflare Workers KV for runtime listing and scanner state. Marketplace records and seller identifiers are no longer committed to the repository.

## 1. Create the KV namespace

1. Open Cloudflare Dashboard → **Workers & Pages** → **KV**.
2. Create a namespace named `motoscout-private-data`.
3. Open **Workers & Pages** → **motoscout-ebay-notifications** → **Settings** → **Bindings**.
4. Add a **KV namespace** binding:
   - Variable name: `MOTOSCOUT_DATA`
   - KV namespace: `motoscout-private-data`
5. Save and deploy the binding.

## 2. Update the existing Worker

1. Open the Worker **motoscout-ebay-notifications** → **Edit code**.
2. Replace its code with the contents of `worker.js` from this folder.
3. Add a Worker secret named `MOTOSCOUT_SYNC_TOKEN`. Generate a new random secret; do not reuse the eBay verification token.
4. Keep the existing `EBAY_VERIFICATION_TOKEN` secret. The endpoint URL must remain:
   `https://motoscout-ebay-notifications.billycampbell1302.workers.dev/`
5. Save and deploy.

The public read-only app endpoint is `/api/listings`. The scanner state endpoint `/api/state` and write endpoint `/api/sync` require the sync token.

## 3. Add GitHub Actions settings

In GitHub → **Motorbike-mod2** → **Settings** → **Secrets and variables** → **Actions**:

- Add repository secret `MOTOSCOUT_SYNC_TOKEN` with exactly the same value as the Worker secret.
- Add repository variable `MOTOSCOUT_API_URL` with:
  `https://motoscout-ebay-notifications.billycampbell1302.workers.dev`

Do not put the token in a repository variable, source file, or chat.

## 4. First scan and checks

1. Run **Actions → Bike Finder scan → Run workflow**.
2. Confirm the job completes and the private storage sync step succeeds.
3. Open `https://motoscout-ebay-notifications.billycampbell1302.workers.dev/api/listings`. It should return JSON containing the latest listings.
4. Open the MotoScout app and confirm the Discover screen loads those listings.

The first scan seeds KV. The previous tracked JSON files are removed from the current repository tree and ignored going forward.

## Important eBay deletion caveat

The webhook still needs a correctly configured Production eBay keyset and a verified signature implementation before it is registered with eBay. Do not register the endpoint or claim deletion compliance until that separate verification is complete. Removing files from the current branch does not erase old copies already present in Git history; historic seller data needs a separate history-cleanup decision.
