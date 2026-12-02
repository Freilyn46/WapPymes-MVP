# Wappymes

Proyecto MVP para generar enlaces de negocio y enviar reservas o pedidos por WhatsApp usando Supabase.

## Requisitos
- Node.js 18+
- Python 3
- Un proyecto en Supabase con URL y anon key (publishable key)

## Instalación

```bash
npm install
cp .env.example .env
```

Edita el archivo `.env` con tu proyecto de Supabase. La anon key es segura para el navegador si las políticas RLS del esquema están activadas; nunca pongas una service role key en este archivo:

```env
SUPABASE_URL=https://tu-proyecto.supabase.co
SUPABASE_ANON_KEY=tu_anon_key
APP_BASE_URL=http://localhost:8000
```

## Ejecutar localmente

```bash
npm run dev
```

El comando genera automáticamente `app-config.js` (ignorado por git) y abre el servidor en http://localhost:8000. Para una versión estática compilada:

```bash
npm run build:css
npm run start
```

## Funcionalidad principal
- Generador de slugs seguros para cada negocio
- Guardado de negocio en Supabase
- Lectura por slug desde la página pública
- Envío de reserva al WhatsApp del negocio
- Carga de variables de entorno sin claves hardcodeadas
- Bot de WhatsApp Cloud API mediante Supabase Edge Functions

## Supabase

1. Abre el SQL Editor de Supabase y ejecuta `supabase-schema.sql`.
2. En la landing crea un nombre, slug y teléfono; guarda el negocio.
3. Abre el enlace generado (`business.html?slug=tu-negocio`) para probar la lectura por slug.
4. Inserta servicios opcionales en `services`; la página pública los cargará automáticamente.
5. Completa una reserva: se registra en `bookings` y se abre un mensaje codificado en WhatsApp.

Después de actualizar `supabase-schema.sql`, vuelve a ejecutar sus cambios en el SQL Editor de Supabase. El esquema incluye una restricción para impedir reservas pendientes o confirmadas en el mismo negocio, fecha y hora. Si ya existen duplicados, corrígelos antes de crear el índice único.

## Publicación en GitHub Pages

El sitio se publica con el workflow `deploy-pages.yml` en cada push a `main`. Ese workflow genera `app-config.js` a partir de los secretos del repositorio, así que en **Settings → Secrets and variables → Actions** deben existir `SUPABASE_URL` y `SUPABASE_ANON_KEY`. En **Settings → Pages** la fuente debe ser **GitHub Actions**.

## Horario y horas libres

Cada negocio define en el panel los días que atiende, la hora de apertura y cierre y cada cuánto da una cita. La página de reservas solo ofrece horas libres dentro de ese horario: consulta las horas ocupadas con la función `get_taken_slots`, que devuelve solo las horas y nunca los datos de otros clientes. La política RLS de `bookings` vuelve a validar el día, la hora y que la fecha no haya pasado, y el bot de WhatsApp hace la misma validación.

## Panel del negocio

Abre `admin.html` desde el sitio publicado para crear una cuenta e iniciar sesión con Supabase. Desde el panel puedes guardar los datos del negocio, agregar servicios, definir el horario, descargar el código QR de tu enlace, cambiar el estado de las reservas y avisarle al cliente por WhatsApp con un mensaje ya escrito según el estado.

Ejecuta la sección de cambios de `supabase-schema.sql` en el SQL Editor después de actualizar el esquema para habilitar propietarios y políticas del panel.

## Publicar con GitHub Pages

El workflow `.github/workflows/deploy-pages.yml` construye y publica el sitio automáticamente cada vez que hay cambios en `main`.

Antes de activar Pages, crea estos secretos en **Settings → Secrets and variables → Actions**:

```text
SUPABASE_URL
SUPABASE_ANON_KEY
```

Después, en **Settings → Pages**, selecciona **GitHub Actions** como fuente de despliegue. La aplicación quedará disponible en:

```text
https://freilyn46.github.io/WapPymes-MVP/
```

La configuración de Supabase se genera como `app-config.js` durante el workflow y no se guarda en el repositorio. No uses nunca una `SUPABASE_SERVICE_ROLE_KEY` en el frontend.

## Bot automático de WhatsApp

La función `supabase/functions/whatsapp-bot` recibe mensajes de WhatsApp Cloud API,
crea la reserva inmediatamente en `bookings` y responde al cliente. Requiere
crear una cuenta de WhatsApp Business en Meta, desplegar la función con la CLI
de Supabase y configurar sus secretos. La guía completa está en
`supabase/functions/whatsapp-bot/README.md`.

## Configuración en Supabase para recuperar contraseña y avisos en vivo
1. **Recuperar contraseña:** en *Authentication → URL Configuration → Redirect URLs* agrega
   `https://freilyn46.github.io/WapPymes-MVP/**` (y `http://localhost:8000/**` para probar en local).
   El enlace del correo debe abrirse en el mismo navegador donde se pidió.
2. **Reservas en vivo:** ejecuta de nuevo `supabase-schema.sql` en el *SQL Editor*. El último bloque añade la tabla
   `bookings` a la publicación `supabase_realtime`. Sin ese paso el panel sigue funcionando y revisa las reservas cada minuto.
3. **Horario por día y descansos:** ejecuta de nuevo `supabase-schema.sql` (es seguro repetirlo). Añade la columna
   `week_hours` y la regla que impide reservar fuera del horario de cada día o durante un descanso. Sin este paso el
   panel guarda un solo horario general y lo avisa.
