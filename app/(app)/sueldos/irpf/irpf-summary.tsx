import type { IrpfEstimate } from "@/lib/irpf"

const fmt = (n: number) => {
  const rounded = Math.round(n)
  return `${rounded < 0 ? "-" : ""}$${Math.abs(rounded).toLocaleString("es-UY")}`
}

export function IrpfSummary({ estimate, year }: { estimate: IrpfEstimate; year: number }) {
  if (!estimate.ok) {
    return <p className="text-sm text-amber-700">No se puede calcular el IRPF de {year}. {estimate.reason}</p>
  }
  const e = estimate
  return (
    <section className="space-y-3">
      <h3 className="sr-only">IRPF</h3>
      <div className="rounded-lg border p-4">
        <p className="text-sm text-muted-foreground">
          {e.balance >= 0 ? "Devolución" : "A pagar"} {e.isProjected ? "estimada" : "calculada"} del ejercicio {year}
        </p>
        <p className={`text-2xl font-semibold tabular-nums ${e.balance >= 0 ? "text-green-700" : "text-red-600"}`}>
          {fmt(Math.abs(e.balance))}
        </p>
        <p className="mt-1 text-sm text-muted-foreground">
          Se cobra o se paga al presentar la declaración jurada (formulario 1102) en {year + 1}.
        </p>
      </div>

      <Block title="Impuesto">
        <Row label="Ingresos sin aguinaldo ni salario vacacional" value={e.income} />
        <Row label="Impuesto por franjas" value={e.scaleTax} />
        <Row label={`Resta por deducciones (${Math.round(e.deductionRate * 100)}%)`} value={-e.deductionCredit} />
        <Row label={`Por aguinaldo y salario vacacional (${fmt(e.bonusIncome)})`} value={e.bonusTax} />
        <Row label="IRPF del año" value={e.tax} strong />
      </Block>

      <Block title="Deducciones">
        <Row label="Montepío, FONASA y FRL" value={e.contributions} />
        <Row label="Hijo a cargo (50%)" value={e.dependents} />
        <Row label="Cuota BHU" value={e.mortgage} />
        <Row label="Total" value={e.contributions + e.dependents + e.mortgage} strong />
      </Block>

      <Block title="Retenciones">
        {e.jobs.map((j) => (
          <Row key={j.name} label={j.name} value={j.retained} />
        ))}
        <Row label="Total del año" value={e.retained} strong />
        {e.isProjected && <Row label="Ya retenido según los recibos" value={e.retainedSoFar} />}
      </Block>

      <div className="space-y-1 text-sm text-muted-foreground">
        {e.mortgage > 0 && (
          <p>
            Sin declarar la cuota del BHU: {e.balanceWithoutMortgage >= 0 ? "devolución de" : "a pagar"}{" "}
            {fmt(Math.abs(e.balanceWithoutMortgage))}.
          </p>
        )}
        {e.isProjected && (
          <p>Los meses y aguinaldos sin recibo se completan con el promedio de los últimos tres sueldos.</p>
        )}
      </div>
    </section>
  )
}

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1 rounded-lg border px-3 py-3 text-sm">
      <h4 className="font-semibold">{title}</h4>
      {children}
    </div>
  )
}

function Row({ label, value, strong }: { label: string; value: number; strong?: boolean }) {
  return (
    <div className={`flex justify-between gap-3 ${strong ? "border-t pt-1 font-semibold" : ""}`}>
      <span className={strong ? "" : "text-muted-foreground"}>{label}</span>
      <span className="tabular-nums">{fmt(value)}</span>
    </div>
  )
}
