/* Velora admin — catalogue & site content pages (products, customers, settings, collections, banners, pages, SEO, pixels, couriers). Talks to /api/admin/*. */
(function () {
  'use strict';
  var app = document.getElementById('app');
  if (!app) return;
  var page = app.dataset.page;
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var esc = function (v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var tk = function (n) { return '৳' + Number(n || 0).toLocaleString('en-US'); };
  var day = function (t) { return t ? new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—'; };
  var qs = new URLSearchParams(location.search);

  var tEl, tT;
  function toast(m, bad) {
    if (!tEl) { tEl = document.createElement('div'); tEl.className = 'toast'; tEl.setAttribute('role', 'status'); document.body.appendChild(tEl); }
    tEl.textContent = m; tEl.style.background = bad ? '#b42318' : ''; tEl.classList.add('show');
    clearTimeout(tT); tT = setTimeout(function () { tEl.classList.remove('show'); }, bad ? 4500 : 2600);
  }
  function api(path, method, body) {
    var o = { method: method || 'GET', credentials: 'same-origin', headers: {} };
    if (body !== undefined) { o.headers['Content-Type'] = 'application/json'; o.body = JSON.stringify(body); }
    return fetch('/api/admin' + path, o).then(function (r) {
      if (r.status === 401) { location.href = 'login.html'; throw new Error('Signed out'); }
      return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) throw new Error(j.error || 'Request failed'); return j; });
    });
  }
  var fail = function (e) { if (e.message !== 'Signed out') toast(e.message, true); };
  var badge = function (c, t) { return '<span class="badge ' + c + '">' + esc(t) + '</span>'; };
  var head = function (t, sub, actions) { return '<div class="page-head"><div><h1>' + esc(t) + '</h1><p>' + esc(sub) + '</p></div>' + (actions ? '<div class="page-actions">' + actions + '</div>' : '') + '</div>'; };
  var debounce = function (fn, ms) { var t; return function () { var a = arguments; clearTimeout(t); t = setTimeout(function () { fn.apply(null, a); }, ms); }; };
  var field = function (id, label, val, extra, hint) {
    extra = extra || {};
    var inner = extra.textarea ? '<textarea id="' + id + '" rows="' + (extra.rows || 4) + '"' + (extra.max ? ' maxlength="' + extra.max + '"' : '') + (extra.ph ? ' placeholder="' + esc(extra.ph) + '"' : '') + '>' + esc(val) + '</textarea>'
      : '<input id="' + id + '" type="' + (extra.type || 'text') + '" value="' + esc(val) + '"' + (extra.max ? ' maxlength="' + extra.max + '"' : '') + (extra.ph ? ' placeholder="' + esc(extra.ph) + '"' : '') + (extra.min != null ? ' min="' + extra.min + '"' : '') + '>';
    return '<div class="field"><label for="' + id + '">' + esc(label) + '</label>' + inner + (hint ? '<p class="help">' + hint + '</p>' : '') + '</div>';
  };
  var v = function (id) { var e = document.getElementById(id); return e ? (e.type === 'checkbox' ? e.checked : e.value.trim()) : ''; };
  var check = function (id, label, on) { return '<div class="field"><label style="display:flex;gap:10px;align-items:center;font-weight:500"><input type="checkbox" id="' + id + '"' + (on ? ' checked' : '') + '> ' + esc(label) + '</label></div>'; };
  var saveBtn = function (id, label) { return '<button class="btn btn-primary" type="button" id="' + id + '">' + (label || 'Save changes') + '</button>'; };
  function busy(btn, p, ok) {
    btn.disabled = true; var t = btn.textContent;
    return p.then(function (r) { btn.disabled = false; if (ok) toast(ok); return r; }, function (e) { btn.disabled = false; fail(e); throw e; });
  }

  document.addEventListener('click', function (e) {
    var l = e.target.closest('[data-logout]'); if (!l) return;
    e.preventDefault(); api('/logout', 'POST', {}).then(function () { location.href = 'login.html'; }, function () { location.href = 'login.html'; });
  });

  /* ================= products ================= */
  var SZ = ['S', 'M', 'L', 'XL', 'XXL'];
  /** Existing per-size numbers, or (older shirts) the single total split evenly so nothing is lost on first save. */
  function sizeValues(p, sizes) {
    var out = {};
    if (p.sizeStock) { sizes.forEach(function (z) { out[z] = p.sizeStock[z] || 0; }); return out; }
    var total = p.stock == null ? 10 * sizes.length : p.stock, base = Math.floor(total / sizes.length), rest = total - base * sizes.length;
    sizes.forEach(function (z, i) { out[z] = base + (i === 0 ? rest : 0); });
    return out;
  }
  function openModal(html, cls) {
    var m = document.createElement('div'); m.className = 'modal open';
    m.innerHTML = '<div class="modal-card ' + (cls || '') + '"><button class="btn btn-sm modal-x" type="button" aria-label="Close">✕</button>' + html + '</div>';
    document.body.appendChild(m);
    var close = function () { m.remove(); document.removeEventListener('keydown', esc2); };
    var esc2 = function (e) { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', esc2);
    m.addEventListener('click', function (e) { if (e.target === m || e.target.closest('.modal-x') || e.target.closest('[data-close]')) close(); });
    m.close = close; return m;
  }
  function stockModal(p, done) {
    var sizes = SZ.filter(function (z) { return (p.sizes || 'S M L XL XXL').split(' ').indexOf(z) > -1; }), vals = sizeValues(p, sizes);
    var m = openModal('<h3>Update stock</h3><p class="muted" style="margin:-6px 0 14px">' + esc(p.name) + '</p><div class="ss-grid">' + sizes.map(function (z) {
      return '<label class="ss"><span>' + z + '</span><input type="number" min="0" inputmode="numeric" data-sz="' + z + '" value="' + vals[z] + '" aria-label="Stock for size ' + z + '"></label>'; }).join('') +
      '</div><p class="help" style="margin-top:10px">Total: <b id="mTot">0</b> pieces</p><div class="modal-actions"><button class="btn" type="button" data-close>Cancel</button> <button class="btn btn-primary" type="button" id="mSave">Save stock</button></div>');
    var tot = function () { $('#mTot', m).textContent = $$('[data-sz]', m).reduce(function (a, i) { return a + (parseInt(i.value, 10) || 0); }, 0); };
    m.addEventListener('input', tot); tot();
    $('#mSave', m).onclick = function () {
      var map = {}; $$('[data-sz]', m).forEach(function (i) { map[i.dataset.sz] = parseInt(i.value, 10) || 0; });
      busy($('#mSave', m), api('/products/' + encodeURIComponent(p.id), 'PATCH', { sizeStock: map }), 'Stock updated').then(function () { m.close(); done(); }, function () {});
    };
  }
  function previewModal(pid, url, opts) {
    opts = opts || {};
    var m = openModal('<h3>' + (opts.title || 'Preview') + '</h3><div class="pv-bar"><div class="seg" role="tablist"><button type="button" class="on" data-w="390">Phone</button><button type="button" data-w="1100">Computer</button></div>' +
      '<a class="btn btn-sm" target="_blank" rel="noopener" href="' + esc(url) + '">Open in new tab</a></div>' +
      '<div class="pv-stage"><div class="pv-frame" id="pvFrame"><iframe title="Product preview" src="' + esc(url) + '"></iframe></div></div>' +
      '<div class="modal-actions">' + (opts.more || '') + '<button class="btn btn-primary" type="button" data-close>' + (opts.closeLabel || 'Close') + '</button></div>', 'pv-card');
    m.addEventListener('click', function (e) {
      var w = e.target.closest('[data-w]'); if (!w) return;
      $$('[data-w]', m).forEach(function (x) { x.classList.toggle('on', x === w); });
      $('#pvFrame', m).style.maxWidth = w.dataset.w + 'px';
    });
    return m;
  }
  var previewUrl = function (p) { return p.active && p.url && !/^product\//.test(p.url) ? '/' + p.url : '/product/' + p.id + '?preview=1'; };

  function productsPage() {
    var st = { q: '', col: '', status: '' }, byId = {};
    function load() {
      var u = '/products?q=' + encodeURIComponent(st.q) + '&col=' + encodeURIComponent(st.col) + '&status=' + st.status;
      api(u).then(function (d) {
        var tb = $('#prodRows'); byId = {};
        $('#colSel').innerHTML = '<option value="">All collections</option>' + d.collections.map(function (c) { return '<option value="' + esc(c.slug) + '"' + (c.slug === st.col ? ' selected' : '') + '>' + esc(c.name) + '</option>'; }).join('');
        $('#prodCount').textContent = d.rows.length;
        tb.innerHTML = d.rows.length ? d.rows.map(function (p) {
          byId[p.id] = p;
          var sizes = SZ.filter(function (z) { return (p.sizes || 'S M L XL XXL').split(' ').indexOf(z) > -1; }), vals = sizeValues(p, sizes);
          var low = p.stock <= 0 ? badge('b-bad', 'Sold out') : p.stock <= 10 ? badge('b-warn', 'Low stock') : '';
          var chips = sizes.map(function (z) { return '<span class="sz-chip' + (vals[z] <= 0 ? ' zero' : '') + '">' + z + ' <b>' + vals[z] + '</b></span>'; }).join('');
          return '<tr><td class="first" data-label="Product"><a class="name" href="product-edit.html?id=' + encodeURIComponent(p.id) + '">' + esc(p.name) + '</a><br><small class="muted">' + esc(p.sku || p.id) + '</small></td>' +
            '<td data-label="Collection">' + esc(p.collection || '—') + '</td>' +
            '<td data-label="Price">' + (p.sale_price ? tk(p.sale_price) + ' <s class="muted">' + tk(p.price) + '</s>' : tk(p.price)) + '</td>' +
            '<td data-label="Stock"><b>' + p.stock + '</b> in total ' + low + '<div class="sz-chips">' + chips + '</div><button class="btn btn-sm" type="button" data-stk="' + esc(p.id) + '">Update stock</button></td>' +
            '<td data-label="Status">' + (p.active ? badge('b-ok', 'Published') : badge('b-mute', 'Draft')) + '</td>' +
            '<td data-label=""><a class="btn btn-sm" href="product-edit.html?id=' + encodeURIComponent(p.id) + '">Edit</a> <button class="btn btn-sm" type="button" data-pv="' + esc(p.id) + '">Preview</button> <button class="btn btn-sm" type="button" data-tg="' + esc(p.id) + '" data-on="' + (p.active ? 1 : 0) + '">' + (p.active ? 'Hide' : 'Publish') + '</button></td></tr>';
        }).join('') : '<tr><td colspan="6" class="muted">No shirts found.</td></tr>';
      }, fail);
    }
    app.innerHTML = head('Products', 'Every shirt in your store.', '<a class="btn btn-primary" href="product-new.html">Add product</a>') +
      '<div class="toolbar"><div class="grow"><label class="sr" for="pq">Search</label><input id="pq" type="search" placeholder="Search by name or SKU…"></div><select id="colSel" aria-label="Collection"></select>' +
      '<select id="stSel" aria-label="Status"><option value="">All</option><option value="active">Published</option><option value="draft">Draft</option><option value="low">Low stock</option></select></div>' +
      '<section class="card flush"><div class="table-wrap"><table class="table stack"><thead><tr><th>Product</th><th>Collection</th><th>Price</th><th>Stock</th><th>Status</th><th></th></tr></thead><tbody id="prodRows"><tr><td colspan="6" class="muted">Loading…</td></tr></tbody></table></div>' +
      '<div class="pager"><span>Showing <b id="prodCount">0</b> shirts</span></div></section>';
    $('#pq').oninput = debounce(function (e) { st.q = e.target.value.trim(); load(); }, 250);
    $('#colSel').onchange = function (e) { st.col = e.target.value; load(); };
    $('#stSel').onchange = function (e) { st.status = e.target.value; load(); };
    app.addEventListener('click', function (e) {
      var k = e.target.closest('[data-stk]'); if (k) { stockModal(byId[k.dataset.stk], load); return; }
      var pv = e.target.closest('[data-pv]'); if (pv) { var p = byId[pv.dataset.pv]; previewModal(p.id, previewUrl(p), { title: 'Preview — ' + p.name }); return; }
      var b = e.target.closest('[data-tg]'); if (!b) return;
      api('/products/' + encodeURIComponent(b.dataset.tg), 'PATCH', { active: b.dataset.on !== '1' }).then(function () { toast(b.dataset.on === '1' ? 'Hidden from the shop' : 'Published'); load(); }, fail);
    });
    load();
  }

  /** Shrink a gallery photo in the browser (max 1400px, JPEG) so it uploads fast and stays small in the database. */
  function shrink(file, maxSide) {
    return new Promise(function (resolve, reject) {
      if (!/^image\/(jpeg|png|webp|gif|heic|heif|avif|bmp)$/i.test(file.type) && !/\.(jpe?g|png|webp|gif|heic|heif|avif|bmp)$/i.test(file.name)) return reject(new Error('Please choose a photo (JPG, PNG or WebP).'));
      var url = URL.createObjectURL(file), img = new Image();
      img.onload = function () {
        var max = maxSide || 1400, w = img.naturalWidth, h = img.naturalHeight, k = Math.min(1, max / Math.max(w, h));
        var c = document.createElement('canvas'); c.width = Math.round(w * k); c.height = Math.round(h * k);
        var x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        var q = 0.84, out = c.toDataURL('image/jpeg', q);
        while (out.length > 1250000 && q > 0.4) { q -= 0.12; out = c.toDataURL('image/jpeg', q); }
        if (out.length > 1450000) return reject(new Error('That photo is too large. Please choose a smaller one.'));
        resolve(out);
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('Could not read that photo. Try a JPG or PNG.')); };
      img.src = url;
    });
  }
  function uploadPhoto(file, maxSide) { return shrink(file, maxSide).then(function (d) { return api('/upload', 'POST', { dataUrl: d }); }).then(function (r) { return r.url; }); }

  function productForm() {
    var id = qs.get('id');
    var ready = id ? api('/products/' + encodeURIComponent(id)) : api('/collections').then(function (d) { return { product: {}, collections: d.rows }; });
    ready.then(function (d) {
      var p = d.product, isNew = !id, sizes = (p.sizes || 'S M L XL XXL').split(' '), vals = sizeValues(isNew ? { stock: 50 } : p, SZ);
      if (isNew) SZ.forEach(function (z) { vals[z] = 10; });
      app.innerHTML = head(isNew ? 'Add product' : 'Edit product', isNew ? 'Create a new shirt for your shop.' : (p.name || ''),
        '<a class="btn" href="products.html">Back to products</a>' + (!isNew ? ' <button class="btn" type="button" id="pvBtn">Preview</button>' : '')) +
        '<div class="cols-2-1"><section class="card"><h2>Details</h2>' +
        field('f_name', 'Name', p.name, { max: 120 }) +
        '<div class="form-row">' + field('f_sku', 'SKU', p.sku, { max: 40, ph: 'e.g. VL-DN-010' }) +
        '<div class="field"><label for="f_col">Collection</label><select id="f_col"><option value="">None</option>' + d.collections.map(function (c) { return '<option value="' + esc(c.slug) + '"' + (c.slug === p.collection ? ' selected' : '') + '>' + esc(c.name) + '</option>'; }).join('') + '</select></div></div>' +
        field('f_desc', 'Description', p.description, { textarea: 1, rows: 6, max: 4000, ph: 'Soft cotton shirt for everyday wear.\nFabric: Cotton blend\nFit: Regular fit\nSleeve: Full sleeve' }, 'Write a short intro, then put details on their own lines like “Fabric: Cotton blend” or “Fit: Regular fit”. Customers see those lines in a neat Details table on the product page.') +
        '<div class="form-row">' + field('f_colors', 'Colours', p.colors, { max: 300, ph: 'Indigo, Light Wash' }, 'Separate with commas. Leave empty if there is one colour.') + '</div>' +
        '<div class="field"><label>Sizes available</label><div style="display:flex;gap:16px;flex-wrap:wrap">' + SZ.map(function (s) { return '<label style="display:flex;gap:6px;align-items:center"><input type="checkbox" name="sz" value="' + s + '"' + (sizes.indexOf(s) > -1 ? ' checked' : '') + '> ' + s + '</label>'; }).join('') + '</div></div>' +
        '<div class="field"><label>Stock for each size</label><div class="ss-grid" id="ssGrid">' + SZ.map(function (z) {
          return '<label class="ss" data-for="' + z + '"' + (sizes.indexOf(z) > -1 ? '' : ' hidden') + '><span>' + z + '</span><input type="number" min="0" inputmode="numeric" id="ss_' + z + '" value="' + vals[z] + '" aria-label="Stock for size ' + z + '"></label>'; }).join('') +
          '</div><p class="help">Total: <b id="ssTotal">0</b> pieces. Each size sells out on its own — customers can’t order a size that has 0.' + (!isNew && !p.sizeStock ? ' (Your old total was split evenly across the sizes — adjust as needed.)' : '') + '</p></div>' +
        '</section><section class="card"><h2>Price</h2>' +
        field('f_price', 'Price (৳)', p.price, { type: 'number', min: 1 }) + field('f_sale', 'Sale price (৳)', p.sale_price, { type: 'number', min: 1 }, 'Optional. Must be lower than the price.') +
        '<h2 style="margin-top:18px">Photos</h2>' +
        '<div class="field"><label>Main photo</label><div class="up-main"><img id="imgPrev" alt="" src="' + esc(p.image || '/assets/img/placeholder.svg') + '"><div><button class="btn" type="button" id="pickMain">Choose from gallery</button><input type="file" id="fileMain" accept="image/*" hidden><p class="help" id="mainMsg">Pick a photo from your phone or computer. It is resized automatically.</p></div></div></div>' +
        '<div class="field"><label>More photos</label><div class="thumbs-admin" id="extraThumbs"></div><button class="btn" type="button" id="pickMore">Add photos</button><input type="file" id="fileMore" accept="image/*" multiple hidden></div>' +
        '<details class="field"><summary class="muted" style="cursor:pointer">Or paste image links instead</summary>' + field('f_img', 'Main image address', p.image, { max: 500, ph: 'https://…/shirt.jpg' }) + field('f_imgs', 'More images (one address per line)', p.extra_images, { textarea: 1, rows: 3 }) + '</details>' +
        '<h2 style="margin-top:18px">Visibility</h2><div class="field"><select id="f_active" aria-label="Status"><option value="1"' + (p.active !== 0 ? ' selected' : '') + '>Published (visible in shop)</option><option value="0"' + (p.active === 0 ? ' selected' : '') + '>Draft (hidden)</option></select></div>' +
        saveBtn('save', isNew ? 'Create product' : 'Save changes') + (!isNew ? ' <button class="btn btn-danger" type="button" id="del">Delete</button>' : '') + '</section></div>';

      /* stock per size */
      var total = function () { $('#ssTotal').textContent = $$('input[name=sz]').filter(function (c) { return c.checked; }).reduce(function (a, c) { return a + (parseInt($('#ss_' + c.value).value, 10) || 0); }, 0); };
      $$('input[name=sz]').forEach(function (c) { c.onchange = function () { $('#ssGrid [data-for=' + c.value + ']').hidden = !c.checked; total(); }; });
      $('#ssGrid').addEventListener('input', total); total();

      /* photos from the gallery */
      var imgs = $('#f_imgs');
      function thumbs() {
        var list = imgs.value.split(/\r?\n/).map(function (x) { return x.trim(); }).filter(Boolean);
        $('#extraThumbs').innerHTML = list.map(function (u, i) { return '<div class="th"><img alt="" src="' + esc(u) + '"><button type="button" class="th-x" data-rm="' + i + '" aria-label="Remove photo">✕</button></div>'; }).join('') || '<p class="help" style="margin:0 0 8px">No extra photos yet.</p>';
      }
      $('#extraThumbs').onclick = function (e) {
        var b = e.target.closest('[data-rm]'); if (!b) return;
        var list = imgs.value.split(/\r?\n/).map(function (x) { return x.trim(); }).filter(Boolean); list.splice(+b.dataset.rm, 1); imgs.value = list.join('\n'); thumbs();
      };
      thumbs(); imgs.oninput = thumbs;
      $('#f_img').oninput = function (e) { $('#imgPrev').src = e.target.value || '/assets/img/placeholder.svg'; };
      $('#pickMain').onclick = function () { $('#fileMain').click(); };
      $('#fileMain').onchange = function (e) {
        var f = e.target.files[0]; if (!f) return; var btn = $('#pickMain'); btn.disabled = true; btn.textContent = 'Uploading…';
        uploadPhoto(f).then(function (u) { $('#f_img').value = u; $('#imgPrev').src = u; toast('Photo added'); }, fail).then(function () { btn.disabled = false; btn.textContent = 'Choose from gallery'; e.target.value = ''; });
      };
      $('#pickMore').onclick = function () { $('#fileMore').click(); };
      $('#fileMore').onchange = function (e) {
        var files = Array.prototype.slice.call(e.target.files); if (!files.length) return; var btn = $('#pickMore'); btn.disabled = true; var n = 0;
        (function next() {
          if (!files.length) { btn.disabled = false; btn.textContent = 'Add photos'; e.target.value = ''; return; }
          btn.textContent = 'Uploading… (' + (++n) + ')';
          uploadPhoto(files.shift()).then(function (u) { imgs.value = (imgs.value.trim() ? imgs.value.trim() + '\n' : '') + u; thumbs(); }, fail).then(next);
        })();
      };

      var cur = { id: id, active: p.active !== 0, url: p.url, name: p.name };
      $('#save').onclick = function () {
        var chosen = $$('input[name=sz]').filter(function (c) { return c.checked; }).map(function (c) { return c.value; }), ss = {};
        chosen.forEach(function (z) { ss[z] = parseInt($('#ss_' + z).value, 10) || 0; });
        var body = { name: v('f_name'), sku: v('f_sku'), collection: v('f_col'), description: v('f_desc'), colors: v('f_colors'), price: v('f_price'), salePrice: v('f_sale'),
          sizeStock: ss, image: v('f_img'), extraImages: imgs.value, active: v('f_active') === '1', sizes: chosen };
        busy($('#save'), isNew ? api('/products', 'POST', body) : api('/products/' + encodeURIComponent(id), 'PUT', body), isNew ? 'Product created' : 'Saved').then(function (r) {
          var pid = isNew ? r.id : id;
          cur = { id: pid, active: body.active, url: isNew ? 'product/' + pid : p.url, name: body.name };
          if (isNew) {
            previewModal(pid, previewUrl(cur), { title: 'Product created — preview', closeLabel: 'Done', more: '<a class="btn" href="product-new.html">Add another</a> <a class="btn" href="products.html">All products</a>' })
              .addEventListener('click', function (e) { if (e.target.closest('[data-close]') || e.target.classList.contains('modal') || e.target.closest('.modal-x')) location.href = 'products.html'; });
          } else previewModal(pid, previewUrl(cur), { title: 'Saved — preview' });
        }, function () {});
      };
      if (!isNew) {
        $('#pvBtn').onclick = function () { previewModal(cur.id, previewUrl(cur), { title: 'Preview — ' + (cur.name || '') }); };
        $('#del').onclick = function () {
          if (!confirm('Delete this shirt permanently?')) return;
          api('/products/' + encodeURIComponent(id), 'DELETE').then(function () { location.href = 'products.html'; }, fail);
        };
      }
    }, fail);
  }

  /* ================= customers ================= */
  function customersPage() {
    function load(q) {
      api('/customers?q=' + encodeURIComponent(q || '')).then(function (d) {
        $('#custRows').innerHTML = d.rows.length ? d.rows.map(function (c) {
          return '<tr><td class="first" data-label="Customer"><span class="name">' + esc(c.name) + '</span>' + (c.email ? '<br><small class="muted">' + esc(c.email) + '</small>' : '') + '</td><td data-label="Phone">' + esc(c.phone) + '</td><td data-label="District">' + esc(c.district) +
            '</td><td data-label="Orders">' + c.orders + '</td><td data-label="Total spent">' + tk(c.spent) + '</td><td data-label="Last order">' + day(c.last_order) + '</td><td data-label="Type">' + (c.orders > 1 ? badge('b-ok', 'Returning') : badge('b-info', 'New')) + '</td></tr>';
        }).join('') : '<tr><td colspan="7" class="muted">No customers yet. They appear here after their first order.</td></tr>';
        $('#custCount').textContent = d.rows.length;
      }, fail);
    }
    app.innerHTML = head('Customers', 'People who have ordered from your shop (grouped by phone number).') +
      '<div class="toolbar"><div class="grow"><label class="sr" for="cq">Search</label><input id="cq" type="search" placeholder="Search name, phone or email…"></div></div>' +
      '<section class="card flush"><div class="table-wrap"><table class="table stack"><thead><tr><th>Customer</th><th>Phone</th><th>District</th><th>Orders</th><th>Total spent</th><th>Last order</th><th>Type</th></tr></thead><tbody id="custRows"><tr><td colspan="7" class="muted">Loading…</td></tr></tbody></table></div><div class="pager"><span><b id="custCount">0</b> customers · cancelled and returned orders are not counted in total spent</span></div></section>';
    $('#cq').oninput = debounce(function (e) { load(e.target.value.trim()); }, 250);
    load('');
  }

  /* ================= settings ================= */
  function settingsPage() {
    api('/settings/store').then(function (s) {
      app.innerHTML = head('Settings', 'Store details, delivery charges and payment numbers.') +
        '<div class="cols-2-1"><div><section class="card"><h2>Store details</h2>' + field('s_name', 'Store name', s.store_name) + field('s_tag', 'Tagline', s.tagline) +
        '<div class="form-row">' + field('s_phone', 'Phone', s.store_phone) + field('s_email', 'Email', s.store_email, { type: 'email' }) + '</div>' + field('s_addr', 'Address', s.store_address, { textarea: 1, rows: 2 }) +
        '<div class="form-row">' + field('s_fb', 'Facebook', s.social_facebook, { ph: 'https://facebook.com/…' }) + field('s_ig', 'Instagram', s.social_instagram, { ph: 'https://instagram.com/…' }) + '</div>' + field('s_yt', 'YouTube', s.social_youtube) +
        '</section><section class="card"><h2>Delivery charges</h2><p class="muted">These apply at checkout straight away.</p><div class="form-row">' + field('s_dhaka', 'Inside Dhaka (৳)', s.ship_dhaka, { type: 'number', min: 0 }) + field('s_other', 'Outside Dhaka (৳)', s.ship_other, { type: 'number', min: 0 }) + '</div>' +
        field('s_free', 'Free delivery above (৳)', s.free_over, { type: 'number', min: 0 }, 'Set 0 to turn free delivery off.') + field('s_est', 'Delivery estimate', s.delivery_estimate) + field('s_ret', 'Return window (days)', s.return_days, { type: 'number', min: 0 }) +
        '</section><section class="card"><h2>Payment numbers</h2><p class="muted">Customers send bKash / Nagad money to these numbers.</p><div class="form-row">' + field('s_bk', 'bKash number', s.bkash_number) + field('s_ng', 'Nagad number', s.nagad_number) + '</div>' + saveBtn('save') + '</section></div>' +
        '<section class="card"><h2>Change admin password</h2>' + field('pw0', 'Current password', '', { type: 'password' }) + field('pw1', 'New password (8+ characters)', '', { type: 'password' }) + field('pw2', 'Confirm new password', '', { type: 'password' }) + '<button class="btn" type="button" id="pwBtn">Change password</button></section></div>';
      $('#save').onclick = function () {
        busy($('#save'), api('/settings/store', 'PUT', { store_name: v('s_name'), tagline: v('s_tag'), store_phone: v('s_phone'), store_email: v('s_email'), store_address: v('s_addr'), social_facebook: v('s_fb'), social_instagram: v('s_ig'), social_youtube: v('s_yt'),
          ship_dhaka: v('s_dhaka'), ship_other: v('s_other'), free_over: v('s_free'), delivery_estimate: v('s_est'), return_days: v('s_ret'), bkash_number: v('s_bk'), nagad_number: v('s_ng') }), 'Settings saved').catch(function () {});
      };
      $('#pwBtn').onclick = function () {
        if (v('pw1') !== v('pw2')) return toast('The new passwords do not match', true);
        busy($('#pwBtn'), api('/password', 'POST', { current: $('#pw0').value, next: $('#pw1').value }), 'Password changed. Please sign in again.').then(function () { setTimeout(function () { location.href = 'login.html'; }, 1200); }, function () {});
      };
    }, fail);
  }

  /* ================= collections ================= */
  function collectionsPage() {
    var editing = null;
    function load() {
      api('/collections').then(function (d) {
        var rows = d.rows;
        function form(c) {
          c = c || {};
          return '<h2>' + (c.slug ? 'Edit collection' : 'New collection') + '</h2>' + field('c_name', 'Name', c.name) + field('c_desc', 'Description', c.description, { textarea: 1, rows: 3 }) + field('c_st', 'SEO title', c.seo_title) + field('c_md', 'Meta description', c.meta_description, { textarea: 1, rows: 2 }) +
            (c.slug ? check('c_on', 'Active', c.active !== 0) : '') + saveBtn('cSave', c.slug ? 'Save collection' : 'Create collection') + (c.slug ? ' <button class="btn" type="button" id="cNew">New instead</button>' : '');
        }
        app.innerHTML = head('Collections', 'Group shirts so customers can browse them.') + '<div class="cols-2-1"><section class="card flush"><div class="table-wrap"><table class="table stack"><thead><tr><th>Name</th><th>Address</th><th>Shirts</th><th>Status</th><th></th></tr></thead><tbody>' +
          rows.map(function (c) { return '<tr><td class="first" data-label="Name"><span class="name">' + esc(c.name) + '</span></td><td data-label="Address">collection-' + esc(c.slug) + '.html</td><td data-label="Shirts">' + c.products + '</td><td data-label="Status">' + (c.active ? badge('b-ok', 'Active') : badge('b-mute', 'Hidden')) + '</td><td><button class="btn btn-sm" type="button" data-ed="' + esc(c.slug) + '">Edit</button> <button class="btn btn-sm btn-danger" type="button" data-rm="' + esc(c.slug) + '">Delete</button></td></tr>'; }).join('') +
          '</tbody></table></div></section><section class="card" id="cForm">' + form(editing && rows.filter(function (c) { return c.slug === editing; })[0]) + '</section></div>' +
          '<p class="muted" style="margin-top:14px">Shirts are placed in a collection from the product page. The collection pages <code>collection-&lt;address&gt;.html</code> show the shirts in them; a brand-new collection needs its page added to the shop menu.</p>';
        app.onclick = function (e) {
          var ed = e.target.closest('[data-ed]'), rm = e.target.closest('[data-rm]');
          if (ed) { editing = ed.dataset.ed; load(); }
          if (e.target.id === 'cNew') { editing = null; load(); }
          if (rm && confirm('Delete this collection?')) api('/collections/' + encodeURIComponent(rm.dataset.rm), 'DELETE').then(function () { toast('Deleted'); load(); }, fail);
          if (e.target.id === 'cSave') {
            var b = { name: v('c_name'), description: v('c_desc'), seoTitle: v('c_st'), metaDescription: v('c_md'), active: editing ? v('c_on') : true };
            (editing ? api('/collections/' + encodeURIComponent(editing), 'PUT', b) : api('/collections', 'POST', b)).then(function () { toast('Saved'); editing = null; load(); }, fail);
          }
        };
      }, fail);
    }
    load();
  }

  /* ================= banners ================= */
  function bannersPage() {
    api('/settings/banners').then(function (s) {
      var list = []; try { list = JSON.parse(s.banners_json || '[]'); } catch (e) { list = []; }
      var dflt = [{ eyebrow: 'Winter Edit 2026', headline: 'Designed for what comes next', link: 'shop.html?sort=new' }, { eyebrow: 'Office-ready', headline: 'Crisp formals that stay crisp', link: 'collection-formal.html' }, { eyebrow: 'Summer linen', headline: 'Stay cool. Look sharp.', link: 'collection-linen.html' }, { eyebrow: 'Offers', headline: 'Up to 17% off on selected shirts', link: 'shop.html?sale=1' }];
      var html = head('Banners', 'The picture tiles at the top of your home page, and the thin message bar at the very top. Phones show tall photos (4 wide : 5 high) two at a time; computers show one big banner at a time, so add a wide photo too.') + '<div class="cols">';
      for (var i = 0; i < 4; i++) {
        var b = list[i] || dflt[i];
        html += '<section class="card"><h2>Banner ' + (i + 1) + '</h2>' + (i ? check('bo' + i, 'Show this banner', b.on !== false) : '<p class="muted">The first banner is always shown.</p>') +
          '<div class="field"><label>Banner photo</label><div class="bn-up"><img id="bp' + i + '" alt="" ' + (b.image ? 'src="' + esc(b.image) + '"' : 'hidden') + '><div><button class="btn" type="button" id="bu' + i + '">Choose from gallery</button> <button class="btn ghost" type="button" id="bc' + i + '"' + (b.image ? '' : ' hidden') + '>Use default picture</button></div><input type="file" id="bf' + i + '" accept="image/*" hidden><input type="hidden" id="bi' + i + '" value="' + esc(b.image || '') + '"></div></div>' +
          '<div class="field"><label>Wide photo for computers <span class="muted">(optional, about 16 : 7)</span></label><div class="bn-up wide"><img id="wp' + i + '" alt="" ' + (b.imageWide ? 'src="' + esc(b.imageWide) + '"' : 'hidden') + '><div><button class="btn" type="button" id="wu' + i + '">Choose wide photo</button> <button class="btn ghost" type="button" id="wc' + i + '"' + (b.imageWide ? '' : ' hidden') + '>Remove</button></div><input type="file" id="wf' + i + '" accept="image/*" hidden><input type="hidden" id="wi' + i + '" value="' + esc(b.imageWide || '') + '"></div></div>' +
          field('be' + i, 'Small label', b.eyebrow) + field('bh' + i, 'Headline', b.headline) + field('bl' + i, 'Button link', b.link, { ph: 'collection-formal.html' }) + '</section>';
      }
      html += '</div><section class="card"><h2>Announcement bar</h2>' + check('ab_on', 'Show the bar', s.announce_on !== '0') + field('ab_t', 'Message', s.announce_text, { max: 200, ph: 'Leave empty to keep the default message' }) + field('ab_l', 'Link (optional)', s.announce_link, { ph: 'shop.html?sale=1' }) + saveBtn('save') + '</section>';
      app.innerHTML = html;
      [0, 1, 2, 3].forEach(function (i) {
        var file = $('#bf' + i), prev = $('#bp' + i), val = $('#bi' + i), clr = $('#bc' + i), btn = $('#bu' + i);
        btn.onclick = function () { file.click(); };
        clr.onclick = function () { val.value = ''; prev.hidden = true; clr.hidden = true; };
        file.onchange = function (e) {
          var f = e.target.files && e.target.files[0]; if (!f) return;
          btn.disabled = true; btn.textContent = 'Uploading…';
          uploadPhoto(f).then(function (u) { val.value = u; prev.src = u; prev.hidden = false; clr.hidden = false; toast('Photo added — press Save to publish'); }, fail).then(function () { btn.disabled = false; btn.textContent = 'Choose from gallery'; e.target.value = ''; });
        };
      });
      [0, 1, 2, 3].forEach(function (i) {
        var file = $('#wf' + i), prev = $('#wp' + i), val = $('#wi' + i), clr = $('#wc' + i), btn = $('#wu' + i);
        btn.onclick = function () { file.click(); };
        clr.onclick = function () { val.value = ''; prev.hidden = true; clr.hidden = true; };
        file.onchange = function (e) {
          var f = e.target.files && e.target.files[0]; if (!f) return;
          btn.disabled = true; btn.textContent = 'Uploading…';
          uploadPhoto(f, 2000).then(function (u) { val.value = u; prev.src = u; prev.hidden = false; clr.hidden = false; toast('Photo added — press Save to publish'); }, fail).then(function () { btn.disabled = false; btn.textContent = 'Choose wide photo'; e.target.value = ''; });
        };
      });
      $('#save').onclick = function () {
        var out = [0, 1, 2, 3].map(function (i) { return { on: i ? v('bo' + i) : true, eyebrow: v('be' + i), headline: v('bh' + i), link: v('bl' + i), image: $('#bi' + i).value, imageWide: $('#wi' + i).value }; });
        busy($('#save'), api('/settings/banners', 'PUT', { banners_json: JSON.stringify(out), announce_on: v('ab_on'), announce_text: v('ab_t'), announce_link: v('ab_l') }), 'Banners saved — refresh your home page').catch(function () {});
      };
    }, fail);
  }

  /* ================= pages ================= */
  var BUILTIN = [['about.html', 'About us'], ['contact.html', 'Contact'], ['faq.html', 'FAQ'], ['delivery-returns.html', 'Delivery & returns'], ['size-guide.html', 'Size guide'], ['privacy-policy.html', 'Privacy policy'], ['terms-conditions.html', 'Terms & conditions']];
  function pagesPage() {
    function load() {
      api('/pages').then(function (d) {
        app.innerHTML = head('Pages', 'Extra pages such as offers, store policies or a story page.', '<a class="btn btn-primary" href="page-edit.html">New page</a>') +
          '<section class="card flush"><div class="table-wrap"><table class="table stack"><thead><tr><th>Page</th><th>Address</th><th>Status</th><th>Updated</th><th></th></tr></thead><tbody>' +
          (d.rows.length ? d.rows.map(function (p) { return '<tr><td class="first" data-label="Page"><span class="name">' + esc(p.title) + '</span></td><td data-label="Address">/page/' + esc(p.slug) + '</td><td data-label="Status">' + (p.status === 'published' ? badge('b-ok', 'Published') : badge('b-mute', 'Draft')) + '</td><td data-label="Updated">' + day(p.updated_at) + '</td><td><a class="btn btn-sm" href="page-edit.html?slug=' + encodeURIComponent(p.slug) + '">Edit</a> <button class="btn btn-sm btn-danger" type="button" data-rm="' + esc(p.slug) + '">Delete</button></td></tr>'; }).join('') : '<tr><td colspan="5" class="muted">No extra pages yet.</td></tr>') +
          '</tbody></table></div></section><section class="card" style="margin-top:16px"><h2>Built-in pages</h2><p class="muted">These are part of the shop files. Open them to read; edit their text in the HTML files.</p><p>' + BUILTIN.map(function (b) { return '<a class="btn btn-sm" target="_blank" rel="noopener" href="/' + b[0] + '">' + esc(b[1]) + '</a>'; }).join(' ') + '</p></section>';
        app.onclick = function (e) { var rm = e.target.closest('[data-rm]'); if (rm && confirm('Delete this page?')) api('/pages/' + encodeURIComponent(rm.dataset.rm), 'DELETE').then(function () { toast('Deleted'); load(); }, fail); };
      }, fail);
    }
    load();
  }
  function pageEdit() {
    var slug = qs.get('slug');
    (slug ? api('/pages/' + encodeURIComponent(slug)) : Promise.resolve({ page: { status: 'draft' } })).then(function (d) {
      var p = d.page;
      app.innerHTML = head(slug ? 'Edit page' : 'New page', 'Write the page, set its address, then publish.', '<a class="btn" href="pages.html">Back to pages</a>' + (slug && p.status === 'published' ? ' <a class="btn" target="_blank" rel="noopener" href="/page/' + esc(p.slug) + '">View page</a>' : '')) +
        '<div class="cols-2-1"><section class="card"><h2>Content</h2>' + field('p_title', 'Page title', p.title, { max: 150 }) + field('p_slug', 'Address (URL)', p.slug, { max: 70, ph: 'eid-offers' }, 'The page will live at /page/<b>address</b>. Letters, numbers and dashes only.') +
        field('p_body', 'Content (HTML allowed)', p.content, { textarea: 1, rows: 14 }, 'Use simple tags like &lt;h2&gt;, &lt;p&gt;, &lt;ul&gt;, &lt;a href&gt;. Scripts are removed for safety.') + '</section>' +
        '<section class="card"><h2>Publish</h2><div class="field"><select id="p_status" aria-label="Status"><option value="draft"' + (p.status !== 'published' ? ' selected' : '') + '>Draft (hidden)</option><option value="published"' + (p.status === 'published' ? ' selected' : '') + '>Published</option></select></div>' +
        '<h2>SEO</h2>' + field('p_kw', 'Focus keyword', p.focus_keyword) + field('p_st', 'SEO title', p.seo_title, { max: 120 }) + field('p_md', 'Meta description', p.meta_description, { textarea: 1, rows: 3, max: 320 }) + saveBtn('save') + '</section></div>';
      $('#p_title').addEventListener('input', function (e) { if (!slug && !$('#p_slug').dataset.touched) $('#p_slug').value = e.target.value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, ''); });
      $('#p_slug').addEventListener('input', function (e) { e.target.dataset.touched = 1; });
      $('#save').onclick = function () {
        var addr = v('p_slug'); if (!addr) return toast('Enter an address for the page', true);
        busy($('#save'), api('/pages/' + encodeURIComponent(slug || addr), 'PUT', { title: v('p_title'), slug: addr, content: $('#p_body').value, status: v('p_status'), seoTitle: v('p_st'), metaDescription: v('p_md'), focusKeyword: v('p_kw') }), 'Page saved')
          .then(function (r) { if (r.slug !== slug) location.replace('page-edit.html?slug=' + encodeURIComponent(r.slug)); }, function () {});
      };
    }, fail);
  }

  /* ================= SEO ================= */
  function seoPage() {
    Promise.all([api('/settings/seo'), api('/redirects')]).then(function (r) {
      var s = r[0];
      function redirects(rows) {
        return rows.length ? '<table class="table stack"><thead><tr><th>From</th><th>To</th><th>Type</th><th></th></tr></thead><tbody>' + rows.map(function (x) { return '<tr><td data-label="From">' + esc(x.from_path) + '</td><td data-label="To">' + esc(x.to_path) + '</td><td data-label="Type">' + x.code + '</td><td><button class="btn btn-sm btn-danger" type="button" data-rd="' + x.id + '">Remove</button></td></tr>'; }).join('') + '</tbody></table>' : '<p class="muted">No redirects yet.</p>';
      }
      app.innerHTML = head('SEO', 'How your shop appears in Google and when shared on Facebook.') +
        '<div class="cols-2-1"><div><section class="card"><h2>Homepage</h2>' + field('e_ht', 'Homepage title', s.seo_home_title, { max: 120 }) + field('e_hd', 'Homepage meta description', s.seo_home_desc, { textarea: 1, rows: 3, max: 320 }) +
        '<h2>Title format</h2><div class="form-row">' + field('e_tp', 'Product pages', s.seo_title_product, { ph: '{name} | {store}' }) + field('e_tc', 'Other pages', s.seo_title_page, { ph: '{title} | {store}' }) + '</div>' +
        check('e_noidx', 'Hide the whole shop from search engines (use only while building)', s.seo_noindex === '1') + '</section>' +
        '<section class="card"><h2>Sharing (Facebook / Twitter)</h2>' + field('e_ot', 'Default share title', s.og_title) + field('e_od', 'Default share description', s.og_desc, { textarea: 1, rows: 2 }) + field('e_oi', 'Default share image', s.og_image, { ph: 'https://…/share.jpg' }) + '<div class="form-row">' + field('e_fb', 'Facebook page URL', s.fb_page) + field('e_tw', 'Twitter / X handle', s.tw_handle, { ph: '@velora' }) + '</div></section>' +
        '<section class="card"><h2>Verification</h2>' + field('e_vg', 'Google Search Console code', s.verify_google) + field('e_vb', 'Bing Webmaster code', s.verify_bing) + field('e_vf', 'Facebook domain verification', s.verify_fb) + '</section>' +
        '<section class="card"><h2>robots.txt</h2>' + field('e_rb', 'robots.txt (leave empty for the safe default)', s.robots_txt, { textarea: 1, rows: 5 }, 'Your sitemap is at <a href="/sitemap.xml" target="_blank" rel="noopener">/sitemap.xml</a> and robots at <a href="/robots.txt" target="_blank" rel="noopener">/robots.txt</a>.') + saveBtn('save') + '</section></div>' +
        '<section class="card"><h2>Redirects</h2><div id="rdList">' + redirects(r[1].rows) + '</div><div class="form-row" style="margin-top:12px">' + field('r_from', 'From', '', { ph: '/old-page' }) + field('r_to', 'To', '', { ph: '/shop.html' }) + '</div><button class="btn" type="button" id="rdAdd">Add redirect</button></section></div>';
      $('#save').onclick = function () {
        busy($('#save'), api('/settings/seo', 'PUT', { seo_home_title: v('e_ht'), seo_home_desc: v('e_hd'), seo_title_product: v('e_tp'), seo_title_page: v('e_tc'), seo_noindex: v('e_noidx'), og_title: v('e_ot'), og_desc: v('e_od'), og_image: v('e_oi'), fb_page: v('e_fb'), tw_handle: v('e_tw'), verify_google: v('e_vg'), verify_bing: v('e_vb'), verify_fb: v('e_vf'), robots_txt: $('#e_rb').value }), 'SEO saved').catch(function () {});
      };
      function reload() { api('/redirects').then(function (d) { $('#rdList').innerHTML = redirects(d.rows); }, fail); }
      $('#rdAdd').onclick = function () { api('/redirects', 'POST', { from: v('r_from'), to: v('r_to') }).then(function () { toast('Redirect added'); $('#r_from').value = ''; $('#r_to').value = ''; reload(); }, fail); };
      app.addEventListener('click', function (e) { var b = e.target.closest('[data-rd]'); if (b) api('/redirects/' + b.dataset.rd, 'DELETE').then(function () { toast('Removed'); reload(); }, fail); });
    }, fail);
  }

  /* ================= pixels ================= */
  function pixelsPage() {
    api('/settings/pixels').then(function (s) {
      var ev = (s.px_events || '').split(','), EV = ['PageView', 'ViewContent', 'AddToCart', 'InitiateCheckout', 'Purchase', 'Search'];
      app.innerHTML = head('Pixels & tracking', 'Connect Facebook, Google and TikTok so you can measure and advertise.') +
        '<div class="cols-2-1"><section class="card"><h2>Tracking IDs</h2>' + field('x_meta', 'Meta (Facebook) Pixel ID', s.px_meta, { ph: '123456789012345' }, 'Digits only. Add up to three, separated by commas.') + field('x_ga', 'Google Analytics 4 ID', s.px_ga4, { ph: 'G-XXXXXXXXXX' }) + field('x_gtm', 'Google Tag Manager ID', s.px_gtm, { ph: 'GTM-XXXXXXX' }) + field('x_tt', 'TikTok Pixel ID', s.px_tiktok) + '<p class="muted">Leave a box empty to switch that platform off.</p></section>' +
        '<section class="card"><h2>Events to track</h2>' + EV.map(function (e) { return check('ev_' + e, e, ev.indexOf(e) > -1); }).join('') + saveBtn('save') + '<p class="muted" style="margin-top:12px">Changes reach your shop within about 20 seconds. Check them with the Meta Pixel Helper or Google Tag Assistant browser extensions.</p></section></div>';
      $('#save').onclick = function () {
        busy($('#save'), api('/settings/pixels', 'PUT', { px_meta: v('x_meta'), px_ga4: v('x_ga'), px_gtm: v('x_gtm'), px_tiktok: v('x_tt'), px_events: EV.filter(function (e) { return v('ev_' + e); }).join(',') }), 'Tracking saved').catch(function () {});
      };
    }, fail);
  }

  /* ================= couriers ================= */
  function couriersPage() {
    var CRED = [['api_key', 'API key'], ['secret_key', 'Secret key'], ['client_id', 'Client ID'], ['client_secret', 'Client secret'], ['username', 'Username / email'], ['password', 'Password'], ['access_token', 'Access token']];
    function load() {
      api('/couriers').then(function (d) {
        app.innerHTML = head('Couriers', 'Delivery partners used when you ship an order.') +
          '<p class="notice">Today you book the parcel in the courier’s own dashboard, then type the consignment number on the order page — customers then see tracking. Saved API keys are stored for a future automatic-booking connection and are never shown in full.</p>' +
          d.rows.map(function (c) {
            var cr = d.creds[c.code] || {};
            return '<section class="card courier" data-code="' + esc(c.code) + '" style="margin-top:16px"><h2>' + esc(c.name) + (c.is_default ? ' ' + badge('b-ok', 'Default') : '') + '</h2>' +
              check('a_' + c.code, 'Active', c.active) + field('t_' + c.code, 'Tracking link', c.tracking_url, { ph: 'https://courier.com/track/{id}' }, 'Use <code>{id}</code> where the consignment number goes.') +
              '<details><summary>API credentials</summary><div class="form-row" style="margin-top:10px">' + CRED.map(function (f) { return field('k_' + c.code + '_' + f[0], f[1], cr[f[0]] || '', { type: 'text', ph: 'Not set' }); }).join('') + '</div></details>' +
              '<p style="margin-top:12px"><button class="btn btn-primary" type="button" data-sv="' + esc(c.code) + '">Save</button> ' + (c.is_default ? '' : '<button class="btn" type="button" data-df="' + esc(c.code) + '">Make default</button>') + '</p></section>';
          }).join('') +
          '<section class="card" style="margin-top:16px"><h2>Add a courier</h2><div class="form-row">' + field('n_name', 'Courier name', '', { ph: 'e.g. Sundarban' }) + '</div><button class="btn" type="button" id="addC">Add courier</button></section>' +
          '<section class="card flush" style="margin-top:16px"><h2 style="padding:16px 16px 0">Recent bookings</h2><div class="table-wrap"><table class="table stack"><thead><tr><th>Consignment</th><th>Order</th><th>Courier</th><th>COD</th><th>Booked</th><th>Status</th></tr></thead><tbody>' +
          (d.bookings.length ? d.bookings.map(function (b) { return '<tr><td class="first" data-label="Consignment">' + esc(b.consignment_id || '—') + '</td><td data-label="Order"><a class="name" href="order-view.html?o=' + encodeURIComponent(b.order_no) + '">' + esc(b.order_no) + '</a></td><td data-label="Courier">' + esc(b.courier_code) + '</td><td data-label="COD">' + tk(b.cod_amount) + '</td><td data-label="Booked">' + day(b.created_at) + '</td><td data-label="Status">' + esc(b.sub_status || b.status) + '</td></tr>'; }).join('') : '<tr><td colspan="6" class="muted">No parcels shipped yet.</td></tr>') + '</tbody></table></div></section>';
        app.onclick = function (e) {
          var sv = e.target.closest('[data-sv]'), df = e.target.closest('[data-df]');
          function body(code, makeDefault) {
            var creds = {}; CRED.forEach(function (f) { creds[f[0]] = v('k_' + code + '_' + f[0]); });
            return { trackingUrl: v('t_' + code), active: v('a_' + code), creds: creds, makeDefault: makeDefault };
          }
          if (sv) api('/couriers/' + encodeURIComponent(sv.dataset.sv), 'PUT', body(sv.dataset.sv, false)).then(function () { toast('Saved'); load(); }, fail);
          if (df) api('/couriers/' + encodeURIComponent(df.dataset.df), 'PUT', body(df.dataset.df, true)).then(function () { toast('Default courier changed'); load(); }, fail);
          if (e.target.id === 'addC') api('/couriers', 'POST', { name: v('n_name') }).then(function () { toast('Courier added'); load(); }, fail);
        };
      }, fail);
    }
    load();
  }

  ({ products: productsPage, 'product-form': productForm, customers: customersPage, settings: settingsPage, collections: collectionsPage, banners: bannersPage, pages: pagesPage, 'page-edit': pageEdit, seo: seoPage, pixels: pixelsPage, couriers: couriersPage })[page]();
})();
