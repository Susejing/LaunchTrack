// LAUNCHTRACK — Steam · Epic Games · GOG dentro de Kino · por Susejing
// v0.1.2 «EL ESCAPARATE» · GPL-3.0 © 2026 Susejing
//
// EL ESCAPARATE: la pantalla ya no es solo la de conectar; su pestaña Inicio
// muestra las ofertas de Steam, los más vendidos, las novedades, lo próximo,
// el gratis de Epic y lo popular de GOG con pósters, al estilo de la app de
// Steam. Cada pestaña de tienda muestra también sus filas debajo de la
// cuenta. El botón «Actualizar Inicio ahora» llena el escaparate al instante
// (la pantalla siempre lee la despensa, nunca la red).
//
// EL CÓDIGO QUE SÍ ES: en 0.1.1 el flujo de dispositivo pedía el código en
// api.epicgames.dev, el servicio nuevo de EOS, que solo acepta clientes del
// portal de desarrolladores y rechaza al cliente público del flujo de
// consolas (fortniteIOSGameClient): de ahí el «No pude iniciar el código de
// Epic». Ahora el flujo pasa por el servicio de cuentas documentado que ese
// cliente sí puede usar (client_credentials → deviceAuthorization →
// encuesta del device_code), con api.epicgames.dev como relevo si el
// veterano falla. La biblioteca de Epic sigue al servicio del token.
//
// EL PARTE HONESTO: «Actualizar Inicio ahora» y el pie de la pantalla
// reportan qué tienda respondió y cuál no (Steam OK · Epic fallo 403…), y la
// despensa avisa en el Registro si un guardado no cupo.
//
// v0.1.1 «LAS TRES PUERTAS»: tres tiendas, un solo lugar: conecta tus cuentas
// (Steam por QR o usuario y contraseña, Epic por código de dispositivo, GOG
// por navegador o usuario y contraseña), mira tu biblioteca de cada una y
// sigue los catálogos de las tiendas. Solo catálogo (catalogOnly): no
// reproduce; cada ficha abre su tienda.
//
// El Inicio NUNCA espera la red: se alimenta de la despensa (kino.storage)
// que dejan el botón «Actualizar» de la pantalla y el trabajo de fondo.
// La pantalla sí habla con las tiendas, con correa de tiempo.
// ── Constantes ────────────────────────────────────────────────────────────────
var LT_ID = 'launchtrack';
var LT_VERSION = '0.1.2';

// Clientes públicos de las tiendas (constantes públicas de sus propios SDK).
// Epic: cliente público del intercambio de dispositivo (api.epicgames.dev).
// GOG: cliente público de Galaxy (documentado, el que usa la app de GOG).
var LT_EPIC_BASIC = 'MzQ0NmNkNzI2OTRjNGE0NDg1ZDgxYjc3YWRiYjIxNDE6OTIwOWQ0YTVlMjVhNDU3ZmI5YjA3NDg5ZDMxM2I0MWE=';
// El servicio de cuentas veterano (el documentado para el cliente público del
// flujo de consolas: client_credentials → deviceAuthorization → device_code)
// y el nuevo de api.epicgames.dev como relevo si el veterano falla.
var LT_EPIC_VIEJO = 'https://account-public-service-prod.ol.epicgames.com/account/api/oauth';
var LT_EPIC_NUEVO = 'https://api.epicgames.dev/epic/oauth/v2';
var LT_GOG_CLIENT_ID = '46899977096215655';
var LT_GOG_CLIENT_SECRET = '9d85c43b1482497dbbce61f6e4aa173a433796eeae2ca8c5f6129f2dc4de46d9';
var LT_GOG_REDIRECT = 'https://embed.gog.com/on_login_success?';

// Llaves de la despensa (kino.storage; 256 KB, entradas con TTL).
var LT_K_SES = 'lt:ses:';        // + steam|epic|gog → { a, r, s, n, t }
var LT_K_STEAM_QR = 'lt:steam:qr';  // flujo QR de Steam pendiente (15 min)
var LT_K_EPIC_QR = 'lt:epic:qr';    // flujo de dispositivo Epic pendiente (15 min)
var LT_K_STEAM_GUARD = 'lt:steam:guard'; // código de Steam Guard pendiente (15 min)
var LT_K_GOG_LOGIN = 'lt:gog:login';     // segundo paso de GOG pendiente (15 min)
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
  } catch (e) {
    // El guardado falló (despensa llena, cupo del job…): que conste en el Registro.
    kino.log('launchtrack: no pude guardar ' + clave + ' (' + (e && e.code ? e.code : 'fallo') + ', ' + JSON.stringify(valor).length + ' letras)');
  }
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
      var url2 = s.servicio === 'nuevo' ? LT_EPIC_NUEVO + '/token' : LT_EPIC_VIEJO + '/token';
      var forma2 = s.servicio === 'nuevo'
        ? { grant_type: 'refresh_token', refresh_token: s.r, scope: 'basic_profile' }
        : { grant_type: 'refresh_token', refresh_token: s.r };
      var r2 = await ltPost(url2, { Authorization: 'Basic ' + LT_EPIC_BASIC }, forma2);
      var j2 = await ltJson(r2, 'epic-refresh');
      if (j2.access_token) {
        s.a = j2.access_token;
        if (j2.refresh_token) s.r = j2.refresh_token;
        if (j2.display_name || j2.displayName) s.n = j2.display_name || j2.displayName;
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
      return { a: rp.access_token, r: rp.refresh_token, s: String(rp.steamid || ''), n: String(rp.account_name || ''), t: Date.now() };
    }
    return null;
  } catch (e) { return null; }
}

// Epic: dispositivo nuevo. El cliente público del flujo de consolas vive en el
// servicio de cuentas veterano: primero una sesión de cliente
// (client_credentials), con ella el deviceAuthorization (prompt=login), y el
// código se aprueba en epicgames.com/activate. Si el veterano no responde,
// se intenta el servicio nuevo de api.epicgames.dev como relevo.
async function ltEpicIniciar() {
  var detalle = '';
  // 1) Servicio veterano: client_credentials → deviceAuthorization.
  try {
    var rc = await ltPost(LT_EPIC_VIEJO + '/token', { Authorization: 'Basic ' + LT_EPIC_BASIC }, { grant_type: 'client_credentials' });
    var jc = await ltJson(rc, 'epic-cliente');
    if (!jc.access_token) throw kino.error('unavailable', 'Epic no dio la sesión de cliente');
    var rd = await ltPost(LT_EPIC_VIEJO + '/deviceAuthorization', { Authorization: 'Bearer ' + jc.access_token }, { prompt: 'login' });
    var jd = await ltJson(rd, 'epic-device');
    if (!jd.device_code || !jd.user_code) throw kino.error('unavailable', 'Epic no dio el código de dispositivo');
    kino.log('launchtrack: epic deviceAuthorization por el servicio veterano');
    return ltEpicGuardarPendiente(jd, 'viejo');
  } catch (e1) {
    detalle = (e1 && e1.userMessage ? e1.userMessage : (e1 && e1.code ? e1.code : 'fallo'));
    kino.log('launchtrack: epic veterano falló (' + detalle + '), pruebo el nuevo');
  }
  // 2) Relevo: el servicio nuevo de EOS.
  var r = await ltPost(LT_EPIC_NUEVO + '/deviceAuthorization', { Authorization: 'Basic ' + LT_EPIC_BASIC }, { });
  var j = await ltJson(r, 'epic-device');
  if (!j.device_code || !j.user_code) throw kino.error('unavailable', 'Epic no dio el código de dispositivo (' + detalle + ')');
  kino.log('launchtrack: epic deviceAuthorization por el servicio nuevo');
  return ltEpicGuardarPendiente(j, 'nuevo');
}

function ltEpicGuardarPendiente(j, servicio) {
  var pend = {
    servicio: servicio,
    device_code: j.device_code,
    user_code: j.user_code,
    completa: j.verification_uri_complete || 'https://www.epicgames.com/activate',
    corta: j.verification_uri || 'https://www.epicgames.com/activate',
    intervalo: j.interval || 5,
    t: Date.now()
  };
  ltGuarda(LT_K_EPIC_QR, pend, 15 * 60 * 1000);
  return j;
}

// Epic: un ciclo de encuesta del dispositivo, por el servicio que lo inició.
async function ltEpicVotar(pend) {
  try {
    var url = pend.servicio === 'nuevo' ? LT_EPIC_NUEVO + '/token' : LT_EPIC_VIEJO + '/token';
    var forma = pend.servicio === 'nuevo'
      ? { grant_type: 'device_code', device_code: pend.device_code, scope: 'basic_profile' }
      : { grant_type: 'device_code', device_code: pend.device_code };
    var r = await ltPost(url, { Authorization: 'Basic ' + LT_EPIC_BASIC }, forma);
    var j = r.json();
    if (j.access_token && j.refresh_token) {
      return { a: j.access_token, r: j.refresh_token, s: String(j.account_id || ''), n: j.display_name || j.displayName || '', servicio: pend.servicio || 'viejo', t: Date.now() };
    }
    if (j.errorCode === 'expired_token' || j.error === 'expired_token' || (j.errorCode && String(j.errorCode).indexOf('not_found') !== -1)) ltBorra(LT_K_EPIC_QR);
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

// ── Entrada con usuario y contraseña: utilidades de bytes ─────────────────────
function ltUtf8(s) {
  var out = [];
  for (var i = 0; i < s.length; i++) {
    var c = s.charCodeAt(i);
    if (c < 128) out.push(c);
    else if (c < 2048) out.push(192 | (c >> 6), 128 | (c & 63));
    else if (c >= 55296 && c <= 56319 && i + 1 < s.length) {
      var c2 = s.charCodeAt(++i);
      var p = 65536 + ((c & 1023) << 10) + (c2 & 1023);
      out.push(240 | (p >> 18), 128 | ((p >> 12) & 63), 128 | ((p >> 6) & 63), 128 | (p & 63));
    } else out.push(224 | (c >> 12), 128 | ((c >> 6) & 63), 128 | (c & 63));
  }
  return out;
}
function ltBase64(bytes) {
  var A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  var out = '';
  for (var i = 0; i < bytes.length; i += 3) {
    var b0 = bytes[i];
    var b1 = i + 1 < bytes.length ? bytes[i + 1] : 0;
    var b2 = i + 2 < bytes.length ? bytes[i + 2] : 0;
    out += A[b0 >> 2] + A[((b0 & 3) << 4) | (b1 >> 4)];
    out += i + 1 < bytes.length ? A[((b1 & 15) << 2) | (b2 >> 6)] : '=';
    out += i + 2 < bytes.length ? A[b2 & 63] : '=';
  }
  return out;
}
function ltModPow(base, exp, mod) {
  var r = BigInt(1), b = base % mod;
  while (exp > BigInt(0)) {
    if (exp % BigInt(2) === BigInt(1)) r = (r * b) % mod;
    b = (b * b) % mod;
    exp = exp / BigInt(2);
  }
  return r;
}
// RSA PKCS#1 v1.5 con la llave pública que da Steam (para cifrar la contraseña).
function ltRsaClave(clave, modHex, expHex) {
  var data = ltUtf8(clave);
  var k = modHex.length >> 1;
  var relleno = k - 3 - data.length;
  if (relleno < 8) throw kino.error('invalid_request', 'La contraseña es demasiado larga para cifrarla');
  var hexMsg = '0002';
  for (var i = 0; i < relleno; i++) {
    var b = 0;
    while (b < 1 || b > 255) b = 1 + Math.floor(Math.random() * 255);
    hexMsg += (b < 16 ? '0' : '') + b.toString(16);
  }
  hexMsg += '00';
  for (var j = 0; j < data.length; j++) hexMsg += (data[j] < 16 ? '0' : '') + data[j].toString(16);
  var c = ltModPow(BigInt('0x' + hexMsg), BigInt('0x' + expHex), BigInt('0x' + modHex));
  var hexC = c.toString(16);
  while (hexC.length < k * 2) hexC = '0' + hexC;
  var bytes = [];
  for (var q = 0; q < hexC.length; q += 2) bytes.push(parseInt(hexC.substr(q, 2), 16));
  return ltBase64(bytes);
}

// ── Steam: entrada con usuario y contraseña ───────────────────────────────────
async function ltSteamPassIniciar(u, c) {
  var r0 = await kino.fetch('https://api.steampowered.com/IAuthenticationService/GetPasswordRsaPublicKey/v1/?account_name=' + encodeURIComponent(u), { timeoutMs: 12000, maxBytes: 200000 });
  var j0 = await ltJson(r0, 'steam-rsa');
  if (!j0.response || !j0.response.publickey_mod || !j0.response.publickey_exp) throw kino.error('unavailable', 'Steam no dio la llave pública');
  var enc = ltRsaClave(c, String(j0.response.publickey_mod), String(j0.response.publickey_exp));
  var r = await ltPost('https://api.steampowered.com/IAuthenticationService/BeginAuthSessionViaCredentials/v1/', null, {
    account_name: u,
    encrypted_password: enc,
    encryption_timestamp: String(j0.response.timestamp),
    remember_login: 'true',
    platform_type: '3',
    device_friendly_name: 'Kino TV',
    donotcache: String(Date.now())
  });
  var j = await ltJson(r, 'steam-login');
  var rp = j.response || {};
  if (!rp.client_id) {
    var err = rp.steamerrorcode || rp.errorcode || 0;
    if (err) throw kino.error('unavailable', 'Steam rechazó el usuario o la clave (código ' + err + ')');
    throw kino.error('unavailable', 'Steam no inició la sesión');
  }
  var tipos = (rp.allowed_confirmations || []).map(function (x) { return x && x.confirmation_type; });
  var pend = { client_id: rp.client_id, steamid: String(rp.steamid || ''), request_id: rp.request_id, t: Date.now() };
  if (tipos.indexOf(3) !== -1 || tipos.indexOf(4) !== -1) {
    pend.tipo = tipos.indexOf(4) !== -1 ? 'app' : 'email';
    pend.fase = 'codigo';
    ltGuarda(LT_K_STEAM_GUARD, pend, 15 * 60 * 1000);
    return 'codigo';
  }
  if (tipos.indexOf(5) !== -1 || tipos.indexOf(6) !== -1) {
    pend.fase = 'confirmar';
    ltGuarda(LT_K_STEAM_GUARD, pend, 15 * 60 * 1000);
    return 'confirmar';
  }
  var ses = await ltSteamPassVotar(pend);
  if (!ses) throw kino.error('unavailable', 'Steam no completó la sesión');
  return 'ok';
}
// Un ciclo de encuesta del flujo por contraseña. Devuelve la sesión si ya está lista.
async function ltSteamPassVotar(pend) {
  try {
    var r = await ltPost('https://api.steampowered.com/IAuthenticationService/PollAuthSessionStatus/v1/', null, { client_id: pend.client_id, request_id: pend.request_id });
    if (!r.ok) return null;
    var j = r.json();
    var rp = j.response || {};
    if (rp.access_token && rp.refresh_token) {
      var ses = { a: rp.access_token, r: rp.refresh_token, s: String(rp.steamid || pend.steamid || ''), n: String(rp.account_name || ''), t: Date.now() };
      ltGuarda(LT_K_SES + 'steam', ses);
      ltBorra(LT_K_STEAM_GUARD);
      return ses;
    }
    return null;
  } catch (e) { return null; }
}
// Enviar el código de Steam Guard (correo: tipo 3, móvil Steam: tipo 4).
async function ltSteamGuardCodigo(pend, codigo) {
  var r = await ltPost('https://api.steampowered.com/IAuthenticationService/UpdateAuthSessionWithSteamGuardCode/v1/', null, {
    client_id: pend.client_id,
    steamid: pend.steamid,
    code: String(codigo || '').trim().toUpperCase(),
    code_type: pend.tipo === 'app' ? '4' : '3'
  });
  if (!r.ok) return { ok: false, codigo: r.status };
  var ses = await ltSteamPassVotar(pend);
  return { ok: !!ses };
}

// ── GOG: entrada con usuario y contraseña (con posible segundo paso) ──────────
function ltGogTokenDe(html) {
  var m = /name="_token"\s+value="([^"]+)"/.exec(html) || /value="([^"]+)"\s+name="_token"/.exec(html);
  return m ? m[1] : '';
}
function ltGogAbs(url, base) {
  if (url.indexOf('http') === 0) return url;
  var m = /^https:\/\/[^/]+/.exec(base);
  var raiz = m ? m[0] : 'https://login.gog.com';
  return raiz + (url.charAt(0) === '/' ? '' : '/') + url;
}
async function ltPostManual(url, forma) {
  return await kino.fetch(url, { method: 'POST', body: { form: forma }, redirect: 'manual', timeoutMs: 15000, maxBytes: 400000 });
}
// Sigue redirecciones (a mano) hasta un destino que traiga ?code=...
async function ltGogSeguirHasta(dest) {
  var url = dest;
  for (var i = 0; i < 6; i++) {
    if (/[?&]code=/.test(url)) return url;
    var r = await kino.fetch(url, { redirect: 'manual', timeoutMs: 12000, maxBytes: 200000 });
    if (r.status >= 300 && r.status < 400 && r.headers && r.headers.location) {
      url = ltGogAbs(r.headers.location, url);
      continue;
    }
    return (r.url && /[?&]code=/.test(r.url)) ? r.url : null;
  }
  return null;
}
async function ltGogPassIniciar(u, p) {
  var r1 = await kino.fetch('https://auth.gog.com/auth?client_id=' + LT_GOG_CLIENT_ID + '&redirect_uri=' + encodeURIComponent(LT_GOG_REDIRECT) + '&response_type=code&layout=client2&fresh=1', { timeoutMs: 15000, maxBytes: 500000 });
  var ya = r1.url && /[?&]code=([^&\s]+)/.exec(r1.url);
  if (ya) { await ltGogCanjear(r1.url); return 'ok'; }
  var token = ltGogTokenDe(r1.text());
  if (!token) throw kino.error('unavailable', 'No encontré el formulario de GOG');
  var r2 = await ltPostManual('https://login.gog.com/login_check', {
    'login[username]': u,
    'login[password]': p,
    'login[remember_me]': 'on',
    _token: token
  });
  var dest = '';
  if (r2.status >= 300 && r2.status < 400 && r2.headers && r2.headers.location) dest = ltGogAbs(r2.headers.location, 'https://login.gog.com/login_check');
  else if (r2.url && /[?&]code=/.test(r2.url)) dest = r2.url;
  if (!dest) throw kino.error('unavailable', 'GOG rechazó el usuario o la clave');
  if (dest.indexOf('two_step') !== -1) {
    var r3 = await kino.fetch(dest, { timeoutMs: 15000, maxBytes: 500000 });
    var token2 = ltGogTokenDe(r3.text());
    if (!token2) throw kino.error('unavailable', 'No encontré el paso de seguridad de GOG');
    ltGuarda(LT_K_GOG_LOGIN, { token: token2, t: Date.now() }, 15 * 60 * 1000);
    return '2fa';
  }
  var codeUrl = await ltGogSeguirHasta(dest);
  if (!codeUrl) throw kino.error('unavailable', 'GOG no devolvió el código final');
  await ltGogCanjear(codeUrl);
  return 'ok';
}
async function ltGogDosPasos(pend, codigo) {
  var letras = String(codigo || '').replace(/\s+/g, '').split('');
  if (!letras.length) throw kino.error('invalid_request', 'Escribe el código de seguridad');
  var forma = { _token: pend.token };
  for (var i = 0; i < letras.length; i++) forma['second_step_authentication[token][letter_' + (i + 1) + ']'] = letras[i];
  var r = await ltPostManual('https://login.gog.com/two_step/two_step_check', forma);
  var dest = '';
  if (r.status >= 300 && r.status < 400 && r.headers && r.headers.location) dest = ltGogAbs(r.headers.location, 'https://login.gog.com/two_step/two_step_check');
  if (!dest) throw kino.error('unavailable', 'GOG rechazó el código de seguridad');
  var codeUrl = await ltGogSeguirHasta(dest);
  if (!codeUrl) throw kino.error('unavailable', 'GOG no devolvió el código final');
  await ltGogCanjear(codeUrl);
  return 'ok';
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
  var j = await ltJson(r, 'epic-gratis');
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
// Miles con punto (13123500 centavos → COL$131.235), como los lee la app.
function ltMiles(n) {
  var t = String(Math.round(n));
  var out = '';
  while (t.length > 3) {
    out = '.' + t.slice(-3) + out;
    t = t.slice(0, -3);
  }
  return t + out;
}
function ltPrecioSteam(it) {
  if (it.price && it.price.final_formatted) return String(it.price.final_formatted);
  if (it.final_price === undefined || it.final_price === null) return '';
  var val = Number(it.final_price);
  if (isNaN(val)) return '';
  if (val === 0) return 'Gratis';
  var sim = { COP: 'COL$', USD: 'US$', EUR: '€', MXN: 'MX$', ARS: 'AR$', CLP: 'CLP$' }[String(it.currency || '').toUpperCase()] || '$';
  return sim + ltMiles(val / 100);
}
function ltSteamLista(b) {
  var salida = [];
  if (!b || !b.items) return salida;
  for (var i = 0; i < b.items.length && i < 20; i++) {
    var it = b.items[i];
    var ins = [];
    if (it.discount_percent && it.discount_percent > 0) ins.push('-' + it.discount_percent + '%');
    var precio = ltPrecioSteam(it);
    if (precio) ins.push(precio);
    salida.push(ltItem({
      src: 'steam', id: it.id, titulo: it.name || ('App ' + it.id),
      poster: it.header_image || it.large_capsule_image || it.small_capsule_image || undefined,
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
  if (!s.s) {
    // Sin steamid la biblioteca no se puede pedir: honesto y visible, no mudo.
    kino.log('launchtrack: biblioteca de Steam sin steamid en la sesión');
    throw kino.error('unavailable', 'La sesión de Steam no trajo tu steamid');
  }
  var r = await kino.fetch('https://api.steampowered.com/IPlayerService/GetOwnedGames/v1/?access_token=' + encodeURIComponent(s.a) + '&steamid=' + s.s + '&include_appinfo=true&include_played_free_games=1&count=200', { timeoutMs: 15000, maxBytes: 2000000 });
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
  // El veterano sirve los derechos desde su propio servicio; el nuevo, desde EOS.
  var url = s.servicio === 'nuevo'
    ? 'https://api.epicgames.dev/epic/entitlements/account/' + s.s + '/entitlements?start=0&count=500'
    : 'https://entitlement-public-service-prod03.ol.epicgames.com/entitlement/api/account/' + s.s + '/entitlements?start=0&count=500';
  var r = await kino.fetch(url, { headers: { Authorization: 'Bearer ' + s.a }, timeoutMs: 15000, maxBytes: 2000000 });
  var j = await ltJson(r, 'epic-lib');
  var lista = Array.isArray(j) ? j : (j.elements || []);
  var vistos = {};
  var salida = [];
  for (var i = 0; i < lista.length && salida.length < 40; i++) {
    var e = lista[i];
    var cid = e.catalogItemId || e.itemId;
    if (!cid || vistos[cid]) continue;
    vistos[cid] = true;
    var nombre = String(e.entitlementName || e.entitleName || cid).replace(/Entitlement$/i, '').replace(/Prototype$/i, '');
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
  // Parte honesto: qué tienda respondió y con qué estado.
  var nombres = ['epic', 'steam', 'gog'];
  var fuentes = [];
  for (var i = 0; i < 3; i++) {
    var estado = rondas[i].status === 'fulfilled' ? 'ok' : 'fallo';
    if (estado === 'fallo') {
      var cod = rondas[i].reason && rondas[i].reason.userMessage ? rondas[i].reason.userMessage : (rondas[i].reason && rondas[i].reason.code ? rondas[i].reason.code : 'error');
      var m = /\((\d+)\)/.exec(String(cod));
      fuentes.push(nombres[i] + ':' + (m ? m[1] : 'sin respuesta'));
      kino.log('launchtrack: catálogo de ' + nombres[i] + ' falló (' + cod + ')');
    } else {
      fuentes.push(nombres[i] + ':ok');
    }
  }
  // Si la despensa no cupiera, recorta filas antes de guardar (mejor menos tarjetas que ninguna).
  var texto = JSON.stringify(out);
  if (texto.length > 150000) {
    kino.log('launchtrack: catálogos grandes (' + texto.length + ' letras), recorto filas');
    var claves = ['steamOfertas', 'steamTop', 'steamNuevos', 'steamProx', 'gogPop', 'epicGratis', 'epicProximo'];
    for (var c = 0; c < claves.length; c++) {
      if (out[claves[c]] && out[claves[c]].length) out[claves[c]] = out[claves[c]].slice(0, 10);
    }
  }
  ltGuarda(LT_K_RAILS, out, 2 * 3600 * 1000);
  ltGuarda(LT_K_DIAG, { t: Date.now(), ms: Date.now() - t0, fuentes: fuentes.join(','), letras: JSON.stringify(out).length });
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
  // Telemetría honesta: qué biblioteca respondió y cuál no (— cuando no hay conexión).
  var libs = ['steam', 'epic', 'gog'];
  for (var i = 0; i < 3; i++) {
    if (i === 0 && !sSteam) { continue; }
    if (i === 1 && !sEpic) { continue; }
    if (i === 2 && !sGog) { continue; }
    if (rondas[i].status !== 'fulfilled') {
      var codL = rondas[i].reason && rondas[i].reason.userMessage ? rondas[i].reason.userMessage : (rondas[i].reason && rondas[i].reason.code ? rondas[i].reason.code : 'error');
      kino.log('launchtrack: biblioteca de ' + libs[i] + ' falló (' + codL + ')');
    }
  }
  var textoLib = JSON.stringify(out);
  if (textoLib.length > 120000) {
    kino.log('launchtrack: bibliotecas grandes (' + textoLib.length + ' letras), recorto');
    if (out.steam && out.steam.length > 80) out.steam = out.steam.slice(0, 80);
    if (out.epic && out.epic.length > 40) out.epic = out.epic.slice(0, 40);
    if (out.gog && out.gog.length > 60) out.gog = out.gog.slice(0, 60);
  }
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
    if (ltAjusteOn('gratisEpic') && rails.epicGratis && rails.epicGratis.length) {
      filas.push(ltFila('epic-gratis', 'Gratis en Epic', rails.epicGratis, 'epic:gratis'));
    }
    if (rails.epicProximo && rails.epicProximo.length) {
      filas.push(ltFila('epic-proximo', 'Próximamente gratis en Epic', rails.epicProximo, 'epic:gratis'));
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

// ── La pantalla Conectar: una pestaña por fuente ──────────────────────────────
function ltEstadoTexto(t) {
  var s = ltSesion(t);
  var nombre = { steam: 'Steam', epic: 'Epic Games', gog: 'GOG' }[t];
  if (s) return 'Conectado' + (s.n ? ' como ' + s.n : '');
  if (t === 'steam') {
    var guard = ltLee(LT_K_STEAM_GUARD);
    if (guard && guard.fase === 'codigo') return 'Esperando tu código de Steam Guard';
    if (guard && guard.fase === 'confirmar') return 'Aprueba el ingreso desde tu app de Steam';
    if (ltLee(LT_K_STEAM_QR)) return 'Esperando que escanees el QR';
  }
  if (t === 'epic' && ltLee(LT_K_EPIC_QR)) return 'Esperando el código ' + (ltLee(LT_K_EPIC_QR).user_code || '');
  if (t === 'gog' && ltLee(LT_K_GOG_LOGIN)) return 'Esperando tu código de seguridad';
  return 'Sin conexión';
}

function ltNombre(t) {
  return { steam: 'Steam', epic: 'Epic Games', gog: 'GOG' }[t];
}

// La tarjeta de la cuenta: estado arriba, botones debajo, nada lado a lado.
function ltTarjeta(t) {
  var s = ltSesion(t);
  var hijos = [
    { type: 'Text', key: 'tt-' + t, text: ltNombre(t), style: 'h3' },
    { type: 'Text', key: 'te-' + t, text: ltEstadoTexto(t), style: 'p' }
  ];
  if (s) {
    hijos.push({ type: 'ElevatedButton', key: 'ref-' + t, labelText: 'Refrescar conexión', onPressed: 'refrescar-' + t });
    hijos.push({ type: 'TextButton', key: 'salir-' + t, labelText: 'Salir de la cuenta', onPressed: 'salir-' + t });
  } else if (t === 'steam') {
    hijos.push({ type: 'ElevatedButton', key: 'qr-' + t, labelText: 'Conectar con QR (celular)', onPressed: 'conectar-steam' });
    hijos.push({ type: 'Divider', key: 'd1-' + t });
    hijos.push({ type: 'Text', key: 'tp-' + t, text: '…o entra con tu cuenta:', style: 'caption' });
    hijos.push({
      type: 'Form', key: 'form-' + t, onSubmitted: 'steam-login',
      children: [
        { type: 'TextField', key: 'usuario', labelText: 'Usuario' },
        { type: 'TextField', key: 'clave', labelText: 'Contraseña', obscureText: true },
        { type: 'ElevatedButton', key: 'ok-' + t, labelText: 'Entrar', submit: true }
      ]
    });
  } else if (t === 'epic') {
    hijos.push({ type: 'ElevatedButton', key: 'ep-' + t, labelText: 'Conectar con código', onPressed: 'conectar-epic' });
    hijos.push({ type: 'Text', key: 'ce-' + t, text: 'Epic solo permite conectar desde su web: el código de dispositivo es la vía oficial.', style: 'caption' });
  } else {
    hijos.push({ type: 'ElevatedButton', key: 'gw-' + t, labelText: 'Entrar con el navegador', onPressed: 'conectar-gog' });
    hijos.push({ type: 'Divider', key: 'd1-' + t });
    hijos.push({ type: 'Text', key: 'tp-' + t, text: '…o entra con tu cuenta:', style: 'caption' });
    hijos.push({
      type: 'Form', key: 'form-' + t, onSubmitted: 'gog-login',
      children: [
        { type: 'TextField', key: 'usuario', labelText: 'Usuario o correo' },
        { type: 'TextField', key: 'clave', labelText: 'Contraseña', obscureText: true },
        { type: 'ElevatedButton', key: 'ok-' + t, labelText: 'Entrar', submit: true }
      ]
    });
  }
  return { type: 'Card', key: 'card-' + t, variant: 'outlined', children: [{ type: 'Column', children: hijos }] };
}

// Los flujos pendientes de la tienda (QR, código, guard, segundo paso).
function ltPendientes(t) {
  var hijos = [];
  if (t === 'steam') {
    var guard = ltLee(LT_K_STEAM_GUARD);
    if (guard && guard.fase === 'codigo') {
      hijos.push({ type: 'Card', key: 'pg-steam', variant: 'filled', children: [{ type: 'Column', children: [
        { type: 'Text', key: 'pg-t', text: 'Código de Steam Guard', style: 'h3' },
        { type: 'Text', key: 'pg-s', text: guard.tipo === 'app' ? 'Abre la app de Steam del celular y copia el código que muestra (Steam Guard).' : 'Revisa el correo de tu cuenta de Steam: te llegó un código.', style: 'p' },
        { type: 'Form', key: 'pg-form', onSubmitted: 'steam-guard', children: [
          { type: 'TextField', key: 'codigo', labelText: 'Código' },
          { type: 'ElevatedButton', key: 'pg-ok', labelText: 'Confirmar código', submit: true }
        ] }
      ] }] });
    }
    var qr = ltLee(LT_K_STEAM_QR);
    if (qr && qr.url) {
      hijos.push({ type: 'Card', key: 'pq-steam', variant: 'filled', children: [{ type: 'Column', children: [
        { type: 'Text', key: 'pq-t', text: 'Escanea con la app de Steam (celular):', style: 'h3' },
        { type: 'QrImage', key: 'qr-steam', value: String(qr.url), expiresInMs: 15 * 60 * 1000, renewBeforeMs: 120000, onExpire: 'qrExpiro' },
        { type: 'Text', key: 'pq-a', text: 'App de Steam ▸ toca el escudo o el menú ▸ Escanear código QR.', style: 'caption' }
      ] }] });
    }
  }
  if (t === 'epic') {
    var pend = ltLee(LT_K_EPIC_QR);
    if (pend && pend.user_code) {
      hijos.push({ type: 'Card', key: 'pc-epic', variant: 'filled', children: [{ type: 'Column', children: [
        { type: 'Text', key: 'pc-t', text: 'En www.epicgames.com/activate introduce:', style: 'h3' },
        { type: 'Text', key: 'pc-c', text: pend.user_code, style: 'h1', bold: true },
        { type: 'ElevatedButton', key: 'pc-abrir', labelText: 'Abrir epicgames.com/activate', onPressed: { go: { url: { href: String(pend.completa || pend.corta), title: 'Epic Games' } } } },
        { type: 'Text', key: 'pc-a', text: 'Entra con tu cuenta de Epic y el código queda aprobado solo.', style: 'caption' }
      ] }] });
    }
  }
  if (t === 'gog') {
    var gog = ltLee(LT_K_GOG_LOGIN);
    if (gog && gog.token) {
      hijos.push({ type: 'Card', key: 'p2-gog', variant: 'filled', children: [{ type: 'Column', children: [
        { type: 'Text', key: 'p2-t', text: 'Código de seguridad de GOG', style: 'h3' },
        { type: 'Text', key: 'p2-s', text: 'GOG pidió un código extra (correo o app de autenticación). Escríbelo para terminar.', style: 'p' },
        { type: 'Form', key: 'p2-form', onSubmitted: 'gog-2fa', children: [
          { type: 'TextField', key: 'codigo', labelText: 'Código de seguridad' },
          { type: 'ElevatedButton', key: 'p2-ok', labelText: 'Confirmar código', submit: true }
        ] }
      ] }] });
    }
  }
  return hijos;
}

// Pie común de cada pestaña.
// El parte de los catálogos en texto corto: «Steam OK · Epic fallo 403 · GOG OK».
function ltParteCorto(fuentes) {
  var pares = { epic: 'Epic', steam: 'Steam', gog: 'GOG' };
  var salida = [];
  if (fuentes && fuentes.split) {
    var partes = fuentes.split(',');
    for (var i = 0; i < partes.length; i++) {
      var duo = partes[i].split(':');
      var nombre = pares[duo[0]] || duo[0];
      salida.push(duo[1] === 'ok' ? nombre + ' OK' : nombre + ' fallo ' + (duo[1] || '?'));
    }
  }
  return salida.join(' · ');
}
function ltPie() {
  var hijos = [
    { type: 'Divider', key: 'pd' },
    { type: 'ElevatedButton', key: 'actualizar', labelText: 'Actualizar Inicio ahora', onPressed: 'actualizar' },
    { type: 'Text', key: 'nota', text: 'Gratis de Epic y ofertas de Steam y GOG en el Inicio. Las bibliotecas se refrescan cada 6 horas.', style: 'caption' }
  ];
  var diag = ltLee(LT_K_DIAG);
  if (diag && diag.t) {
    var min = Math.round((Date.now() - diag.t) / 60000);
    var txt = min <= 0 ? 'Catálogos hace un momento' : 'Catálogos hace ' + min + ' min';
    var parte = ltParteCorto(diag.fuentes);
    if (parte) txt += ' · ' + parte;
    hijos.push({ type: 'Text', key: 'diag', text: txt + '.', style: 'caption' });
  }
  return hijos;
}

// ── El escaparate: filas de la despensa como titleRail, por tienda o todas ──
function ltRail(id, titulo, items, ref) {
  var fila = { type: 'titleRail', key: 'rail-' + id, title: titulo, items: (items || []).slice(0, 14) };
  if (ref) fila.ref = ref;
  return fila;
}
function ltVitrina(tab) {
  var rails = ltLee(LT_K_RAILS);
  var lib = ltLee(LT_K_LIB);
  var filas = [];
  function tiene(lista) { return lista && lista.length; }
  var verGratis = ltAjusteOn('gratisEpic');
  if ((tab === 'inicio' || tab === 'steam') && rails) {
    if (tiene(rails.steamOfertas)) filas.push(ltRail('steam-ofertas', 'Ofertas de Steam', rails.steamOfertas, 'steam:ofertas'));
    if (tiene(rails.steamTop)) filas.push(ltRail('steam-top', 'Más vendidos en Steam', rails.steamTop, 'steam:top'));
    if (tiene(rails.steamNuevos)) filas.push(ltRail('steam-nuevos', 'Novedades de Steam', rails.steamNuevos, 'steam:nuevos'));
    if (tiene(rails.steamProx)) filas.push(ltRail('steam-prox', 'Próximamente en Steam', rails.steamProx, 'steam:prox'));
  }
  if ((tab === 'inicio' || tab === 'epic') && rails) {
    if (verGratis && tiene(rails.epicGratis)) filas.push(ltRail('epic-gratis', 'Gratis en Epic', rails.epicGratis, 'epic:gratis'));
    if (tiene(rails.epicProximo)) filas.push(ltRail('epic-proximo', 'Próximamente gratis en Epic', rails.epicProximo, 'epic:gratis'));
  }
  if ((tab === 'inicio' || tab === 'gog') && rails && tiene(rails.gogPop)) {
    filas.push(ltRail('gog-pop', 'Popular en GOG', rails.gogPop, 'gog:populares'));
  }
  if (lib) {
    if ((tab === 'inicio' || tab === 'steam') && tiene(lib.steam)) filas.push(ltRail('lib-steam', 'Tu biblioteca de Steam', lib.steam, 'lib:steam'));
    if ((tab === 'inicio' || tab === 'epic') && tiene(lib.epic)) filas.push(ltRail('lib-epic', 'Tu biblioteca de Epic', lib.epic, 'lib:epic'));
    if ((tab === 'inicio' || tab === 'gog') && tiene(lib.gog)) filas.push(ltRail('lib-gog', 'Tu biblioteca de GOG', lib.gog, 'lib:gog'));
  }
  return filas;
}

export async function screen(ctx) {
  var ruta = (ctx && ctx.route && ctx.route.route) ? String(ctx.route.route) : '';
  if (ruta === 'detalle') return ltPantallaDetalle((ctx.route && ctx.route.args) || {});
  return ltPantallaConectar(ctx);
}

function ltPantallaConectar(ctx) {
  var tab = (ctx && ctx.state && typeof ctx.state.tab === 'string') ? ctx.state.tab : '';
  if (tab !== 'inicio' && tab !== 'steam' && tab !== 'epic' && tab !== 'gog') {
    // Inicio por defecto; un flujo pendiente lleva a su pestaña para verse.
    var guard0 = ltLee(LT_K_STEAM_GUARD);
    tab = (guard0 || ltLee(LT_K_STEAM_QR)) ? 'steam' : (ltLee(LT_K_EPIC_QR) ? 'epic' : (ltLee(LT_K_GOG_LOGIN) ? 'gog' : 'inicio'));
  }
  var hijos = [
    {
      type: 'TabBar', key: 'tabs',
      tabs: [
        { value: 'inicio', label: 'Inicio' },
        { value: 'steam', label: 'Steam' },
        { value: 'epic', label: 'Epic' },
        { value: 'gog', label: 'GOG' }
      ],
      value: tab,
      onChanged: 'tab'
    }
  ];
  // El escaparate: filas con pósters de la despensa, arriba de todo.
  hijos = hijos.concat(ltVitrina(tab));
  if (tab === 'inicio') {
    // Si la despensa está vacía, el botón de actualizar con su banda de guía.
    if (!ltVitrina('inicio').length) {
      hijos.push({ type: 'Card', key: 'vacia', variant: 'outlined', children: [{ type: 'Column', children: [
        { type: 'Text', key: 'vacia-t', text: 'El escaparate está vacío', style: 'h3' },
        { type: 'Text', key: 'vacia-s', text: 'Toca «Actualizar Inicio ahora» (abajo) para traer las ofertas de Steam, los gratis de Epic y lo popular de GOG. Conecta cada tienda en su pestaña para ver también tu biblioteca.', style: 'p' }
      ] }] });
    }
  } else {
    hijos.push(ltTarjeta(tab));
    hijos = hijos.concat(ltPendientes(tab));
  }
  hijos = hijos.concat(ltPie());

  var root = {
    type: 'Scaffold',
    appBar: { type: 'AppBar', title: 'LaunchTrack' },
    body: { type: 'SingleChildScrollView', children: [{ type: 'Column', children: hijos }] }
  };
  // Timer de votación SOLO mientras hay un flujo pendiente.
  var guard = ltLee(LT_K_STEAM_GUARD);
  if (ltLee(LT_K_STEAM_QR) || ltLee(LT_K_EPIC_QR) || (guard && guard.fase === 'confirmar')) {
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
    appBar: { type: 'AppBar', title: 'Ficha' },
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

  // Cambio de pestaña (fuente): se recuerda en el estado de la pantalla.
  if (nombre === 'tab') {
    var nuevoTab = (ev.value !== undefined && ev.value !== null) ? String(ev.value) : (ev.arg ? String(ev.arg) : 'inicio');
    if (nuevoTab !== 'inicio' && nuevoTab !== 'steam' && nuevoTab !== 'epic' && nuevoTab !== 'gog') nuevoTab = 'inicio';
    return { state: { tab: nuevoTab, r: Date.now() } };
  }

  if (nombre === 'votar') {
    var cambio = null;
    var guard = ltLee(LT_K_STEAM_GUARD);
    if (guard && guard.fase === 'confirmar') {
      var sesG = await ltSteamPassVotar(guard);
      if (sesG) cambio = 'Steam';
    }
    if (!cambio) {
      var qr = ltLee(LT_K_STEAM_QR);
      if (qr) {
        var ses = await ltSteamQrVotar(qr);
        if (ses) {
          ltGuarda(LT_K_SES + 'steam', ses);
          ltBorra(LT_K_STEAM_QR);
          cambio = 'Steam';
        }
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
    return { toast: 'El QR caducó: toca Conectar con QR para uno nuevo', state: { r: Date.now() } };
  }

  if (nombre === 'conectar-steam') {
    try {
      await ltSteamQrIniciar();
      return { toast: 'QR de Steam listo: escanéalo con la app del celular', state: { r: Date.now() } };
    } catch (e) {
      return { toast: 'No pude iniciar el QR de Steam', state: { r: Date.now() } };
    }
  }

  // Entrada de Steam con usuario y contraseña.
  if (nombre === 'steam-login') {
    var v = (ev.value && typeof ev.value === 'object') ? ev.value : {};
    var us = String(v.usuario || '').trim();
    var cl = String(v.clave || '');
    if (!us || !cl) return { toast: 'Escribe usuario y contraseña', state: { r: Date.now() } };
    try {
      var fase = await ltSteamPassIniciar(us, cl);
      if (fase === 'codigo') return { toast: 'Steam pidió un código de Steam Guard: escríbelo abajo', state: { r: Date.now() } };
      if (fase === 'confirmar') return { toast: 'Aprueba el ingreso desde tu app de Steam', state: { r: Date.now() } };
      return { toast: '¡Steam conectado!', state: { r: Date.now() } };
    } catch (e) {
      var msj = e && e.userMessage ? e.userMessage : (e && e.code ? e.code : 'fallo');
      return { toast: 'No pude entrar: ' + msj, state: { r: Date.now() } };
    }
  }

  // El código de Steam Guard (correo o móvil).
  if (nombre === 'steam-guard') {
    var pendG = ltLee(LT_K_STEAM_GUARD);
    if (!pendG) return { toast: 'No hay ningún código pendiente: entra de nuevo', state: { r: Date.now() } };
    var vc = (ev.value && typeof ev.value === 'object') ? ev.value : {};
    try {
      var res = await ltSteamGuardCodigo(pendG, vc.codigo);
      if (res.ok) return { toast: '¡Steam conectado!', state: { r: Date.now() } };
      return { toast: 'Steam no aceptó el código: revisa y prueba otra vez', state: { r: Date.now() } };
    } catch (e) {
      return { toast: 'No pude validar el código: prueba otra vez', state: { r: Date.now() } };
    }
  }

  if (nombre === 'conectar-epic') {
    try {
      var p = await ltEpicIniciar();
      return { toast: 'Código ' + p.user_code + ': ponlo en epicgames.com/activate', state: { r: Date.now() } };
    } catch (e) {
      var msjE = e && e.userMessage ? e.userMessage : (e && e.code ? e.code : 'fallo');
      kino.log('launchtrack: iniciar Epic falló (' + msjE + ')');
      return { toast: 'No pude iniciar el código de Epic (' + msjE + ')', state: { r: Date.now() } };
    }
  }

  if (nombre === 'conectar-gog') {
    return {
      go: { url: { href: ltGogUrl(), title: 'GOG.com: entra con tu cuenta' } },
      toast: 'Después copia el enlace final y canjéalo en Ajustes'
    };
  }

  // Entrada de GOG con usuario y contraseña.
  if (nombre === 'gog-login') {
    var vg = (ev.value && typeof ev.value === 'object') ? ev.value : {};
    var ug = String(vg.usuario || '').trim();
    var cg = String(vg.clave || '');
    if (!ug || !cg) return { toast: 'Escribe usuario y contraseña', state: { r: Date.now() } };
    try {
      var faseG = await ltGogPassIniciar(ug, cg);
      if (faseG === '2fa') return { toast: 'GOG pidió un código de seguridad: escríbelo abajo', state: { r: Date.now() } };
      return { toast: '¡GOG conectado!', state: { r: Date.now() } };
    } catch (e) {
      var msjG = e && e.userMessage ? e.userMessage : (e && e.code ? e.code : 'fallo');
      return { toast: 'No pude entrar: ' + msjG, state: { r: Date.now() } };
    }
  }

  // El segundo paso de GOG (código de seguridad).
  if (nombre === 'gog-2fa') {
    var pendGog = ltLee(LT_K_GOG_LOGIN);
    if (!pendGog) return { toast: 'No hay ningún código pendiente: entra de nuevo', state: { r: Date.now() } };
    var v2 = (ev.value && typeof ev.value === 'object') ? ev.value : {};
    try {
      await ltGogDosPasos(pendGog, v2.codigo);
      return { toast: '¡GOG conectado!', state: { r: Date.now() } };
    } catch (e) {
      var msj2 = e && e.userMessage ? e.userMessage : (e && e.code ? e.code : 'fallo');
      return { toast: 'No pude validar el código: ' + msj2, state: { r: Date.now() } };
    }
  }

  if (nombre === 'refrescar-steam' || nombre === 'refrescar-epic' || nombre === 'refrescar-gog') {
    var t = nombre.split('-')[1];
    var s = ltSesion(t);
    if (!s) return { toast: 'No hay conexión que refrescar', state: { r: Date.now() } };
    var nueva = await ltRefrescar(t, s);
    if (nueva) return { toast: 'Conexión de ' + ltNombre(t) + ' al día', state: { r: Date.now() } };
    ltBorra(LT_K_SES + t);
    return { toast: 'La sesión de ' + ltNombre(t) + ' venció: conéctate de nuevo', state: { r: Date.now() } };
  }

  if (nombre === 'salir-steam' || nombre === 'salir-epic' || nombre === 'salir-gog') {
    var ts = nombre.split('-')[1];
    ltBorra(LT_K_SES + ts);
    if (ts === 'steam') { ltBorra(LT_K_STEAM_QR); ltBorra(LT_K_STEAM_GUARD); }
    if (ts === 'epic') ltBorra(LT_K_EPIC_QR);
    if (ts === 'gog') ltBorra(LT_K_GOG_LOGIN);
    return { toast: 'Saliste de ' + ltNombre(ts), state: { r: Date.now() } };
  }

  if (nombre === 'actualizar') {
    try {
      await ltRefrescarCatalogos();
      await ltRefrescarBibliotecas();
      var diag = ltLee(LT_K_DIAG);
      var parte = diag ? ltParteCorto(diag.fuentes) : '';
      var toast = 'Inicio al día: catálogos y bibliotecas frescos';
      if (parte && parte.indexOf('fallo') !== -1) toast = 'Refrescado, pero: ' + parte;
      return { toast: toast, state: { r: Date.now() } };
    } catch (e) {
      kino.log('launchtrack: actualizar falló (' + (e && e.userMessage ? e.userMessage : (e && e.code ? e.code : 'fallo')) + ')');
      return { toast: 'Algo falló al refrescar; mira el Registro y prueba otra vez', state: { r: Date.now() } };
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
      var msjEA = e && e.userMessage ? e.userMessage : (e && e.code ? e.code : 'fallo');
      kino.log('launchtrack: epicAccion falló (' + msjEA + ')');
      return { message: 'No pude iniciar el código de Epic (' + msjEA + '). Prueba otra vez desde la pantalla de LaunchTrack.' };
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

