import { NextResponse } from "next/server"
import { createClient } from "@/lib/supabase/server"

/**
 * Corrige order_payments cuando un pedido quedó entregado y cobrado
 * (orders.amount_paid) pero el cobro nunca se reflejó en order_payments
 * (total_paid/balance_due desactualizados) — ver findUnsyncedDeliveryPayments
 * en accountMovementsService. No toca cuenta corriente: solo alinea el
 * estado de pago del pedido con lo que efectivamente se cobró en la entrega.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id: orderId } = await params
    const supabase = await createClient()

    const {
      data: { user },
    } = await supabase.auth.getUser()
    if (!user) {
      return NextResponse.json({ error: "No autorizado" }, { status: 401 })
    }

    const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).single()
    if (!profile || profile.role !== "administrativo") {
      return NextResponse.json({ error: "Sin permisos" }, { status: 403 })
    }

    const { data: order, error: orderError } = await supabase
      .from("orders")
      .select("id, order_number, total, amount_paid, was_collected_on_delivery, status")
      .eq("id", orderId)
      .single()

    if (orderError || !order) {
      return NextResponse.json({ error: "Pedido no encontrado" }, { status: 404 })
    }
    if (!order.was_collected_on_delivery || Number(order.amount_paid) <= 0) {
      return NextResponse.json(
        { error: "Este pedido no registra cobro en la entrega, no hay nada para sincronizar" },
        { status: 400 },
      )
    }

    const amountPaid = Number(order.amount_paid) || 0
    const total = Number(order.total) || 0
    const balanceDue = Math.max(0, total - amountPaid)
    const paymentStatus = balanceDue > 0.01 ? "PAGO_PARCIAL" : "PAGADO"

    const { error: updateError } = await supabase
      .from("order_payments")
      .update({
        total_paid: amountPaid,
        balance_due: balanceDue,
        payment_status: paymentStatus,
        updated_at: new Date().toISOString(),
      })
      .eq("order_id", orderId)

    if (updateError) {
      console.error("[sync-payment] update error:", updateError)
      return NextResponse.json({ error: "Error al actualizar order_payments" }, { status: 500 })
    }

    await supabase.from("order_history").insert({
      order_id: orderId,
      previous_status: order.status,
      new_status: order.status,
      changed_by: user.id,
      change_reason: `Admin sincronizó order_payments con lo cobrado en la entrega ($${amountPaid.toFixed(2)})`,
    })

    return NextResponse.json({ success: true, totalPaid: amountPaid, balanceDue, paymentStatus })
  } catch (error) {
    console.error("[sync-payment] internal error:", error)
    return NextResponse.json({ error: "Error interno" }, { status: 500 })
  }
}
