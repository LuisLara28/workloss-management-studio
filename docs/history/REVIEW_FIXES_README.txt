WORKLOSS STUDIO - Correcciones de la revision (7 dic 2026)

Base: el ZIP workloss-studio-source.zip que subiste hoy (con Personnel, Rotation, Plant Intelligence,
Reconciliation, Snapshot Audit V2 y UX/Report/Visual V3 ya aplicados).

Instalacion: cierra la app, extrae este ZIP en la raiz del proyecto (donde esta package.json) y deja
que reemplace los archivos. No hay migraciones nuevas ni dependencias nuevas.
Despues: npm run typecheck, npm test, npm run tauri dev.

Cambios:
1. Executive Summary, tabla "Orders in the chart days" de cada tarjeta: el turno ahora sale de las
   reglas del Power Query (vista order_personnel) en lugar de la columna shift guardada, que en los
   archivos Cognos viene vacia, asi que antes se veia "-". Se agrego la columna Leader, como en el
   Excel (DATE, PO, SHIFT, LEADER, NET WL $, WL %, DEFECT $). Aplica en la vista previa, PDF, Excel y CSV.
2. Shift schedule: reemplazar el calendario completo, los cambios de personal, las asignaciones nuevas
   y la rotacion planeada ahora quedan registrados en el log de auditoria (entity_type shift_schedule),
   igual que los cambios en acciones, investigaciones y proyectos.
3. Pruebas nuevas en tests/personnel.test.ts: el registro de auditoria y la tabla del Executive con
   el ejemplo de tu README (PO 1200058439, Clinton 2 dic 03:01:20 -> Night del 1 dic, lider Juan).

Archivos:
  src/repositories/executive.repo.ts
  src/services/executive.service.ts
  src/services/reports/builders.ts
  src/repositories/personnel.repo.ts
  src/repositories/personnel-changes.ts
  src/repositories/personnel-rotation.ts
  tests/personnel.test.ts

Verificado aqui: typecheck sin errores, 211 pruebas pasan (4 omitidas que requieren tus archivos reales),
build de produccion, las 34 paginas y vistas abiertas en el navegador sin errores de consola, los 11 estilos
en claro y oscuro, PDF de los reportes Daily, Weekly y Executive.
