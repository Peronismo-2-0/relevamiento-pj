import { useEffect, useRef, useState } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'

// busca tu supabase.js automáticamente
const mod = Object.values(import.meta.glob('../**/supabase.js', { eager: true }))[0]
const supabase = mod.supabase || mod.default

const anillo = g => L.GeoJSON.coordsToLatLngs(g.coordinates, g.type === 'Polygon' ? 1 : 2)

export default function Subsectores() {
  const caja = useRef(null), mapa = useRef(null), capas = useRef(null)
  const [datos, setDatos] = useState(null)
  const [puntos, setPuntos] = useState([])
  const [militante, setMilitante] = useState('')
  const [titulo, setTitulo] = useState('')
  const [aviso, setAviso] = useState('')

  async function cargar() {
    const { data, error } = await supabase.rpc('subsectores_panel')
    if (error) setAviso(error.message)
    else setDatos(data)
  }
  useEffect(() => { cargar() }, [])

  useEffect(() => {
    if (!datos || mapa.current) return
    mapa.current = L.map(caja.current)
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',
      { attribution: '© OpenStreetMap' }).addTo(mapa.current)
    mapa.current.fitBounds(L.polygon(anillo(datos.zona.geojson)).getBounds())
    capas.current = L.layerGroup().addTo(mapa.current)
    mapa.current.on('click', e =>
      setPuntos(p => [...p, [e.latlng.lat, e.latlng.lng]]))
  }, [datos])

  useEffect(() => () => { mapa.current?.remove(); mapa.current = null }, [])

  useEffect(() => {
    if (!capas.current) return
    capas.current.clearLayers()
    L.polygon(anillo(datos.zona.geojson),
      { color: '#12294A', fill: false, interactive: false }).addTo(capas.current)
    datos.militantes.filter(m => m.geojson).forEach(m => {
      const texto = document.createElement('span')
      texto.textContent = `${m.nombre}: ${m.titulo || ''}`
      L.polygon(anillo(m.geojson), { color: '#74ACDF', interactive: false })
        .bindTooltip(texto, { permanent: true }).addTo(capas.current)
    })
    puntos.forEach(p => L.circleMarker(p, { radius: 5, color: '#c0392b' })
      .addTo(capas.current))
    if (puntos.length > 1)
      L.polygon(puntos, { color: '#c0392b', interactive: false }).addTo(capas.current)
  }, [datos, puntos])

  async function guardar() {
    const ring = [...puntos, puntos[0]].map(([lat, lng]) => [lng, lat])
    const { error } = await supabase.rpc('asignar_subsector', {
      p_militante: militante,
      p_titulo: titulo,
      p_geojson: { type: 'Polygon', coordinates: [ring] }
    })
    if (error) return setAviso(error.message)
    setAviso('Subsector asignado')
    setPuntos([]); setTitulo('')
    cargar()
  }

  if (!datos) return <p>{aviso || 'Cargando...'}</p>

  return (
    <div>
      <h2>Subsectores de {datos.zona.nombre}</h2>
      <p>Tocá el mapa para marcar las esquinas (mínimo 3).</p>
      <div ref={caja} style={{ height: '55vh' }} />

      <button type="button" className="sec" onClick={() => setPuntos(p => p.slice(0, -1))}>Deshacer punto</button>
      <button type="button" className="sec" onClick={() => setPuntos([])}>Borrar dibujo</button>

      <label>Militante ({datos.militantes.length} disponibles)</label>
      <select value={militante} onChange={e => setMilitante(e.target.value)}>
        <option value="">Elegí un militante</option>
        {datos.militantes.map(m => (
          <option key={m.id} value={m.id}>{m.nombre}{m.titulo ? ` (${m.titulo})` : ''}</option>
        ))}
      </select>

      <label>Nombre del subsector</label>
      <input value={titulo} onChange={e => setTitulo(e.target.value)} />

      {aviso && <p role="status">{aviso}</p>}
      <button type="button" className="guardar" onClick={guardar}
        disabled={!militante || puntos.length < 3}>Asignar subsector</button>
    </div>
  )
}