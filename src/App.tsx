import { useEffect, useMemo, useRef, useState } from 'react'
import {
  LngLatBounds,
  Map as MapLibreMap,
  Marker,
  setWorkerUrl,
  type GeoJSONSource,
  type MapLayerMouseEvent,
} from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'
import 'maplibre-gl/dist/maplibre-gl.css'
import {
  FIELD_STATUS,
  GEOLOGY,
  GEOLOGY_LEGEND,
  SEDE,
  downloadText,
  formatCoord,
  formatDistance,
  geologyClass,
  googleMapsUrl,
  googleNavigateUrl,
  matchesFilter,
  metersBetween,
  wellColor,
  wellTitle,
} from './geo'
import { loadMarks, saveMarks } from './storage'
import type {
  FieldMark,
  FieldStatus,
  GeologyClass,
  GeologyHit,
  GpsFix,
  WellCollection,
  WellFeature,
  WellFilter,
  WellProps,
} from './types'

setWorkerUrl(workerUrl)

const FILTERS: { id: WellFilter; label: string }[] = [
  { id: 'bombeando', label: 'Bombeando' },
  { id: 'agua', label: 'Com água no cadastro' },
  { id: 'seco', label: 'Secos' },
  { id: 'todos', label: 'Todos' },
  { id: 'campo', label: 'Minhas marcas' },
]

type Pin = { lat: number; lng: number }

type Sheet =
  | { kind: 'well'; well: WellFeature }
  | { kind: 'pin'; pin: Pin }
  | { kind: 'geo'; hit: GeologyHit }
  | { kind: 'mark'; mark: FieldMark }
  | { kind: 'form'; pin: Pin; well: WellFeature | null }
  | { kind: 'list' }
  | null

function emptyForm(pin: Pin, well: WellFeature | null, gps: GpsFix | null): Omit<FieldMark, 'id' | 'createdAt'> {
  return {
    lat: pin.lat,
    lng: pin.lng,
    accuracy: gps && metersBetween(gps.lat, gps.lng, pin.lat, pin.lng) < 25 ? gps.accuracy : null,
    name: well ? wellTitle(well.properties) : '',
    status: 'agua',
    notes: '',
    siagasId: well?.properties.idt_ponto ?? null,
  }
}

export default function App() {
  const mapNode = useRef<HTMLDivElement>(null)
  const mapRef = useRef<MapLibreMap | null>(null)
  const gpsMarker = useRef<Marker | null>(null)
  const pinMarker = useRef<Marker | null>(null)
  const watchId = useRef<number | null>(null)

  const [wells, setWells] = useState<WellFeature[]>([])
  const [marks, setMarks] = useState<FieldMark[]>(() => loadMarks())
  const [filter, setFilter] = useState<WellFilter>('bombeando')
  const [query, setQuery] = useState('')
  const [gps, setGps] = useState<GpsFix | null>(null)
  const [gpsError, setGpsError] = useState('')
  const [follow, setFollow] = useState(false)
  const [geologyOn, setGeologyOn] = useState(true)
  const [sheet, setSheet] = useState<Sheet>(null)
  const [status, setStatus] = useState('Carregando poços…')
  const [form, setForm] = useState<Omit<FieldMark, 'id' | 'createdAt'> | null>(null)
  const [copied, setCopied] = useState(false)
  const [mapReady, setMapReady] = useState(false)
  const wellsRef = useRef<WellFeature[]>([])
  const marksRef = useRef<FieldMark[]>([])
  wellsRef.current = wells
  marksRef.current = marks

  const visibleWells = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return wells.filter((well) => {
      if (filter !== 'campo' && !matchesFilter(well.properties.tipo_situacao, filter)) return false
      if (filter === 'campo') return false
      if (!needle) return true
      const hay = `${wellTitle(well.properties)} ${well.properties.nome_ponto || ''} ${well.properties.idt_ponto}`.toLowerCase()
      return hay.includes(needle)
    })
  }, [wells, filter, query])

  const nearest = useMemo(() => {
    const origin = gps ?? { lat: SEDE[1], lng: SEDE[0] }
    return [...visibleWells]
      .map((well) => ({
        well,
        meters: metersBetween(origin.lat, origin.lng, well.properties.latitude, well.properties.longitude),
      }))
      .sort((a, b) => a.meters - b.meters)
  }, [visibleWells, gps])

  useEffect(() => {
    saveMarks(marks)
  }, [marks])

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const response = await fetch('/data/pocos-siagas.geojson')
        const data = (await response.json()) as WellCollection
        if (!cancelled) {
          setWells(data.features)
          const pumping = data.features.filter((well) =>
            (well.properties.tipo_situacao || '').toLowerCase().startsWith('bombe'),
          ).length
          setStatus(`${data.features.length} poços do SIAGAS. ${pumping} estavam bombeando no cadastro.`)
        }
      } catch {
        if (!cancelled) setStatus('Não carregou o cadastro de poços.')
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (!mapNode.current || mapRef.current) return
    const map = new MapLibreMap({
      container: mapNode.current,
      style: {
        version: 8,
        sources: {
          sat: {
            type: 'raster',
            tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],
            tileSize: 256,
            attribution: 'Esri',
            maxzoom: 19,
          },
          labels: {
            type: 'raster',
            tiles: [
              'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',
            ],
            tileSize: 256,
            maxzoom: 19,
          },
        },
        layers: [
          { id: 'sat', type: 'raster', source: 'sat' },
          { id: 'labels', type: 'raster', source: 'labels' },
        ],
      },
      center: SEDE,
      zoom: 12,
      maxZoom: 19,
    })
    mapRef.current = map

    map.on('load', async () => {
      try {
        const [limit, geology] = await Promise.all([
          fetch('/data/limite-varzea-nova.geojson').then((r) => r.json()),
          fetch('/data/geologia.geojson').then((r) => r.json()),
        ])
        for (const feature of geology.features) {
          feature.properties.classe = geologyClass(feature.properties.nome, feature.properties.nome_pai)
        }
        map.addSource('limite', { type: 'geojson', data: limit })
        map.addLayer({
          id: 'limite',
          type: 'line',
          source: 'limite',
          paint: { 'line-color': '#ffffff', 'line-width': 2, 'line-dasharray': [2, 1] },
        })
        const bounds = new LngLatBounds()
        const walk = (node: unknown) => {
          if (Array.isArray(node) && typeof node[0] === 'number') {
            bounds.extend(node as [number, number])
            return
          }
          if (Array.isArray(node)) node.forEach(walk)
        }
        for (const feature of limit.features || []) walk(feature.geometry?.coordinates)
        if (!bounds.isEmpty()) map.fitBounds(bounds, { padding: 36, duration: 0 })
        map.addSource('geologia', { type: 'geojson', data: geology })
        map.addLayer({
          id: 'geologia',
          type: 'fill',
          source: 'geologia',
          layout: { visibility: 'visible' },
          paint: {
            'fill-color': [
              'match',
              ['get', 'classe'],
              'alto',
              GEOLOGY.alto.color,
              'cob',
              GEOLOGY.cob.color,
              'medb',
              GEOLOGY.medb.color,
              'baixo',
              GEOLOGY.baixo.color,
              GEOLOGY.nd.color,
            ],
            'fill-opacity': 0.42,
          },
        })
        map.addLayer({
          id: 'geologia-linha',
          type: 'line',
          source: 'geologia',
          layout: { visibility: 'visible' },
          paint: {
            'line-color': [
              'match',
              ['get', 'classe'],
              'alto',
              GEOLOGY.alto.color,
              'cob',
              GEOLOGY.cob.color,
              'medb',
              GEOLOGY.medb.color,
              'baixo',
              GEOLOGY.baixo.color,
              GEOLOGY.nd.color,
            ],
            'line-width': 1,
          },
        })
      } catch {
        setStatus('Limite ou geologia não carregou. Os poços continuam no mapa.')
      }
      map.addSource('wells', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
      map.addLayer({
        id: 'wells',
        type: 'circle',
        source: 'wells',
        paint: {
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 10, 7, 16, 11],
          'circle-color': ['get', 'color'],
          'circle-stroke-color': '#ffffff',
          'circle-stroke-width': 2,
        },
      })
      map.addSource('marks', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
      map.addLayer({
        id: 'marks',
        type: 'circle',
        source: 'marks',
        paint: {
          'circle-radius': 8,
          'circle-color': '#e91e63',
          'circle-stroke-color': '#ffffff',
          'circle-stroke-width': 2,
        },
      })
      setMapReady(true)
    })

    map.on('click', (event) => {
      const hits = map.queryRenderedFeatures(event.point, { layers: ['wells', 'marks'] })
      if (hits.length) return
      const pin = { lat: event.lngLat.lat, lng: event.lngLat.lng }
      const geoHits = map.getLayer('geologia')
        ? map.queryRenderedFeatures(event.point, { layers: ['geologia'] })
        : []
      const props = geoHits[0]?.properties
      if (props) {
        const classe = (props.classe as GeologyClass) || 'nd'
        setSheet({
          kind: 'geo',
          hit: {
            classe,
            nome: String(props.nome || props.sigla || 'Unidade geológica'),
            litotipos: String(props.litotipos || ''),
            lat: pin.lat,
            lng: pin.lng,
          },
        })
        return
      }
      setSheet({ kind: 'pin', pin })
    })
    map.on('click', 'wells', (event: MapLayerMouseEvent) => {
      const id = Number(event.features?.[0]?.properties?.idt_ponto)
      const well = wellsRef.current.find((item) => item.properties.idt_ponto === id)
      if (well) setSheet({ kind: 'well', well })
    })
    map.on('click', 'marks', (event: MapLayerMouseEvent) => {
      const id = String(event.features?.[0]?.properties?.id || '')
      const mark = marksRef.current.find((item) => item.id === id)
      if (mark) setSheet({ kind: 'mark', mark })
    })
    map.on('mouseenter', 'wells', () => {
      map.getCanvas().style.cursor = 'pointer'
    })
    map.on('mouseleave', 'wells', () => {
      map.getCanvas().style.cursor = ''
    })

    return () => {
      map.remove()
      mapRef.current = null
      setMapReady(false)
    }
  }, [])

  useEffect(() => {
    const map = mapRef.current
    if (!mapReady || !map?.getSource('wells')) return
    const source = map.getSource('wells') as GeoJSONSource
    source.setData({
      type: 'FeatureCollection',
      features: visibleWells.map((well) => ({
        ...well,
        properties: { ...well.properties, color: wellColor(well.properties.tipo_situacao) },
      })),
    })
  }, [visibleWells, wells, mapReady])

  useEffect(() => {
    const map = mapRef.current
    if (!mapReady || !map?.getSource('marks')) return
    const source = map.getSource('marks') as GeoJSONSource
    source.setData({
      type: 'FeatureCollection',
      features: marks.map((mark) => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [mark.lng, mark.lat] },
        properties: { id: mark.id },
      })),
    })
  }, [marks, mapReady])

  useEffect(() => {
    const map = mapRef.current
    if (!mapReady || !map?.getLayer('geologia')) return
    const visibility = geologyOn ? 'visible' : 'none'
    map.setLayoutProperty('geologia', 'visibility', visibility)
    if (map.getLayer('geologia-linha')) map.setLayoutProperty('geologia-linha', 'visibility', visibility)
  }, [geologyOn, mapReady])

  useEffect(() => {
    const pin =
      sheet?.kind === 'pin'
        ? sheet.pin
        : sheet?.kind === 'geo'
          ? sheet.hit
          : sheet?.kind === 'form'
            ? sheet.pin
            : sheet?.kind === 'mark'
              ? sheet.mark
              : null
    const map = mapRef.current
    if (!map) return
    pinMarker.current?.remove()
    pinMarker.current = null
    if (!pin) return
    const el = document.createElement('div')
    el.className = 'drop-pin'
    pinMarker.current = new Marker({ element: el }).setLngLat([pin.lng, pin.lat]).addTo(map)
  }, [sheet])

  useEffect(() => {
    if (!gps || !mapRef.current) return
    if (!gpsMarker.current) {
      const el = document.createElement('div')
      el.className = 'gps-dot'
      gpsMarker.current = new Marker({ element: el }).setLngLat([gps.lng, gps.lat]).addTo(mapRef.current)
    } else {
      gpsMarker.current.setLngLat([gps.lng, gps.lat])
    }
    if (follow) mapRef.current.easeTo({ center: [gps.lng, gps.lat], duration: 400 })
  }, [gps, follow])

  function startGps(followNext: boolean) {
    if (!window.isSecureContext) {
      setGpsError('O GPS do celular só funciona em HTTPS ou em localhost.')
      return
    }
    if (!navigator.geolocation) {
      setGpsError('Este navegador não tem GPS.')
      return
    }
    setGpsError('')
    setFollow(followNext)
    if (watchId.current != null) return
    watchId.current = navigator.geolocation.watchPosition(
      (pos) => {
        setGps({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
          heading: pos.coords.heading,
        })
      },
      () => setGpsError('O navegador não liberou a localização.'),
      { enableHighAccuracy: true, maximumAge: 1500, timeout: 20000 },
    )
  }

  function locateOnce() {
    startGps(true)
    if (gps && mapRef.current) {
      mapRef.current.easeTo({ center: [gps.lng, gps.lat], zoom: Math.max(mapRef.current.getZoom(), 16) })
    }
  }

  async function copyCoords(lat: number, lng: number) {
    await navigator.clipboard.writeText(formatCoord(lat, lng))
    setCopied(true)
    window.setTimeout(() => setCopied(false), 1500)
  }

  function openForm(pin: Pin, well: WellFeature | null) {
    setForm(emptyForm(pin, well, gps))
    setSheet({ kind: 'form', pin, well })
  }

  function saveForm() {
    if (!form) return
    const mark: FieldMark = {
      ...form,
      name: form.name.trim() || 'Poço marcado',
      id: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
    }
    setMarks((current) => [mark, ...current])
    setFilter('campo')
    setSheet({ kind: 'mark', mark })
    setForm(null)
  }

  function flyTo(lat: number, lng: number) {
    mapRef.current?.easeTo({ center: [lng, lat], zoom: 16, duration: 600 })
  }

  const hudLat = gps?.lat ?? (sheet?.kind === 'pin' ? sheet.pin.lat : SEDE[1])
  const hudLng = gps?.lng ?? (sheet?.kind === 'pin' ? sheet.pin.lng : SEDE[0])

  return (
    <div className="app">
      <div ref={mapNode} className="map" />

      <header className="top">
        <div className="search">
          <strong>Poços de Várzea Nova</strong>
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Buscar povoado ou código SIAGAS"
          />
        </div>
        <div className="chips">
          {FILTERS.map((item) => (
            <button
              key={item.id}
              className={filter === item.id ? 'chip on' : 'chip'}
              onClick={() => setFilter(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>
        {geologyOn && (
          <div className="legend">
            {GEOLOGY_LEGEND.map((id) => (
              <span key={id}>
                <i style={{ background: GEOLOGY[id].color }} />
                {GEOLOGY[id].label} · {GEOLOGY[id].depth}
              </span>
            ))}
          </div>
        )}
        <p className="status">{gpsError || status}</p>
      </header>

      <div className="hud">
        <div>
          <span className="hud-label">{gps ? 'Sua posição' : 'Centro / toque'}</span>
          <code>{formatCoord(hudLat, hudLng)}</code>
          <small>{gps ? `precisão ±${Math.round(gps.accuracy)} m` : 'ative o GPS para a coordenada exata'}</small>
        </div>
        <button className="ghost" onClick={() => copyCoords(hudLat, hudLng)}>
          {copied ? 'Copiado' : 'Copiar'}
        </button>
      </div>

      <div className="fabs">
        <button className={geologyOn ? 'fab on' : 'fab'} onClick={() => setGeologyOn((value) => !value)} title="Geologia">
          Rocha
        </button>
        <button className="fab" onClick={() => setSheet({ kind: 'list' })}>
          Lista
        </button>
        <button className={follow ? 'fab gps on' : 'fab gps'} onClick={locateOnce} title="Minha localização">
          GPS
        </button>
      </div>

      <button
        className="mark-btn"
        onClick={() => {
          const pin = gps ? { lat: gps.lat, lng: gps.lng } : { lat: hudLat, lng: hudLng }
          if (!gps) startGps(false)
          openForm(pin, sheet?.kind === 'well' ? sheet.well : null)
        }}
      >
        Marcar poço aqui
      </button>

      {sheet && (
        <section className="sheet">
          <button className="close" onClick={() => setSheet(null)} aria-label="Fechar">
            ×
          </button>
          {sheet.kind === 'well' && (
            <WellCard
              well={sheet.well}
              gps={gps}
              onNavigate={() => flyTo(sheet.well.properties.latitude, sheet.well.properties.longitude)}
              onCopy={() => copyCoords(sheet.well.properties.latitude, sheet.well.properties.longitude)}
              onMark={() =>
                openForm(
                  { lat: sheet.well.properties.latitude, lng: sheet.well.properties.longitude },
                  sheet.well,
                )
              }
            />
          )}
          {sheet.kind === 'pin' && (
            <PinCard
              pin={sheet.pin}
              onCopy={() => copyCoords(sheet.pin.lat, sheet.pin.lng)}
              onMark={() => openForm(sheet.pin, null)}
            />
          )}
          {sheet.kind === 'geo' && (
            <GeoCard
              hit={sheet.hit}
              onCopy={() => copyCoords(sheet.hit.lat, sheet.hit.lng)}
              onMark={() => openForm({ lat: sheet.hit.lat, lng: sheet.hit.lng }, null)}
            />
          )}
          {sheet.kind === 'mark' && (
            <MarkCard
              mark={sheet.mark}
              onCopy={() => copyCoords(sheet.mark.lat, sheet.mark.lng)}
              onDelete={() => {
                setMarks((current) => current.filter((item) => item.id !== sheet.mark.id))
                setSheet(null)
              }}
            />
          )}
          {sheet.kind === 'form' && form && (
            <form
              className="form"
              onSubmit={(event) => {
                event.preventDefault()
                saveForm()
              }}
            >
              <h2>Marcar poço</h2>
              <p className="muted">{formatCoord(form.lat, form.lng)}</p>
              <label>
                Nome do lugar
                <input value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} />
              </label>
              <label>
                No local
                <select
                  value={form.status}
                  onChange={(event) => setForm({ ...form, status: event.target.value as FieldStatus })}
                >
                  {Object.entries(FIELD_STATUS).map(([id, label]) => (
                    <option key={id} value={id}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Observação
                <textarea
                  value={form.notes}
                  onChange={(event) => setForm({ ...form, notes: event.target.value })}
                  rows={3}
                  placeholder="Bomba, gosto, profundidade, quem mostrou o poço…"
                />
              </label>
              <div className="row">
                <button
                  type="button"
                  className="ghost"
                  onClick={() => {
                    if (!gps) {
                      startGps(false)
                      return
                    }
                    setForm({ ...form, lat: gps.lat, lng: gps.lng, accuracy: gps.accuracy })
                  }}
                >
                  Usar GPS atual
                </button>
                <button type="submit">Salvar marca</button>
              </div>
            </form>
          )}
          {sheet.kind === 'list' && (
            <div className="list">
              <h2>{filter === 'campo' ? 'Marcas de campo' : 'Poços próximos'}</h2>
              <p className="muted">
                {gps ? 'Ordenado pela sua posição.' : 'Sem GPS: ordem a partir da sede. Toque em GPS antes de sair.'}
              </p>
              {filter === 'campo'
                ? marks.map((mark) => (
                    <button
                      key={mark.id}
                      className="list-item"
                      onClick={() => {
                        flyTo(mark.lat, mark.lng)
                        setSheet({ kind: 'mark', mark })
                      }}
                    >
                      <b>{mark.name}</b>
                      <span>
                        {FIELD_STATUS[mark.status]} · {formatCoord(mark.lat, mark.lng)}
                      </span>
                    </button>
                  ))
                : nearest.slice(0, 40).map(({ well, meters }) => (
                    <button
                      key={well.properties.idt_ponto}
                      className="list-item"
                      onClick={() => {
                        flyTo(well.properties.latitude, well.properties.longitude)
                        setSheet({ kind: 'well', well })
                      }}
                    >
                      <b>{wellTitle(well.properties)}</b>
                      <span>
                        {well.properties.tipo_situacao || 'sem situação'} · {formatDistance(meters)} ·{' '}
                        {formatCoord(well.properties.latitude, well.properties.longitude)}
                      </span>
                    </button>
                  ))}
              {marks.length > 0 && (
                <button
                  className="ghost"
                  onClick={() =>
                    downloadText(
                      'pocos-campo-varzea-nova.json',
                      JSON.stringify(marks, null, 2),
                      'application/json',
                    )
                  }
                >
                  Exportar minhas marcas
                </button>
              )}
            </div>
          )}
        </section>
      )}
    </div>
  )
}

function WellCard({
  well,
  gps,
  onNavigate,
  onCopy,
  onMark,
}: {
  well: WellFeature
  gps: GpsFix | null
  onNavigate: () => void
  onCopy: () => void
  onMark: () => void
}) {
  const p: WellProps = well.properties
  const dist = gps ? formatDistance(metersBetween(gps.lat, gps.lng, p.latitude, p.longitude)) : null
  return (
    <div>
      <h2>{wellTitle(p)}</h2>
      <p className="muted">
        SIAGAS {p.idt_ponto}
        {p.nome_ponto ? ` · ${p.nome_ponto}` : ''}
      </p>
      <p>
        <i style={{ background: wellColor(p.tipo_situacao) }} />
        {p.tipo_situacao || 'Situação não informada'} no cadastro
        {dist ? ` · ${dist} de você` : ''}
      </p>
      <code>{formatCoord(p.latitude, p.longitude)}</code>
      <ul>
        {p.profundidade_m != null && <li>Profundidade: {p.profundidade_m} m</li>}
        {p.vazao_especifica_m3_h != null && <li>Vazão no cadastro: {p.vazao_especifica_m3_h} m³/h</li>}
        {p.aquifero && <li>Aquífero: {p.aquifero}</li>}
        {p.uso_agua && <li>Uso: {p.uso_agua}</li>}
        {p.data_perfuracao && <li>Perfuração: {p.data_perfuracao}</li>}
      </ul>
      <p className="warn">O cadastro pode estar antigo. Confirme no local se ainda dá água.</p>
      <div className="row wrap">
        <a className="btn" href={googleNavigateUrl(p.latitude, p.longitude)} target="_blank" rel="noreferrer">
          Ir no Google Maps
        </a>
        <a className="btn ghost" href={googleMapsUrl(p.latitude, p.longitude)} target="_blank" rel="noreferrer">
          Ver satélite Google
        </a>
        <button className="ghost" onClick={onCopy}>
          Copiar coordenada
        </button>
        <button className="ghost" onClick={onNavigate}>
          Centralizar
        </button>
        <button onClick={onMark}>Marcar visita</button>
      </div>
    </div>
  )
}

function GeoCard({ hit, onCopy, onMark }: { hit: GeologyHit; onCopy: () => void; onMark: () => void }) {
  const info = GEOLOGY[hit.classe]
  return (
    <div>
      <h2>{hit.nome}</h2>
      <p>
        <i style={{ background: info.color }} />
        Chance {info.label.toLowerCase()} de água
      </p>
      <p>
        <b>Profundidade média:</b> {info.depth}
      </p>
      <p className="muted">{info.hint}</p>
      {hit.litotipos && <p className="muted">{hit.litotipos}</p>}
      <code>{formatCoord(hit.lat, hit.lng)}</code>
      <p className="warn">A cor vem da geologia em escala 1:1.000.000. Não garante água. A profundidade é faixa de planejamento.</p>
      <div className="row wrap">
        <a className="btn" href={googleNavigateUrl(hit.lat, hit.lng)} target="_blank" rel="noreferrer">
          Ir no Google Maps
        </a>
        <button className="ghost" onClick={onCopy}>
          Copiar coordenada
        </button>
        <button onClick={onMark}>Marcar poço aqui</button>
      </div>
    </div>
  )
}

function PinCard({ pin, onCopy, onMark }: { pin: Pin; onCopy: () => void; onMark: () => void }) {
  return (
    <div>
      <h2>Ponto no mapa</h2>
      <code>{formatCoord(pin.lat, pin.lng)}</code>
      <div className="row wrap">
        <a className="btn" href={googleNavigateUrl(pin.lat, pin.lng)} target="_blank" rel="noreferrer">
          Ir no Google Maps
        </a>
        <button className="ghost" onClick={onCopy}>
          Copiar coordenada
        </button>
        <button onClick={onMark}>Marcar poço aqui</button>
      </div>
    </div>
  )
}

function MarkCard({ mark, onCopy, onDelete }: { mark: FieldMark; onCopy: () => void; onDelete: () => void }) {
  return (
    <div>
      <h2>{mark.name}</h2>
      <p>
        {FIELD_STATUS[mark.status]}
        {mark.siagasId ? ` · SIAGAS ${mark.siagasId}` : ''}
      </p>
      <code>{formatCoord(mark.lat, mark.lng)}</code>
      {mark.accuracy != null && <p className="muted">GPS ±{Math.round(mark.accuracy)} m</p>}
      {mark.notes && <p>{mark.notes}</p>}
      <div className="row wrap">
        <a className="btn" href={googleNavigateUrl(mark.lat, mark.lng)} target="_blank" rel="noreferrer">
          Ir no Google Maps
        </a>
        <button className="ghost" onClick={onCopy}>
          Copiar coordenada
        </button>
        <button className="ghost" onClick={onDelete}>
          Apagar marca
        </button>
      </div>
    </div>
  )
}
