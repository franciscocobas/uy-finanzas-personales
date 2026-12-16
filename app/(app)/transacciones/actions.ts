"use server"

import { prisma } from "@/lib/prisma"
import { TransactionType } from "@/lib/generated/prisma/client"
import { revalidatePath } from "next/cache"
import { randomUUID } from "crypto"

function parseLocalDate(dateStr: string): Date {
  const [year, month, day] = dateStr.split("-").map(Number)
  return new Date(Date.UTC(year, month - 1, day))
}

export async function getTransactions(year: number, month: number) {
  const startDate = new Date(Date.UTC(year, month - 1, 1))
  const endDate = new Date(Date.UTC(year, month, 1))

  const transactions = await prisma.transaction.findMany({
    where: { date: { gte: startDate, lt: endDate } },
    orderBy: [{ date: "desc" }, { createdAt: "desc" }],
    include: {
      concept: { include: { category: true } },
      account: true,
    },
  })

  const serializeAccount = (a: typeof transactions[0]["account"]) =>
    a ? { ...a, balance: Number(a.balance) } : null

  return transactions.map((t) => ({
    ...t,
    amount: Number(t.amount),
    account: serializeAccount(t.account),
  }))
}

export async function getAvailableMonths(year: number): Promise<number[]> {
  const transactions = await prisma.transaction.findMany({
    where: {
      date: { gte: new Date(Date.UTC(year, 0, 1)), lt: new Date(Date.UTC(year + 1, 0, 1)) },
    },
    select: { date: true },
  })
  const months = [...new Set(transactions.map((t) => t.date.getMonth() + 1))]
  return months.sort((a, b) => a - b)
}

export async function getAvailableYears(): Promise<number[]> {
  const transactions = await prisma.transaction.findMany({
    select: { date: true },
  })
  const years = [...new Set(transactions.map((t) => t.date.getFullYear()))]
  return years.sort((a, b) => b - a)
}

export async function searchTransactions(query: string) {
  if (!query.trim()) return []

  const transactions = await prisma.transaction.findMany({
    where: {
      OR: [
        { description: { contains: query, mode: "insensitive" } },
        { concept: { name: { contains: query, mode: "insensitive" } } },
      ],
    },
    orderBy: { date: "desc" },
    include: {
      concept: { include: { category: true } },
      account: true,
    },
    take: 100,
  })

  return transactions.map((t) => ({
    ...t,
    amount: Number(t.amount),
    account: t.account ? { ...t.account, balance: Number(t.account.balance) } : null,
  }))
}

export async function getFormData() {
  const [accounts, categories] = await Promise.all([
    prisma.account.findMany({ orderBy: { name: "asc" }, where: { active: true } }).then((a) => a.map((acc) => ({ ...acc, balance: Number(acc.balance) }))),
    prisma.category.findMany({
      orderBy: { name: "asc" },
      include: { concepts: { where: { active: true }, orderBy: { name: "asc" } } },
    }),
  ])
  const defaultAccountId = accounts.find((a) => a.isDefault)?.id ?? null
  return { accounts, categories, defaultAccountId }
}

function monthRange(dateStr: string) {
  const d = parseLocalDate(dateStr)
  const start = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1))
  const end = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1))
  return { start, end }
}

// Si el concepto se descuenta de un ingreso (ej: Cuota BHU → Sueldo la diaria), devuelve los
// comprobantes de ese ingreso en el mes de la fecha, para sumarles el gasto al guardarlo.
export async function getDeductionPreview(conceptId: string, date: string) {
  const concept = await prisma.concept.findUnique({
    where: { id: conceptId },
    include: { deductFromConcept: true },
  })
  if (!concept?.deductFromConcept) return null
  const { start, end } = monthRange(date)
  const candidates = await prisma.transaction.findMany({
    where: { conceptId: concept.deductFromConcept.id, type: "INCOME", date: { gte: start, lt: end } },
    include: { account: { select: { name: true } } },
    orderBy: { date: "asc" },
  })
  return {
    incomeConceptName: concept.deductFromConcept.name,
    candidates: candidates.map((t) => ({
      id: t.id,
      date: t.date.toISOString().split("T")[0],
      amount: Number(t.amount),
      accountId: t.accountId,
      accountName: t.account?.name ?? null,
    })),
  }
}

export async function createTransaction(data: {
  date: string
  type: TransactionType
  amount: number
  description?: string
  conceptId?: string
  accountId?: string
  fromAccountId?: string
  toAccountId?: string
  // Ingreso al que se le suma este gasto (el descuento no salió de la cuenta)
  adjustTransactionId?: string
}) {
  if (data.adjustTransactionId) {
    await createAdjustingExpense(data, data.adjustTransactionId)
  } else if (data.type === "TRANSFER") {
    const [fromAccount, toAccount] = await Promise.all([
      prisma.account.findUnique({ where: { id: data.fromAccountId! }, select: { name: true } }),
      prisma.account.findUnique({ where: { id: data.toAccountId! }, select: { name: true } }),
    ])
    const transferId = randomUUID()
    const baseDescription = data.description ? ` · ${data.description}` : ""
    await prisma.$transaction([
      prisma.transaction.create({
        data: {
          date: parseLocalDate(data.date),
          type: "TRANSFER",
          amount: data.amount,
          description: `→ ${toAccount!.name}${baseDescription}`,
          accountId: data.fromAccountId!,
          transferId,
        },
      }),
      prisma.transaction.create({
        data: {
          date: parseLocalDate(data.date),
          type: "TRANSFER",
          amount: data.amount,
          description: `← ${fromAccount!.name}${baseDescription}`,
          accountId: data.toAccountId!,
          transferId,
        },
      }),
    ])
  } else {
    await prisma.transaction.create({
      data: {
        date: parseLocalDate(data.date),
        type: data.type,
        amount: data.amount,
        description: data.description,
        conceptId: data.conceptId,
        accountId: data.accountId!,
      },
    })
    if (data.conceptId) {
      await prisma.concept.update({ where: { id: data.conceptId }, data: { dueDateNote: null } })
    }
  }
  revalidatePath("/transacciones")
  revalidatePath("/")
}

async function createAdjustingExpense(
  data: { date: string; type: TransactionType; amount: number; description?: string; conceptId?: string },
  incomeId: string,
) {
  if (data.type !== "EXPENSE" || !data.conceptId) throw new Error("Solo un egreso con concepto puede ajustar un ingreso")
  const [concept, income] = await Promise.all([
    prisma.concept.findUnique({ where: { id: data.conceptId }, select: { deductFromConceptId: true } }),
    prisma.transaction.findUnique({ where: { id: incomeId } }),
  ])
  const { start, end } = monthRange(data.date)
  if (
    !income ||
    !concept?.deductFromConceptId ||
    income.type !== "INCOME" ||
    income.conceptId !== concept.deductFromConceptId ||
    income.date < start ||
    income.date >= end
  ) {
    throw new Error("El ingreso a ajustar no corresponde al concepto o al mes del gasto")
  }

  await prisma.$transaction(async (tx) => {
    await tx.transaction.create({
      data: {
        date: parseLocalDate(data.date),
        type: "EXPENSE",
        amount: data.amount,
        description: data.description,
        conceptId: data.conceptId,
        // Misma cuenta que el ingreso: el gasto y el ajuste se compensan y el saldo no cambia
        accountId: income.accountId,
        adjustsTransactionId: income.id,
      },
    })
    await tx.transaction.update({ where: { id: income.id }, data: { amount: { increment: data.amount } } })
    await tx.concept.update({ where: { id: data.conceptId }, data: { dueDateNote: null } })
  })
}

export async function updateTransaction(
  id: string,
  data: {
    date: string
    amount: number
    description?: string
    conceptId?: string
    accountId?: string
    fromAccountId?: string
    toAccountId?: string
  }
) {
  const existing = await prisma.transaction.findUnique({
    where: { id },
    select: { type: true, transferId: true, amount: true, adjustsTransactionId: true },
  })
  if (!existing) return

  if (existing.type === "TRANSFER" && existing.transferId) {
    const [fromAccount, toAccount] = await Promise.all([
      prisma.account.findUnique({ where: { id: data.fromAccountId! }, select: { name: true } }),
      prisma.account.findUnique({ where: { id: data.toAccountId! }, select: { name: true } }),
    ])
    const baseDescription = data.description ? ` · ${data.description}` : ""
    const linked = await prisma.transaction.findMany({ where: { transferId: existing.transferId } })
    const other = linked.find((t) => t.id !== id)!

    await prisma.$transaction([
      prisma.transaction.update({
        where: { id },
        data: {
          date: parseLocalDate(data.date),
          amount: data.amount,
          accountId: data.fromAccountId!,
          description: `→ ${toAccount!.name}${baseDescription}`,
        },
      }),
      prisma.transaction.update({
        where: { id: other.id },
        data: {
          date: parseLocalDate(data.date),
          amount: data.amount,
          accountId: data.toAccountId!,
          description: `← ${fromAccount!.name}${baseDescription}`,
        },
      }),
    ])
  } else if (existing.adjustsTransactionId) {
    await updateAdjustingExpense(id, Number(existing.amount), existing.adjustsTransactionId, data)
  } else {
    await prisma.transaction.update({
      where: { id },
      data: {
        date: parseLocalDate(data.date),
        amount: data.amount,
        description: data.description,
        conceptId: data.conceptId,
        accountId: data.accountId!,
      },
    })
  }
  revalidatePath("/transacciones")
}

// Edita un gasto que se sumó a un ingreso. Si sigue correspondiendo (mismo concepto de descuento y
// mismo mes que el ingreso), la diferencia de importe se traslada al ingreso. Si no, se desvincula
// y al ingreso se le resta lo que se le había sumado.
async function updateAdjustingExpense(
  id: string,
  oldAmount: number,
  incomeId: string,
  data: { date: string; amount: number; description?: string; conceptId?: string; accountId?: string },
) {
  const [income, concept] = await Promise.all([
    prisma.transaction.findUnique({ where: { id: incomeId } }),
    data.conceptId
      ? prisma.concept.findUnique({ where: { id: data.conceptId }, select: { deductFromConceptId: true } })
      : null,
  ])
  const date = parseLocalDate(data.date)
  const stillLinked =
    !!income &&
    concept?.deductFromConceptId === income.conceptId &&
    date.getUTCFullYear() === income.date.getUTCFullYear() &&
    date.getUTCMonth() === income.date.getUTCMonth()

  await prisma.$transaction(async (tx) => {
    await tx.transaction.update({
      where: { id },
      data: {
        date,
        amount: data.amount,
        description: data.description,
        conceptId: data.conceptId,
        accountId: stillLinked ? income.accountId : data.accountId!,
        adjustsTransactionId: stillLinked ? income.id : null,
      },
    })
    if (!income) return
    const delta = stillLinked ? data.amount - oldAmount : -oldAmount
    if (delta !== 0) {
      await tx.transaction.update({ where: { id: income.id }, data: { amount: { increment: delta } } })
    }
  })
}

export async function deleteTransaction(id: string) {
  const t = await prisma.transaction.findUnique({
    where: { id },
    select: { transferId: true, amount: true, adjustsTransactionId: true },
  })
  if (t?.adjustsTransactionId) {
    // El gasto se había sumado a un ingreso: al borrarlo, se le resta
    const incomeId = t.adjustsTransactionId
    await prisma.$transaction([
      prisma.transaction.delete({ where: { id } }),
      prisma.transaction.update({ where: { id: incomeId }, data: { amount: { decrement: t.amount } } }),
    ])
  } else if (t?.transferId) {
    await prisma.transaction.deleteMany({ where: { transferId: t.transferId } })
  } else {
    await prisma.transaction.delete({ where: { id } })
  }
  revalidatePath("/transacciones")
}
