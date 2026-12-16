# Etapa 8: Búsqueda Tokenizada, Catálogo Cotidiano, OFF Resiliente y Creación Inline

Basado en el diagnóstico de puntos débiles del catálogo, implementá las siguientes mejoras en orden:

1. **Búsqueda local tokenizada (`server/repositories/foods.repo.ts` + migración si hace falta):**
   - Reemplazar el `ILIKE '%frase entera%'` por búsqueda por tokens (filtrando stopwords en español como `de`, `con`, `sin`, `en`, `al`, `la`, `el`).
   - Combinar `to_tsvector('spanish', immutable_unaccent(name))` / coincidencia por token con `word_similarity()` de `pg_trgm` para evitar falsos positivos de substrings cortos (ej. `"pollo"` -> `"pimpollo"`, `"pan"` -> `"panceta"`) y permitir búsquedas en cualquier orden (ej. `"arroz blanco crudo"`).
   - Mantener la jerarquía de fuentes (`CUSTOM/Recetas > Everyday/ARGENFOODS > OFF > USDA`).

2. **Módulo "Crear y registrar al vuelo" + "Carga rápida" en `app/components/AddFoodModal.vue`:**
   - Cuando la búsqueda no devuelva el alimento deseado (o el escáner de código de barras devuelva 404), mostrar un botón directo `+ Crear "<query>"` (o `+ Cargar código <barcode>`) que abra un formulario compacto dentro del mismo modal con el nombre o barcode precargado.
   - El formulario debe permitir ingresar macros por 100 g o por porción (normalizando con `domain/nutrition.ts`), mostrar alerta suave de coherencia calórica y, al confirmar, guardar en `POST /api/foods` y registrar inmediatamente en `POST /api/diary/logs` para la fecha y `meal_slot` activos.
   - Agregar una pestaña/modo **"Carga rápida"** para registrar kcal/macros estimados directo en `food_logs` con `food_id = NULL` sin agregar el ítem al catálogo.

3. **Ajuste del adapter de Open Food Facts (`server/adapters/food-sources/open-food-facts.adapter.ts`):**
   - Migrar la búsqueda por texto a `/api/v2/search` (con fallback seguro si hace falta) y subir el timeout a `7000` ms.
   - Quitar `countries_tags_en: 'argentina'` como filtro excluyente y usarlo solo para priorizar en el ordenamiento (junto con códigos `779...`).
   - Relajar el descarte estricto: si tiene kcal y al menos 2 de los 3 macros, completar el faltante con `0` y marcar `is_verified = false`.
   - En `AddFoodModal.vue`, si la búsqueda local devuelve 0 resultados (y la query tiene >= 3 caracteres), ofrecer o disparar automáticamente el fallback a OFF con indicador de carga.

4. **Catálogo cotidiano curado y limpieza de duplicados:**
   - Crear `scripts/seed/data/argentina-everyday.json` con ~80 alimentos básicos cotidianos y fitness de Argentina que faltan en Argenfoods (pasta de maní, pechuga de pollo, atún al natural, claras, whey protein, fideos, arroz integral, galletas de arroz, pan lactal, yogur descremado/griego, queso crema light, almendras, nueces, empanadas, milanesa, etc.), incluyendo `food_servings` útiles (`1 cucharada`, `1 lata`, `1 scoop`, `1 unidad`).
   - Deduplicar los 11 nombres repetidos en `scripts/etl/parsers/argenfoods.parser.ts` y actualizar el seed.

Al finalizar, correr `pnpm test`, `pnpm typecheck` y `pnpm qa:search` incluyendo `"pasta de mani"`, `"arroz blanco crudo"`, `"atun"` y `"pechuga"`.


5. **Cascada ampliada de búsqueda por código de barras (`GET /api/foods/barcode/[code]`):**
   - Implementar una cadena de fallback ordenada: `PostgreSQL local` -> `Open Food Facts (v2 global)` -> `FatSecret API` (si existen `FATSECRET_CLIENT_ID`/`FATSECRET_CLIENT_SECRET` en `.env`) -> `USDA FDC (dataType: Branded por gtinUpc, si existe USDA_API_KEY)`.
   - Normalizar variantes EAN-13 / UPC-A (con y sin cero inicial) antes de devolver 404.
   - Si alguna fuente externa devuelve un resultado válido, normalizarlo a 100 g, validarlo con `domain/nutrition.ts` y cachearlo automáticamente en `foods`.
   - Si todas las fuentes devuelven 404, retornar un estado claro para que `AddFoodModal.vue` abra el formulario inline "+ Cargar código <barcode>" con el código precargado.
