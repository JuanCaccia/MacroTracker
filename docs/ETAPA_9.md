# Hardening de Seguridad y Despliegue en AWS Amplify

Objetivo: Endurecer la aplicación a nivel de seguridad, verificar la compatibilidad con el entorno serverless de AWS Amplify, desplegar a producción con base de datos PostgreSQL y validar el uso real como PWA en celular y escritorio.
## 9.1 Hardening de Aplicación y Seguridad (Código)

    [x] Cabeceras HTTP y caché en nuxt.config.ts (routeRules):

       - En '/**':

         - X-Content-Type-Options: nosniff

         - X-Frame-Options: DENY

         - Referrer-Policy: strict-origin-when-cross-origin

         - Permissions-Policy: camera=(self), microphone=(), geolocation=() (habilita la cámara solo en el propio origen para el escáner de códigos de barra).

         - Strict-Transport-Security: max-age=31536000; includeSubDomains

       - En '/api/**':

         - Cache-Control: private, no-store

         - Confirmar que no esté habilitado cors: true.

    [x] Auditoría de secretos y runtimeConfig:

        - Verificar que DATABASE_URL, USDA_API_KEY, FATSECRET_CLIENT_ID y FATSECRET_CLIENT_SECRET vivan exclusivamente en runtimeConfig privado (o process.env en server/) y nunca en runtimeConfig.public ni con prefijo NUXT_PUBLIC_.

        - Confirmar que .env esté en .gitignore y que .env.example contenga solo placeholders.

    [x] Endurecimiento de endpoints en server/api/**:

        - Confirmar validación estricta de tipos, rangos numéricos, longitudes máximas de texto y formato de fecha YYYY-MM-DD en todos los handlers.

        - Verificar que todas las consultas SQL estén 100% parametrizadas.

        - Asegurar que los errores inesperados (500) se logueen en servidor sin filtrar stack traces ni errores crudos de PostgreSQL al cliente.

## 9.2 Preparación de Infraestructura y Build Serverless

    [x] Configuración de amplify.yml:

        - Habilitar pnpm (corepack enable), instalar dependencias con pnpm install --frozen-lockfile y compilar con NITRO_PRESET=aws-amplify pnpm build.

        - Declarar los artefactos de salida generados por Nitro (.amplify-hosting).

    [x] Resiliencia de PostgreSQL serverless (server/utils/db.ts):

        - Validar que DATABASE_SSL=true configure correctamente TLS para conexiones remotas.

        - Ajustar connectionTimeoutMillis (ej. 10000 ms) y tamaño de pool moderado (ej. max: 5) para tolerar el cold start cuando la base se despierta tras 5 minutos de inactividad.

## 9.3 Auditoría Pre-Deploy Local

Ejecutar y confirmar salida limpia antes de tocar la consola de AWS:

    [x] Suite completa y tipado:
    
    ```
    pnpm test
    pnpm typecheck
    ```
    
    [x] Auditoría de dependencias de producción (ignorando devDependencies del ETL local como xlsx):
    Bash

    ```
    pnpm audit --prod
    ```
    
    [x] Build de producción para Amplify y verificación de cero secretos filtrados en el bundle cliente:
    Bash

    ```
    NITRO_PRESET=aws-amplify pnpm build
    grep -rnE "postgresql://|USDA_API_KEY|FATSECRET_" .amplify-hosting/static/ || echo "OK: sin secretos expuestos"
    ```

## 9.4 Provisionamiento y Despliegue en AWS Amplify (Consola AWS)

    [ ] Crear app y conectar repositorio: Vincular el repo de GitHub (rama main) en AWS Amplify.

    [ ] Base de datos y variables de entorno:

        - Provisionar PostgreSQL serverless en Amplify (Plan Basic) y cargar en Hosting → Environment variables:

            - DATABASE_URL

            - DATABASE_SSL=true

            - USDA_API_KEY (opcional)

            - FATSECRET_CLIENT_ID y FATSECRET_CLIENT_SECRET (opcionales)

    [ ] Protección de acceso (Single-User):

        - En Hosting → Access control, activar Basic Auth (usuario y contraseña) para la rama main para mantener tu diario privado y proteger las cuotas de APIs externas.

    [ ] Migraciones y carga del catálogo en producción (ejecutado una sola vez desde tu máquina local):
    Bash

    ```
    DATABASE_URL="<url-produccion>" DATABASE_SSL=true pnpm db:migrate
    DATABASE_URL="<url-produccion>" DATABASE_SSL=true pnpm db:import --all --cleanup-demo-seed
    
    ```
## 9.5 Verificación en Producción (Smoke Test)

    [ ] Salud del sistema y extensiones: Consultar GET https://<tu-app>[.amplifyapp.com/api/health](https://.amplifyapp.com/api/health) y verificar ok, pgTrgmEnabled: true y unaccentEnabled: true.

    [ ] Cabeceras de seguridad: Verificar en respuesta HTTP (curl -I) la presencia de Strict-Transport-Security, X-Frame-Options, X-Content-Type-Options, Permissions-Policy (camera=(self)) y Cache-Control: private, no-store en /api/health.

    [ ] Prueba end-to-end en celular (PWA + HTTPS):

        - Abrir la URL en el navegador móvil e instalarla en pantalla de inicio (Agregar a pantalla principal).

        - Configurar biometría, meal_slots y meta inicial en /perfil.

        - Buscar "pasta de mani", "arroz blanco crudo" y "pechuga" en el modal del Dashboard.

        - Escanear un código de barras real con la cámara para validar permisos sobre HTTPS, cascada externa y cacheo en PostgreSQL.

        - Probar el flujo inline "+ Crear alimento" y "Carga rápida".

Criterio de salida: Aplicación accesible únicamente mediante Basic Auth sobre HTTPS, con cabeceras de seguridad activas, catálogo argentino cargado en PostgreSQL serverless y flujo completo (búsqueda, escáner, carga rápida, recetas y progreso) funcionando en celular y escritorio.
