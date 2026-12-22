// Process a verified eBay Marketplace Account Deletion event.
// Invoked only by the repository_dispatch workflow after the Cloudflare Worker
// has verified the X-EBAY-SIGNATURE header against eBay's public key.
import fs from "node:fs";

const root = process.cwd();
const read = (file, fallback) => {
  try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return fallback; }
};
const write = (file, value) => fs.writeFileSync(file, JSON.stringify(value, null, 1) + "\n");
const payload = JSON.parse(process.env.EBAY_DELETION_PAYLOAD || "{}");
const username = String(payload.username || "").trim().toLowerCase();
const userId = String(payload.userId || "").trim().toLowerCase();
if (!username && !userId) throw new Error("Deletion event has no seller identifier");

const listingsPath = "finder/data/listings.json";
const workItemsPath = "finder/data/work/items.json";
const photosPath = "finder/data/work/photos.json";
const statePath = "finder/data/state.json";
const listings = read(listingsPath, { items: [] });
const items = Array.isArray(listings.items) ? listings.items : [];
const matches = item => {
  if (item.source !== "ebay") return false;
  const sellerName = String(item.sellerName || "").trim().toLowerCase();
  const sellerId = String(item.sellerId || "").trim().toLowerCase();
  return (username && sellerName && username === sellerName) || (userId && sellerId && userId === sellerId);
};

const removed = items.filter(matches);
const removedIds = new Set(removed.map(x => String(x.id)));
const removedRegs = new Set(removed.map(x => String(x.reg || "").toUpperCase()).filter(Boolean));
listings.items = items.filter(x => !matches(x));
listings.count = listings.items.length;
write(listingsPath, listings);

const workItems = read(workItemsPath, []);
write(workItemsPath, Array.isArray(workItems) ? workItems.filter(x => !matches(x)) : []);
const photos = read(photosPath, []);
write(photosPath, Array.isArray(photos) ? photos.filter(x => !removedIds.has(String(x.id))) : []);

const state = read(statePath, { notified: {}, mot: {} });
for (const id of removedIds) delete state.notified?.[id];
// Drop MOT cache records only where no surviving listing references that registration.
const survivingRegs = new Set(listings.items.map(x => String(x.reg || "").toUpperCase()).filter(Boolean));
for (const reg of removedRegs) if (!survivingRegs.has(reg)) delete state.mot?.[reg];
write(statePath, state);

console.log(`eBay privacy deletion processed: removed ${removed.length} stored eBay listings; notification ${String(payload.notificationId || "").slice(0, 8)}`);
