// MotoScout eBay Marketplace Account Deletion webhook (Cloudflare Worker).
// Required Worker secrets:
// EBAY_VERIFICATION_TOKEN, EBAY_CLIENT_ID, EBAY_CLIENT_SECRET, GITHUB_TOKEN
// No KV namespace is required
// Required plain-text Worker variable:
// EBAY_ENDPOINT_URL = https://motoscout-ebay-notifications.billycampbell1302.workers.dev/
// GITHUB_REPOSITORY = billycampbell1302/Motorbike-mod2

let cachedKey = null;
let cachedKeyId = null;
let cachedKeyUntil = 0;
let cachedToken = null;
let cachedTokenUntil = 0;

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
  });

function b64ToBytes(value) {
  const binary = atob(value);
  return Uint8Array.from(binary, c => c.charCodeAt(0));
}

function derEcdsaToRaw(input) {
  // WebCrypto expects fixed-width r||s; eBay ECC signatures are ASN.1 DER.
  const b = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (b.length === 64) return b;
  if (b[0] !== 0x30) throw new Error("Unexpected ECDSA signature encoding");
  let p = 2;
  if (b[1] & 0x80) p += (b[1] & 0x7f);
  if (b[p++] !== 0x02) throw new Error("Invalid ECDSA r");
  const rl = b[p++];
  let r = b.slice(p, p + rl); p += rl;
  if (b[p++] !== 0x02) throw new Error("Invalid ECDSA s");
  const sl = b[p++];
  let s = b.slice(p, p + sl);
  while (r.length > 32 && r[0] === 0) r = r.slice(1);
  while (s.length > 32 && s[0] === 0) s = s.slice(1);
  if (r.length > 32 || s.length > 32) throw new Error("ECDSA integer too large");
  const raw = new Uint8Array(64);
  raw.set(r, 32 - r.length);
  raw.set(s, 64 - s.length);
  return raw;
}

async function getAppToken(env) {
  if (cachedToken && Date.now() < cachedTokenUntil) return cachedToken;
  const basic = btoa(env.EBAY_CLIENT_ID + ":" + env.EBAY_CLIENT_SECRET);
  const response = await fetch("https://api.ebay.com/identity/v1/oauth2/token", {
    method: "POST",
    headers: { authorization: "Basic " + basic, "content-type": "application/x-www-form-urlencoded" },
    body: "grant_type=client_credentials&scope=" + encodeURIComponent("https://api.ebay.com/oauth/api_scope")
  });
  if (!response.ok) throw new Error("eBay OAuth failed: " + response.status);
  const data = await response.json();
  cachedToken = data.access_token;
  cachedTokenUntil = Date.now() + Math.max(60, (data.expires_in || 7200) - 120) * 1000;
  return cachedToken;
}

async function getEbayPublicKey(keyId, env) {
  if (cachedKey && cachedKeyId === keyId && Date.now() < cachedKeyUntil) return cachedKey;
  const token = await getAppToken(env);
  const response = await fetch("https://api.ebay.com/commerce/notification/v1/public_key/" + encodeURIComponent(keyId), {
    headers: { authorization: "Bearer " + token, accept: "application/json" }
  });
  if (!response.ok) throw new Error("eBay public key lookup failed: " + response.status);
  const data = await response.json();
  if (!data.key) throw new Error("eBay public key response did not contain key");
  cachedKey = data.key;
  cachedKeyId = keyId;
  cachedKeyUntil = Date.now() + 60 * 60 * 1000;
  return cachedKey;
}

async function verifyEbayNotification(payload, signatureHeader, env) {
  if (!signatureHeader) return false;
  let header;
  try {
    // eBay's documented signature header is base64-encoded JSON containing
    // the key ID (kid) and signature. The official Node SDK does not require
    // alg or digest properties in this header.
    header = JSON.parse(new TextDecoder().decode(b64ToBytes(signatureHeader)));
  } catch {
    return false;
  }
  if (!header.kid || !header.signature) return false;

  const pem = await getEbayPublicKey(header.kid, env);
  const der = pem.replace(/-----BEGIN PUBLIC KEY-----|-----END PUBLIC KEY-----|\\s/g, "");
  const spki = b64ToBytes(der);
  const key = await crypto.subtle.importKey(
    "spki", spki, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]
  );
  const signature = derEcdsaToRaw(b64ToBytes(header.signature));
  const message = new TextEncoder().encode(JSON.stringify(payload));
  // Match eBay's official Node.js SDK, which verifies with ssl3-sha1 (SHA-1).
  return crypto.subtle.verify({ name: "ECDSA", hash: "SHA-1" }, key, signature, message);
}
async function readRepoJson(path, env) {
  const repo = env.GITHUB_REPOSITORY || "billycampbell1302/Motorbike-mod2";
  const url = `https://api.github.com/repos/${repo}/contents/${path}`;
  const r = await fetch(url, { headers: { authorization: "Bearer " + env.GITHUB_TOKEN, accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28", "user-agent": "MotoScout-eBay-deletion" } });
  if (!r.ok) throw new Error("GitHub read failed (" + r.status + ")");
  const f = await r.json();
  const bytes = Uint8Array.from(atob(f.content.replace(/\\s/g, "")), c => c.charCodeAt(0));
  return { url, sha: f.sha, value: JSON.parse(new TextDecoder().decode(bytes)) };
}
async function writeRepoJson(file, value, env, message) {
  const bytes = new TextEncoder().encode(JSON.stringify(value, null, 1));
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  const r = await fetch(file.url, { method: "PUT", headers: { authorization: "Bearer " + env.GITHUB_TOKEN, accept: "application/vnd.github+json", "content-type": "application/json", "x-github-api-version": "2022-11-28", "user-agent": "MotoScout-eBay-deletion" }, body: JSON.stringify({ message, content: btoa(binary), sha: file.sha, branch: "main" }) });
  if (!r.ok) throw new Error("GitHub update failed (" + r.status + ")");
}
async function removeSellerData(payload, env) {
  if (!env.GITHUB_TOKEN) throw new Error("GitHub token is not configured");
  const username = String(payload.notification?.data?.username || "").trim().toLowerCase();
  if (!username) throw new Error("Deletion notification has no seller username; cannot safely match public records");
  const listingFile = await readRepoJson("finder/data/listings.json", env);
  const listings = listingFile.value || { items: [] };
  const items = Array.isArray(listings.items) ? listings.items : [];
  const matches = item => item.source === "ebay" && String(item.sellerName || "").trim().toLowerCase() === username;
  const removed = items.filter(matches);
  if (!removed.length) { console.log("eBay deletion: no matching current listings"); return; }
  const ids = new Set(removed.map(item => String(item.id)));
  const regs = new Set(removed.map(item => String(item.reg || "").toUpperCase()).filter(Boolean));
  listings.items = items.filter(item => !matches(item));
  listings.count = listings.items.length;
  await writeRepoJson(listingFile, listings, env, "Remove eBay seller data after account deletion");
  const stateFile = await readRepoJson("finder/data/state.json", env);
  const state = stateFile.value || { notified: {}, mot: {} };
  for (const id of ids) delete state.notified?.[id];
  const remainingRegs = new Set(listings.items.map(item => String(item.reg || "").toUpperCase()).filter(Boolean));
  for (const reg of regs) if (!remainingRegs.has(reg)) delete state.mot?.[reg];
  await writeRepoJson(stateFile, state, env, "Clean MotoScout state after eBay account deletion");
  console.log("eBay deletion removed listings:", removed.length);
}
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const cors = {
      "access-control-allow-origin": "https://billycampbell1302.github.io",
      "access-control-allow-methods": "GET, POST, OPTIONS",
      "access-control-allow-headers": "authorization, content-type",
      "cache-control": "no-store"
    };
    if (url.pathname.startsWith("/api/")) return new Response("Listings are now served by GitHub Pages", { status: 410, headers: cors });
    const endpoint = env.EBAY_ENDPOINT_URL || "https://motoscout-ebay-notifications.billycampbell1302.workers.dev/";
    if (url.origin + url.pathname !== endpoint) return new Response("Not found", { status: 404 });

    if (request.method === "GET") {
      const challenge = new URL(request.url).searchParams.get("challenge_code");
      if (!challenge || !env.EBAY_VERIFICATION_TOKEN) return json({ error: "Missing challenge or verification token" }, 400);
      const bytes = new TextEncoder().encode(challenge + env.EBAY_VERIFICATION_TOKEN + endpoint);
      const digest = await crypto.subtle.digest("SHA-256", bytes);
      const challengeResponse = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
      return json({ challengeResponse });
    }

    if (request.method === "POST") {
      if (!env.EBAY_CLIENT_ID || !env.EBAY_CLIENT_SECRET || !env.GITHUB_TOKEN) {
        return json({ error: "Webhook secrets are not fully configured" }, 503);
      }
      let payload;
      try { payload = await request.json(); } catch { return json({ error: "Invalid JSON" }, 400); }
      if (payload?.metadata?.topic !== "MARKETPLACE_ACCOUNT_DELETION" || !payload?.notification?.data) {
        return json({ error: "Unsupported notification" }, 400);
      }
      try {
        const valid = await verifyEbayNotification(payload, request.headers.get("x-ebay-signature"), env);
        if (!valid) return json({ error: "Invalid eBay signature" }, 412);
        await removeSellerData(payload, env);
        return new Response(null, { status: 202 });
      } catch (error) {
        // Do not log notification data, seller identifiers, or EIAS tokens.
        console.error("eBay deletion webhook processing failed:", error.message);
        return json({ error: "Notification could not be safely processed" }, 503);
      }
    }
    return new Response("Method not allowed", { status: 405, headers: { allow: "GET, POST" } });
  }
};
