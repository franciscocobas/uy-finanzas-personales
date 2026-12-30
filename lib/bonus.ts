// Aguinaldo: la doceava parte de lo que aporta a BPS en cada semestre.
// Diciembre a mayo se cobra en junio; junio a noviembre, en diciembre.
// La base es el "Imp. Jub." de los recibos, que ya deja afuera el salario vacacional.
import type { PayslipType } from "@/lib/generated/prisma/client"

// Montepío 15% + FONASA 3% + FRL 0,1%, como en los recibos de aguinaldo.
// El resto del FONASA, si corresponde, se descuenta en el sueldo de ese mes.
const NET_FACTOR = 1 - 0.181

export type BonusPayslip = {
  type: PayslipType
  year: number
  month: number
  contributionBase: number
  netPay: number
}

export type Bonus = {
  payYear: number
  payMonth: 6 | 12
  /** Doceava parte de los recibos cargados del semestre */
  accrued: number
  accruedNet: number
  /** Meses ya terminados sin recibo de sueldo: el cálculo está incompleto */
  missing: { year: number; month: number }[]
  /** Solo si el semestre no terminó: completa los meses que faltan con el promedio reciente */
  projected: number | null
  projectedNet: number | null
  /** Recibo de aguinaldo cargado, si hay */
  receipt: { nominal: number; net: number } | null
}

export function semesterMonths(payYear: number, payMonth: 6 | 12) {
  return payMonth === 6
    ? [{ year: payYear - 1, month: 12 }, ...[1, 2, 3, 4, 5].map((month) => ({ year: payYear, month }))]
    : [6, 7, 8, 9, 10, 11].map((month) => ({ year: payYear, month }))
}

const index = (p: { year: number; month: number }) => p.year * 12 + p.month

export function calculateBonus(
  payslips: BonusPayslip[],
  payYear: number,
  payMonth: 6 | 12,
  today: { year: number; month: number }
): Bonus {
  const months = semesterMonths(payYear, payMonth)
  const inSemester = (p: BonusPayslip) => months.some((m) => index(m) === index(p))
  const total = payslips
    .filter((p) => p.type !== "BONUS" && inSemester(p))
    .reduce((sum, p) => sum + p.contributionBase, 0)

  const salaries = payslips.filter((p) => p.type === "SALARY")
  const pending = months.filter((m) => !salaries.some((p) => index(p) === index(m)))
  const missing = pending.filter((m) => index(m) < index(today))
  const inProgress = index(months[5]) >= index(today)

  const recent = [...salaries].sort((a, b) => index(b) - index(a)).slice(0, 6)
  const average = recent.reduce((sum, p) => sum + p.contributionBase, 0) / (recent.length || 1)
  const projected = inProgress ? (total + average * pending.length) / 12 : null

  const receipts = payslips.filter((p) => p.type === "BONUS" && p.year === payYear && p.month === payMonth)

  return {
    payYear,
    payMonth,
    accrued: total / 12,
    accruedNet: (total / 12) * NET_FACTOR,
    missing,
    projected,
    projectedNet: projected === null ? null : projected * NET_FACTOR,
    receipt: receipts.length
      ? {
          nominal: receipts.reduce((sum, p) => sum + p.contributionBase, 0),
          net: receipts.reduce((sum, p) => sum + p.netPay, 0),
        }
      : null,
  }
}

/** Próximo aguinaldo que se está generando en el mes dado */
export function currentBonus(today: { year: number; month: number }): { payYear: number; payMonth: 6 | 12 } {
  if (today.month === 12) return { payYear: today.year + 1, payMonth: 6 }
  return { payYear: today.year, payMonth: today.month <= 5 ? 6 : 12 }
}

/**
 * Pagos de sueldo agrupados por el mes trabajado. El sueldo se cobra a principios del
 * mes siguiente; si entra después del día 20 (ej: 30/04) se toma como del mismo mes.
 */
export function paymentsToPayslips(payments: { date: Date; amount: number }[]): BonusPayslip[] {
  const byMonth = new Map<string, BonusPayslip>()
  for (const { date, amount } of payments) {
    const offset = date.getUTCDate() > 20 ? 0 : -1
    const worked = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + offset, 1))
    const year = worked.getUTCFullYear()
    const month = worked.getUTCMonth() + 1
    const key = `${year}-${month}`
    const entry = byMonth.get(key) ?? { type: "SALARY", year, month, contributionBase: 0, netPay: 0 }
    entry.contributionBase += amount
    entry.netPay += amount
    byMonth.set(key, entry)
  }
  return [...byMonth.values()]
}

/** Año y mes actuales en Uruguay. */
export function currentYearMonth() {
  const [year, month] = new Date()
    .toLocaleDateString("en-CA", { timeZone: "America/Montevideo" })
    .split("-")
    .map(Number)
  return { year, month }
}
