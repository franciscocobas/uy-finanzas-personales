import { prisma } from "@/lib/prisma"
import { currentYearMonth } from "@/lib/bonus"
import { estimateIrpf } from "@/lib/irpf"
import { YearSelect } from "../../presupuesto/year-select"
import { IrpfSummary } from "./irpf-summary"

export default async function IrpfPage({ searchParams }: { searchParams: Promise<{ year?: string }> }) {
  const { year: yearParam } = await searchParams

  // Todos los años: la proyección usa los últimos sueldos aunque sean del año anterior
  const jobs = await prisma.job.findMany({
    where: { payslips: { some: {} } },
    orderBy: { name: "asc" },
    include: { payslips: { include: { lines: { select: { kind: true, code: true, amount: true } } } } },
  })
  const years = [...new Set(jobs.flatMap((j) => j.payslips.map((p) => p.year)))].sort((a, b) => b - a)
  const requested = Number(yearParam)
  const year = years.includes(requested) ? requested : years[0]

  const estimate = year
    ? estimateIrpf(
        jobs.map((j) => ({
          name: j.name,
          startDate: j.startDate,
          endDate: j.endDate,
          payslips: j.payslips.map((p) => ({
            type: p.type,
            year: p.year,
            month: p.month,
            contributionBase: Number(p.contributionBase),
            vacationPay: p.vacationPay === null ? null : Number(p.vacationPay),
            netPay: Number(p.netPay),
            lines: p.lines.map((l) => ({ ...l, amount: Number(l.amount) })),
          })),
        })),
        year,
        currentYearMonth()
      )
    : null

  return (
    <div className="max-w-3xl space-y-6">
      <div className="flex items-center justify-between">
        <h2 className="text-2xl font-semibold">IRPF</h2>
        {year && <YearSelect years={years} selected={year} />}
      </div>
      {estimate ? (
        <IrpfSummary estimate={estimate} year={year} />
      ) : (
        <p className="text-sm text-muted-foreground">Todavía no hay recibos cargados.</p>
      )}
    </div>
  )
}
