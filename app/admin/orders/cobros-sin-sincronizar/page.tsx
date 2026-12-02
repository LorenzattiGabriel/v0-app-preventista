import { redirect } from "next/navigation"
import { createClient } from "@/lib/supabase/server"
import { createAccountMovementsService } from "@/lib/services/accountMovementsService"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import Link from "next/link"
import { ArrowLeft, AlertTriangle } from "lucide-react"
import { SyncPaymentButton } from "@/components/admin/sync-payment-button"

export const dynamic = "force-dynamic"
export const revalidate = 0

const fmtMoney = (n: number) =>
  `$${n.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

export default async function CobrosSinSincronizarPage() {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) redirect("/auth/login")

  const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).single()
  if (!profile || profile.role !== "administrativo") redirect("/auth/login")

  const service = createAccountMovementsService(supabase)
  const unsynced = await service.findUnsyncedDeliveryPayments(60)

  return (
    <div className="container mx-auto p-4 md:p-6 space-y-6">
      <div className="flex items-center gap-4">
        <Button variant="ghost" size="icon" asChild>
          <Link href="/admin/dashboard">
            <ArrowLeft className="h-5 w-5" />
          </Link>
        </Button>
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <AlertTriangle className="h-6 w-6 text-amber-600" />
            Cobros sin sincronizar
          </h1>
          <p className="text-muted-foreground text-sm">
            Pedidos entregados y cobrados cuyo pago nunca quedó reflejado en el estado de pago del pedido —
            suele pasar por un corte de conexión del repartidor justo al confirmar la entrega. Últimos 60 días.
          </p>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{unsynced.length} pedido(s) con cobro pendiente de sincronizar</CardTitle>
          <CardDescription>
            El pedido en sí figura cobrado (así lo vio el repartidor), pero el registro de pago (order_payments)
            todavía muestra una deuda que, en los hechos, ya se cobró. &quot;Corregir&quot; solo ajusta ese
            registro para que coincida con lo cobrado en la entrega — no toca la cuenta corriente del cliente.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {unsynced.length === 0 ? (
            <p className="text-center text-muted-foreground py-8">
              No hay pedidos con cobros sin sincronizar en los últimos 60 días. 🎉
            </p>
          ) : (
            <div className="space-y-2">
              {unsynced.map((u) => (
                <div
                  key={u.orderId}
                  className="flex items-center justify-between gap-3 p-3 rounded-lg border bg-amber-50/50 dark:bg-amber-950/10"
                >
                  <div className="min-w-0">
                    <p className="font-medium">
                      <Link href={`/admin/orders/${u.orderId}`} className="text-blue-600 hover:underline">
                        {u.orderNumber}
                      </Link>{" "}
                      · {u.customerName}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Cobrado en la entrega: {fmtMoney(u.amountPaid)} · Registrado en order_payments:{" "}
                      {fmtMoney(u.totalPaid)}
                      {u.deliveredAt && ` · entregado ${new Date(u.deliveredAt).toLocaleDateString("es-AR")}`}
                    </p>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <span className="font-bold text-amber-700 dark:text-amber-400">
                      {fmtMoney(u.missingAmount)}
                    </span>
                    <SyncPaymentButton orderId={u.orderId} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
