// MotoScout eBay Marketplace Account Deletion webhook (Cloudflare Worker).
// Required Worker secrets:
// EBAY_VERIFICATION_TOKEN, EBAY_CLIENT_ID, EBAY_CLIENT_SECRET, MOTOSCOUT_SYNC_TOKEN
// Required KV namespace binding: MOTOSCOUT_DATA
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
  try { header = JSON.parse(new TextDecoder().decode(b64ToBytes(signatureHeader))); }
  catch { return false; }
  if (!header.kid || !header.signature || String(header.alg).toLowerCase() !== "ecdsa") return false;
  if (String(header.digest).toUpperCase() !== "SHA256") return false;

  const pem = await getEbayPublicKey(header.kid, env);
  const der = pem.replace(/-----BEGIN PUBLIC KEY-----|-----END PUBLIC KEY-----|\s/g, "");
  const spki = b64ToBytes(der);
  const key = await crypto.subtle.importKey(
    "spki", spki, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]
  );
  const signature = derEcdsaToRaw(b64ToBytes(header.signature));
  const message = new TextEncoder().encode(JSON.stringify(payload));
  return crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key, signature, message);
}

async function dispatchDeletion(payload, env) {
  const repo = env.GITHUB_REPOSITORY || "billycampbell1302/Motorbike-mod2";
  const response = await fetch("https://api.github.com/repos/" + repo + "/dispatches", {
    method: "POST",
    headers: {
      authorization: "Bearer " + env.GITHUB_TOKEN,
      accept: "application/vnd.github+json",
      "content-type": "application/json",
      "x-github-api-version": "2022-11-28",
      "user-agent": "MotoScout-eBay-Deletion-Webhook"
    },
    body: JSON.stringify({
      event_type: "ebay_account_deletion",
      client_payload: {
        username: payload.notification.data.username || "",
        userId: payload.notification.data.userId || "",
        notificationId: payload.notification.notificationId || ""
      }
    })
  });
  if (!response.ok) throw new Error("GitHub dispatch failed: " + response.status);
}

async function removeSellerData(payload, env) {
  if (!env.MOTOSCOUT_DATA) throw new Error("KV binding MOTOSCOUT_DATA is missing");
  const username = String(payload.notification?.data?.username || "").trim().toLowerCase();
  const userId = String(payload.notification?.data?.userId || "").trim().toLowerCase();
  if (!username && !userId) throw new Error("Deletion notification has no seller identifier");
  const listings = await env.MOTOSCOUT_DATA.get("listings", "json") || { items: [] };
  const items = Array.isArray(listings.items) ? listings.items : [];
  const matches = item => item.source === "ebay" &&
    ((userId && String(item.sellerId || "").trim().toLowerCase() === userId) ||
     (username && String(item.sellerName || "").trim().toLowerCase() === username));
  const removed = items.filter(matches);
  const removedIds = new Set(removed.map(item => String(item.id)));
  const removedRegs = new Set(removed.map(item => String(item.reg || "").toUpperCase()).filter(Boolean));
  listings.items = items.filter(item => !matches(item));
  listings.count = listings.items.length;
  await env.MOTOSCOUT_DATA.put("listings", JSON.stringify(listings));
  const state = await env.MOTOSCOUT_DATA.get("state", "json") || { notified: {}, mot: {} };
  for (const id of removedIds) delete state.notified?.[id];
  const survivingRegs = new Set(listings.items.map(item => String(item.reg || "").toUpperCase()).filter(Boolean));
  for (const reg of removedRegs) if (!survivingRegs.has(reg)) delete state.mot?.[reg];
  await env.MOTOSCOUT_DATA.put("state", JSON.stringify(state));
  console.log("eBay deletion removed stored listings:", removed.length);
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
    if (url.pathname.startsWith("/api/")) {
      if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
      if (request.method === "GET" && (url.pathname === "/api/listings" || url.pathname === "/api/state")) {
        if (!env.MOTOSCOUT_DATA) return new Response(JSON.stringify({ error: "Storage is not configured" }), { status: 503, headers: { ...cors, "content-type": "application/json" } });
        const key = url.pathname.endsWith("/state") ? "state" : "listings";
        const value = await env.MOTOSCOUT_DATA.get(key, "json");
        return new Response(JSON.stringify(value || (key === "state" ? { notified: {}, mot: {} } : { status: "empty", count: 0, items: [] })), { headers: { ...cors, "content-type": "application/json; charset=utf-8" } });
      }
      if (request.method === "POST" && url.pathname === "/api/sync") {
        if (!env.MOTOSCOUT_DATA || !env.MOTOSCOUT_SYNC_TOKEN || request.headers.get("authorization") !== "Bearer " + env.MOTOSCOUT_SYNC_TOKEN) {
          return new Response(JSON.stringify({ error: "Unauthorised or storage not configured" }), { status: 401, headers: { ...cors, "content-type": "application/json" } });
        }
        let body;
        try { body = await request.json(); } catch { return new Response(JSON.stringify({ error: "Invalid JSON" }), { status: 400, headers: { ...cors, "content-type": "application/json" } }); }
        if (!body?.listings || !Array.isArray(body.listings.items) || !body?.state || typeof body.state !== "object") return new Response(JSON.stringify({ error: "Invalid sync payload" }), { status: 400, headers: { ...cors, "content-type": "application/json" } });
        await env.MOTOSCOUT_DATA.put("listings", JSON.stringify(body.listings));
        await env.MOTOSCOUT_DATA.put("state", JSON.stringify(body.state));
        return new Response(JSON.stringify({ ok: true, count: body.listings.items.length }), { headers: { ...cors, "content-type": "application/json" } });
      }
      return new Response("Method not allowed", { status: 405, headers: { ...cors, allow: "GET, POST, OPTIONS" } });
    }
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
      if (!env.EBAY_CLIENT_ID || !env.EBAY_CLIENT_SECRET || !env.MOTOSCOUT_DATA) {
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
