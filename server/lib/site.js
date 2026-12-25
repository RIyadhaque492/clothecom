'use strict';
// Storefront content that comes from the database: public settings, catalogue, redirects, and server-rendered pages
// (products added in the admin, custom pages, robots.txt, sitemap.xml). Static pages get SEO settings applied on the fly.
const fs = require('node:fs');
const path = require('node:path');
const config = require('../config');
const db = require('../db');
const { isHttps } = require('./http');
const stockSvc = require('../services/stock');

const PLACEHOLDER = 'https://YOUR-USERNAME.github.io/YOUR-REPO/';
const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const tk = (n) => '৳' + Number(n || 0).toLocaleString('en-US');

let cache = null;
const clearCache = () => { cache = null; };
async function loadCache() {
  if (cache && cache.exp > Date.now()) return cache;
  const settings = Object.fromEntries((await db.all('SELECT key, value FROM settings')).map((r) => [r.key, r.value]));
  const redirects = new Map((await db.all('SELECT from_path, to_path, code FROM redirects')).map((r) => [r.from_path, r]));
  const sizeStock = await stockSvc.allSizeStock(db);
  const products = new Map((await db.all('SELECT id,name,collection,price,sale_price,image,url,stock,active,sizes,created_at FROM products ORDER BY COALESCE(created_at,0) DESC')).map((p) => [p.url, Object.assign(p, { sizeStock: sizeStock[p.id] || null })]));
  const collections = await db.all('SELECT slug,name FROM collections WHERE active = 1 ORDER BY sort,name');
  cache = { exp: Date.now() + 3_000, settings, redirects, products, collections };
  return cache;
}
const origin = (req) => (config.baseUrl ? config.baseUrl.replace(/\/+$/, '') : `${isHttps(req) ? 'https' : 'http'}://${req.headers.host}`);

async function redirectFor(pathname) {
  const c = await loadCache();
  return c.redirects.get(pathname) || c.redirects.get(pathname.replace(/\/+$/, '')) || null;
}

/* ---------- public JSON ---------- */
async function publicSite() {
  const s = (await loadCache()).settings;
  let banners = []; try { banners = JSON.parse(s.banners_json || '[]'); } catch (_) { /* ignore */ }
  return {
    storeName: s.store_name || 'Velora', tagline: s.tagline || '', phone: s.store_phone || '', email: s.store_email || '', address: s.store_address || '',
    social: { facebook: s.social_facebook || '', instagram: s.social_instagram || '', youtube: s.social_youtube || '' },
    announce: { on: s.announce_on !== '0', text: s.announce_text || '', link: s.announce_link || '' },
    banners: Array.isArray(banners) ? banners.slice(0, 5) : [],
    pixels: { meta: s.px_meta || '', ga4: s.px_ga4 || '', gtm: s.px_gtm || '', tiktok: s.px_tiktok || '', events: (s.px_events || '').split(',').map((x) => x.trim()).filter(Boolean) },
    freeOver: Number(s.free_over) || 0, shipDhaka: Number(s.ship_dhaka) || 0, shipOther: Number(s.ship_other) || 0, bkash: s.bkash_number || '', nagad: s.nagad_number || ''
  };
}
async function publicCatalog() {
  const rows = await db.all('SELECT id,name,collection,price,sale_price,image,url,stock,active,sizes FROM products');
  const cols = await db.all('SELECT slug,name FROM collections WHERE active = 1 ORDER BY sort,name');
  const ss = await stockSvc.allSizeStock(db);
  return {
    products: rows.map((p) => ({ sizeStock: ss[p.id] || null, id: p.id, name: p.name, col: p.collection, price: p.price, sale: p.sale_price, img: p.image, url: p.url, stock: p.stock, active: !!p.active, sizes: (p.sizes || 'S M L XL XXL').split(' ') })),
    collections: cols
  };
}

/* ---------- HTML helpers ---------- */
const shellFile = () => path.join(config.publicDir, 'about.html');
function shell(req, { title, description, canonicalPath, main, noindex }) {
  const o = origin(req);
  let h = fs.readFileSync(shellFile(), 'utf8').split(PLACEHOLDER).join(o + '/');
  const t = esc(title), d = esc(description || '');
  h = h.replace(/<title>[^<]*<\/title>/, () => `<title>${t}</title>`)
    .replace(/(<meta name="description" content=")[^"]*"/, (_m, a) => a + d + '"')
    .replace(/(<meta property="og:title" content=")[^"]*"/, (_m, a) => a + t + '"').replace(/(<meta property="og:description" content=")[^"]*"/, (_m, a) => a + d + '"')
    .replace(/(<meta name="twitter:title" content=")[^"]*"/, (_m, a) => a + t + '"').replace(/(<meta name="twitter:description" content=")[^"]*"/, (_m, a) => a + d + '"')
    .replace(/(<link rel="canonical" href=")[^"]*"/, (_m, a) => a + esc(o + canonicalPath) + '"').replace(/(<meta property="og:url" content=")[^"]*"/, (_m, a) => a + esc(o + canonicalPath) + '"')
    .replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>/g, '')
    .replace('<head>', '<head>\n<base href="/">');
  if (noindex) h = h.replace(/<meta name="robots" content="[^"]*">/, '<meta name="robots" content="noindex, nofollow">');
  return h.replace(/<main id="main">[\s\S]*<\/main>/, () => `<main id="main">${main}</main>`);
}
async function finish(h) {
  const c = await loadCache();
  return decorateAnnounce(h, c.settings);
}

const IC = (d) => `<svg class="ic" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const PERKS = `<ul class="pdp-perks"><li>${IC('<rect x="1" y="3" width="15" height="13"/><polygon points="16 8 20 8 23 11 23 16 16 16 16 8"/><circle cx="5.5" cy="18.5" r="2.5"/><circle cx="18.5" cy="18.5" r="2.5"/>')} Delivery all over Bangladesh — 1–3 days in Dhaka</li><li>${IC('<rect x="1" y="4" width="22" height="16" rx="2"/><line x1="1" y1="10" x2="23" y2="10"/>')} Cash on Delivery, bKash &amp; Nagad</li><li>${IC('<polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/>')} 7-day exchange on unworn shirts</li></ul>`;
const SIZE_MODAL = `<div class="modal" id="modal-size" role="dialog" aria-label="Size guide"><div class="modal-card"><button class="icon-btn modal-x" type="button" data-close-modal aria-label="Close">${IC('<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>').replace('width="20" height="20"', 'width="22" height="22"')}</button><h3>Size guide</h3><div class="table-wrap"><table class="data"><thead><tr><th>Size</th><th>Chest (in)</th><th>Length (in)</th><th>Shoulder (in)</th><th>Sleeve (in)</th></tr></thead><tbody><tr><td>S</td><td>38</td><td>27.5</td><td>17</td><td>24</td></tr><tr><td>M</td><td>40</td><td>28.5</td><td>17.5</td><td>24.5</td></tr><tr><td>L</td><td>42</td><td>29.5</td><td>18</td><td>25</td></tr><tr><td>XL</td><td>44</td><td>30.5</td><td>18.5</td><td>25.5</td></tr><tr><td>XXL</td><td>46</td><td>31.5</td><td>19</td><td>26</td></tr></tbody></table></div><p class="muted" style="margin-top:12px">Measurements are of the garment. If you are between sizes, choose the larger one.</p></div></div>`;
const DEFAULT_CARE = 'Machine wash cold with similar colours. Do not bleach. Warm iron if needed. Dry in shade to keep the colour.';

/** The description box in the admin may hold plain text and lines like "Fabric: Cotton blend" — those become the neat Details table. */
function splitDescription(text) {
  const paras = [], specs = [];
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const m = /^([A-Za-z][A-Za-z0-9 ./&()-]{1,24}):\s*(\S.*)$/.exec(line);
    if (m) specs.push([m[1].trim(), m[2].trim()]); else paras.push(line);
  }
  return { paras, specs };
}

function productMain(p, settings, sizeStock, draft, related) {
  const price = p.sale_price && p.sale_price < p.price;
  const off = price ? Math.round(((p.price - p.sale_price) / p.price) * 100) : 0;
  const eff = price ? p.sale_price : p.price;
  const sizes = (p.sizes || 'S M L XL XXL').split(' ').filter(Boolean);
  const colors = (p.colors || '').split(',').map((x) => x.trim()).filter(Boolean);
  const imgs = [p.image, ...(p.extra_images || '').split('\n').filter(Boolean)];
  const out = p.stock <= 0;
  const thumbs = imgs.length > 1 ? imgs.map((u, i) => `<button class="thumb${i ? '' : ' on'}" type="button" data-src="${esc(u)}" aria-label="View image ${i + 1}"><img src="${esc(u)}" alt="" width="88" height="110"></button>`).join('') : '';
  const col = p.collection ? `<a href="collection-${esc(p.collection)}.html">${esc(p.collection_name || p.collection)}</a> / ` : '';
  const { paras, specs } = splitDescription(p.description);
  const descLines = String(p.description || '').split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
  const rows = [...specs];
  if (!rows.some(([k]) => /^size/i.test(k))) rows.push(['Sizes', sizes.join(', ')]);
  if (colors.length && !rows.some(([k]) => /^colou?r/i.test(k))) rows.push(['Colours', colors.join(', ')]);
  if (p.collection_name && !rows.some(([k]) => /^style/i.test(k))) rows.push(['Style', p.collection_name.replace(/ shirts?$/i, '')]);
  const stockNote = out ? '<span class="muted">Currently sold out</span>' : p.stock <= 5 ? `<span class="stock-note" style="color:#9a3b00">Only ${p.stock} left</span>` : '<span class="stock-note">In stock — ships in 24 hours</span>';
  const more = (related || []).map((r, i) => cardHtml(r, 1000 + i).replace(/data-i="[^"]*"/, `data-i="${i}"`)).join('');
  return `${draft ? '<div class="wrap"><p class="preview-note">Preview only — this product is a draft, so customers cannot see it yet.</p></div>' : ''}
<nav class="crumbs wrap" aria-label="Breadcrumb"><a href="index.html">Home</a> / ${col}<span aria-current="page">${esc(p.name)}</span></nav>
<div class="wrap" data-product="${esc(p.id)}">
  <div class="pdp">
    <div class="gallery">${thumbs ? `<div class="thumbs">${thumbs}</div>` : ''}
      <div class="main-img"><img id="mainImg" src="${esc(p.image)}" alt="${esc(p.name)}" width="800" height="1000">${price ? `<span class="tag tag-sale">-${off}%</span>` : ''}${out ? '<span class="tag tag-out">Sold out</span>' : ''}</div>
    </div>
    <div class="pdp-info">
      <h1>${esc(p.name)}</h1>
      ${p.sku ? `<div class="rating"><span>SKU ${esc(p.sku)}</span></div>` : ''}
      <p class="price">${tk(eff)} ${price ? `<s>${tk(p.price)}</s> <span class="off">Save ${tk(p.price - p.sale_price)}</span>` : ''}</p>
      ${paras.map((x) => `<p>${esc(x)}</p>`).join('')}
      <form id="buyForm" novalidate>
        ${colors.length ? `<fieldset class="opt"><legend>Colour</legend><div class="chips">${colors.map((c, i) => `<label class="chip"><input type="radio" name="color" value="${esc(c)}"${i ? '' : ' checked'}><span>${esc(c)}</span></label>`).join('')}</div></fieldset>` : ''}
        <fieldset class="opt"><legend>Size <button type="button" data-open-modal="size">Size guide</button></legend><div class="chips">${sizes.map((s) => { const gone = sizeStock && !(sizeStock[s] > 0); return `<label class="chip${gone ? ' out' : ''}"><input type="radio" name="size" value="${esc(s)}"${gone ? ' disabled' : ''}><span>${esc(s)}</span></label>`; }).join('')}</div></fieldset>
        <div class="opt"><div style="display:flex;align-items:center;gap:16px;flex-wrap:wrap"><div class="qty"><button type="button" data-qty="-1" aria-label="Decrease quantity">−</button><input id="qty" type="number" value="1" min="1" max="20" aria-label="Quantity"><button type="button" data-qty="1" aria-label="Increase quantity">+</button></div>${stockNote}</div></div>
        <p id="buyMsg" role="alert" style="color:var(--err);font-weight:500;margin:14px 0 0" hidden></p>
        <div class="buy-row"><button class="btn btn-dark" type="submit" data-mode="add"${out ? ' disabled' : ''}>Add to bag</button><button class="btn btn-accent" type="submit" data-mode="buy"${out ? ' disabled' : ''}>Order now</button></div>
      </form>
      ${PERKS}
      <div class="acc">
        <details open><summary>Description</summary><div class="acc-body">${descLines.length ? descLines.map((x) => `<p>${esc(x)}</p>`).join('') : `<table>${rows.map(([k, v]) => `<tr><td>${esc(k)}</td><td>${esc(v)}</td></tr>`).join('')}</table>`}</div></details>
        <details><summary>Care</summary><div class="acc-body">${esc(settings.care_text || DEFAULT_CARE)}</div></details>
        <details><summary>Delivery &amp; exchange</summary><div class="acc-body">${esc(settings.delivery_estimate || 'Dhaka 1–3 working days, outside Dhaka 3–5 days')}. Exchange within ${esc(settings.return_days || '7')} days of delivery — see <a class="link" href="delivery-returns.html">delivery &amp; returns</a>.</div></details>
      </div>
    </div>
  </div>

  <section class="section tight"><div class="review-grid">
    <div><h2 style="font-family:var(--serif);font-size:30px;margin-bottom:12px">Reviews</h2><p class="muted">No reviews yet for this shirt.</p></div>
    <div><div class="review"><h4>Be the first to review</h4><p>Bought this shirt? Tell us how it fits on our <a class="link" href="contact.html">contact page</a>.</p></div></div>
  </div></section>
${more ? `
  <section class="section tight"><div class="sec-head"><h2>You may also like</h2></div><div class="grid h-scroll">${more}</div></section>` : ''}
</div>
<div class="sticky-buy"><span class="price">${tk(eff)}</span><button class="btn btn-dark" type="button" data-sticky-add${out ? ' disabled' : ''}>Add to bag</button></div>
${SIZE_MODAL}`;
}

async function renderProduct(req, id, opts = {}) {
  const p = await db.one('SELECT p.*, c.name AS collection_name FROM products p LEFT JOIN collections c ON c.slug = p.collection WHERE p.id = $1', [id]);
  if (!p || (!p.active && !opts.preview)) return null;
  const sizeStock = (await stockSvc.allSizeStock(db))[p.id] || null;
  const related = await db.all('SELECT id,name,collection,price,sale_price,image,url,stock,sizes FROM products WHERE active = 1 AND id <> $1 ORDER BY (CASE WHEN collection = $2 THEN 0 ELSE 1 END), COALESCE(created_at,0) DESC LIMIT 8', [p.id, p.collection || '']);
  const s = (await loadCache()).settings;
  const fmt = s.seo_title_product || '{name} | {store}';
  const title = fmt.replace('{name}', p.name).replace('{store}', s.store_name || 'Velora');
  return finish(shell(req, { title, description: (p.description || `${p.name} — ${tk(p.sale_price || p.price)}`).slice(0, 160), canonicalPath: '/product/' + p.id, main: productMain(p, s, sizeStock, !p.active, related), noindex: !p.active }));
}

async function renderPage(req, slug) {
  const pg = await db.one("SELECT * FROM pages WHERE slug = $1 AND status = 'published'", [slug]);
  if (!pg) return null;
  const s = (await loadCache()).settings;
  const fmt = s.seo_title_page || '{title} | {store}';
  const title = pg.seo_title || fmt.replace('{title}', pg.title).replace('{store}', s.store_name || 'Velora');
  // Content is written by the signed-in admin only; <script> and inline event handlers are stripped as a safety net.
  const body = String(pg.content).replace(/<script[\s\S]*?<\/script>/gi, '').replace(/\son\w+\s*=\s*("[^"]*"|'[^']*')/gi, '');
  const main = `<nav class="crumbs wrap" aria-label="Breadcrumb"><a href="index.html">Home</a> / <span aria-current="page">${esc(pg.title)}</span></nav>
<div class="wrap narrow page-head"><h1>${esc(pg.title)}</h1></div><div class="wrap narrow prose">${body}</div>`;
  return finish(shell(req, { title, description: pg.meta_description || '', canonicalPath: '/page/' + pg.slug, main }));
}


/* ---------- storefront decoration (prices, stock, banners, announcement, pixels) ---------- */
const priceHtml = (p) => `<p class="price">${tk(p.sale_price && p.sale_price < p.price ? p.sale_price : p.price)}${p.sale_price && p.sale_price < p.price
  ? ` <s>${tk(p.price)}</s><span class="off">Save ${Math.round(((p.price - p.sale_price) / p.price) * 100)}%</span>` : ''}</p>`;
const tagsHtml = (p) => (p.sale_price && p.sale_price < p.price ? `<span class="tag tag-sale">-${Math.round(((p.price - p.sale_price) / p.price) * 100)}%</span>` : '') + (p.stock <= 0 ? '<span class="tag tag-out">Sold out</span>' : '');

function cardHtml(p, n) {
  const eff = p.sale_price && p.sale_price < p.price ? p.sale_price : p.price;
  return `<article class="card" data-col="${esc(p.collection || '')}" data-price="${eff}" data-sizes="${esc(p.sizes || 'S M L XL XXL')}" data-sale="${eff < p.price ? 1 : 0}" data-name="${esc(p.name)}" data-i="${n - 1000}" data-rev="0">
  <div class="card-img"><a href="${esc(p.url)}" tabindex="-1" aria-hidden="true"><img src="${esc(p.image)}" alt="${esc(p.name)}" width="400" height="500" loading="lazy"></a>${tagsHtml(p)}</div>
  <div class="card-body"><h3><a href="${esc(p.url)}">${esc(p.name)}</a></h3>${priceHtml(p)}</div>
</article>`;
}

function decorateCards(h, c, file) {
  h = h.replace(/<article class="card"[^>]*>[\s\S]*?<\/article>/g, (card) => {
    const m = /href="(product-[a-z0-9-]+\.html)"/.exec(card);
    const p = m && c.products.get(m[1]);
    if (!p) return card;
    if (!p.active) return '';
    const eff = p.sale_price && p.sale_price < p.price ? p.sale_price : p.price;
    return card.replace(/data-price="\d+"/, `data-price="${eff}"`).replace(/data-sale="\d"/, `data-sale="${eff < p.price ? 1 : 0}"`)
      .replace(/<span class="tag tag-sale">[^<]*<\/span>/, '').replace(/<span class="tag tag-out">[^<]*<\/span>/, '')
      .replace(/loading="lazy"><\/a>/, () => `loading="lazy"></a>${tagsHtml(p)}`).replace(/<p class="price">[\s\S]*?<\/p>/, () => priceHtml(p));
  });
  if (path.basename(file) === 'index.html' && path.dirname(file) === config.publicDir) {
    const fresh = [...c.products.values()].filter((p) => p.active && p.url.startsWith('product/')).slice(0, 8);
    const open = '<div class="grid h-scroll">', at = h.indexOf(open);
    if (fresh.length && at > -1) h = h.slice(0, at + open.length) + fresh.map(cardHtml).join('') + h.slice(at + open.length);
    const allOpen = '<div class="grid shirt-grid" id="homeGrid">', at2 = h.indexOf(allOpen);
    const every = [...c.products.values()].filter((p) => p.active && p.url.startsWith('product/')).slice(0, 80);
    if (every.length && at2 > -1) h = h.slice(0, at2 + allOpen.length) + every.map(cardHtml).join('') + h.slice(at2 + allOpen.length);
  }
  const base = path.basename(file), colMatch = /^collection-([a-z0-9-]+)\.html$/.exec(base);
  if (base === 'shop.html' || colMatch) {
    const extra = [...c.products.values()].filter((p) => p.active && p.url.startsWith('product/') && (base === 'shop.html' || p.collection === colMatch[1]));
    const g = h.indexOf('id="shopGrid"');
    if (extra.length && g > -1) {
      const end = h.indexOf('</article></div>', g);
      if (end > -1) h = h.slice(0, end + '</article>'.length) + extra.map(cardHtml).join('') + h.slice(end + '</article>'.length);
    }
  }
  return h;
}

/** Static product page: live price/stock. Returns null when the product has been switched to draft. */
function decoratePdp(h, c, file) {
  const base = path.basename(file), p = c.products.get(base);
  if (!p || !/class="pdp"/.test(h)) return h;
  if (!p.active) return null;
  h = h.replace(/(<div class="pdp-info">[\s\S]*?)<p class="price">[\s\S]*?<\/p>/, (m, a) => a + priceHtml(p));
  h = h.replace(/(<div class="main-img">[\s\S]*?)<span class="tag tag-sale">[^<]*<\/span>/, '$1').replace(/(<div class="main-img"><img[^>]*>)/, (m) => m + tagsHtml(p));
  if (p.stock <= 0) h = h.replace(/<button class="btn btn-dark" type="submit" data-mode="add"/, '<button class="btn btn-dark" type="submit" data-mode="add" disabled').replace(/<button class="btn btn-accent" type="submit" data-mode="buy"/, '<button class="btn btn-accent" type="submit" data-mode="buy" disabled');
  return h;
}

function decorateHero(h, c) {
  let banners = []; try { banners = JSON.parse(c.settings.banners_json || '[]'); } catch (_) { return h; }
  if (!Array.isArray(banners) || !banners.length) return h;
  return h.replace(/<a class="bn bn-(\d)"([^>]*)>([\s\S]*?)<\/a>/g, (blk, n) => {
    const b = banners[Number(n) - 1];
    if (!b || typeof b !== 'object') return blk;
    if (b.on === false && n !== '1') return '';
    if (b.eyebrow) blk = blk.replace(/(<small class="bn-eyebrow">)[^<]*/, (m, a) => a + esc(b.eyebrow));
    if (b.headline) blk = blk.replace(/(<h2>)[^<]*/, (m, a) => a + esc(b.headline));
    if (b.image && /^(\/media\/[0-9a-f]{18}\.(jpg|png|webp)|assets\/img\/[a-z0-9_./-]+)$/i.test(b.image)) blk = blk.replace(/(<img class="bn-m" src=")[^"]*"/, (m, a) => a + esc(b.image) + '"');
    if (b.imageWide && /^(\/media\/[0-9a-f]{18}\.(jpg|png|webp)|assets\/img\/[a-z0-9_./-]+)$/i.test(b.imageWide)) blk = blk.replace(/^<a class="bn bn-(\d)"/, (m, d) => `<a class="bn bn-${d} has-wide"`).replace(/(<img[^>]*class="bn-m"[^>]*>|<img[^>]*>)/, (m) => m + `<img class="bn-d" src="${esc(b.imageWide)}" alt="">`);
    if (b.link && /^(https?:\/\/|\/|[a-z0-9_./?=&#-]+$)/i.test(b.link) && !/^\s*(javascript|data):/i.test(b.link)) blk = blk.replace(/^<a class="bn bn-(\d)( has-wide)?" href="[^"]*"/, (m, d, w) => `<a class="bn bn-${d}${w || ''}" href="${esc(b.link)}"`);
    return blk;
  });
}

function decorateAnnounce(h, s) {
  if (s.announce_on === '0') return h.replace(/<div class="announce">[\s\S]*?<\/div>/, '');
  if (!s.announce_text) return h;
  const link = s.announce_link && !/^\s*(javascript|data):/i.test(s.announce_link) ? s.announce_link : '';
  return h.replace(/<div class="announce">[\s\S]*?<\/div>/, () => `<div class="announce">${link ? `<a href="${esc(link)}">${esc(s.announce_text)}</a>` : esc(s.announce_text)}</div>`);
}

/** Static page with the saved SEO settings and the real site address applied. */
async function renderStatic(req, file) {
  let h = fs.readFileSync(file, 'utf8');
  if (h.includes(PLACEHOLDER)) h = h.split(PLACEHOLDER).join(origin(req) + '/');
  const c = await loadCache(), s = c.settings;
  h = decorateCards(h, c, file);
  h = decoratePdp(h, c, file);
  if (h === null) return null;
  h = decorateAnnounce(h, s);
  h = decorateHero(h, c);
  const isHome = path.basename(file) === 'index.html' && path.dirname(file) === config.publicDir;
  if (isHome) {
    if (s.seo_home_title) h = h.replace(/<title>[^<]*<\/title>/, () => `<title>${esc(s.seo_home_title)}</title>`).replace(/(<meta property="og:title" content=")[^"]*"/, (_m, a) => a + esc(s.seo_home_title) + '"');
    if (s.seo_home_desc) h = h.replace(/(<meta name="description" content=")[^"]*"/, (_m, a) => a + esc(s.seo_home_desc) + '"').replace(/(<meta property="og:description" content=")[^"]*"/, (_m, a) => a + esc(s.seo_home_desc) + '"');
  }
  if (s.og_image) h = h.replace(/(<meta (?:property="og:image"|name="twitter:image") content=")[^"]*"/g, (_m, a) => a + esc(s.og_image) + '"');
  const extra = [];
  if (s.verify_google) extra.push(`<meta name="google-site-verification" content="${esc(s.verify_google)}">`);
  if (s.verify_bing) extra.push(`<meta name="msvalidate.01" content="${esc(s.verify_bing)}">`);
  if (s.verify_fb) extra.push(`<meta name="facebook-domain-verification" content="${esc(s.verify_fb)}">`);
  if (s.fb_page) extra.push(`<meta property="article:publisher" content="${esc(s.fb_page)}">`);
  if (s.tw_handle) extra.push(`<meta name="twitter:site" content="${esc(s.tw_handle)}">`);
  if (s.seo_noindex === '1') h = h.replace(/<meta name="robots" content="[^"]*">/, '<meta name="robots" content="noindex, nofollow">');
  if (extra.length) h = h.replace('</head>', extra.join('\n') + '\n</head>');
  return h;
}

async function robotsTxt(req) {
  const s = (await loadCache()).settings;
  const base = s.robots_txt && s.robots_txt.trim() ? s.robots_txt.trim() : 'User-agent: *\nDisallow: /admin/\nDisallow: /api/\nDisallow: /cart.html\nDisallow: /checkout.html';
  return (s.seo_noindex === '1' ? 'User-agent: *\nDisallow: /\n' : base + '\n') + `\nSitemap: ${origin(req)}/sitemap.xml\n`;
}
async function sitemapXml(req) {
  const o = origin(req), urls = [];
  for (const f of fs.readdirSync(config.publicDir)) {
    if (!f.endsWith('.html') || ['404.html', 'cart.html', 'checkout.html', 'order-success.html'].includes(f)) continue;
    urls.push(f === 'index.html' ? '/' : '/' + f);
  }
  for (const p of await db.all('SELECT id FROM products WHERE active = 1 AND url LIKE $1', ['product/%'])) urls.push('/product/' + p.id);
  for (const p of await db.all("SELECT slug FROM pages WHERE status = 'published'")) urls.push('/page/' + p.slug);
  return '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    urls.map((u) => `<url><loc>${esc(o + u)}</loc></url>`).join('\n') + '\n</urlset>\n';
}

/** tracking.js with the pixel IDs saved in the admin. */
async function trackingJs() {
  const s = (await loadCache()).settings;
  const ok = (re, v) => (v && re.test(v) ? v : '');
  const events = new Set((s.px_events || '').split(',').map((x) => x.trim()));
  const cfg = {
    fbPixelIds: (s.px_meta || '').split(/[\s,]+/).filter((x) => /^\d{5,20}$/.test(x)).slice(0, 3),
    ga4: ok(/^G-[A-Z0-9]{4,14}$/, s.px_ga4), gtm: ok(/^GTM-[A-Z0-9]{4,10}$/, s.px_gtm), tiktok: ok(/^[A-Z0-9]{8,30}$/, s.px_tiktok), currency: 'BDT',
    events: Object.fromEntries(['ViewContent', 'AddToCart', 'InitiateCheckout', 'Purchase', 'Search'].map((e) => [e, events.has(e)]))
  };
  const src = fs.readFileSync(path.join(config.publicDir, 'assets', 'js', 'tracking.js'), 'utf8');
  return src.replace(/window\.VELORA_TRACKING = \{[\s\S]*?\n\};/, () => 'window.VELORA_TRACKING = ' + JSON.stringify(cfg) + ';');
}
/** products-data.js built from the database so new/edited shirts work in search, bag and checkout. */
async function productsJs() {
  const c = await loadCache(), s = c.settings;
  const cat = db.catalog;
  const data = Object.assign({}, cat, {
    freeOver: Number(s.free_over) || 0, shipDhaka: Number(s.ship_dhaka) || 0, shipOut: Number(s.ship_other) || 0,
    products: [...c.products.values()].filter((p) => p.active).map((p) => ({ id: p.id, name: p.name, col: p.collection, price: p.price, sale: p.sale_price || null, img: p.image, url: p.url, stock: p.stock, sizeStock: p.sizeStock || null }))
  });
  return '/* Product list, served live from the database. */\nwindow.VELORA = ' + JSON.stringify(data) + ';\n';
}

module.exports = { trackingJs, productsJs, clearCache, redirectFor, publicSite, publicCatalog, renderProduct, renderPage, renderStatic, robotsTxt, sitemapXml };
