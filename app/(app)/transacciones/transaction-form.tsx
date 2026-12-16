"use client"

import { useState, useMemo, useEffect } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { ConceptCombobox } from "@/components/concept-combobox"
import { createTransaction, updateTransaction, getDeductionPreview } from "./actions"
import type { Account, Category, Concept, TransactionType } from "@/lib/generated/prisma/client"

type SerializedAccount = Omit<Account, "balance"> & { balance: number }
type CategoryWithConcepts = Category & { concepts: Concept[] }

type DeductionPreview = NonNullable<Awaited<ReturnType<typeof getDeductionPreview>>>

const MONTH_NAMES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"]

function formatAmount(n: number) {
  return "$" + n.toLocaleString("es-UY", { maximumFractionDigits: 2 })
}

function formatDay(isoDate: string) {
  const [, m, d] = isoDate.split("-")
  return `${d}/${m}`
}

function parseAmount(value: string) {
  return parseFloat(value.replace(/\./g, "").replace(",", "."))
}

const TRANSACTION_TYPE_LABELS = {
  INCOME: "Ingreso",
  EXPENSE: "Egreso",
  TRANSFER: "Transferencia",
  ADJUSTMENT: "Ajuste de saldo",
}

interface EditingTransaction {
  id: string
  type: string
  date: Date
  amount: number
  description: string | null
  conceptId: string | null
  accountId: string | null
  transferId: string | null
  // Ingreso al que se sumó este gasto (ej: Cuota BHU → Sueldo la diaria)
  adjustsTransactionId?: string | null
  // for transfers, we need both accounts — passed from the list
  fromAccountId?: string
  toAccountId?: string
}

interface InitialValues {
  type?: string
  date?: string // YYYY-MM-DD
  amount?: string
  description?: string
  conceptId?: string
  accountId?: string
}

interface TransactionFormProps {
  accounts: SerializedAccount[]
  categories: CategoryWithConcepts[]
  defaultAccountId: string | null
  // saved=true cuando se guardó; false/undefined al cancelar
  onDone: (saved?: boolean) => void
  editing?: EditingTransaction
  // Valores para pre-llenar el form en una creación (ej: dictado por voz).
  // No activa el modo edición: sigue llamando a createTransaction.
  initial?: InitialValues
}

export function TransactionForm({ accounts, categories, defaultAccountId, onDone, editing, initial }: TransactionFormProps) {
  const today = new Date().toLocaleDateString("en-CA") // YYYY-MM-DD in local tz

  function toDateInput(d: Date) {
    // Dates are stored as UTC midnight — extract UTC components to avoid timezone shift
    const dt = new Date(d)
    return dt.toISOString().split("T")[0]
  }

  const [type, setType] = useState(editing?.type ?? initial?.type ?? "EXPENSE")
  const [date, setDate] = useState(editing ? toDateInput(editing.date) : (initial?.date ?? today))
  const [amount, setAmount] = useState(editing ? String(editing.amount).replace(".", ",") : (initial?.amount ?? ""))
  const [description, setDescription] = useState(editing?.description ?? initial?.description ?? "")
  const [conceptId, setConceptId] = useState(editing?.conceptId ?? initial?.conceptId ?? "")
  const [accountId, setAccountId] = useState(editing?.accountId ?? initial?.accountId ?? defaultAccountId ?? "")
  const [fromAccountId, setFromAccountId] = useState(editing?.fromAccountId ?? "")
  const [toAccountId, setToAccountId] = useState(editing?.toAccountId ?? "")
  const [loading, setLoading] = useState(false)

  // Gasto que se descuenta de un ingreso (ej: Cuota BHU → Sueldo la diaria): al crearlo se suma
  // al ingreso del mismo mes. Al editar no se ofrece.
  const selectedConcept = categories.flatMap((c) => c.concepts).find((c) => c.id === conceptId)
  const deductible = !editing && type === "EXPENSE" && !!selectedConcept?.deductFromConceptId && !!date
  const previewKey = deductible ? `${conceptId}|${date.slice(0, 7)}` : null
  const [preview, setPreview] = useState<{ key: string; data: DeductionPreview } | null>(null)
  const [adjustId, setAdjustId] = useState("")
  const [adjust, setAdjust] = useState(true)
  const deduction = preview && preview.key === previewKey ? preview.data : null

  useEffect(() => {
    if (!previewKey) return
    let cancelled = false
    getDeductionPreview(conceptId, date).then((data) => {
      if (cancelled || !data) return
      setPreview({ key: previewKey, data })
      setAdjustId(data.candidates.length === 1 ? data.candidates[0].id : "")
    })
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- previewKey ya resume concepto y mes
  }, [previewKey])

  const adjustTarget = adjust ? deduction?.candidates.find((c) => c.id === adjustId) : undefined

  const filteredCategories = useMemo(() => {
    if (type === "TRANSFER" || type === "ADJUSTMENT") return []
    const categoryType = type === "INCOME" ? "INCOME" : "EXPENSE"
    return categories.filter((c) => c.type === categoryType && c.concepts.length > 0)
  }, [type, categories])

  function handleTypeChange(value: string) {
    setType(value)
    setConceptId("")
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setLoading(true)

    const data = {
      date,
      type: type as TransactionType,
      amount: parseAmount(amount),
      description: description || undefined,
      conceptId: (type !== "TRANSFER" && type !== "ADJUSTMENT") ? conceptId : undefined,
      accountId: type !== "TRANSFER" ? accountId : undefined,
      fromAccountId: type === "TRANSFER" ? fromAccountId : undefined,
      toAccountId: type === "TRANSFER" ? toAccountId : undefined,
      adjustTransactionId: adjustTarget?.id,
    }

    if (editing) {
      await updateTransaction(editing.id, data)
    } else {
      await createTransaction(data)
    }

    setLoading(false)
    onDone(true)
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4 pt-4">
      <div className="grid grid-cols-[auto_1fr] gap-4 sm:grid-cols-3">
        <div className="space-y-2">
          <Label>Tipo</Label>
          <Select value={type} onValueChange={handleTypeChange}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {Object.entries(TRANSACTION_TYPE_LABELS).map(([value, label]) => (
                <SelectItem key={value} value={value}>{label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {type !== "TRANSFER" && (
          <div className="space-y-2">
            <Label>Cuenta</Label>
            <Select value={accountId} onValueChange={setAccountId}>
              <SelectTrigger>
                <SelectValue placeholder="Seleccioná una cuenta" />
              </SelectTrigger>
              <SelectContent>
                {accounts.map((a) => (
                  <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}

        <div className="col-span-2 sm:col-span-1 space-y-2">
          <Label htmlFor="date">Fecha</Label>
          <Input
            id="date"
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            required
          />
        </div>
      </div>

      <div className="space-y-2">
        <Label htmlFor="amount">
          Importe{type === "ADJUSTMENT" && <span className="ml-2 text-xs text-muted-foreground font-normal">negativo para bajar el saldo</span>}
        </Label>
        <Input
          id="amount"
          type="text"
          inputMode="decimal"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          placeholder="0.00"
          required
        />
      </div>

      {type !== "TRANSFER" && type !== "ADJUSTMENT" && (
        <div className="space-y-2">
          <Label>Concepto</Label>
          <ConceptCombobox categories={filteredCategories} value={conceptId} onChange={setConceptId} />
        </div>
      )}

      {editing?.adjustsTransactionId && (
        <p className="rounded-md border bg-muted/50 p-3 text-sm text-muted-foreground">
          Este gasto está sumado a un ingreso: si cambiás el importe, la diferencia se ajusta en el ingreso.
          Si cambiás el concepto o lo pasás a otro mes, se desvincula y al ingreso se le resta el importe original.
        </p>
      )}

      {deduction && (
        <DeductionNotice
          deduction={deduction}
          monthName={MONTH_NAMES[Number(date.slice(5, 7)) - 1]}
          amount={parseAmount(amount)}
          adjust={adjust}
          onAdjustChange={setAdjust}
          adjustId={adjustId}
          onAdjustIdChange={setAdjustId}
          accountId={accountId}
        />
      )}

      {type === "TRANSFER" && (
        <>
          <div className="space-y-2">
            <Label>Cuenta origen</Label>
            <Select value={fromAccountId} onValueChange={setFromAccountId}>
              <SelectTrigger>
                <SelectValue placeholder="Seleccioná cuenta origen" />
              </SelectTrigger>
              <SelectContent>
                {accounts.map((a) => (
                  <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <Label>Cuenta destino</Label>
            <Select value={toAccountId} onValueChange={setToAccountId}>
              <SelectTrigger>
                <SelectValue placeholder="Seleccioná cuenta destino" />
              </SelectTrigger>
              <SelectContent>
                {accounts.map((a) => (
                  <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </>
      )}

      <div className="space-y-2">
        <Label htmlFor="description">Descripción (opcional)</Label>
        <Input
          id="description"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Nota adicional"
        />
      </div>

      <div className="flex gap-2">
        <Button type="submit" disabled={loading}>
          {loading ? "Guardando..." : editing ? "Guardar cambios" : "Guardar comprobante"}
        </Button>
        <Button type="button" variant="ghost" onClick={() => onDone(false)}>
          Cancelar
        </Button>
      </div>
    </form>
  )
}

function DeductionNotice({
  deduction, monthName, amount, adjust, onAdjustChange, adjustId, onAdjustIdChange, accountId,
}: {
  deduction: DeductionPreview
  monthName: string
  amount: number
  adjust: boolean
  onAdjustChange: (v: boolean) => void
  adjustId: string
  onAdjustIdChange: (id: string) => void
  accountId: string
}) {
  const { incomeConceptName, candidates } = deduction
  const target = candidates.find((c) => c.id === adjustId)
  const validAmount = Number.isFinite(amount) && amount > 0

  if (candidates.length === 0) {
    return (
      <p className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
        No hay {incomeConceptName} en {monthName}: el gasto se guarda sin ajustar ningún ingreso.
      </p>
    )
  }

  return (
    <div className="space-y-2 rounded-md border bg-muted/50 p-3 text-sm">
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={adjust} onChange={(e) => onAdjustChange(e.target.checked)} />
        Sumar al {incomeConceptName} de {monthName}
      </label>
      {adjust && candidates.length > 1 && (
        <Select value={adjustId} onValueChange={onAdjustIdChange}>
          <SelectTrigger className="h-8">
            <SelectValue placeholder={`Hay ${candidates.length} en el mes: elegí cuál`} />
          </SelectTrigger>
          <SelectContent>
            {candidates.map((c) => (
              <SelectItem key={c.id} value={c.id}>{formatDay(c.date)} · {formatAmount(c.amount)}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
      {adjust && target && (
        <p className="text-muted-foreground">
          {incomeConceptName} del {formatDay(target.date)}: {formatAmount(target.amount)}
          {validAmount && <> → <span className="font-medium text-foreground">{formatAmount(target.amount + amount)}</span></>}
          {target.accountId !== accountId && target.accountName && <> · el gasto se guarda en {target.accountName}</>}
        </p>
      )}
      {!adjust && <p className="text-muted-foreground">El gasto se guarda sin ajustar el ingreso.</p>}
    </div>
  )
}
