import { ChevronRight } from "lucide-react"
import { prisma } from "@/lib/prisma"
import type { PayslipType } from "@/lib/generated/prisma/client"
import { YearSelect } from "../presupuesto/year-select"

const MONTHS = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Setiembre", "Octubre", "Noviembre", "Diciembre"]

const TYPE_LABELS: Record<PayslipType, string> = {
  SALARY: "Sueldo",
  BONUS: "Aguinaldo",
  VACATION: "Licencia y salario vacacional",
  FINAL: "Liquidación final",
}

const fmt = (n: unknown) =>
  Number(n).toLocaleString("es-UY", { minimumFractionDigits: 2, maximumFractionDigits: 2 })

const fmtDate = (d: Date) => d.toLocaleDateString("es-UY", { timeZone: "UTC" })

export default async function SueldosPage({ searchParams }: { searchParams: Promise<{ year?: string }> }) {
  const { year: yearParam } = await searchParams

  const yearRows = await prisma.payslip.findMany({
    distinct: ["year"],
    select: { year: true },
    orderBy: { year: "desc" },
  })
  const years = yearRows.map((r) => r.year)
  const requested = Number(yearParam)
  const year = years.includes(requested) ? requested : years[0]

  const jobs = year
    ? await prisma.job.findMany({
        where: { payslips: { some: { year } } },
        orderBy: { name: "asc" },
        include: {
          payslips: {
            where: { year },
            orderBy: [{ chargeDate: "desc" }, { number: "desc" }],
            include: { lines: { orderBy: { position: "asc" } } },
          },
        },
      })
    : []

  type Payslip = (typeof jobs)[number]["payslips"][number]
  const sum = (list: Payslip[], field: "totalEarnings" | "totalDeductions" | "netPay") =>
    list.reduce((total, p) => total + Number(p[field]), 0)

  return (
    <div className="max-w-3xl space-y-6">
      <div className="flex items-center justify-between">
        <h2 className="text-2xl font-semibold">Sueldos</h2>
        {year && <YearSelect years={years} selected={year} />}
      </div>

      {jobs.length === 0 && <p className="text-sm text-muted-foreground">Todavía no hay recibos cargados.</p>}

      {jobs.map((job) => (
        <section key={job.id} className="space-y-3">
          <div>
            <h3 className="text-lg font-semibold">{job.name}</h3>
            <p className="text-sm text-muted-foreground">
              {job.payType === "MONTHLY" ? "Mensual" : "Jornalero"} · Ingreso {fmtDate(job.startDate)}
              {job.endDate && ` · Egreso ${fmtDate(job.endDate)}`}
            </p>
          </div>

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

          <div className="divide-y rounded-lg border">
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
      ))}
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
