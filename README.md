# MacroTracker

Aplicación web responsive (**mobile-first / PWA**) para el seguimiento diario de calorías, macronutrientes, peso corporal y planificación de metas nutricionales (`CUT`, `BULK`, `MAINTAIN`, `RECOMP`) con normalización multi-fuente estricta a 100 g y algoritmo de **TDEE adaptativo**.

---

## Stack Tecnológico

- **Full-Stack:** Nuxt 4 (Vue 3 + TypeScript + Composition API + Nitro)
- **UI & Estilos:** Tailwind CSS v4 (modo oscuro por defecto, mobile-first, PWA instalable)
- **Base de Datos:** PostgreSQL 17 (`pg`, migraciones SQL puras versionadas, búsqueda difusa `pg_trgm`)
- **Testing:** Vitest (capa de dominio pura y adapters de normalización externa)
- **Despliegue:** Preparado para **AWS Amplify Hosting** (`amplify.yml` + `NITRO_PRESET=aws-amplify`) y PostgreSQL serverless vía variables de entorno

---

## Arquitectura en 3 Capas

```text
domain/                     # Lógica nutricional pura (sin Vue, Nuxt ni PostgreSQL)
  date.ts                   # Fechas calendario puras YYYY-MM-DD (sin corrimiento UTC)
  nutrition.ts              # Normalización a 100 g, recetas Composite (con yieldWeightG), coherencia 4P+4C+9G
  energy.ts                 # Mifflin-St Jeor (TMB/TDEE) y metas diarias (~7700 kcal/kg)
  weight.ts                 # Media móvil de 7 días tolerante a días faltantes
  adaptive-tdee.ts          # TDEE adaptativo (14 días, filtro de días incompletos < 50% TMB)

server/                     # Capa BFF, repositorios SQL y Patrón Adapter
  adapters/food-sources/    # Open Food Facts (AR 779...) y USDA FoodData Central
  repositories/             # SQL parametrizado (foods, recipes, diary, weight, profile, goals)
  services/                 # Orquestación de búsqueda externa explícita y caché en PostgreSQL
  api/                      # Endpoints REST para las 4 vistas del MVP + /api/health

database/ & scripts/        # Capa de Datos y CLI
  database/migrations/      # Migraciones SQL versionadas (pg_trgm, constraints, índices)
  scripts/db/migrate.ts     # Runner transaccional idempotente con checksums SHA-256
  scripts/seed/             # Seed de alimentos comunes/argentinos + importador Argenfoods / ENNyS 2

app/                        # Interfaz mobile-first (Nuxt 4)
  pages/index.vue           # Dashboard Diario (/) + AddFoodModal + BarcodeScanner
  pages/recetas.vue         # Mis Recetas y Alimentos (/recetas)
  pages/progreso.vue        # Progreso, Media Móvil 7d y TDEE Adaptativo (/progreso)
  pages/perfil.vue          # Biometría, Meal Slots y Metas Versionadas (/perfil)
```

---

## Reglas de Dominio e Invariantes Clave

1. **Normalización estricta a 100 g / 100 ml:** Todo alimento en `foods` almacena valores por 100 g; las porciones caseras viven en `food_servings`.
2. **Validación de coherencia calórica:** Al importar o crear alimentos se contrasta $\text{kcal} \approx 4P + 4C + 9G$; las discrepancias se marcan con `is_verified = false`.
3. **Snapshots inmutables en el diario:** `food_logs` congela nombre y macros calculados al momento de registrar; editar o borrar alimentos del catálogo nunca altera el historial pasado.
4. **Patrón Composite en recetas (sin ciclos):** Las recetas son registros en `foods` (`is_recipe = true`) con soporte opcional de **peso final cocido** (`yield_weight_g`) y bloqueo de recetas anidadas.
5. **Fechas calendario puras (`YYYY-MM-DD`):** El frontend siempre envía la fecha local del dispositivo y el driver `pg` preserva `DATE` (OID `1082`) sin conversión a huso horario del servidor.
6. **Historial de metas inmutable:** Activar una meta cierra `end_date` de la anterior y crea una nueva fila en `nutrition_goals` dentro de una transacción.
7. **Búsqueda externa explícita:** El buscador del diario consulta únicamente PostgreSQL (`pg_trgm`) al escribir y dispara Open Food Facts / USDA solo al presionar el botón explícito o escanear un código de barras, cacheando automáticamente en `foods`.

---

## Setup Local

### 1. Instalar dependencias y configurar entorno
```bash
pnpm install
cp .env.example .env
```

### 2. Levantar PostgreSQL 17
Con Docker Compose:
```bash
docker compose up -d
```
O con Podman:
```bash
podman run -d --name macrotracker-postgres \
  -e POSTGRES_USER=macrotracker \
  -e POSTGRES_PASSWORD=macrotracker \
  -e POSTGRES_DB=macrotracker \
  -p 5432:5432 postgres:17-alpine
```

### 3. Ejecutar migraciones SQL y seed inicial
```bash
pnpm db:setup
# Equivalente a:
# pnpm db:migrate
# pnpm db:seed
```

### 4. Correr tests y servidor de desarrollo
```bash
pnpm test
pnpm typecheck
pnpm dev
```

Verificá el estado de la API y PostgreSQL en `GET http://localhost:3000/api/health`.

---

## Importación de Datasets Argentinos (Argenfoods UNLu / ENNyS 2)

El importador CLI en [scripts/seed/import-dataset.ts](scripts/seed/import-dataset.ts) ingesta cualquier archivo JSON con el esquema `NormalizedFoodSeedItem[]` (ver [scripts/seed/data/common-foods.json](scripts/seed/data/common-foods.json)), valida coherencia calórica con `domain/nutrition.ts` y hace upsert idempotente en `foods` + `food_servings`:

```bash
pnpm tsx scripts/seed/import-dataset.ts path/to/argenfoods-normalized.json
```

---

## Despliegue en AWS Amplify

El repositorio incluye [amplify.yml](amplify.yml) configurado para compilar Nuxt 4 con el preset oficial `NITRO_PRESET=aws-amplify`:

1. Conectá el repositorio en **AWS Amplify Hosting**.
2. Configurá las variables de entorno en la consola de Amplify:
   - `DATABASE_URL` (cadena de conexión de PostgreSQL en Amplify/RDS)
   - `DATABASE_SSL=true`
   - `USDA_API_KEY` (opcional, para fallback de micronutrientes en USDA FoodData Central)
   - `OFF_USER_AGENT=MacroTracker/1.0 (tu-contacto)`
3. Ejecutá las migraciones (y opcionalmente el seed) contra la base de producción una sola vez:
   ```bash
   DATABASE_URL="postgresql://..." DATABASE_SSL=true pnpm db:migrate
   DATABASE_URL="postgresql://..." DATABASE_SSL=true pnpm db:seed
   ```
