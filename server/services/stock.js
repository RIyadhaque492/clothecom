'use strict';
// Stock per size. A product with rows in product_sizes is in "per-size mode": those numbers are the real stock and
// products.stock holds their total. A product without rows (older shirts) keeps using the single products.stock number.

const hasRows = async (q, productId) => Number((await q.one('SELECT COUNT(*) AS n FROM product_sizes WHERE product_id = $1', [productId])).n) > 0;

/** How many of this size can be sold right now. */
async function available(q, productId, size, productStock) {
  if (!(await hasRows(q, productId))) return productStock;
  const r = await q.one('SELECT stock FROM product_sizes WHERE product_id = $1 AND size = $2', [productId, size]);
  return r ? Number(r.stock) : 0;
}

/** Replace the per-size numbers (sizes not in `map` are removed) and keep products.stock = total. */
async function setSizes(q, productId, map) {
  const keep = Object.keys(map);
  const old = await q.all('SELECT size FROM product_sizes WHERE product_id = $1', [productId]);
  for (const o of old) if (!keep.includes(o.size)) await q.run('DELETE FROM product_sizes WHERE product_id = $1 AND size = $2', [productId, o.size]);
  for (const k of keep) {
    await q.run('INSERT INTO product_sizes (product_id,size,stock) VALUES ($1,$2,$3) ON CONFLICT (product_id,size) DO UPDATE SET stock = excluded.stock', [productId, k, map[k]]);
  }
  const total = keep.reduce((a, k) => a + map[k], 0);
  await q.run('UPDATE products SET stock = $1 WHERE id = $2', [total, productId]);
  return total;
}

/** Take stock for an order. False when there is not enough (nothing changes in that case). */
async function take(q, productId, size, qty) {
  if (await hasRows(q, productId)) {
    if ((await q.run('UPDATE product_sizes SET stock = stock - $1 WHERE product_id = $2 AND size = $3 AND stock >= $1', [qty, productId, size])) !== 1) return false;
  }
  return (await q.run('UPDATE products SET stock = stock - $1 WHERE id = $2 AND stock >= $1', [qty, productId])) === 1;
}

/** Put stock back (cancelled / failed order). */
async function give(q, productId, size, qty) {
  if (await hasRows(q, productId)) {
    await q.run('INSERT INTO product_sizes (product_id,size,stock) VALUES ($1,$2,$3) ON CONFLICT (product_id,size) DO UPDATE SET stock = product_sizes.stock + excluded.stock', [productId, size, qty]);
    await q.run('UPDATE products SET stock = (SELECT COALESCE(SUM(stock),0) FROM product_sizes WHERE product_id = $1) WHERE id = $1', [productId]);
  } else {
    await q.run('UPDATE products SET stock = stock + $1 WHERE id = $2', [qty, productId]);
  }
}

/** { productId: { S: 3, M: 0 } } for every product in per-size mode. */
async function allSizeStock(q) {
  const out = {};
  for (const r of await q.all('SELECT product_id, size, stock FROM product_sizes')) (out[r.product_id] = out[r.product_id] || {})[r.size] = Number(r.stock);
  return out;
}

module.exports = { hasRows, available, setSizes, take, give, allSizeStock };
