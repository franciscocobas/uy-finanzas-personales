// Carga recibos de sueldo en PDF (la diaria y SUBTE comparten el formato).
// Controla que las líneas sumen los totales impresos y saltea los ya cargados.
// Necesita pdftotext (brew install poppler).
// Uso: pnpm tsx scripts/import-payslips.ts <archivo o carpeta>...          → solo muestra lo que haría
//      pnpm tsx scripts/import-payslips.ts <archivo o carpeta>... --apply  → guarda los recibos
import { execFileSync } from "node:child_process"
import { readdirSync, statSync } from "node:fs"
import { basename, join } from "node:path"
import { PrismaPg } from "@prisma/adapter-pg"
import * as dotenv from "dotenv"
import { PrismaClient } from "../lib/generated/prisma/client"
import type { PayslipLineKind, PayslipType, PayType } from "../lib/generated/prisma/client"

dotenv.config({ path: ".env" })

const JOB_NAMES_BY_RUT: Record<string, string> = {
  "215250410010": "la diaria",
  "218733370018": "SUBTE",
}

const SALARY_CODES = [1, 100]
const BONUS_CODES = [300]
const VACATION_CODES = [124, 129]

const AMOUNT = String.raw`-?[\d.]+,\d\d`

// Los importes se manejan en centésimos para que los controles sean exactos
const toCents = (s: string) => Math.round(Number(s.replaceAll(".", "").replace(",", ".")) * 100)
const toDecimal = (cents: number) => (cents / 100).toFixed(2)
const fmt = (cents: number) => (cents / 100).toLocaleString("es-UY", { minimumFractionDigits: 2 })

function toDate(s: string) {
  const [d, m, y] = s.split("/").map(Number)
  return new Date(Date.UTC(y < 100 ? 2000 + y : y, m - 1, d))
}

type Line = {
  kind: PayslipLineKind
  code: number
  name: string
  quantity?: number
  unitPrice?: number
  rate?: string
  amount: number
}

function parseLine(text: string, kind: PayslipLineKind): Line {
  const m = text.match(new RegExp(String.raw`^\s*(\d{1,3})\s+(.+?)((?:\s+(?:${AMOUNT}|[\d,]+%))+)\s*$`))
  if (!m) throw new Error(`no se entiende la línea "${text.trim()}"`)
  const values = m[3].trim().split(/\s+/)
  const rate = values.find((v) => v.endsWith("%"))
  const numbers = values.filter((v) => !v.endsWith("%")).map(toCents)
  if (numbers.length === 0 || numbers.length > 3) throw new Error(`importes inesperados en "${text.trim()}"`)
  return {
    kind,
    code: Number(m[1]),
    name: m[2].replace(/\s+/g, " ").trim(),
    quantity: numbers.length > 1 ? numbers[0] : undefined,
    unitPrice: numbers.length > 2 ? numbers[1] : undefined,
    rate: rate?.slice(0, -1).replace(",", "."),
    amount: numbers[numbers.length - 1],
  }
}

function parseLines(text: string): Line[] {
  const rows = text.split("\n")
  const header = rows.findIndex((r) => r.includes("Cod. Haberes"))
  const end = rows.findIndex((r) => r.includes("Imp. Jub."))
  if (header < 0 || end < header) throw new Error("no se encontró la tabla de haberes y descuentos")
  // El código del descuento arranca apenas antes o después de su encabezado
  const column = rows[header].indexOf("Cod. Descuentos") - 10

  const lines: Line[] = []
  for (const row of rows.slice(header + 1, end)) {
    if (!row.trim()) continue
    const start = [...row.matchAll(/(?<=^|\s)\d{3}\s+(?=\p{L})/gu)].find((m) => m.index >= column)?.index ?? row.length
    if (row.slice(0, start).trim()) lines.push(parseLine(row.slice(0, start), "EARNING"))
    if (row.slice(start).trim()) lines.push(parseLine(row.slice(start), "DEDUCTION"))
  }
  return lines.sort((a, b) => Number(a.kind === "DEDUCTION") - Number(b.kind === "DEDUCTION"))
}

function getType(text: string, lines: Line[]): PayslipType {
  const has = (codes: number[]) => lines.some((l) => l.kind === "EARNING" && codes.includes(l.code))
  if (/liquidaci[oó]n\s+final|egreso/i.test(text)) return "FINAL"
  if (has(SALARY_CODES)) return "SALARY"
  if (has(BONUS_CODES)) return "BONUS"
  if (has(VACATION_CODES)) return "VACATION"
  throw new Error("no se reconoce el tipo de recibo")
}

function parsePayslip(text: string) {
  const find = (re: RegExp, what: string) => {
    const m = text.match(re)
    if (!m) throw new Error(`falta ${what}`)
    return m[1]
  }
  const amount = (label: string) => toCents(find(new RegExp(String.raw`${label}\s+(${AMOUNT})`), label))

  const rut = find(/R\.U\.T\.:\s*(\d+)/, "el RUT")
  const jobName = JOB_NAMES_BY_RUT[rut]
  if (!jobName) throw new Error(`RUT desconocido: ${rut}`)
  const pay = find(/Remuneración:\s+(\S+)/, "la remuneración")
  if (pay !== "Mensual" && pay !== "Jornalero") throw new Error(`remuneración desconocida: ${pay}`)
  const payType: PayType = pay === "Mensual" ? "MONTHLY" : "DAILY"

  const chargeDate = toDate(find(/Fecha de cargo:\s+([\d/]+)/, "la fecha de cargo"))
  const payDate = text.match(/Fecha de pago\s+([\d/]+)/)?.[1]
  const lines = parseLines(text)
  const vacationPay = text.match(new RegExp(String.raw`Sal\. vacacional\s+(${AMOUNT})`))?.[1]

  const slip = {
    job: { name: jobName, payType, startDate: toDate(find(/Ingreso:\s*([\d/]+)/, "el ingreso")) },
    type: getType(text, lines),
    number: find(/Liquidación:\s+(\d+\s*[A-Z])/, "el número de liquidación").replace(/\s+/g, ""),
    chargeDate,
    payDate: payDate ? toDate(payDate) : null,
    totalEarnings: amount(String.raw`Total Hab\.`),
    totalDeductions: amount(String.raw`Total Desc\.`),
    netPay: amount(String.raw`Líquido a cobrar \$`),
    contributionBase: amount(String.raw`Imp\. Jub\.`),
    vacationPay: vacationPay ? toCents(vacationPay) : null,
    irpfBase: amount(String.raw`Imp\. IRPF`),
    irpfComputable: amount("Computable IRPF"),
    irpfDeductionBase: amount(String.raw`Imp\. Ded\.`),
    lines,
  }

  const sum = (kind: PayslipLineKind) => lines.filter((l) => l.kind === kind).reduce((t, l) => t + l.amount, 0)
  if (sum("EARNING") !== slip.totalEarnings) throw new Error("los haberes no suman el total impreso")
  if (sum("DEDUCTION") !== slip.totalDeductions) throw new Error("los descuentos no suman el total impreso")
  if (slip.totalEarnings - slip.totalDeductions !== slip.netPay) throw new Error("el líquido no cierra")
  return slip
}

type ParsedPayslip = ReturnType<typeof parsePayslip>

// Un PDF puede traer original y copia (o varios recibos): se separan por el pie de cada uno
function parseFile(path: string): ParsedPayslip[] {
  const text = execFileSync("pdftotext", ["-layout", path, "-"], { encoding: "utf8" })
  const parts = text.split("La empresa declara").filter((p) => p.includes("Cod. Haberes"))
  if (parts.length === 0) throw new Error("no parece un recibo de sueldo")
  return parts.map(parsePayslip)
}

function listPdfs(path: string): string[] {
  if (statSync(path).isDirectory()) return readdirSync(path).sort().flatMap((f) => listPdfs(join(path, f)))
  return path.toLowerCase().endsWith(".pdf") ? [path] : []
}

const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL! })
const prisma = new PrismaClient({ adapter })

async function main() {
  const args = process.argv.slice(2)
  const apply = args.includes("--apply")
  const files = args.filter((a) => a !== "--apply").flatMap(listPdfs)
  if (files.length === 0) throw new Error("Indicá al menos un PDF o una carpeta con PDF.")

  const slips = new Map<string, ParsedPayslip>()
  let failed = 0
  for (const file of files) {
    try {
      for (const slip of parseFile(file)) {
        const key = `${slip.job.name} ${slip.number}`
        const previous = slips.get(key)
        if (previous && JSON.stringify(previous) !== JSON.stringify(slip)) {
          throw new Error(`la liquidación ${slip.number} aparece dos veces con datos distintos`)
        }
        slips.set(key, slip)
      }
    } catch (e) {
      failed++
      console.error(`ERROR  ${basename(file)}: ${e instanceof Error ? e.message : e}`)
    }
  }

  const existing = await prisma.payslip.findMany({ select: { number: true, job: { select: { name: true } } } })
  const loaded = new Set(existing.map((p) => `${p.job.name} ${p.number}`))
  const pending: ParsedPayslip[] = []
  const sorted = [...slips].sort(
    ([, a], [, b]) => a.job.name.localeCompare(b.job.name) || a.chargeDate.getTime() - b.chargeDate.getTime()
  )
  for (const [key, s] of sorted) {
    const isLoaded = loaded.has(key)
    if (!isLoaded) pending.push(s)
    console.log(
      [
        isLoaded ? "YA CARGADO" : "NUEVO     ",
        s.job.name.padEnd(9),
        s.chargeDate.toISOString().slice(0, 10),
        s.type.padEnd(8),
        s.number.padEnd(5),
        `${s.lines.length} líneas`.padEnd(9),
        fmt(s.totalEarnings).padStart(10),
        fmt(s.totalDeductions).padStart(10),
        fmt(s.netPay).padStart(10),
      ].join("  ")
    )
  }

  console.log(`\n${files.length} archivos, ${pending.length} recibos nuevos, ${failed} con error.`)
  if (failed > 0) {
    process.exitCode = 1
    if (apply) console.log("No se guardó nada: hay archivos con error.")
    return
  }
  if (!apply) {
    console.log("Modo prueba: no se guardó nada. Correr con --apply para guardar.")
    return
  }

  await prisma.$transaction(
    async (tx) => {
      for (const { job, lines, ...s } of pending) {
        const { id: jobId } = await tx.job.upsert({ where: { name: job.name }, create: job, update: {} })
        await tx.payslip.create({
          data: {
            jobId,
            type: s.type,
            number: s.number,
            year: s.chargeDate.getUTCFullYear(),
            month: s.chargeDate.getUTCMonth() + 1,
            chargeDate: s.chargeDate,
            payDate: s.payDate,
            totalEarnings: toDecimal(s.totalEarnings),
            totalDeductions: toDecimal(s.totalDeductions),
            netPay: toDecimal(s.netPay),
            contributionBase: toDecimal(s.contributionBase),
            vacationPay: s.vacationPay === null ? null : toDecimal(s.vacationPay),
            irpfBase: toDecimal(s.irpfBase),
            irpfComputable: toDecimal(s.irpfComputable),
            irpfDeductionBase: toDecimal(s.irpfDeductionBase),
            lines: {
              create: lines.map((l, position) => ({
                position,
                kind: l.kind,
                code: l.code,
                name: l.name,
                quantity: l.quantity === undefined ? null : toDecimal(l.quantity),
                unitPrice: l.unitPrice === undefined ? null : toDecimal(l.unitPrice),
                rate: l.rate ?? null,
                amount: toDecimal(l.amount),
              })),
            },
          },
        })
      }
    },
    { timeout: 60_000 }
  )
  console.log(`${pending.length} recibos guardados.`)
}

main()
  .catch((e) => {
    console.error(e)
    process.exitCode = 1
  })
  .finally(() => prisma.$disconnect())
