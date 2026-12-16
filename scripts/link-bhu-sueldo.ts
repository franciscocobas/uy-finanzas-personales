// Vincula cada comprobante de "Cuota BHU" con el "Sueldo la diaria" del mismo mes
// (adjustsTransactionId). No modifica montos: los sueldos históricos ya están ajustados.
// Uso: pnpm tsx scripts/link-bhu-sueldo.ts          → solo muestra lo que haría
//      pnpm tsx scripts/link-bhu-sueldo.ts --apply  → guarda los vínculos
import { PrismaClient } from "../lib/generated/prisma/client"
import { PrismaPg } from "@prisma/adapter-pg"
import * as dotenv from "dotenv"

dotenv.config({ path: ".env" })

const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL! })
const prisma = new PrismaClient({ adapter })

const apply = process.argv.includes("--apply")
const monthKey = (d: Date) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`

async function main() {
  const bhu = await prisma.concept.findMany({ where: { name: "Cuota BHU" } })
  const sueldo = await prisma.concept.findMany({ where: { name: "Sueldo la diaria" } })
  if (bhu.length !== 1 || sueldo.length !== 1) {
    throw new Error(`Se esperaba un concepto de cada uno (BHU: ${bhu.length}, sueldo: ${sueldo.length})`)
  }

  const cuotas = await prisma.transaction.findMany({
    where: { conceptId: bhu[0].id, adjustsTransactionId: null },
    orderBy: { date: "asc" },
  })
  const sueldos = await prisma.transaction.findMany({ where: { conceptId: sueldo[0].id } })

  const sueldosPorMes = new Map<string, typeof sueldos>()
  for (const s of sueldos) {
    const key = monthKey(s.date)
    sueldosPorMes.set(key, [...(sueldosPorMes.get(key) ?? []), s])
  }

  const links: { cuotaId: string; sueldoId: string }[] = []
  for (const c of cuotas) {
    const key = monthKey(c.date)
    const delMes = sueldosPorMes.get(key) ?? []
    if (delMes.length !== 1) {
      console.log(`${key}  cuota ${c.amount}  → OMITIDA (${delMes.length} sueldos en el mes)`)
      continue
    }
    console.log(`${key}  cuota ${c.amount}  → sueldo ${delMes[0].amount}`)
    links.push({ cuotaId: c.id, sueldoId: delMes[0].id })
  }

  console.log(`\n${links.length} vínculos de ${cuotas.length} cuotas sin vincular.`)
  if (!apply) {
    console.log("Modo prueba: no se guardó nada. Correr con --apply para guardar.")
    return
  }

  await prisma.$transaction(
    async (tx) => {
      for (const l of links) {
        await tx.transaction.update({ where: { id: l.cuotaId }, data: { adjustsTransactionId: l.sueldoId } })
      }
    },
    { timeout: 60_000 }
  )
  console.log("Vínculos guardados.")
}

main()
  .catch((e) => {
    console.error(e)
    process.exit(1)
  })
  .finally(() => prisma.$disconnect())
