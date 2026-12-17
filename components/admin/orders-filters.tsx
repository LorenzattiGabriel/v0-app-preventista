'use client'

import { useRouter, useSearchParams } from 'next/navigation'
import { useState, useTransition } from 'react'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Search, X } from 'lucide-react'
import { ORDER_STATUS, ORDER_PRIORITY, STATUS_LABELS, PRIORITY_LABELS } from '@/lib/constants/order-status'

interface OrdersFiltersProps {
  /** Ruta base donde se aplican los filtros. Default: /admin/orders */
  basePath?: string
}

/**
 * Orders Filters Component
 * Client-side component for filtering orders
 */
export function OrdersFilters({ basePath = '/admin/orders' }: OrdersFiltersProps = {}) {
  const router = useRouter()
  const searchParams = useSearchParams()
  const [isPending, startTransition] = useTransition()

  const [search, setSearch] = useState(searchParams.get('search') || '')
  const [status, setStatus] = useState(searchParams.get('status') || 'all')
  const [priority, setPriority] = useState(searchParams.get('priority') || 'all')
  const [dateFrom, setDateFrom] = useState(searchParams.get('dateFrom') || '')
  const [dateTo, setDateTo] = useState(searchParams.get('dateTo') || '')

  // Filtros de contexto que NO maneja este componente y hay que preservar:
  // `customer` llega desde "Ver Todos" en la ficha del cliente y
  // `requires_invoice` desde el acceso de pendientes de facturación. Al
  // construir los params de cero se perdían, y elegir un estado te devolvía a
  // la lista de todos los pedidos sin avisar.
  const preservedParams = () => {
    const params = new URLSearchParams()
    const customer = searchParams.get('customer')
    const requiresInvoice = searchParams.get('requires_invoice')
    if (customer) params.set('customer', customer)
    if (requiresInvoice) params.set('requires_invoice', requiresInvoice)
    return params
  }

  const handleFilter = () => {
    const params = preservedParams()

    if (search.trim()) params.set('search', search.trim())
    if (status && status !== 'all') params.set('status', status)
    if (priority && priority !== 'all') params.set('priority', priority)
    if (dateFrom) params.set('dateFrom', dateFrom)
    if (dateTo) params.set('dateTo', dateTo)

    // Reset to page 1 when filtering
    params.set('page', '1')

    startTransition(() => {
      router.push(`${basePath}?${params.toString()}`)
    })
  }

  const handleClearFilters = () => {
    setSearch('')
    setStatus('all')
    setPriority('all')
    setDateFrom('')
    setDateTo('')

    // Limpiar los filtros no saca del contexto del cliente: para eso está
    // "Quitar filtro" en el banner de arriba.
    const params = preservedParams()
    const query = params.toString()

    startTransition(() => {
      router.push(query ? `${basePath}?${query}` : basePath)
    })
  }

  const hasActiveFilters =
    search || (status && status !== 'all') || (priority && priority !== 'all') || dateFrom || dateTo

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-4 sm:flex-row">
        <div className="flex-1 relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Buscar por número de pedido o cliente..."
            className="pl-10"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                handleFilter()
              }
            }}
          />
        </div>
        
        <Select value={status} onValueChange={setStatus}>
          <SelectTrigger className="w-full sm:w-[200px]">
            <SelectValue placeholder="Estado" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todos los estados</SelectItem>
            {Object.entries(STATUS_LABELS).map(([value, label]) => (
              <SelectItem key={value} value={value}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select value={priority} onValueChange={setPriority}>
          <SelectTrigger className="w-full sm:w-[150px]">
            <SelectValue placeholder="Prioridad" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todas</SelectItem>
            {Object.entries(PRIORITY_LABELS).map(([value, label]) => (
              <SelectItem key={value} value={value}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <div className="flex items-center gap-2">
          <span className="text-sm text-muted-foreground whitespace-nowrap">Fecha de pedido:</span>
          <Input
            type="date"
            className="w-full sm:w-[150px]"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            aria-label="Fecha de pedido desde"
          />
          <span className="text-sm text-muted-foreground">a</span>
          <Input
            type="date"
            className="w-full sm:w-[150px]"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            aria-label="Fecha de pedido hasta"
          />
        </div>

        <Button onClick={handleFilter} disabled={isPending}>
          <Search className="h-4 w-4 mr-2" />
          Filtrar
        </Button>

        {hasActiveFilters && (
          <Button 
            variant="outline" 
            onClick={handleClearFilters} 
            disabled={isPending}
          >
            <X className="h-4 w-4 mr-2" />
            Limpiar
          </Button>
        )}
      </div>

      {isPending && (
        <p className="text-sm text-muted-foreground">Filtrando...</p>
      )}
    </div>
  )
}


