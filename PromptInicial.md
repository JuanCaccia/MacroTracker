# Contexto y Objetivo del Proyecto
Quiero construir una aplicación web responsive (mobile-first, pensada para usarse como PWA desde el celular y también desde escritorio) para el trackeo diario de calorías, macronutrientes, peso corporal y planificación de metas nutricionales (déficit, volumen, mantenimiento y recomposición corporal).

Es una app de uso personal (por ahora **sin sistema de usuarios ni login**), diseñada con estándares de calidad y arquitectura limpia para incluirla en mi portfolio profesional.

---

# Stack Tecnológico y Estrategia de Despliegue
* **Framework Full-Stack:** Nuxt (Vue 3 + TypeScript + Composition API).
* **Estilos y UI:** Tailwind CSS (diseño limpio, minimalista, modo oscuro por defecto, optimizado para carga rápida en móvil).
* **Base de Datos:** PostgreSQL 17.
* **Testing:** Vitest para lógica de dominio pura.
* **Despliegue objetivo:** AWS Amplify (Plan Basic / serverless):
  * Hosting del frontend y server routes de Nuxt.
  * PostgreSQL serverless integrado en Amplify.
  * El código debe estar preparado para correr localmente con Docker/Postgres local y desplegarse en Amplify cambiando solo variables de entorno.

---

# Arquitectura y Separación de Responsabilidades
Dividí el proyecto en tres capas bien desacopladas:

1. **Capa de Dominio Pura (`domain/`):**
   * Funciones puras en TypeScript, sin dependencias de Vue, Nuxt ni base de datos, cubiertas por tests unitarios con Vitest.
   * Responsabilidades:
     * Ecuación **Mifflin-St Jeor** para TMB y cálculo de TDEE inicial según nivel de actividad.
     * Cálculo de metas diarias (calorías y macros) según objetivo (`CUT`, `BULK`, `MAINTAIN`, `RECOMP`) y ritmo semanal (usando ~7700 kcal/kg como referencia).
     * **Media móvil de 7 días** para el peso corporal.
     * Algoritmo de **TDEE adaptativo** (cruza variación de media móvil de peso semanal contra promedio real de calorías consumidas para sugerir ajustes).
     * Validación de coherencia calórica para datos externos ($\text{kcal} \approx 4P + 4C + 9G$, marcando `is_verified = false` si hay discrepancia significativa).
     * Cálculo de macros por porción y normalización a 100 g.

2. **Capa BFF / Integraciones (`server/api/`):**
   * Implementa el **Patrón Adapter** para consultar APIs externas sin exponer credenciales en el cliente y traducir sus respuestas a nuestro modelo interno `FoodItem` normalizado a 100 g:
     * **Open Food Facts API:** búsqueda on-demand y por código de barras (especialmente productos de Argentina `779...`).
     * **USDA FoodData Central API:** fallback para alimentos genéricos o micronutrientes (usando API Key en variables de entorno).
   * Cuando se obtiene un alimento externo válido, se cachea automáticamente en nuestra tabla `foods` de PostgreSQL para evitar llamadas repetidas.
   * Dejar preparada la estructura (o un script en `scripts/seed`) para importar datasets locales argentinos (**Argenfoods UNLu** y **ENNyS 2**) en formato JSON normalizado como seed inicial de la base de datos.

3. **Capa de Datos (`database/`):**
   * Migraciones SQL limpias en PostgreSQL.
   * Uso de la extensión `pg_trgm` para búsqueda difusa (tolerante a errores de tipeo) sobre `foods(name)`.

---

# Reglas de Dominio e Invariantes
1. **Normalización estricta a 100 g / 100 ml:** Todo alimento en `foods` almacena sus macros por cada 100 g. Las porciones caseras ("1 huevo", "1 taza", "1 porción") se guardan en `food_servings` como traductores a gramos.
2. **Snapshots inmutables en el diario:** Al registrar un consumo en `food_logs`, se guarda la referencia `food_id` pero se congelan el nombre y los macros calculados en ese momento (`*_snapshot`). Editar o borrar un alimento del catálogo nunca debe alterar el historial pasado.
3. **Patrón Composite para Recetas:** Una receta es un registro más en `foods` con `is_recipe = true`, vinculado a sus ingredientes en `recipe_ingredients`. Así, el diario solo consume `food_id` sin lógica duplicada.
4. **Historial de metas:** Nunca sobrescribir la meta anterior; cerrar `end_date` y crear un nuevo registro en `nutrition_goals` para mantener trazabilidad histórica.
5. **Single-user preparado para escalar:** Usar una tabla `user_profile` de una sola fila (sin auth por ahora).
6. **Comidas configurables:** Guardar `meal_slots` como `JSONB` en `user_profile` (ej. `["Desayuno", "Almuerzo", "Merienda", "Cena"]`) y guardar el nombre del slot como texto en `food_logs`.

---

# Esquema Inicial de Base de Datos (PostgreSQL)
Usá este esquema como base para las migraciones iniciales:

```sql
CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE TABLE user_profile (
    id              UUID PRIMARY KEY,
    sex             VARCHAR(10) NOT NULL, -- 'MALE', 'FEMALE'
    birth_date      DATE NOT NULL,
    height_cm       SMALLINT NOT NULL,
    activity_level  VARCHAR(20) NOT NULL, -- 'SEDENTARY', 'LIGHT', 'MODERATE', 'ACTIVE'
    meal_slots      JSONB NOT NULL DEFAULT '["Desayuno", "Almuerzo", "Merienda", "Cena"]'::jsonb,
    updated_at      TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE nutrition_goals (
    id                  UUID PRIMARY KEY,
    goal_type           VARCHAR(20) NOT NULL, -- 'CUT', 'BULK', 'MAINTAIN', 'RECOMP'
    weekly_rate_kg      NUMERIC(3,2) DEFAULT 0.00,
    target_kcal         INTEGER NOT NULL,
    target_protein_g    NUMERIC(5,1) NOT NULL,
    target_carbs_g      NUMERIC(5,1) NOT NULL,
    target_fat_g        NUMERIC(5,1) NOT NULL,
    start_date          DATE NOT NULL,
    end_date            DATE -- NULL = meta activa
);

CREATE TABLE weight_logs (
    id              UUID PRIMARY KEY,
    logged_date     DATE UNIQUE NOT NULL,
    weight_kg       NUMERIC(5,2) NOT NULL,
    notes           TEXT
);

CREATE TABLE foods (
    id                  UUID PRIMARY KEY,
    name                VARCHAR(255) NOT NULL,
    brand               VARCHAR(150),
    barcode             VARCHAR(50),
    source              VARCHAR(30) NOT NULL, -- 'ARGENFOODS', 'ENNYS2', 'OFF', 'USDA', 'CUSTOM'
    external_id         VARCHAR(100),
    is_recipe           BOOLEAN DEFAULT FALSE,
    is_verified         BOOLEAN DEFAULT TRUE,
    kcal_per_100g       NUMERIC(6,2) NOT NULL,
    protein_per_100g    NUMERIC(5,2) NOT NULL,
    carbs_per_100g      NUMERIC(5,2) NOT NULL,
    fat_per_100g        NUMERIC(5,2) NOT NULL,
    fiber_per_100g      NUMERIC(5,2),
    extra_nutrients     JSONB DEFAULT '{}'::jsonb,
    created_at          TIMESTAMPTZ DEFAULT NOW()
);

CREATE UNIQUE INDEX idx_foods_barcode ON foods(barcode) WHERE barcode IS NOT NULL;
CREATE INDEX idx_foods_name_trgm ON foods USING gin (name gin_trgm_ops);

CREATE TABLE food_servings (
    id              UUID PRIMARY KEY,
    food_id         UUID NOT NULL REFERENCES foods(id) ON DELETE CASCADE,
    label           VARCHAR(100) NOT NULL,
    grams           NUMERIC(6,2) NOT NULL
);

CREATE TABLE recipe_ingredients (
    recipe_food_id      UUID NOT NULL REFERENCES foods(id) ON DELETE CASCADE,
    ingredient_food_id  UUID NOT NULL REFERENCES foods(id) ON DELETE RESTRICT,
    grams               NUMERIC(7,2) NOT NULL,
    PRIMARY KEY (recipe_food_id, ingredient_food_id)
);

CREATE TABLE food_logs (
    id                  UUID PRIMARY KEY,
    logged_date         DATE NOT NULL,
    meal_slot           VARCHAR(50) NOT NULL,
    food_id             UUID REFERENCES foods(id) ON DELETE SET NULL,
    food_name_snapshot  VARCHAR(255) NOT NULL,
    quantity_g          NUMERIC(7,2) NOT NULL,
    kcal_snapshot       NUMERIC(7,2) NOT NULL,
    protein_snapshot    NUMERIC(6,2) NOT NULL,
    carbs_snapshot      NUMERIC(6,2) NOT NULL,
    fat_snapshot        NUMERIC(6,2) NOT NULL,
    logged_at           TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_food_logs_date ON food_logs(logged_date);




Diseño Dirigido por Pantallas (MVP)
1. Dashboard Diario (/)

    Navegación de fecha: Selector < Ayer | Hoy | Mañana > con calendario opcional.

    Resumen de progreso diario: Indicador principal de Calorías (consumidas / meta / restantes) y 3 barras de progreso horizontales para Proteínas, Carbohidratos y Grasas.

    Bloques de comidas dinámicos: Se renderizan según user_profile.meal_slots. Cada bloque muestra los ítems registrados, su subtotal de kcal/macros, opción de editar/eliminar y un botón + Agregar.

    Registro rápido de peso: Input discreto para cargar/actualizar el peso del día actual.

    Modal / Pop-up "Agregar Alimento":

        Buscador unificado (primero Postgres local con búsqueda difusa; botón o fallback para buscar en Open Food Facts / USDA).

        Botón de escáner de código de barras usando la cámara del navegador (html5-qrcode o BarcodeDetector).

        Pestaña Recientes / Frecuentes para carga en 1 tap.

        Selector de cantidad en gramos o por porciones guardadas (food_servings), con vista previa en vivo de los macros antes de confirmar.

2. Mis Recetas y Alimentos (/recetas)

    Creador de recetas: Nombre, buscador para agregar ingredientes en gramos y campo "Porciones que rinde" (calcula automáticamente los macros por 100 g y crea un food_serving de "1 porción").

    Creador de alimento personalizado: Formulario rápido (nombre, marca opcional, kcal y macros por 100 g o por porción) para cargar alimentos propios.

    Listado editable de recetas y alimentos propios creados.

3. Progreso y Tendencias (/progreso)

    Gráfico de Peso diario vs. Media móvil de 7 días.

    Resumen de adherencia semanal (promedio real de calorías y proteínas vs. meta activa).

    Tarjeta de TDEE Adaptativo: cuando existan al menos 14 días de registros de peso y calorías, mostrar el gasto estimado real y sugerir un ajuste calórico.

4. Perfil y Metas (/perfil)

    Formulario de biometría (sexo, fecha de nacimiento, altura, nivel de actividad).

    Configurador de meta (CUT, BULK, MAINTAIN, RECOMP), ritmo semanal deseado y reparto de macros (cálculo automático con opción de ajuste manual). Al guardar, cierra la meta anterior y crea una nueva en nutrition_goals.

    Editor de comidas del día (meal_slots): agregar, renombrar, reordenar o quitar bloques de comida.



