"use client"

import { useState } from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { getModule, Sidebar } from "@/components/sidebar"
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet"
import { Button } from "@/components/ui/button"
import { Menu, Mic } from "lucide-react"

export default function AppLayout({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false)
  const { title } = getModule(usePathname())

  return (
    <div className="flex h-screen">
      {/* Sidebar desktop */}
      <div className="hidden md:flex">
        <Sidebar />
      </div>

      {/* Mobile header */}
      <div className="flex flex-1 flex-col min-w-0">
        <header className="flex items-center gap-3 border-b px-4 py-3 md:hidden">
          <Sheet open={open} onOpenChange={setOpen}>
            <SheetTrigger asChild>
              <Button variant="ghost" size="icon">
                <Menu className="h-5 w-5" />
              </Button>
            </SheetTrigger>
            <SheetContent side="left" className="p-0 w-60" aria-describedby={undefined}>
              <SheetTitle className="sr-only">Menú</SheetTitle>
              <Sidebar onClose={() => setOpen(false)} />
            </SheetContent>
          </Sheet>
          <span className="font-semibold">{title}</span>
          <Button asChild variant="ghost" size="icon" className="ml-auto">
            <Link href="/dictar" aria-label="Dictar gasto">
              <Mic className="h-5 w-5" />
            </Link>
          </Button>
        </header>

        <main className="flex-1 overflow-y-auto p-6">
          {children}
        </main>
      </div>
    </div>
  )
}
