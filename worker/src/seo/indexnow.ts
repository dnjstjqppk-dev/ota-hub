import type { Env } from "../env.ts";
import { localizedUrl } from "./sitemap-index.ts";

const ENDPOINT = "https://api.indexnow.org/indexnow";
const BATCH = 100;
const MAX_ATTEMPTS = 5;

export interface IndexNowPayload { host: string; key: string; keyLocation: string; urlList: string[]; }

/** IndexNow request body. keyLocation proves key ownership (M1: hub-served at /api/v1/seo/indexnow/{key}.txt). */
export function indexnowPayload(site: string, key: string, urls: string[]): IndexNowPayload {
  const host = site.replace(/^https?:\/\//, "").replace(/\/+$/, "");
  return { host, key, keyLocation: `https://${host}/api/v1/seo/indexnow/${key}.txt`, urlList: [...new Set(urls)] };
}

/** M1: serve the IndexNow key file. Exact match only; mismatch or unset key = 404. */
export function indexnowKeyFile(env: Env, keyFromPath: string): Response {
  const key = env.INDEXNOW_KEY || "";
  if (!key || keyFromPath !== key) {
    return new Response("Not Found", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  }
  return new Response(key, { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=3600" } });
}

const cleanUrls = (urls: string[]) => [...new Set(urls)].filter((u) => /^https:\/\/[A-Za-z0-9.-]+\/\S{0,2000}$/.test(u)).slice(0, 1000);

/** Frontend detail segments (ACTIVITY → things-to-do; API uses /activities). */
const PAGE_SEGMENTS: Record<string, string> = { HOTEL: "hotels", FLIGHT: "flights", TRAIN: "trains", CAR: "cars", TRANSFER: "transfers", ACTIVITY: "things-to-do", PACKAGE: "packages" };

/**
 * Canonical detail URL for one catalog write (kr subdomain + ?locale=, same as the
 * sitemap <loc>). The bare apex always redirects, so an apex URL never matches the
 * page's own canonical. "" when the domain/id is unknown.
 */
export function productPageUrl(env: Env, domain: string, itemId: string): string {
  const seg = PAGE_SEGMENTS[String(domain || "").toUpperCase()];
  if (!seg || !/^[A-Za-z0-9_-]{1,100}$/.test(itemId)) return "";
  return localizedUrl(env.PUBLIC_SITE_URL || "https://getfortrip.com", `/${seg}/detail/${itemId}`);
}

/** IndexNow rejects a urlList whose URLs are off the payload host, so batches split per origin. */
function byHost(urls: string[]): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const u of urls) {
    let origin = "";
    try { origin = new URL(u).origin; } catch { continue; }
    out.set(origin, [...(out.get(origin) || []), u]);
  }
  return out;
}

/** Queue changed URLs for IndexNow submission (Bing/Yandex/Seznam + Naver via Bing). */
export async function enqueueIndexNow(env: Env, urls: string[]): Promise<number> {
  // S8: no key = no queueing (the pump could never submit these rows).
  if (!env.INDEXNOW_KEY) return 0;
  const list = cleanUrls(urls);
  if (!list.length) return 0;
  try {
    const stmts = list.map((u) => env.DB.prepare("INSERT OR IGNORE INTO indexnow_queue (url) VALUES (?)").bind(u));
    await env.DB.batch(stmts);
    return list.length;
  } catch { return 0; }
}

type Submit = (payload: IndexNowPayload) => Promise<{ ok: boolean; status: number; error?: string }>;

const defaultSubmit: Submit = async (p) => {
  try {
    const r = await fetch(ENDPOINT, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(p), signal: AbortSignal.timeout(10000) });
    return { ok: r.ok || r.status === 202, status: r.status };
  } catch (e) { return { ok: false, status: 0, error: String(e).slice(0, 200) }; }
};

interface Row { url: string; attempts: number; }

/** Cron pump: submit one PENDING batch, mark SENT or requeue with backoff. No key = honest no-op. */
export async function pumpIndexNow(env: Env, submit: Submit = defaultSubmit): Promise<{ submitted: number; failed: number; skipped: boolean }> {
  const key = env.INDEXNOW_KEY || "";
  if (!key) return { submitted: 0, failed: 0, skipped: true };
  let rows: Row[] = [];
  try {
    const r = await env.DB.prepare("SELECT url, attempts FROM indexnow_queue WHERE status = 'PENDING' ORDER BY created_at LIMIT ?").bind(BATCH).all<Row>();
    rows = r.results || [];
  } catch { return { submitted: 0, failed: 0, skipped: true }; }
  if (!rows.length) return { submitted: 0, failed: 0, skipped: false };
  const outcome = new Map<string, { ok: boolean; err: string | null }>();
  for (const [origin, urls] of byHost(rows.map((x) => x.url))) {
    const res = await submit(indexnowPayload(origin, key, urls));
    const err = res.ok ? null : (res.error || `http_${res.status}`).slice(0, 200);
    for (const u of urls) outcome.set(u, { ok: res.ok, err });
  }
  let submitted = 0;
  const stmts = rows.map((x) => {
    const o = outcome.get(x.url) || { ok: false, err: "bad_url" };
    if (o.ok) submitted++;
    const status = o.ok ? "SENT" : (x.attempts + 1 >= MAX_ATTEMPTS || !outcome.has(x.url) ? "DEAD" : "PENDING");
    return env.DB.prepare("UPDATE indexnow_queue SET status = ?, attempts = attempts + 1, last_error = ?, updated_at = CURRENT_TIMESTAMP WHERE url = ?").bind(status, o.err, x.url);
  });
  try { await env.DB.batch(stmts); } catch { /* retry next tick */ }
  return { submitted, failed: rows.length - submitted, skipped: false };
}
