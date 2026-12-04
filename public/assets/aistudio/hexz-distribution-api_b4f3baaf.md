# Hexz Distribution · API v1

URL base: `https://distribution.hexzrecargas.com/api/v1`

Documento generado el 2026-12-02. Los ejemplos van en Node.js, Python, PHP, cURL.

## Índice

- [Integración](#intro)
- [Autenticación](#auth)
- [Permisos](#permisos)
- [Límites](#limites)
- [Errores](#errores)
- [Rutas](#endpoints)
- [Estados](#estados)
- [Webhooks](#webhooks)
- [IA (MCP)](#mcp)
- [Likes de Free Fire](#likes)
- [Sandbox](#sandbox)

<a id="intro"></a>
## Integración

Servidor a servidor, JSON de ida y de vuelta. Con tu llave lees el catálogo y el saldo, creas pedidos y consultas su estado sin abrir el portal.

La llave va siempre en tu servidor, nunca en el navegador ni en una app: autoriza a gastar tu saldo. La API no admite CORS, no lee la llave de la URL y solo acepta HTTPS.

Empieza con una llave de pruebas (hxd_test_…): usa saldo simulado, no genera cargos reales y responde igual que una llave real.

1. `GET /health` · ¿Hay servicio? (sin llave)
2. `GET /ping` · ¿Mi llave sirve?
3. `GET /catalog` · Guarda una copia (cada 15 minutos alcanza)
4. `GET /balance` · Lo disponible
5. `POST /player/validate` · Opcional: comprueba el ID antes de cobrarle a tu cliente
6. `POST /orders` · Con Idempotency-Key. Devuelve 201 y el id del pedido
7. `GET /orders/{id}` · Hasta completed, partially_completed o failed
8. `GET /orders/{id}/codes` · Solo si delivered_count > 0 (PIN y gift cards)

<a id="auth"></a>
## Autenticación

Cada llave es hxd_live_<id>_<secreto> (real) o hxd_test_<id>_<secreto> (sandbox). Se muestra una sola vez: guardamos solo una huella, igual que una contraseña.

Forma simple: Authorization: Bearer hxd_live_…

Forma firmada (recomendada; obligatoria si marcas «solo firmadas»): el secreto no viaja. Cada petición lleva X-Hexz-Key (hxd_live_<id>, sin el secreto), X-Hexz-Timestamp (segundos Unix), X-Hexz-Nonce (de 16 a 64 caracteres A-Z a-z 0-9 _ -, distinto en cada petición) y X-Hexz-Signature: HMAC-SHA256 en hexadecimal, con el secreto, de: timestamp + "\n" + nonce + "\n" + MÉTODO + "\n" + ruta con su consulta (p. ej. /api/v1/orders?limit=10) + "\n" + sha256 en hexadecimal del cuerpo crudo (de un cuerpo vacío si es GET). El secreto son los 43 caracteres del final de tu llave, lo que va después de hxd_live_<id>_; puede llevar _ o -, así que no la cortes en el último _.

Una firma vale 5 minutos y un nonce no se acepta dos veces: una petición capturada no se puede repetir.

Todos los fallos de llave son el mismo 401 invalid_api_key (no se puede usar la API para adivinar llaves). En el portal, en cada llave, ves los últimos rechazos con su motivo.

IPs permitidas: si le pones IPs o rangos (CIDR) a una llave, desde otra IP responde 403 ip_not_allowed con la IP que vimos.

### La función hexz() con la firma (todos los ejemplos la usan)

**Node.js**

```javascript
import { createHmac, createHash, randomUUID } from 'node:crypto';

const KEY_ID = 'hxd_live_xxxxxxxxxxxx';   // la parte pública de tu llave
const SECRET = process.env.HEXZ_SECRET;    // los 43 caracteres del final de tu llave

async function hexz(method, path, body, idem) {
  const raw = body ? JSON.stringify(body) : '';
  const ts = String(Math.floor(Date.now() / 1000));
  const nonce = randomUUID().replace(/-/g, '');
  const base = [ts, nonce, method, path, createHash('sha256').update(raw).digest('hex')].join('\n');
  const sig = createHmac('sha256', SECRET).update(base).digest('hex');
  const r = await fetch('https://distribution.hexzrecargas.com' + path, { method, body: raw || undefined, headers: {
    'Content-Type': 'application/json', 'X-Hexz-Key': KEY_ID, 'X-Hexz-Timestamp': ts,
    'X-Hexz-Nonce': nonce, 'X-Hexz-Signature': sig,
    ...(idem ? { 'Idempotency-Key': idem } : {}) } });
  return r.json();
}
```

**Python**

```python
import hashlib, hmac, json, os, time, uuid, urllib.request

KEY_ID = 'hxd_live_xxxxxxxxxxxx'
SECRET = os.environ['HEXZ_SECRET'].encode()

def hexz(method, path, body=None, idem=None):
    raw = json.dumps(body).encode() if body is not None else b''
    ts, nonce = str(int(time.time())), uuid.uuid4().hex
    base = '\n'.join([ts, nonce, method, path, hashlib.sha256(raw).hexdigest()]).encode()
    sig = hmac.new(SECRET, base, hashlib.sha256).hexdigest()
    h = {'Content-Type': 'application/json', 'X-Hexz-Key': KEY_ID, 'X-Hexz-Timestamp': ts, 'X-Hexz-Nonce': nonce, 'X-Hexz-Signature': sig}
    if idem: h['Idempotency-Key'] = idem
    req = urllib.request.Request('https://distribution.hexzrecargas.com' + path, data=raw or None, method=method, headers=h)
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.load(r)
```

**PHP**

```php
<?php
function hexz($method, $path, $body = null, $idem = null) {
  $keyId = 'hxd_live_xxxxxxxxxxxx'; $secret = getenv('HEXZ_SECRET');
  $raw = $body === null ? '' : json_encode($body);
  $ts = (string) time(); $nonce = bin2hex(random_bytes(16));
  $sig = hash_hmac('sha256', implode("\n", [$ts, $nonce, $method, $path, hash('sha256', $raw)]), $secret);
  $h = ['Content-Type: application/json', "X-Hexz-Key: $keyId", "X-Hexz-Timestamp: $ts", "X-Hexz-Nonce: $nonce", "X-Hexz-Signature: $sig"];
  if ($idem) $h[] = "Idempotency-Key: $idem";
  $c = curl_init('https://distribution.hexzrecargas.com' . $path);
  curl_setopt_array($c, [CURLOPT_CUSTOMREQUEST => $method, CURLOPT_HTTPHEADER => $h, CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 30]);
  if ($raw !== '') curl_setopt($c, CURLOPT_POSTFIELDS, $raw);
  return json_decode(curl_exec($c), true);
}
```

**cURL**

```bash
# La forma simple: la llave entera como Bearer (en tu servidor, nunca en el navegador).
export HEXZ_KEY='hxd_live_xxxxxxxxxxxx_tusecreto'

curl 'https://distribution.hexzrecargas.com/api/v1/ping' -H "Authorization: Bearer $HEXZ_KEY"

# Firmada (si la llave es «solo firmadas»), con openssl:
TS=$(date +%s); NONCE=$(openssl rand -hex 16); RUTA='/api/v1/ping'
CUERPO_SHA=$(printf '' | openssl dgst -sha256 | sed 's/^.* //')
FIRMA=$(printf '%s\n%s\n%s\n%s\n%s' "$TS" "$NONCE" GET "$RUTA" "$CUERPO_SHA" | openssl dgst -sha256 -hmac "$HEXZ_SECRET" | sed 's/^.* //')
curl 'https://distribution.hexzrecargas.com'"$RUTA" -H "X-Hexz-Key: hxd_live_xxxxxxxxxxxx" -H "X-Hexz-Timestamp: $TS" -H "X-Hexz-Nonce: $NONCE" -H "X-Hexz-Signature: $FIRMA"
```

<a id="permisos"></a>
## Permisos

| Permiso | Habilita | Si se filtra |
| --- | --- | --- |
| catalog:read | GET /catalog, POST /player/validate | Lectura del catálogo y los precios. |
| balance:read | GET /balance | Lectura del saldo. |
| orders:read | GET /orders, GET /orders/{id}, GET /webhooks… | Lectura de los pedidos (sin códigos). |
| orders:write | POST /orders, POST /webhooks/test | Crea pedidos con tu saldo. Es el permiso más delicado. |
| codes:read | GET /orders/{id}/codes | Muestra los códigos de los pedidos. Desmarcado por defecto. |

<a id="limites"></a>
## Límites

Cada respuesta trae X-RateLimit-Limit y X-RateLimit-Remaining. Al pasarte: 429 rate_limited con Retry-After.

Para volumen alto: reutiliza las conexiones (keep-alive), manda los pedidos en paralelo con una Idempotency-Key distinta cada uno y, en vez de preguntar por cada pedido cada segundo, usa los webhooks (order.completed y los demás) para enterarte al momento.

| Límite | Alcance |
| --- | --- |
| 30.000 / minuto | por llave, rutas de lectura |
| 15.000 / minuto | por llave, POST /orders |
| 600 / minuto | por cuenta, POST /player/validate |
| 60.000 / minuto | por IP, antes de comprobar la llave |
| 20 llaves inválidas en 5 min | la IP queda fuera 15 minutos (429 ip_temporarily_blocked) |

<a id="errores"></a>
## Errores

Todos los errores tienen la misma forma. Programa contra code, no contra el texto. Guarda request_id: es lo que nos permite encontrar tu petición.

Si recibes 502, 503 o 504 sin este cuerpo JSON (el servidor reiniciándose unos segundos, o la red), o la conexión se corta sin respuesta, el pedido puede no haberse creado: vuelve a mandarlo con la MISMA Idempotency-Key. Si sí se creó, recibes el mismo pedido y no se cobra dos veces. En el portal, Llaves API › Registro de la API, ves cada pedido que llegó y cada error.

alternatives (1.36.1): en el Pase Booyah por existencias, el Token EVO y la Caja EVO de Free Fire, un error de región (wrong_region) o de existencias (out_of_stock o insufficient_stock: desde «en cola hasta que haya» ya no salen en estos productos, que esperan existencias; mira POST /orders) trae además alternatives: lo de la otra región que se puede pedir ahora, cada uno con field (la línea), product_id, name, region, price (tu precio), currency, available_stock e in_stock. Solo sale si la región de la cuenta del jugador no se supo (si se sabe, la otra región no le sirve: vacío). Vacío si no hay; en los demás productos no viene.

| HTTP | code | ¿Reintentar? |
| --- | --- | --- |
| 400 | invalid_request / invalid_json | No, sin corregir. Un campo desconocido también es 400. |
| 401 | invalid_api_key | No |
| 403 | insufficient_scope / ip_not_allowed | No |
| 404 | not_found / route_not_found | No |
| 409 | insufficient_balance / insufficient_stock / out_of_stock | Sí, después de recargar / más tarde |
| 413 | payload_too_large | No (máx. 16 KB) |
| 415 | unsupported_media_type | No (Content-Type: application/json) |
| 422 | idempotency_key_reused | No: usa una llave nueva |
| 429 | rate_limited / ip_temporarily_blocked | Sí, tras Retry-After |
| 500 | internal_error | Sí, con espera creciente y la MISMA Idempotency-Key |
| 503 | maintenance_mode | Sí, más tarde (la misma Idempotency-Key no duplica nada) |

### Forma

```json
{
  "error": {
    "code": "invalid_request",
    "message": "The request could not be processed as specified.",
    "message_es": "El cuerpo o los parámetros no cumplen el contrato.",
    "request_id": "8f3a1c2e-…",
    "fields": [{ "field": "items[0].quantity", "reason": "max_1" }]
  }
}
```

<a id="endpoints"></a>
## Rutas

### GET /api/v1/health

Permiso: `sin llave`

Comprobación de vida.

**Node.js**

```javascript
const r = await fetch('https://distribution.hexzrecargas.com/api/v1/health').then(x => x.json());
console.log(r);
```

**Python**

```python
import json, urllib.request
print(json.load(urllib.request.urlopen('https://distribution.hexzrecargas.com/api/v1/health')))
```

**PHP**

```php
<?php
print_r(json_decode(file_get_contents('https://distribution.hexzrecargas.com/api/v1/health'), true));
```

**cURL**

```bash
curl 'https://distribution.hexzrecargas.com/api/v1/health'
```

**Respuesta**

```json
{ "status": "ok", "request_id": "…" }
```

### GET /api/v1/ping

Permiso: `cualquiera`

Confirma que tu llave sirve.

**Node.js**

```javascript
const r = await hexz('GET', '/api/v1/ping');
console.log(r);
```

**Python**

```python
r = hexz('GET', '/api/v1/ping')
print(r)
```

**PHP**

```php
<?php
$r = hexz('GET', '/api/v1/ping');
print_r($r);
```

**cURL**

```bash
curl 'https://distribution.hexzrecargas.com/api/v1/ping' \
  -H "Authorization: Bearer $HEXZ_KEY"
```

**Respuesta**

```json
{ "ok": true, "request_id": "…" }
```

### GET /api/v1/catalog

Permiso: `catalog:read`

Tus productos con TU precio del momento. Los importes viajan como texto con 4 decimales exactos (sin redondear): súmalos con una librería decimal, no con parseFloat. family_id es el juego o la plataforma (sus regiones van en region): agrupa por él. region es un código (LATAM, US, BR, NA, GLOBAL, EU, MX, TR, ID, MY, PH, VN, MENA…): un producto sirve solo en cuentas de esa región. Vienen ordenados (Free Fire, Blood Strike y después por nombre). section es la sección en la que sale en el portal: recharge (la moneda del juego), evo (cajas, tokens y acceso EVO de Free Fire; desde la 1.30.0, antes en pass), pass (tarjetas, membresías, pases y paquetes), pin o gift_card; lo mismo de dos proveedores sale una sola vez, al mejor precio. target_schema dice qué datos pide cada producto (text o select). logo_url es el logo del juego (o null). Los precios pueden cambiar con el costo: guarda una copia y vuelve a leerla cada pocos minutos; al pedir, se cobra el precio de ese momento. Sin parámetros devuelve todo, como siempre. Opcionales (se pueden juntar): family=<family_id>; region=LATAM; section=recharge, evo, pass, pin o gift_card; q=<texto> (busca en el nombre, el juego y el sku); updated_since=<fecha ISO 8601 o segundos Unix> (solo lo que cambió de datos o de precio después); fields=product_id,name,price (solo esos campos; product_id va siempre); limit=1 a 1000 (por páginas: la respuesta trae pagination con limit, total y next_cursor; pide la siguiente con ?cursor=<next_cursor> y los mismos filtros, hasta que next_cursor sea null). Cada respuesta trae ETag: mándalo en If-None-Match y, si nada cambió, recibes 304 sin cuerpo. Con Accept-Encoding: gzip, lo grande llega comprimido. Si solo vendes unos juegos, pide solo esos (family o region): es más rápido para ti y para nosotros. Existencias (1.35.0): in_stock dice si se puede pedir ahora y ya tiene en cuenta min_quantity (con menos existencias que el mínimo, false); available_stock dice cuántas quedan (null = sin límite) y status es active u out_of_stock. Lo que se vende por existencias (como las cajas y los tokens EVO y el Pase Booyah por existencias de Free Fire) ya no desaparece al agotarse: sigue en la lista con in_stock: false, available_stock: 0 y status: out_of_stock, y vuelve a in_stock: true en cuanto hay. Pedirlo da 409 out_of_stock, salvo en el Pase Booyah por existencias, el Token EVO y la Caja EVO (1.36.1): ahí el pedido se acepta y espera existencias (mira POST /orders). Si prefieres no recibirlo, pide out_of_stock=hide (se quita antes de partir en páginas, así total y next_cursor ya vienen sin eso) o elígelo para siempre en el portal, en Configuración › Productos agotados en tu API; out_of_stock=show manda sobre lo que elegiste. stock_by_region: en el Pase Booyah por existencias, los Tokens EVO y las Cajas EVO de Free Fire de LATAM y US, las existencias de las dos regiones, cada una con su product_id, available_stock e in_stock (null si esa región no está en tu catálogo); en todo lo demás, null. Artículo único (1.36.1): el Pase Booyah por existencias, el Token EVO y la Caja EVO de Free Fire salen UNA vez, con el product_id de siempre (el de LATAM) y el nombre sin región, y sirven a cuentas de SUR y de US. available_stock es la suma de lo que se puede vender ahora en las dos regiones (cada una con su mínimo), in_stock y status dicen active si alguna puede vender y out_of_stock solo si ninguna, max_quantity es el mayor tope de las que pueden y stock_by_region trae las dos (LATAM es SUR, y US). Cada pedido va solo a la región de la cuenta del jugador (mira POST /orders). El product_id de US sigue valiendo como el mismo artículo (pedidos y comprobación del ID), pero ya no sale aparte; con region=US el artículo también sale. Sirve para enseñar en tu tienda el stock de cada región; con region=LATAM igual trae lo de US, y vale en fields.

**Node.js**

```javascript
const r = await hexz('GET', '/api/v1/catalog');
console.log(r);
```

**Python**

```python
r = hexz('GET', '/api/v1/catalog')
print(r)
```

**PHP**

```php
<?php
$r = hexz('GET', '/api/v1/catalog');
print_r($r);
```

**cURL**

```bash
curl 'https://distribution.hexzrecargas.com/api/v1/catalog' \
  -H "Authorization: Bearer $HEXZ_KEY"
```

**Respuesta**

```json
{
  "items": [{
    "product_id": "2f0e…", "sku": "FF-LATAM-110", "name": "Free Fire 110 Diamantes",
    "family_id": "free-fire", "family_name": "Free Fire", "region": "LATAM", "type": "recharge", "section": "recharge",
    "price": "0.9500", "currency": "USD", "requires_target": true, "target_fields": ["player_id"],
    "target_schema": [{ "key": "player_id", "label": "ID de jugador", "type": "text", "format": "digits", "min_length": 6, "max_length": 14 }],
    "max_quantity": 1, "min_quantity": 1, "accepts_gift_message": false, "in_stock": true, "available_stock": null, "stock_by_region": null, "status": "active",
    "updated_at": "…", "price_updated_at": "…", "logo_url": "https://distribution.hexzrecargas.com/logos/freefire.webp"
  }, {
    "product_id": "9b41…", "name": "Free Fire Caja EVO", "region": "LATAM", "section": "evo", "price": "0.5500", …,
    "max_quantity": 500, "min_quantity": 1, "accepts_gift_message": true, "in_stock": true, "available_stock": 50,
    "stock_by_region": {
      "LATAM": { "product_id": "9b41…", "available_stock": 50, "in_stock": true },
      "US": { "product_id": "c7d2…", "available_stock": 0, "in_stock": false }
    },
    "status": "active", …
  }]
}

GET /api/v1/catalog?out_of_stock=hide
→ 200 { "items": [ … only in_stock: true … ] }

GET /api/v1/catalog?family=free-fire&region=LATAM&fields=product_id,name,price,in_stock&limit=200
→ 200 { "items": [ … ], "pagination": { "limit": 200, "total": 64, "next_cursor": null } }

GET /api/v1/catalog
If-None-Match: W/"3q2+7w…"
→ 304 Not Modified
```

### GET /api/v1/balance

Permiso: `balance:read`

available_balance es tu saldo: lo que has cargado y no has gastado. held_balance es lo retenido por pedidos en curso. Si tu cuenta tiene crédito, available_balance baja de 0 cuando se acaba lo cargado y pides a crédito, y lo que recargas paga primero lo que debes; vienen además balance (lo mismo), credit_limit, credit_used (lo que debes) y credit_available (lo que aún puedes pedir en negativo).

**Node.js**

```javascript
const r = await hexz('GET', '/api/v1/balance');
console.log(r);
```

**Python**

```python
r = hexz('GET', '/api/v1/balance')
print(r)
```

**PHP**

```php
<?php
$r = hexz('GET', '/api/v1/balance');
print_r($r);
```

**cURL**

```bash
curl 'https://distribution.hexzrecargas.com/api/v1/balance' \
  -H "Authorization: Bearer $HEXZ_KEY"
```

**Respuesta**

```json
{ "available_balance": "470.0000", "held_balance": "30.0000", "total_balance": "500.0000", "currency": "USD" }
```

### POST /api/v1/player/validate

Permiso: `catalog:read`

Comprueba el ID antes de cobrarle a tu cliente: el formato y, en los juegos que lo permiten (la mayoría de las recargas directas), que la cuenta exista, con el nombre del jugador en player.name (puede venir null) y la región de la cuenta en player.region cuando se sabe (en Free Fire, SAC, NA, US, BR o EU; en otros juegos, cuando la cuenta es de otra región que la del producto, con expected_regions; null si no se sabe). Siempre contesta 200. Lee status: valid, invalid (reason: invalid_format, player_not_found o wrong_region, que es una cuenta de otra región que la del producto, con player.region y expected_regions) o unverified (reason: not_supported, could_not_check, busy_try_again o checking; ninguno es un «no existe»). Con checking la comprobación sigue en curso: vuelve a llamar con los mismos datos pasados retry_after segundos (lo dice también la cabecera Retry-After); casi siempre está en menos de 30 segundos. No cobra ni reserva nada y un pedido nunca espera a esta comprobación. Lo ya comprobado se recuerda 30 minutos (10 minutos lo que no existe) y no cuenta para tus topes; las comprobaciones nuevas tienen un tope por minuto y otro por día por cuenta (pasados, busy_try_again con retry_after). Si en el portal (Configuración › Cuentas que no existen) eliges no dejar enviar, POST /orders rechaza con 400 (fields[].reason player_not_found o wrong_region) solo lo que ya se comprobó así en los últimos minutos. Lo EVO de Free Fire (1.36.1): el Pase Booyah por existencias, el Token EVO y la Caja EVO son un solo artículo para cuentas de SUR (SAC en player.region) y de US; las cuentas de NA no pueden recibirlos. Con cualquiera de sus product_id, una cuenta de SUR o de US sale valid y una de NA, wrong_region (expected_regions SAC y US). Cuando se sabe la región de la cuenta, la respuesta suma region_product_id (el producto de su región, el que usará el pedido; null si su región no tiene, como NA), region_product_region (LATAM o US), region_in_stock y region_available_stock (si su región tiene existencias ahora y cuántas). No hace falta pedirlo con ese: el pedido va solo a su región. En el sandbox: …0001 no existe; …0002, could_not_check; …0003, checking y a los 5 segundos valid; …0004 en Free Fire, wrong_region; cualquier otro, valid con «Sandbox Player». 600 por minuto por cuenta.

**Node.js**

```javascript
const cuerpo = {
  "product_id": "ID_DEL_PRODUCTO",
  "target_payload": {
    "player_id": "123456789"
  }
};
const r = await hexz('POST', '/api/v1/player/validate', cuerpo);
console.log(r);
```

**Python**

```python
cuerpo = {
  "product_id": "ID_DEL_PRODUCTO",
  "target_payload": {
    "player_id": "123456789"
  }
}
r = hexz('POST', '/api/v1/player/validate', cuerpo)
print(r)
```

**PHP**

```php
<?php
$cuerpo = json_decode('{"product_id":"ID_DEL_PRODUCTO","target_payload":{"player_id":"123456789"}}', true);
$r = hexz('POST', '/api/v1/player/validate', $cuerpo);
print_r($r);
```

**cURL**

```bash
curl -X POST 'https://distribution.hexzrecargas.com/api/v1/player/validate' \
  -H "Authorization: Bearer $HEXZ_KEY" \
  -H 'Content-Type: application/json' \
  -d '{"product_id":"ID_DEL_PRODUCTO","target_payload":{"player_id":"123456789"}}'
```

**Respuesta**

```json
POST { "product_id": "2f0e…", "target_payload": { "player_id": "123456789" } }
→ { "success": true, "status": "valid", "product_id": "2f0e…", "player": { "name": "NombreDelJugador", "region": "SAC" } }
→ { "success": true, "status": "invalid", "reason": "player_not_found", "product_id": "2f0e…" }
→ { "success": true, "status": "invalid", "reason": "wrong_region", "product_id": "2f0e…", "player": { "name": "NombreDelJugador", "region": "BR" }, "expected_regions": ["SAC", "NA", "US"] }
→ { "success": true, "status": "unverified", "reason": "checking", "product_id": "2f0e…", "retry_after": 3 }   (Retry-After: 3)

POST { "product_id": "9b41…", "target_payload": { "player_id": "818293307" } }
→ { "success": true, "status": "valid", "product_id": "9b41…", "player": { "name": "NombreDelJugador", "region": "US" },
    "region_product_id": "c7d2…", "region_product_region": "US", "region_in_stock": true, "region_available_stock": 3600 }
→ { "success": true, "status": "invalid", "reason": "wrong_region", "product_id": "9b41…", "player": { "name": "NombreDelJugador", "region": "NA" }, "expected_regions": ["SAC", "US"],
    "region_product_id": null, "region_product_region": null, "region_in_stock": null, "region_available_stock": null }
```

### POST /api/v1/orders

Permiso: `orders:write`

Crea el pedido y retiene el saldo en una sola transacción. Idempotency-Key obligatoria (8 a 255 caracteres A-Z a-z 0-9 _ -): repetirla devuelve el mismo pedido (201) sin cobrar dos veces; con una compra distinta, 422 idempotency_key_reused. No hay campo de precio: lo pone el servidor. Un campo desconocido rechaza la petición entera. De 1 a 20 líneas; las recargas directas van de a una unidad, salvo las que tienen max_quantity mayor que 1 (cajas y tokens EVO de Free Fire): entre min_quantity y max_quantity y, salvo en lo que espera existencias (abajo), nunca más que available_stock. En lo demás no hay cola de existencias: sin existencias no se pide (lo agotado da 409 out_of_stock, con fields[].reason out_of_stock en items[i].product_id; pedir más de lo que queda, 400 insufficient_stock); si se agotan mientras se entrega, se entrega lo que hubo y lo demás vuelve a tu saldo (order.partially_completed), y si no había nada, vuelve todo (order.failed, out_of_stock). En cola hasta que haya (1.36.1): en el Pase Booyah por existencias, el Token EVO y la Caja EVO de Free Fire ya no hay out_of_stock ni insufficient_stock. Si la región de la cuenta del jugador no tiene existencias para esa cantidad, el pedido se acepta igual (201, con el saldo retenido) y espera: status processing y waiting_for_stock: true en el pedido y en la línea. Sale solo, en una o varias tandas, en cuanto esa región tiene; lo mismo si el proveedor se queda sin existencias al entregarlo: nada vuelve a tu saldo por falta de existencias. No lo repitas: ya está pedido. Siguen valiendo min_quantity y max_quantity, y una cuenta de NA (u otra región) sigue dando wrong_region (no espera). Cajas y tokens EVO (1.36.1): si se entregan en parte, lo que falta NO vuelve a tu saldo: sigue retenido y sale solo, en una o varias tandas, en cuanto hay existencias en esa región (el pedido sigue en processing y la línea dice delivered_quantity, remaining_quantity y waiting_for_stock). No lo repitas: lo que falta ya está pedido. Cajas EVO (1.36.0): un pedido a la vez por ID de jugador. Una línea de cajas a un ID que todavía tiene otra de cajas sin terminar queda en cola: status reserved con queued: true, queued_since y queue_position (1 = la siguiente), y el pedido con queued: true. Sale sola, en orden de llegada, en cuanto termina lo anterior a ese ID (entregado o no); su saldo sigue retenido y, si al final no se entrega, vuelve como siempre. Mientras espera no cuenta como demora. No la repitas: ya está en cola. on_failure (opcional): qué hacer si el proveedor no lo entrega. «refund» lo devuelve a tu saldo enseguida; «retry» lo vuelve a intentar solo (hasta 3 veces, o espera hasta 24 horas a que el proveedor tenga saldo) y, si no se puede, lo devuelve. Sin él, vale lo que elegiste en el portal (Configuración); de fábrica, «retry» para la API. El pedido lo dice en on_failure. Región de lo EVO (1.36.1): el Pase Booyah por existencias, el Token EVO y la Caja EVO de Free Fire son un solo artículo (pídelo con su product_id; el de US también vale) y cada línea va sola a la región de la cuenta del jugador: SUR para cuentas de SAC y US para cuentas de US. Si la región de la cuenta ya se sabe, va a esa; si no, se comprueba el ID en ese momento (unos segundos como mucho). Si aun así no se sabe, va a la región que tiene existencias para esa cantidad (SUR si las dos o ninguna) y, si allí la rechazan por la región, se prueba una vez en la otra, con el mismo precio y sin cobrar dos veces. Si espera existencias allí y la otra región tiene, pasa a la otra (también una sola vez; si allí la rechazan por la región, vuelve a la primera y espera en ella). Una cuenta de NA (u otra región) da 400 con fields[].reason wrong_region. Se cobra el precio del artículo (el mismo en las dos regiones) y la línea usa las existencias de su región (si no alcanzan, espera: arriba). La línea dice product_id (el producto de su región), stock_region (SUR o US) y requested_product_id (el que pediste); la misma Idempotency-Key devuelve el mismo pedido, con cualquiera de los dos product_id. Cajas EVO de 100 en 100 (1.37.0): la Caja EVO va de 1 a 500 por línea (max_quantity). Al jugador salen de 100 en 100: primero 100 y, cuando quedaron entregadas, las 100 siguientes, y así hasta completar la cantidad. La línea trae batch_size: 100 y el pedido sigue en processing con delivered_quantity (las que llegaron) y remaining_quantity (las que faltan), sin waiting_for_stock mientras su región tenga existencias. Cada tanda se cobra al llegar y, al final, se cobra el total exacto. Si una tanda llega en parte o su región se queda sin existencias, lo que falta espera existencias como arriba. Lo nuevo de cajas al mismo ID espera detrás de la línea entera (queued). No la repitas: lo que falta ya está pedido. Con una llave de pruebas (hxd_test_) la caja de más de 100 se entrega de una vez (batch_size null): las tandas solo pasan en lo real, así que prepara tu integración para ver delivered_quantity subir de 100 en 100.

**Node.js**

```javascript
const cuerpo = {
  "items": [
    {
      "catalog_item_id": "ID_DEL_PRODUCTO",
      "quantity": 1,
      "target_payload": {
        "player_id": "123456789"
      }
    }
  ],
  "note": "cliente 42"
};
const r = await hexz('POST', '/api/v1/orders', cuerpo, 'pedido-cliente-42-a');
console.log(r);
```

**Python**

```python
cuerpo = {
  "items": [
    {
      "catalog_item_id": "ID_DEL_PRODUCTO",
      "quantity": 1,
      "target_payload": {
        "player_id": "123456789"
      }
    }
  ],
  "note": "cliente 42"
}
r = hexz('POST', '/api/v1/orders', cuerpo, 'pedido-cliente-42-a')
print(r)
```

**PHP**

```php
<?php
$cuerpo = json_decode('{"items":[{"catalog_item_id":"ID_DEL_PRODUCTO","quantity":1,"target_payload":{"player_id":"123456789"}}],"note":"cliente 42"}', true);
$r = hexz('POST', '/api/v1/orders', $cuerpo, 'pedido-cliente-42-a');
print_r($r);
```

**cURL**

```bash
curl -X POST 'https://distribution.hexzrecargas.com/api/v1/orders' \
  -H "Authorization: Bearer $HEXZ_KEY" \
  -H 'Content-Type: application/json' \
  -H 'Idempotency-Key: pedido-cliente-42-a' \
  -d '{"items":[{"catalog_item_id":"ID_DEL_PRODUCTO","quantity":1,"target_payload":{"player_id":"123456789"}}],"note":"cliente 42"}'
```

**Respuesta**

```json
POST /api/v1/orders
Idempotency-Key: pedido-cliente-42-a
{
  "items": [
    { "catalog_item_id": "2f0e…", "quantity": 1, "target_payload": { "player_id": "123456789" } },
    { "catalog_item_id": "8c1a…", "quantity": 3 }
  ],
  "note": "cliente 42"
}
→ 201 { "order": { "id": "…", "reference_code": "HXD-20261111-1A2B3C4D", "status": "confirmed", "total_amount": "13.4500", … } }
```

### GET /api/v1/orders

Permiso: `orders:read`

Del más nuevo al más viejo. ?limit=1-50, ?status=completed,failed…, ?cursor=<next_cursor> (opaco: devuélvelo tal cual; uno tocado da 400).

**Node.js**

```javascript
const r = await hexz('GET', '/api/v1/orders?limit=10');
console.log(r);
```

**Python**

```python
r = hexz('GET', '/api/v1/orders?limit=10')
print(r)
```

**PHP**

```php
<?php
$r = hexz('GET', '/api/v1/orders?limit=10');
print_r($r);
```

**cURL**

```bash
curl 'https://distribution.hexzrecargas.com/api/v1/orders?limit=10' \
  -H "Authorization: Bearer $HEXZ_KEY"
```

**Respuesta**

```json
{ "orders": [ … ], "pagination": { "limit": 20, "next_cursor": "eyJj…" } }
```

### GET /api/v1/orders/{id}

Permiso: `orders:read`

El pedido con sus líneas (acepta el id o el reference_code). Es la fuente de verdad. Cada línea trae status, delivered_count, refund, failure { code, action, message, message_es } y player_name: el nombre de la cuenta del jugador si se sabe (si comprobaste el ID con /player/validate, al momento; si no, unos segundos después), o null. Desde la 1.36.1 cada línea trae también delivered_quantity (cuántas llegaron), remaining_quantity (cuántas faltan mientras sigue en curso) y waiting_for_stock (lo que falta espera existencias, también sin nada entregado todavía: sale solo en cuanto haya); el pedido, waiting_for_stock. stock_region (1.36.1) dice de qué existencias sale la línea en lo que se vende por existencias de cada región (las Cajas y los Tokens EVO y el Pase Booyah de Free Fire): SUR (las de LATAM, la llave LATAM de stock_by_region) o US; en lo demás, null. product_name no cambia. requested_product_id (1.36.1) es el producto que pediste: el mismo product_id, salvo en el Pase Booyah por existencias, el Token EVO y la Caja EVO, donde product_id es el producto de la región de la cuenta del jugador (el de SUR o el de US). batch_size (1.37.0): 100 en las Cajas EVO de más de 100, que salen de 100 en 100 (cada tanda cuando la anterior quedó entregada; delivered_quantity sube con cada una); null en lo demás.

**Node.js**

```javascript
const r = await hexz('GET', '/api/v1/orders/HXD-20261111-1A2B3C4D');
console.log(r);
```

**Python**

```python
r = hexz('GET', '/api/v1/orders/HXD-20261111-1A2B3C4D')
print(r)
```

**PHP**

```php
<?php
$r = hexz('GET', '/api/v1/orders/HXD-20261111-1A2B3C4D');
print_r($r);
```

**cURL**

```bash
curl 'https://distribution.hexzrecargas.com/api/v1/orders/HXD-20261111-1A2B3C4D' \
  -H "Authorization: Bearer $HEXZ_KEY"
```

**Respuesta**

```json
{ "order": { …, "items": [{ …, "product_name": "Free Fire Caja EVO", "region": "LATAM", "quantity": 4, "stock_region": "SUR", … }] } }
```

### GET /api/v1/orders/{id}/codes

Permiso: `codes:read`

Los códigos de los PIN y gift cards entregados. Cada lectura queda registrada.

**Node.js**

```javascript
const r = await hexz('GET', '/api/v1/orders/HXD-20261111-1A2B3C4D/codes');
console.log(r);
```

**Python**

```python
r = hexz('GET', '/api/v1/orders/HXD-20261111-1A2B3C4D/codes')
print(r)
```

**PHP**

```php
<?php
$r = hexz('GET', '/api/v1/orders/HXD-20261111-1A2B3C4D/codes');
print_r($r);
```

**cURL**

```bash
curl 'https://distribution.hexzrecargas.com/api/v1/orders/HXD-20261111-1A2B3C4D/codes' \
  -H "Authorization: Bearer $HEXZ_KEY"
```

**Respuesta**

```json
{ "order": { "order_id": "…", "items": [{ "id": "…", "codes": ["XXXX-XXXX-XXXX"] }] } }
```

### POST /api/v1/orders/{id}/retry

Permiso: `orders:write`

Vuelve a intentar ya lo que espera al jugador (action_required con reason mailbox_full: el buzón del juego lleno). Sin cuerpo (o {}). Aunque no lo llames, se vuelve a intentar solo cada vez que suben las existencias de su región: esto es para cuando tu cliente ya borró correos. Contesta 202 con el pedido, retried_lines (cuántas líneas) y waiting_for_stock (true si su región no tiene existencias ahora: sale en cuanto haya). 409 nothing_to_retry (nada espera al jugador) o retry_in_progress (ya está saliendo); 429 retry_too_soon con Retry-After (una vez por minuto).

**Node.js**

```javascript
const cuerpo = {};
const r = await hexz('POST', '/api/v1/orders/HXD-20261111-1A2B3C4D/retry', cuerpo);
console.log(r);
```

**Python**

```python
cuerpo = {}
r = hexz('POST', '/api/v1/orders/HXD-20261111-1A2B3C4D/retry', cuerpo)
print(r)
```

**PHP**

```php
<?php
$cuerpo = json_decode('{}', true);
$r = hexz('POST', '/api/v1/orders/HXD-20261111-1A2B3C4D/retry', $cuerpo);
print_r($r);
```

**cURL**

```bash
curl -X POST 'https://distribution.hexzrecargas.com/api/v1/orders/HXD-20261111-1A2B3C4D/retry' \
  -H "Authorization: Bearer $HEXZ_KEY" \
  -H 'Content-Type: application/json' \
  -d '{}'
```

**Respuesta**

```json
202 { "order": { …, "status": "processing", "action_required": { "reason": "mailbox_full", "retry_pending": true, … } }, "retried_lines": 1, "waiting_for_stock": false }
```

### GET /api/v1/webhooks

Permiso: `orders:read`

Tu webhook (sin el secreto). Se crea y se cambia en el portal, no con la API.

**Node.js**

```javascript
const r = await hexz('GET', '/api/v1/webhooks');
console.log(r);
```

**Python**

```python
r = hexz('GET', '/api/v1/webhooks')
print(r)
```

**PHP**

```php
<?php
$r = hexz('GET', '/api/v1/webhooks');
print_r($r);
```

**cURL**

```bash
curl 'https://distribution.hexzrecargas.com/api/v1/webhooks' \
  -H "Authorization: Bearer $HEXZ_KEY"
```

**Respuesta**

```json
{ "webhook": { "exists": true, "url": "https://…", "events": ["order.completed"], "status": "active" } }
```

### GET /api/v1/webhooks/deliveries

Permiso: `orders:read`

Historial de envíos: estado, intentos, último HTTP. ?limit, ?status=pending|delivered|exhausted|cancelled

**Node.js**

```javascript
const r = await hexz('GET', '/api/v1/webhooks/deliveries?limit=10');
console.log(r);
```

**Python**

```python
r = hexz('GET', '/api/v1/webhooks/deliveries?limit=10')
print(r)
```

**PHP**

```php
<?php
$r = hexz('GET', '/api/v1/webhooks/deliveries?limit=10');
print_r($r);
```

**cURL**

```bash
curl 'https://distribution.hexzrecargas.com/api/v1/webhooks/deliveries?limit=10' \
  -H "Authorization: Bearer $HEXZ_KEY"
```

**Respuesta**

```json
{ "deliveries": [ … ] }
```

### GET /api/v1/webhooks/deliveries/{id}

Permiso: `orders:read`

Un envío con su payload: el JSON tal cual salió (el mismo cuerpo que se firmó). Se guardan 60 días.

**Node.js**

```javascript
const r = await hexz('GET', '/api/v1/webhooks/deliveries/ID_DEL_ENVIO');
console.log(r);
```

**Python**

```python
r = hexz('GET', '/api/v1/webhooks/deliveries/ID_DEL_ENVIO')
print(r)
```

**PHP**

```php
<?php
$r = hexz('GET', '/api/v1/webhooks/deliveries/ID_DEL_ENVIO');
print_r($r);
```

**cURL**

```bash
curl 'https://distribution.hexzrecargas.com/api/v1/webhooks/deliveries/ID_DEL_ENVIO' \
  -H "Authorization: Bearer $HEXZ_KEY"
```

**Respuesta**

```json
{ "delivery": { "id": "…", "event": "order.completed", "payload": { … } } }
```

### POST /api/v1/webhooks/test

Permiso: `orders:write`

Encola un webhook.test (5 por hora).

**Node.js**

```javascript
const cuerpo = {};
const r = await hexz('POST', '/api/v1/webhooks/test', cuerpo);
console.log(r);
```

**Python**

```python
cuerpo = {}
r = hexz('POST', '/api/v1/webhooks/test', cuerpo)
print(r)
```

**PHP**

```php
<?php
$cuerpo = json_decode('{}', true);
$r = hexz('POST', '/api/v1/webhooks/test', $cuerpo);
print_r($r);
```

**cURL**

```bash
curl -X POST 'https://distribution.hexzrecargas.com/api/v1/webhooks/test' \
  -H "Authorization: Bearer $HEXZ_KEY" \
  -H 'Content-Type: application/json' \
  -d '{}'
```

**Respuesta**

```json
202 { "delivery": { "id": "…", "status": "pending" } }
```

<a id="estados"></a>
## Estados

Líneas: reserved → processing → completed | failed | refunded | cancelled. failed nunca se cobró (la retención se libera). refunded sí se entregó y se cobró, y después se devolvió aparte. Si el equipo de Hexz cierra o reembolsa una línea, refund.note trae lo que te dijo (o null) y failure.code el motivo.

Cajas EVO en cola (1.36.0): una línea con queued: true espera su turno en su ID (un pedido de cajas a la vez por ID de jugador). Sigue en reserved (el pedido, en confirmed o processing, con queued: true); queued_since dice desde cuándo y queue_position su puesto (1 = la siguiente). Sale sola y pasa a processing; si no se entrega, el saldo vuelve como siempre.

Cajas y tokens EVO entregados en parte (1.36.1): si llegan menos de las pedidas, se cobran solo las que llegaron y lo que falta NO vuelve a tu saldo: sigue retenido y sale solo, en una o varias tandas, en cuanto hay existencias en esa región. Mientras tanto la línea y el pedido siguen en processing; la línea trae delivered_quantity (las que llegaron), remaining_quantity (las que faltan) y waiting_for_stock: true mientras espera (el pedido también, waiting_for_stock: true). No cuenta como demora. Las cajas siguen yendo de una en una por ID: lo nuevo a ese ID espera detrás (queued). Al llegar todas, completed (order.completed) y se cobra el total. Si el equipo de Hexz cierra lo que falta, vuelve exactamente lo retenido y el pedido termina en partially_completed, con refund.note. En cola hasta que haya (1.36.1): lo mismo con el Pase Booyah por existencias y con lo que no tenía existencias al pedirlo o cuando el proveedor se quedó sin ellas: espera con delivered_quantity 0 y waiting_for_stock: true, sin volver a tu saldo, y sale solo en cuanto hay. Si el equipo de Hexz cierra una línea que espera sin nada entregado, vuelve todo y la línea queda failed.

failure.code: invalid_player (fix_and_retry), not_eligible (do_not_retry), player_level_too_low (do_not_retry: la cuenta no tiene el nivel mínimo para recibir regalos; failure trae player_level y required_level), already_active (do_not_retry: la cuenta ya tiene ese artículo activo o en camino, por ejemplo el Pase Booyah; el saldo vuelve solo), quantity_not_supported (fix_and_retry), price_changed (fix_and_retry), out_of_stock (retry_later), provider_unavailable (retry_later), provider_rejected (retry_later), cancelled (do_not_retry), unknown (contact_support). Trata un código que no conozcas como unknown. En order.failed y order.partially_completed, cada línea no entregada de order.lines trae su failure.

El buzón del juego lleno (1.49.0): si el jugador tiene el buzón de Free Fire lleno, en las cajas, los tokens y el Pase Booyah por existencias nada se pierde ni vuelve a tu saldo: lo entregado se cobra, lo que falta sigue retenido y la línea y el pedido traen action_required { reason: "mailbox_full", delivered_quantity, requested_quantity, remaining_quantity, message, message_es, since, retrying, retry_pending, retries, last_retry_at, retry_available_at }, con waiting_for_stock: false. Pídele al jugador que entre a Free Fire, reclame los regalos y borre correos. Se vuelve a intentar solo cada vez que suben las existencias de su región (nunca por reloj) o ya con POST /orders/{id}/retry (el botón «Reintentar ahora» del portal). En lo demás, el buzón lleno cierra la línea con failure.code mailbox_full (fix_and_retry) y lo retenido vuelve a tu saldo.

Por qué sigue en curso (1.49.0): todo pedido y toda línea en curso traen status_reason { code, message, message_es } (null cuando terminó). code: action_required (lo tiene que arreglar el jugador: mira action_required), in_review (lo revisa el equipo de Hexz), delivery_delayed (la entrega tarda más de lo normal), retry_scheduled (el primer intento no se entregó y se vuelve a intentar solo), waiting_for_stock, queued, next_batch (cajas de 100 en 100), retrying, delivering o pending. Trata un code que no conozcas como delivering.

Para reintentar un pedido fallido, crea uno NUEVO con una Idempotency-Key NUEVA. Mientras un pedido está en proceso, no lo vuelvas a crear.

origin: panel (desde el portal), api, mcp (una IA conectada) o manual (lo entregó el equipo de Hexz a mano y lo registró en tu cuenta, ya entregado; por ejemplo, un pedido de tu API que no llegó).

Tiempos de entrega: cada línea trae delivered_at (cuándo se entregó) y delivery_seconds (cuánto tardó desde que se creó el pedido); el pedido, completed_at (cuándo terminó del todo) y delivery_seconds (de crearlo a la última línea entregada). Son null mientras no se haya entregado nada.

Nota del regalo: en POST /orders, una línea de un producto con accepts_gift_message: true (en GET /catalog; hoy, el pase Booyah, los tokens y las cajas EVO de Free Fire) admite gift_message, la nota que ve el jugador con el regalo: hasta 120 caracteres, con letras, números y signos básicos (los emojis se quitan). En un producto que no la admite, 400 con reason not_supported_for_this_product. La línea la devuelve en gift_message.

Tarda más de lo normal: un pedido en curso trae delayed: true y delayed_since (desde cuándo) cuando ya pasó lo que suele tardar (de fábrica, 5 minutos; más en los productos que tardan de por sí, como las tarjetas semanales). Sigue entregándose: no lo vuelvas a crear (si se entregan los dos, se cobran los dos). Si tu cliente necesita una respuesta, escríbenos por WhatsApp al +1 (587) 997-7456 con el reference_code.

Consulta GET /orders/{id} cada 30 segundos los primeros 5 minutos y después cada 5 minutos, o mejor usa webhooks.

| Pedido | Significa |
| --- | --- |
| confirmed | Saldo retenido, en cola |
| processing | Entregándose |
| completed | Todo entregado |
| partially_completed | Unas líneas sí y otras no (las que no, vuelven al saldo) |
| failed | Nada entregado; el saldo retenido vuelve completo |
| cancelled | Cancelado antes de empezar |

<a id="webhooks"></a>
## Webhooks

Configúralos en el portal (Webhooks): URL https (puerto 443 u 8443, nunca una IP privada), eventos y, si quieres, el umbral de saldo bajo. El secreto (whsec_…) se muestra una vez.

Eventos: order.completed, order.partially_completed, order.failed, order.refunded, order.cancelled, order.delayed, order.action_required, order.waiting_for_stock, deposit.credited, balance.low, catalog.price_changed, catalog.stock_out, catalog.stock_back y webhook.test.

order.action_required (1.49.0): una línea necesita que el jugador haga algo (hoy, reason mailbox_full: el buzón del juego lleno). Trae order y action { reason, line_id, product_id, product_name, delivered_quantity, requested_quantity, remaining_quantity, message, message_es, since, retry } (retry: la ruta para volver a intentarlo ya). Llega al entrar en ese estado y otra vez si llega una parte más y el buzón se vuelve a llenar. Si ya recibías avisos de pedidos, se te sumó solo (lo puedes quitar en el portal).

order.waiting_for_stock (1.49.0): una línea empezó a esperar existencias (al pedirla sin existencias, cuando se acabaron al entregarla o cuando llegó una parte y lo que falta espera). Trae order y line { line_id, product_id, product_name, delivered_quantity, requested_quantity, remaining_quantity, since, message, message_es }. Sigue en curso: no lo repitas. Desde la 1.49.0 el order de cada aviso trae también lines: cada línea con id, product_id, status, quantity, delivered_quantity, remaining_quantity y refunded_amount (en order.partially_completed, cuántas se entregaron de cuántas y cuánto volvió).

order.delayed: un pedido empezó a tardar más de lo normal (una sola vez por pedido). Trae order con delayed: true y delayed_since. Sigue en curso: después llega order.completed, order.partially_completed u order.failed, como siempre.

Cajas y tokens EVO entregados en parte (1.36.1): mientras lo que falta sigue en curso no llega order.partially_completed; al entregarse todo llega order.completed (u order.partially_completed si el equipo de Hexz cierra lo que falta). Cuántas van lo dice GET /orders/{id} (delivered_quantity): su sequence sube con cada tanda que llega. Lo que espera existencias sin nada entregado (en cola hasta que haya) tampoco manda order.failed: espera y, al llegar todo, order.completed.

catalog.stock_out y catalog.stock_back: un producto con existencias (hoy, las cajas, los tokens y los pases EVO de Free Fire, por región) se agotó o volvió a tener. Desde la 1.35.0 no sale del catálogo al agotarse: sigue en GET /catalog con in_stock: false y status: out_of_stock (salvo que hayas elegido ocultar lo agotado). Trae product con product_id, sku, name, family_id, family_name, region, available_stock, in_stock, status y stock_by_region (las existencias de LATAM y US, como en GET /catalog). En el Pase Booyah por existencias, el Token EVO y la Caja EVO (1.36.1) sale uno solo, del artículo (su product_id de siempre): catalog.stock_out cuando ninguna región puede vender y catalog.stock_back cuando vuelve a poder alguna; available_stock es la suma de las dos.

catalog.price_changed: cambió el precio de algo de tu catálogo (tu precio, el mismo de GET /catalog). Trae changes con product_id, previous_product_id (si la oferta pasó a otro producto), sku, name, family_id, region, section, old_price, new_price, change_percent e in_stock; hasta 100 por aviso (part y parts si son más). Un producto que entra o sale del catálogo no cuenta como cambio de precio.

Cabeceras: X-Hexz-Event-Id (deduplica por él), X-Hexz-Event, X-Hexz-Timestamp (segundos Unix), X-Hexz-Delivery-Attempt y X-Hexz-Signature = "sha256=" + HMAC-SHA256(secreto, timestamp + "." + cuerpo crudo) en hexadecimal. Durante 24 h tras rotar el secreto llega también X-Hexz-Signature-Previous.

Rechaza avisos con más de 5 minutos. Responde 2xx en menos de 10 segundos. La entrega es AL MENOS una vez y el orden no está garantizado: quédate con el mayor sequence de cada pedido. Reintentos: ~1 min, 5 min, 30 min, 2 h y 6 h. No seguimos redirecciones.

Los avisos no llevan IDs de jugador ni códigos: para los códigos, GET /orders/{id}/codes. GET /orders/{id} es la fuente de verdad.

### Verificar que el aviso es de Hexz

**Node.js**

```javascript
import { createHmac, timingSafeEqual } from 'node:crypto';

function esDeHexz(secreto, timestamp, cuerpoCrudo, firma) {
  if (Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) return false;
  const esperada = 'sha256=' + createHmac('sha256', secreto).update(timestamp + '.' + cuerpoCrudo).digest('hex');
  const a = Buffer.from(esperada), b = Buffer.from(String(firma));
  return a.length === b.length && timingSafeEqual(a, b);
}
```

**Python**

```python
import hashlib, hmac, time

def es_de_hexz(secreto: bytes, timestamp: str, cuerpo_crudo: bytes, firma: str) -> bool:
    if abs(time.time() - int(timestamp)) > 300:
        return False
    esperada = 'sha256=' + hmac.new(secreto, timestamp.encode() + b'.' + cuerpo_crudo, hashlib.sha256).hexdigest()
    return hmac.compare_digest(esperada, firma)
```

**PHP**

```php
<?php
function es_de_hexz($secreto, $timestamp, $cuerpoCrudo, $firma) {
  if (abs(time() - (int) $timestamp) > 300) return false;
  $esperada = 'sha256=' . hash_hmac('sha256', $timestamp . '.' . $cuerpoCrudo, $secreto);
  return hash_equals($esperada, (string) $firma);
}
// $cuerpoCrudo = file_get_contents('php://input'); la firma, en $_SERVER['HTTP_X_HEXZ_SIGNATURE']
```

**cURL**

```bash
# Los avisos los recibe tu servidor: verifica la firma con el ejemplo de tu lenguaje.
```

### Cuerpo

```json
{
  "event_id": "…", "event": "order.completed", "version": "v1", "sandbox": false, "sequence": 3,
  "occurred_at": "2026-11-11T12:00:05.000Z",
  "order": { "id": "…", "reference_code": "HXD-…", "idempotency_key": "…", "status": "completed",
    "total_amount": "13.4500", "currency": "USD", "items": { "total": 2, "delivered": 2, "not_delivered": 0, "refunded": 0 } }
}
```

<a id="mcp"></a>
## IA (MCP)

Para que una IA (Claude, ChatGPT, Cursor, VS Code o tu propio agente) use tu cuenta, con el protocolo MCP (transporte Streamable HTTP), en esta dirección:

https://distribution.hexzrecargas.com/mcp

Con tu llave en Authorization: Bearer hxd_live_… (o hxd_test_… para probar), con sus mismos permisos, IPs y límites; o conectándola con un clic por OAuth desde Claude o ChatGPT. En el portal, Integración › IA (MCP), están los pasos de cada app.

Herramientas: get_balance, list_games, search_products, get_product, validate_player, create_order (con idempotency_key obligatoria y on_failure opcional, como POST /orders), get_order, list_orders y get_order_codes. Cada una pide el permiso de su ruta de la API. Los pedidos que hace una IA salen con origin: mcp. search_products trae status, min_quantity y stock_by_region, y admite include_out_of_stock (true o false; si no va, lo que elegiste para tu API en Configuración).

<a id="likes"></a>
## Likes de Free Fire

Likes para cuentas de Free Fire: eliges la región, el ID del jugador y cuántos likes quieres. Se cobra el total al pedir (queda retenido, como un pedido) y se van entregando solos cada día hasta completar el total.

El juego deja que una cuenta reciba de 50 a 200 likes por día: un pedido grande tarda varios días. Durante el día volvemos a mandar al mismo ID cada pocas horas hasta que el juego diga que ya recibió su máximo; entonces se sigue solo al día siguiente. Dos pedidos al mismo ID van en cola: el segundo empieza cuando termina el primero.

Cada envío pasa a cobrado lo entregado (proporcional al total). Lo que llegue de más en el último envío no se cobra (extra_delivered). Si el pedido no se puede terminar (el ID no existe en esa región o ya recibe likes automáticos de otro servicio), vuelve a tu saldo lo que no se entregó y el pedido queda failed con failure.code. Soporte también puede cancelar lo que falta: vuelve lo no entregado (cancelled).

Estados: in_progress (entregándose; waiting dice por qué espera: starting, next_delivery, daily_limit, queued o retrying, y next_attempt_at cuándo se vuelve a intentar), completed, failed y cancelled. Sigue el avance con delivered_quantity, remaining_quantity y progress_percent.

Webhooks (elígelos en el portal, en Webhooks): likes.progress en cada envío que llega (con delivery.likes), likes.completed al completar, likes.failed si no se pudo terminar y likes.cancelled si soporte lo canceló. Cada uno trae likes_order (lo mismo que GET /likes/{id}) y sequence.

failure.code: invalid_player_id, player_not_found, invalid_region, auto_like_locked, provider_rejected, cancelled_by_support o cancelled_by_customer. Al pedir: 400 invalid_request (fields: player_id must_be_6_to_13_digits, region not_allowed o wrong_region, quantity min_100, max_… o multiple_of_100), 409 insufficient_balance, 409 likes_unavailable (sin precio o en pausa: vuelve a intentarlo más tarde) y 422 idempotency_key_reused.

En sandbox (hxd_test_…) no sale nada a nadie: un envío simulado cada minuto, de 50 a 200 likes. …0001 termina en player_not_found, …0005 espera una vez por el tope del día y …0006 da auto_like_locked.

| Dato | Valor |
| --- | --- |
| Precio por 100 likes | 0.1200 USD |
| Cantidad mínima | 200 |
| Cantidad máxima | 50000 |
| Múltiplos de | 100 |
| Por día y por ID | 50 a 200 likes |
| Regiones | SAC, US, NA, BR, EU, IND, ID, TH, VN, SG, TW, CIS, BD, PK |

### GET /api/v1/likes/options

Permiso: `catalog:read`

Lo que necesitas para el formulario: si está disponible (available), el precio por 100 likes (price_per_100), la cantidad mínima, la máxima y de cuánto en cuánto (step), las regiones (code y name) y lo que suele llegar por día (daily_estimate).

**Node.js**

```javascript
const r = await hexz('GET', '/api/v1/likes/options');
console.log(r);
```

**Python**

```python
r = hexz('GET', '/api/v1/likes/options')
print(r)
```

**PHP**

```php
<?php
$r = hexz('GET', '/api/v1/likes/options');
print_r($r);
```

**cURL**

```bash
curl 'https://distribution.hexzrecargas.com/api/v1/likes/options' \
  -H "Authorization: Bearer $HEXZ_KEY"
```

**Respuesta**

```json
{ "available": true, "price_per_100": "0.1000", "currency": "USD", "min_quantity": 100, "max_quantity": 50000, "step": 100,
  "daily_estimate": { "min": 50, "max": 200 }, "regions": [{ "code": "SAC", "name": "Latin America (SAC)" }, { "code": "BR", "name": "Brazil" }] }
```

### POST /api/v1/likes

Permiso: `orders:write`

Crea el pedido de likes y retiene el total. Idempotency-Key obligatoria (la misma devuelve el mismo pedido sin cobrar dos veces). player_id: de 6 a 13 números; region: una de GET /likes/options; quantity: múltiplo de 100. note, opcional. Devuelve 201 con likes_order.

**Node.js**

```javascript
const cuerpo = {
  "player_id": "123456789",
  "region": "SAC",
  "quantity": 1000
};
const r = await hexz('POST', '/api/v1/likes', cuerpo, 'likes-cliente-42-a');
console.log(r);
```

**Python**

```python
cuerpo = {
  "player_id": "123456789",
  "region": "SAC",
  "quantity": 1000
}
r = hexz('POST', '/api/v1/likes', cuerpo, 'likes-cliente-42-a')
print(r)
```

**PHP**

```php
<?php
$cuerpo = json_decode('{"player_id":"123456789","region":"SAC","quantity":1000}', true);
$r = hexz('POST', '/api/v1/likes', $cuerpo, 'likes-cliente-42-a');
print_r($r);
```

**cURL**

```bash
curl -X POST 'https://distribution.hexzrecargas.com/api/v1/likes' \
  -H "Authorization: Bearer $HEXZ_KEY" \
  -H 'Content-Type: application/json' \
  -H 'Idempotency-Key: likes-cliente-42-a' \
  -d '{"player_id":"123456789","region":"SAC","quantity":1000}'
```

**Respuesta**

```json
201 { "likes_order": { "id": "…", "reference_code": "HXL-20261124-1A2B3C4D", "status": "in_progress", "player_id": "123456789", "region": "SAC",
  "quantity": 1000, "delivered_quantity": 0, "remaining_quantity": 1000, "progress_percent": 0, "price_per_100": "0.1000", "total_amount": "1.0000",
  "charged_amount": "0.0000", "refunded_amount": "0.0000", "currency": "USD", "deliveries": 0, "waiting": "starting", "next_attempt_at": "2026-11-24T12:00:00.000Z" } }
```

### GET /api/v1/likes

Permiso: `orders:read`

Tus pedidos de likes, los más nuevos primero. ?limit (1 a 50), ?status=in_progress,completed,failed,cancelled y ?cursor (pagination.next_cursor).

**Node.js**

```javascript
const r = await hexz('GET', '/api/v1/likes?status=in_progress&limit=20');
console.log(r);
```

**Python**

```python
r = hexz('GET', '/api/v1/likes?status=in_progress&limit=20')
print(r)
```

**PHP**

```php
<?php
$r = hexz('GET', '/api/v1/likes?status=in_progress&limit=20');
print_r($r);
```

**cURL**

```bash
curl 'https://distribution.hexzrecargas.com/api/v1/likes?status=in_progress&limit=20' \
  -H "Authorization: Bearer $HEXZ_KEY"
```

**Respuesta**

```json
{ "likes_orders": [ … ], "pagination": { "limit": 20, "next_cursor": null } }
```

### GET /api/v1/likes/{id}

Permiso: `orders:read`

Un pedido de likes (por id o por reference_code) con history: cada envío (at, likes, counted, status, likes_before y likes_after: los likes que tenía la cuenta antes y después) y last_delivery_likes.

**Node.js**

```javascript
const r = await hexz('GET', '/api/v1/likes/HXL-20261124-1A2B3C4D');
console.log(r);
```

**Python**

```python
r = hexz('GET', '/api/v1/likes/HXL-20261124-1A2B3C4D')
print(r)
```

**PHP**

```php
<?php
$r = hexz('GET', '/api/v1/likes/HXL-20261124-1A2B3C4D');
print_r($r);
```

**cURL**

```bash
curl 'https://distribution.hexzrecargas.com/api/v1/likes/HXL-20261124-1A2B3C4D' \
  -H "Authorization: Bearer $HEXZ_KEY"
```

**Respuesta**

```json
{ "likes_order": { "id": "…", "status": "in_progress", "delivered_quantity": 380, "remaining_quantity": 620, "history": [{ "at": "…", "likes": 187, "counted": 187, "status": "delivered", "likes_before": 4281, "likes_after": 4468 }] } }
```

### POST /api/v1/likes/{id}/cancel

Permiso: `orders:write`

Cancela un pedido de likes en curso. Lo ya entregado queda cobrado y lo no entregado vuelve a tu saldo al momento (refunded_amount). 409 conflict si ya terminó o si un envío está saliendo en ese momento (vuelve a probar en unos segundos).

**Node.js**

```javascript
const r = await hexz('POST', '/api/v1/likes/HXL-20261124-1A2B3C4D/cancel');
console.log(r);
```

**Python**

```python
r = hexz('POST', '/api/v1/likes/HXL-20261124-1A2B3C4D/cancel')
print(r)
```

**PHP**

```php
<?php
$r = hexz('POST', '/api/v1/likes/HXL-20261124-1A2B3C4D/cancel');
print_r($r);
```

**cURL**

```bash
curl -X POST 'https://distribution.hexzrecargas.com/api/v1/likes/HXL-20261124-1A2B3C4D/cancel' \
  -H "Authorization: Bearer $HEXZ_KEY"
```

**Respuesta**

```json
{ "likes_order": { "id": "…", "status": "cancelled", "delivered_quantity": 380, "charged_amount": "0.4560", "refunded_amount": "0.7440", "failure": { "code": "cancelled_by_customer" } } }
```

<a id="sandbox"></a>
## Sandbox

Las llaves hxd_test_… usan el saldo de pruebas (lo pones tú en el portal, en Saldo, con el modo Pruebas) y un proveedor simulado. Nada sale a ningún proveedor real ni toca dinero real. Las respuestas traen "sandbox": true y la cabecera X-Sandbox: true. Los webhooks de pruebas se configuran aparte.

El catálogo y los precios son los reales. Cómo termina el pedido depende del final del primer dato del jugador: …0001 falla con invalid_player; …0002, provider_unavailable; …0004, out_of_stock; …0003 tarda unos segundos y se entrega; cualquier otro se entrega al momento. Los PIN y gift cards salen con códigos TEST-…. En el Pase Booyah por existencias, el Token EVO y la Caja EVO, sandbox acepta el pedido aunque no haya existencias y lo entrega como lo demás (la espera de existencias es solo de lo real).

