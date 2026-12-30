# Finanzas Personales - Contexto del Proyecto

App de finanzas personales para uso exclusivamente personal, accesible desde el celular via URL (web app responsiva).

## Package manager

pnpm

## Stack

- **Next.js 16** (App Router, Turbopack)
- **TypeScript**
- **Tailwind CSS v4**
- **shadcn/ui** (preset Nova, componentes Radix)
- **Prisma 7** (con @prisma/adapter-pg)
- **PostgreSQL en Neon**
- **Auth.js v5** con Credentials (email/password)
- **Deploy en Vercel**

## Estado actual

- [x] Proyecto Next.js creado
- [x] shadcn/ui instalado y configurado (preset Nova, Radix)
- [x] Prisma 7 + Neon configurados (con @prisma/adapter-pg)
- [x] Auth.js v5 con Credentials (email/password), login funcionando
- [x] Modelos de base de datos: User, Account, Category, Concept, Transaction
- [x] UI de cuentas con saldos
- [x] UI de categorías y conceptos (CRUD), conceptos pueden marcarse como recurrentes (con meses específicos opcionales), cambiar de categoría y activarse/desactivarse
- [x] UI de transacciones con filtro por año/mes (URL params) y filtro por categoría (client-side)
- [x] Crear, editar y eliminar transacciones (con confirmación inline)
- [x] Transferencias como doble entrada vinculada por transferId
- [x] Página de importación con flujo multi-paso (subir archivo → previsualizar → revisar)
- [x] Parsers de importación para BROU y BROU Recompensa
- [x] Scripts de migración histórica (movimientos.xlsx) y seeds (cuentas, categorías, conceptos)
- [x] Home: promedio mensual de ingresos/egresos/ahorro de los últimos 6 meses completos
- [x] Home: tracker de pagos recurrentes del mes (filtra por meses configurados)
- [x] Home: gastos del mes corriente vs promedio por categoría (cada categoría enlaza a /transacciones con el filtro aplicado vía `?category=<id>`)
- [x] Top loading bar en navegación entre páginas
- [x] Buscador de comprobantes histórico en /transacciones/buscar (busca por descripción y concepto)
- [x] /presupuesto: tabla anual de ingresos/egresos por concepto con selector de año
- [x] Recordatorios por email (Resend) vía cron de Vercel (lunes y día 10 de cada mes)
- [x] /preguntar: preguntas en lenguaje natural que Claude responde consultando la base con un rol de solo lectura (`DATABASE_URL_READONLY`, sin acceso a `User`); cada pregunta se guarda en `SavedQuestion` y se muestra en un historial (ver de nuevo sin volver a pagar, borrar). Una tabla nueva necesita `GRANT SELECT` para `finanzas_readonly` y sumarse al esquema de `lib/preguntar.ts`
- [x] Parser de importación para Prex (lee columnas por encabezado: soporta el export viejo y el nuevo de nov-2026)
- [x] /sueldos: recibos por trabajo y año, con sus haberes y descuentos (modelos `Job`, `Payslip`, `PayslipLine`). Se cargan desde los PDF con `pnpm tsx scripts/import-payslips.ts <archivo o carpeta> [--apply]`; no generan transacciones
- [x] /sueldos: aguinaldo por semestre (`lib/bonus.ts`): según recibo, generado y estimado del próximo. En SUBTE también según lo cobrado (un doceavo de los ingresos `Sueldo SUBTE`), porque la cooperativa lo calcula sobre lo que paga
- [x] /sueldos es un módulo con menú propio: `components/sidebar.tsx` cambia según la ruta, con un botón para pasar de un módulo al otro
- [x] /sueldos/irpf (`lib/irpf.ts`): estimación anual juntando los trabajos, con hijo a cargo al 50% y cuota BHU. Cada enero hay que agregar la BPC del año

## Modelo de transferencias

Las transferencias se guardan como **dos registros** vinculados por `transferId`:
- Registro saliente: `type=TRANSFER, accountId=origen, description="→ Destino"`
- Registro entrante: `type=TRANSFER, accountId=destino, description="← Origen"`
- Al eliminar una, se eliminan ambas
- Excluir del cálculo de ingresos/egresos en reportes filtrando `type != TRANSFER`

## Importación de bancos

Los parsers viven en `lib/importers/`. Cada banco implementa la interfaz `BankParser`:
```ts
interface BankParser {
  parse(buffer: ArrayBuffer, options?: ParseOptions): RawMovement[]
}
```
`RawMovement` retorna `accountName` (no ID) — el formulario resuelve el ID contra la DB.

`ParseOptions.usdRate`: en BROU Recompensa el formulario pide una cotización opcional; si se completa, los gastos en USD se convierten a pesos (monto × cotización) y la descripción guarda el monto original (`... (USD 5.99)`).

Descuentos BROU Recompensa: las filas `DTO.BROU-...` no se importan como ingreso; se restan de la compra en pesos del mismo día cuyo monto da un porcentaje redondo (múltiplo de 5 %) y la descripción queda `... (dto. BROU 23.03)`. Si no hay compra que coincida, queda como ingreso con aviso en la revisión.

Telepeaje BROU Recompensa: las filas con `CVU` en la descripción, del mismo día y mismo importe, se agrupan en un solo egreso (`OFICINA CENTRAL CVU (8 × 167)`).

Bancos implementados: `brou.ts`, `brou-recompensa.ts`, `prex.ts`

## Modelo de conceptos recurrentes

Los conceptos tienen `recurring: Boolean` y `recurringMonths: Int[]`:
- `recurringMonths` vacío = aplica todos los meses (comportamiento por defecto)
- `recurringMonths` con valores = solo aplica esos meses (ej: `[3, 7, 11]` = Mar, Jul, Nov)

El filtro se aplica en el tracker de home y en el cron de recordatorios:
```ts
c.recurringMonths.length === 0 || c.recurringMonths.includes(currentMonth)
```

En `/categorias`, al marcar un concepto como recurrente aparece una fila de 12 botones de meses para configurar cuáles aplican.

## Preferencias de trabajo

- Avanzar paso a paso, sin saltear ni agrupar pasos.
- App para uso personal: no priorizar diseño diferenciador.
- El usuario puede pedir que Claude haga el commit directamente.
