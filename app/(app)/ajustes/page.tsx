import Link from "next/link"
import { ChevronRight, Tags, Wallet } from "lucide-react"

const items = [
  { href: "/cuentas", label: "Cuentas", description: "Cuentas y saldos", icon: Wallet },
  { href: "/categorias", label: "Categorías y Conceptos", description: "Conceptos, recurrentes y descuentos", icon: Tags },
]

export default function AjustesPage() {
  return (
    <div className="max-w-xl space-y-6">
      <h2 className="text-2xl font-semibold">Ajustes</h2>
      <div className="divide-y rounded-lg border">
        {items.map(({ href, label, description, icon: Icon }) => (
          <Link key={href} href={href} className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-accent">
            <Icon className="h-5 w-5 text-muted-foreground" />
            <div className="flex-1">
              <p className="font-medium">{label}</p>
              <p className="text-sm text-muted-foreground">{description}</p>
            </div>
            <ChevronRight className="h-4 w-4 text-muted-foreground" />
          </Link>
        ))}
      </div>
    </div>
  )
}
