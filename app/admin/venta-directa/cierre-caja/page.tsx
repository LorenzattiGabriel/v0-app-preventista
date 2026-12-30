import { redirect } from "next/navigation"
import { createClient } from "@/lib/supabase/server"
import { createDirectSalesService } from "@/lib/services/directSalesService"
import { createCreditNotesService } from "@/lib/services/creditNotesService"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import Link from "next/link"
import { ArrowLeft, ChevronLeft, ChevronRight, Wallet, Store, FileMinus } from "lucide-react"
import { getLocalDateString, formatTimeLocal, getArgDayRange } from "@/lib/utils/dates"
import { CierreCajaPrintButton } from "@/components/admin/cierre-caja-print-button"
import { QuickCollectDebtDialog } from "@/components/admin/quick-collect-debt-dialog"
import { Badge } from "@/components/ui/badge"

export const dynamic = "force-dynamic"
export const revalidate = 0

function shiftDate(date: string, delta: number): string {
  const d = new Date(`${date}T00:00:00`)
  d.setDate(d.getDate() + delta)
  return getLocalDateString(d)
}

function dateLabel(date: string): string {
  const d = new Date(`${date}T00:00:00`)
  return d.toLocaleDateString("es-AR", { weekday: "long", day: "numeric", month: "long", year: "numeric" })
}

const fmtMoney = (n: number) =>
  `$${n.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

export default async function CierreCajaVentaDirectaPage({
  searchParams,
}: {
  searchParams: Promise<{ date?: string }>
}) {
  const params = await searchParams
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect("/auth/login")

  const { data: profile } = await supabase.from("profiles").select("*").eq("id", user.id).single()
  if (!profile || profile.role !== "administrativo") redirect("/auth/login")

  const date = params.date || getLocalDateString()
  const range = getArgDayRange(date)

  const service = createDirectSalesService(supabase)
  const creditNotesService = createCreditNotesService(supabase)
  const [kpis, sellerRanking, salesRaw, creditNotesToday] = await Promise.all([
    service.getKPIs({ channel: "venta_directa", range }),
    service.getSellerRanking(range),
    service.listSales({ from: range.from, to: range.to, limit: 500 }),
    // Notas de crédito EMITIDAS este día (no importa cuándo se vendió el
    // pedido original) — para que el cierre de caja del día en que se emite
    // la vea, sin tocar el total vendido del día en que se vendió.
    creditNotesService.listByDateRangeAndOrderType(range.from, range.to, "local"),
  ])

  // listSales no filtra CANCELADO (tiene sentido para el historial del
  // vendedor, donde querés ver tus cancelaciones) — pero acá es un cierre de
  // caja: si se deja una cancelada mezclada, el total de la tabla no
  // coincide con el de getKPIs (que sí la excluye) y puede mostrar plata que
  // nunca entró a la caja.
  const sales = salesRaw.filter((s) => s.status !== "CANCELADO")

  // Nombre del vendedor por venta: listSales no lo trae embebido (lo arma a
  // partir del rol venta_directa, no de un join), así que resolvemos los
  // nombres en un segundo paso con los profiles de quienes vendieron ese día.
  const sellerIds = Array.from(new Set(sales.map((s) => s.created_by).filter(Boolean))) as string[]
  const { data: sellerProfiles } = sellerIds.length
    ? await supabase.from("profiles").select("id, full_name").in("id", sellerIds)
    : { data: [] as { id: string; full_name: string }[] }
  const nameById = new Map((sellerProfiles || []).map((p) => [p.id, p.full_name]))

  // Deuda pendiente real por pedido (order_payments.balance_due), para poder
  // cobrar una venta "a cuenta corriente" directo desde esta pantalla cuando
  // en realidad el cliente ya pagó, sin salir a su cuenta corriente.
  const saleIds = sales.map((s) => s.id)
  const { data: paymentsRaw } = saleIds.length
    ? await supabase.from("order_payments").select("order_id, balance_due").in("order_id", saleIds)
    : { data: [] as { order_id: string; balance_due: number }[] }
  const balanceDueByOrder = new Map(
    (paymentsRaw || []).map((p) => [p.order_id, Number(p.balance_due) || 0]),
  )

  // Líneas de pago de una venta: si hubo split (payment_methods_json con 2+
  // métodos, ej. Efectivo + Transferencia) devuelve cada línea por separado;
  // si no, una sola línea con el método principal.
  const paymentLinesOf = (s: (typeof sales)[number]): { method: string; amount: number }[] =>
    Array.isArray(s.payment_methods_json) && s.payment_methods_json.length > 0
      ? s.payment_methods_json.map((l: any) => ({ method: l.method, amount: Number(l.amount) || 0 }))
      : s.payment_method
        ? [{ method: s.payment_method, amount: s.total }]
        : []

  // Monto de la venta que fue "a cuenta corriente" (puede ser todo o una parte,
  // si hubo pago mixto). Misma lógica que el desglose de KPIs.
  const accountPortion = (s: (typeof sales)[number]): number =>
    paymentLinesOf(s)
      .filter((l) => l.method === "Cuenta Corriente")
      .reduce((sum, l) => sum + l.amount, 0)

  const paymentBreakdown = [...kpis.paymentBreakdown].sort((a, b) => b.amount - a.amount)

  return (
    <div className="flex min-h-screen flex-col">
      <header className="border-b bg-background">
        <div className="container flex h-16 items-center justify-between px-4">
          <div className="flex items-center gap-2">
            <Wallet className="h-6 w-6" />
            <h1 className="text-xl font-semibold">Cierre de Caja — Venta Directa</h1>
          </div>
          <div className="flex items-center gap-4">
            <span className="text-sm text-muted-foreground">{profile.full_name}</span>
            <form action="/auth/logout" method="post">
              <Button variant="outline" size="sm">Cerrar Sesión</Button>
            </form>
          </div>
        </div>
      </header>

      <main className="flex-1 bg-muted/40 p-6">
        <div className="container mx-auto max-w-4xl space-y-6">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <Button variant="outline" asChild>
              <Link href="/admin/reports">
                <ArrowLeft className="mr-2 h-4 w-4" />
                Volver a Reportes
              </Link>
            </Button>
            <CierreCajaPrintButton
              date={date}
              dateLabel={dateLabel(date)}
              totals={{
                totalSales: kpis.totalSales,
                totalRevenue: kpis.totalRevenue,
                averageTicket: kpis.averageTicket,
                accountReceivable: kpis.accountReceivable,
              }}
              paymentBreakdown={paymentBreakdown}
              sellerRanking={sellerRanking}
              sales={sales.map((s) => ({
                orderNumber: s.order_number,
                createdAt: s.created_at,
                sellerName: s.created_by ? nameById.get(s.created_by) || "—" : "—",
                customerName: s.customer?.commercial_name || "Consumidor final",
                total: s.total,
                paymentMethod: s.payment_method || "—",
                paymentLines: paymentLinesOf(s),
              }))}
              creditNotesToday={creditNotesToday.map((n) => ({
                creditNoteNumber: n.creditNoteNumber,
                customerName: n.customerName,
                orderNumber: n.orderNumber,
                reason: n.reason,
                affectsAccount: n.affectsAccount,
                amount: n.amount,
              }))}
            />
          </div>

          <Card>
            <CardHeader>
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div>
                  <CardTitle className="capitalize">{dateLabel(date)}</CardTitle>
                  <CardDescription>
                    Total vendido en el mostrador y cómo se cobró, para cerrar la caja del día
                  </CardDescription>
                </div>
                <div className="flex items-center gap-1">
                  <Button variant="outline" size="icon" asChild>
                    <Link href={`/admin/venta-directa/cierre-caja?date=${shiftDate(date, -1)}`}>
                      <ChevronLeft className="h-4 w-4" />
                    </Link>
                  </Button>
                  <form className="flex">
                    <Input type="date" name="date" defaultValue={date} className="h-9 w-[150px]" />
                    <Button type="submit" variant="outline" size="sm" className="ml-1">Ir</Button>
                  </form>
                  <Button variant="outline" size="icon" asChild>
                    <Link href={`/admin/venta-directa/cierre-caja?date=${shiftDate(date, 1)}`}>
                      <ChevronRight className="h-4 w-4" />
                    </Link>
                  </Button>
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-6">
              {/* Totales del día */}
              <div className="grid gap-4 sm:grid-cols-3">
                <div className="p-4 border-2 border-green-300 dark:border-green-800 bg-green-50 dark:bg-green-950/30 rounded-lg">
                  <p className="text-xs text-muted-foreground">Total vendido</p>
                  <p className="text-2xl font-bold text-green-700 dark:text-green-400">
                    {fmtMoney(kpis.totalRevenue)}
                  </p>
                </div>
                <div className="p-4 border rounded-lg">
                  <p className="text-xs text-muted-foreground">Ventas</p>
                  <p className="text-2xl font-bold">{kpis.totalSales}</p>
                  <p className="text-xs text-muted-foreground">ticket prom. {fmtMoney(kpis.averageTicket)}</p>
                </div>
                <div className="p-4 border rounded-lg">
                  <p className="text-xs text-muted-foreground">A cuenta corriente</p>
                  <p className="text-2xl font-bold">{fmtMoney(kpis.accountReceivable)}</p>
                  <p className="text-xs text-muted-foreground">no es plata en caja</p>
                </div>
              </div>

              {/* Desglose por método de pago */}
              <div>
                <p className="text-sm font-medium mb-3">Desglose por método de pago</p>
                {paymentBreakdown.length > 0 ? (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                    {paymentBreakdown.map((p) => (
                      <div key={p.method} className="p-3 border rounded-lg">
                        <p className="text-xs text-muted-foreground">{p.method}</p>
                        <p className="text-lg font-bold">{fmtMoney(p.amount)}</p>
                        <p className="text-xs text-muted-foreground">
                          {p.count} {p.count === 1 ? "pago" : "pagos"}
                        </p>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-sm text-muted-foreground">Sin ventas este día</p>
                )}
              </div>

              {/* Por vendedor */}
              {sellerRanking.length > 1 && (
                <div>
                  <p className="text-sm font-medium mb-3 flex items-center gap-2">
                    <Store className="h-4 w-4" />
                    Por vendedor
                  </p>
                  <div className="space-y-2">
                    {sellerRanking.map((s) => (
                      <div key={s.sellerId} className="flex items-center justify-between p-3 border rounded-lg">
                        <span className="font-medium">{s.sellerName}</span>
                        <div className="text-right">
                          <p className="font-semibold">{fmtMoney(s.revenue)}</p>
                          <p className="text-xs text-muted-foreground">
                            {s.sales} {s.sales === 1 ? "venta" : "ventas"}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          {creditNotesToday.length > 0 && (
            <Card className="border-orange-200 dark:border-orange-900">
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <FileMinus className="h-5 w-5 text-orange-600" />
                  Notas de crédito del día
                </CardTitle>
                <CardDescription>
                  Emitidas hoy sobre ventas directas (de cualquier día) · total{" "}
                  {fmtMoney(creditNotesToday.reduce((sum, n) => sum + n.amount, 0))}
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="space-y-2">
                  {creditNotesToday.map((n) => (
                    <div key={n.id} className="flex items-center justify-between gap-3 p-3 rounded-lg border bg-orange-50/50 dark:bg-orange-950/10">
                      <div className="min-w-0">
                        <p className="font-medium">
                          {n.creditNoteNumber} · {n.customerName}
                        </p>
                        <p className="text-xs text-muted-foreground truncate">
                          Pedido {n.orderNumber} · {n.reason}
                          {n.affectsAccount ? " · afecta cuenta corriente" : " · no afecta cuenta corriente"}
                        </p>
                      </div>
                      <span className="font-bold text-orange-700 dark:text-orange-400 shrink-0">
                        {fmtMoney(n.amount)}
                      </span>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader>
              <CardTitle>Ventas del día</CardTitle>
              <CardDescription>{sales.length} {sales.length === 1 ? "venta" : "ventas"}</CardDescription>
            </CardHeader>
            <CardContent>
              {sales.length > 0 ? (
                <div className="rounded-md border overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Hora</TableHead>
                        <TableHead>Pedido</TableHead>
                        <TableHead>Cliente</TableHead>
                        <TableHead>Vendedor</TableHead>
                        <TableHead>Método</TableHead>
                        <TableHead className="text-right">Total</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {sales.map((s) => (
                        <TableRow key={s.id}>
                          <TableCell className="text-muted-foreground">
                            {formatTimeLocal(s.created_at)}
                          </TableCell>
                          <TableCell>
                            <Link href={`/admin/orders/${s.id}`} className="text-blue-600 hover:underline">
                              {s.order_number}
                            </Link>
                          </TableCell>
                          <TableCell>{s.customer?.commercial_name || "Consumidor final"}</TableCell>
                          <TableCell>{s.created_by ? nameById.get(s.created_by) || "—" : "—"}</TableCell>
                          <TableCell>
                            <div className="flex flex-col gap-1">
                              {(() => {
                                const lines = paymentLinesOf(s)
                                return lines.length > 1 ? (
                                  <div className="flex flex-col">
                                    {lines.map((l, i) => (
                                      <span key={i} className="text-xs">
                                        {l.method} <span className="text-muted-foreground">{fmtMoney(l.amount)}</span>
                                      </span>
                                    ))}
                                  </div>
                                ) : (
                                  <span>{lines[0]?.method || "—"}</span>
                                )
                              })()}
                              {accountPortion(s) > 0.005 && s.customer?.id && (
                                (balanceDueByOrder.get(s.id) ?? 0) > 0.005 ? (
                                  <QuickCollectDebtDialog
                                    orderId={s.id}
                                    orderNumber={s.order_number}
                                    customerId={s.customer.id}
                                    customerName={s.customer?.commercial_name || "Consumidor final"}
                                    balanceDue={balanceDueByOrder.get(s.id) ?? accountPortion(s)}
                                  />
                                ) : (
                                  <Badge variant="outline" className="w-fit text-[10px] text-green-600 border-green-300 dark:text-green-400 dark:border-green-800">
                                    Cobrado
                                  </Badge>
                                )
                              )}
                            </div>
                          </TableCell>
                          <TableCell className="text-right font-medium">{fmtMoney(s.total)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              ) : (
                <p className="text-center text-muted-foreground py-8">No hay ventas registradas este día</p>
              )}
            </CardContent>
          </Card>
        </div>
      </main>
    </div>
  )
}
