/**
 * ELAV · бекенд магазину для Cloudflare Pages (режим _worker.js).
 *
 * Що робить:
 *   /data/products.js  — каталог із бази D1 (якщо базу підключено й заповнено), інакше статичний файл
 *   /media/<ключ>      — фото, завантажені через адмінку (зберігаються в D1)
 *   /api/config        — які інтеграції увімкнені (для кошика)
 *   /api/order         — прийом замовлення: перерахунок цін, запис у базу, Telegram, оплата
 *   /api/order-status  — статус оплати замовлення (без особистих даних)
 *   /api/np            — пошук міст і відділень Нової Пошти
 *   /api/pay/liqpay    — callback LiqPay;  /api/pay/mono — webhook monobank
 *   /api/admin/*       — адмінка (вхід за паролем, товари, категорії, фото, замовлення)
 *
 * Налаштування (Cloudflare → Workers & Pages → elav → Settings):
 *   Bindings:  D1 database, ім'я змінної DB
 *   Secrets:   ADMIN_PASSWORD, LIQPAY_PUBLIC_KEY, LIQPAY_PRIVATE_KEY, MONO_TOKEN, NP_API_KEY, TG_BOT_TOKEN, TG_CHAT_ID
 *   Variables: ALLOW_INDEX=1 (відкрити сайт для пошуковиків), PAY_PROVIDER=liqpay|mono (якщо підключено обидва),
 *              ACCESS_TEAM_DOMAIN + ACCESS_AUD (необов'язково: додатковий захист адмінки через Cloudflare Access)
 * Без жодних налаштувань сайт працює як статичний прототип (заявки в демо-режимі).
 */

const enc = new TextEncoder();
const JSONH = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" };
const J = (o, status = 200, h = {}) => new Response(JSON.stringify(o), { status, headers: { ...JSONH, ...h } });
const nowIso = () => new Date().toISOString();
const clip = (s, n = 300) => String(s ?? "").trim().slice(0, n);
const escH = s => String(s ?? "").replace(/[<>&]/g, c => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;" }[c])).slice(0, 600);
const AVAIL = ["in", "order", "out"];
const ORDER_STATUS = ["new", "confirmed", "paid", "shipped", "done", "cancelled"];
const PAY_STATUS = ["none", "pending", "paid", "failed", "refunded"];

/* ---------------- утиліти криптографії ---------------- */
const b64 = buf => { let s = ""; const a = new Uint8Array(buf); for (let i = 0; i < a.length; i++) s += String.fromCharCode(a[i]); return btoa(s); };
const b64url = buf => b64(buf).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const fromB64url = s => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4)), c => c.charCodeAt(0));
const utf8b64 = s => b64(enc.encode(s));
const fromUtf8b64 = s => new TextDecoder().decode(Uint8Array.from(atob(s), c => c.charCodeAt(0)));
async function sha(alg, data) { return crypto.subtle.digest(alg, typeof data === "string" ? enc.encode(data) : data); }
async function hmac(keyStr, msg) {
  const k = await crypto.subtle.importKey("raw", enc.encode(keyStr), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return crypto.subtle.sign("HMAC", k, enc.encode(msg));
}
function safeEq(a, b) {
  a = String(a); b = String(b);
  let d = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) d |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return d === 0;
}
const hex = buf => [...new Uint8Array(buf)].map(x => x.toString(16).padStart(2, "0")).join("");
function rid(n = 6) { const A = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; const r = crypto.getRandomValues(new Uint8Array(n)); return [...r].map(x => A[x % A.length]).join(""); }

/* ---------------- точка входу ---------------- */
export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url), p = url.pathname;
    let res;
    try {
      // LiqPay і деякі банки повертають покупця POST-запитом на сторінку сайту
      if (request.method === "POST" && /\.html$|\/$/.test(p)) res = Response.redirect(url.toString(), 303);
      else if (p === "/data/products.js") res = await catalogJs(request, env, ctx);
      else if (p.startsWith("/media/")) res = await media(env, p.slice(7));
      else if (p.startsWith("/api/")) res = await api(request, env, ctx, url);
      else res = await env.ASSETS.fetch(request);
    } catch (e) {
      res = J({ error: "server", detail: String(e && e.message || e).slice(0, 300) }, 500);
    }
    if (env.ALLOW_INDEX !== "1" || p.startsWith("/admin") || p.startsWith("/api/")) {
      res = new Response(res.body, res);
      res.headers.set("X-Robots-Tag", "noindex");
    }
    return res;
  }
};

/* ---------------- база ---------------- */
const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS categories (id TEXT PRIMARY KEY, name TEXT NOT NULL, icon TEXT NOT NULL DEFAULT 'tool', sort INTEGER NOT NULL DEFAULT 0)`,
  `CREATE TABLE IF NOT EXISTS products (id TEXT PRIMARY KEY, cat TEXT NOT NULL, name TEXT NOT NULL, code TEXT, price REAL, unit TEXT NOT NULL DEFAULT 'шт', avail TEXT NOT NULL DEFAULT 'in', image TEXT, attrs TEXT NOT NULL DEFAULT '{}', specs TEXT NOT NULL DEFAULT '{}', descr TEXT, hidden INTEGER NOT NULL DEFAULT 0, sort INTEGER NOT NULL DEFAULT 0, updated_at TEXT)`,
  `CREATE INDEX IF NOT EXISTS products_cat ON products(cat)`,
  `CREATE TABLE IF NOT EXISTS media (key TEXT PRIMARY KEY, mime TEXT NOT NULL, data BLOB NOT NULL, size INTEGER, created_at TEXT)`,
  `CREATE TABLE IF NOT EXISTS orders (id TEXT PRIMARY KEY, created_at TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'new', pay_method TEXT, pay_status TEXT NOT NULL DEFAULT 'none', pay_ref TEXT, total REAL, customer TEXT, delivery TEXT, items TEXT, note TEXT, ttn TEXT, updated_at TEXT)`,
  `CREATE INDEX IF NOT EXISTS orders_created ON orders(created_at)`,
  `CREATE TABLE IF NOT EXISTS settings (k TEXT PRIMARY KEY, v TEXT)`,
  `CREATE TABLE IF NOT EXISTS login_attempts (ip TEXT PRIMARY KEY, n INTEGER NOT NULL, first_at INTEGER NOT NULL)`
];
async function ensureSchema(env) { await env.DB.batch(SCHEMA.map(s => env.DB.prepare(s))); }
async function dbReady(env) {
  if (!env.DB) return false;
  try { const r = await env.DB.prepare("SELECT COUNT(*) AS n FROM products").first(); return r && r.n > 0; } catch (_) { return false; }
}
async function bumpVersion(env) {
  await env.DB.prepare("INSERT INTO settings(k,v) VALUES('ver',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v").bind(String(Date.now())).run();
}
const rowToProduct = r => {
  const p = { id: r.id, cat: r.cat, name: r.name, price: r.price, unit: r.unit, code: r.code || "", avail: r.avail, image: r.image || "", attrs: safeJson(r.attrs, {}) };
  const specs = safeJson(r.specs, {}); if (Object.keys(specs).length) p.specs = specs;
  if (r.descr) p.desc = r.descr;
  return p;
};
function safeJson(s, d) { try { return s ? JSON.parse(s) : d; } catch (_) { return d; } }

async function buildCatalog(env) {
  const cats = (await env.DB.prepare("SELECT id,name,icon,sort FROM categories ORDER BY sort, rowid").all()).results;
  const prods = (await env.DB.prepare("SELECT * FROM products WHERE hidden=0 ORDER BY sort, rowid").all()).results.map(rowToProduct);
  const cnt = {}; prods.forEach(p => cnt[p.cat] = (cnt[p.cat] || 0) + 1);
  return { categories: cats.map(c => ({ id: c.id, name: c.name, icon: c.icon, count: cnt[c.id] || 0 })), products: prods };
}

async function catalogJs(request, env, ctx) {
  if (!env.DB) return env.ASSETS.fetch(request);
  let ver;
  try { ver = (await env.DB.prepare("SELECT v FROM settings WHERE k='ver'").first())?.v; } catch (_) { return env.ASSETS.fetch(request); }
  if (!ver) return env.ASSETS.fetch(request);           // база ще не імпортована
  const key = new Request(`https://elav-cache.local/catalog-${ver}.js`);
  const cache = caches.default;
  let hit = await cache.match(key);
  if (!hit) {
    const data = await buildCatalog(env);
    if (!data.products.length) return env.ASSETS.fetch(request);
    hit = new Response("window.ELAV_DATA=" + JSON.stringify(data) + ";", { headers: { "content-type": "application/javascript; charset=utf-8", "cache-control": "public, max-age=60" } });
    ctx.waitUntil(cache.put(key, hit.clone()));
  }
  return new Response(hit.body, { headers: { "content-type": "application/javascript; charset=utf-8", "cache-control": "public, max-age=30" } });
}

async function media(env, key) {
  if (!env.DB || !/^[a-z0-9]{8,40}\.(webp|jpg|png)$/.test(key)) return new Response("Not found", { status: 404 });
  const r = await env.DB.prepare("SELECT mime,data FROM media WHERE key=?").bind(key).first();
  if (!r) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(r.data), { headers: { "content-type": r.mime, "cache-control": "public, max-age=31536000, immutable" } });
}

/* ---------------- маршрути API ---------------- */
async function api(request, env, ctx, url) {
  const p = url.pathname, m = request.method;
  if (p === "/api/config" && m === "GET") return J(publicConfig(env));
  if (p === "/api/order" && m === "POST") return createOrder(request, env, ctx, url);
  if (p === "/api/order-status" && m === "GET") return orderStatus(env, url);
  if (p === "/api/np" && m === "GET") return novaPoshta(env, ctx, url);
  if (p === "/api/pay/liqpay" && m === "POST") return liqpayCallback(request, env, ctx);
  if (p === "/api/pay/mono" && m === "POST") return monoWebhook(request, env, ctx);
  if (p.startsWith("/api/admin/")) return admin(request, env, ctx, url);
  return J({ error: "not_found" }, 404);
}

function payProviders(env) {
  const a = [];
  if (env.LIQPAY_PUBLIC_KEY && env.LIQPAY_PRIVATE_KEY) a.push("liqpay");
  if (env.MONO_TOKEN) a.push("mono");
  if (env.PAY_PROVIDER && a.includes(env.PAY_PROVIDER)) a.sort((x, y) => (y === env.PAY_PROVIDER) - (x === env.PAY_PROVIDER));
  return a;
}
function publicConfig(env) {
  return { orders: !!(env.DB || (env.TG_BOT_TOKEN && env.TG_CHAT_ID)), db: !!env.DB, np: !!env.NP_API_KEY, pay: payProviders(env) };
}

/* ---------------- замовлення ---------------- */
async function loadProducts(env, request, ids) {
  const map = new Map();
  if (await dbReady(env)) {
    for (let i = 0; i < ids.length; i += 90) {
      const part = ids.slice(i, i + 90);
      const rs = await env.DB.prepare(`SELECT * FROM products WHERE id IN (${part.map(() => "?").join(",")})`).bind(...part).all();
      rs.results.forEach(r => map.set(r.id, rowToProduct(r)));
    }
  } else {
    const r = await env.ASSETS.fetch(new Request(new URL("/data/products.json", request.url)));
    if (r.ok) (await r.json()).products.forEach(p => { if (ids.includes(p.id)) map.set(p.id, p); });
  }
  return map;
}

async function createOrder(request, env, ctx, url) {
  const cfg = publicConfig(env);
  if (!cfg.orders) return J({ demo: true }, 501);
  const raw = await request.text();
  if (raw.length > 30000) return J({ error: "too_large" }, 413);
  let o; try { o = JSON.parse(raw); } catch (_) { return J({ error: "bad_json" }, 400); }
  const c = o.customer || {};
  if (c.website) return J({ ok: true, id: "ELAV-BOT" });                 // приховане поле для ботів
  const customer = { name: clip(c.name, 120), phone: clip(c.phone, 40), email: clip(c.email, 120), company: clip(c.company, 200), comment: clip(c.comment, 2000), b2b: !!c.b2b };
  if (!customer.name || (customer.phone.match(/\d/g) || []).length < 10) return J({ error: "validation" }, 422);
  const d = o.delivery || {};
  const delivery = { type: ["pickup", "np", "city"].includes(d.type) ? d.type : "pickup", city: clip(d.city, 150), cityRef: clip(d.cityRef, 60), wh: clip(d.wh, 250), whRef: clip(d.whRef, 60), address: clip(d.address, 300) };
  const payMethod = ["card", "cod", "invoice", "onsite"].includes(o.pay) ? o.pay : "onsite";

  const want = (Array.isArray(o.items) ? o.items : []).slice(0, 80)
    .map(i => ({ id: clip(i.id, 40), qty: Math.round(Math.max(0, Math.min(100000, Number(i.qty) || 0)) * 100) / 100 })).filter(i => i.id && i.qty > 0);
  if (!want.length && !customer.comment) return J({ error: "empty" }, 422);
  const prods = await loadProducts(env, request, want.map(i => i.id));
  const items = want.filter(i => prods.has(i.id)).map(i => { const p = prods.get(i.id); return { id: p.id, code: p.code, name: p.name, unit: p.unit, qty: i.qty, price: p.price, avail: p.avail }; });
  const total = Math.round(items.reduce((s, i) => s + (i.price || 0) * i.qty, 0) * 100) / 100;
  const allPriced = items.length > 0 && items.every(i => i.price != null && i.avail === "in");

  const t = new Date(), id = `ELAV-${String(t.getUTCFullYear()).slice(2)}${String(t.getUTCMonth() + 1).padStart(2, "0")}${String(t.getUTCDate()).padStart(2, "0")}-${rid(5)}`;
  const providers = payProviders(env);
  const wantsCard = payMethod === "card" && providers.length && allPriced && total > 0;
  const order = { id, created_at: nowIso(), status: "new", pay_method: payMethod, pay_status: wantsCard ? "pending" : "none", total, customer, delivery, items };

  if (env.DB) {
    await ensureSchema(env);
    await env.DB.prepare("INSERT INTO orders (id,created_at,status,pay_method,pay_status,total,customer,delivery,items,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)")
      .bind(id, order.created_at, order.status, payMethod, order.pay_status, total, JSON.stringify(customer), JSON.stringify(delivery), JSON.stringify(items), order.created_at).run();
  }
  ctx.waitUntil(notifyTelegram(env, orderText(order, url.origin)));

  const resp = { ok: true, id, total, items: items.length };
  if (wantsCard) {
    const back = `${url.origin}/cart.html?order=${encodeURIComponent(id)}`;
    let pay;
    try {
      pay = providers[0] === "liqpay" ? await liqpayForm(env, { id, total, back, server: `${url.origin}/api/pay/liqpay` })
        : await monoInvoice(env, { id, total, back, hook: `${url.origin}/api/pay/mono` });
    } catch (e) { pay = { error: "pay_" + String(e.message || e).slice(0, 60) }; }
    if (pay.error) resp.payError = pay.error;
    else {
      if (pay.ref && env.DB) await env.DB.prepare("UPDATE orders SET pay_ref=? WHERE id=?").bind(pay.ref, id).run();
      delete pay.ref; resp.pay = pay;
    }
  }
  return J(resp);
}

const DELIV = { pickup: "Самовивіз", np: "Нова Пошта", city: "Доставка по місту" };
const PAYM = { card: "Карткою онлайн", cod: "Накладений платіж", invoice: "Рахунок для компанії", onsite: "При отриманні" };
function orderText(o, origin) {
  const c = o.customer, d = o.delivery;
  return [
    `<b>Нове замовлення ${escH(o.id)}</b>`,
    ...o.items.map(i => `• ${escH(i.name)} — ${escH(i.qty)} ${escH(i.unit)}${i.price != null ? ` × ${escH(i.price)} ₴` : " (ціну уточнити)"}${i.code ? ` · ${escH(i.code)}` : ""}${i.avail !== "in" ? " ⚠️ " + escH(i.avail) : ""}`),
    `<b>Разом:</b> ${escH(o.total)} ₴`, "",
    `👤 ${escH(c.name)}, ${escH(c.phone)}${c.email ? ", " + escH(c.email) : ""}`,
    `🚚 ${DELIV[d.type]}${d.city ? ": " + escH(d.city) : ""}${d.wh ? ", " + escH(d.wh) : ""}${d.address ? ", " + escH(d.address) : ""}`,
    `💳 ${PAYM[o.pay_method]}${o.pay_status === "pending" ? " (очікує оплату)" : ""}`,
    c.company ? `🏢 ${escH(c.company)}` : "", c.comment ? `💬 ${escH(c.comment)}` : "",
    origin ? `${origin}/admin/#orders` : ""
  ].filter(Boolean).join("\n");
}
async function notifyTelegram(env, text) {
  if (!env.TG_BOT_TOKEN || !env.TG_CHAT_ID) return;
  try {
    await fetch(`https://api.telegram.org/bot${env.TG_BOT_TOKEN}/sendMessage`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ chat_id: env.TG_CHAT_ID, text, parse_mode: "HTML", disable_web_page_preview: true })
    });
  } catch (_) { }
}

async function orderStatus(env, url) {
  const id = clip(url.searchParams.get("id"), 40);
  if (!env.DB || !id) return J({ error: "not_found" }, 404);
  const r = await env.DB.prepare("SELECT id,status,pay_status,pay_method,total FROM orders WHERE id=?").bind(id).first();
  return r ? J(r) : J({ error: "not_found" }, 404);
}

async function setPayStatus(env, ctx, id, status, ref) {
  if (!env.DB) return;
  const r = await env.DB.prepare("SELECT * FROM orders WHERE id=?").bind(id).first();
  if (!r || r.pay_status === status) return r;
  await env.DB.prepare("UPDATE orders SET pay_status=?, pay_ref=COALESCE(?,pay_ref), status=CASE WHEN ?='paid' AND status='new' THEN 'paid' ELSE status END, updated_at=? WHERE id=?")
    .bind(status, ref || null, status, nowIso(), id).run();
  if (status === "paid") ctx.waitUntil(notifyTelegram(env, `✅ <b>Оплачено</b> замовлення ${escH(id)} на ${escH(r.total)} ₴`));
  if (status === "failed") ctx.waitUntil(notifyTelegram(env, `❌ Оплата не пройшла: ${escH(id)}`));
  return r;
}

/* ---------------- LiqPay ---------------- */
async function liqSign(env, data) { return b64(await sha("SHA-1", env.LIQPAY_PRIVATE_KEY + data + env.LIQPAY_PRIVATE_KEY)); }
async function liqpayForm(env, { id, total, back, server }) {
  const params = { public_key: env.LIQPAY_PUBLIC_KEY, version: 3, action: "pay", amount: total, currency: "UAH", description: `Оплата замовлення ${id} на сайті ELAV`, order_id: id, result_url: back, server_url: server, language: "uk" };
  if (env.LIQPAY_SANDBOX === "1") params.sandbox = 1;
  const data = utf8b64(JSON.stringify(params));
  return { type: "form", action: "https://www.liqpay.ua/api/3/checkout", fields: { data, signature: await liqSign(env, data) } };
}
async function liqpayCallback(request, env, ctx) {
  if (!env.LIQPAY_PRIVATE_KEY) return J({ error: "off" }, 404);
  const f = await request.formData();
  const data = String(f.get("data") || ""), sig = String(f.get("signature") || "");
  if (!data || !safeEq(sig, await liqSign(env, data))) return J({ error: "signature" }, 403);
  const o = JSON.parse(fromUtf8b64(data));
  const ord = env.DB && await env.DB.prepare("SELECT total FROM orders WHERE id=?").bind(String(o.order_id)).first();
  if (!ord) return J({ ok: true });
  const st = ["success", "sandbox"].includes(o.status) ? "paid" : ["failure", "error"].includes(o.status) ? "failed" : o.status === "reversed" ? "refunded" : "pending";
  if (st === "paid" && (Math.abs(Number(o.amount) - ord.total) > 0.01 || o.currency !== "UAH")) return J({ error: "amount" }, 409);
  await setPayStatus(env, ctx, String(o.order_id), st, String(o.payment_id || o.transaction_id || ""));
  return J({ ok: true });
}

/* ---------------- monobank (еквайринг) ---------------- */
async function monoInvoice(env, { id, total, back, hook }) {
  const r = await fetch("https://api.monobank.ua/api/merchant/invoice/create", {
    method: "POST", headers: { "X-Token": env.MONO_TOKEN, "content-type": "application/json" },
    body: JSON.stringify({ amount: Math.round(total * 100), ccy: 980, merchantPaymInfo: { reference: id, destination: `Оплата замовлення ${id} на сайті ELAV` }, redirectUrl: back, webHookUrl: hook, validity: 3600 * 24 })
  });
  if (!r.ok) return { error: "mono_" + r.status };
  const j = await r.json();
  return { type: "redirect", url: j.pageUrl, ref: j.invoiceId };
}
async function monoWebhook(request, env, ctx) {
  if (!env.MONO_TOKEN) return J({ error: "off" }, 404);
  const body = await request.json().catch(() => ({}));
  if (!body.invoiceId) return J({ error: "bad" }, 400);
  // не довіряємо тілу запиту: перепитуємо статус у monobank власним токеном
  const r = await fetch(`https://api.monobank.ua/api/merchant/invoice/status?invoiceId=${encodeURIComponent(body.invoiceId)}`, { headers: { "X-Token": env.MONO_TOKEN } });
  if (!r.ok) return J({ error: "status" }, 502);
  const s = await r.json();
  const ord = env.DB && await env.DB.prepare("SELECT total,pay_ref FROM orders WHERE id=?").bind(String(s.reference)).first();
  if (!ord || ord.pay_ref !== body.invoiceId) return J({ ok: true });
  const st = s.status === "success" ? "paid" : ["failure", "expired"].includes(s.status) ? "failed" : s.status === "reversed" ? "refunded" : "pending";
  if (st === "paid" && Math.abs(s.amount - Math.round(ord.total * 100)) > 1) return J({ error: "amount" }, 409);
  await setPayStatus(env, ctx, String(s.reference), st, body.invoiceId);
  return J({ ok: true });
}

/* ---------------- Нова Пошта ---------------- */
async function novaPoshta(env, ctx, url) {
  if (!env.NP_API_KEY) return J({ error: "off" }, 404);
  const op = url.searchParams.get("op"), q = clip(url.searchParams.get("q"), 60), city = clip(url.searchParams.get("city"), 60);
  let body;
  if (op === "cities" && q.length >= 2) body = { modelName: "Address", calledMethod: "searchSettlements", methodProperties: { CityName: q, Limit: "15", Page: "1" } };
  else if (op === "wh" && /^[0-9a-f-]{36}$/i.test(city)) body = { modelName: "Address", calledMethod: "getWarehouses", methodProperties: { CityRef: city, FindByString: q, Limit: "60", Page: "1" } };
  else return J({ items: [] });
  const key = new Request(`https://elav-cache.local/np/${op}/${encodeURIComponent(city)}/${encodeURIComponent(q.toLowerCase())}`);
  const hit = await caches.default.match(key); if (hit) return hit;
  const r = await fetch("https://api.novaposhta.ua/v2.0/json/", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ apiKey: env.NP_API_KEY, ...body }) });
  const j = await r.json().catch(() => ({}));
  if (!j.success) return J({ items: [], error: (j.errors || [])[0] || "np" }, 502);
  const items = op === "cities"
    ? ((j.data[0] || {}).Addresses || []).filter(a => a.Warehouses > 0 || a.DeliveryCity).map(a => ({ ref: a.DeliveryCity, name: a.Present }))
    : j.data.map(w => ({ ref: w.Ref, name: w.Description, n: w.Number }));
  const res = J({ items }, 200, { "cache-control": "public, max-age=86400" });
  ctx.waitUntil(caches.default.put(key, res.clone()));
  return res;
}

/* ---------------- адмінка ---------------- */
const COOKIE = "elav_admin";
async function sessionToken(env, exp) { const payload = `v1.${exp}`; return `${payload}.${b64url(await hmac(env.ADMIN_PASSWORD + "|elav-session", payload))}`; }
async function isAdmin(request, env) {
  if (!env.ADMIN_PASSWORD) return false;
  const m = (request.headers.get("cookie") || "").match(new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`));
  if (!m) return false;
  const [v, exp] = m[1].split(".");
  if (v !== "v1" || !(Number(exp) > Date.now() / 1000)) return false;
  return safeEq(m[1], await sessionToken(env, exp));
}
async function accessOk(request, env) {
  if (!env.ACCESS_TEAM_DOMAIN || !env.ACCESS_AUD) return true;   // Cloudflare Access не налаштовано — лише пароль
  const jwt = request.headers.get("cf-access-jwt-assertion");
  if (!jwt) return false;
  try {
    const [h, pl, sg] = jwt.split(".");
    const head = JSON.parse(new TextDecoder().decode(fromB64url(h))), body = JSON.parse(new TextDecoder().decode(fromB64url(pl)));
    const team = env.ACCESS_TEAM_DOMAIN.replace(/^https?:\/\//, "").replace(/\/$/, "");
    const certs = await (await fetch(`https://${team}/cdn-cgi/access/certs`, { cf: { cacheTtl: 3600 } })).json();
    const jwk = (certs.keys || []).find(k => k.kid === head.kid); if (!jwk) return false;
    const key = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
    const ok = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, fromB64url(sg), enc.encode(`${h}.${pl}`));
    const aud = Array.isArray(body.aud) ? body.aud : [body.aud];
    return ok && aud.includes(env.ACCESS_AUD) && body.exp > Date.now() / 1000 && body.iss === `https://${team}`;
  } catch (_) { return false; }
}
async function tooManyAttempts(env, ip, fail) {
  if (!env.DB) return false;
  await env.DB.prepare(SCHEMA[7]).run();
  const now = Math.floor(Date.now() / 1000), win = 900;
  const r = await env.DB.prepare("SELECT n,first_at FROM login_attempts WHERE ip=?").bind(ip).first();
  if (!fail) return r && now - r.first_at < win && r.n >= 8;
  if (!r || now - r.first_at >= win) await env.DB.prepare("INSERT INTO login_attempts(ip,n,first_at) VALUES(?,1,?) ON CONFLICT(ip) DO UPDATE SET n=1, first_at=excluded.first_at").bind(ip, now).run();
  else await env.DB.prepare("UPDATE login_attempts SET n=n+1 WHERE ip=?").bind(ip).run();
  return false;
}

async function admin(request, env, ctx, url) {
  const p = url.pathname.slice("/api/admin/".length), m = request.method;
  if (!(await accessOk(request, env))) return J({ error: "access" }, 403);
  if (m !== "GET" && request.headers.get("x-elav") !== "1") return J({ error: "csrf" }, 403);

  if (p === "login" && m === "POST") {
    if (!env.ADMIN_PASSWORD) return J({ error: "no_password" }, 503);
    const ip = request.headers.get("cf-connecting-ip") || "0";
    if (await tooManyAttempts(env, ip, false)) return J({ error: "locked" }, 429);
    const { password } = await request.json().catch(() => ({}));
    if (!safeEq(hex(await sha("SHA-256", String(password || ""))), hex(await sha("SHA-256", env.ADMIN_PASSWORD)))) {
      await tooManyAttempts(env, ip, true);
      await new Promise(r => setTimeout(r, 700));
      return J({ error: "wrong" }, 401);
    }
    const exp = Math.floor(Date.now() / 1000) + 12 * 3600;
    return J({ ok: true }, 200, { "set-cookie": `${COOKIE}=${await sessionToken(env, exp)}; Path=/api/admin; HttpOnly; Secure; SameSite=Strict; Max-Age=${12 * 3600}` });
  }
  if (p === "logout") return J({ ok: true }, 200, { "set-cookie": `${COOKIE}=; Path=/api/admin; HttpOnly; Secure; SameSite=Strict; Max-Age=0` });
  if (!(await isAdmin(request, env))) return J({ error: env.ADMIN_PASSWORD ? "auth" : "no_password" }, 401);

  if (p === "status" && m === "GET") {
    let products = 0, orders = 0, newOrders = 0;
    if (env.DB) {
      try {
        await ensureSchema(env);
        products = (await env.DB.prepare("SELECT COUNT(*) n FROM products").first()).n;
        const o = await env.DB.prepare("SELECT COUNT(*) n, SUM(status='new') nn FROM orders").first(); orders = o.n; newOrders = o.nn || 0;
      } catch (_) { }
    }
    return J({ db: !!env.DB, products, orders, newOrders, liqpay: !!(env.LIQPAY_PUBLIC_KEY && env.LIQPAY_PRIVATE_KEY), liqpaySandbox: env.LIQPAY_SANDBOX === "1", mono: !!env.MONO_TOKEN, np: !!env.NP_API_KEY, telegram: !!(env.TG_BOT_TOKEN && env.TG_CHAT_ID), access: !!(env.ACCESS_TEAM_DOMAIN && env.ACCESS_AUD), indexing: env.ALLOW_INDEX === "1" });
  }
  if (!env.DB) return J({ error: "no_db" }, 503);
  await ensureSchema(env);

  if (p === "setup" && m === "POST") {                  // перший імпорт каталогу зі статичного файлу
    const { force } = await request.json().catch(() => ({}));
    const has = (await env.DB.prepare("SELECT COUNT(*) n FROM products").first()).n;
    if (has && !force) return J({ error: "not_empty", products: has }, 409);
    const r = await env.ASSETS.fetch(new Request(new URL("/data/products.json", request.url)));
    const data = await r.json();
    const st = [env.DB.prepare("DELETE FROM products"), env.DB.prepare("DELETE FROM categories")];
    data.categories.forEach((c, i) => st.push(env.DB.prepare("INSERT INTO categories(id,name,icon,sort) VALUES(?,?,?,?)").bind(c.id, c.name, c.icon || "tool", i * 10)));
    data.products.forEach((x, i) => st.push(env.DB.prepare("INSERT INTO products(id,cat,name,code,price,unit,avail,image,attrs,specs,descr,hidden,sort,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,0,?,?)")
      .bind(x.id, x.cat, x.name, x.code || "", x.price ?? null, x.unit || "шт", x.avail || "in", x.image || "", JSON.stringify(x.attrs || {}), JSON.stringify(x.specs || {}), x.desc || null, i * 10, nowIso())));
    for (let i = 0; i < st.length; i += 100) await env.DB.batch(st.slice(i, i + 100));
    await bumpVersion(env);
    return J({ ok: true, categories: data.categories.length, products: data.products.length });
  }

  if (p === "products" && m === "GET") {
    const rs = await env.DB.prepare("SELECT * FROM products ORDER BY sort, rowid").all();
    return J({ products: rs.results.map(r => ({ ...rowToProduct(r), hidden: !!r.hidden, sort: r.sort, updated_at: r.updated_at })) });
  }
  if (p === "products" && m === "POST") {
    const x = await request.json();
    const err = validateProduct(x); if (err) return J({ error: err }, 422);
    const id = x.id ? clip(x.id, 40) : String(Date.now()) + rid(3).toLowerCase();
    const sort = Number.isFinite(+x.sort) ? Math.round(+x.sort) : ((await env.DB.prepare("SELECT MAX(sort) s FROM products").first()).s || 0) + 10;
    await env.DB.prepare(`INSERT INTO products(id,cat,name,code,price,unit,avail,image,attrs,specs,descr,hidden,sort,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET cat=excluded.cat,name=excluded.name,code=excluded.code,price=excluded.price,unit=excluded.unit,avail=excluded.avail,image=excluded.image,attrs=excluded.attrs,specs=excluded.specs,descr=excluded.descr,hidden=excluded.hidden,sort=excluded.sort,updated_at=excluded.updated_at`)
      .bind(id, x.cat, clip(x.name, 300), clip(x.code, 80), x.price === "" || x.price == null ? null : Number(x.price), clip(x.unit, 12) || "шт", x.avail, clip(x.image, 200),
        JSON.stringify(cleanObj(x.attrs)), JSON.stringify(cleanObj(x.specs)), clip(x.desc, 5000) || null, x.hidden ? 1 : 0, sort, nowIso()).run();
    await bumpVersion(env);
    return J({ ok: true, id });
  }
  if (p === "products/bulk" && m === "POST") {        // швидке оновлення ціни/наявності/видимості багатьох товарів
    const { changes } = await request.json();
    if (!Array.isArray(changes) || changes.length > 5000) return J({ error: "bad" }, 400);
    const st = [];
    for (const ch of changes) {
      const sets = [], vals = [];
      if ("price" in ch) { const v = ch.price === "" || ch.price == null ? null : Number(ch.price); if (v != null && !(v >= 0)) continue; sets.push("price=?"); vals.push(v); }
      if ("avail" in ch && AVAIL.includes(ch.avail)) { sets.push("avail=?"); vals.push(ch.avail); }
      if ("hidden" in ch) { sets.push("hidden=?"); vals.push(ch.hidden ? 1 : 0); }
      if (!sets.length) continue;
      sets.push("updated_at=?"); vals.push(nowIso());
      st.push(env.DB.prepare(`UPDATE products SET ${sets.join(",")} WHERE ${ch.id ? "id=?" : "code=?"}`).bind(...vals, clip(ch.id || ch.code, 80)));
    }
    for (let i = 0; i < st.length; i += 100) await env.DB.batch(st.slice(i, i + 100));
    if (st.length) await bumpVersion(env);
    return J({ ok: true, updated: st.length });
  }
  if (p === "products" && m === "DELETE") {
    await env.DB.prepare("DELETE FROM products WHERE id=?").bind(clip(url.searchParams.get("id"), 40)).run();
    await bumpVersion(env);
    return J({ ok: true });
  }

  if (p === "categories" && m === "GET") {
    const rs = await env.DB.prepare("SELECT c.*, (SELECT COUNT(*) FROM products p WHERE p.cat=c.id) AS n FROM categories c ORDER BY sort, rowid").all();
    return J({ categories: rs.results });
  }
  if (p === "categories" && m === "POST") {
    const c = await request.json();
    if (!/^[a-z0-9-]{2,30}$/.test(c.id || "") || !clip(c.name)) return J({ error: "validation" }, 422);
    await env.DB.prepare("INSERT INTO categories(id,name,icon,sort) VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name, icon=excluded.icon, sort=excluded.sort")
      .bind(c.id, clip(c.name, 80), clip(c.icon, 20) || "tool", Math.round(+c.sort || 0)).run();
    await bumpVersion(env);
    return J({ ok: true });
  }
  if (p === "categories" && m === "DELETE") {
    const id = clip(url.searchParams.get("id"), 30);
    const n = (await env.DB.prepare("SELECT COUNT(*) n FROM products WHERE cat=?").bind(id).first()).n;
    if (n) return J({ error: "not_empty", products: n }, 409);
    await env.DB.prepare("DELETE FROM categories WHERE id=?").bind(id).run();
    await bumpVersion(env);
    return J({ ok: true });
  }

  if (p === "media" && m === "POST") {
    const type = (request.headers.get("content-type") || "").split(";")[0];
    const ext = { "image/webp": "webp", "image/jpeg": "jpg", "image/png": "png" }[type];
    if (!ext) return J({ error: "type" }, 415);
    const buf = await request.arrayBuffer();
    if (buf.byteLength > 1.5 * 1024 * 1024) return J({ error: "too_large" }, 413);
    const key = hex(await sha("SHA-256", buf)).slice(0, 20) + "." + ext;
    await env.DB.prepare("INSERT OR IGNORE INTO media(key,mime,data,size,created_at) VALUES(?,?,?,?,?)").bind(key, type, buf, buf.byteLength, nowIso()).run();
    return J({ ok: true, url: "media/" + key });
  }

  if (p === "orders" && m === "GET") {
    const st = url.searchParams.get("status");
    const q = ORDER_STATUS.includes(st) ? env.DB.prepare("SELECT * FROM orders WHERE status=? ORDER BY created_at DESC LIMIT 500").bind(st) : env.DB.prepare("SELECT * FROM orders ORDER BY created_at DESC LIMIT 500");
    const rs = await q.all();
    return J({ orders: rs.results.map(r => ({ ...r, customer: safeJson(r.customer, {}), delivery: safeJson(r.delivery, {}), items: safeJson(r.items, []) })) });
  }
  if (p === "orders" && m === "POST") {
    const o = await request.json();
    const sets = [], vals = [];
    if (ORDER_STATUS.includes(o.status)) { sets.push("status=?"); vals.push(o.status); }
    if (PAY_STATUS.includes(o.pay_status)) { sets.push("pay_status=?"); vals.push(o.pay_status); }
    if ("ttn" in o) { sets.push("ttn=?"); vals.push(clip(o.ttn, 40)); }
    if ("note" in o) { sets.push("note=?"); vals.push(clip(o.note, 3000)); }
    if (!sets.length) return J({ error: "nothing" }, 400);
    sets.push("updated_at=?"); vals.push(nowIso());
    await env.DB.prepare(`UPDATE orders SET ${sets.join(",")} WHERE id=?`).bind(...vals, clip(o.id, 40)).run();
    return J({ ok: true });
  }
  if (p === "export" && m === "GET") {
    const data = await buildCatalog(env);
    const hidden = (await env.DB.prepare("SELECT * FROM products WHERE hidden=1").all()).results.map(r => ({ ...rowToProduct(r), hidden: true }));
    data.products.push(...hidden);
    return new Response(JSON.stringify(data, null, 1), { headers: { "content-type": "application/json; charset=utf-8", "content-disposition": `attachment; filename="elav-catalog-${new Date().toISOString().slice(0, 10)}.json"`, "cache-control": "no-store" } });
  }
  return J({ error: "not_found" }, 404);
}

function cleanObj(o) {
  const r = {};
  if (o && typeof o === "object") for (const [k, v] of Object.entries(o).slice(0, 40)) {
    const kk = clip(k, 60); if (!kk || v === "" || v == null) continue;
    r[kk] = typeof v === "number" ? v : (/^-?\d+(\.\d+)?$/.test(String(v).trim()) && !/^0\d/.test(String(v).trim()) ? Number(v) : clip(v, 300));
  }
  return r;
}
function validateProduct(x) {
  if (!x || typeof x !== "object") return "bad";
  if (!clip(x.name)) return "name";
  if (!clip(x.cat)) return "cat";
  if (!AVAIL.includes(x.avail)) return "avail";
  if (x.price !== "" && x.price != null && !(Number(x.price) >= 0)) return "price";
  if (x.image && !/^(assets\/img\/p\/[a-z0-9]+\.webp|media\/[a-z0-9]+\.(webp|jpg|png))$/.test(x.image)) return "image";
  return "";
}
