# Worker del asistente IA

Servidor intermedio entre SIGECAT y la API de Anthropic, en Cloudflare Workers (plan gratuito).
Guarda la clave de la API, valida la sesión de Firebase y lee y escribe Firestore **con el token
del usuario**, así que las reglas de `firestore.rules` siguen decidiendo qué puede hacer cada
quien. Diseño completo: `docs/superpowers/specs/2026-11-03-asistente-ia-design.md`.

| Ruta           | Qué hace                                                              |
| -------------- | --------------------------------------------------------------------- |
| `/analizar`    | PDF de la petición → análisis guardado en el expediente               |
| `/preguntar`   | Pregunta sobre un análisis → pregunta y respuesta guardadas           |
| `/transcribir` | PDF de una plantilla → texto (no se guarda)                           |
| `/anonimizar`  | Texto de un ejemplo → mismo texto sin datos personales (no se guarda) |

El PDF pasa a la Files API de Anthropic sin leerse entero y se borra al terminar.

## Comandos

```powershell
cd worker
npm install
npm test            # pruebas, sin llamadas reales a la API
npm run typecheck
npm run dev         # servidor local (usa .dev.vars, que no se sube al repositorio)
```

## Publicar (primera vez)

1. `npx wrangler login` y autorizar en el navegador con la cuenta de Cloudflare.
2. `npx wrangler kv namespace create LIMITS` y copiar el `id` que imprime en `wrangler.toml`.
3. `npx wrangler secret put ANTHROPIC_API_KEY`: **lo ejecuta el Administrador** y pega la clave
   `sigecat-worker` cuando la pida. La clave nunca va en archivos ni en el chat.
4. `npm run deploy`. La dirección que imprime va en `VITE_ASSISTANT_URL` de `.env.production`.
5. Comprobar:
   - `curl -i -X OPTIONS -H "Origin: https://juanjosexg23.github.io" <url>/analizar` → `204` con
     `Access-Control-Allow-Origin`.
   - `curl -i -X POST -H "Origin: https://juanjosexg23.github.io" <url>/analizar` → `401`.

Después, cada cambio se publica con `npm run deploy`. Para cambiar la clave, repetir el paso 3.

## Límite de CPU del plan gratuito

El plan gratuito da 10 ms de CPU por solicitud (la espera de red no cuenta). Con `npx wrangler
tail` abierto se ve el `cpuTime` de cada solicitud. Si los análisis lo superan de forma
repetida, el plan pago de Workers cuesta 5 USD al mes.

El riesgo es real: el SDK de Anthropic (`toFile` en `src/ai.ts`) junta el PDF completo en memoria
antes de subirlo, así que un PDF grande consume más CPU que uno pequeño. Medir con el PDF más
pesado que se espere (cerca de 32 MB). Si no alcanza y no se quiere pagar, la alternativa es
subirlo a la Files API con `fetch` y un cuerpo multipart en flujo.

Medición: _pendiente del primer análisis real._

## Cupo diario y KV

El cupo por usuario se cuenta en Workers KV, cuyo plan gratuito admite **1.000 escrituras al día**
para toda la cuenta. Cada uso se aparta antes de llamar a Claude (una escritura) y, si Claude o el
guardado fallan, se devuelve (otra escritura). Si las escrituras se agotan, el resultado igual se
guarda y se entrega, pero ese día deja de contarse el cupo; el tope real sigue siendo el límite de
gasto de la Consola de Anthropic.
