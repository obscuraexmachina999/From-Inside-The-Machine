/* YogiSix's Bizarre Bazaar: a simple shop. Products live in data/shop.json.
 * Buy buttons open Cash App or PayPal with the price filled in; used items also take offers.
 * In owner mode, products are added and edited here (saved in this browser), photos are shrunk
 * to JPEG in the browser, and Publish sends the products and photos to the live site. */
(function () {
  'use strict';
  const $ = s => document.querySelector(s);
  const KEY = 'fitm.shop.v1';
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const money = n => `$${(+n).toFixed(+n % 1 ? 2 : 0)}`;
  let ctx = null;
  let published = { products: [], updatedAt: '' };
  let settings = { cashapp: '', paypal: '', contact: '' };
  let local = null;            // this browser's edited copy (owner only)
  let failed = false;          // the published shop could not be loaded
  let editing = null, draftImages = [];

  const owner = () => !!(window.Owner && window.Owner.isOn());
  const cashtag = v => (String(v || '').match(/^https:\/\/cash\.app\/\$([A-Za-z][A-Za-z0-9_]{0,19})\/?$/) || [])[1] || '';
  const paypalMe = v => (String(v || '').match(/^https:\/\/(?:www\.)?paypal\.me\/([A-Za-z0-9]{1,20})\/?$/) || [])[1] || '';
  const stripeLink = v => { try { const u = new URL(String(v || '').trim()); return u.protocol === 'https:' && (u.hostname === 'buy.stripe.com' || u.hostname === 'checkout.stripe.com') ? u.href : ''; } catch (e) { return ''; } };
  const STORES = { 'ko-fi.com': 'Ko-fi', 'gumroad.com': 'Gumroad', 'payhip.com': 'Payhip', 'itch.io': 'itch.io' };
  /** A store page on Ko-fi, Gumroad, Payhip or itch.io (subdomains included), https only. Returns [url, store name]. */
  const buyLink = v => {
    try {
      const u = new URL(String(v || '').trim());
      if (u.protocol !== 'https:' || u.username || u.password) return null;
      const host = u.hostname.replace(/^www\./, '');
      const store = Object.keys(STORES).find(k => host === k || host.endsWith('.' + k));
      return store ? [u.href, STORES[store]] : null;
    } catch (e) { return null; }
  };
  // Photos this tab has just published, by their new path: shown from memory until the live site serves them.
  const pendingPhotos = new Map();
  const shown = src => pendingPhotos.get(src) || src;
  const safeImg = v => (/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(v) || /^assets\/shop\/[\w.-]+\.jpg$/.test(v) ? v : '');
  function contactUrl(v) {
    const s = String(v || '').trim();
    if (/^mailto:[^\s@]+@[^\s@]+$/.test(s)) return s;
    try { const u = new URL(s); return u.protocol === 'https:' ? u.href : ''; } catch (e) { return ''; }
  }
  function norm(p) {
    if (!p || !p.name) return null;
    const price = Math.max(0, Math.round((parseFloat(p.price) || 0) * 100) / 100);
    return {
      id: String(p.id || `p${Date.now().toString(36)}`).replace(/[^\w-]/g, '').slice(0, 40),
      name: String(p.name).slice(0, 120),
      kind: p.kind === 'digital' ? 'digital' : 'physical',
      condition: p.condition === 'used' ? 'used' : 'new',
      offers: p.condition === 'used' ? p.offers !== false : !!p.offers,
      price,
      description: String(p.description || '').slice(0, 4000),
      images: (Array.isArray(p.images) ? p.images : []).map(safeImg).filter(Boolean).slice(0, 8),
      soldOut: !!p.soldOut,
      stripe: stripeLink(p.stripe),
      buy: buyLink(p.buy) ? buyLink(p.buy)[0] : '',
      shipping: p.kind === 'digital' || p.shipping === '' || p.shipping == null || !Number.isFinite(parseFloat(p.shipping)) ? null : Math.max(0, Math.round(parseFloat(p.shipping) * 100) / 100),
      pickup: p.kind !== 'digital' && !!p.pickup,
    };
  }
  const products = () => (local ? local.products : published.products);
  let publishedFile = null;    // the live shop.json as loaded: a new draft records it, so the publish review can tell its changes from live ones
  const startDraft = () => ({ products: published.products.map(x => ({ ...x })), updatedAt: '', ...(publishedFile ? { base: JSON.parse(JSON.stringify(publishedFile)) } : {}) });
  /** The shop's PayPal and contact links: the owner's unpublished ones while there is a draft, else the live ones. */
  const shopSettings = () => ({ ...settings, ...(local && local.settings ? local.settings : {}) });

  function loadLocal() {
    try {
      const d = JSON.parse(localStorage.getItem(KEY) || 'null');
      const st = d && d.settings && typeof d.settings === 'object' ? { paypal: String(d.settings.paypal || ''), contact: String(d.settings.contact || '') } : null;
      return d && Array.isArray(d.products) ? { products: d.products.map(norm).filter(Boolean), updatedAt: String(d.updatedAt || ''), ...(st ? { settings: st } : {}), ...(d.base && typeof d.base === 'object' ? { base: d.base } : {}) } : null;
    }
    catch (e) { return null; }
  }
  function saveLocal() {
    local.updatedAt = new Date().toISOString();
    try { localStorage.setItem(KEY, JSON.stringify(local)); return true; }
    catch (e) { ctx && ctx.toast('Browser storage is full: publish, then add more photos.'); return false; }
  }

  async function load() {
    local = loadLocal();
    if (location.protocol !== 'file:') {
      try {
        const [s, links] = await Promise.all([fetch('data/shop.json', { cache: 'no-cache' }), window.SiteData.fetchJson('data/links.json').catch(() => null)]);
        if (!s.ok) throw new Error(`HTTP ${s.status}`);
        failed = false;
        if (s.ok) { const d = await s.json(); publishedFile = d; published = { products: (d.products || []).map(norm).filter(Boolean), updatedAt: String(d.updatedAt || '') }; settings.paypal = d.paypal || ''; settings.contact = d.contact || ''; }
        if (links) settings.cashapp = links.cashapp || '';
      } catch (e) { failed = true; console.warn('Could not load the shop', e); }
    }
    // A newer published shop replaces an older local copy (e.g. after this browser published).
    if (local && published.updatedAt && published.updatedAt >= local.updatedAt) { local = null; localStorage.removeItem(KEY); }
    if ($('#view-shop').classList.contains('active')) render();
  }

  /* ---------- buying ---------- */
  const total = p => Math.round((p.price + (p.shipping || 0)) * 100) / 100;
  /** "+ $12 shipping", "Free shipping", or for older listings "+ shipping (quoted by email)". */
  function shipText(p) {
    if (p.kind === 'digital') return 'Delivered by email within 48 hours';
    if (p.shipping === 0) return 'Free shipping';
    if (p.shipping > 0) return `+ ${money(p.shipping)} shipping`;
    return '+ shipping, quoted by email';
  }
  function buyButtons(p) {
    if (p.soldOut) return '<span class="badge sold">Sold</span>';
    const out = [], ct = cashtag(settings.cashapp), pp = paypalMe(shopSettings().paypal);
    const bl = buyLink(p.buy);
    if (bl) out.push(`<a class="btn primary" target="_blank" rel="noopener noreferrer" href="${esc(bl[0])}">Buy on ${esc(bl[1])} ↗</a>`);
    if (p.stripe) out.push(`<a class="btn${bl ? '' : ' primary'}" target="_blank" rel="noopener noreferrer" href="${esc(p.stripe)}">Pay by card / Apple Pay</a>`);
    // Physical items without a shipping price: the button says the amount covers the item only.
    const itemOnly = p.kind !== 'digital' && p.shipping == null ? ' (item only, shipping quoted by email)' : '';
    if (ct) out.push(`<a class="btn${p.stripe || bl ? '' : ' primary'}" target="_blank" rel="noopener noreferrer" href="https://cash.app/$${ct}/${total(p)}">Pay ${money(total(p))} · Cash App${itemOnly}</a>`);
    if (pp) out.push(`<a class="btn primary" target="_blank" rel="noopener noreferrer" href="https://paypal.me/${pp}/${total(p)}USD">Pay ${money(total(p))} · PayPal${itemOnly}</a>`);
    if (p.offers) out.push(`<button class="btn" type="button" data-offer="${esc(p.id)}">Make an offer</button>`);
    return out.join('');
  }
  function openOffer(id) {
    const p = products().find(x => x.id === id);
    if (!p) return;
    const f = $('#offerForm');
    f.reset();
    $('#offerItem').textContent = `${p.name} · asking ${money(p.price)}`;
    f.dataset.id = id;
    $('#offerNote').textContent = contactUrl(shopSettings().contact) ? '' : 'Offers open once the shop has a contact link.';
    $('#offerDialog').showModal();
  }
  function sendOffer() {
    const f = $('#offerForm'), p = products().find(x => x.id === f.dataset.id), c = contactUrl(shopSettings().contact);
    if (!p || !c) return;
    const amount = parseFloat(f.amount.value);
    if (!(amount > 0)) { $('#offerNote').textContent = 'Type the amount you want to offer.'; return; }
    const msg = `Offer for "${p.name}" (${p.id}) from YogiSix's Bizarre Bazaar: ${money(amount)} (asking ${money(p.price)}${p.shipping > 0 ? `, plus ${money(p.shipping)} shipping` : ''}).${f.message.value.trim() ? '\n' + f.message.value.trim() : ''}`;
    if (c.startsWith('mailto:')) location.href = `${c}?subject=${encodeURIComponent(`Offer: ${p.name}`)}&body=${encodeURIComponent(msg)}`;
    else {
      (navigator.clipboard ? navigator.clipboard.writeText(msg) : Promise.reject()).catch(() => {}).finally(() => window.open(c, '_blank', 'noopener'));
      ctx && ctx.toast('Your offer is copied: paste it in the message.');
    }
    $('#offerDialog').close();
  }

  /* ---------- render ---------- */
  function render() {
    const list = products(), own = owner();
    $('#shopOwnerBar').hidden = !own;
    $('#shopLocalNote').hidden = !(own && local);
    $('#shopEmpty').hidden = list.length > 0;
    $('#shopEmpty').textContent = failed ? 'The Bazaar could not load. Check your connection, then reload the page.' : 'The shelves are empty for now. Check back soon.';
    $('#shopGrid').innerHTML = list.map(p => `
      <button type="button" class="listing${p.soldOut ? ' sold-out' : ''}" data-listing="${esc(p.id)}">
        <span class="listing-photo">${p.images.length ? `<img src="${esc(shown(p.images[0]))}" alt="" loading="lazy">` : '<span class="no-photo">No photo yet</span>'}${p.soldOut ? '<span class="badge sold">Sold</span>' : ''}</span>
        <span class="listing-name">${esc(p.name)}</span>
        <span class="listing-meta">${p.condition === 'used' ? 'Used' : 'New'} · ${p.kind === 'digital' ? 'Digital' : 'Physical'}</span>
        <span class="price">${money(p.price)}</span>
        <span class="listing-ship">${esc(shipText(p))}</span>
        ${p.offers && !p.soldOut ? '<span class="listing-offer">or best offer</span>' : ''}
      </button>`).join('');
    const ct = cashtag(settings.cashapp);
    $('#shopHow').innerHTML = `<strong>How buying works:</strong> tap Pay by card for Stripe's secure checkout (card, Apple Pay, Google Pay) where an item offers it, or tap Pay to open ${ct ? 'Cash App' : ''}${ct && paypalMe(shopSettings().paypal) ? ' or ' : ''}${paypalMe(shopSettings().paypal) ? 'PayPal' : ''} with the total (item + shipping) filled in, and put the item's name in the payment note. Shipping is paid by the buyer and shown on each listing.
      Physical items: send your shipping address after paying. Digital items are sent to you after the payment comes through.
      Used items take offers: tap “Make an offer”. By buying you agree to the <a href="#forum" data-fineprint>shipping, returns, payment and terms policies</a>.${contactUrl(shopSettings().contact) ? ` Questions: <a href="${esc(contactUrl(shopSettings().contact))}" target="_blank" rel="noopener noreferrer">get in touch</a>.` : ''}`;
  }

  /* ---------- one listing ---------- */
  function openListing(id) {
    const p = products().find(x => x.id === id);
    if (!p) return;
    const own = owner();
    $('#listingBody').innerHTML = `
      <div class="listing-gallery">
        <div class="gallery-main">${p.images.length ? `<img id="galleryMain" src="${esc(shown(p.images[0]))}" alt="${esc(p.name)}">` : '<div class="no-photo">No photo yet</div>'}</div>
        ${p.images.length > 1 ? `<div class="gallery-thumbs">${p.images.map((src, i) => `<button type="button" data-photo-i="${i}" aria-label="Photo ${i + 1}"><img src="${esc(shown(src))}" alt=""></button>`).join('')}</div>` : ''}
      </div>
      <div class="listing-detail">
        <h2>${esc(p.name)}</h2>
        <div class="meta"><span class="genre">${p.kind === 'digital' ? 'Digital' : 'Physical'}</span> · <span>Condition: ${p.condition === 'used' ? 'Used' : 'New'}</span></div>
        <p class="price big">${money(p.price)}${p.offers && !p.soldOut ? ' <span class="listing-offer">or best offer</span>' : ''}</p>
        <p class="listing-ship">${esc(shipText(p))}${p.shipping > 0 ? ` · ${money(total(p))} total` : ''}${p.pickup ? ' · Local pickup available: message first and pay the item price only' : ''}</p>
        <div class="row product-buy">${buyButtons(p)}${own ? `<button class="btn small" type="button" data-edit-product="${esc(p.id)}">Edit</button>` : ''}</div>
        <div class="md product-desc">${ctx ? ctx.markdown(p.description) : esc(p.description)}</div>
      </div>`;
    const photos = p.images.map(shown);
    $('#listingBody').onclick = e => {
      const t = e.target.closest('[data-photo-i]'); if (t) { $('#galleryMain').src = photos[+t.dataset.photoI]; return; }
      const o = e.target.closest('[data-offer]'); if (o) { $('#listingDialog').close(); openOffer(o.dataset.offer); return; }
      const ed = e.target.closest('[data-edit-product]'); if (ed) { $('#listingDialog').close(); openEditor(ed.dataset.editProduct); }
    };
    $('#listingDialog').showModal();
  }

  /* ---------- owner: add / edit ---------- */
  function openEditor(id) {
    const p = id ? products().find(x => x.id === id) : null;
    editing = p ? p.id : null;
    const f = $('#productForm');
    f.reset();
    f.name.value = p ? p.name : ''; f.kind.value = p ? p.kind : 'physical'; f.condition.value = p ? p.condition : 'new';
    f.price.value = p ? p.price : ''; f.description.value = p ? p.description : ''; f.soldOut.checked = p ? p.soldOut : false; f.stripe.value = p ? p.stripe : ''; f.buy.value = p ? p.buy : ''; f.shipping.value = p && p.shipping != null ? p.shipping : ''; f.pickup.checked = p ? p.pickup : false;
    f.offers.checked = p ? p.offers : false;
    draftImages = p ? [...p.images] : [];
    $('#productDelete').hidden = !p;
    $('#productTitle').textContent = p ? 'Edit item' : 'Add an item';
    drawDraft();
    $('#productDialog').showModal();
  }
  function drawDraft() {
    $('#productPhotos').innerHTML = draftImages.map((src, i) => `<span class="draft-photo"><img src="${esc(shown(src))}" alt=""><button type="button" class="btn small" data-rm-photo="${i}" aria-label="Remove photo">×</button></span>`).join('');
  }
  function shrink(file) {
    return new Promise((resolve, reject) => {
      const img = new Image(), url = URL.createObjectURL(file);
      img.onload = () => {
        const s = Math.min(1, 1200 / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        resolve(c.toDataURL('image/jpeg', 0.82));
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('not an image')); };
      img.src = url;
    });
  }
  async function addPhotos(files) {
    for (const f of files) {
      if (draftImages.length >= 8) break;
      try { draftImages.push(await shrink(f)); } catch (e) { ctx && ctx.toast(`${f.name} is not a photo this browser can read.`); }
    }
    drawDraft();
  }
  function saveProduct() {
    const f = $('#productForm');
    const p = norm({ id: editing || undefined, name: f.name.value.trim(), kind: f.kind.value, condition: f.condition.value, offers: f.offers.checked, price: f.price.value, description: f.description.value, soldOut: f.soldOut.checked, stripe: f.stripe.value, buy: f.buy.value, shipping: f.shipping.value, pickup: f.pickup.checked, images: draftImages });
    if (f.buy.value.trim() && !p.buy) { ctx.toast('The buy link has to be a Ko-fi, Gumroad, Payhip or itch.io page (https)'); return; }
    if (f.stripe.value.trim() && !p.stripe) { ctx.toast('That card link should start with https://buy.stripe.com/'); return; }
    if (!p) return;
    if (!local) local = startDraft();
    const i = local.products.findIndex(x => x.id === p.id);
    if (i < 0) local.products.unshift(p); else local.products[i] = p;
    if (saveLocal()) { $('#productDialog').close(); ctx && ctx.toast('Saved in this browser. Tap Publish to put it in the shop.'); }
    render();
  }
  function deleteProduct() {
    if (!editing || !confirm('Remove this item from the shop?')) return;
    if (!local) local = startDraft();
    local.products = local.products.filter(x => x.id !== editing);
    saveLocal(); $('#productDialog').close(); render();
  }

  /* ---------- owner: shop settings (PayPal and contact links; Cash App is in the Support links) ---------- */
  function openSettings() {
    const f = $('#shopSettingsForm'), st = shopSettings();
    f.paypal.value = st.paypal; f.contact.value = st.contact;
    $('#shopSettingsError').textContent = '';
    $('#shopSettingsDialog').showModal();
  }
  function saveSettings() {
    const f = $('#shopSettingsForm'), paypal = f.paypal.value.trim(), contact = f.contact.value.trim(), fail = m => { $('#shopSettingsError').textContent = m; };
    if (paypal && !paypalMe(paypal)) { fail('The PayPal link should look like https://paypal.me/NAME'); f.paypal.focus(); return; }
    if (contact && !contactUrl(contact)) { fail('The contact should be mailto:you@example.com or an https:// link'); f.contact.focus(); return; }
    const before = local ? JSON.parse(JSON.stringify(local)) : null;
    if (!local) local = startDraft();
    local.settings = { paypal, contact };
    if (!saveLocal()) { local = before; fail('Not saved: browser storage is full. What you typed is still here.'); return; }
    $('#shopSettingsDialog').close();
    ctx && ctx.toast('Saved in this browser. Tap ⇪ Publish to put it in the shop.');
    render();
  }

  /* ---------- owner: publish ---------- */
  /** The parts of shop.json a draft decides, in the form they are published (photo paths, not data: copies). */
  const fileOf = (d, photoPath = x => x) => ({
    paypal: d.settings ? d.settings.paypal : settings.paypal,
    contact: d.settings ? d.settings.contact : settings.contact,
    products: d.products.map(p => ({ ...p, images: p.images.map(photoPath) })),
  });
  const sameJson = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  /** For Owner.publish: the shop file plus any new photos (base64), or null when nothing changed here. */
  function exportForPublish() {
    if (!local) return null;
    const images = {}, stamp = Date.now().toString(36), photoMap = new Map();
    const draft = JSON.parse(JSON.stringify(local)), startedFrom = local.base ? JSON.parse(JSON.stringify(local.base)) : null;
    const prods = draft.products.map(p => ({
      ...p,
      images: p.images.map((src, i) => {
        if (!src.startsWith('data:')) return src;
        if (photoMap.has(src)) return photoMap.get(src);
        const path = `assets/shop/${p.id}-${stamp}-${i}.jpg`;
        images[path] = src.split(',')[1];
        photoMap.set(src, path);
        return path;
      }),
    }));
    const updatedAt = new Date().toISOString();
    const sub = fileOf(draft);
    const json = { name: "YogiSix's Bizarre Bazaar", paypal: sub.paypal, contact: sub.contact, updatedAt, products: prods };
    const submitted = { paypal: json.paypal, contact: json.contact, products: prods };
    /* After the commit: merge what was committed with the draft as it is now, the way the TV and section editors do
       (js/pageedit.js reconcile). What changed in another tab during the review stays as it is now; what went live,
       or was never changed here, is taken from the commit; a conflict left on the live version stays in the draft. */
    const done = ({ committed, base: next } = {}) => {
      const live = committed && typeof committed === 'object' ? committed : json;
      const C = { paypal: live.paypal || '', contact: live.contact || '', products: (live.products || []).map(norm).filter(Boolean) };
      const B = startedFrom ? { paypal: startedFrom.paypal || '', contact: startedFrom.contact || '', products: (startedFrom.products || []).map(norm).filter(Boolean) } : undefined;
      // Read again: another tab may have changed the draft while the review was open. A copy in this tab that is newer
      // than the stored one (a save that failed for lack of space) is the newer work.
      const stored = loadLocal();
      const nowDraft = stored && (!local || (stored.updatedAt || '') >= (local.updatedAt || '')) ? stored : local;
      for (const [src, path] of photoMap) pendingPhotos.set(path, src);
      if (!nowDraft) { render(); return ''; }
      const N = fileOf(nowDraft, src => photoMap.get(src) || src);
      const R = window.PageEdit && window.PageEdit.reconcile ? window.PageEdit.reconcile(B, C, N, submitted) : C;
      const base = next && typeof next === 'object' ? JSON.parse(JSON.stringify(next)) : JSON.parse(JSON.stringify(live));
      if (sameJson(R, C)) {
        // Everything is live: show the published version until the live site serves it, then the draft goes (see load()).
        local = { products: C.products, settings: { paypal: C.paypal, contact: C.contact }, updatedAt: live.updatedAt || updatedAt, base };
      } else {
        local = { products: (R.products || []).map(norm).filter(Boolean), settings: { paypal: String(R.paypal || ''), contact: String(R.contact || '') }, updatedAt: new Date().toISOString(), base };
      }
      render();
      try { localStorage.setItem(KEY, JSON.stringify(local)); }
      catch (e) { return 'This browser could not update its shop draft (storage is full): the rest of your shop changes are kept in this tab only. Free up space, then publish again before closing it.'; }
      return '';
    };
    done.reconciles = true;
    return { json, images, base: startedFrom, done };
  }

  function init(context) {
    ctx = context;
    $('#shopGrid').addEventListener('click', e => { const l = e.target.closest('[data-listing]'); if (l) openListing(l.dataset.listing); });
    $('#listingClose').addEventListener('click', () => $('#listingDialog').close());
    $('#shopAdd').addEventListener('click', () => openEditor(null));
    $('#shopSettings').addEventListener('click', openSettings);
    $('#shopSettingsForm').addEventListener('submit', e => { e.preventDefault(); saveSettings(); });
    $('#shopSettingsCancel').addEventListener('click', () => $('#shopSettingsDialog').close());
    $('#productForm').addEventListener('submit', e => { e.preventDefault(); saveProduct(); });
    $('#productForm').condition.addEventListener('change', e => { $('#productForm').offers.checked = e.target.value === 'used'; });
    $('#productCancel').addEventListener('click', () => $('#productDialog').close());
    $('#productDelete').addEventListener('click', deleteProduct);
    $('#productFiles').addEventListener('change', e => { addPhotos([...e.target.files]); e.target.value = ''; });
    $('#productPhotos').addEventListener('click', e => { const b = e.target.closest('[data-rm-photo]'); if (b) { draftImages.splice(+b.dataset.rmPhoto, 1); drawDraft(); } });
    $('#offerForm').addEventListener('submit', e => { e.preventDefault(); sendOffer(); });
    $('#offerCancel').addEventListener('click', () => $('#offerDialog').close());
    // Another tab changed the draft: show it here too, so this tab's next save or publish starts from it.
    window.addEventListener('storage', e => { if (e.key === KEY) { local = loadLocal(); render(); } });
    return load();
  }
  window.Shop = { init, render, exportForPublish };
})();
