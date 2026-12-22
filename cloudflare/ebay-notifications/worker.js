// MotoScout eBay Marketplace Account Deletion webhook (Cloudflare Worker).
// Required Worker secrets:
// EBAY_VERIFICATION_TOKEN, EBAY_CLIENT_ID, EBAY_CLIENT_SECRET, GITHUB_TOKEN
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

export default {
  async fetch(request, env) {
    const endpoint = env.EBAY_ENDPOINT_URL || "https://motoscout-ebay-notifications.billycampbell1302.workers.dev/";
    if (new URL(request.url).origin + new URL(request.url).pathname !== endpoint) {
      return new Response("Not found", { status: 404 });
    }

    if (request.method === "GET") {
      const challenge = new URL(request.url).searchParams.get("challenge_code");
      if (!challenge || !env.EBAY_VERIFICATION_TOKEN) return json({ error: "Missing challenge or verification token" }, 400);
      const bytes = new TextEncoder().encode(challenge + env.EBAY_VERIFICATION_TOKEN + endpoint);
      const digest = await crypto.subtle.digest("SHA-256", bytes);
      const challengeResponse = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
      return json({ challengeResponse });
    }

    if (request.method === "POST") {
      if (!env.GITHUB_TOKEN || !env.EBAY_CLIENT_ID || !env.EBAY_CLIENT_SECRET) {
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
        await dispatchDeletion(payload, env);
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
