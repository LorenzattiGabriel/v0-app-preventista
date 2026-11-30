import { createServerClient } from "@supabase/ssr"
import { NextResponse, type NextRequest } from "next/server"

export async function updateSession(request: NextRequest) {
  let supabaseResponse = NextResponse.next({
    request,
  })

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value))
          supabaseResponse = NextResponse.next({
            request,
          })
          cookiesToSet.forEach(({ name, value, options }) => supabaseResponse.cookies.set(name, value, options))
        },
      },
    },
  )

  const {
    data: { user },
  } = await supabase.auth.getUser()

  // If user is authenticated and on login page, redirect to dashboard
  if (user && (request.nextUrl.pathname === "/auth/login" || request.nextUrl.pathname === "/cliente/login")) {
    // Get user profile to determine role
    const { data: profile } = await supabase
      .from("profiles")
      .select("role")
      .eq("id", user.id)
      .single()

    const roleRoutes: Record<string, string> = {
      preventista: "/preventista/dashboard",
      encargado_armado: "/armado/dashboard",
      supervisor_armado: "/supervisor-armado/dashboard",
      repartidor: "/repartidor/dashboard",
      cliente: "/cliente/dashboard",
      administrativo: "/admin/dashboard",
      venta_directa: "/venta-directa/dashboard",
    }

    const url = request.nextUrl.clone()
    url.pathname = profile?.role ? roleRoutes[profile.role] : "/"
    return NextResponse.redirect(url)
  }

  // Allow access to auth routes and API routes.
  // /cliente/login es el login propio del portal de clientes (código de
  // cuenta + código de acceso, no email/contraseña) — tiene que ser
  // accesible sin sesión igual que /auth/login.
  if (
    request.nextUrl.pathname.startsWith("/auth") ||
    request.nextUrl.pathname.startsWith("/api") ||
    request.nextUrl.pathname === "/cliente/login" ||
    request.nextUrl.pathname === "/"
  ) {
    return supabaseResponse
  }

  // Redirect to login if not authenticated
  if (!user) {
    const url = request.nextUrl.clone()
    url.pathname = "/auth/login"
    return NextResponse.redirect(url)
  }

  return supabaseResponse
}
