"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { signOut } from "next-auth/react"
import { LayoutDashboard, ArrowLeftRight, Settings, LogOut, Upload, PiggyBank, Mic, MessageCircleQuestion, Banknote } from "lucide-react"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"

const navItems = [
  { href: "/", label: "Inicio", icon: LayoutDashboard },
  { href: "/transacciones", label: "Comprobantes", icon: ArrowLeftRight },
  { href: "/dictar", label: "Dictar gasto", icon: Mic },
  { href: "/preguntar", label: "Preguntar", icon: MessageCircleQuestion },
  { href: "/presupuesto", label: "Presupuesto", icon: PiggyBank },
  { href: "/sueldos", label: "Sueldos", icon: Banknote },
  { href: "/importar", label: "Importar", icon: Upload },
  // Ajustes agrupa páginas que conservan su propia ruta
  { href: "/ajustes", label: "Ajustes", icon: Settings, also: ["/cuentas", "/categorias"] },
]

export function Sidebar({ onClose }: { onClose?: () => void }) {
  const pathname = usePathname()

  return (
    <aside className="flex h-full w-60 flex-col border-r bg-background">
      <div className="p-6">
        <h1 className="text-lg font-semibold">Uy Finanzas Personales</h1>
      </div>
      <nav className="flex-1 space-y-1 px-3">
        {navItems.map(({ href, label, icon: Icon, also }) => (
          <Link
            key={href}
            href={href}
            onClick={onClose}
            className={cn(
              "flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors hover:bg-accent hover:text-accent-foreground",
              pathname === href || also?.includes(pathname)
                ? "bg-accent text-accent-foreground"
                : "text-muted-foreground"
            )}
          >
            <Icon className="h-4 w-4" />
            {label}
          </Link>
        ))}
      </nav>
      <div className="p-3">
        <Button
          variant="ghost"
          className="w-full justify-start gap-3 text-muted-foreground"
          onClick={() => { signOut(); onClose?.() }}
        >
          <LogOut className="h-4 w-4" />
          Cerrar sesión
        </Button>
      </div>
    </aside>
  )
}
