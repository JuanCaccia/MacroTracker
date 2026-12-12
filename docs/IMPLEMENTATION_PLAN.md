# Plan de Implementación por Fases — MacroTracker

Este documento define el roadmap técnico y funcional de **MacroTracker** basado en la arquitectura de 3 capas (`domain/`, `server/api/`, `database/`) y el diseño dirigido por pantallas definido en [PromptInicial.md](../PromptInicial.md).

---

## Principios Arquitectónicos Transversales

1. **Separación estricta de capas:**
   - `domain/`: TypeScript puro, sin imports de Vue, Nuxt, Nitro ni PostgreSQL. Testeado con Vitest.
   - `server/`: BFF (Backend for Frontend), repositorios SQL parametrizados y Adapters de fuentes externas (`OFF`, `USDA`) con cacheo local.
   - `database/` + `scripts/`: Migraciones SQL puras versionadas, índice difuso `pg_trgm`, seeds e importadores de datasets argentinos (**Argenfoods UNLu**, **ENNyS 2**).
   - `app/`: UI mobile-first en Nuxt 4 + Tailwind CSS v4 (dark mode por defecto, PWA).
2. **Invariantes del modelo de datos:**
   - Normalización obligatoria a **100 g / 100 ml** en `foods`; porciones caseras en `food_servings`.
   - **Snapshots inmutables** en `food_logs` (`food_name_snapshot`, `*_snapshot`).
   - **Patrón Composite** para recetas (`foods.is_recipe = true` + `recipe_ingredients`).
   - **Historial inmutable de metas** en `nutrition_goals` (cerrar `end_date` y crear nueva fila).
   - **Fechas calendario puras (`YYYY-MM-DD`, sin huso horario):** el cliente siempre calcula y envía la fecha local del dispositivo (`YYYY-MM-DD`); el backend y el driver `pg` (OID `1082`) tratan `DATE` como string calendario puro sin conversiones a UTC/`TIMESTAMPTZ` (evita corrimientos de día en Argentina UTC-3 después de las 21:00).
   - **Sin recetas anidadas en el MVP:** solo alimentos base (`is_recipe = false`) pueden ser ingredientes en `recipe_ingredients`, evitando ciclos y recálculos en cascada.
   - Portabilidad entre **PostgreSQL local (Docker/Podman)** y **AWS Amplify PostgreSQL serverless** solo cambiando variables de entorno (`DATABASE_URL`, `DATABASE_SSL`).

---

## Fase 1 — Fundación Técnica, PostgreSQL, Migraciones y Seed *(Completada)*

**Objetivo:** Dejar listo el esqueleto completo y verificable del proyecto para empezar a desarrollar dominio y features con feedback rápido.

- [x] Reorganizar Nuxt 4 en la raíz del repositorio y configurar `pnpm`.
- [x] Integrar **Tailwind CSS v4** (`@tailwindcss/vite`) con tema oscuro minimalista mobile-first.
- [x] Configurar **Vitest** enfocado en lógica pura en `domain/`.
- [x] Configurar conexión a **PostgreSQL 17** (`server/utils/db.ts`) con pool, manejo de SSL por entorno y `docker-compose.yml` local.
- [x] Implementar runner de migraciones SQL versionadas (`scripts/db/migrate.ts`) y migración inicial `database/migrations/001_initial_schema.sql` (extensión `pg_trgm`, tablas, índices y restricciones de integridad).
- [x] Crear dataset de seed de alimentos comunes/argentinos (`scripts/seed/data/common-foods.json`) + importador reutilizable (`scripts/seed/lib/import-foods.ts`) preparado para futuros JSON normalizados de Argenfoods UNLu y ENNyS 2 + script `scripts/seed/seed.ts`.
- [x] Agregar endpoint `/api/health` para validar estado del servidor, conexión a Postgres y disponibilidad de `pg_trgm`.

**Criterio de salida:** `pnpm test`, `pnpm typecheck`, `pnpm build`, `pnpm db:migrate` y `pnpm db:seed` ejecutan de forma limpia e idempotente.

---

## Fase 2 — Capa de Dominio Pura (`domain/`) + Suite de Tests Unitarios *(Completada)*

**Objetivo:** Implementar y blindar con Vitest toda la matemática nutricional y reglas de negocio antes de acoplarlas a endpoints o UI.

- [x] `domain/types.ts`: Tipos base (`CalendarDate`, `Sex`, `ActivityLevel`, `GoalType`, `FoodSource`, `MacrosPer100g`, `NormalizedFoodInput`, `DailyNutritionSummary`, etc.).
- [x] `domain/date.ts`: Validación estricta y aritmética de fechas calendario puras (`YYYY-MM-DD`) sin dependencias de timezone del entorno.
- [x] `domain/energy.ts`:
  - Ecuación **Mifflin-St Jeor** para TMB y cálculo de TDEE inicial por nivel de actividad.
  - Cálculo de metas diarias de calorías y macros para `CUT`, `BULK`, `MAINTAIN`, `RECOMP` según ritmo semanal (~7700 kcal/kg).
- [x] `domain/nutrition.ts`:
  - Normalización estricta a 100 g / 100 ml (desde porción o receta completa).
  - Cálculo de macros por cantidad en gramos o `food_serving`.
  - Cálculo de macros por 100 g y por porción para recetas (patrón Composite) con campo opcional **`yieldWeightG`** (peso final cocido): si se informa, divide por `yieldWeightG`; si se omite, usa la suma de gramos de ingredientes.
  - Validación de coherencia calórica ($\text{kcal} \approx 4P + 4C + 9G$ con tolerancia configurable; marca `is_verified = false` ante discrepancias).
- [x] `domain/weight.ts`:
  - **Media móvil de 7 días** sobre serie temporal de `weight_logs` (manejando días faltantes).
- [x] `domain/adaptive-tdee.ts`:
  - Algoritmo de **TDEE adaptativo** (requiere mínimo 14 días de peso + calorías): cruza variación semanal de media móvil de peso contra ingesta calórica real promedio para estimar gasto real y sugerir ajuste calórico acotado.
  - **Filtro de días incompletos:** ignora días con `0 kcal` o por debajo de un piso configurable (por defecto `< 50%` del TMB) y exige un mínimo de días válidos por semana (ej. `>= 5` de 7, configurable) antes de emitir una sugerencia, devolviendo motivo claro si los datos no alcanzan.
- [x] Tests unitarios exhaustivos en `domain/__tests__/*.test.ts` cubriendo casos borde (fechas sin timezone, recetas con/sin peso cocido, días incompletos en TDEE, pesos faltantes, valores 0, discrepancias calóricas, recetas vacías, objetivos extremos).

**Criterio de salida:** 100% de reglas de dominio cubiertas y pasando en `pnpm test`.

---

## Fase 3 — Catálogo de Alimentos, Normalización Multi-Fuente y Patrón Adapter (`server/`) *(Completada)*

**Objetivo:** Resolver la búsqueda unificada y la normalización confiable desde múltiples fuentes externas y locales hacia `foods`.

- [x] Repositorio `server/repositories/foods.repo.ts`:
  - Búsqueda difusa con `pg_trgm` (`similarity()` + `ILIKE` + orden por relevancia y verificación).
  - Búsqueda exacta por código de barras (`idx_foods_barcode`).
  - Consulta de alimentos recientes y frecuentes desde `food_logs`.
  - CRUD de alimentos `CUSTOM` + `food_servings`.
  - CRUD de recetas (`is_recipe = true` + `recipe_ingredients`), soportando `yield_weight_g` opcional (migración `002_recipe_yield_weight.sql`), validando que todos los ingredientes tengan `is_recipe = false` (sin recetas anidadas ni ciclos), recalculando macros por 100 g y actualizando su `food_serving` "1 porción".
- [x] Patrón Adapter en `server/adapters/food-sources/`:
  - Interfaz común `FoodSourceAdapter` que retorna `NormalizedFoodCandidate[]`.
  - `open-food-facts.adapter.ts`: búsqueda por texto y lookup por código de barras (priorizando productos de Argentina `779...`, mapeo de porciones y validación de coherencia calórica).
  - `usda-fdc.adapter.ts`: fallback para alimentos genéricos y micronutrientes (usando `USDA_API_KEY` en variables de entorno).
- [x] Servicio de caché/importación (`server/services/food-catalog.service.ts`):
  - Al seleccionar o consultar un alimento externo válido, se normaliza a 100 g, se valida con `domain/nutrition.ts` (`is_verified`) y se cachea automáticamente en PostgreSQL (`foods` + `food_servings`).
- [x] CLI de importación masiva (`scripts/seed/import-dataset.ts`) listo para ingestar archivos JSON normalizados de **Argenfoods UNLu** y **ENNyS 2**.
- [x] Endpoints REST en `server/api/foods/` y `server/api/recipes/`:
  - `GET /api/foods/search` (búsqueda **exclusivamente local** con `pg_trgm`, instantánea mientras el usuario escribe).
  - `GET /api/foods/external/search` (consulta **explícita** bajo demanda a Open Food Facts / USDA, disparada solo por botón del usuario).
  - `POST /api/foods/cache` (cacheo explícito al seleccionar un candidato externo).
  - `GET /api/foods/barcode/[code]` (local -> fallback OFF -> caché automático).
  - `GET /api/foods/recent` (recientes / frecuentes para carga en 1 tap).
  - `GET/POST /api/foods` y `GET/PATCH/DELETE /api/foods/[id]` (alimentos custom).
  - `POST /api/recipes` y `GET/PATCH/DELETE /api/recipes/[id]` (recetas Composite sin anidamiento).

---

## Fase 4 — API del Diario, Peso Corporal, Perfil y Metas (`server/api/`) *(Completada)*

**Objetivo:** Exponer la API completa para las 4 pantallas del MVP respetando todas las invariantes de negocio.

- [x] **Diario (`server/api/diary/`):**
  - `GET /api/diary/[date]`: valida `date` como `YYYY-MM-DD` (nunca calcula "hoy" en UTC del servidor); devuelve `profile`, `meal_slots`, `food_logs` agrupados por slot, totales del día, meta activa vigente para esa fecha (`null` si aún no se configuró), `needsOnboarding` y peso registrado de ese día.
  - `POST /api/diary/logs`: recibe `loggedDate` (`YYYY-MM-DD`), calcula macros con `domain/nutrition.ts` y persiste snapshots inmutables en `food_logs`.
  - `PATCH /api/diary/logs/[id]` y `DELETE /api/diary/logs/[id]`: editar cantidad/slot (escalando proporcionalmente los snapshots congelados) o eliminar ítem.
- [x] **Peso y Progreso (`server/api/weight/`, `server/api/progress/`):**
  - `PUT /api/weight/[date]` / `DELETE /api/weight/[date]` (upsert/eliminación por `YYYY-MM-DD` calendario puro) y `GET /api/weight?from=YYYY-MM-DD&to=YYYY-MM-DD`.
  - `GET /api/progress/summary?today=YYYY-MM-DD`: combina `weight_logs` + media móvil 7d + adherencia semanal (kcal/proteína vs. meta) + cálculo de **TDEE adaptativo** (con filtro de días incompletos y mínimo de días válidos por semana).
- [x] **Perfil y Metas (`server/api/profile/`, `server/api/goals/`):**
  - `GET /api/profile` y `PUT /api/profile` (biometría + `meal_slots`, maneja tabla vacía sin error).
  - `GET /api/goals` (meta activa + historial) y `POST /api/goals` (recibe `effectiveDate` en `YYYY-MM-DD`, cierra `end_date` de la meta anterior y crea la nueva fila en transacción).

---

## Fase 5 — Interfaz Mobile-First Dirigida por Pantallas (`app/`) *(Completada)*

**Objetivo:** Construir una experiencia rápida, limpia y en modo oscuro pensada para uso diario desde el celular y escritorio.

### 5.1 Shell & Componentes Base
- [x] Layout responsive con barra de navegación inferior en móvil y navegación lateral limpia en escritorio para las 4 vistas: `/`, `/recetas`, `/progreso`, `/perfil`.
- [x] Componentes reutilizables accesibles: barras de progreso de macros (`MacroProgressBar`), escáner de código de barras (`BarcodeScanner`), gráfico SVG de peso (`WeightChart`), inputs numéricos optimizados para teclado móvil (`inputmode="decimal"`), toasts y skeletons.

### 5.2 Dashboard Diario (`/`)
- [x] **Estado inicial sin perfil/meta:** si `user_profile` está vacío o no existe meta activa en `nutrition_goals`, muestra una tarjeta guiada de configuración inicial con acceso directo a `/perfil` (sin romper barras de progreso por división por cero).
- [x] Selector de fecha `< Ayer | Hoy | Mañana >` con date picker opcional, calculando siempre `Hoy` en hora local del dispositivo (`YYYY-MM-DD`).
- [x] Tarjeta resumen diario: calorías (consumidas / meta / restantes) + 3 barras horizontales (Proteínas, Carbohidratos, Grasas) protegidas contra denominadores `0`.
- [x] Bloques dinámicos según `user_profile.meal_slots`: ítems registrados, subtotal de kcal/macros, edición rápida, eliminación y botón `+ Agregar`.
- [x] Input discreto de registro rápido de peso del día actual.
- [x] **Modal "Agregar Alimento" (`AddFoodModal`):**
  - Buscador local instantáneo (`pg_trgm` contra PostgreSQL mientras se escribe) + **botón explícito "Buscar en Open Food Facts / USDA"** para consultar APIs externas bajo demanda, con indicador de fuente y verificación.
  - Escáner de código de barras con cámara (`BarcodeDetector` nativo con fallback manual `779...`).
  - Pestaña **Recientes / Frecuentes** para carga en 1 tap.
  - Selector en gramos o porciones (`food_servings`) con vista previa en vivo de kcal y macros antes de confirmar.

### 5.3 Mis Recetas y Alimentos (`/recetas`)
- [x] Creador/editor de recetas: nombre, buscador de ingredientes base (`is_recipe = false`) en gramos, campo "Porciones que rinde" y campo opcional **"Peso final cocido (g)"** (`yield_weight_g`, con preview automático por 100 g y por porción).
- [x] Creador/editor rápido de alimento personalizado (carga por 100 g o por porción con normalización automática y alerta visual si hay incoherencia calórica).
- [x] Listado filtrable y editable de recetas y alimentos propios.

### 5.4 Progreso y Tendencias (`/progreso`)
- [x] Gráfico interactivo liviano de **Peso diario vs. Media móvil de 7 días**.
- [x] Resumen de **adherencia semanal** (promedio real de calorías y proteínas vs. meta activa).
- [x] Tarjeta de **TDEE Adaptativo**: muestra diagnóstico de progreso hasta completar 14 días válidos, y al cumplirlos muestra gasto estimado real + sugerencia de ajuste calórico accionable en 1 clic.

### 5.5 Perfil y Metas (`/perfil`)
- [x] Formulario de biometría (sexo, fecha de nacimiento, altura, nivel de actividad) con preview en vivo de TMB/TDEE.
- [x] Configurador de meta (`CUT`, `BULK`, `MAINTAIN`, `RECOMP`), ritmo semanal y reparto de macros (automático vía `domain/energy.ts` con override manual) + historial de metas.
- [x] Editor de `meal_slots` (agregar, renombrar, reordenar y eliminar bloques de comida).

---

## Fase 6 — PWA, Pulido UX y Despliegue en AWS Amplify *(Completada)*

**Objetivo:** Dejar la aplicación lista para uso real diario desde el teléfono y presentable como proyecto de portfolio.

- [x] Configuración PWA (`public/manifest.webmanifest`, `public/icon.svg`, `public/sw.js` sin cachear `/api/*`, plugin `app/plugins/pwa.client.ts`, `theme-color` y meta tags iOS/Android).
- [x] Revisión de rendimiento móvil (bundle cliente liviano ~120 kB gzip, gráfico SVG sin librerías pesadas), estados vacíos guiados, manejo de errores y accesibilidad básica.
- [x] Configuración de despliegue en **AWS Amplify** (`amplify.yml` con `NITRO_PRESET=aws-amplify`, SSL configurable hacia PostgreSQL mediante variables de entorno).
- [x] Documentación final en `README.md` (arquitectura, decisiones técnicas, cómo levantar local, cómo correr tests/migraciones/seeds y cómo importar Argenfoods/ENNyS 2).






--- 

# 5 Criticas(pequeñas) del plan, para pensar previo a la fase 2
Hay 5 detalles concretos que te conviene ajustar o tener presentes antes de arrancar la Fase 2 para evitar bugs clásicos en apps de nutrición:
1. Fechas sin huso horario (crítico en Argentina)

En la Fase 4 (GET /api/diary/[date] y PUT /api/weight/[date]), nunca calcules "hoy" en el servidor con new Date() en UTC: a las 22:00 en Córdoba, en UTC ya es mañana y te va a registrar la cena en el día siguiente.

    Regla: El frontend siempre calcula y envía YYYY-MM-DD en hora local del dispositivo, y el backend trata logged_date como una fecha calendario pura (DATE), sin conversiones a TIMESTAMPTZ.

2. Peso cocido opcional en recetas (domain/nutrition.ts)

El plan calcula los macros de una receta sumando los gramos de ingredientes. En la práctica, si hacés un guiso o arroz, el agua que se evapora o absorbe cambia el peso total: 100 g de arroz crudo + agua terminan pesando ~280 g cocidos.

    Ajuste: Permití un campo opcional yield_weight_g (peso final cocido) al crear la receta. Si lo cargás, el cálculo "por 100 g" usa ese peso final; si lo dejás vacío, usa la suma de los ingredientes.

3. Días incompletos en el TDEE adaptativo (domain/adaptive-tdee.ts)

Si un domingo te olvidás de loguear la cena y cerrás el día con 800 kcal, promediar ese día te va a arruinar el cálculo del TDEE real (la app va a creer que quemás mucho menos de lo que realmente gastás).

    Ajuste: En el algoritmo de la Fase 2, filtrá o ignorá días con 0 kcal (o por debajo de un piso razonable, ej. menos del 50% de tu TMB) y exigí un mínimo de días válidos por semana (ej. al menos 4 o 5 de 7) antes de emitir una sugerencia de ajuste.

4. Búsqueda externa explícita y sin ciclos en recetas (Fase 3)

    Open Food Facts / USDA: La búsqueda por texto en OFF suele tardar 2–4 segundos y devolver ruido. Dejá que el input del modal dispare solo la búsqueda local (pg_trgm) mientras escribís, y poné un botón explícito ("Buscar en Open Food Facts / USDA") para consultar las APIs externas solo cuando no encontraste el alimento en tu base.

    Recetas anidadas: En POST/PATCH /api/recipes, prohibí que una receta sea ingrediente de otra (o validá que ingredient_food_id tenga is_recipe = false). Te ahorra ciclos infinitos y recálculos en cascada en el MVP.

5. Estado inicial sin perfil (user_profile vacío)

Como no hay login ni registro, la primera vez que abras / en un entorno limpio no va a existir fila en user_profile ni meta activa en nutrition_goals.

    Ajuste: En la Fase 5, asegurate de que / maneje ese estado vacío (por ejemplo, redirigiendo a /perfil o mostrando una tarjeta de configuración inicial) en lugar de romper las barras de progreso por división por cero.
