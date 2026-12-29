// IRPF anual por rentas de trabajo (declaración 1102), juntando todos los trabajos.
// Verificado contra la declaración del ejercicio 2025.
import type { PayslipLineKind, PayslipType } from "@/lib/generated/prisma/client"
import { calculateBonus } from "@/lib/bonus"

// Se actualiza por decreto cada enero
const BPC: Record<number, number> = { 2025: 6576, 2026: 6864 }

// Topes anuales en BPC y tasa de cada franja (persona física)
const BRACKETS = [
  { upTo: 84, rate: 0 },
  { upTo: 120, rate: 0.1 },
  { upTo: 180, rate: 0.15 },
  { upTo: 360, rate: 0.24 },
  { upTo: 600, rate: 0.25 },
  { upTo: 900, rate: 0.27 },
  { upTo: 1380, rate: 0.31 },
  { upTo: Infinity, rate: 0.36 },
]

// Las deducciones restan 14% si los ingresos no pasan de 180 BPC anuales, y 8% si pasan
const DEDUCTION_THRESHOLD_BPC = 180
// Un hijo menor a cargo (20 BPC por año) atribuido al 50%
const DEPENDENTS_BPC = 20 * 0.5
const MORTGAGE_CAP_BPC = 36

const CONTRIBUTION_CODES = [500, 502, 503, 505] // Montepío, FONASA y FRL
const IRPF_CODES = [504]
const MORTGAGE_CODES = [608] // BHU

export function calculateIrpf(bpc: number, income: number, bonusIncome: number, deductions: number) {
  let previous = 0
  let scaleTax = 0
  let marginalRate = 0
  for (const { upTo, rate } of BRACKETS) {
    const taxed = Math.min(income, upTo * bpc) - previous
    if (taxed <= 0) break
    scaleTax += taxed * rate
    marginalRate = rate
    previous = upTo * bpc
  }
  const deductionRate = income <= DEDUCTION_THRESHOLD_BPC * bpc ? 0.14 : 0.08
  const deductionCredit = deductions * deductionRate
  // Aguinaldo y salario vacacional pagan la tasa más alta alcanzada, salvo que las
  // deducciones ya cubran todo el impuesto del resto de los ingresos
  const bonusTax = deductionCredit >= scaleTax ? 0 : bonusIncome * marginalRate
  return {
    scaleTax,
    deductionRate,
    deductionCredit,
    bonusTax,
    tax: Math.max(0, scaleTax - deductionCredit) + bonusTax,
  }
}

type IrpfPayslip = {
  type: PayslipType
  year: number
  month: number
  contributionBase: number
  vacationPay: number | null
  netPay: number
  lines: { kind: PayslipLineKind; code: number; amount: number }[]
}

export type IrpfJob = { name: string; startDate: Date; endDate: Date | null; payslips: IrpfPayslip[] }

const sumCodes = (payslips: IrpfPayslip[], codes: number[]) =>
  payslips
    .flatMap((p) => p.lines)
    .filter((l) => l.kind === "DEDUCTION" && codes.includes(l.code))
    .reduce((total, l) => total + l.amount, 0)

const sumBase = (payslips: IrpfPayslip[]) => payslips.reduce((total, p) => total + p.contributionBase, 0)

/** Suma los recibos del año y completa lo que falta hasta diciembre. null si faltan meses anteriores. */
function estimateJob(job: IrpfJob, year: number, today: { year: number; month: number }) {
  const slips = job.payslips.filter((p) => p.year === year)
  const salaries = slips.filter((p) => p.type === "SALARY").sort((a, b) => a.month - b.month)
  if (salaries.length === 0) return null

  const firstMonth = job.startDate.getUTCFullYear() === year ? job.startDate.getUTCMonth() + 1 : 1
  const lastMonth = job.endDate?.getUTCFullYear() === year ? job.endDate.getUTCMonth() + 1 : 12
  const lastLoaded = salaries[salaries.length - 1].month
  for (let m = firstMonth; m <= lastLoaded; m++) {
    if (!salaries.some((p) => p.month === m)) return null
  }

  // Los meses que faltan se completan con el promedio de los últimos tres sueldos
  const recent = salaries.slice(-3)
  const projectedMonths = Math.max(0, lastMonth - lastLoaded)
  const project = (total: number) => (total / recent.length) * projectedMonths
  const contributionRate = sumCodes(recent, CONTRIBUTION_CODES) / sumBase(recent)

  const bonusSlips = slips.filter((p) => p.type === "BONUS")
  const pendingBonus = ([6, 12] as const)
    .filter((month) => !bonusSlips.some((p) => p.month === month))
    .map((month) => calculateBonus(job.payslips, year, month, today))
    .reduce((total, b) => total + (b.projected ?? b.accrued), 0)

  const retained = sumCodes(slips, IRPF_CODES)
  return {
    name: job.name,
    projectedMonths,
    hasPendingBonus: pendingBonus > 0,
    income: sumBase(slips.filter((p) => p.type !== "BONUS")) + project(sumBase(recent)),
    bonusIncome:
      sumBase(bonusSlips) +
      pendingBonus +
      // Los recibos de sueldo repiten el salario vacacional del mes: cuenta solo el de licencia
      slips.filter((p) => p.type === "VACATION").reduce((total, p) => total + (p.vacationPay ?? 0), 0),
    contributions:
      sumCodes(slips, CONTRIBUTION_CODES) +
      project(sumCodes(recent, CONTRIBUTION_CODES)) +
      pendingBonus * contributionRate,
    mortgage: sumCodes(slips, MORTGAGE_CODES) + project(sumCodes(recent, MORTGAGE_CODES)),
    retainedSoFar: retained,
    retained: retained + project(sumCodes(recent, IRPF_CODES)),
  }
}

export function estimateIrpf(jobs: IrpfJob[], year: number, today: { year: number; month: number }) {
  const bpc = BPC[year]
  if (!bpc) return { ok: false as const, reason: `Falta cargar el valor de la BPC de ${year} en lib/irpf.ts.` }

  const active = jobs.filter(
    (j) => j.startDate.getUTCFullYear() <= year && (!j.endDate || j.endDate.getUTCFullYear() >= year)
  )
  const estimates = active.map((j) => ({ name: j.name, estimate: estimateJob(j, year, today) }))
  const incomplete = estimates.filter((e) => !e.estimate).map((e) => e.name)
  if (incomplete.length > 0) {
    return { ok: false as const, reason: `Faltan recibos de sueldo de ${year}: ${incomplete.join(", ")}.` }
  }

  const perJob = estimates.flatMap((e) => (e.estimate ? [e.estimate] : []))
  const sum = (field: "income" | "bonusIncome" | "contributions" | "mortgage" | "retained" | "retainedSoFar") =>
    perJob.reduce((total, j) => total + j[field], 0)

  const mortgage = Math.min(sum("mortgage"), MORTGAGE_CAP_BPC * bpc)
  const dependents = DEPENDENTS_BPC * bpc
  const deductions = sum("contributions") + dependents + mortgage
  const result = calculateIrpf(bpc, sum("income"), sum("bonusIncome"), deductions)
  const withoutMortgage = calculateIrpf(bpc, sum("income"), sum("bonusIncome"), deductions - mortgage)

  return {
    ok: true as const,
    jobs: perJob,
    isProjected: perJob.some((j) => j.projectedMonths > 0 || j.hasPendingBonus),
    income: sum("income"),
    bonusIncome: sum("bonusIncome"),
    contributions: sum("contributions"),
    dependents,
    mortgage,
    retained: sum("retained"),
    retainedSoFar: sum("retainedSoFar"),
    ...result,
    /** Positivo: devolución. Negativo: a pagar */
    balance: sum("retained") - result.tax,
    balanceWithoutMortgage: sum("retained") - withoutMortgage.tax,
  }
}

export type IrpfEstimate = ReturnType<typeof estimateIrpf>
