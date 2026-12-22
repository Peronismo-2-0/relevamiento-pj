import { useEffect, useState } from 'react'
import L from 'leaflet'
import { MapContainer, TileLayer, GeoJSON, Marker, useMap, useMapEvents } from 'react-leaflet'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../lib/db'
import { supabase } from '../lib/supabase'
import { subirPendientes } from '../lib/sync'
import { CATEGORIAS, AFINIDAD, TAGS } from '../lib/constantes'

const CENTRO = [-31.5375, -68.5364] // San Juan Capital
const vacio = { nombre: '', direccion: '', telefono: '', dni: '', categoria: 'vecino', afinidad: '', observaciones: '', tags: [] }
const CLASES_AFINIDAD = ['verde', 'amarillo', 'rojo']
const CACHE = 'mi_subsector'

const PIN = L.divIcon({
  className: '',
  html: '<div style="width:28px;height:28px;border-radius:50%;background:#12294A;border:4px solid #fff;box-shadow:0 0 0 2px #12294A,0 2px 6px rgba(0,0,0,.45);box-sizing:border-box;"></div>',
  iconSize: [28, 28],
  iconAnchor: [14, 14]
})

function Selector({ onPick }) { useMapEvents({ click: (e) => onPick([e.latlng.lat, e.latlng.lng]) }); return null }

function Encuadrar({ geojson }) {
  const map = useMap()
  useEffect(() => { if (geojson) map.fitBounds(L.geoJSON(geojson).getBounds()) }, [geojson, map])
  return null
}

function enAnillo([lat, lng], ring) {
  let c = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j]
    if (yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) c = !c
  }
  return c
}

// Sirve para Polygon y MultiPolygon, y funciona sin internet.
function dentro(punto, g) {
  const polis = g.type === 'MultiPolygon' ? g.coordinates : [g.coordinates]
  return polis.some((p) => enAnillo(punto, p[0]))
}

export default function Mapa() {
  const zonas = useLiveQuery(() => db.zonas.toArray(), [], [])
  const [punto, setPunto] = useState(null)
  const [f, setF] = useState(vacio)
  const [msg, setMsg] = useState('')
  const [yo, setYo] = useState({ rol: null, sub: null })
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }))
  const esMilitante = yo.rol === 'militante'

  // Muestra lo guardado en el teléfono y lo actualiza si hay señal.
  useEffect(() => {
    (async () => {
      const { data: { session } } = await supabase.auth.getSession()
      if (!session) return
      const uid = session.user.id
      const guardado = JSON.parse(localStorage.getItem(CACHE) || 'null')
      if (guardado?.uid === uid) setYo(guardado)
      const [r, s] = await Promise.all([supabase.rpc('get_my_rol'), supabase.rpc('mi_subsector')])
      if (r.error || s.error) return
      const nuevo = { uid, rol: r.data, sub: s.data }
      localStorage.setItem(CACHE, JSON.stringify(nuevo))
      setYo(nuevo)
    })()
  }, [])

  const usarGPS = () => navigator.geolocation.getCurrentPosition(
    (p) => setPunto([p.coords.latitude, p.coords.longitude]),
    () => setMsg('No pude obtener el GPS. Tocá el mapa para marcar el punto.'), { enableHighAccuracy: true })
  useEffect(usarGPS, [])

  async function guardar(e) {
    e.preventDefault()
    if (!punto) return setMsg('Marcá la ubicación en el mapa.')
    if (!f.afinidad) return setMsg('Elegí el semáforo de afinidad.')
    if (esMilitante && !yo.sub) return setMsg('Todavía no tenés un subsector asignado. Pedíselo a tu coordinador.')
    if (esMilitante && !dentro(punto, yo.sub.geojson)) return setMsg('Ese punto está fuera de tu subsector.')
    const zona = zonas.find((z) => dentro(punto, z.geojson))
    if (!zona) return setMsg('Ese punto está fuera de tus zonas asignadas.')
    await db.relevamientos.add({
      ...f, id: crypto.randomUUID(), zona_id: zona.id, lat: punto[0], lng: punto[1],
      capturado_en: new Date().toISOString(), synced: 0
    })
    setF(vacio); setPunto(null); setMsg('Guardado en el teléfono. Se sube solo cuando haya señal.')
    subirPendientes()
  }

  return (
    <>
      {esMilitante && <p><strong>{yo.sub ? `Tu subsector: ${yo.sub.titulo || 'sin nombre'}` : 'Sin subsector asignado'}</strong></p>}
      <MapContainer center={CENTRO} zoom={14} className="mapa">
        <TileLayer attribution="© OpenStreetMap" url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
        {zonas.map((z) => <GeoJSON key={z.id} data={z.geojson} style={{ color: '#12294a', weight: 3, fillColor: '#74acdf', fillOpacity: esMilitante ? 0.05 : 0.2 }} />)}
        {yo.sub && <GeoJSON key={JSON.stringify(yo.sub.geojson)} data={yo.sub.geojson} style={{ color: '#F2B440', weight: 4, fillOpacity: 0.3 }} />}
        <Encuadrar geojson={yo.sub?.geojson} />
        {punto && <Marker position={punto} icon={PIN} />}
        <Selector onPick={setPunto} />
      </MapContainer>
      <button className="sec" style={{ marginTop: '.5rem' }} onClick={usarGPS}>Usar mi ubicación GPS</button>

      <form onSubmit={guardar}>
        <label>Nombre y apellido *</label><input required value={f.nombre} onChange={(e) => set('nombre', e.target.value)} />
        <label>Calle y número *</label><input required value={f.direccion} onChange={(e) => set('direccion', e.target.value)} />
        <label>Teléfono / WhatsApp</label><input type="tel" value={f.telefono} onChange={(e) => set('telefono', e.target.value)} />
        <label>DNI (opcional)</label><input inputMode="numeric" value={f.dni} onChange={(e) => set('dni', e.target.value)} />
        <label>Categoría</label>
        <select value={f.categoria} onChange={(e) => set('categoria', e.target.value)}>{CATEGORIAS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>
        <label>Afinidad *</label>
        <div className="sem">{AFINIDAD.map(([v, t], i) => (
          <button type="button" key={v} className={`${CLASES_AFINIDAD[i]} ${f.afinidad === v ? 'on' : ''}`} onClick={() => set('afinidad', v)}>{t}</button>))}
        </div>
        <label>Observaciones</label><textarea rows="3" value={f.observaciones} onChange={(e) => set('observaciones', e.target.value)} />
        <div className="tags">{TAGS.map(([v, t]) => (
          <label key={v}><input type="checkbox" checked={f.tags.includes(v)}
            onChange={(e) => set('tags', e.target.checked ? [...f.tags, v] : f.tags.filter((x) => x !== v))} />{t}</label>))}
        </div>
        {msg && <p role="status">{msg}</p>}
        <button className="guardar">Guardar relevamiento</button>
      </form>
    </>
  )
}