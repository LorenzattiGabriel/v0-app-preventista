import { Suspense } from "react"
import { Card, CardContent, CardHeader } from "@/components/ui/card"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { OrdersReport } from "@/components/admin/orders-report"
import { DeliveryReport } from "@/components/admin/delivery-report"
import { PerformanceReport } from "@/components/admin/performance-report"
import { FinancialReport } from "@/components/admin/financial-report"
import { DriverStats } from "@/components/admin/driver-stats"
import { ChannelsReport } from "@/components/admin/channels-report"
import { ExpensesReport } from "@/components/admin/expenses-report"
import { VentaDirectaReport } from "@/components/admin/venta-directa-report"
import { Skeleton } from "@/components/ui/skeleton"
import { Button } from "@/components/ui/button"
import { ArrowLeft } from "lucide-react"
import Link from "next/link"
import { getLocalDateString, getArgDayRange } from "@/lib/utils/dates"

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string; to?: string; seller?: string }>
}) {
  const params = await searchParams

  // Default a mes actual si no vinieron fechas por query param.
  // ⚠️ new Date("2026-12-01") (string solo-fecha) SIEMPRE se interpreta como
  // medianoche UTC, nunca como medianoche Argentina — y en Vercel (runtime
  // UTC) eso corre el rango 3hs para atrás: un reporte "de diciembre" incluía
  // las últimas 3hs de noviembre (hora ART) y se comía las últimas 3hs del
  // propio diciembre. getArgDayRange fuerza el offset -03:00 explícito así
  // da igual en qué huso corra el servidor.
  const todayArg = getLocalDateString()
  const [todayY, todayM] = todayArg.split("-").map(Number)
  const defaultFromStr = `${todayY}-${String(todayM).padStart(2, "0")}-01`
  const lastDayOfMonth = new Date(Date.UTC(todayY, todayM, 0)).getUTCDate()
  const defaultToStr = `${todayY}-${String(todayM).padStart(2, "0")}-${String(lastDayOfMonth).padStart(2, "0")}`

  const fromDate = getArgDayRange(params.from || defaultFromStr).from
  const toDate = getArgDayRange(params.to || defaultToStr).to

  return (
    <div className="container mx-auto p-6">
      <div className="mb-8">
        <div className="flex items-center justify-between mb-4">
          <Button variant="outline" asChild>
            <Link href="/admin/dashboard">
              <ArrowLeft className="mr-2 h-4 w-4" />
              Volver al Dashboard
            </Link>
          </Button>
        </div>
        <h1 className="text-3xl font-bold mb-2">Reportes y Análisis</h1>
        <p className="text-muted-foreground">Análisis detallado de operaciones y rendimiento del sistema</p>
      </div>

      <Tabs defaultValue="orders" className="space-y-6">
        <div className="overflow-x-auto -mx-4 sm:mx-0 px-4 sm:px-0">
          <TabsList className="grid grid-cols-8 min-w-[780px] w-full">
            <TabsTrigger value="orders" className="text-xs sm:text-sm">Pedidos</TabsTrigger>
            <TabsTrigger value="delivery" className="text-xs sm:text-sm">Entregas</TabsTrigger>
            <TabsTrigger value="drivers" className="text-xs sm:text-sm">Repartidores</TabsTrigger>
            <TabsTrigger value="performance" className="text-xs sm:text-sm">Rendimiento</TabsTrigger>
            <TabsTrigger value="financial" className="text-xs sm:text-sm">Financiero</TabsTrigger>
            <TabsTrigger value="expenses" className="text-xs sm:text-sm">Egresos</TabsTrigger>
            <TabsTrigger value="channels" className="text-xs sm:text-sm">Canales</TabsTrigger>
            <TabsTrigger value="venta-directa" className="text-xs sm:text-sm">Venta Directa</TabsTrigger>
          </TabsList>
        </div>

        <TabsContent value="orders" className="space-y-6">
          <Suspense fallback={<ReportSkeleton />}>
            <OrdersReport startDate={fromDate} endDate={toDate} />
          </Suspense>
        </TabsContent>

        <TabsContent value="delivery" className="space-y-6">
          <Suspense fallback={<ReportSkeleton />}>
            <DeliveryReport startDate={fromDate} endDate={toDate} />
          </Suspense>
        </TabsContent>

        <TabsContent value="drivers" className="space-y-6">
          <Suspense fallback={<ReportSkeleton />}>
            <DriverStats />
          </Suspense>
        </TabsContent>

        <TabsContent value="performance" className="space-y-6">
          <Suspense fallback={<ReportSkeleton />}>
            <PerformanceReport startDate={fromDate} endDate={toDate} />
          </Suspense>
        </TabsContent>

        <TabsContent value="financial" className="space-y-6">
          <Suspense fallback={<ReportSkeleton />}>
            <FinancialReport startDate={fromDate} endDate={toDate} />
          </Suspense>
        </TabsContent>

        <TabsContent value="expenses" className="space-y-6">
          <Suspense fallback={<ReportSkeleton />}>
            <ExpensesReport startDate={fromDate} endDate={toDate} />
          </Suspense>
        </TabsContent>

        <TabsContent value="channels" className="space-y-6">
          <Suspense fallback={<ReportSkeleton />}>
            <ChannelsReport startDate={fromDate} endDate={toDate} />
          </Suspense>
        </TabsContent>

        <TabsContent value="venta-directa" className="space-y-6">
          <Suspense fallback={<ReportSkeleton />}>
            <VentaDirectaReport startDate={fromDate} endDate={toDate} sellerId={params.seller} />
          </Suspense>
        </TabsContent>
      </Tabs>
    </div>
  )
}

function ReportSkeleton() {
  return (
    <div className="grid gap-6">
      <div className="grid gap-4 md:grid-cols-4">
        {[1, 2, 3, 4].map((i) => (
          <Card key={i}>
            <CardHeader className="pb-2">
              <Skeleton className="h-4 w-24" />
            </CardHeader>
            <CardContent>
              <Skeleton className="h-8 w-16 mb-2" />
              <Skeleton className="h-3 w-32" />
            </CardContent>
          </Card>
        ))}
      </div>
      <Card>
        <CardHeader>
          <Skeleton className="h-6 w-48" />
        </CardHeader>
        <CardContent>
          <Skeleton className="h-64 w-full" />
        </CardContent>
      </Card>
    </div>
  )
}
