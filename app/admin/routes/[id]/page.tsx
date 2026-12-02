import { redirect } from "next/navigation"
import { createClient } from "@/lib/supabase/server"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import Link from "next/link"
import { ArrowLeft, MapPin, Package, Clock, Calendar, User, Navigation, CheckCircle, Truck, Wallet, AlertTriangle } from "lucide-react"
import { RouteMapView } from "@/components/admin/route-map-view"
import { CancelRouteButton } from "@/components/admin/cancel-route-button"
import { RouteStopsList } from "@/components/admin/route-stops-list"
import { RouteOrderEditor } from "@/components/admin/route-order-editor"
import { PrintRouteSheetButton } from "@/components/admin/print-route-sheet-button"
import type { RouteSheetStop } from "@/lib/route-sheet-generator"

export default async function AdminRouteDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    redirect("/auth/login")
  }

  const { data: profile } = await supabase.from("profiles").select("*").eq("id", user.id).single()

  if (!profile || profile.role !== "administrativo") {
    redirect("/auth/login")
  }

  // Get route with all details
  const { data: route } = await supabase
    .from("routes")
    .select(
      `
      *,
      zones (
        name
      ),
      profiles:driver_id (
        full_name,
        email,
        phone
      ),
      route_orders (
        *,
        orders (
          *,
          customers (
            *
          ),
          order_items (
            id,
            quantity_requested
          )
        )
      )
    `,
    )
    .eq("id", id)
    .single()

  if (!route) {
    redirect("/admin/routes")
  }

  // Depósito activo, para el mapa (RouteMapView) y la hoja de ruta.
  // Sin esto, el mapa caía a un punto fijo hardcodeado en Córdoba Capital
  // cuando la ruta no tenía un origen guardado (típico en rutas segmentadas).
  const { data: activeDepot } = await supabase
    .from("depot_configuration")
    .select("latitude, longitude")
    .eq("is_active", true)
    .maybeSingle()
  const depotCoords =
    activeDepot?.latitude != null && activeDepot?.longitude != null
      ? { lat: activeDepot.latitude, lng: activeDepot.longitude }
      : null

  // Sort orders by current (executed) delivery sequence
  const sortedOrders = [...(route.route_orders || [])].sort((a, b) => a.delivery_order - b.delivery_order)

  // Paradas para el editor de orden. Incluye las referencias de ubicación y las
  // restricciones horarias, que el admin necesita para decidir el orden y que el
  // listado de solo-lectura no mostraba.
  const editorStops = sortedOrders.map((ro: any) => {
    const o = ro.orders
    const c = o?.customers
    return {
      orderId: ro.order_id,
      orderNumber: o?.order_number ?? "",
      customerName: c?.commercial_name ?? "Cliente",
      address: [c?.street, c?.street_number].filter(Boolean).join(" ") || "Sin dirección",
      locality: c?.locality ?? "",
      addressNotes: c?.address_notes ?? null,
      hasTimeRestriction: Boolean(o?.has_time_restriction),
      windowStart: o?.delivery_window_start ?? null,
      windowEnd: o?.delivery_window_end ?? null,
      timeRestrictionNotes: o?.time_restriction_notes ?? null,
      total: Number(o?.total) || 0,
      // Una parada ya visitada no se puede mover: el orden ejecutado es un hecho.
      processed:
        ro.actual_arrival_time !== null ||
        ["ENTREGADO", "NO_ENTREGADO"].includes(o?.status),
    }
  })

  // Paradas para la hoja de ruta imprimible
  const routeSheetStops: RouteSheetStop[] = sortedOrders.map((ro: any, idx: number) => {
    const o = ro.orders
    const c = o?.customers
    return {
      position: idx + 1,
      orderNumber: o?.order_number ?? "",
      customerName: c?.commercial_name ?? "Cliente",
      address: [c?.street, c?.street_number].filter(Boolean).join(" ") || "Sin dirección",
      locality: c?.locality ?? null,
      phone: c?.phone ?? null,
      hasTimeRestriction: Boolean(o?.has_time_restriction),
      windowStart: o?.delivery_window_start ?? null,
      windowEnd: o?.delivery_window_end ?? null,
      total: Number(o?.total) || 0,
      status: o?.status ?? "",
      noDeliveryReason: o?.no_delivery_reason ?? null,
      paymentMethod: o?.payment_method ?? null,
    }
  })

  // Orden sugerido originalmente por el sistema, para "Restaurar orden automático".
  // El snapshot trae su propio delivery_order: nos guiamos por ese y no por la
  // posición en el array, que no tiene garantía de venir ordenada.
  const automaticOrder: string[] | null =
    route.optimized_route?.orders && Array.isArray(route.optimized_route.orders)
      ? [...route.optimized_route.orders]
          .sort((a: any, b: any) => (a.delivery_order ?? 0) - (b.delivery_order ?? 0))
          .map((o: any) => o.id)
      : null

  // Pedidos que volverían a PENDIENTE_ENTREGA si se cancela la ruta (los no entregados)
  const pendingToRevertCount = sortedOrders.filter(
    (ro: any) => ro.orders?.status === "EN_REPARTICION",
  ).length

  // Build planned order map from optimized_route snapshot (original microservice order)
  const plannedOrderMap = new Map<string, number>()
  const plannedOrders: Array<{ id: string; order_number: string; customer_name: string }> = []
  if (route.optimized_route?.orders && Array.isArray(route.optimized_route.orders)) {
    route.optimized_route.orders.forEach((o: any, idx: number) => {
      plannedOrderMap.set(o.id, idx + 1)
      plannedOrders.push({ id: o.id, order_number: o.order_number, customer_name: o.customer_name })
    })
  }
  const routeWasReordered = sortedOrders.some((ro: any) => {
    const planned = plannedOrderMap.get(ro.order_id)
    return planned !== undefined && planned !== ro.delivery_order
  })

  // 🆕 Historial de cambios manuales del orden de la ruta
  const { data: reorderLog } = await supabase
    .from("route_reorder_log")
    .select(
      `
      id,
      previous_order,
      new_order,
      reason,
      changed_at,
      orders (
        order_number,
        customers ( commercial_name )
      ),
      changed_by:profiles!route_reorder_log_changed_by_fkey (
        full_name,
        role
      )
    `
    )
    .eq("route_id", id)
    .order("changed_at", { ascending: true })

  // 🆕 Cierre de caja de la ruta (arqueo con el que volvió el repartidor)
  const { data: cashClosure } = await supabase
    .from("route_cash_closures")
    .select("*")
    .eq("route_id", id)
    .maybeSingle()

  // Detalle de la deuda anterior cobrada en esta ruta.
  // Un pago hecho en esta ruta que apunta a un pedido que NO es de la ruta (o a
  // ningún pedido) es cobro de deuda vieja. No hace falta tabla aparte: los
  // movimientos ya guardan route_id y order_id.
  const routeOrderIdSet = new Set((route.route_orders || []).map((ro: any) => ro.order_id))
  const { data: routePayments } = await supabase
    .from("customer_account_movements")
    .select(`
      id,
      credit_amount,
      movement_type,
      created_at,
      order_id,
      orders ( order_number ),
      customers ( commercial_name )
    `)
    .eq("route_id", id)
    .in("movement_type", [
      "PAGO_EFECTIVO",
      "PAGO_TRANSFERENCIA",
      "PAGO_TARJETA",
      "PAGO_CHEQUE",
      "PAGO_CUENTA_CORRIENTE",
      "PAGO_OTRO",
    ])
    .order("created_at", { ascending: true })

  const debtPayments = (routePayments || []).filter(
    (m: any) => !m.order_id || !routeOrderIdSet.has(m.order_id),
  )
  const debtCollectedTotal = debtPayments.reduce(
    (sum: number, m: any) => sum + (Number(m.credit_amount) || 0),
    0,
  )

  const movementLabels: Record<string, string> = {
    PAGO_EFECTIVO: "Efectivo",
    PAGO_TRANSFERENCIA: "Transferencia",
    PAGO_TARJETA: "Tarjeta",
    PAGO_CHEQUE: "Cheque",
    PAGO_CUENTA_CORRIENTE: "Cuenta Corriente",
    PAGO_OTRO: "Otro",
  }

  const statusLabels = {
    PLANIFICADO: "Planificado",
    EN_CURSO: "En Curso",
    COMPLETADO: "Completado",
    CANCELADO: "Cancelado",
  } as const

  const statusColors = {
    PLANIFICADO: "secondary",
    EN_CURSO: "default",
    COMPLETADO: "default",
    CANCELADO: "destructive",
  } as const

  const orderStatusLabels = {
    BORRADOR: "Borrador",
    PENDIENTE_ARMADO: "Pendiente Armado",
    EN_ARMADO: "En Armado",
    PENDIENTE_ENTREGA: "Pendiente Entrega",
    EN_RUTA: "En Ruta",
    EN_REPARTICION: "En Reparto",
    ENTREGADO: "Entregado",
    CANCELADO: "Cancelado",
    ESPERANDO_STOCK: "Esperando Stock",
  } as const

  // Calculate stats
  const totalOrders = sortedOrders.length
  const deliveredOrders = sortedOrders.filter((ro: any) => ro.orders.status === "ENTREGADO").length
  const notDeliveredOrders = sortedOrders.filter((ro: any) => ro.orders.no_delivery_reason && ro.orders.status !== "ENTREGADO")
  const totalValue = sortedOrders.reduce((sum: number, ro: any) => sum + parseFloat(ro.orders.total), 0)

  // 🆕 Métricas financieras y operativas del flujo de entrega
  const totalCollected = sortedOrders.reduce(
    (sum: number, ro: any) => sum + (ro.orders.was_collected_on_delivery ? parseFloat(ro.orders.amount_paid || 0) : 0),
    0,
  )
  const totalExpectedDelivered = sortedOrders
    .filter((ro: any) => ro.orders.status === "ENTREGADO")
    .reduce((sum: number, ro: any) => sum + parseFloat(ro.orders.total || 0), 0)
  const totalDebt = totalExpectedDelivered - totalCollected

  // Desglose de pagos por método
  const paymentBreakdown: Record<string, number> = {}
  sortedOrders.forEach((ro: any) => {
    const order = ro.orders
    if (order.status !== "ENTREGADO" || !order.was_collected_on_delivery) return
    if (Array.isArray(order.payment_methods_json) && order.payment_methods_json.length > 0) {
      order.payment_methods_json.forEach((p: any) => {
        const method = p.method || "Otro"
        paymentBreakdown[method] = (paymentBreakdown[method] || 0) + Number(p.amount || 0)
      })
    } else if (order.payment_method) {
      paymentBreakdown[order.payment_method] =
        (paymentBreakdown[order.payment_method] || 0) + Number(order.amount_paid || 0)
    }
  })

  // Duración real (si tenemos ambos timestamps)
  const realDurationMin =
    route.actual_start_time && route.actual_end_time
      ? Math.round((new Date(route.actual_end_time).getTime() - new Date(route.actual_start_time).getTime()) / 60000)
      : null
  const formatDuration = (mins: number) => {
    const h = Math.floor(mins / 60)
    const m = mins % 60
    return h > 0 ? `${h}h ${m}min` : `${m} min`
  }

  return (
    <div className="flex min-h-screen flex-col">
      <header className="border-b bg-background">
        <div className="container flex h-16 items-center justify-between px-4">
          <div className="flex items-center gap-2">
            <Navigation className="h-6 w-6" />
            <h1 className="text-xl font-semibold">Detalle de Ruta</h1>
          </div>
          <div className="flex items-center gap-4">
            <span className="text-sm text-muted-foreground">{profile.full_name}</span>
            <form action="/auth/logout" method="post">
              <Button variant="outline" size="sm">
                Cerrar Sesión
              </Button>
            </form>
          </div>
        </div>
      </header>

      <main className="flex-1 bg-muted/40 p-6">
        <div className="container mx-auto space-y-6">
          <div className="flex items-center justify-between">
            <Button variant="outline" asChild>
              <Link href="/admin/routes">
                <ArrowLeft className="mr-2 h-4 w-4" />
                Volver a Rutas
              </Link>
            </Button>

            <div className="flex items-center gap-2">
              <PrintRouteSheetButton
                route={{
                  routeCode: route.route_code,
                  scheduledDate: route.scheduled_date,
                  driverName: route.profiles?.full_name ?? null,
                  zoneName: route.zones?.name ?? null,
                  status: route.status,
                }}
                stops={routeSheetStops}
              />
              <CancelRouteButton
                routeId={route.id}
                routeCode={route.route_code}
                status={route.status}
                pendingCount={pendingToRevertCount}
              />
            </div>
          </div>

          {/* Route Header */}
          <Card>
            <CardHeader>
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle className="text-2xl">{route.route_code}</CardTitle>
                  <CardDescription>
                    Creada el {new Date(route.created_at).toLocaleDateString("es-AR")}
                  </CardDescription>
                </div>
                <Badge variant={statusColors[route.status as keyof typeof statusColors]} className="text-base px-3 py-1">
                  {statusLabels[route.status as keyof typeof statusLabels]}
                </Badge>
              </div>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-sm">
                <div>
                  <div className="flex items-center gap-2 text-muted-foreground mb-1">
                    <Calendar className="h-4 w-4" />
                    <span className="font-medium">Fecha Programada:</span>
                  </div>
                  <p>{new Date(route.scheduled_date).toLocaleDateString("es-AR")}</p>
                </div>
                <div>
                  <div className="flex items-center gap-2 text-muted-foreground mb-1">
                    <Clock className="h-4 w-4" />
                    <span className="font-medium">Horario:</span>
                  </div>
                  <p>
                    {route.scheduled_start_time} - {route.scheduled_end_time}
                  </p>
                </div>
                <div>
                  <div className="flex items-center gap-2 text-muted-foreground mb-1">
                    <User className="h-4 w-4" />
                    <span className="font-medium">Repartidor:</span>
                  </div>
                  <p>{route.profiles?.full_name || "No asignado"}</p>
                </div>
                <div>
                  <div className="flex items-center gap-2 text-muted-foreground mb-1">
                    <MapPin className="h-4 w-4" />
                    <span className="font-medium">Zona:</span>
                  </div>
                  <p>{route.zones?.name || "Sin zona"}</p>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Stats */}
          <div className="grid gap-4 md:grid-cols-4">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium">Entregados</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold">
                  {deliveredOrders}
                  <span className="text-sm text-muted-foreground">/{totalOrders}</span>
                </div>
                <p className="text-xs text-muted-foreground">
                  {totalOrders > 0 ? Math.round((deliveredOrders / totalOrders) * 100) : 0}% completado
                </p>
              </CardContent>
            </Card>
            <Card className={notDeliveredOrders.length > 0 ? "border-red-200 bg-red-50/50 dark:bg-red-950/10" : ""}>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium">No Entregados</CardTitle>
              </CardHeader>
              <CardContent>
                <div className={`text-2xl font-bold ${notDeliveredOrders.length > 0 ? "text-red-600 dark:text-red-400" : ""}`}>
                  {notDeliveredOrders.length}
                </div>
                <p className="text-xs text-muted-foreground">Con motivo registrado</p>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium">Recaudado</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold text-green-600 dark:text-green-400">${totalCollected.toFixed(2)}</div>
                <p className="text-xs text-muted-foreground">de ${totalExpectedDelivered.toFixed(2)} esperado</p>
              </CardContent>
            </Card>
            <Card className={totalDebt > 0 ? "border-amber-200 bg-amber-50/50 dark:bg-amber-950/10" : ""}>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium">Deuda Generada</CardTitle>
              </CardHeader>
              <CardContent>
                <div className={`text-2xl font-bold ${totalDebt > 0 ? "text-amber-600 dark:text-amber-400" : ""}`}>
                  ${totalDebt.toFixed(2)}
                </div>
                <p className="text-xs text-muted-foreground">
                  {totalDebt > 0 ? "Pendiente de cobro" : "Sin deuda"}
                </p>
              </CardContent>
            </Card>
          </div>

          {/* 🆕 Cierre de caja */}
          {cashClosure && (() => {
            // Los cierres anteriores a add_debt_collection_to_cash_closure.sql no
            // tienen el desglose: ahí todo lo cobrado fue de pedidos de la ruta.
            const routeCollected = Number(
              cashClosure.route_collected ?? cashClosure.total_collected ?? 0,
            )
            const debtCollected = Number(cashClosure.debt_collected ?? debtCollectedTotal ?? 0)
            const totalToSettle = routeCollected + debtCollected
            const expected = Number(cashClosure.total_expected) || 0
            const pending = expected - routeCollected

            // Comparación contra lo que muestran HOY los pedidos (no el cierre
            // congelado): si alguien corrige la forma de pago de un pedido
            // después de cerrada la ruta, o si el cobro de un pedido no llegó
            // a la cuenta corriente al momento del cierre, estos dos totales
            // dejan de coincidir. Avisamos en vez de dejar que se note solo
            // comparando los dos bloques de abajo a ojo.
            const livePaymentTotal = Object.values(paymentBreakdown).reduce((s, v) => s + Number(v), 0)
            const liveTotalCollected = livePaymentTotal + debtCollectedTotal
            const liveVsClosureDiff = liveTotalCollected - totalToSettle

            const methodRows = [
              ["Efectivo", cashClosure.cash_collected],
              ["Transferencia", cashClosure.transfer_collected],
              ["Tarjeta", cashClosure.card_collected],
              ["Cheque", cashClosure.cheque_collected],
              ["Cuenta Corriente", cashClosure.account_collected],
              ["Otro", cashClosure.other_collected],
            ].filter(([, v]) => Number(v) > 0) as [string, number][]

            return (
              <Card className="border-green-200 dark:border-green-900">
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <Wallet className="h-5 w-5" />
                    Cierre de Caja
                  </CardTitle>
                  <CardDescription>
                    Arqueo del {new Date(cashClosure.closure_date + "T00:00:00").toLocaleDateString("es-AR")}
                    {" · "}
                    {cashClosure.orders_collected} de {cashClosure.orders_delivered} pedidos entregados fueron cobrados
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="grid gap-3 sm:grid-cols-3">
                    <div className="p-3 rounded-lg border bg-muted/40">
                      <p className="text-xs text-muted-foreground">Pedidos de esta ruta</p>
                      <p className="text-xl font-bold">${routeCollected.toFixed(2)}</p>
                      <p className="text-xs text-muted-foreground">de ${expected.toFixed(2)} entregado</p>
                    </div>
                    <div className="p-3 rounded-lg border bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800">
                      <p className="text-xs text-amber-800 dark:text-amber-300">Deuda anterior cobrada</p>
                      <p className="text-xl font-bold text-amber-900 dark:text-amber-200">
                        ${debtCollected.toFixed(2)}
                      </p>
                      <p className="text-xs text-amber-800/80 dark:text-amber-300/80">
                        {debtPayments.length} cobro(s) de pedidos viejos
                      </p>
                    </div>
                    <div className="p-3 rounded-lg border-2 border-green-300 dark:border-green-800 bg-green-50 dark:bg-green-950/30">
                      <p className="text-xs text-green-800 dark:text-green-300">Total rendido</p>
                      <p className="text-xl font-bold text-green-900 dark:text-green-200">
                        ${totalToSettle.toFixed(2)}
                      </p>
                      <p className="text-xs text-green-800/80 dark:text-green-300/80">
                        con lo que volvió el repartidor
                      </p>
                    </div>
                  </div>

                  {pending > 0.005 && (
                    <p className="text-sm text-muted-foreground">
                      Quedó fiado de esta ruta: <strong className="text-amber-600 dark:text-amber-400">${pending.toFixed(2)}</strong>
                    </p>
                  )}

                  {Math.abs(liveVsClosureDiff) > 0.5 && (
                    <div className="p-3 rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 text-sm">
                      <p className="font-medium text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
                        <AlertTriangle className="h-4 w-4 shrink-0" />
                        Los números cambiaron después de cerrar esta ruta
                      </p>
                      <p className="text-amber-800/90 dark:text-amber-300/90 mt-1">
                        Según lo que figura HOY en los pedidos, se cobraron ${liveTotalCollected.toFixed(2)},
                        pero el cierre de abajo (foto de ese momento) registró ${totalToSettle.toFixed(2)}
                        {" "}— una diferencia de ${Math.abs(liveVsClosureDiff).toFixed(2)}. Suele pasar cuando el
                        cobro de un pedido no llegó a tiempo a la cuenta corriente al cerrar la ruta (revisá
                        {" "}
                        <Link href="/admin/orders/cobros-sin-sincronizar" className="underline font-medium">
                          Cobros sin sincronizar
                        </Link>
                        ), o cuando se corrigió la forma de pago de un pedido más tarde. El &quot;Arqueo por
                        método&quot; de abajo NO se actualiza solo: es lo que el repartidor rindió ese día.
                      </p>
                    </div>
                  )}

                  {methodRows.length > 0 && (() => {
                    // Los cierres previos al fix del desglose sólo tenían baldes
                    // para efectivo/transferencia/tarjeta y usaban el método
                    // "principal" de cada pedido, así que lo cobrado con Cheque,
                    // Cuenta Corriente u Otro se contaba en el total pero no
                    // aparecía acá. Lo avisamos en vez de mostrar números que no
                    // cierran sin explicación.
                    const methodsSum = methodRows.reduce((sum, [, v]) => sum + Number(v), 0)
                    const unaccounted = totalToSettle - methodsSum
                    return (
                    <div>
                      <p className="text-sm font-medium">Arqueo por método</p>
                      <p className="text-xs text-muted-foreground mb-2">
                        Foto de lo que el repartidor rindió al cerrar la ruta. No se actualiza después.
                      </p>
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-sm">
                        {methodRows.map(([label, amount]) => (
                          <div key={label} className="flex flex-col p-2 rounded-md bg-muted/50">
                            <span className="text-xs text-muted-foreground">{label}</span>
                            <span className="font-bold">${Number(amount).toFixed(2)}</span>
                          </div>
                        ))}
                      </div>
                      {Math.abs(unaccounted) > 0.01 && (
                        <p className="text-xs text-muted-foreground mt-2">
                          ${Math.abs(unaccounted).toFixed(2)} no están discriminados por método: es un
                          cierre anterior al arreglo del desglose, que no contemplaba Cheque ni Cuenta
                          Corriente. El total rendido sí es correcto.
                        </p>
                      )}
                    </div>
                    )
                  })()}

                  {debtPayments.length > 0 && (
                    <div>
                      <p className="text-sm font-medium mb-2">Deuda anterior cobrada en esta ruta</p>
                      <div className="space-y-2">
                        {debtPayments.map((m: any) => (
                          <div
                            key={m.id}
                            className="flex items-center justify-between gap-3 p-2 rounded-md border bg-amber-50/50 dark:bg-amber-950/20 text-sm"
                          >
                            <div className="min-w-0">
                              <p className="font-medium truncate">
                                {m.customers?.commercial_name || "Cliente"}
                              </p>
                              <p className="text-xs text-muted-foreground">
                                {m.orders?.order_number
                                  ? `Pedido ${m.orders.order_number}`
                                  : "Pago a cuenta"}
                                {" · "}
                                {movementLabels[m.movement_type] || m.movement_type}
                              </p>
                            </div>
                            <span className="font-bold shrink-0">
                              ${(Number(m.credit_amount) || 0).toFixed(2)}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {cashClosure.notes && (
                    <p className="text-sm text-muted-foreground border-t pt-3">
                      <span className="font-medium">Notas del repartidor:</span> {cashClosure.notes}
                    </p>
                  )}
                </CardContent>
              </Card>
            )
          })()}

          {/* Aviso: ruta completada sin cierre de caja */}
          {!cashClosure && route.status === "COMPLETADO" && (
            <Card className="border-amber-200 dark:border-amber-900 bg-amber-50/50 dark:bg-amber-950/10">
              <CardContent className="py-4">
                <p className="text-sm text-amber-800 dark:text-amber-300">
                  Esta ruta se completó sin generar cierre de caja. Suele pasar cuando no se entregó
                  ningún pedido, o cuando la ruta se cerró antes de que existiera el arqueo.
                </p>
              </CardContent>
            </Card>
          )}

          {/* Desglose por método de pago + duración */}
          {(Object.keys(paymentBreakdown).length > 0 || realDurationMin !== null) && (
            <div className="grid gap-4 md:grid-cols-3">
              {Object.keys(paymentBreakdown).length > 0 && (
                <Card className="md:col-span-2">
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm font-medium">Desglose por Método de Pago</CardTitle>
                    <CardDescription className="text-xs">
                      Calculado ahora mismo con los datos actuales de cada pedido (no es el arqueo congelado de arriba).
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-sm">
                      {Object.entries(paymentBreakdown).map(([method, amount]) => (
                        <div key={method} className="flex flex-col p-2 rounded-md bg-muted/50">
                          <span className="text-xs text-muted-foreground">{method}</span>
                          <span className="font-bold">${Number(amount).toFixed(2)}</span>
                        </div>
                      ))}
                    </div>
                  </CardContent>
                </Card>
              )}
              {realDurationMin !== null && (
                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm font-medium">Duración Real</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-bold">{formatDuration(realDurationMin)}</div>
                    <p className="text-xs text-muted-foreground">
                      vs {Math.floor((route.estimated_duration || 0) / 60)}h {(route.estimated_duration || 0) % 60}min estimado
                      · {route.total_distance?.toFixed(1) || 0} km
                    </p>
                  </CardContent>
                </Card>
              )}
            </div>
          )}

          <div className="grid gap-6 lg:grid-cols-2">
            {/* Map */}
            <Card className="lg:col-span-1">
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <MapPin className="h-5 w-5" />
                  Mapa de la Ruta
                </CardTitle>
                <CardDescription>Visualización de las paradas en el mapa</CardDescription>
              </CardHeader>
              <CardContent>
                <RouteMapView route={route} orders={sortedOrders} depot={depotCoords} />
              </CardContent>
            </Card>

            {/* Orders List */}
            <Card className="lg:col-span-1">
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Package className="h-5 w-5" />
                  Paradas ({sortedOrders.length})
                </CardTitle>
                <CardDescription>Orden de entrega programado</CardDescription>
              </CardHeader>
              <CardContent>
                <RouteStopsList orders={sortedOrders} statusLabels={orderStatusLabels} />
              </CardContent>
            </Card>
          </div>

          {/* Definir el orden definitivo de entrega (sólo si la ruta se puede tocar) */}
          <RouteOrderEditor
            routeId={route.id}
            routeStatus={route.status}
            stops={editorStops}
            automaticOrder={automaticOrder}
          />

          {/* Driver Info */}
          {route.profiles && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Truck className="h-5 w-5" />
                  Información del Repartidor
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="grid grid-cols-3 gap-4 text-sm">
                  <div>
                    <span className="font-medium">Nombre:</span>
                    <p className="text-muted-foreground">{route.profiles.full_name}</p>
                  </div>
                  <div>
                    <span className="font-medium">Email:</span>
                    <p className="text-muted-foreground">{route.profiles.email}</p>
                  </div>
                  <div>
                    <span className="font-medium">Teléfono:</span>
                    <p className="text-muted-foreground">{route.profiles.phone || "No disponible"}</p>
                  </div>
                </div>
                {route.actual_start_time && (
                  <div className="mt-4 pt-4 border-t">
                    <div className="flex items-center gap-4 text-sm">
                      <div>
                        <span className="font-medium">Inicio Real:</span>
                        <p className="text-muted-foreground">
                          {new Date(route.actual_start_time).toLocaleString("es-AR")}
                        </p>
                      </div>
                      {route.actual_end_time && (
                        <div>
                          <span className="font-medium">Fin Real:</span>
                          <p className="text-muted-foreground">
                            {new Date(route.actual_end_time).toLocaleString("es-AR")}
                          </p>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          {/* Comparación ruta planificada vs ejecutada */}
          {plannedOrderMap.size > 0 && (route.status === "EN_CURSO" || route.status === "COMPLETADO") && (
            <Card className={routeWasReordered ? "border-blue-200 bg-blue-50/30 dark:bg-blue-950/10" : ""}>
              <CardHeader>
                <CardTitle className="text-base flex items-center gap-2">
                  <Navigation className="h-4 w-4" />
                  Ruta Planificada vs Ejecutada
                </CardTitle>
                {routeWasReordered ? (
                  <CardDescription>El repartidor modificó el orden original. Se muestran las diferencias.</CardDescription>
                ) : (
                  <CardDescription>El repartidor siguió el orden planificado sin modificaciones.</CardDescription>
                )}
              </CardHeader>
              <CardContent>
                <div className="space-y-2">
                  {sortedOrders.map((ro: any) => {
                    const order = ro.orders
                    const plannedPos = plannedOrderMap.get(ro.order_id)
                    const executedPos = ro.delivery_order
                    const moved = plannedPos !== undefined && plannedPos !== executedPos
                    return (
                      <div key={ro.id} className={`flex items-center gap-3 p-3 rounded-lg border text-sm ${moved ? "bg-amber-50 border-amber-200 dark:bg-amber-950/20 dark:border-amber-800" : "bg-background"}`}>
                        <div className="flex items-center gap-2 shrink-0">
                          {plannedPos !== undefined ? (
                            <span className="text-muted-foreground w-6 text-right">{plannedPos}</span>
                          ) : (
                            <span className="text-muted-foreground w-6 text-right">—</span>
                          )}
                          {moved && (
                            <>
                              <span className="text-muted-foreground">→</span>
                              <span className="font-semibold text-amber-700 dark:text-amber-400 w-6">{executedPos}</span>
                            </>
                          )}
                          {!moved && <span className="text-muted-foreground w-6" />}
                        </div>
                        <div className="flex-1 min-w-0">
                          <span className="font-medium">{order.order_number}</span>
                          <span className="text-muted-foreground ml-2">{order.customers.commercial_name}</span>
                        </div>
                        {moved && (
                          <span className="text-xs text-amber-600 dark:text-amber-400 shrink-0">Reordenado</span>
                        )}
                        {order.status === "ENTREGADO" && (
                          <CheckCircle className="h-4 w-4 text-green-500 shrink-0" />
                        )}
                      </div>
                    )
                  })}
                </div>
              </CardContent>
            </Card>
          )}

          {/* 🆕 Historial de cambios manuales del orden de la ruta */}
          {reorderLog && reorderLog.length > 0 && (
            <Card className="border-amber-200 bg-amber-50/50 dark:bg-amber-950/10">
              <CardHeader>
                <CardTitle className="text-base flex items-center gap-2">
                  ⚡ Cambios manuales del orden ({reorderLog.length})
                </CardTitle>
                <CardDescription>
                  Cambios sobre el orden que propuso el sistema. Pueden venir de administración
                  (antes de salir) o del repartidor (en el camino).
                </CardDescription>
              </CardHeader>
              <CardContent>
                <ol className="space-y-3">
                  {reorderLog.map((entry: any) => {
                    const order = Array.isArray(entry.orders) ? entry.orders[0] : entry.orders
                    const changedBy = Array.isArray(entry.changed_by)
                      ? entry.changed_by[0]
                      : entry.changed_by
                    const customer = Array.isArray(order?.customers)
                      ? order.customers[0]
                      : order?.customers
                    return (
                      <li
                        key={entry.id}
                        className="flex flex-col sm:flex-row gap-2 sm:gap-4 p-3 rounded-lg border bg-background"
                      >
                        <div className="text-xs text-muted-foreground sm:w-40 shrink-0">
                          {new Date(entry.changed_at).toLocaleString("es-AR")}
                        </div>
                        <div className="flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-2 text-sm">
                            <Badge variant="outline" className="font-mono">
                              {order?.order_number}
                            </Badge>
                            <span className="text-muted-foreground">
                              {customer?.commercial_name || "—"}
                            </span>
                            <span className="text-xs text-muted-foreground">
                              · Posición {entry.previous_order} → {entry.new_order}
                            </span>
                          </div>
                          <p className="text-sm">
                            <span className="text-muted-foreground">Motivo:</span> {entry.reason}
                          </p>
                          {changedBy?.full_name && (
                            <p className="text-xs text-muted-foreground flex items-center gap-1.5">
                              Por: {changedBy.full_name}
                              {/* El rol importa: un cambio de administración se
                                  decidió en la oficina antes de salir, uno del
                                  repartidor fue un imprevisto en el camino. */}
                              {changedBy.role === "administrativo" ? (
                                <Badge variant="secondary" className="text-[10px] px-1.5 py-0">
                                  Administración
                                </Badge>
                              ) : changedBy.role === "repartidor" ? (
                                <Badge variant="outline" className="text-[10px] px-1.5 py-0">
                                  Repartidor
                                </Badge>
                              ) : null}
                            </p>
                          )}
                        </div>
                      </li>
                    )
                  })}
                </ol>
              </CardContent>
            </Card>
          )}
        </div>
      </main>
    </div>
  )
}

