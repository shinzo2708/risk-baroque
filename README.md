# Risk Baroque

Juego web multijugador de estrategia estilo Risk, en pixel art, que se aloja en tu propio PC (Windows) y se publica en Internet con **Cloudflare Tunnel**.

- **Servidor:** Node.js + TypeScript, Express, Socket.IO, SQLite (better-sqlite3)
- **Cliente:** Vite + TypeScript + Phaser 3
- **Login:** Discord OAuth2 (scope `identify`), sesión en cookie firmada (HMAC‑SHA256, 30 días)
- **Roles:** `admin` (tu cuenta, por su Discord ID en `.env`) y `líder` (el resto)

```
/shared   Tipos comunes (usuarios, eventos de Socket.IO…)
/server   Express + Socket.IO + SQLite + login de Discord
/client   Vite + Phaser 3
```

## Estado por fases

| Fase | Contenido | Estado |
|---|---|---|
| 1 | Monorepo, servidor, login con Discord, roles, sala con jugadores conectados, acceso desde fuera con cloudflared | ✅ esta |
| 2 | Editor de mundo del admin (mapa de casillas, provincias, países, asignar país a jugador) | pendiente |
| 3 | Editor de sprites del rey (capas 32×32, paletas) | pendiente |
| 4 | Turnos, oro por provincia, reclutamiento, movimiento, combate, conquista, guardado por turno | pendiente |
| 5 | Diplomacia (alianza, no agresión, paz, tributo) y chat privado | pendiente |

**Qué puedes hacer en la fase 1:** entrar con Discord, ver tu nombre con la etiqueta ADMIN o LÍDER y ver en tiempo real quién más está conectado (con ping al servidor). Cualquiera con el enlace público puede entrar como líder.

---

## 1. Requisitos en Windows

1. **Node.js 22 LTS** (o 20+): descárgalo de <https://nodejs.org> e instálalo con las opciones por defecto.
   Comprueba en PowerShell:
   ```powershell
   node -v
   npm -v
   ```
2. **Git**: <https://git-scm.com/download/win>
3. **cloudflared** (para publicarlo):
   ```powershell
   winget install --id Cloudflare.cloudflared
   ```
   Cierra y vuelve a abrir PowerShell y comprueba con `cloudflared --version`.

> `better-sqlite3` trae binarios precompilados para Windows. Si `npm install` intentara compilar y fallara, instala las "Build Tools for Visual Studio" (carga de trabajo *Desarrollo para el escritorio con C++*) y repite.

## 2. Descargar e instalar

```powershell
git clone https://github.com/alvaroplasenciamarquez3-hue/risk-baroque.git
cd risk-baroque
npm install
copy .env.example .env
```

## 3. Crear la aplicación de Discord

1. Entra en <https://discord.com/developers/applications> y pulsa **New Application**. Ponle de nombre *Risk Baroque*.
2. Menú **OAuth2**:
   - Copia el **Client ID** → `DISCORD_CLIENT_ID` en `.env`.
   - Pulsa **Reset Secret**, copia el valor → `DISCORD_CLIENT_SECRET` en `.env`. No lo compartas nunca.
   - En **Redirects** pulsa **Add Redirect** y añade (puedes tener varios a la vez):
     - `http://localhost:3000/auth/discord/callback` (para probar en local)
     - `https://TU-URL-PUBLICA/auth/discord/callback` (cuando tengas el túnel, ver paso 6)
   - Pulsa **Save Changes**.
3. **Tu Discord ID** (para ser admin): en Discord ve a *Ajustes de usuario → Avanzado* y activa **Modo desarrollador**. Luego clic derecho sobre tu nombre → **Copiar ID de usuario** → `ADMIN_DISCORD_ID` en `.env`.

## 4. Rellenar `.env`

Abre `.env` con el Bloc de notas (`notepad .env`):

```ini
PORT=3000
PUBLIC_URL=http://localhost:3000
DISCORD_CLIENT_ID=1234567890
DISCORD_CLIENT_SECRET=xxxxxxxx
ADMIN_DISCORD_ID=1111111111
SESSION_SECRET=<pega aquí un secreto largo>
DATABASE_PATH=data/risk-baroque.db
```

Genera `SESSION_SECRET` con:

```powershell
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

`PUBLIC_URL` debe ser **exactamente** la dirección con la que entran los jugadores (sin barra final). El servidor construye con ella la URL de redirect de Discord y la muestra al arrancar; esa URL tiene que estar en la lista de Redirects de Discord.

## 5. Arrancar

### Modo juego (lo normal)

```powershell
npm run build
npm start
```

Abre <http://localhost:3000>. Todo (web, API y Socket.IO) va por el puerto 3000, que es el que publica cloudflared.
Repite `npm run build` cada vez que actualices el código del cliente.

### Modo desarrollo (si vas a tocar código)

```powershell
npm run dev
```

Abre <http://localhost:5173> (Vite con recarga en caliente; reenvía `/api`, `/auth` y `/socket.io` al servidor del puerto 3000). Para que el login funcione en este modo pon `PUBLIC_URL=http://localhost:5173` y añade `http://localhost:5173/auth/discord/callback` a los Redirects de Discord.

La base de datos se crea sola en `data/risk-baroque.db`.

## 6. Publicarlo en Internet con Cloudflare Tunnel

Deja `npm start` corriendo en una ventana y abre **otra** ventana de PowerShell.

### Opción A: túnel rápido (sin cuenta, para probar)

```powershell
cloudflared tunnel --url http://localhost:3000
```

Te dará una URL tipo `https://palabras-al-azar.trycloudflare.com`. Entonces:

1. Pon esa URL en `PUBLIC_URL` del `.env`.
2. Añade `https://palabras-al-azar.trycloudflare.com/auth/discord/callback` a los Redirects de Discord y guarda.
3. Reinicia el servidor (Ctrl+C y `npm start`).
4. Pasa la URL a tus jugadores.

⚠️ La URL **cambia cada vez** que arrancas el túnel rápido, así que hay que repetir estos pasos.

### Opción B: túnel con nombre y dominio fijo (recomendado)

Necesitas una cuenta gratuita de Cloudflare y un dominio gestionado en ella.

```powershell
cloudflared tunnel login
cloudflared tunnel create risk-baroque
cloudflared tunnel route dns risk-baroque risk.tudominio.com
cloudflared tunnel run --url http://localhost:3000 risk-baroque
```

- `PUBLIC_URL=https://risk.tudominio.com`
- Redirect en Discord: `https://risk.tudominio.com/auth/discord/callback`

La URL ya no cambia. Para que el túnel arranque solo con Windows, crea `%USERPROFILE%\.cloudflared\config.yml`:

```yaml
tunnel: risk-baroque
credentials-file: C:\Users\TU_USUARIO\.cloudflared\<ID-DEL-TUNEL>.json
ingress:
  - hostname: risk.tudominio.com
    service: http://localhost:3000
  - service: http_status:404
```

y como administrador: `cloudflared service install`.

Socket.IO funciona por el túnel sin configuración extra (Cloudflare admite WebSockets). Con `PUBLIC_URL` en `https://` las cookies se marcan como `Secure` automáticamente.

## 7. Comprobar que todo va

- <http://localhost:3000/api/health> → `{"ok":true,...}`
- Entra con tu cuenta: debe salir la etiqueta **ADMIN**.
- Entra desde otro dispositivo o navegador por la URL pública con otra cuenta: debe salir como **LÍDER** y ambos os veis en la lista de conectados.

### Problemas típicos

| Síntoma | Solución |
|---|---|
| Discord dice `Invalid OAuth2 redirect_uri` | La URL que muestra el servidor al arrancar ("Redirect de Discord") no está, exactamente igual, en los Redirects de la app de Discord. |
| `Falta la variable … en el archivo .env` | Rellena esa línea en `.env` (en la raíz del proyecto, no en `/server`). |
| "Login de Discord no válido o caducado" | Has tardado más de 10 minutos o has empezado el login en otra URL distinta de `PUBLIC_URL`. Entra siempre por `PUBLIC_URL`. |
| Sale el mensaje "El cliente no está compilado" | Ejecuta `npm run build`. |
| No soy admin | Revisa `ADMIN_DISCORD_ID` (es tu ID numérico, no tu nombre de usuario) y reinicia. |

## Scripts

| Comando | Qué hace |
|---|---|
| `npm run dev` | Servidor (con recarga) + Vite en paralelo |
| `npm run build` | Compila el cliente a `client/dist` |
| `npm start` | Arranca el servidor en `PORT`, sirviendo el cliente compilado |
| `npm run typecheck` | Comprueba tipos de los tres paquetes |

## Seguridad

- La cookie `rb_session` es `HttpOnly`, `SameSite=Lax` y va firmada con `SESSION_SECRET`; si cambias el secreto, todas las sesiones se cierran.
- El login usa el parámetro `state` de OAuth contra CSRF.
- Socket.IO rechaza conexiones sin sesión válida.
- No subas nunca `.env` ni la carpeta `data/` (ya están en `.gitignore`).

## Notas para el combate (fases siguientes)

Referencias aportadas: dos YouTube Shorts. Del primero solo se pudo leer el título ("Battle of the Bulge (WW2) *Every Day*", canal de animaciones de mapas): un mapa animado día a día donde los frentes avanzan y retroceden. Del segundo no se pudo obtener información automáticamente.

Lo que sugiere para el diseño (pendiente de confirmar):
- Combate resuelto **en el mapa, a nivel de provincia**, no en una pantalla táctica aparte.
- Resolución por turno con animación del avance: la provincia cambia de color cuando cae, y los ejércitos se ven moverse de casilla en casilla.
- Resultado determinista con algo de azar (fuerza de tropas × modificadores de terreno/defensa), en vez de las tiradas de dados clásicas de Risk.
