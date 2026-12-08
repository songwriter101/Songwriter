// Songwriter standalone: connects the app to your own Firebase project.
// Sign-in (Google), song sync (Cloud Firestore) and voice memo storage (also Firestore, in chunks).
import { firebaseConfig as fileConfig } from './config.js';

const V = '10.12.2';
const base = 'https://www.gstatic.com/firebasejs/' + V + '/';

// ---------- config: config.js, or pasted in the app ----------
function readConfig() {
  if (fileConfig && fileConfig.apiKey && !/PASTE/i.test(fileConfig.apiKey)) return fileConfig;
  try { const c = JSON.parse(localStorage.getItem('sw-firebase-config') || 'null'); if (c && c.apiKey) return c; } catch (e) {}
  return null;
}
function parseSnippet(txt) {
  const out = {};
  for (const k of ['apiKey', 'authDomain', 'projectId', 'storageBucket', 'messagingSenderId', 'appId']) {
    const m = String(txt).match(new RegExp('["\']?' + k + '["\']?\\s*:\\s*["\']([^"\']+)["\']'));
    if (m) out[k] = m[1];
  }
  return out.apiKey && out.projectId && out.appId ? out : null;
}

// ---------- overlay UI ----------
const css = document.createElement('style');
css.textContent = `#swo{position:fixed;inset:0;z-index:100;background:var(--bg,#fff);color:var(--ink,#17171a);display:grid;place-items:center;padding:24px;overflow:auto}
#swo .card{max-width:420px;width:100%;text-align:center}#swo img{width:120px;height:120px;border-radius:26px;box-shadow:0 8px 24px rgb(0 0 0/.18)}
#swo h1{font:700 32px/1.1 "Familjen Grotesk",system-ui,sans-serif;margin:18px 0 8px}#swo p{color:var(--mut,#66655f);font-size:15px;line-height:1.5}
#swo button{min-height:48px;padding:0 20px;border-radius:12px;border:0;background:#1d6a6e;color:#fff;font:600 16px Figtree,system-ui,sans-serif;margin-top:12px;cursor:pointer}
#swo textarea{width:100%;min-height:150px;border:1px solid #ccc;border-radius:10px;padding:10px;font:13px ui-monospace,monospace;margin-top:10px}
#swo .err{color:#c9361f;font-weight:600}`;
document.head.append(css);
function overlay(html) {
  let o = document.getElementById('swo');
  if (!o) { o = document.createElement('div'); o.id = 'swo'; document.body.append(o); }
  o.innerHTML = '<div class="card"><img src="icon-512.png" alt=""><h1>Songwriter</h1>' + html + '</div>';
  return o;
}
const closeOverlay = () => { const o = document.getElementById('swo'); if (o) o.remove(); };
const ready = () => new Promise(r => document.readyState === 'loading' ? addEventListener('DOMContentLoaded', r, { once: true }) : r());

// ---------- downloads (works the same with or without sign-in) ----------
window.__swProvide('downloads', {
  save: async ({ filename, data }) => {
    const blob = data instanceof Blob ? data : new Blob([data], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = filename || 'songwriter-backup.json';
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  }
});

async function main() {
  await ready();
  const cfg = readConfig();
  if (!cfg) return setupScreen();

  let app, auth, fs, A, F;
  try {
    const [appMod, authMod, fsMod] = await Promise.all([import(base + 'firebase-app.js'), import(base + 'firebase-auth.js'), import(base + 'firebase-firestore.js')]);
    A = authMod; F = fsMod;
    app = appMod.initializeApp(cfg);
    auth = A.getAuth(app);
    try { fs = F.initializeFirestore(app, { ignoreUndefinedProperties: true, localCache: F.persistentLocalCache({ tabManager: F.persistentMultipleTabManager() }) }); }
    catch (e) { fs = F.getFirestore(app); }
  } catch (e) {
    overlay('<p class="err">Songwriter couldn’t load. Check your internet connection and open the app again.</p><button onclick="location.reload()">Try again</button>');
    return;
  }

  try { await A.getRedirectResult(auth); } catch (e) { /* shown on the sign-in screen if needed */ }

  A.onAuthStateChanged(auth, user => {
    if (!user) return signInScreen(auth, A);
    closeOverlay();
    connect(user, auth, A, F, fs);
  });
}

function setupScreen() {
  const o = overlay(`<p>One-time setup: paste the Firebase settings for your project. In the Firebase console, open Project settings, scroll to <b>Your apps</b>, and copy the block that starts with <code>const firebaseConfig</code>.</p>
  <textarea id="swcfg" placeholder="const firebaseConfig = { apiKey: ... }"></textarea><p class="err" id="swcfgErr"></p><button id="swcfgGo">Save and continue</button>`);
  o.querySelector('#swcfgGo').onclick = () => {
    const c = parseSnippet(o.querySelector('#swcfg').value);
    if (!c) { o.querySelector('#swcfgErr').textContent = 'That doesn’t look like the Firebase settings block. Copy the whole thing, including apiKey and appId.'; return; }
    localStorage.setItem('sw-firebase-config', JSON.stringify(c)); location.reload();
  };
}

function signInScreen(auth, A) {
  const o = overlay(`<p>Sign in with your Google account. Your songs, ideas and recordings are saved to your own Firebase project and stay in sync on every device where you sign in.</p>
  <button id="swin">Sign in with Google</button><p class="err" id="swerr"></p>`);
  o.querySelector('#swin').onclick = async () => {
    const p = new A.GoogleAuthProvider(); p.setCustomParameters({ prompt: 'select_account' });
    try { await A.signInWithPopup(auth, p); }
    catch (e) {
      const code = e && e.code || '';
      if (/popup-blocked|operation-not-supported|web-storage-unsupported/.test(code)) { try { await A.signInWithRedirect(auth, p); return; } catch (e2) {} }
      o.querySelector('#swerr').textContent = /unauthorized-domain/.test(code)
        ? 'This web address isn’t allowed yet. In Firebase, go to Authentication → Settings → Authorized domains and add ' + location.hostname + '.'
        : /closed-by-user|cancelled/.test(code) ? '' : 'Sign-in didn’t work (' + code + '). Try again.';
    }
  };
}

function connect(user, auth, A, F, fs) {
  const uid = user.uid;
  // ----- db: same shape the app was written for -----
  const wrapDoc = s => ({ id: s.id, exists: s.exists(), data: () => s.data(), metadata: { fromCache: s.metadata.fromCache, hasPendingWrites: s.metadata.hasPendingWrites } });
  const wrapQ = s => { const docs = s.docs.map(wrapDoc); return { docs, size: docs.length, empty: !docs.length, docChanges: () => [], metadata: { fromCache: s.metadata.fromCache, hasPendingWrites: s.metadata.hasPendingWrites } }; };
  const errOf = e => ({ code: /permission/i.test(e && e.code || '') ? 'revoked' : 'unavailable', message: String(e && e.message || e) });
  // Writes resolve as soon as they're applied on this device, so the app stays snappy offline; Firestore sends them when it can.
  const fire = p => { p.catch(e => console.warn('Songwriter sync:', e)); return Promise.resolve(); };
  function Q(q) {
    return {
      where: (f, op, v) => Q(F.query(q, F.where(f, op, v))),
      orderBy: (f, d) => Q(F.query(q, F.orderBy(f, d || 'asc'))),
      limit: n => Q(F.query(q, F.limit(n))),
      get: async () => wrapQ(await F.getDocs(q)),
      onSnapshot: (next, err) => F.onSnapshot(q, { includeMetadataChanges: true }, s => next(wrapQ(s)), e => err && err(errOf(e)))
    };
  }
  function Col(path) {
    const c = F.collection(fs, path), q = Q(c);
    q.path = path;
    q.doc = id => Doc(id ? path + '/' + id : F.doc(c).path);
    q.add = async d => { const r = Doc(F.doc(c).path); await r.set(d); return r; };
    return q;
  }
  function Doc(path) {
    const r = F.doc(fs, path);
    return {
      id: r.id, path,
      get: async () => wrapDoc(await F.getDoc(r)),
      set: d => fire(F.setDoc(r, d)),
      update: d => fire(F.updateDoc(r, d)),
      delete: () => fire(F.deleteDoc(r)),
      acquire: async () => ({ acquired: true }),
      onSnapshot: (next, err) => F.onSnapshot(r, { includeMetadataChanges: true }, s => next(wrapDoc(s)), e => err && err(errOf(e))),
      collection: c => Col(path + '/' + c)
    };
  }
  const db = { doc: Doc, collection: Col };

  // ----- user -----
  const name = user.displayName || (user.email || '').split('@')[0] || 'You';
  const userApi = {
    id: async () => uid, me: async () => ({ id: uid, name }), profiles: async ids => Object.fromEntries((ids || []).map(i => [i, { id: i, name: i === uid ? name : '' }])),
    isOwner: async () => true, canEdit: async () => true, can: async () => true
  };

  // ----- voice memos: stored in Firestore as ~900 KB chunks under your account -----
  const CH = 900 * 1024, cache = new Map(), urls = new Map();
  const chunks = id => F.collection(fs, 'data/users/' + uid + '/audio/' + id);
  const newId = () => { const a = crypto.getRandomValues(new Uint8Array(18)); return Array.from(a, b => 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'[b % 62]).join(''); };
  const audioType = (blob, opt) => (blob.type && /^audio\//.test(blob.type)) ? blob.type : ((opt && opt.type || '').replace('video/', 'audio/') || 'audio/mp4');
  async function put(id, blob, opt) {
    if (blob.size > 32 * 1024 * 1024) throw { code: 'too_large' };
    const buf = new Uint8Array(await blob.arrayBuffer()), n = Math.max(1, Math.ceil(buf.length / CH)), type = audioType(blob, opt);
    for (let i = 0; i < n; i++) fire(F.setDoc(F.doc(chunks(id), String(i).padStart(4, '0')), { i, n, type, size: buf.length, d: F.Bytes.fromUint8Array(buf.subarray(i * CH, (i + 1) * CH)) }));
    const b = new Blob([buf], { type }); cache.set(id, b); return b;
  }
  async function get(id) {
    if (cache.has(id)) return cache.get(id);
    const s = await F.getDocs(chunks(id));
    if (s.empty) throw new Error('missing');
    const parts = s.docs.map(d => d.data()).sort((a, b) => a.i - b.i);
    if (parts.length < (parts[0].n || 1)) throw new Error('incomplete');
    const b = new Blob(parts.map(p => p.d.toUint8Array()), { type: parts[0].type || 'audio/mp4' });
    cache.set(id, b); return b;
  }
  const assets = {
    upload: async (blob, opt) => { const id = newId(), b = await put(id, blob, opt); const url = URL.createObjectURL(b); urls.set(id, url); return { id, url, sizeBytes: b.size, contentType: b.type }; },
    put: (id, blob) => put(id, blob),
    get,
    has: async id => { if (cache.has(id)) return true; const s = await F.getDocs(F.query(chunks(id), F.limit(1))); return !s.empty; },
    delete: async id => { const s = await F.getDocs(chunks(id)); s.docs.forEach(d => fire(F.deleteDoc(d.ref))); cache.delete(id); return { deleted: !s.empty }; },
    list: async () => ({ assets: [], usage: {} })
  };

  // Load recordings into the players as they appear on screen.
  const hydrate = () => document.querySelectorAll('audio[data-aid]:not([data-ok])').forEach(a => {
    const id = a.dataset.aid; a.dataset.ok = '1';
    if (urls.has(id)) { a.src = urls.get(id); return; }
    get(id).then(b => { const u = URL.createObjectURL(b); urls.set(id, u); a.src = u; }).catch(() => { a.insertAdjacentHTML('afterend', '<span class="meta">This recording isn’t available offline yet.</span>'); a.remove(); });
  });
  new MutationObserver(() => hydrate()).observe(document.body, { childList: true, subtree: true });
  hydrate();

  window.__swProvide('user', userApi);
  window.__swProvide('assets', assets);
  window.__swProvide('db', db);

  // Account line + sign out, under Backup on the Songs tab.
  const acct = document.getElementById('acct');
  if (acct) {
    acct.textContent = 'Signed in as ' + (user.email || name) + ' · ';
    const b = document.createElement('button'); b.className = 'btn'; b.style.minHeight = '36px'; b.textContent = 'Sign out';
    b.onclick = async () => { await A.signOut(auth); location.reload(); };
    acct.append(b);
  }
}

main();
