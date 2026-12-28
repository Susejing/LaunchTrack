// LAUNCHTRACK — Steam · Epic Games · GOG dentro de Kino · por Susejing
// v0.1.0 «LA FUNDACIÓN» · GPL-3.0 © 2026 Susejing
//
// Tres tiendas, un solo lugar: conecta tus cuentas de Steam (QR), Epic Games
// (código de dispositivo) y GOG (enlace de Galaxy), mira tu biblioteca de
// cada una y sigue los catálogos de las tiendas (ofertas, gratis de Epic,
// más vendidos, novedades y próximo GOG) al estilo de la app de Steam de
// Android. Solo catálogo: no reproduce nada (catalogOnly); cada tarjeta
// abre la ficha propia de LaunchTrack con el enlace de su tienda.
//
// El Inicio NUNCA espera la red: se alimenta de la despensa (kino.storage)
// que dejan el botón «Actualizar» de la pantalla y el trabajo de fondo.
// La pantalla Conectar sí habla con las tiendas, con correa de tiempo.

// ── Constantes ────────────────────────────────────────────────────────────────
var LT_ID = 'launchtrack';
var LT_VERSION = '0.1.0';

// Clientes públicos de las tiendas (constantes públicas de sus propios SDK).
// Epic: cliente público del intercambio de dispositivo (api.epicgames.dev).
// GOG: cliente público de Galaxy (documentado, el que usa la app de GOG).
var LT_EPIC_BASIC = 'MzQ0NmNkNzI2OTRjNGE0NDg1ZDgxYjc3YWRiYjIxNDE6OTIwOWQ0YTVlMjVhNDU3ZmI5YjA3NDg5ZDMxM2I0MWE=';
var LT_GOG_CLIENT_ID = '46899977096215655';
var LT_GOG_CLIENT_SECRET = '9d85c43b1482497dbbce61f6e4aa173a433796eeae2ca8c5f6129f2dc4de46d9';
var LT_GOG_REDIRECT = 'https://embed.gog.com/on_login_success?';

// Llaves de la despensa (kino.storage; 256 KB, entradas con TTL).
var LT_K_SES = 'lt:ses:';        // + steam|epic|gog → { a, r, s, n, t }
var LT_K_STEAM_QR = 'lt:steam:qr';  // flujo QR de Steam pendiente (15 min)
var LT_K_EPIC_QR = 'lt:epic:qr';    // flujo de dispositivo Epic pendiente (15 min)
var LT_K_RAILS = 'lt:v1:rails';  // catálogos de tiendas (2 h)
var LT_K_LIB = 'lt:v1:lib';      // bibliotecas (6 h)
var LT_K_DIAG = 'lt:v1:diag';    // diagnóstico ligero

// ── Utilidades ────────────────────────────────────────────────────────────────
function ltLee(clave) {
  try {
    var t = kino.storage.get(clave);
    return t ? JSON.parse(t) : null;
  } catch (e) { return null; }
}
function ltGuarda(clave, valor, ttlMs) {
  try {
    if (ttlMs) kino.storage.set(clave, JSON.stringify(valor), { ttlMs: ttlMs });
    else kino.storage.set(clave, JSON.stringify(valor));
  } catch (e) { /* almacen lleno o cupo del job: se pierde esta ronda */ }
}
function ltBorra(clave) {
  try { kino.storage.remove(clave); } catch (e) { }
}
function ltAjusteTexto(clave) {
  try {
    var v = kino.config.get(clave);
    return typeof v === 'string' ? v : '';
  } catch (e) { return ''; }
}
function ltAjusteOn(clave) {
  try { return kino.config.get(clave) !== false; } catch (e) { return true; }
}

// País de tienda: el ajuste «region» manda; si está en auto, el idioma de Kino.
function ltCC() {
  var r = ltAjusteTexto('region');
  if (r && r !== 'auto') return r.toUpperCase();
  try {
    if (typeof kino.lang === 'string' && kino.lang) {
      var partes = kino.lang.split('-');
      if (partes[1] && partes[1].length === 2) return partes[1].toUpperCase();
    }
  } catch (e) { }
  return 'CO';
}

// Tarjeta de catálogo: SIEMPRE abre la ficha propia (catalogOnly no resuelve).
function ltItem(o) {
  var it = {
    id: String(o.src) + '-' + String(o.id),
    ref: JSON.stringify({ src: o.src, id: String(o.id), n: o.titulo, u: o.url || null }),
    title: o.titulo || 'Sin título',
    kind: 'movie',
    open: { screen: { route: 'detalle', args: { src: o.src, id: String(o.id), n: o.titulo, u: o.url || null } } }
  };
  if (o.poster) it.poster = o.poster;
  if (o.backdrop) it.backdrop = o.backdrop;
  if (o.resumen) it.overview = o.resumen;
  if (o.anio) it.year = o.anio;
  if (o.insignias && o.insignias.length) it.badges = o.insignias.slice(0, 3);
  if (o.generos && o.generos.length) it.genres = o.generos.slice(0, 5);
  return it;
}
function ltFila(id, titulo, items, ref) {
  var f = { id: id, title: titulo, genre: 'entretenimiento', items: (items || []).slice(0, 20) };
  if (ref) f.ref = ref;
  return f;
}

// ── Sesiones ──────────────────────────────────────────────────────────────────
function ltSesion(t) {
  var s = ltLee(LT_K_SES + t);
  return s && s.a ? s : null;
}

async function ltPost(url, encabezados, forma, tiempo) {
  var opciones = { method: 'POST', timeoutMs: tiempo || 12000, maxBytes: 500000 };
  if (encabezados) opciones.headers = encabezados;
  if (forma) opciones.body = { form: forma };
  return await kino.fetch(url, opciones);
}

async function ltJson(r, url) {
  if (!r.ok) throw kino.error('unavailable', 'La tienda no respondió (' + r.status + '): ' + url);
  return r.json();
}

// Renueva el pase de una tienda. Devuelve la sesión nueva o null si no pudo.
async function ltRefrescar(t, s) {
  try {
    if (t === 'steam') {
      var r = await ltPost('https://api.steampowered.com/IAuthenticationService/RefreshAccessToken/v1/', null, { refresh_token: s.r });
      var j = await ltJson(r, 'steam-refresh');
      if (j.response && j.response.access_token) {
        s.a = j.response.access_token;
        s.t = Date.now();
        ltGuarda(LT_K_SES + t, s);
        return s;
      }
      return null;
    }
    if (t === 'epic') {
      var r2 = await ltPost('https://api.epicgames.dev/epic/oauth/v2/token', { Authorization: 'Basic ' + LT_EPIC_BASIC }, { grant_type: 'refresh_token', refresh_token: s.r, scope: 'basic_profile' });
      var j2 = await ltJson(r2, 'epic-refresh');
      if (j2.access_token) {
        s.a = j2.access_token;
        if (j2.refresh_token) s.r = j2.refresh_token;
        if (j2.display_name) s.n = j2.display_name;
        s.t = Date.now();
        ltGuarda(LT_K_SES + t, s);
        return s;
      }
      return null;
    }
    // gog
    var r3 = await ltPost('https://auth.gog.com/token', null, { client_id: LT_GOG_CLIENT_ID, client_secret: LT_GOG_CLIENT_SECRET, grant_type: 'refresh_token', refresh_token: s.r });
    var j3 = await ltJson(r3, 'gog-refresh');
    if (j3.access_token) {
      s.a = j3.access_token;
      if (j3.refresh_token) s.r = j3.refresh_token;
      s.t = Date.now();
      ltGuarda(LT_K_SES + t, s);
      return s;
    }
    return null;
  } catch (e) {
    return null;
  }
}

// Sesión lista para usar: renueva el pase si ya está viejo (Steam y Epic
// duran ~1 h; el de GOG mucho más).
async function ltSesionViva(t) {
  var s = ltSesion(t);
  if (!s) return null;
  var vidaMs = (t === 'gog') ? 20 * 3600 * 1000 : 45 * 60 * 1000;
  if (!s.t || Date.now() - s.t > vidaMs) {
    var nueva = await ltRefrescar(t, s);
    if (nueva) return nueva;
    ltBorra(LT_K_SES + t);
    return null;
  }
  return s;
}

// ── Flujos de conexión ────────────────────────────────────────────────────────
// Steam: QR nuevo (IAuthenticationService). El teléfono escanea, la TV espera.
async function ltSteamQrIniciar() {
  var r = await ltPost('https://api.steampowered.com/IAuthenticationService/BeginAuthSessionViaQR/v1/', null, { device_friendly_name: 'Kino TV', platform_type: '3' });
  var j = await ltJson(r, 'steam-qr');
  if (!j.response || !j.response.challenge_url || !j.response.client_id) throw kino.error('unavailable', 'Steam no dio el código QR');
  ltGuarda(LT_K_STEAM_QR, {
    client_id: j.response.client_id,
    request_id: j.response.request_id,
    url: j.response.challenge_url,
    t: Date.now()
  }, 15 * 60 * 1000);
  return j.response;
}

// Steam: un ciclo de encuesta. Devuelve la sesión si ya aprobaron el QR.
async function ltSteamQrVotar(pend) {
  try {
    var r = await ltPost('https://api.steampowered.com/IAuthenticationService/PollAuthSessionStatus/v1/', null, { client_id: pend.client_id, request_id: pend.request_id });
    if (!r.ok) return null;
    var j = r.json();
    var rp = j.response || {};
    if (rp.access_token && rp.refresh_token) {
      return { a: rp.access_token, r: rp.refresh_token, s: String(rp.steamid || ''), n: '', t: Date.now() };
    }
    return null;
  } catch (e) { return null; }
}

// Epic: dispositivo nuevo (deviceAuthorization). El código se canjea en
// www.epicgames.com/activate.
async function ltEpicIniciar() {
  var r = await ltPost('https://api.epicgames.dev/epic/oauth/v2/deviceAuthorization', { Authorization: 'Basic ' + LT_EPIC_BASIC }, { });
  var j = await ltJson(r, 'epic-device');
  if (!j.device_code || !j.user_code) throw kino.error('unavailable', 'Epic no dio el código de dispositivo');
  ltGuarda(LT_K_EPIC_QR, {
    device_code: j.device_code,
    user_code: j.user_code,
    completa: j.verification_uri_complete || 'https://www.epicgames.com/activate',
    corta: j.verification_uri || 'https://www.epicgames.com/activate',
    intervalo: j.interval || 5,
    t: Date.now()
  }, 15 * 60 * 1000);
  return j;
}

// Epic: un ciclo de encuesta del dispositivo.
async function ltEpicVotar(pend) {
  try {
    var r = await ltPost('https://api.epicgames.dev/epic/oauth/v2/token', { Authorization: 'Basic ' + LT_EPIC_BASIC }, { grant_type: 'device_code', device_code: pend.device_code, scope: 'basic_profile' });
    var j = r.json();
    if (j.access_token && j.refresh_token) {
      return { a: j.access_token, r: j.refresh_token, s: String(j.account_id || ''), n: j.display_name || '', t: Date.now() };
    }
    if (j.errorCode === 'expired_token' || j.error === 'expired_token') ltBorra(LT_K_EPIC_QR);
    return null;
  } catch (e) { return null; }
}

// GOG: la persona abre el enlace de Galaxy, entra, copia el enlace final
// (embed.gog.com/on_login_success?code=...) y lo pega en Ajustes.
function ltGogUrl() {
  return 'https://auth.gog.com/auth?client_id=' + LT_GOG_CLIENT_ID
    + '&redirect_uri=' + encodeURIComponent(LT_GOG_REDIRECT)
    + '&response_type=code&layout=client2';
}

async function ltGogCanjear(enlace) {
  var m = /[?&]code=([^&\s]+)/.exec(enlace);
  if (!m) throw kino.error('invalid_request', 'El enlace no trae el código de GOG');
  var r = await ltPost('https://auth.gog.com/token', null, { client_id: LT_GOG_CLIENT_ID, client_secret: LT_GOG_CLIENT_SECRET, grant_type: 'authorization_code', code: m[1], redirect_uri: LT_GOG_REDIRECT });
  var j = await ltJson(r, 'gog-token');
  if (!j.access_token) throw kino.error('unavailable', 'GOG no dio el pase');
  var ses = { a: j.access_token, r: j.refresh_token || '', s: '', n: 'Cuenta GOG', t: Date.now() };
  // Nombre de la cuenta, si la tienda lo cuenta.
  try {
    var r2 = await kino.fetch('https://embed.gog.com/userData.json', { headers: { Authorization: 'Bearer ' + ses.a }, timeoutMs: 10000, maxBytes: 300000 });
    if (r2.ok) {
      var j2 = r2.json();
      if (j2 && j2.username) ses.n = String(j2.username);
    }
  } catch (e) { }
  ltGuarda(LT_K_SES + 'gog', ses);
  return ses;
}

// ── Catálogos de tiendas ──────────────────────────────────────────────────────
function ltEpicImagen(imgs) {
  var h = null, v = null;
  if (imgs && imgs.length) {
    for (var i = 0; i < imgs.length; i++) {
      var t = imgs[i].type || '';
      if (!h && (t === 'OfferImageWide' || t === 'DieselStoreFrontWide')) h = imgs[i].url;
      if (!v && (t === 'OfferImageTall' || t === 'DieselStoreFrontTall' || t === 'Thumbnail')) v = imgs[i].url;
    }
  }
  if (!v) v = h;
  return { horizontal: h, vertical: v };
}

function ltEpicOfertaViva(ofertas, hoy) {
  if (!ofertas) return false;
  for (var i = 0; i < ofertas.length; i++) {
    var grupo = ofertas[i].promotionalOffers || [];
    for (var k = 0; k < grupo.length; k++) {
      var o = grupo[k];
      if (!o.discountSetting || o.discountSetting.discountPercentage !== 0) continue;
      var d0 = o.startDate ? Date.parse(o.startDate) : NaN;
      var d1 = o.endDate ? Date.parse(o.endDate) : NaN;
      if (!isNaN(d0) && hoy < d0) continue;
      if (!isNaN(d1) && hoy > d1) continue;
      return true;
    }
  }
  return false;
}
function ltEpicOfertaFutura(ofertas, hoy) {
  if (!ofertas) return false;
  for (var i = 0; i < ofertas.length; i++) {
    var grupo = ofertas[i].promotionalOffers || [];
    for (var k = 0; k < grupo.length; k++) {
      var o = grupo[k];
      if (!o.discountSetting || o.discountSetting.discountPercentage !== 0) continue;
      var d0 = o.startDate ? Date.parse(o.startDate) : NaN;
      if (!isNaN(d0) && d0 > hoy) return true;
    }
  }
  return false;
}

// Gratis y próximo gratis de Epic (uno solo GET, sin llaves).
async function ltEpicGratis() {
  var cc = ltCC();
  var salida = { ahora: [], proximo: [] };
  var r = await kino.fetch('https://store-site-backend-static.ak.epicgames.com/freeGamesPromotions?locale=es&country=' + cc + '&allowCountries=' + cc, { timeoutMs: 12000, maxBytes: 1500000 });
  if (!r.ok) return salida;
  var j = r.json();
  var els = (j && j.data && j.data.Catalog && j.data.Catalog.searchStore && j.data.Catalog.searchStore.elements) ? j.data.Catalog.searchStore.elements : [];
  var hoy = Date.now();
  for (var i = 0; i < els.length; i++) {
    var e = els[i];
    var pr = e.promotions || {};
    var img = ltEpicImagen(e.keyImages);
    var slug = e.productSlug || (e.catalogNs && e.catalogNs.mappings && e.catalogNs.mappings.length && e.catalogNs.mappings[0].pageSlug) || null;
    var item = ltItem({
      src: 'epic', id: e.id, titulo: e.title || 'Epic Games',
      poster: img.vertical, backdrop: img.horizontal,
      resumen: e.description || undefined,
      insignias: ltEpicOfertaViva(pr.promotionalOffers, hoy) ? ['GRATIS'] : [],
      url: slug ? 'https://store.epicgames.com/p/' + slug : null
    });
    if (ltEpicOfertaViva(pr.promotionalOffers, hoy)) salida.ahora.push(item);
    else if (ltEpicOfertaFutura(pr.upcomingPromotionalOffers, hoy)) salida.proximo.push(item);
  }
  return salida;
}

// Steam: destacados de la tienda (ofertas, más vendidos, novedades, próximos).
function ltSteamLista(b) {
  var salida = [];
  if (!b || !b.items) return salida;
  for (var i = 0; i < b.items.length && i < 20; i++) {
    var it = b.items[i];
    var ins = [];
    if (it.discount_percent && it.discount_percent > 0) ins.push('-' + it.discount_percent + '%');
    if (it.price && it.price.final_formatted) ins.push(it.price.final_formatted);
    salida.push(ltItem({
      src: 'steam', id: it.id, titulo: it.name || ('App ' + it.id),
      poster: it.header_image || it.large_capsule_image || undefined,
      insignias: ins,
      url: 'https://store.steampowered.com/app/' + it.id
    }));
  }
  return salida;
}
async function ltSteamDestacados() {
  var cc = ltCC();
  var r = await kino.fetch('https://store.steampowered.com/api/featuredcategories/?cc=' + cc + '&l=spanish', { timeoutMs: 12000, maxBytes: 1500000 });
  var j = await ltJson(r, 'steam-destacados');
  return {
    ofertas: ltSteamLista(j.specials),
    top: ltSteamLista(j.top_sellers),
    nuevos: ltSteamLista(j.new_releases),
    prox: ltSteamLista(j.coming_soon)
  };
}

// GOG: populares (una página del filtro de la tienda).
function ltGogImagen(u) {
  if (!u) return undefined;
  if (u.indexOf('//') === 0) return 'https:' + u;
  return u;
}
async function ltGogPopulares(pagina) {
  var p = parseInt(String(pagina || '1'), 10);
  if (!p || p < 1) p = 1;
  var r = await kino.fetch('https://embed.gog.com/games/ajax/filtered?mediaType=game&sort=popularity&page=' + p + '&hideDLC=true', { timeoutMs: 12000, maxBytes: 1500000 });
  var j = await ltJson(r, 'gog-populares');
  var prods = (j && j.products) ? j.products : [];
  var salida = [];
  for (var i = 0; i < prods.length; i++) {
    var q = prods[i];
    if (!q || !q.title) continue;
    var ins = [];
    var pr = q.price || {};
    if (pr.baseAmount && pr.finalAmount && Number(pr.baseAmount) > Number(pr.finalAmount)) {
      var dto = Math.round((1 - Number(pr.finalAmount) / Number(pr.baseAmount)) * 100);
      if (dto > 0) ins.push('-' + dto + '%');
    }
    if (pr.finalAmount !== undefined && pr.finalAmount !== null && pr.symbol) ins.push(pr.symbol + ' ' + pr.finalAmount);
    salida.push(ltItem({
      src: 'gog', id: q.id, titulo: q.title,
      poster: ltGogImagen(q.image),
      insignias: ins,
      url: q.slug ? 'https://www.gog.com/en/game/' + q.slug : null
    }));
  }
  return { items: salida, next: (j && j.totalPages && p < j.totalPages) ? String(p + 1) : null };
}

// Epic: catálogo por GraphQL (silencioso si falla: la ronda sigue).
async function ltEpicBusqueda(termino, limite) {
  var gq = 'query LT { Catalog { searchStore(term: ' + JSON.stringify(termino || '') + ', limit: ' + (limite || 12) + ', locale: "es") { elements { id title description productSlug keyImages { type url } price { totalPrice { discountPrice formattedPrice } } } } } }';
  try {
    var r = await kino.fetch('https://store.epicgames.com/graphql', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: { json: { query: gq } },
      timeoutMs: 12000,
      maxBytes: 1500000
    });
    if (!r.ok) return [];
    var j = r.json();
    var els = (j && j.data && j.data.Catalog && j.data.Catalog.searchStore && j.data.Catalog.searchStore.elements) ? j.data.Catalog.searchStore.elements : [];
    var salida = [];
    for (var i = 0; i < els.length; i++) {
      var e = els[i];
      var img = ltEpicImagen(e.keyImages);
      var ins = [];
      if (e.price && e.price.totalPrice) {
        if (e.price.totalPrice.discountPrice === 0) ins.push('GRATIS');
        else if (e.price.totalPrice.formattedPrice) ins.push(e.price.totalPrice.formattedPrice);
      }
      salida.push(ltItem({
        src: 'epic', id: e.id, titulo: e.title || 'Epic Games',
        poster: img.vertical, backdrop: img.horizontal,
        resumen: e.description || undefined,
        insignias: ins,
        url: e.productSlug ? 'https://store.epicgames.com/p/' + e.productSlug : null
      }));
    }
    return salida;
  } catch (e2) {
    return [];
  }
}

// ── Búsquedas ─────────────────────────────────────────────────────────────────
async function ltSteamBusqueda(term) {
  try {
    var cc = ltCC();
    var r = await kino.fetch('https://store.steampowered.com/api/storesearch/?term=' + encodeURIComponent(term) + '&cc=' + cc + '&l=spanish', { timeoutMs: 10000, maxBytes: 800000 });
    if (!r.ok) return [];
    var j = r.json();
    var items = j.items || [];
    var salida = [];
    for (var i = 0; i < items.length && i < 12; i++) {
      var it = items[i];
      var ins = [];
      if (it.price && it.price.final_formatted) ins.push(it.price.final_formatted);
      salida.push(ltItem({
        src: 'steam', id: it.id, titulo: it.name || ('App ' + it.id),
        poster: 'https://cdn.cloudflare.steamstatic.com/steam/apps/' + it.id + '/header.jpg',
        insignias: ins,
        url: 'https://store.steampowered.com/app/' + it.id
      }));
    }
    return salida;
  } catch (e) { return []; }
}
async function ltGogBusqueda(term) {
  try {
    var r = await kino.fetch('https://embed.gog.com/games/ajax/filtered?mediaType=game&search=' + encodeURIComponent(term) + '&hideDLC=true', { timeoutMs: 10000, maxBytes: 1200000 });
    if (!r.ok) return [];
    var j = r.json();
    var prods = (j && j.products) ? j.products : [];
    var salida = [];
    for (var i = 0; i < prods.length && i < 12; i++) {
      var q = prods[i];
      if (!q || !q.title) continue;
      salida.push(ltItem({
        src: 'gog', id: q.id, titulo: q.title,
        poster: ltGogImagen(q.image),
        url: q.slug ? 'https://www.gog.com/en/game/' + q.slug : null
      }));
    }
    return salida;
  } catch (e) { return []; }
}

// ── Bibliotecas ───────────────────────────────────────────────────────────────
async function ltSteamBiblioteca(s) {
  var r = await kino.fetch('https://api.steampowered.com/IPlayerService/GetOwnedGames/v1/?access_token=' + encodeURIComponent(s.a) + '&steamid=' + s.s + '&include_appinfo=true&count=200', { timeoutMs: 15000, maxBytes: 2000000 });
  var j = await ltJson(r, 'steam-lib');
  var juegos = (j.response && j.response.games) ? j.response.games : [];
  var salida = [];
  for (var i = 0; i < juegos.length; i++) {
    var g = juegos[i];
    salida.push(ltItem({
      src: 'steam', id: g.appid, titulo: g.name || ('App ' + g.appid),
      poster: 'https://cdn.cloudflare.steamstatic.com/steam/apps/' + g.appid + '/header.jpg',
      resumen: g.playtime_forever ? ('Jugadas ' + Math.round(g.playtime_forever / 60) + ' horas') : undefined,
      url: 'https://store.steampowered.com/app/' + g.appid
    }));
  }
  return salida;
}
async function ltEpicBiblioteca(s) {
  var r = await kino.fetch('https://api.epicgames.dev/epic/entitlements/account/' + s.s + '/entitlements?start=0&count=500', { headers: { Authorization: 'Bearer ' + s.a }, timeoutMs: 15000, maxBytes: 2000000 });
  var j = await ltJson(r, 'epic-lib');
  var lista = Array.isArray(j) ? j : (j.elements || []);
  var vistos = {};
  var salida = [];
  for (var i = 0; i < lista.length && salida.length < 40; i++) {
    var e = lista[i];
    var cid = e.catalogItemId;
    if (!cid || vistos[cid]) continue;
    vistos[cid] = true;
    var nombre = String(e.entitlementName || cid).replace(/Entitlement$/i, '').replace(/Prototype$/i, '');
    salida.push(ltItem({ src: 'epic', id: cid, titulo: nombre || cid }));
  }
  return salida;
}
async function ltGogBiblioteca(s) {
  var r = await kino.fetch('https://embed.gog.com/user/data/games', { headers: { Authorization: 'Bearer ' + s.a }, timeoutMs: 15000, maxBytes: 2000000 });
  var j = await ltJson(r, 'gog-lib');
  var owned = (j && j.owned) ? j.owned : [];
  var salida = [];
  for (var i = 0; i < owned.length && i < 60; i++) {
    var g = owned[i] && owned[i].game;
    if (!g) continue;
    salida.push(ltItem({
      src: 'gog', id: g.id, titulo: g.title || 'GOG',
      poster: ltGogImagen(g.image),
      url: g.slug ? 'https://www.gog.com/en/game/' + g.slug : null
    }));
  }
  return salida;
}

// ── La despensa: catálogos y bibliotecas en storage ───────────────────────────
async function ltRefrescarCatalogos() {
  var out = { t: Date.now(), epicGratis: [], epicProximo: [], steamOfertas: [], steamTop: [], steamNuevos: [], steamProx: [], gogPop: [] };
  var t0 = Date.now();
  var rondas = await Promise.allSettled([
    ltEpicGratis(),
    ltSteamDestacados(),
    ltGogPopulares(1)
  ]);
  if (rondas[0].status === 'fulfilled' && rondas[0].value) {
    out.epicGratis = rondas[0].value.ahora;
    out.epicProximo = rondas[0].value.proximo;
  }
  if (rondas[1].status === 'fulfilled' && rondas[1].value) {
    out.steamOfertas = rondas[1].value.ofertas;
    out.steamTop = rondas[1].value.top;
    out.steamNuevos = rondas[1].value.nuevos;
    out.steamProx = rondas[1].value.prox;
  }
  if (rondas[2].status === 'fulfilled' && rondas[2].value) {
    out.gogPop = rondas[2].value.items;
  }
  ltGuarda(LT_K_RAILS, out, 2 * 3600 * 1000);
  ltGuarda(LT_K_DIAG, { t: Date.now(), ms: Date.now() - t0, fuentes: [rondas[0].status, rondas[1].status, rondas[2].status].join(',') });
  return out;
}

async function ltRefrescarBibliotecas() {
  var vieja = ltLee(LT_K_LIB);
  var out = { t: Date.now(), steam: (vieja && vieja.steam) || [], epic: (vieja && vieja.epic) || [], gog: (vieja && vieja.gog) || [] };
  var sSteam = await ltSesionViva('steam');
  var sEpic = await ltSesionViva('epic');
  var sGog = await ltSesionViva('gog');
  var rondas = await Promise.allSettled([
    sSteam ? ltSteamBiblioteca(sSteam) : Promise.resolve(null),
    sEpic ? ltEpicBiblioteca(sEpic) : Promise.resolve(null),
    sGog ? ltGogBiblioteca(sGog) : Promise.resolve(null)
  ]);
  if (rondas[0].status === 'fulfilled' && rondas[0].value) out.steam = rondas[0].value;
  if (rondas[1].status === 'fulfilled' && rondas[1].value) out.epic = rondas[1].value;
  if (rondas[2].status === 'fulfilled' && rondas[2].value) out.gog = rondas[2].value;
  ltGuarda(LT_K_LIB, out, 6 * 3600 * 1000);
  return out;
}

function ltCatalogosVencidos() {
  var r = ltLee(LT_K_RAILS);
  return !r || !r.t || (Date.now() - r.t > 2 * 3600 * 1000);
}
function ltBibliotecaVencida() {
  var l = ltLee(LT_K_LIB);
  return !l || !l.t || (Date.now() - l.t > 6 * 3600 * 1000);
}

// ── Inicio: SOLO despensa, jamás espera la red ────────────────────────────────
export async function home() {
  var rails = ltLee(LT_K_RAILS);
  var lib = ltLee(LT_K_LIB);
  var filas = [];
  if (rails) {
    if (ltAjusteOn('gratisEpic') && rails.epicGratis && rails.epicGratis.length) {
      filas.push(ltFila('epic-gratis', 'Gratis en Epic', rails.epicGratis, 'epic:gratis'));
    }
    if (rails.epicProximo && rails.epicProximo.length) {
      filas.push(ltFila('epic-proximo', 'Próximamente gratis en Epic', rails.epicProximo, 'epic:gratis'));
    }
    if (rails.steamOfertas && rails.steamOfertas.length) {
      filas.push(ltFila('steam-ofertas', 'Ofertas de Steam', rails.steamOfertas, 'steam:ofertas'));
    }
    if (rails.steamTop && rails.steamTop.length) {
      filas.push(ltFila('steam-top', 'Más vendidos en Steam', rails.steamTop, 'steam:top'));
    }
    if (rails.steamNuevos && rails.steamNuevos.length) {
      filas.push(ltFila('steam-nuevos', 'Novedades de Steam', rails.steamNuevos, 'steam:nuevos'));
    }
    if (rails.steamProx && rails.steamProx.length) {
      filas.push(ltFila('steam-prox', 'Próximamente en Steam', rails.steamProx, 'steam:prox'));
    }
    if (rails.gogPop && rails.gogPop.length) {
      filas.push(ltFila('gog-pop', 'Popular en GOG', rails.gogPop, 'gog:populares'));
    }
  }
  if (lib) {
    if (lib.steam && lib.steam.length) filas.push(ltFila('lib-steam', 'Tu biblioteca de Steam', lib.steam, 'lib:steam'));
    if (lib.epic && lib.epic.length) filas.push(ltFila('lib-epic', 'Tu biblioteca de Epic', lib.epic, 'lib:epic'));
    if (lib.gog && lib.gog.length) filas.push(ltFila('lib-gog', 'Tu biblioteca de GOG', lib.gog, 'lib:gog'));
  }
  if (!filas.length) {
    // Guía de primer día: una tarjeta que abre la pantalla de conexión.
    filas.push(ltFila('guia', 'LaunchTrack: Steam, Epic y GOG', [{
      id: 'abrir', ref: 'abrir', title: 'Conectar Steam, Epic y GOG', kind: 'movie',
      open: { screen: { route: 'conectar', args: { } } }
    }], null));
  }
  return filas;
}

// ── Ver más (browse) y búsqueda ───────────────────────────────────────────────
export async function browse(ref, cursor) {
  if (ref === 'steam:ofertas' || ref === 'steam:top' || ref === 'steam:nuevos' || ref === 'steam:prox') {
    var v = await ltSteamDestacados();
    var mapa = { 'steam:ofertas': v.ofertas, 'steam:top': v.top, 'steam:nuevos': v.nuevos, 'steam:prox': v.prox };
    return { items: mapa[ref] || [] };
  }
  if (ref === 'epic:gratis') {
    var g = await ltEpicGratis();
    return { items: g.ahora.concat(g.proximo) };
  }
  if (ref === 'epic:tienda') {
    return { items: await ltEpicBusqueda('', 40) };
  }
  if (ref === 'gog:populares') {
    var p = await ltGogPopulares(cursor);
    var pagina = { items: p.items };
    if (p.next) pagina.next = p.next;
    return pagina;
  }
  if (ref === 'lib:steam' || ref === 'lib:epic' || ref === 'lib:gog') {
    var cual = ref.split(':')[1];
    var lib = ltLee(LT_K_LIB);
    if (lib && lib[cual] && lib[cual].length) return { items: lib[cual] };
    var s = await ltSesionViva(cual);
    if (!s) return { items: [] };
    if (cual === 'steam') return { items: await ltSteamBiblioteca(s) };
    if (cual === 'epic') return { items: await ltEpicBiblioteca(s) };
    return { items: await ltGogBiblioteca(s) };
  }
  return { items: [] };
}

export async function search(query) {
  var q = query && query.q ? String(query.q).trim() : '';
  if (!q) return [];
  var rondas = await Promise.allSettled([
    ltSteamBusqueda(q),
    ltEpicBusqueda(q, 12),
    ltGogBusqueda(q)
  ]);
  var salida = [];
  for (var i = 0; i < rondas.length; i++) {
    if (rondas[i].status === 'fulfilled' && rondas[i].value) {
      salida = salida.concat(rondas[i].value.slice(0, 10));
    }
  }
  return salida.slice(0, 24);
}

// ── La pantalla Conectar ──────────────────────────────────────────────────────
function ltEstadoTexto(t) {
  var s = ltSesion(t);
  var nombre = { steam: 'Steam', epic: 'Epic Games', gog: 'GOG' }[t];
  if (s) return nombre + ': conectado' + (s.n ? ' (' + s.n + ')' : '');
  if (t === 'steam' && ltLee(LT_K_STEAM_QR)) return 'Steam: esperando que escanees el QR';
  if (t === 'epic' && ltLee(LT_K_EPIC_QR)) return 'Epic: esperando el código ' + (ltLee(LT_K_EPIC_QR).user_code || '');
  return nombre + ': sin conexión';
}

function ltFilaCuenta(t) {
  var etiqueta = { steam: 'Conectar Steam (QR)', epic: 'Conectar Epic (código)', gog: 'Iniciar sesión en GOG' }[t];
  return {
    type: 'Row', key: 'fila-' + t, children: [
      { type: 'Text', key: 'txt-' + t, text: ltEstadoTexto(t), style: 'p' },
      { type: 'ElevatedButton', key: 'btn-' + t, labelText: ltSesion(t) ? 'Refrescar' : etiqueta, onPressed: 'conectar-' + t }
    ]
  };
}

export async function screen(ctx) {
  var ruta = (ctx && ctx.route && ctx.route.route) ? String(ctx.route.route) : '';
  if (ruta === 'detalle') return ltPantallaDetalle((ctx.route && ctx.route.args) || {});
  return ltPantallaConectar();
}

function ltPantallaConectar() {
  var hijos = [];
  var qrSteam = ltLee(LT_K_STEAM_QR);
  var pendEpic = ltLee(LT_K_EPIC_QR);

  hijos.push({ type: 'Text', key: 'titulo', text: 'Tus cuentas', style: 'h2' });
  hijos.push(ltFilaCuenta('steam'));
  hijos.push(ltFilaCuenta('epic'));
  hijos.push(ltFilaCuenta('gog'));
  hijos.push({ type: 'Divider', key: 'div1' });

  if (qrSteam && qrSteam.url) {
    hijos.push({ type: 'Text', key: 'qr-t', text: 'Escanea con la app de Steam (celular):', style: 'h3' });
    hijos.push({ type: 'QrImage', key: 'qr-steam', value: String(qrSteam.url), expiresInMs: 15 * 60 * 1000, renewBeforeMs: 120000, onExpire: 'qrExpiro' });
    hijos.push({ type: 'Text', key: 'qr-ayuda', text: 'App de Steam ▸ toca el escudo o el menú ▸ Escanear código QR.', style: 'caption' });
    hijos.push({ type: 'Divider', key: 'div2' });
  }

  if (pendEpic && pendEpic.user_code) {
    hijos.push({ type: 'Text', key: 'epic-t', text: 'En www.epicgames.com/activate introduce:', style: 'h3' });
    hijos.push({ type: 'Text', key: 'epic-codigo', text: pendEpic.user_code, style: 'h1', bold: true });
    hijos.push({
      type: 'ElevatedButton', key: 'epic-abrir', labelText: 'Abrir epicgames.com/activate',
      onPressed: { go: { url: { href: String(pendEpic.completa || pendEpic.corta), title: 'Epic Games' } } }
    });
    hijos.push({ type: 'Text', key: 'epic-ayuda', text: 'Entra con tu cuenta de Epic y el código queda aprobado solo.', style: 'caption' });
    hijos.push({ type: 'Divider', key: 'div3' });
  }

  if (ltSesion('gog')) {
    hijos.push({
      type: 'TextButton', key: 'gog-relinq', labelText: 'Cómo cambiar de cuenta de GOG',
      onPressed: 'ayuda-gog'
    });
  }

  hijos.push({
    type: 'ElevatedButton', key: 'actualizar', labelText: 'Actualizar Inicio ahora',
    onPressed: 'actualizar'
  });
  hijos.push({ type: 'Text', key: 'nota', text: 'Gratis de Epic y ofertas de Steam y GOG en tu Inicio. Las bibliotecas se refrescan cada 6 horas.', style: 'caption' });

  var diag = ltLee(LT_K_DIAG);
  if (diag && diag.t) {
    var min = Math.round((Date.now() - diag.t) / 60000);
    hijos.push({ type: 'Text', key: 'diag', text: 'Último refresco de catálogos: hace ' + min + ' min (' + String(diag.fuentes || '') + ').', style: 'caption' });
  }

  var root = {
    type: 'Scaffold',
    appBar: { title: 'LaunchTrack' },
    body: { type: 'SingleChildScrollView', children: [{ type: 'Column', children: hijos }] }
  };
  // Timer de votación SOLO mientras hay un flujo pendiente.
  if (qrSteam || pendEpic) {
    root.every = { ms: 5000, event: 'votar' };
  }
  return root;
}

function ltPantallaDetalle(args) {
  var n = String(args.n || 'Título');
  var src = String(args.src || '');
  var tienda = { steam: 'Steam', epic: 'Epic Games', gog: 'GOG' }[src] || 'la tienda';
  var hijos = [];
  hijos.push({ type: 'Text', key: 'd-t', text: n, style: 'h2' });
  hijos.push({ type: 'Text', key: 'd-s', text: 'Visto en ' + tienda + ' · LaunchTrack no reproduce: búscalo en tus plugins de video.', style: 'caption' });
  if (args.u) {
    hijos.push({
      type: 'ElevatedButton', key: 'd-abrir', labelText: 'Abrir en ' + tienda,
      onPressed: { go: { url: { href: String(args.u), title: n } } }
    });
  }
  return {
    type: 'Scaffold',
    appBar: { title: 'Ficha' },
    body: { type: 'SingleChildScrollView', children: [{ type: 'Column', children: hijos }] }
  };
}

export async function screenEvent(ev) {
  var nombre = ev.name;

  // Primera apertura: alimenta la despensa solo si está vacía o vencida.
  if (nombre === 'open') {
    try {
      if (ltCatalogosVencidos()) await ltRefrescarCatalogos();
      if (ltBibliotecaVencida()) await ltRefrescarBibliotecas();
    } catch (e) { }
    return null;
  }

  if (nombre === 'votar') {
    var cambio = null;
    var qr = ltLee(LT_K_STEAM_QR);
    if (qr) {
      var ses = await ltSteamQrVotar(qr);
      if (ses) {
        ltGuarda(LT_K_SES + 'steam', ses);
        ltBorra(LT_K_STEAM_QR);
        cambio = 'Steam';
      }
    }
    if (!cambio) {
      var pend = ltLee(LT_K_EPIC_QR);
      if (pend) {
        var ses2 = await ltEpicVotar(pend);
        if (ses2) {
          ltGuarda(LT_K_SES + 'epic', ses2);
          ltBorra(LT_K_EPIC_QR);
          cambio = 'Epic Games';
        }
      }
    }
    if (cambio) {
      return { toast: '¡' + cambio + ' conectado!', state: { r: Date.now() } };
    }
    return null;
  }

  if (nombre === 'qrExpiro') {
    ltBorra(LT_K_STEAM_QR);
    return { toast: 'El QR caducó: toca Conectar Steam para uno nuevo', state: { r: Date.now() } };
  }

  if (nombre === 'conectar-steam') {
    try {
      await ltSteamQrIniciar();
      return { toast: 'QR de Steam listo: escanéalo con la app del celular', state: { r: Date.now() } };
    } catch (e) {
      return { toast: 'No pude iniciar el QR de Steam', state: { r: Date.now() } };
    }
  }

  if (nombre === 'conectar-epic') {
    try {
      var p = await ltEpicIniciar();
      return { toast: 'Código ' + p.user_code + ': ponlo en epicgames.com/activate', state: { r: Date.now() } };
    } catch (e) {
      return { toast: 'No pude iniciar el código de Epic', state: { r: Date.now() } };
    }
  }

  if (nombre === 'conectar-gog') {
    return {
      go: { url: { href: ltGogUrl(), title: 'GOG.com: entra con tu cuenta' } },
      toast: 'Después copia el enlace final y canjéalo en Ajustes'
    };
  }

  if (nombre === 'ayuda-gog') {
    return {
      toast: 'Para cambiar de cuenta: desconecta en Ajustes (borrar GOG) y vuelve a conectar',
      state: { r: Date.now() }
    };
  }

  if (nombre === 'actualizar') {
    try {
      await ltRefrescarCatalogos();
      await ltRefrescarBibliotecas();
      return { toast: 'Inicio al día: catálogos y bibliotecas frescos', state: { r: Date.now() } };
    } catch (e) {
      return { toast: 'Algo falló al refrescar; prueba otra vez', state: { r: Date.now() } };
    }
  }

  return null;
}

// ── Ajustes ───────────────────────────────────────────────────────────────────
export async function settingsStatus() {
  return {
    steamEstado: ltEstadoTexto('steam'),
    epicEstado: ltEstadoTexto('epic'),
    gogEstado: ltEstadoTexto('gog')
  };
}

export async function action(clave) {
  if (clave === 'steamAccion') {
    try {
      await ltSteamQrIniciar();
      return { message: 'QR de Steam listo: ábrelo en la pantalla de LaunchTrack y escanéalo con la app de Steam de tu celular.' };
    } catch (e) {
      return { message: 'No pude iniciar el QR de Steam (' + (e && e.code ? e.code : 'fallo') + '). Prueba otra vez.' };
    }
  }
  if (clave === 'epicAccion') {
    try {
      var p = await ltEpicIniciar();
      return { message: 'Código ' + p.user_code + ': entra en www.epicgames.com/activate (o toca Conectar Epic en la pantalla de LaunchTrack) y ponlo ahí.' };
    } catch (e) {
      return { message: 'No pude iniciar el código de Epic (' + (e && e.code ? e.code : 'fallo') + '). Prueba otra vez.' };
    }
  }
  if (clave === 'gogAccion') {
    return { message: 'Abre la pantalla de LaunchTrack y toca «Iniciar sesión en GOG»; entra con tu cuenta, copia el enlace final (empieza por embed.gog.com/on_login_success) y pégalo abajo, en «Enlace final de GOG». Luego toca «Canjear enlace GOG».' };
  }
  if (clave === 'gogCanjear') {
    var enlace = ltAjusteTexto('gogCodigo').trim();
    if (!enlace) return { message: 'Pega primero el enlace final de GOG (el que empieza por embed.gog.com/on_login_success) en el campo de arriba.' };
    try {
      await ltGogCanjear(enlace);
      return { message: '¡GOG conectado! Tu biblioteca llegará al Inicio en el próximo refresco.', clearSettings: ['gogCodigo'] };
    } catch (e) {
      return { message: 'No pude canjear el enlace (' + (e && e.code ? e.code : 'fallo') + '). Copia de nuevo el enlace completo y prueba otra vez.' };
    }
  }
  return null;
}

// ── Trabajo de fondo (schedule): 6 peticiones como máximo, una a la vez ───────
export async function job(ctx) {
  var notas = [];
  try {
    if (ltCatalogosVencidos()) {
      await ltRefrescarCatalogos();
      notas.push('catalogos');
    }
    if (ltBibliotecaVencida()) {
      await ltRefrescarBibliotecas();
      notas.push('bibliotecas');
    }
  } catch (e) {
    kino.log('launchtrack job:', e && e.code ? e.code : 'fallo');
  }
  kino.log('launchtrack job listo:', notas.join(',') || 'nada vencido');
  return null;
}
