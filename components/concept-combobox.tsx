"use client"

import { useRef, useState } from "react"
import { ChevronDownIcon } from "lucide-react"
import { cn } from "@/lib/utils"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command"
import type { Category, Concept } from "@/lib/generated/prisma/client"

type CategoryWithConcepts = Category & { concepts: Concept[] }

// Sin tildes ni mayúsculas, para que "carniceria" encuentre "Carnicería"
function normalize(text: string) {
  return text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
}

// Cada palabra de la búsqueda tiene que aparecer en el concepto o su categoría
function filterConcepts(_value: string, search: string, keywords?: string[]) {
  const haystack = normalize((keywords ?? []).join(" "))
  return normalize(search).split(/\s+/).every((word) => haystack.includes(word)) ? 1 : 0
}

interface ConceptComboboxProps {
  categories: CategoryWithConcepts[]
  value: string
  onChange: (conceptId: string) => void
  placeholder?: string
  className?: string
}

export function ConceptCombobox({ categories, value, onChange, placeholder = "Seleccioná un concepto", className }: ConceptComboboxProps) {
  const [open, setOpen] = useState(false)
  const listRef = useRef<HTMLDivElement>(null)
  const selected = categories.flatMap((c) => c.concepts).find((c) => c.id === value)

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={cn(
            "flex h-8 w-full items-center justify-between gap-1.5 rounded-lg border border-input bg-transparent py-2 pr-2 pl-2.5 text-sm whitespace-nowrap transition-colors outline-none select-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30 dark:hover:bg-input/50",
            !selected && "text-muted-foreground",
            className
          )}
        >
          <span className="truncate">{selected?.name ?? placeholder}</span>
          <ChevronDownIcon className="size-4 shrink-0 text-muted-foreground" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        className="w-(--radix-popover-trigger-width) min-w-64 p-0"
        align="start"
        // No enfocar el buscador al abrir (en el celular abriría el teclado).
        // El foco va a la lista y no a la raíz de Command: cmdk le pasa el foco
        // al buscador cuando cambia el resaltado si está en la raíz o en el input.
        // Las teclas igual llegan a la raíz, así que flechas y Enter siguen andando.
        onOpenAutoFocus={(e) => {
          e.preventDefault()
          listRef.current?.focus()
        }}
      >
        <Command filter={filterConcepts}>
          {/* 16px para evitar el zoom automático en iPhone */}
          <CommandInput placeholder="Buscar concepto..." className="text-base" />
          <CommandList ref={listRef} tabIndex={-1}>
            <CommandEmpty>No hay conceptos que coincidan.</CommandEmpty>
            {categories.map((category) => (
              <CommandGroup key={category.id} heading={category.name}>
                {category.concepts.map((concept) => (
                  <CommandItem
                    key={concept.id}
                    value={concept.id}
                    keywords={[concept.name, category.name]}
                    data-checked={concept.id === value}
                    onSelect={() => {
                      onChange(concept.id)
                      setOpen(false)
                    }}
                  >
                    {concept.name}
                  </CommandItem>
                ))}
              </CommandGroup>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}
