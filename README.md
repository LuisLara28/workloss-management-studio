# Workloss Management Studio

Aplicación de escritorio para Windows (Tauri 2 + React + SQLite) para analizar pérdidas de manufactura,
investigar problemas, dar seguimiento a contramedidas y gestionar proyectos de mejora continua.
Funciona 100 % local: sin Internet, sin servidores, sin cuentas.

> Estado: **versión 1.7.0, fases 1 a 6 completadas** más las correcciones de la revisión con datos reales (shell, SQLite, Overview, importación de datos, Production
> Orders, Workloss Analytics, Program Investigation, Action Tracker, Projects y ahorros, estilos Glass/Studio/Field,
> objetivos de desempeño, la vista de 28 días, Overview configurable, Needs Attention, Report Center, Settings e
> instalador de Windows). Novedades en `RELEASE_NOTES.md`; detalle y verificación en `IMPLEMENTATION_STATUS.md`.

## Instalar (usuarios)

1. Ejecuta `Workloss Management Studio_1.2.4_x64-setup.exe`. Se instala para tu usuario, sin permisos de
   administrador, con acceso en el menú Inicio y en el escritorio.
2. Windows SmartScreen puede avisar que el instalador no está firmado: *Más información → Ejecutar de todas formas*.
   (Firmarlo requiere un certificado de firma de código de la empresa.)
3. La primera vez la app crea su base de datos vacía. Importa tus archivos en **Data Management** o carga la demo
   desde el Overview.

Para actualizar, instala la versión nueva encima: la base de datos se conserva y se actualiza sola al abrir.
Solo corre una copia de la app; si la abres otra vez, se trae al frente la ventana abierta.

### Si tus Cognos de septiembre se llaman `Workloss_Full_Detail_9-30-2026.csv` (1.0.4 o anterior)

Las versiones hasta la 1.0.4 no leían la fecha de nombres con mes de un dígito y les ponían la fecha del día de la
importación; por eso los archivos de octubre y noviembre saltaron esas órdenes como si fueran más viejas. La 1.0.5
corrige las fechas al abrir. Después, en **Data Management → Import**, elige todos los `Workloss_Full_Detail_*.csv`
(y, si quieres, también todos los `Jomar_Defect_Details_*.csv`), marca **Include files imported before** y elige
**Import all**. Ya se pueden elegir los 63 Jomar a la vez: cada archivo se lee completo solo mientras se importa.

### Si importaste los Jomar antes que los Cognos (1.0.3 o anterior)

Hasta la 1.0.3, un renglón de defecto cuya orden todavía no estaba importada se saltaba (*Not linked*). Si importaste
los `Jomar_Defect_Details_*.csv` antes que los `Workloss_Full_Detail_*.csv`, no se guardó ningún defecto. Desde la
1.0.4 esos renglones esperan a su orden y se ligan solos cuando importas el Cognos. Para recuperar los que se saltaron:

1. **Data Management → Import**: elige todos los `Jomar_Defect_Details_*.csv` a la vez (el aviso amarillo dice cuántos
   archivos faltan).
2. Marca **Include files imported before** y elige **Import all**. Los renglones de órdenes que ya existen se ligan;
   los demás quedan esperando su orden (no cuentan en ninguna cifra mientras esperan).

### Si vienes de la 1.0.0: limpiar los defectos repetidos

Los archivos Jomar repiten unos 29 días y cambian columnas de los renglones de un día para otro; la 1.0.0 guardaba
cada renglón cambiado otra vez. La 1.0.1 toma cada archivo como una foto de los días que cubre. Para limpiar lo que ya
tienes:

1. **Data Management → Import**: elige todos los `Jomar_Defect_Details_*.csv` a la vez.
2. Marca **Include files imported before** y elige **Import all**. La app importa del más nuevo al más viejo y cada
   día queda como en el archivo más nuevo que lo cubre. El aviso de días por refrescar desaparece al terminar.
3. **Data Management → Backups → Compact database**: hace un respaldo y libera el espacio.
Desinstalar quita el programa pero **no** borra tus datos (`%APPDATA%\com.workloss.studio\`).

## Compilar (desarrollo) — requisitos en Windows 10/11

1. **Node.js 22 LTS** (22.13 o superior; las pruebas usan `node:sqlite`).
2. **Rust estable** con el toolchain MSVC: <https://rustup.rs>.
3. **Visual Studio 2022 Build Tools** con la carga de trabajo *Desarrollo para el escritorio con C++*.
4. **WebView2**: ya viene instalado en Windows 10/11 actualizados.

## Uso

```bash
npm install                # dependencias
npm run tauri dev          # abre la app de escritorio en modo desarrollo
npm run tauri build        # genera los instaladores
```

Los instaladores quedan en:

- `src-tauri/target/release/bundle/nsis/Workloss Management Studio_1.2.4_x64-setup.exe`
- `src-tauri/target/release/bundle/msi/Workloss Management Studio_1.2.4_x64_en-US.msi`

Alternativas:
- Sin instalar Rust: sube el proyecto a GitHub y ejecuta el flujo **Windows installer**
  (`.github/workflows/windows-installer.yml`) desde *Actions*, o sube una etiqueta como `v1.2.4`; los instaladores quedan
  como artefacto.
- Desde Linux (Ubuntu 24.04): `sudo scripts/build-windows-on-linux.sh` genera el instalador NSIS con MinGW. Así se
  compilaron los instaladores entregados.

`npm run dev` abre solo la interfaz en el navegador (modo *Browser preview*, con una base SQLite en
WebAssembly guardada en IndexedDB). Sirve para revisar diseño; los datos reales viven en la app de escritorio.

## Verificaciones

```bash
npm run typecheck   # TypeScript estricto, 0 errores
npm test            # 319 pruebas: migraciones, integridad, cálculos, agregación, persistencia, demo, importación, analytics, investigaciones, acciones, proyectos, objetivos, desempeño de 28 días, reportes, configuración, productividad y movimiento
npm run test:rust   # pruebas del backend Rust (transacciones, respaldo/restauración, rutas de exportación y adjuntos)
npm run check       # todo lo anterior + build de producción
```

## Dónde quedan los datos

| Qué | Ruta en Windows |
| --- | --- |
| Base de datos | `%APPDATA%\com.workloss.studio\workloss.db` |
| Respaldos | `%APPDATA%\com.workloss.studio\backups\` (o la carpeta que elijas en Settings → General) |
| Adjuntos | `%APPDATA%\com.workloss.studio\attachments\` |

Prueba opcional con tu libro real (compara totales contra la hoja `_Staging_Workloss`):

```bash
WMS_REAL_WORKBOOK="C:/Users/lmorales/Documents/Workloss/Workloss_Analysis - MASTER.xlsm" npm test
```

## Importar tus datos

En **Data Management → Import** arrastra uno o varios archivos:

- `Workloss_Full_Detail_YYYY-MM-DD.csv` (UTF-16, separado por tabuladores, tal como sale de Cognos)
- `Jomar_Defect_Details_YYYY-MM-DD.csv`
- El libro maestro `.xlsm` (hoja `_Staging_Workloss` o `Defect Catalog`)

La app reconoce el tipo de archivo, mapea las columnas sola (puedes corregir el mapeo y guardarlo en la fuente),
muestra una vista previa, revisa contra la base con **Check file** y no escribe nada hasta que eliges **Import**.
**Import all** procesa varios archivos en orden de fecha de reporte. Cada importación queda en **History** con sus
errores por fila y se puede revertir con **Roll back** (si una importación posterior tocó las mismas órdenes, primero
se revierte esa).

Importa primero los archivos de Workloss y después los de Jomar: los defectos se ligan a órdenes existentes.

## Investigaciones y acciones

- **Investigations**: lista con filtros; el detalle tiene Details, Analysis (5 Whys, Ishikawa, 8D, PDCA), órdenes ligadas,
  acciones, comentarios y archivos, e historial de cambios. Para cerrar se requieren resultados de validación y ninguna
  acción abierta; editar una investigación cerrada la reabre.
- **Action Tracker**: Kanban (arrastrar y soltar), Table, Calendar y Timeline; alta rápida; subtareas y dependencias.
  Una acción que requiere validación no se puede completar sin resultado real y veredicto de efectividad. Las vencidas se
  marcan sin cambiar su estado y aparecen en la campana de alertas.
- **Seguimiento de contramedidas** (pestaña Actions de la investigación): por cada acción, *Done?* (no / sí, con fecha de
  realización) y *Effective?* (sin revisar / sí / no, con la fecha en que se revisó), el resultado observado y la
  evidencia; se guarda al momento. Una acción hecha que requiere validación queda *In Validation* (no cuenta como
  vencida) hasta su veredicto, y el veredicto pide el resultado observado. Arriba se resumen hechas, efectivas, no
  efectivas, por revisar y vencidas.

## Proyectos y ahorros

- **Projects → Portfolio**: estado y fase, salud del calendario (On track / At risk / Late / Not started), avance con
  una marca del avance esperado, hitos, acciones y ahorros contados.
- **Gantt**: barras de inicio a fecha objetivo con el avance sombreado, hitos como rombos y línea de hoy.
- **Progress**: proyectos en riesgo o atrasados, hitos vencidos y de los próximos 30 días, y en qué fase PDCA/DMAIC van.
- **Savings**: ahorros verificados, estimados sin verificar y contados por mes y por proyecto (año fiscal, últimos
  12 meses o todo). Cada proyecto guarda un monto estimado y uno verificado por mes; cuando un mes se verifica, su
  estimado deja de contar, así nunca se suma dos veces. Un monto verificado exige quién y cuándo lo verificó.
- El detalle del proyecto tiene todos los campos (objetivo, sponsor, equipo, línea base, meta, resultado, riesgos,
  lecciones aprendidas), las fases, hitos, acciones e investigaciones ligadas, ahorros, comentarios, archivos e
  historial. Un proyecto solo se completa cuando no tiene hitos abiertos. Los hitos vencidos también llegan a la campana.

Los montos de ahorro los capturas tú (con su base de cálculo): la app no inventa una fórmula de ahorro.

## Apariencia, objetivos y desempeño de 28 días

- **Settings → Appearance**: estilo **Glass** (predeterminado: azul marino con tarjetas tipo vidrio, acento azul,
  gráficas azul/turquesa; también en claro), **Studio** (monocromático, bento, una barra lateral) o **Field** (barra
  de iconos y panel contextual, superficies grises, acento lima, más denso), claro/oscuro, color de acento, densidad,
  ancho de la barra y animaciones. Se guarda en la base de datos.
- **Settings → Performance Targets**: el objetivo oficial de planta (≤ 2.70 %) ya viene creado. Puedes agregar
  objetivos por máquina, clase o programa y programar cambios futuros: el objetivo anterior termina el día previo y
  su porcentaje no se modifica, así los días pasados se siguen evaluando con el objetivo de su fecha. Cada cambio
  queda en el historial.
- **28-Day Workloss Performance** (Overview y Workloss Analytics): gráfica, tabla con las columnas del reporte de
  Cognos y calendario. Un clic en cualquier día abre **Daily Performance Details**, desde donde puedes iniciar una
  investigación o crear una acción que conserva la fecha, máquina, programa y orden.
- Columnas **pendientes de validación** (marcadas *PV*): Closed %, To Be Reworked $ y el significado de MTD Avg.
- **Overview configurable**: botón **Customize** para agregar, quitar, cambiar tamaño y arrastrar widgets; cada
  widget se puede ver en pantalla completa. El acomodo se guarda en tu equipo; **Reset layout** vuelve al layout
  predeterminado que eliges en Settings → Appearance (Standard, Executive, Analysis u Operations).
- **Needs Attention**: acciones vencidas, próximos vencimientos, validaciones pendientes, días con Workloss alto,
  programas recurrentes, datos incompletos e investigaciones sin acciones. Cada elemento abre su registro.

- **Fondo y movimiento** (Settings → Appearance, 1.6.0): fondos animados con los colores del tema activo (Aurora
  Flow, Industrial Topography, Material Flow, Data Network, Liquid Glass, Static o tu propio MP4, WebM o imagen,
  guardado solo en tu equipo), tarjetas tipo vidrio, brillo de bordes, velocidad, intensidad, opacidad y desenfoque,
  por tema o para todos, modo de bajo rendimiento y revisión de contraste. Se ve en todas las páginas (o solo en el
  Overview, si lo eliges). Solo es
  presentación: no cambia cálculos, filtros ni reportes; los PDF nunca incluyen el fondo. Detalle en `docs/MOTION.md`.

Los días con Workloss negativo (créditos mayores que la pérdida) aparecen como *Not evaluated (negative)*: no cuentan
como días dentro del objetivo ni en el porcentaje de cumplimiento, pero sus montos sí suman en los totales.

## Reportes

En **Report Center** eliges el reporte, la fecha y las secciones; la vista previa muestra exactamente lo que se exporta.

| Reporte | Periodo |
| --- | --- |
| Daily Workloss | el día elegido (incluye los defectos de los 5 programas principales) |
| Weekly Workloss | 7 días naturales que terminan en la fecha elegida |
| Monthly Workloss | del día 1 del mes a la fecha elegida |
| 28-Day Program Trend | 28 días que terminan en la fecha elegida, por semana |
| Investigations, Actions, Projects | estado al momento de generar |
| Executive Summary | meses, semanas y periodo actual; 28 días de planta > máquina > clase > defectos recurrentes por programa |

**Executive Summary** sigue el reporte Top3 Executive del Excel y se navega por máquina: en la barra sobre la vista
previa eliges la máquina (por defecto la de mayor Net Workloss) y, si quieres, una o varias clases; también al dar clic
en las gráficas de máquinas y clases. Incluye las gráficas mensual y semanal (columnas de Net Workloss y línea de
Workloss % con etiquetas; el periodo en curso más claro), la dirección de los dos últimos periodos cerrados, mes y
semana a la fecha contra los mismos días del periodo anterior, el desglose planta > máquina > clase > defectos
recurrentes (costo en 3 o más días de producción), tarjetas de enfoque por programa con los últimos 5 días de
producción, la tendencia (últimos 2 contra los 2 anteriores, ±10 % = sin cambio material), las órdenes de esos días, la
causa raíz y las acciones de su investigación, y los anexos (eventos aislados ≥ $500, defectos no de proceso y los
últimos 3 meses cerrados). Los umbrales vienen de la macro del Excel y se cambian en Settings → Calculation rules.

El encabezado lleva título, planta, quién lo prepara, notas, periodo y filtros (máquinas, programas y clases de la
barra de filtros). **PDF** se genera en tu equipo, sin servicios externos; **Excel** guarda números reales con formato
(una hoja por tabla); **CSV** abre bien en Excel con acentos. Las columnas pendientes de validación salen marcadas.

## Configuración

- **Settings → General**: moneda, formato de fecha, mes de inicio del año fiscal, periodo inicial de los filtros,
  nombre de planta y autor para los reportes, y carpeta de respaldos.
- **Settings → Master data**: máquinas (nombre, Flame/Bake, orden, uso en Workloss, activa), departamentos,
  responsables y prioridades. UNKNOWN (órdenes sin máquina) está en *Counted, hidden in lists*: no aparece en listas,
  conteos ni gráficas por máquina, pero su costo sí suma en los totales, igual que en Cognos.
- **Bake ligada a su laminado**: cada orden de SLO01 se liga a la orden que hizo el laminado que consume (por ejemplo
  251025BK consume 251025LAM hecho en SLF01). En Production Orders se ve *SLO01 ← SLF01* y en el panel de la orden,
  la orden de laminado. Con **Settings → Calculation rules → Bake loss under its flame machine**, el Workloss y los
  defectos de la Bake se agrupan bajo SLF01 en gráficas, Pareto y filtro de máquina (sin duplicar montos).
  No se borran registros porque el historial los usa; se desactivan. Los registros demo son de solo lectura.
- **Settings → Defect classification**: categoría de cada defecto (Process-related, Non-process, Operational losses,
  Unexplained, Unclassified). Los rankings y tendencias de defectos cuentan solo Process-related salvo que el filtro
  *Defects* de cada vista diga otra cosa; el Workloss oficial siempre cuenta todo.
- **Settings → Calculation rules**: base del Workloss %, ajuste de Pre-Lam, corridas mínimas, recurrencia, programa
  crítico, categorías de defecto que cuentan en rankings, tolerancia de calendario de proyectos, umbrales de Needs Attention y **Data lag**
  (días que todavía están llegando; 2 por omisión: el 2 de diciembre los datos completos llegan al 30 de noviembre). **Restore defaults**
  regresa a los valores del libro maestro. Cada cambio queda en la bitácora de auditoría.
- **Settings → Productivity sources**: carpeta *Productivity Reports* del descargador de Cognos (con las carpetas
  `oee`, `events`, `inspection`, `rolls` y `setup`) y botón **Import now**. La app solo lee esa carpeta. También las
  definiciones de KPI aprobadas o preliminares y el reloj de las horas de eventos.

## Datos de productividad (fase 1)

**Productivity Data** (grupo System) muestra las cinco fuentes Cognos de productividad por mes: qué archivo está
activo (*Verified* o *Manually confirmed*), cuáles se rechazaron o quedaron en revisión y por qué, los hallazgos de
calidad de datos con su renglón original, la conciliación de horas OEE contra el registro de eventos y los KPIs
**preliminares** (OEE de flama, tiempos de eventos, inspección, rollos por unidad y cobertura). Importar la misma
carpeta otra vez no cambia nada; una descarga nueva del mismo mes reemplaza la activa y la anterior queda como
historial. Nada de esto modifica el Workloss. Detalle en `docs/PRODUCTIVITY.md`.

**Flame Productivity** (grupo Monitor) muestra el OEE de SLF01 y SLF02 (aprobado: End Of Shift y Break son paros
planeados, cantidades en yardas): tendencia por día, semana o mes, a dónde se fue el tiempo planeado en horas y en
yardas, OEE con sus tres pilares (A, P, Q) por día o las horas que perdió cada pilar, paros no planeados por motivo,
programas y órdenes ordenados por horas perdidas (cada orden con sus días, paros, renglones de origen y liga a la orden
de Workloss) y el desglose por turno, supervisor y líder (preliminar).

**Downtime** (grupo Monitor) usa el registro de eventos de todas las máquinas: paro no planeado (todo motivo excepto
End Of Shift y Break), paros planeados, tiempo corriendo y disponibilidad por mes, grupo (CUT, FLM, FRM, INS) o
máquina; Pareto por motivo con acumulado, tendencia, máquina × motivo, turnos (preliminar) y una sección *Check before
using* con eventos de más de 24 h, sin motivo o sin duración. Cada motivo abre sus eventos, las órdenes con más horas
y el renglón original de cada evento. Desde la 1.7.0 cada evento muestra su programa (por la orden de Workloss, los
registros de rollos de la orden o, si no, por el stock item cuando ese item siempre es del mismo programa) y hay una
tabla de paro no planeado por programa.

## Datos de demostración

En el Overview vacío, **Load demo data** carga 90 días sintéticos y reproducibles (Flame 1, Flame 2 y Bake,
12 programas ficticios, defectos recurrentes, un evento aislado, investigaciones, acciones vencidas y proyectos con
ahorros estimados y verificados). Todo queda marcado con `is_demo = 1`. **Remove demo data** (banner o `Ctrl K`)
los borra sin tocar tus registros; si un registro tuyo usa una máquina o programa del demo, ese catálogo se conserva.

## Atajos

`Ctrl K` paleta de comandos · `Ctrl B` barra lateral · `Ctrl Shift L` tema claro/oscuro · `1`–`6` rango 7/14/28/90 días/MTD/mes anterior ·
`G` + letra para navegar (`G O` Overview, `G A` Analytics, …) · `?` lista de atajos.

## Reglas de cálculo

Las fórmulas viven en un solo motor (`src/services/calc/engine.ts`) y sus parámetros en la configuración `calc.config`.
Los valores por defecto replican lo que usa tu libro `Workloss_Analysis - MASTER.xlsm` (DAX y Power Query):
`WL % = Net Workloss ÷ (FGC − Pre-Lam ajustado)`, Pre-Lam ajustado = `Pre-Lam − Net WL` cuando Pre-Lam ≠ 0,
programa elegible con ≥ 10 corridas, recurrencia y *Largest PO share*. Ver `docs/CALCULATIONS.md`.

## SheetJS

El registro npm solo publica `xlsx@0.18.5`, que tiene avisos de seguridad conocidos. Se usa para leer los archivos
que tú eliges y para exportar a Excel. En un equipo con acceso a `cdn.sheetjs.com` actualízalo con:

```bash
npm install https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz
```

## Documentación

- `docs/ARCHITECTURE.md` — capas, decisiones y hallazgos del entorno
- `docs/DATABASE.md` — esquema y reglas de integridad
- `docs/CALCULATIONS.md` — fórmulas, origen y parámetros
- `docs/PRODUCTIVITY.md` — motor de datos de productividad (fase 1): fuentes Cognos, snapshots, calidad de datos y KPIs preliminares
- `ROADMAP.md`, `IMPLEMENTATION_STATUS.md`
