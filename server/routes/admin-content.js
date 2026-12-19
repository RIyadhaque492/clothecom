'use strict';
// Admin API for the catalogue and site content: products, customers, settings, collections, banners, pages, SEO, pixels, couriers.
const db = require('../db');
const crypto = require('node:crypto');
const { Router, bad, HttpError, readJson, readBody, sendJson } = require('../lib/http');
const stockSvc = require('../services/stock');
const { str, int } = require('../lib/validate');
const auth = require('../lib/auth');

const r = new Router();
const guard = (fn) => async (ctx) => { ctx.admin = await auth.requireAdmin(ctx.req); return fn(ctx); };
const opt = (v, max, field) => str(v == null ? '' : String(v), { field, max, required: false });
const slugify = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 70);
const SIZES = ['S', 'M', 'L', 'XL', 'XXL'];
const esc = (s) => s.replace(/[\\%_]/g, (c) => '\\' + c);
/** Image/link values must be http(s) or a site-relative path - never javascript: or data: URLs. */
function link(v, field, max = 500) {
  const s = opt(v, max, field);
  if (s && !/^(https?:\/\/|\/|[a-z0-9_./-]+$)/i.test(s)) throw bad(`${field} must be a web address (https://...) or a site path.`);
  if (/^\s*(javascript|data|vbscript):/i.test(s)) throw bad(`${field} is not a valid address.`);
  return s;
}

/* ================================================================ products */
function readProduct(b, existing) {
  const name = str(b.name, { field: 'Name', max: 120 });
  const price = int(b.price, { min: 1, max: 1000000, field: 'Price' });
  const sale = b.salePrice === '' || b.salePrice == null ? null : int(b.salePrice, { min: 1, max: 1000000, field: 'Sale price' });
  if (sale != null && sale >= price) throw bad('Sale price must be lower than the regular price.');
  const sizes = (Array.isArray(b.sizes) ? b.sizes : String(b.sizes || '').split(/[ ,]+/)).filter((x) => SIZES.includes(x));
  if (!sizes.length) throw bad('Choose at least one size.');
  // stock per size (the shop then tracks every size on its own); a plain total is still accepted
  let sizeStock = null, stock;
  if (b.sizeStock && typeof b.sizeStock === 'object') {
    sizeStock = {};
    for (const sz of SIZES.filter((x) => sizes.includes(x))) sizeStock[sz] = int(b.sizeStock[sz] ?? 0, { min: 0, max: 100000, field: 'Stock for size ' + sz });
    stock = Object.values(sizeStock).reduce((a, n) => a + n, 0);
  } else stock = int(b.stock ?? 0, { min: 0, max: 100000, field: 'Stock' });
  const image = link(b.image, 'Image', 500) || (existing && existing.image) || 'assets/img/placeholder.svg';
  return {
    name, price, sale, stock, sizeStock, image, sizes: SIZES.filter((x) => sizes.includes(x)).join(' '),
    collection: opt(b.collection, 40, 'Collection') || null, description: opt(b.description, 4000, 'Description'),
    colors: opt(b.colors, 300, 'Colours'), sku: opt(b.sku, 40, 'SKU'), active: b.active === false || b.active === 0 ? 0 : 1,
    extra: String(b.extraImages || '').split(/\r?\n/).map((x) => x.trim()).filter(Boolean).slice(0, 8).map((x) => link(x, 'Extra image')).join('\n')
  };
}

/* Photos picked from the phone / computer gallery. The browser shrinks them first; we check type + signature and keep them in the database. */
r.post('/api/admin/upload', guard(async ({ req, res }) => {
  if (!/^application\/json/i.test(String(req.headers['content-type'] || ''))) throw new HttpError(415, 'Content-Type must be application/json');
  let b; try { b = JSON.parse(await readBody(req, 1_600_000)); } catch (e) { if (e instanceof HttpError) throw e; throw bad('Invalid upload'); }
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(b && b.dataUrl || ''));
  if (!m) throw bad('Please choose a JPG, PNG or WebP photo.');
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length < 100 || buf.length > 1_100_000) throw bad('That photo is too large. Please choose a smaller one.');
  const okSig = (m[1] === 'image/jpeg' && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) ||
    (m[1] === 'image/png' && buf.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]))) ||
    (m[1] === 'image/webp' && buf.subarray(0, 4).toString() === 'RIFF' && buf.subarray(8, 12).toString() === 'WEBP');
  if (!okSig) throw bad('That file is not a valid photo.');
  const id = crypto.randomBytes(9).toString('hex');
  await db.run('INSERT INTO images (id,mime,data,bytes,created_at) VALUES ($1,$2,$3,$4,$5)', [id, m[1], m[2], buf.length, db.now()]);
  sendJson(res, 201, { ok: true, url: '/media/' + id + (m[1] === 'image/png' ? '.png' : m[1] === 'image/webp' ? '.webp' : '.jpg') });
}));

r.get('/api/admin/products', guard(async ({ res, query }) => {
  const q = (query.get('q') || '').trim().slice(0, 60), args = [], w = [];
  if (q) { args.push('%' + esc(q) + '%'); w.push(`(name ${db.like} $1 ESCAPE '\\' OR id ${db.like} $1 ESCAPE '\\' OR COALESCE(sku,'') ${db.like} $1 ESCAPE '\\')`); }
  const col = query.get('col'); if (col) { args.push(col); w.push(`collection = $${args.length}`); }
  const st = query.get('status'); if (st === 'active') w.push('active = 1'); else if (st === 'draft') w.push('active = 0'); else if (st === 'low') w.push('stock <= 10 AND active = 1');
  const rows = await db.all(`SELECT * FROM products ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY COALESCE(created_at,0) DESC, name`, args);
  const ss = await stockSvc.allSizeStock(db);
  for (const x of rows) x.sizeStock = ss[x.id] || null;
  sendJson(res, 200, { rows, collections: await db.all('SELECT slug,name FROM collections ORDER BY sort,name') });
}));
r.get('/api/admin/products/:id', guard(async ({ res, params }) => {
  const p = await db.one('SELECT * FROM products WHERE id = $1', [params.id]);
  if (!p) throw new HttpError(404, 'Product not found');
  p.sizeStock = (await stockSvc.allSizeStock(db))[p.id] || null;
  sendJson(res, 200, { product: p, collections: await db.all('SELECT slug,name FROM collections ORDER BY sort,name') });
}));
r.post('/api/admin/products', guard(async ({ req, res }) => {
  const b = await readJson(req), p = readProduct(b);
  let id = slugify(b.id || p.name) || 'product';
  if (await db.one('SELECT 1 AS x FROM products WHERE id = $1', [id])) id += '-' + Math.random().toString(36).slice(2, 6);
  await db.tx(async (t) => {
    await t.run(`INSERT INTO products (id,name,collection,price,sale_price,image,url,stock,active,description,sizes,colors,extra_images,sku,created_at)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
      [id, p.name, p.collection, p.price, p.sale, p.image, 'product/' + id, p.stock, p.active, p.description, p.sizes, p.colors, p.extra, p.sku, db.now()]);
    if (p.sizeStock) await stockSvc.setSizes(t, id, p.sizeStock);
  });
  sendJson(res, 201, { ok: true, id });
}));
r.put('/api/admin/products/:id', guard(async ({ req, res, params }) => {
  const old = await db.one('SELECT * FROM products WHERE id = $1', [params.id]);
  if (!old) throw new HttpError(404, 'Product not found');
  const p = readProduct(await readJson(req), old);
  await db.tx(async (t) => {
    await t.run(`UPDATE products SET name=$1,collection=$2,price=$3,sale_price=$4,image=$5,stock=$6,active=$7,description=$8,sizes=$9,colors=$10,extra_images=$11,sku=$12 WHERE id=$13`,
      [p.name, p.collection, p.price, p.sale, p.image, p.stock, p.active, p.description, p.sizes, p.colors, p.extra, p.sku, params.id]);
    if (p.sizeStock) await stockSvc.setSizes(t, params.id, p.sizeStock);
  });
  sendJson(res, 200, { ok: true });
}));
r.patch('/api/admin/products/:id', guard(async ({ req, res, params }) => {
  const b = await readJson(req);
  if (b.active !== undefined) await db.run('UPDATE products SET active = $1 WHERE id = $2', [b.active ? 1 : 0, params.id]);
  if (b.sizeStock && typeof b.sizeStock === 'object') {
    const p = await db.one('SELECT sizes FROM products WHERE id = $1', [params.id]);
    if (!p) throw new HttpError(404, 'Product not found');
    const map = {};
    for (const sz of SIZES.filter((x) => String(p.sizes || '').split(' ').includes(x))) map[sz] = int(b.sizeStock[sz] ?? 0, { min: 0, max: 100000, field: 'Stock for size ' + sz });
    await db.tx((t) => stockSvc.setSizes(t, params.id, map));
  } else if (b.stock !== undefined) await db.run('UPDATE products SET stock = $1 WHERE id = $2', [int(b.stock, { min: 0, max: 100000, field: 'Stock' }), params.id]);
  sendJson(res, 200, { ok: true });
}));
r.delete('/api/admin/products/:id', guard(async ({ res, params }) => {
  if (await db.one('SELECT 1 AS x FROM order_items WHERE product_id = $1', [params.id])) throw bad('This shirt is in past orders, so it cannot be deleted. Set it to Draft to hide it instead.');
  await db.tx(async (t) => { await t.run('DELETE FROM cart_items WHERE product_id = $1', [params.id]); await t.run('DELETE FROM product_sizes WHERE product_id = $1', [params.id]); await t.run('DELETE FROM products WHERE id = $1', [params.id]); });
  sendJson(res, 200, { ok: true });
}));

/* ================================================================ customers (derived from orders) */
r.get('/api/admin/customers', guard(async ({ res, query }) => {
  const q = (query.get('q') || '').trim().slice(0, 60), args = [];
  let where = '';
  if (q) { args.push('%' + esc(q) + '%'); where = `WHERE (customer_name ${db.like} $1 ESCAPE '\\' OR phone ${db.like} $1 ESCAPE '\\' OR COALESCE(email,'') ${db.like} $1 ESCAPE '\\')`; }
  const rows = await db.all(`SELECT phone, MAX(customer_name) AS name, MAX(email) AS email, MAX(district) AS district, COUNT(*) AS orders,
      SUM(CASE WHEN status IN ('Cancelled','Returned') THEN 0 ELSE total END) AS spent, MAX(created_at) AS last_order
    FROM orders ${where} GROUP BY phone ORDER BY MAX(created_at) DESC LIMIT 500`, args);
  sendJson(res, 200, { rows });
}));

/* ================================================================ settings groups */
const TEXT = (max) => (v, f) => opt(v, max, f);
const NUM = (v, f) => int(v === '' || v == null ? 0 : v, { min: 0, max: 1000000, field: f });
const URL_ = (v, f) => link(v, f);
const BOOL = (v) => (v === true || v === '1' || v === 1 ? '1' : '0');
const GROUPS = {
  store: {
    store_name: TEXT(80), tagline: TEXT(160), store_phone: TEXT(30), store_email: TEXT(120), store_address: TEXT(300), logo_url: URL_, favicon_url: URL_,
    social_facebook: URL_, social_instagram: URL_, social_youtube: URL_, ship_dhaka: NUM, ship_other: NUM, free_over: NUM,
    delivery_estimate: TEXT(200), return_days: NUM, bkash_number: TEXT(20), nagad_number: TEXT(20)
  },
  seo: {
    seo_home_title: TEXT(120), seo_home_desc: TEXT(320), seo_title_product: TEXT(120), seo_title_collection: TEXT(120), seo_title_page: TEXT(120), seo_sep: TEXT(3),
    seo_noindex: BOOL, og_title: TEXT(120), og_desc: TEXT(300), og_image: URL_, fb_page: URL_, tw_handle: TEXT(40), tw_card: TEXT(30),
    biz_name: TEXT(100), biz_logo: URL_, biz_phone: TEXT(30), biz_address: TEXT(300), verify_google: TEXT(120), verify_bing: TEXT(120), verify_fb: TEXT(120), robots_txt: TEXT(3000)
  },
  pixels: { px_meta: TEXT(30), px_ga4: TEXT(30), px_gtm: TEXT(30), px_tiktok: TEXT(40), px_events: TEXT(200) },
  banners: { announce_on: BOOL, announce_text: TEXT(200), announce_link: URL_, banners_json: TEXT(6000) },
  courier: { courier_pickup_name: TEXT(80), courier_pickup_phone: TEXT(30), courier_pickup_address: TEXT(300), courier_rule_dhaka: TEXT(40), courier_rule_other: TEXT(40) }
};
const ID_RULES = { px_meta: /^\d{5,20}(\s*,\s*\d{5,20}){0,2}$/, px_ga4: /^G-[A-Z0-9]{4,14}$/, px_gtm: /^GTM-[A-Z0-9]{4,10}$/, px_tiktok: /^[A-Z0-9]{8,30}$/ };

async function readGroup(name) {
  const out = {}; const rows = await db.all('SELECT key, value FROM settings');
  const m = new Map(rows.map((x) => [x.key, x.value]));
  for (const k of Object.keys(GROUPS[name])) out[k] = m.get(k) ?? '';
  return out;
}
async function writeGroup(name, body) {
  const g = GROUPS[name], clean = {};
  for (const [k, fn] of Object.entries(g)) {
    if (body[k] === undefined) continue;
    let v = fn(body[k], k.replace(/_/g, ' '));
    if (ID_RULES[k] && v && !ID_RULES[k].test(v)) throw bad(`That ${k.replace('px_', '').toUpperCase()} ID doesn't look right. Check it and try again.`);
    if (k === 'banners_json') { try { const a = JSON.parse(v || '[]'); if (!Array.isArray(a)) throw 0; } catch (_) { throw bad('Banner data is invalid.'); } }
    clean[k] = String(v);
  }
  require('../lib/site').clearCache();
  await db.tx(async (t) => { for (const [k, v] of Object.entries(clean)) await t.run('INSERT INTO settings (key,value) VALUES ($1,$2) ON CONFLICT (key) DO UPDATE SET value = excluded.value', [k, v]); });
}
for (const name of Object.keys(GROUPS)) {
  r.get('/api/admin/settings/' + name, guard(async ({ res }) => sendJson(res, 200, await readGroup(name))));
  r.put('/api/admin/settings/' + name, guard(async ({ req, res }) => { await writeGroup(name, await readBodyObj(req)); sendJson(res, 200, { ok: true }); }));
}
async function readBodyObj(req) { const b = await readJson(req); if (!b || typeof b !== 'object' || Array.isArray(b)) throw bad('Invalid request'); return b; }

/* ---------- admin password ---------- */
r.post('/api/admin/password', guard(async ({ req, res, admin }) => {
  const b = await readBodyObj(req);
  const cur = String(b.current || ''), next = String(b.next || '');
  if (next.length < 8) throw bad('New password must be at least 8 characters.');
  if (!(await auth.checkPassword(admin.email, cur))) throw bad('Current password is wrong.');
  await auth.upsertAdmin(admin.email, next);
  sendJson(res, 200, { ok: true });
}));

/* ================================================================ collections */
r.get('/api/admin/collections', guard(async ({ res }) => sendJson(res, 200, {
  rows: await db.all('SELECT c.*, (SELECT COUNT(*) FROM products p WHERE p.collection = c.slug) AS products FROM collections c ORDER BY sort, name')
})));
r.post('/api/admin/collections', guard(async ({ req, res }) => {
  const b = await readBodyObj(req), name = str(b.name, { field: 'Name', max: 80 }), slug = slugify(b.slug || name);
  if (!slug) throw bad('Enter a name.');
  try { await db.run('INSERT INTO collections (slug,name,description,seo_title,meta_description,sort) VALUES ($1,$2,$3,$4,$5,$6)',
    [slug, name, opt(b.description, 500, 'Description'), opt(b.seoTitle, 120, 'SEO title'), opt(b.metaDescription, 320, 'Meta description'), 99]); }
  catch (e) { if (db.isUnique(e)) throw bad('A collection with that name already exists.'); throw e; }
  sendJson(res, 201, { ok: true, slug });
}));
r.put('/api/admin/collections/:slug', guard(async ({ req, res, params }) => {
  const b = await readBodyObj(req);
  await db.run('UPDATE collections SET name=$1, description=$2, seo_title=$3, meta_description=$4, active=$5 WHERE slug=$6',
    [str(b.name, { field: 'Name', max: 80 }), opt(b.description, 500, 'Description'), opt(b.seoTitle, 120, 'SEO title'), opt(b.metaDescription, 320, 'Meta description'), b.active === false ? 0 : 1, params.slug]);
  sendJson(res, 200, { ok: true });
}));
r.delete('/api/admin/collections/:slug', guard(async ({ res, params }) => {
  if ((await db.one('SELECT COUNT(*) AS n FROM products WHERE collection = $1', [params.slug])).n > 0) throw bad('Move or remove the shirts in this collection first.');
  await db.run('DELETE FROM collections WHERE slug = $1', [params.slug]);
  sendJson(res, 200, { ok: true });
}));

/* ================================================================ pages */
r.get('/api/admin/pages', guard(async ({ res }) => sendJson(res, 200, { rows: await db.all('SELECT slug,title,status,updated_at FROM pages ORDER BY updated_at DESC') })));
r.get('/api/admin/pages/:slug', guard(async ({ res, params }) => {
  const p = await db.one('SELECT * FROM pages WHERE slug = $1', [params.slug]);
  if (!p) throw new HttpError(404, 'Page not found');
  sendJson(res, 200, { page: p });
}));
const RESERVED = new Set(['admin', 'api', 'assets', 'product', 'page', 'pay', 'shop', 'cart', 'checkout']);
r.put('/api/admin/pages/:slug', guard(async ({ req, res, params }) => {
  const b = await readBodyObj(req), slug = slugify(params.slug);
  if (!slug || RESERVED.has(slug)) throw bad('Choose a different address for this page.');
  const title = str(b.title, { field: 'Title', max: 150 });
  const content = opt(b.content, 60000, 'Content');
  const status = b.status === 'published' ? 'published' : 'draft';
  const newSlug = slugify(b.slug || slug);
  if (!newSlug || RESERVED.has(newSlug)) throw bad('Choose a different address for this page.');
  await db.tx(async (t) => {
    const exists = await t.one('SELECT 1 AS x FROM pages WHERE slug = $1', [slug]);
    if (newSlug !== slug && await t.one('SELECT 1 AS x FROM pages WHERE slug = $1', [newSlug])) throw bad('Another page already uses that address.');
    if (exists) await t.run('UPDATE pages SET slug=$1,title=$2,content=$3,seo_title=$4,meta_description=$5,focus_keyword=$6,status=$7,updated_at=$8 WHERE slug=$9',
      [newSlug, title, content, opt(b.seoTitle, 120, 'SEO title'), opt(b.metaDescription, 320, 'Meta description'), opt(b.focusKeyword, 80, 'Focus keyword'), status, db.now(), slug]);
    else await t.run('INSERT INTO pages (slug,title,content,seo_title,meta_description,focus_keyword,status,updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)',
      [newSlug, title, content, opt(b.seoTitle, 120, 'SEO title'), opt(b.metaDescription, 320, 'Meta description'), opt(b.focusKeyword, 80, 'Focus keyword'), status, db.now()]);
  });
  sendJson(res, 200, { ok: true, slug: newSlug });
}));
r.delete('/api/admin/pages/:slug', guard(async ({ res, params }) => { await db.run('DELETE FROM pages WHERE slug = $1', [params.slug]); sendJson(res, 200, { ok: true }); }));

/* ================================================================ redirects */
r.get('/api/admin/redirects', guard(async ({ res }) => sendJson(res, 200, { rows: await db.all('SELECT * FROM redirects ORDER BY id DESC') })));
r.post('/api/admin/redirects', guard(async ({ req, res }) => {
  const b = await readBodyObj(req);
  const from = str(b.from, { field: 'From', max: 300 }), to = str(b.to, { field: 'To', max: 500 });
  if (!from.startsWith('/')) throw bad('"From" must start with /, for example /old-page.');
  if (!/^(\/|https?:\/\/)/i.test(to)) throw bad('"To" must start with / or https://');
  if (from === to) throw bad('From and To are the same.');
  if (from.startsWith('/admin') || from.startsWith('/api')) throw bad('That address cannot be redirected.');
  try { await db.run('INSERT INTO redirects (from_path,to_path,code) VALUES ($1,$2,$3)', [from, to, b.code === 302 || b.code === '302' ? 302 : 301]); }
  catch (e) { if (db.isUnique(e)) throw bad('A redirect from that address already exists.'); throw e; }
  require('../lib/site').clearCache();
  sendJson(res, 201, { ok: true });
}));
r.delete('/api/admin/redirects/:id', guard(async ({ res, params }) => {
  await db.run('DELETE FROM redirects WHERE id = $1', [Number(params.id) || 0]); require('../lib/site').clearCache(); sendJson(res, 200, { ok: true });
}));

/* ================================================================ couriers */
const SECRET_FIELDS = ['client_id', 'client_secret', 'username', 'password', 'api_key', 'secret_key', 'access_token', 'merchant_key', 'api_secret', 'user_id'];
r.get('/api/admin/couriers', guard(async ({ res }) => {
  const rows = await db.all('SELECT * FROM couriers ORDER BY is_default DESC, name');
  const creds = {};
  for (const c of rows) {
    let o = {}; try { o = JSON.parse(await db.getSetting('courier_creds_' + c.code, '{}')); } catch (_) { /* ignore */ }
    creds[c.code] = Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v ? '••••' + String(v).slice(-3) : '']));
  }
  const bookings = await db.all(`SELECT s.consignment_id, s.courier_code, s.cod_amount, s.created_at, s.sub_status, o.order_no, o.status
    FROM shipments s JOIN orders o ON o.id = s.order_id ORDER BY s.created_at DESC LIMIT 15`);
  sendJson(res, 200, { rows, creds, bookings, settings: await readGroup('courier') });
}));
r.put('/api/admin/couriers/:code', guard(async ({ req, res, params }) => {
  const b = await readBodyObj(req);
  const c = await db.one('SELECT * FROM couriers WHERE code = $1', [params.code]);
  if (!c) throw new HttpError(404, 'Courier not found');
  const trackingUrl = opt(b.trackingUrl, 300, 'Tracking link');
  if (trackingUrl && !/^https:\/\/[^\s]+$/i.test(trackingUrl)) throw bad('Tracking link must start with https://  (use {id} where the consignment number goes).');
  await db.tx(async (t) => {
    await t.run('UPDATE couriers SET tracking_url = $1, active = $2 WHERE code = $3', [trackingUrl || null, b.active === false ? 0 : 1, params.code]);
    if (b.makeDefault) { await t.run('UPDATE couriers SET is_default = 0'); await t.run('UPDATE couriers SET is_default = 1, active = 1 WHERE code = $1', [params.code]); }
    if (b.creds && typeof b.creds === 'object') {
      const row = await t.one('SELECT value FROM settings WHERE key = $1', ['courier_creds_' + params.code]);
      let cur = {}; try { cur = JSON.parse(row ? row.value : '{}'); } catch (_) { /* ignore */ }
      for (const k of SECRET_FIELDS) { const v = b.creds[k]; if (typeof v === 'string' && v.trim() && !v.startsWith('••••')) cur[k] = v.trim().slice(0, 300); }
      await t.run('INSERT INTO settings (key,value) VALUES ($1,$2) ON CONFLICT (key) DO UPDATE SET value = excluded.value', ['courier_creds_' + params.code, JSON.stringify(cur)]);
    }
  });
  sendJson(res, 200, { ok: true });
}));
r.post('/api/admin/couriers', guard(async ({ req, res }) => {
  const b = await readBodyObj(req), name = str(b.name, { field: 'Name', max: 60 }), code = slugify(name);
  if (!code) throw bad('Enter a courier name.');
  try { await db.run('INSERT INTO couriers (code,name,tracking_url) VALUES ($1,$2,$3)', [code, name, null]); }
  catch (e) { if (db.isUnique(e)) throw bad('That courier already exists.'); throw e; }
  sendJson(res, 201, { ok: true });
}));

module.exports = r;
module.exports.GROUPS = GROUPS;
