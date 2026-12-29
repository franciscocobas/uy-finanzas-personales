import Link from "next/link"
import { ChevronRight } from "lucide-react"
import { prisma } from "@/lib/prisma"
import { cn } from "@/lib/utils"
import type { PayslipType } from "@/lib/generated/prisma/client"
import { calculateBonus, currentBonus, paymentsToPayslips, semesterMonths, type Bonus } from "@/lib/bonus"
import { estimateIrpf } from "@/lib/irpf"
import { YearSelect } from "../presupuesto/year-select"
import { IrpfSummary } from "./irpf-summary"

const IRPF_TAB = "IRPF"

const MONTHS = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Setiembre", "Octubre", "Noviembre", "Diciembre"]

const TYPE_LABELS: Record<PayslipType, string> = {
  SALARY: "Sueldo",
  BONUS: "Aguinaldo",
  VACATION: "Licencia y salario vacacional",
  FINAL: "Liquidación final",
}

// Trabajos que calculan el aguinaldo sobre lo que pagan y no sobre el nominal del recibo:
// un doceavo de lo cobrado con ese concepto, sin restar aportes
const PAID_BASIS_CONCEPTS: Record<string, string> = { SUBTE: "Sueldo SUBTE" }

const fmt = (n: unknown) =>
  Number(n).toLocaleString("es-UY", { minimumFractionDigits: 2, maximumFractionDigits: 2 })

const fmtDate = (d: Date) => d.toLocaleDateString("es-UY", { timeZone: "UTC" })

export default async function SueldosPage({ searchParams }: { searchParams: Promise<{ year?: string; job?: string }> }) {
  const { year: yearParam, job: jobParam } = await searchParams

  const yearRows = await prisma.payslip.findMany({
    distinct: ["year"],
    select: { year: true },
    orderBy: { year: "desc" },
  })
  const years = yearRows.map((r) => r.year)
  const requested = Number(yearParam)
  const year = years.includes(requested) ? requested : years[0]

  const jobs = await prisma.job.findMany({
    where: { payslips: { some: {} } },
    orderBy: { name: "asc" },
    include: {
      payslips: {
        where: { year },
        orderBy: [{ chargeDate: "desc" }, { number: "desc" }],
        include: { lines: { orderBy: { position: "asc" } } },
      },
    },
  })
  const showIrpf = jobParam === IRPF_TAB && jobs.length > 0
  const job = showIrpf ? undefined : (jobs.find((j) => j.name === jobParam) ?? jobs[0])
  const tabs = jobs.length > 0 ? [...jobs.map((j) => j.name), IRPF_TAB] : []
  const activeTab = showIrpf ? IRPF_TAB : job?.name

  // El aguinaldo cruza años (diciembre a mayo), así que necesita los recibos de todos
  const allPayslips = await prisma.payslip.findMany({
    where: { jobId: { in: jobs.map((j) => j.id) } },
    select: {
      jobId: true,
      type: true,
      year: true,
      month: true,
      contributionBase: true,
      vacationPay: true,
      netPay: true,
      lines: { select: { kind: true, code: true, amount: true } },
    },
  })
  const payments = await prisma.transaction.findMany({
    where: { type: "INCOME", concept: { name: { in: Object.values(PAID_BASIS_CONCEPTS) } } },
    select: { date: true, amount: true, concept: { select: { name: true } } },
  })
  const [todayYear, todayMonth] = new Date()
    .toLocaleDateString("en-CA", { timeZone: "America/Montevideo" })
    .split("-")
    .map(Number)
  const today = { year: todayYear, month: todayMonth }

  const irpf = showIrpf
    ? estimateIrpf(
        jobs.map((j) => ({
          name: j.name,
          startDate: j.startDate,
          endDate: j.endDate,
          payslips: allPayslips
            .filter((p) => p.jobId === j.id)
            .map((p) => ({
              ...p,
              contributionBase: Number(p.contributionBase),
              vacationPay: p.vacationPay === null ? null : Number(p.vacationPay),
              netPay: Number(p.netPay),
              lines: p.lines.map((l) => ({ ...l, amount: Number(l.amount) })),
            })),
        })),
        year,
        today
      )
    : null

  const getBonuses = (job: { id: string; name: string; endDate: Date | null }) => {
    const payslips = allPayslips
      .filter((p) => p.jobId === job.id)
      .map((p) => ({ ...p, contributionBase: Number(p.contributionBase), netPay: Number(p.netPay) }))
    const paid = PAID_BASIS_CONCEPTS[job.name]
      ? paymentsToPayslips(
          payments
            .filter((t) => t.concept?.name === PAID_BASIS_CONCEPTS[job.name])
            .map((t) => ({ date: t.date, amount: Number(t.amount) }))
        )
      : null
    const current = currentBonus(today)
    const semesters: { payYear: number; payMonth: 6 | 12 }[] = [
      { payYear: year, payMonth: 6 },
      { payYear: year, payMonth: 12 },
    ]
    // En diciembre ya se genera el de junio del año siguiente
    if (year === today.year && current.payYear > year) semesters.push(current)
    return semesters
      .map((s) => {
        const bonus = calculateBonus(payslips, s.payYear, s.payMonth, today)
        const paidBonus = paid && calculateBonus(paid, s.payYear, s.payMonth, today)
        return {
          ...bonus,
          ...(job.endDate && { projected: null, projectedNet: null }),
          paidBasis: paidBonus && (job.endDate ? paidBonus.accrued : paidBonus.projected ?? paidBonus.accrued),
        }
      })
      .filter((b) => b.accrued > 0 || b.receipt || b.projected)
      .reverse()
  }

  type Payslip = (typeof jobs)[number]["payslips"][number]
  const sum = (list: Payslip[], field: "totalEarnings" | "totalDeductions" | "netPay") =>
    list.reduce((total, p) => total + Number(p[field]), 0)

  return (
    <div className="max-w-3xl space-y-6">
      <div className="flex items-center justify-between">
        <h2 className="text-2xl font-semibold">Sueldos</h2>
        {year && <YearSelect years={years} selected={year} />}
      </div>

      {tabs.length > 0 && (
        <nav aria-label="Trabajos" className="flex gap-1 overflow-x-auto border-b">
          {tabs.map((tab) => (
            <Link
              key={tab}
              href={`/sueldos?${new URLSearchParams({ job: tab, year: String(year) })}`}
              aria-current={tab === activeTab ? "page" : undefined}
              className={cn(
                "shrink-0 border-b-2 px-4 py-2 text-sm font-medium transition-colors",
                tab === activeTab
                  ? "border-primary text-foreground"
                  : "border-transparent text-muted-foreground hover:text-foreground"
              )}
            >
              {tab}
            </Link>
          ))}
        </nav>
      )}

      {jobs.length === 0 && <p className="text-sm text-muted-foreground">Todavía no hay recibos cargados.</p>}

      {irpf && <IrpfSummary estimate={irpf} year={year} />}

      {job && (
        <section key={job.id} className="space-y-3">
          <h3 className="sr-only">{job.name}</h3>
          <p className="text-sm text-muted-foreground">
            {job.payType === "MONTHLY" ? "Mensual" : "Jornalero"} · Ingreso {fmtDate(job.startDate)}
            {job.endDate && ` · Egreso ${fmtDate(job.endDate)}`}
          </p>

          <dl className="grid grid-cols-3 gap-2 rounded-lg border p-3 text-sm">
            <div>
              <dt className="text-muted-foreground">Haberes</dt>
              <dd className="font-medium tabular-nums">{fmt(sum(job.payslips, "totalEarnings"))}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Descuentos</dt>
              <dd className="font-medium tabular-nums">{fmt(sum(job.payslips, "totalDeductions"))}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Líquido</dt>
              <dd className="font-medium tabular-nums">{fmt(sum(job.payslips, "netPay"))}</dd>
            </div>
          </dl>

          <BonusList bonuses={getBonuses(job)} />

          {job.payslips.length === 0 && (
            <p className="text-sm text-muted-foreground">No hay recibos de {year} para este trabajo.</p>
          )}
          <div className="divide-y rounded-lg border empty:hidden">
            {job.payslips.map((p) => (
              <details key={p.id} className="group">
                <summary className="flex cursor-pointer list-none items-center gap-3 px-3 py-3 hover:bg-accent [&::-webkit-details-marker]:hidden">
                  <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-90" />
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">{MONTHS[p.month - 1]}</p>
                    <p className="text-sm text-muted-foreground">{TYPE_LABELS[p.type]}</p>
                  </div>
                  <p className="font-medium tabular-nums">{fmt(p.netPay)}</p>
                </summary>
                <div className="space-y-4 border-t bg-muted/30 px-3 py-3 text-sm">
                  <p className="text-muted-foreground">
                    Liquidación {p.number} · Cargo {fmtDate(p.chargeDate)}
                    {p.payDate && ` · Pago ${fmtDate(p.payDate)}`}
                  </p>
                  <LineList title="Haberes" lines={p.lines.filter((l) => l.kind === "EARNING")} total={p.totalEarnings} />
                  <LineList title="Descuentos" lines={p.lines.filter((l) => l.kind === "DEDUCTION")} total={p.totalDeductions} />
                  <div className="flex justify-between border-t pt-2 font-semibold">
                    <span>Líquido a cobrar</span>
                    <span className="tabular-nums">{fmt(p.netPay)}</span>
                  </div>
                </div>
              </details>
            ))}
          </div>
        </section>
      )}
    </div>
  )
}

function BonusList({ bonuses }: { bonuses: (Bonus & { paidBasis: number | null })[] }) {
  if (bonuses.length === 0) return null
  return (
    <div className="divide-y rounded-lg border text-sm">
      <div className="flex justify-between px-3 py-2">
        <h4 className="font-semibold">Aguinaldos</h4>
        <span className="text-muted-foreground">Nominal / líquido aprox.</span>
      </div>
      {bonuses.map((b) => {
        const [first, , , , , last] = semesterMonths(b.payYear, b.payMonth)
        return (
          <div key={`${b.payYear}-${b.payMonth}`} className="space-y-1 px-3 py-3">
            <p className="font-medium">
              {MONTHS[b.payMonth - 1]} {b.payYear}
              <span className="font-normal text-muted-foreground">
                {" "}
                · {MONTHS[first.month - 1].toLowerCase()} {first.year} a {MONTHS[last.month - 1].toLowerCase()} {last.year}
              </span>
            </p>
            {b.receipt && <BonusRow label="Recibo" nominal={b.receipt.nominal} net={b.receipt.net} />}
            <BonusRow label={b.projected === null ? "Según recibos" : "Generado hasta ahora"} nominal={b.accrued} net={b.accruedNet} />
            {b.projected !== null && b.projectedNet !== null && (
              <BonusRow label="Estimado al cobrar" nominal={b.projected} net={b.projectedNet} />
            )}
            {b.paidBasis !== null && (
              <BonusRow
                label={b.projected === null ? "Según lo cobrado" : "Estimado según lo cobrado"}
                net={b.paidBasis}
              />
            )}
            {b.missing.length > 0 && (
              <p className="text-amber-700">
                Cálculo incompleto: falta el recibo de sueldo de {b.missing.map((m) => `${MONTHS[m.month - 1].toLowerCase()} ${m.year}`).join(", ")}.
              </p>
            )}
          </div>
        )
      })}
    </div>
  )
}

function BonusRow({ label, nominal, net }: { label: string; nominal?: number; net: number }) {
  return (
    <div className="flex justify-between gap-3">
      <span className="text-muted-foreground">{label}</span>
      <span className="tabular-nums">
        {nominal === undefined ? "–" : fmt(nominal)} / {fmt(net)}
      </span>
    </div>
  )
}

type Line = { id: string; name: string; quantity: unknown; unitPrice: unknown; rate: unknown; amount: unknown }

function lineDetail(l: Line) {
  if (l.rate != null) return `${Number(l.rate).toLocaleString("es-UY")}%`
  if (l.quantity == null) return null
  return l.unitPrice != null ? `${fmt(l.quantity)} × ${fmt(l.unitPrice)}` : fmt(l.quantity)
}

function LineList({ title, lines, total }: { title: string; lines: Line[]; total: unknown }) {
  return (
    <div className="space-y-1">
      <p className="font-semibold">{title}</p>
      {lines.map((l) => {
        const detail = lineDetail(l)
        return (
          <div key={l.id} className="flex justify-between gap-3">
            <span>
              {l.name}
              {detail && <span className="text-muted-foreground"> ({detail})</span>}
            </span>
            <span className="tabular-nums">{fmt(l.amount)}</span>
          </div>
        )
      })}
      <div className="flex justify-between gap-3 text-muted-foreground">
        <span>Total</span>
        <span className="tabular-nums">{fmt(total)}</span>
      </div>
    </div>
  )
}
