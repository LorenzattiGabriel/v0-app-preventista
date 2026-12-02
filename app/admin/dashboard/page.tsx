import { redirect } from "next/navigation"
import { createClient } from "@/lib/supabase/server"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { NavButton } from "@/components/shared/action-button"
import Link from "next/link"
import { BarChart3, MapPin, Package, Truck, Users, FileText, Building2, Settings, AlertTriangle, Receipt, Wallet, ArrowDownRight, Tags, Users2, Clock, Target, Landmark, Store, FilePlus2 } from "lucide-react"
import { createDelayedOrdersService } from "@/lib/services/delayedOrdersService"
import { createProductsService } from "@/lib/services/productsService"
import { createCustomerStatsService, DEFAULT_INACTIVE_DAYS, DEFAULT_OLD_DEBT_DAYS } from "@/lib/services/customerStatsService"
import { createAccountMovementsService } from "@/lib/services/accountMovementsService"
import { getLocalDateString, getLocalTomorrowDateString } from "@/lib/utils/dates"
import { LogoutButton } from "@/components/logout-button"
import { RatingsMetrics } from "@/components/admin/ratings-metrics"
import { RatingsDateFilter } from "@/components/admin/ratings-date-filter"
import { CollapsibleSection } from "@/components/admin/collapsible-section"
import { Suspense } from "react"

interface SearchParams {
  start_date?: string
  end_date?: string
}

interface PageProps {
  searchParams: Promise<SearchParams>
}

export default async function AdminDashboardPage({ searchParams }: PageProps) {
  const params = await searchParams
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

  // Get statistics (fechas en hora local AR — toISOString es UTC y se desfasa a la noche)
  const today = getLocalDateString()
  const tomorrow = getLocalTomorrowDateString()

  const { count: totalOrders } = await supabase.from("orders").select("*", { count: "exact", head: true })

  const { count: pendingDelivery } = await supabase
    .from("orders")
    .select("*", { count: "exact", head: true })
    .eq("status", "PENDIENTE_ENTREGA")

  // Count all orders for tomorrow (including those already assigned to routes)
  const { count: tomorrowOrders } = await supabase
    .from("orders")
    .select("*", { count: "exact", head: true })
    .eq("delivery_date", tomorrow)
    .in("status", ["PENDIENTE_ENTREGA", "EN_REPARTICION"])

  // Solo PENDIENTE_ENTREGA para mañana (todavía sin asignar a una ruta).
  // Útil para saber cuánto queda por rutear para el día siguiente.
  const { count: tomorrowReadyToAssign } = await supabase
    .from("orders")
    .select("*", { count: "exact", head: true })
    .eq("delivery_date", tomorrow)
    .eq("status", "PENDIENTE_ENTREGA")

  const { count: todayRoutes } = await supabase
    .from("routes")
    .select("*", { count: "exact", head: true })
    .eq("scheduled_date", today)

  const { count: totalCustomers } = await supabase.from("customers").select("*", { count: "exact", head: true })

  const { count: activeDrivers } = await supabase
    .from("profiles")
    .select("*", { count: "exact", head: true })
    .eq("role", "repartidor")
    .eq("is_active", true)

  // Get delayed orders count
  const delayedService = createDelayedOrdersService(supabase)
  const delayedOrdersCount = await delayedService.getDelayedOrdersCount()

  // Get stock alerts
  const productsService = createProductsService(supabase)
  const productStats = await productsService.getProductStats()
  const stockAlertsCount = productStats.lowStockProducts + productStats.outOfStockProducts

  // Get pending billing count: assembled orders that require an invoice (PENDIENTE_ENTREGA, EN_REPARTICION, ENTREGADO)
  // Excluye los que ya fueron marcados como facturados.
  const { count: pendingBillingCount } = await supabase
    .from("orders")
    .select("*", { count: "exact", head: true })
    .in("status", ["PENDIENTE_ENTREGA", "EN_REPARTICION", "ENTREGADO"])
    .eq("requires_invoice", true)
    .or("is_invoiced.is.null,is_invoiced.eq.false")

  // Alertas de clientes: inactivos (no piden hace >= umbral), con deuda y
  // con deuda antigua (pendiente hace >= DEFAULT_OLD_DEBT_DAYS, sin importar
  // si venció el plazo de crédito)
  const customerStatsService = createCustomerStatsService(supabase)
  const customerAlerts = await customerStatsService.getAlerts(DEFAULT_INACTIVE_DAYS, DEFAULT_OLD_DEBT_DAYS)

  // Pedidos entregados/cobrados cuyo pago nunca quedó reflejado en
  // order_payments (falla de conexión del repartidor al confirmar entrega).
  const accountMovementsService = createAccountMovementsService(supabase)
  const unsyncedPayments = await accountMovementsService.findUnsyncedDeliveryPayments(60)
  const unsyncedTotal = unsyncedPayments.reduce((sum, u) => sum + u.missingAmount, 0)

  return (
    <div className="flex min-h-screen flex-col">
      <header className="border-b bg-background">
        <div className="container flex h-16 items-center justify-between px-4">
          <div className="flex items-center gap-2">
            <BarChart3 className="h-5 w-5 md:h-6 md:w-6" />
            <h1 className="text-lg md:text-xl font-semibold truncate">
              <span className="hidden sm:inline">Sistema de Gestión - </span>Administrativo
            </h1>
          </div>
          <div className="flex items-center gap-2 md:gap-4">
            <span className="text-xs md:text-sm text-muted-foreground hidden sm:inline truncate max-w-[120px] md:max-w-none">{profile.full_name}</span>
            <LogoutButton />
          </div>
        </div>
      </header>

      <main className="flex-1 bg-muted/40 p-3 sm:p-4 md:p-6">
        <div className="container mx-auto space-y-4 md:space-y-6">
          <div>
            <h2 className="text-2xl md:text-3xl font-bold tracking-tight">Panel Administrativo</h2>
            <p className="text-sm md:text-base text-muted-foreground">Gestión completa del sistema</p>
          </div>

          {/* Alertas de seguimiento de clientes */}
          <div className="grid gap-3 sm:gap-4 grid-cols-1 sm:grid-cols-2 lg:grid-cols-4">
            <Link href={`/admin/customers/estadisticas?inactiveDays=${DEFAULT_INACTIVE_DAYS}`}>
              <Card className={`h-full transition-colors hover:bg-muted/50 ${customerAlerts.inactiveCount > 0 ? "border-amber-300 bg-amber-50/60 dark:bg-amber-950/20" : ""}`}>
                <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                  <CardTitle className="text-sm font-medium">Clientes inactivos</CardTitle>
                  <Clock className={`h-4 w-4 ${customerAlerts.inactiveCount > 0 ? "text-amber-500" : "text-muted-foreground"}`} />
                </CardHeader>
                <CardContent>
                  <div className={`text-2xl font-bold ${customerAlerts.inactiveCount > 0 ? "text-amber-600" : ""}`}>
                    {customerAlerts.inactiveCount}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    No piden hace ≥{DEFAULT_INACTIVE_DAYS} días · ver seguimiento
                  </p>
                </CardContent>
              </Card>
            </Link>

            <Link href="/admin/cuentas-corrientes?balance=debt">
              <Card className={`h-full transition-colors hover:bg-muted/50 ${customerAlerts.debtCount > 0 ? "border-red-300 bg-red-50/60 dark:bg-red-950/20" : ""}`}>
                <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                  <CardTitle className="text-sm font-medium">Clientes con deuda</CardTitle>
                  <Wallet className={`h-4 w-4 ${customerAlerts.debtCount > 0 ? "text-red-500" : "text-muted-foreground"}`} />
                </CardHeader>
                <CardContent>
                  <div className={`text-2xl font-bold ${customerAlerts.debtCount > 0 ? "text-red-600" : ""}`}>
                    {customerAlerts.debtCount}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    ${customerAlerts.totalDebt.toLocaleString("es-AR", { maximumFractionDigits: 0 })} a cobrar
                    {customerAlerts.overdueCount > 0 ? ` · ${customerAlerts.overdueCount} vencidos` : ""}
                  </p>
                </CardContent>
              </Card>
            </Link>

            <Link href={`/admin/cuentas-corrientes?debtDays=${DEFAULT_OLD_DEBT_DAYS}`}>
              <Card className={`h-full transition-colors hover:bg-muted/50 ${customerAlerts.oldDebtCount > 0 ? "border-red-400 bg-red-50/80 dark:bg-red-950/30" : ""}`}>
                <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                  <CardTitle className="text-sm font-medium">Deudores antiguos</CardTitle>
                  <AlertTriangle className={`h-4 w-4 ${customerAlerts.oldDebtCount > 0 ? "text-red-600" : "text-muted-foreground"}`} />
                </CardHeader>
                <CardContent>
                  <div className={`text-2xl font-bold ${customerAlerts.oldDebtCount > 0 ? "text-red-700" : ""}`}>
                    {customerAlerts.oldDebtCount}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Hace ≥{DEFAULT_OLD_DEBT_DAYS} días con deuda · $
                    {customerAlerts.oldDebtAmount.toLocaleString("es-AR", { maximumFractionDigits: 0 })}
                  </p>
                </CardContent>
              </Card>
            </Link>

            <Link href="/admin/customers/estadisticas">
              <Card className="h-full transition-colors hover:bg-muted/50">
                <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                  <CardTitle className="text-sm font-medium">Estadísticas de clientes</CardTitle>
                  <BarChart3 className="h-4 w-4 text-muted-foreground" />
                </CardHeader>
                <CardContent>
                  <div className="text-2xl font-bold">Ver</div>
                  <p className="text-xs text-muted-foreground">Rankings, nuevos y composición</p>
                </CardContent>
              </Card>
            </Link>

            <Link href="/admin/orders/cobros-sin-sincronizar">
              <Card className={`h-full transition-colors hover:bg-muted/50 ${unsyncedPayments.length > 0 ? "border-amber-400 bg-amber-50/80 dark:bg-amber-950/30" : ""}`}>
                <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                  <CardTitle className="text-sm font-medium">Cobros sin sincronizar</CardTitle>
                  <AlertTriangle className={`h-4 w-4 ${unsyncedPayments.length > 0 ? "text-amber-600" : "text-muted-foreground"}`} />
                </CardHeader>
                <CardContent>
                  <div className={`text-2xl font-bold ${unsyncedPayments.length > 0 ? "text-amber-700" : ""}`}>
                    {unsyncedPayments.length}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {unsyncedPayments.length > 0
                      ? `$${unsyncedTotal.toLocaleString("es-AR", { maximumFractionDigits: 0 })} cobrados en la entrega, sin asentar`
                      : "Pedidos entregados y cobrados, al día"}
                  </p>
                </CardContent>
              </Card>
            </Link>
          </div>

          <CollapsibleSection
            title="Métricas operativas"
            description="Pedidos, entregas, rutas y más"
            storageKey="metricas"
            icon={<Package className="h-5 w-5 text-muted-foreground" />}
          >
          <div className="grid gap-3 sm:gap-4 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3">
            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-sm font-medium">Total Pedidos</CardTitle>
                <Package className="h-4 w-4 text-muted-foreground" />
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold">{totalOrders || 0}</div>
                <p className="text-xs text-muted-foreground">En el sistema</p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-sm font-medium">Pendientes Entrega</CardTitle>
                <Truck className="h-4 w-4 text-muted-foreground" />
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold">{pendingDelivery || 0}</div>
                <p className="text-xs text-muted-foreground">Listos para repartir</p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-sm font-medium">Entregas Mañana</CardTitle>
                <MapPin className="h-4 w-4 text-muted-foreground" />
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold">{tomorrowOrders || 0}</div>
                <p className="text-xs text-muted-foreground">Total para {new Date(tomorrow + "T00:00:00").toLocaleDateString("es-AR")}</p>
              </CardContent>
            </Card>

            <Card className="border-amber-200 bg-amber-50/50 dark:bg-amber-950/10">
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-sm font-medium">Listos para Mañana</CardTitle>
                <Package className="h-4 w-4 text-amber-600" />
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold text-amber-700 dark:text-amber-400">{tomorrowReadyToAssign || 0}</div>
                <p className="text-xs text-muted-foreground">Pendientes de asignar a ruta</p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-sm font-medium">Rutas Hoy</CardTitle>
                <MapPin className="h-4 w-4 text-muted-foreground" />
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold">{todayRoutes || 0}</div>
                <p className="text-xs text-muted-foreground">Rutas activas</p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-sm font-medium">Clientes</CardTitle>
                <Users className="h-4 w-4 text-muted-foreground" />
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold">{totalCustomers || 0}</div>
                <p className="text-xs text-muted-foreground">Registrados</p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-sm font-medium">Repartidores</CardTitle>
                <Truck className="h-4 w-4 text-muted-foreground" />
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold">{activeDrivers || 0}</div>
                <p className="text-xs text-muted-foreground">Activos</p>
              </CardContent>
            </Card>
          </div>
          </CollapsibleSection>

          <CollapsibleSection
            title="Accesos y gestión"
            description="Rutas, pedidos, clientes, productos y configuración"
            storageKey="accesos"
            icon={<Settings className="h-5 w-5 text-muted-foreground" />}
          >
          <div className="grid gap-3 sm:gap-4 grid-cols-1 md:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="text-base md:text-lg">Gestión de Rutas</CardTitle>
                <CardDescription className="text-xs md:text-sm">Genera y administra rutas de entrega optimizadas</CardDescription>
              </CardHeader>
              <CardContent className="space-y-2">
                <NavButton href="/admin/routes/generate-smart" className="w-full" size="lg">
                    <span className="hidden sm:inline">Generar Rutas Inteligentes</span>
                    <span className="sm:hidden">Generar Rutas</span>
                  </NavButton>
                <NavButton href="/admin/routes" variant="outline" className="w-full bg-transparent">Ver Todas las Rutas</NavButton>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base md:text-lg">Gestión de Pedidos</CardTitle>
                <CardDescription className="text-xs md:text-sm">Administra todos los pedidos del sistema</CardDescription>
              </CardHeader>
              <CardContent className="space-y-2">
                <NavButton href="/admin/orders" variant="outline" className="w-full bg-transparent">Ver Todos los Pedidos</NavButton>
                <NavButton href="/admin/orders?status=PENDIENTE_ENTREGA" variant="outline" className="w-full bg-transparent">Pedidos Pendientes</NavButton>
                <NavButton href="/admin/orders/assign" variant="outline" className="w-full bg-transparent">Asignar a Armadores</NavButton>
                {delayedOrdersCount > 0 && (
                  <NavButton href="/admin/orders/delayed" variant="destructive" className="w-full">
                      <AlertTriangle className="mr-2 h-4 w-4" />
                      Pedidos Retrasados ({delayedOrdersCount})
                    </NavButton>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base md:text-lg">Reportes y Estadísticas</CardTitle>
                <CardDescription className="text-xs md:text-sm">Análisis y métricas del sistema</CardDescription>
              </CardHeader>
              <CardContent className="space-y-2">
                <NavButton href="/admin/reports" variant="outline" className="w-full bg-transparent">
                    <FileText className="mr-2 h-4 w-4" />
                    Ver Reportes
                  </NavButton>
              </CardContent>
            </Card>

            <Card className={pendingBillingCount ? "border-orange-300 dark:border-orange-700" : ""}>
              <CardHeader>
                <CardTitle className="text-base md:text-lg flex items-center gap-2">
                  <Receipt className="h-5 w-5" />
                  Facturación
                  {pendingBillingCount ? (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold bg-orange-100 text-orange-800 dark:bg-orange-900 dark:text-orange-200">
                      {pendingBillingCount}
                    </span>
                  ) : null}
                </CardTitle>
                <CardDescription className="text-xs md:text-sm">Pedidos armados o entregados pendientes de factura</CardDescription>
              </CardHeader>
              <CardContent className="space-y-2">
                <NavButton href="/admin/orders?requires_invoice=true" variant="outline" className="w-full bg-transparent">
                    <Receipt className="mr-2 h-4 w-4" />
                    {pendingBillingCount
                      ? `Ver Pendientes (${pendingBillingCount})`
                      : "Sin Pendientes"}
                  </NavButton>
              </CardContent>
            </Card>

            <Card className={stockAlertsCount > 0 ? "border-amber-300 dark:border-amber-700" : ""}>
              <CardHeader>
                <CardTitle className="text-base md:text-lg flex items-center gap-2">
                  Catálogo de Productos
                  {stockAlertsCount > 0 && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold bg-amber-100 text-amber-800 dark:bg-amber-900 dark:text-amber-200">
                      <AlertTriangle className="h-3 w-3" />
                      {stockAlertsCount}
                    </span>
                  )}
                </CardTitle>
                <CardDescription className="text-xs md:text-sm">Administra productos e inventario</CardDescription>
              </CardHeader>
              <CardContent className="space-y-2">
                <NavButton href="/admin/products" variant="outline" className="w-full bg-transparent">
                    <Package className="mr-2 h-4 w-4" />
                    Ver Productos
                  </NavButton>
                {productStats.outOfStockProducts > 0 && (
                  <NavButton href="/admin/products?low_stock=true" variant="destructive" className="w-full">
                      <AlertTriangle className="mr-2 h-4 w-4" />
                      Sin Stock ({productStats.outOfStockProducts})
                    </NavButton>
                )}
                {productStats.lowStockProducts > 0 && (
                  <NavButton href="/admin/products?low_stock=true" variant="outline" className="w-full border-amber-300 text-amber-700 hover:bg-amber-50 dark:border-amber-700 dark:text-amber-400 dark:hover:bg-amber-950">
                      <AlertTriangle className="mr-2 h-4 w-4" />
                      Stock Bajo ({productStats.lowStockProducts})
                    </NavButton>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base md:text-lg">Gestión de Usuarios</CardTitle>
                <CardDescription className="text-xs md:text-sm">Administra usuarios y permisos</CardDescription>
              </CardHeader>
              <CardContent className="space-y-2">
                <NavButton href="/admin/users" variant="outline" className="w-full bg-transparent">Ver Usuarios</NavButton>
                <NavButton href="/admin/customers" variant="outline" className="w-full bg-transparent">Ver Clientes</NavButton>
                <NavButton href="/admin/customers/estadisticas" variant="outline" className="w-full bg-transparent">
                    <BarChart3 className="mr-2 h-4 w-4" />
                    Estadísticas de Clientes
                  </NavButton>
                <NavButton href="/admin/zones" variant="outline" className="w-full bg-transparent">
                  <MapPin className="mr-2 h-4 w-4" />
                  Zonas
                </NavButton>
                <NavButton href="/admin/cuentas-corrientes" variant="outline" className="w-full bg-transparent">
                    <Wallet className="mr-2 h-4 w-4" />
                    Cuentas Corrientes
                  </NavButton>
                <NavButton href="/admin/cuentas-corrientes/movimientos" variant="outline" className="w-full bg-transparent">
                    <ArrowDownRight className="mr-2 h-4 w-4" />
                    Movimientos financieros
                  </NavButton>
                <NavButton href="/admin/objetivos-venta" variant="outline" className="w-full bg-transparent">
                    <Target className="mr-2 h-4 w-4" />
                    Objetivos de Venta
                  </NavButton>
                <NavButton href="/admin/venta-directa/cierre-caja" variant="outline" className="w-full bg-transparent">
                    <Store className="mr-2 h-4 w-4" />
                    Cierre de Caja (Venta Directa)
                  </NavButton>
                <NavButton href="/admin/bcra-cheques" variant="outline" className="w-full bg-transparent">
                    <Landmark className="mr-2 h-4 w-4" />
                    Cheques Rechazados (BCRA)
                  </NavButton>
                <NavButton href="/admin/credit-notes" variant="outline" className="w-full bg-transparent">
                    <Receipt className="mr-2 h-4 w-4" />
                    Notas de Crédito
                  </NavButton>
                <NavButton href="/admin/debit-notes" variant="outline" className="w-full bg-transparent">
                    <FilePlus2 className="mr-2 h-4 w-4" />
                    Notas de Débito
                  </NavButton>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base md:text-lg flex items-center gap-2">
                  <ArrowDownRight className="h-5 w-5 text-red-600" />
                  Egresos
                </CardTitle>
                <CardDescription className="text-xs md:text-sm">Gestión de egresos y proveedores</CardDescription>
              </CardHeader>
              <CardContent className="space-y-2">
                <NavButton href="/admin/egresos" variant="outline" className="w-full bg-transparent">
                    <ArrowDownRight className="mr-2 h-4 w-4" />
                    Ver Egresos
                  </NavButton>
                <NavButton href="/admin/egresos/proveedores" variant="outline" className="w-full bg-transparent">
                    <Users2 className="mr-2 h-4 w-4" />
                    Proveedores
                  </NavButton>
                <NavButton href="/admin/egresos/categorias" variant="outline" className="w-full bg-transparent">
                    <Tags className="mr-2 h-4 w-4" />
                    Categorías
                  </NavButton>
              </CardContent>
            </Card>

            <Card className="border-blue-200 bg-blue-50/50 dark:bg-blue-950/50">
              <CardHeader>
                <CardTitle className="text-base md:text-lg flex items-center gap-2">
                  <Settings className="h-5 w-5" />
                  Configuración
                </CardTitle>
                <CardDescription className="text-xs md:text-sm">Ajustes del sistema</CardDescription>
              </CardHeader>
              <CardContent className="space-y-2">
                <NavButton href="/admin/settings/depot" variant="default" className="w-full">
                    <Building2 className="mr-2 h-4 w-4" />
                    Punto Base / Distribuidora
                  </NavButton>
                <p className="text-xs text-muted-foreground mt-2">
                  Configura el punto de inicio y fin para todas las rutas
                </p>
              </CardContent>
            </Card>
          </div>
          </CollapsibleSection>

          {/* Customer Satisfaction Metrics */}
          <CollapsibleSection
            title="Satisfacción del Cliente"
            description="Métricas de calificaciones y experiencia del cliente"
            storageKey="satisfaccion"
            defaultOpen={false}
            icon={<Users className="h-5 w-5 text-muted-foreground" />}
          >
            <div className="grid gap-6 lg:grid-cols-4">
              <div className="lg:col-span-1">
                <RatingsDateFilter />
              </div>
              <div className="lg:col-span-3">
                <Suspense
                  key={`${params.start_date}-${params.end_date}`}
                  fallback={<div className="text-center py-8 text-muted-foreground">Cargando métricas...</div>}
                >
                  <RatingsMetrics
                    startDate={params.start_date}
                    endDate={params.end_date}
                  />
                </Suspense>
              </div>
            </div>
          </CollapsibleSection>
        </div>
      </main>
    </div>
  )
}
