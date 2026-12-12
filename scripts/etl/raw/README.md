# Fuentes Crudas para el ETL (`scripts/etl/raw/`)

Esta carpeta está ignorada por Git (excepto este archivo) para no versionar planillas binarias ni CSVs masivos.

## Estructura esperada

* `scripts/etl/raw/argenfoods/*.xls` (o `.csv`): planillas oficiales de **Argenfoods UNLu** (`http://www.unlu.edu.ar/~argenfood`).
  * El ETL convierte los `.xls` automáticamente vía `libreoffice --headless --convert-to csv` a un directorio temporal y parsea por tags estándar INFOODS (`<ENERC>`, `<PROTCNT>`, `<FAT>`, `<CHOCDF>`, `<CHOAVLDF>`, `<FIBTG>`, `<NA>`, `<K>`, `<CA>`, `<FE>`, `<VITC>`, `<FASAT>`, `<CHOLE>`).
* `scripts/etl/raw/ennys2/*.csv` (opcional): tabla de composición química **a nivel de alimentos/recetas** de ENNyS 2 (no confundir con `Base_Nutrientes.csv`, que contiene totales diarios por persona encuestada).

## Comandos

```bash
# 1. Previsualizar extracción, limpieza y reporte QA sin escribir JSON
pnpm etl:dry-run

# 2. Generar JSONs normalizados en scripts/seed/data/
pnpm etl:run

# 3. Previsualizar carga en PostgreSQL sin escribir filas
pnpm db:import --all --dry-run

# 4. Cargar en PostgreSQL limpiando los 25 alimentos de prueba seed-*
pnpm db:import --all --cleanup-demo-seed

# 5. Auditar ranking de 10 búsquedas comunes en español
pnpm qa:search
```
