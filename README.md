# Velora — storefront + backend

Static storefront (`public/`) served by a small Node server (`server/`).
Database: **PostgreSQL / Neon** (set `DATABASE_URL`) or a local **SQLite** file (default, no setup).

## Use Neon (PostgreSQL)
1. Create a project at neon.tech. In the dashboard click **Connect**, tick **Connection pooling**, and copy the connection string.
2. `npm install` (installs the `pg` driver).
3. Put the string in `.env` as `DATABASE_URL=...` (see `.env.example`), or set it as an environment variable on your host.
4. `npm start`. On first start the app creates all tables, the product catalogue, couriers, sample coupons and the admin account in Neon by itself.
   Prefer to do it by hand? Paste `db/schema.postgres.sql` into Neon's **SQL Editor** and run it (safe to run again).

Without `DATABASE_URL` it uses SQLite (`data/velora.db`), which needs a host with a persistent disk.

## Run
```
npm install                     # only needed for Neon/PostgreSQL
npm start                       # http://localhost:3000
npm run dev                     # same, with the fake card page enabled for testing
npm test                        # 10 end-to-end API tests (SQLite)
npm run test:pg                 # same tests against a real PostgreSQL (set TEST_DATABASE_URL)
npm run db:schema               # regenerate db/schema.postgres.sql
npm run admin:set -- you@x.com 'a-long-password'
```
First start creates the admin (email/password from `ADMIN_EMAIL` / `ADMIN_PASSWORD`, or a random password printed once). Admin: `/admin/login.html`.
Copy `.env.example` to `.env` for production settings.

## What works
- **Cart** (server-side, cookie-identified): add/change/remove, stock limits, coupon codes. Prices always come from the database, never the browser.
- **Checkout**: validates phone/district/address, re-prices, checks stock, creates the order in one transaction.
- **Payments**
  - *Cash on Delivery*: marked paid automatically when the order is marked Delivered.
  - *bKash / Nagad (send-money)*: customer enters the TrxID; one TrxID can only back one order; admin verifies or rejects (customer can resubmit); an order can't be confirmed until verified.
  - *Card*: hosted gateway page via SSLCommerz (card data never touches your server). The result is re-verified server-to-server and the amount checked before anything is marked paid. Unpaid card orders are auto-cancelled after 60 min and stock is released.
  - Refunds are *recorded* in the admin (send the money back from your wallet/gateway account yourself).
- **Delivery tracking**: Pending → Confirmed → Packed → Shipped → Delivered (or Cancelled/Returned), enforced order. Assign courier + consignment ID + rider; add updates (Picked up, Out for delivery…). Customers track at `/track-order.html` with order number + the phone used at checkout (or their private link). Couriers can push updates to `POST /api/webhooks/courier`.
- **Admin** (live): dashboard, orders, order detail, tracking board, payments, coupons. Sign-in is rate-limited; sessions are HttpOnly cookies.

## Not done yet
- Products, collections, banners, SEO, pixels, customers, couriers-credentials and settings admin pages are still the original design preview (they save nothing). Product prices/stock live in the DB (`products` table, seeded from `public/assets/js/products-data.js`) but the product *pages* still show their static HTML prices, so change both if you change a price.
- No SMS/email to customers, and no automatic courier booking (Pathao/Steadfast/RedX APIs) — the consignment ID is entered by hand.
- The SSLCommerz adapter follows their documented API but has **not been run against their sandbox** — test with sandbox keys first. The real bKash/Nagad merchant APIs are not integrated (the manual TrxID flow is used).
- Replace `YOUR-USERNAME.github.io/YOUR-REPO` in the HTML head tags / sitemap with your domain.

## Deploy
Any host that runs Node 22.5+ (VPS, Railway, Render…) with a persistent disk for `data/`. Put it behind HTTPS (Caddy/nginx), set `DATABASE_URL`, `BASE_URL`, `TRUST_PROXY=1`, `NODE_ENV=production`. It is a long-running Node server (it also runs background clean-up timers), so use Render, Railway, Fly.io or a VPS; it is **not** set up for Vercel/Netlify serverless functions and it will not run on GitHub Pages (static only). With Neon you don't need a persistent disk; with SQLite, back up `data/velora.db`.

## Deploy on Vercel

1. Push the project to GitHub (never commit `.env`).
2. Vercel -> Add New Project -> import the repo. No build command needed; leave the defaults.
3. Project -> Settings -> Environment Variables: add `DATABASE_URL` (Neon pooled string), `NODE_ENV=production`,
   `BASE_URL=https://<your-project>.vercel.app`, `TRUST_PROXY=1`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`,
   `BKASH_NUMBER`, `NAGAD_NUMBER` (and `SSLCZ_*` if you use cards). Keep `PAYMENT_MOCK=0`.
4. Deploy. Admin: `https://<your-project>.vercel.app/admin/login.html`.

Vercel has no writable disk, so `DATABASE_URL` (Neon) is required there. `vercel.json` routes everything through `api/index.js`.
To change the admin password later, run `npm run admin:set -- email newpassword` on your computer with the same `DATABASE_URL` in `.env`.

## Admin pages (all live)

Dashboard, Orders, Tracking, Payments, Coupons, Products (add/edit/stock/price/images), Customers, Settings (delivery fees, bKash/Nagad numbers, store details, password),
Collections, Banners (home slides + announcement bar), Pages (custom pages at /page/<address>), SEO (+ redirects, robots, sitemap), Pixels & tracking, Couriers.
Shirts you add appear at /product/<id>, in the shop list and in their collection. The 11 original shirts keep their own page files: price, stock,
visibility and collection are live, but their text, photos and size chips are edited in the HTML files. Images are links (no file upload, because Vercel has no disk).

## Dark mode, language, animations

Every shop and admin page has a moon/sun button (dark mode) and a বাং/EN button (Bengali / English) in the top bar; the choice is remembered in the browser.
Translations live in `public/assets/js/i18n-store.js` and `i18n-admin.js` as `"English text": "বাংলা"` lines - add a line to translate anything still in English.
Product names, order data and text you type in the admin are not translated. Animations switch off automatically for visitors who set "reduce motion".

## Storefront design (v4)
`public/assets/css/store-v4.css` layers the navy / coral / gold theme (gradient buttons, glass header, hero, product cards, mobile-first layouts, dark mode) over `store.css`.

### Look & feel (v5)
`store-v5.css` gives the storefront its black + lime "Elegance" style: black header and hero with four tilted floating shirt panels, scrolling lime strip, bento collection block, lime promo and an FAQ board. All pages share it; dark mode still works. On phones the side menu is now a full-height drawer.

### Adding products (admin)
- **Photos:** *Choose from gallery* picks a photo from your phone/computer; it is shrunk in the browser and stored in the database (served at `/media/…`), so it works on Vercel where there is no disk. You can still paste an image link instead.
- **Stock by size:** every size has its own number. A size at 0 is greyed out for customers and cannot be ordered; orders and cancellations update only that size. *Products → Update stock* edits sizes without opening the product.
- **Preview:** after saving you get a phone/computer preview of the product page. Drafts can be previewed by the signed-in admin only.
- New products appear first in *New arrivals* on the home page, first in the shop (sort *Newest*) and in their collection.

### Vercel note
`vercel.json` sends **every** request (including `/shop.html`, `/index.html`, images…) to the Node server. Without this, Vercel would serve the files in `public/` straight from its CDN and the shop pages would never show products added in the admin, prices, banners or stock from the database. After deploying, `https://YOUR-SITE/api/site` should return JSON, and a new product shows first on `/shop.html`.
