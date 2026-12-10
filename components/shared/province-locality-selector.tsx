"use client"

import { useState, useEffect } from "react"
import { Label } from "@/components/ui/label"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command"
import { Check, ChevronsUpDown, Loader2, AlertTriangle, PenLine, List } from "lucide-react"
import { cn } from "@/lib/utils"

interface Provincia {
  id: string
  nombre: string
}

interface Localidad {
  id: string
  nombre: string
  centroide: { lat: number; lon: number }
}

const GEOREF_BASE = "https://apis.datos.gob.ar/georef/api"

let cachedProvincias: Provincia[] | null = null
const localidadesCache = new Map<string, Localidad[]>()

function normalizeText(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .trim()
}

function matchProvincia(provinceName: string, provincias: Provincia[]): Provincia | undefined {
  if (!provinceName) return undefined
  const norm = normalizeText(provinceName)
  return provincias.find((p) => {
    const pn = normalizeText(p.nombre)
    return pn === norm || norm.includes(pn) || pn.includes(norm)
  })
}

export interface ProvinceLocalitySelectorProps {
  province: string
  locality: string
  postalCode: string
  onProvinceChange: (province: string) => void
  onLocalityChange: (locality: string) => void
  onPostalCodeChange: (postalCode: string) => void
  isGoogleMapsLoaded?: boolean
  provinceError?: string
  localityError?: string
}

export function ProvinceLocalitySelector({
  province,
  locality,
  postalCode,
  onProvinceChange,
  onLocalityChange,
  onPostalCodeChange,
  isGoogleMapsLoaded,
  provinceError,
  localityError,
}: ProvinceLocalitySelectorProps) {
  const [provincias, setProvincias] = useState<Provincia[]>(cachedProvincias ?? [])
  const [localidades, setLocalidades] = useState<Localidad[]>([])
  const [isLoadingProvincias, setIsLoadingProvincias] = useState(!cachedProvincias)
  const [isLoadingLocalidades, setIsLoadingLocalidades] = useState(false)
  const [selectedProvinciaId, setSelectedProvinciaId] = useState<string>("")
  const [localidadOpen, setLocalidadOpen] = useState(false)
  const [isFetchingPostal, setIsFetchingPostal] = useState(false)
  // 🆕 El listado de provincias/localidades sale de una API pública del
  // gobierno (georef), llamada directo desde el navegador de quien edita, sin
  // reintento. Si se cae, está lenta, o el texto de provincia guardado no
  // matchea ninguna oficial, antes el combo de Localidad quedaba deshabilitado
  // sin ningún aviso — modo manual evita ese callejón sin salida.
  const [provinciasError, setProvinciasError] = useState(false)
  const [localidadesError, setLocalidadesError] = useState(false)
  const [manualMode, setManualMode] = useState(false)
  const [manualModeAuto, setManualModeAuto] = useState(false)

  const fetchProvincias = () => {
    if (cachedProvincias) {
      setProvincias(cachedProvincias)
      setIsLoadingProvincias(false)
      setProvinciasError(false)
      return
    }
    setIsLoadingProvincias(true)
    setProvinciasError(false)
    fetch(`${GEOREF_BASE}/provincias?max=30&campos=id,nombre`)
      .then((r) => r.json())
      .then((data) => {
        const sorted = [...(data.provincias as Provincia[])].sort((a, b) =>
          a.nombre.localeCompare(b.nombre, "es")
        )
        cachedProvincias = sorted
        setProvincias(sorted)
      })
      .catch((err) => {
        console.error(err)
        setProvinciasError(true)
      })
      .finally(() => setIsLoadingProvincias(false))
  }

  useEffect(() => {
    fetchProvincias()
  }, [])

  // Sync when province is set externally (e.g. Google Places autocomplete)
  useEffect(() => {
    if (!province || !provincias.length) return
    const match = matchProvincia(province, provincias)
    if (match && match.id !== selectedProvinciaId) {
      setSelectedProvinciaId(match.id)
      loadLocalidades(match.id)
    }
  }, [province, provincias])

  // Si terminó de cargar y no hay forma de ubicar la provincia guardada (API
  // caída, o el texto no matchea ninguna oficial), pasar a modo manual
  // automáticamente para no dejar el formulario trabado sin explicación.
  useEffect(() => {
    if (manualMode || isLoadingProvincias) return
    const noMatch = !!province && provincias.length > 0 && !selectedProvinciaId
    if (provinciasError || noMatch) {
      setManualMode(true)
      setManualModeAuto(true)
    }
  }, [provinciasError, isLoadingProvincias, province, provincias, selectedProvinciaId, manualMode])

  const loadLocalidades = (provinciaId: string) => {
    setLocalidadesError(false)
    if (localidadesCache.has(provinciaId)) {
      setLocalidades(localidadesCache.get(provinciaId)!)
      return
    }
    setIsLoadingLocalidades(true)
    // Fetch centroide so we can reverse-geocode for the postal code
    fetch(
      `${GEOREF_BASE}/localidades?provincia=${provinciaId}&max=1000&campos=id,nombre,centroide.lat,centroide.lon&orden=nombre`
    )
      .then((r) => r.json())
      .then((data) => {
        const sorted = [...(data.localidades as Localidad[])].sort((a, b) =>
          a.nombre.localeCompare(b.nombre, "es")
        )
        localidadesCache.set(provinciaId, sorted)
        setLocalidades(sorted)
      })
      .catch((err) => {
        console.error(err)
        setLocalidadesError(true)
        setManualMode(true)
        setManualModeAuto(true)
      })
      .finally(() => setIsLoadingLocalidades(false))
  }

  const handleProvinciaChange = (provinciaId: string) => {
    setSelectedProvinciaId(provinciaId)
    const prov = provincias.find((p) => p.id === provinciaId)
    if (prov) {
      onProvinceChange(prov.nombre)
      onLocalityChange("")
      onPostalCodeChange("")
      loadLocalidades(provinciaId)
    }
  }

  const handleLocalidadSelect = (localidadNombre: string) => {
    onLocalityChange(localidadNombre)
    setLocalidadOpen(false)

    if (!isGoogleMapsLoaded || !window.google) return

    // Find the selected localidad to get its centroid coordinates
    const localidad = localidades.find((l) => l.nombre === localidadNombre)
    if (!localidad?.centroide) return

    // Reverse geocode using the centroid — returns postal_code reliably
    setIsFetchingPostal(true)
    const geocoder = new google.maps.Geocoder()
    geocoder.geocode(
      { location: { lat: localidad.centroide.lat, lng: localidad.centroide.lon } },
      (results, status) => {
        setIsFetchingPostal(false)
        if (status === "OK" && results) {
          // Search all results for a postal_code component (most specific first)
          for (const result of results) {
            const postalComponent = result.address_components.find((c) =>
              c.types.includes("postal_code")
            )
            if (postalComponent) {
              onPostalCodeChange(postalComponent.long_name)
              return
            }
          }
        }
      }
    )
  }

  const exitManualMode = () => {
    setManualMode(false)
    setManualModeAuto(false)
    if (provinciasError) fetchProvincias()
  }

  return (
    <div className="space-y-4">
      {manualModeAuto && (
        <div className="flex items-start gap-2 p-3 rounded-md border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 text-sm">
          <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
          <div className="flex-1">
            <p className="text-amber-800 dark:text-amber-300">
              {provinciasError || localidadesError
                ? "No se pudo cargar el listado oficial de provincias/localidades. Podés escribirlas a mano mientras tanto."
                : "La provincia guardada no coincide con ninguna del listado oficial. Podés escribirla a mano."}
            </p>
            {(provinciasError || localidadesError) && (
              <Button
                type="button"
                variant="link"
                size="sm"
                className="h-auto p-0 text-amber-800 dark:text-amber-300 underline"
                onClick={exitManualMode}
              >
                Reintentar carga del listado
              </Button>
            )}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {/* Provincia */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <Label htmlFor="province-select">
              Provincia <span className="text-destructive">*</span>
            </Label>
            <Button
              type="button"
              variant="link"
              size="sm"
              className="h-auto p-0 text-xs text-muted-foreground"
              onClick={() => (manualMode ? exitManualMode() : setManualMode(true))}
            >
              {manualMode ? (
                <span className="flex items-center gap-1"><List className="h-3 w-3" /> Usar listado oficial</span>
              ) : (
                <span className="flex items-center gap-1"><PenLine className="h-3 w-3" /> Escribir a mano</span>
              )}
            </Button>
          </div>
          {manualMode ? (
            <Input
              id="province-select"
              value={province}
              onChange={(e) => onProvinceChange(e.target.value)}
              placeholder="Ej: Córdoba"
              className={provinceError ? "border-destructive focus-visible:ring-destructive" : ""}
            />
          ) : isLoadingProvincias ? (
            <div className="flex items-center gap-2 h-10 px-3 border rounded-md bg-background">
              <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
              <span className="text-sm text-muted-foreground">Cargando provincias...</span>
            </div>
          ) : (
            <Select value={selectedProvinciaId} onValueChange={handleProvinciaChange}>
              <SelectTrigger id="province-select" className={provinceError ? "border-destructive" : ""}>
                <SelectValue placeholder="Seleccionar provincia" />
              </SelectTrigger>
              <SelectContent>
                {provincias.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.nombre}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          {provinceError && <p className="text-xs text-destructive">{provinceError}</p>}
        </div>

        {/* Localidad */}
        <div className="space-y-2">
          <Label>
            Localidad <span className="text-destructive">*</span>
          </Label>
          {manualMode ? (
            <Input
              value={locality}
              onChange={(e) => onLocalityChange(e.target.value)}
              placeholder="Ej: Río Segundo"
              className={localityError ? "border-destructive focus-visible:ring-destructive" : ""}
            />
          ) : (
            <Popover open={localidadOpen} onOpenChange={setLocalidadOpen}>
              <PopoverTrigger asChild>
                <Button
                  variant="outline"
                  role="combobox"
                  aria-expanded={localidadOpen}
                  disabled={!selectedProvinciaId || isLoadingLocalidades}
                  className={`w-full justify-between font-normal h-10 ${localityError ? "border-destructive" : ""}`}
                >
                  {isLoadingLocalidades ? (
                    <span className="flex items-center gap-2 text-muted-foreground">
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Cargando localidades...
                    </span>
                  ) : locality ? (
                    <span className="truncate">{locality}</span>
                  ) : (
                    <span className="text-muted-foreground">
                      {selectedProvinciaId ? "Seleccionar localidad" : "Primero elegí una provincia"}
                    </span>
                  )}
                  <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-[280px] p-0" align="start">
                <Command>
                  <CommandInput placeholder="Buscar localidad..." />
                  <CommandList>
                    <CommandEmpty>No se encontró la localidad.</CommandEmpty>
                    <CommandGroup>
                      {localidades.map((loc) => (
                        <CommandItem
                          key={loc.id}
                          value={loc.nombre}
                          onSelect={handleLocalidadSelect}
                        >
                          <Check
                            className={cn(
                              "mr-2 h-4 w-4",
                              locality === loc.nombre ? "opacity-100" : "opacity-0"
                            )}
                          />
                          {loc.nombre}
                        </CommandItem>
                      ))}
                    </CommandGroup>
                  </CommandList>
                </Command>
              </PopoverContent>
            </Popover>
          )}
          {localityError && <p className="text-xs text-destructive">{localityError}</p>}
        </div>
      </div>

      {/* Código Postal */}
      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-2">
          <Label htmlFor="postalCode" className="flex items-center gap-2">
            Código Postal
            {isFetchingPostal && <Loader2 className="h-3 w-3 animate-spin text-muted-foreground" />}
          </Label>
          <Input
            id="postalCode"
            value={postalCode}
            onChange={(e) => onPostalCodeChange(e.target.value)}
            placeholder={isFetchingPostal ? "Buscando CP..." : "Se completa automáticamente"}
            className={isFetchingPostal ? "animate-pulse" : ""}
          />
          <p className="text-xs text-muted-foreground">
            Se completa al seleccionar la localidad. Podés editarlo si hace falta.
          </p>
        </div>
      </div>
    </div>
  )
}
