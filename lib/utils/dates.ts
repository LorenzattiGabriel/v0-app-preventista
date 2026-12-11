// Helpers de fecha y hora en horario de Argentina (UTC-3, sin horario de
// verano), independientes de en qué huso horario corra el runtime.
//
// Why: new Date().toISOString() formatea en UTC, lo que en Argentina (UTC-3)
// después de las 21hs ya muestra el día siguiente y rompe filtros tipo
// "hoy" / "mañana".
//
// ⚠️ getDate()/getMonth()/getHours() (sin "UTC") NO alcanzan para arreglar
// esto: devuelven la fecha/hora en el huso horario del RUNTIME, no en el de
// Argentina. En la máquina de desarrollo (configurada en America/Cordoba)
// coinciden por accidente, pero Vercel corre sus funciones en UTC por
// default — ahí getDate() a las 21:30 hora Argentina ya da el día
// siguiente, y toLocaleTimeString() sin `timeZone` muestra la hora en UTC
// (una venta de las 9am aparecía como las 12). Por eso todo acá pasa por
// Intl.DateTimeFormat con `timeZone: ARG_TIME_ZONE` explícito.

export const ARG_TIME_ZONE = "America/Argentina/Cordoba"
// Argentina no tiene horario de verano: el offset es siempre -03:00. Usarlo
// explícito en los strings ISO que arman rangos de fecha para filtrar
// queries es lo único que da el mismo resultado sin importar en qué huso
// corra el runtime (a diferencia de parsear "YYYY-MM-DDTHH:mm:ss" sin
// offset, que cada motor interpreta según su propio huso ambiental).
export const ARG_UTC_OFFSET = "-03:00"

const pad = (n: number) => String(n).padStart(2, "0")

/** Partes de fecha de un Date, ya resueltas en horario de Argentina. */
const argDateParts = (date: Date): { year: number; month: number; day: number } => {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: ARG_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date)
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value)
  return { year: get("year"), month: get("month"), day: get("day") }
}

const formatLocal = (d: Date): string => {
  const { year, month, day } = argDateParts(d)
  return `${year}-${pad(month)}-${pad(day)}`
}

export const getLocalDateString = (date: Date = new Date()): string => formatLocal(date)

export const getLocalTomorrowDateString = (): string => {
  const d = new Date()
  d.setDate(d.getDate() + 1)
  return formatLocal(d)
}

// Formatea cualquier Date como YYYY-MM-DD en horario de Argentina.
// Alias semántico de getLocalDateString para cuando se pasa un Date arbitrario
// (no "hoy"), p.ej. startOfMonth, endDate de un rango, etc.
export const formatDateLocal = (date: Date): string => formatLocal(date)

/** Hora:minuto de un Date en horario de Argentina, para mostrar en pantalla. */
export const formatTimeLocal = (date: Date | string): string => {
  const d = typeof date === "string" ? new Date(date) : date
  return d.toLocaleTimeString("es-AR", {
    timeZone: ARG_TIME_ZONE,
    hour: "2-digit",
    minute: "2-digit",
  })
}

/** Fecha corta (dd/mm/aaaa) de un Date en horario de Argentina, para mostrar en pantalla. */
export const formatDateDisplay = (
  date: Date | string,
  options?: Intl.DateTimeFormatOptions,
): string => {
  const d = typeof date === "string" ? new Date(date) : date
  return d.toLocaleDateString("es-AR", { timeZone: ARG_TIME_ZONE, ...options })
}

/** Fecha y hora combinadas de un Date en horario de Argentina, para mostrar en pantalla. */
export const formatDateTimeLocal = (
  date: Date | string,
  options?: Intl.DateTimeFormatOptions,
): string => {
  const d = typeof date === "string" ? new Date(date) : date
  return d.toLocaleString("es-AR", { timeZone: ARG_TIME_ZONE, ...options })
}

/**
 * Rango [00:00:00.000, 23:59:59.999] de un día (YYYY-MM-DD) EN HORARIO DE
 * ARGENTINA, como instantes UTC reales — para usar en .gte()/.lte() contra
 * columnas timestamptz (created_at, delivered_at, etc).
 *
 * ⚠️ `new Date(\`${dateString}T00:00:00\`)` (sin offset) NO sirve para esto:
 * se interpreta en el huso del runtime, que en Vercel es UTC. Una venta de
 * las 21:04 ART de "ayer" cae a las 00:04 UTC de "hoy", y ese rango mal
 * calculado la contaba como una venta de HOY en vez de ayer. Acá se fuerza
 * el offset -03:00 explícito en el string, así da igual en cualquier huso.
 */
export const getArgDayRange = (dateString: string): { from: Date; to: Date } => ({
  from: new Date(`${dateString}T00:00:00.000${ARG_UTC_OFFSET}`),
  to: new Date(`${dateString}T23:59:59.999${ARG_UTC_OFFSET}`),
})
