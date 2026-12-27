import './modulos.css';
import { useEffect, useRef, useState } from 'react';
import { diaCL, horaCL, normCodigo } from '#domain';
import { BotonEscanear } from './Escaner';
import type { Categoria, Producto } from './aplicar';
import { useCodigo } from './codigo';
import { escribir, leer, pedir, refrescar } from './tienda';
import { Borrar, Campo, Dibujo, Espera, Fallo, Q, calza, cant, decimal, fecha, p, useAccion, useDatos } from './ui';

type Datos = { lotes: { id: string; vence: string; cantidad: number; nombre: string; por_kilo: number; stock: number }[]; salidas: { id: number; clase: 'merma' | 'consumo' | 'conteo'; cantidad: number; motivo: string; persona: string | null; costo: number; creado_en: number; nombre: string; por_kilo: number; quien: string | null }[] };
type Tienda = { productos: Producto[]; categorias: Categoria[] };
export const solo = (s: string, kg: boolean) => (kg ? s.replace('.', ',').replace(/[^\d,]/g, '') : s.replace(/\D/g, '')).slice(0, 8);
export const base = (s: string, kg: boolean) => Math.round(decimal(s) * (kg ? 1000 : 1));

/** Elige un producto escribiendo, con el lector o con el celular. */
export function Elegir({ productos, listo, de = 'Producto' }: { productos: Producto[]; listo: (x: Producto, leido: boolean) => void; de?: string }) {
  const [busca, setBusca] = useState(''), [error, setError] = useState('');
  const ops = busca.trim() ? productos.filter((x) => calza(x.nombre, busca)).slice(0, 6) : [];
  const elegir = (x: Producto, leido = false) => { setBusca(''); setError(''); listo(x, leido); };
  const codigo = (c: string) => { const x = productos.find((y) => y.codigos.includes(normCodigo(c))); if (x) elegir(x, true); else { setBusca(''); setError(`El código ${c} no está registrado. Créalo en Productos.`); } };
  useCodigo(codigo);
  return <div className="elige"><Campo de={de}><input className="campo" value={busca} autoComplete="off" placeholder="Escanea o escribe el nombre" onChange={(e) => { setBusca(e.target.value); setError(''); }} onKeyDown={(e) => { if (e.key !== 'Enter') return; e.preventDefault(); const b = busca.trim(); if (/^\d{6,}$/.test(b)) codigo(b); else if (ops.length === 1) elegir(ops[0]); }} /></Campo>
    {ops.length > 0 && <div className="sugs">{ops.map((x) => <button type="button" key={x.id} onClick={() => elegir(x)}>{x.nombre}</button>)}</div>}
    {busca.trim() && !ops.length && !/^\d+$/.test(busca.trim()) && <p className="meta">No encontramos ese producto.</p>}<Fallo de={error} /></div>;
}

const TABS = [['contar', 'Contar'], ['vence', 'Vencimientos'], ['salidas', 'Mermas']] as const;
export function Inventario() {
  const [tab, setTab] = useState<(typeof TABS)[number][0]>('contar'), t = useDatos<Tienda>('/productos'), d = useDatos<Datos>('/inventario');
  const cambio = async () => { await Promise.all([t.cargar(), d.cargar()]); void refrescar(); };
  if (!t.datos || !d.datos) return <Espera d={t.error ? t : d} />;
  const x = { t: t.datos, d: d.datos, cambio };
  return <div className="mod"><div className="fila"><div className="tabs" style={{ margin: 0 }}>{TABS.map(([k, n]) => <button key={k} aria-pressed={tab === k} onClick={() => setTab(k)}>{n}</button>)}</div><span className="fin"><BotonEscanear /></span></div>
    {tab === 'contar' ? <Contar {...x} /> : tab === 'vence' ? <Vencimientos {...x} /> : <Salidas {...x} />}</div>;
}
type Props = { t: Tienda; d: Datos; cambio: () => Promise<void> };

type Conteo = { id: string; n: string }[];
function Contar({ t, cambio }: Props) {
  const [ls, setLs] = useState<Conteo>([]), [leido, setLeido] = useState(false), [aviso, setAviso] = useState(''), a = useAccion();
  // El conteo a medias sobrevive a un corte o a cambiar de pantalla.
  useEffect(() => { void leer<Conteo>('conteo').then((x) => { if (x) setLs(x); setLeido(true); }); }, []);
  useEffect(() => { if (leido) void escribir('conteo', ls); }, [ls, leido]);
  if (!leido) return null;
  const filas = ls.flatMap((l) => { const x = t.productos.find((y) => y.id === l.id); return x ? [{ ...l, x, hay: base(l.n, x.por_kilo) }] : []; });
  // Cada lectura de un producto por unidad suma uno, así se cuenta pasando el lector.
  const agregar = (x: Producto, escaneado: boolean) => { setAviso(''); setLs((v) => { const uno = escaneado && !x.por_kilo, l = v.find((y) => y.id === x.id); return l ? v.map((y) => (y === l && uno ? { ...y, n: String((+y.n || 0) + 1) } : y)) : [{ id: x.id, n: uno ? '1' : '' }, ...v]; }); };
  const guardar = () => a.hacer(async () => {
    const vacia = filas.find((f) => !f.n);
    if (vacia) throw new Error(`Falta escribir cuánto hay de ${vacia.x.nombre}.`);
    if (filas.length > 300) throw new Error('Guarda hasta 300 productos por vez.');
    await pedir('POST', '/inventario/conteo', { lineas: filas.map((f) => ({ producto_id: f.id, contado: f.hay })) });
    setLs([]); setAviso(`Conteo guardado: ${filas.length} ${filas.length === 1 ? 'producto' : 'productos'}.`); await cambio();
  });
  return <div className="panel"><div className="t"><h2>Contar lo que hay</h2><Q a="Cada lectura suma uno. También puedes escribir la cantidad." /></div>
    <Elegir productos={t.productos} listo={agregar} de="Producto que vas a contar" />{aviso && <p className="aviso sep" role="status">{aviso}</p>}
    <div className="sep">{filas.map((f) => { const kg = f.x.por_kilo, dif = f.hay - f.x.stock; return <div className="linea num" key={f.id}><Dibujo de={f.x} categorias={t.categorias} /><span>{f.x.nombre}<small>El sistema dice {cant(f.x.stock, kg)}</small></span>
      <input className="campo num" inputMode={kg ? 'decimal' : 'numeric'} aria-label={`Hay de ${f.x.nombre}${kg ? ', en kilos' : ''}`} placeholder={kg ? 'kg' : 'un.'} value={f.n} onChange={(e) => { const n = solo(e.target.value, kg); setLs((v) => v.map((y) => (y.id === f.id ? { ...y, n } : y))); }} />
      <span className={'pil' + (f.n && dif ? ' w' : '')}>{!f.n ? 'Sin contar' : dif ? `${dif < 0 ? 'Faltan' : 'Sobran'} ${cant(Math.abs(dif), kg)}` : 'Coincide'}</span>
      <button className="quitar" aria-label={`Quitar ${f.x.nombre} del conteo`} onClick={() => setLs((v) => v.filter((y) => y.id !== f.id))}>−</button></div>; })}
      {!filas.length && <p className="meta">Escanea o busca un producto para empezar. No necesitas contar toda la tienda.</p>}</div>
    {filas.length > 0 && <><p className="meta sep">Guarda antes de seguir vendiendo estos productos, para que la cuenta sea exacta.</p><Fallo de={a.error} /><button className="btn cobrar" disabled={a.ocupado} onClick={guardar}>Guardar conteo de {filas.length} {filas.length === 1 ? 'producto' : 'productos'}</button></>}</div>;
}

/** Producto elegido más su cantidad: lo comparten vencimientos y mermas. */
function Elegido({ x, t, quitar }: { x: Producto; t: Tienda; quitar: () => void }) {
  return <div className="fila"><Dibujo de={x} categorias={t.categorias} /><span className="x"><b>{x.nombre}</b><br /><span className="meta num">Quedan {cant(x.stock, x.por_kilo)}</span></span><button type="button" className="link" onClick={quitar}>Cambiar</button></div>;
}
function Vencimientos({ t, d, cambio }: Props) {
  const [x, setX] = useState<Producto | null>(null), [vence, setVence] = useState(''), [n, setN] = useState(''), a = useAccion(), b = useAccion(), hoy = diaCL(), id = useRef(crypto.randomUUID());
  const guardar = a.enviar(async () => { await pedir('POST', '/inventario/lotes', { id: id.current, producto_id: x!.id, vence, cantidad: base(n, x!.por_kilo) }); id.current = crypto.randomUUID(); setX(null); setVence(''); setN(''); await cambio(); });
  return <div className="dos"><form className="panel" onSubmit={guardar}><div className="t"><h2>Anotar vencimiento</h2><Q a="Con la fecha, el sistema avisa antes de que se pierda." /></div>
    {x ? <Elegido x={x} t={t} quitar={() => setX(null)} /> : <Elegir productos={t.productos} listo={setX} />}
    <div className="campos sep"><Campo de="Vence el"><input className="campo" type="date" required value={vence} onChange={(e) => setVence(e.target.value)} /></Campo><Campo de={x?.por_kilo ? 'Kilos' : 'Unidades'}><input className="campo num" inputMode="decimal" required value={n} onChange={(e) => setN(solo(e.target.value, !!x?.por_kilo))} /></Campo></div>
    <Fallo de={a.error} /><button className="btn cobrar" disabled={!x || !base(n, !!x?.por_kilo) || a.ocupado}>Guardar</button></form>
    <div className="panel"><div className="t"><h2>Lo que vence primero</h2><Q a="Toca Ya no queda cuando se vendió o se botó." /></div><Fallo de={b.error} />
      {d.lotes.map((l) => { const dias = Math.round((Date.parse(l.vence) - Date.parse(hoy)) / 864e5); return <div className="f" key={l.id}><span className={'pil ' + (dias <= 2 ? 'r' : dias <= 14 ? 'w' : '')}>{dias < 0 ? 'Venció' : dias === 0 ? 'Hoy' : dias === 1 ? 'Mañana' : dias <= 14 ? `${dias} días` : fecha(l.vence)}</span><span className="x num">{l.nombre}<br /><span className="meta">{cant(l.cantidad, !!l.por_kilo)}, vence {fecha(l.vence)}</span></span><button className="link" disabled={b.ocupado} aria-label={`Ya no queda ${l.nombre}, vence ${fecha(l.vence)}`} onClick={() => b.hacer(async () => { await pedir('POST', `/inventario/lotes/${l.id}/listo`, {}); await cambio(); })}>Ya no queda</button><Borrar que={`vencimiento de ${l.nombre}`} ruta={'inventario/lotes/' + l.id} listo={cambio} /></div>; })}
      {!d.lotes.length && <p className="meta">Todavía no hay vencimientos anotados.</p>}</div></div>;
}

const CLASE = { merma: 'Merma', consumo: 'Para la casa', conteo: 'Conteo' };
function Salidas({ t, d, cambio }: Props) {
  const [x, setX] = useState<Producto | null>(null), [n, setN] = useState(''), [motivo, setMotivo] = useState(''), a = useAccion(), id = useRef(crypto.randomUUID());
  const guardar = a.enviar(async () => { await pedir('POST', '/inventario/salidas', { id: id.current, producto_id: x!.id, cantidad: base(n, x!.por_kilo), clase: 'merma', motivo: motivo.trim() }); id.current = crypto.randomUUID(); setX(null); setN(''); setMotivo(''); await cambio(); });
  return <div className="dos"><form className="panel" onSubmit={guardar}><div className="t"><h2>Se perdió</h2><Q a="Lo que venció, se quebró o se echó a perder." /><button type="button" className="link fin" onClick={() => (location.hash = 'mas/casa')}>¿Lo sacaron para la casa?</button></div>
    {x ? <Elegido x={x} t={t} quitar={() => setX(null)} /> : <Elegir productos={t.productos} listo={setX} />}
    <div className="campos sep"><Campo de={x?.por_kilo ? 'Kilos' : 'Unidades'}><input className="campo num" inputMode="decimal" required value={n} onChange={(e) => setN(solo(e.target.value, !!x?.por_kilo))} /></Campo><Campo de="Motivo (opcional)"><input className="campo" maxLength={200} value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Se quebró, venció" /></Campo></div>
    <Fallo de={a.error} /><button className="btn cobrar" disabled={!x || !base(n, !!x?.por_kilo) || a.ocupado}>Descontar del stock</button></form>
    <div className="panel"><div className="t"><h2>Últimos movimientos</h2><Q a="El costo es lo que pagaste por esos productos, sin IVA." /></div><div className="tw"><table><thead><tr><th>Producto</th><th className="der">Cantidad</th><th className="der">Costo</th><th /></tr></thead><tbody>
      {d.salidas.map((s) => <tr key={s.id}><td>{s.nombre}<small>{CLASE[s.clase]}{s.persona && ` de ${s.persona}`}{s.motivo && s.motivo !== 'Conteo' ? `: ${s.motivo}` : ''}, {fecha(diaCL(s.creado_en)).slice(0, 5)} {horaCL(s.creado_en)}{s.quien ? `, ${s.quien}` : ''}</small></td><td className="der">{s.cantidad > 0 ? '+' : ''}{cant(s.cantidad, !!s.por_kilo)}</td><td className="der">{s.costo ? (s.costo < 0 ? '+' + p(-s.costo) : p(s.costo)) : '–'}</td><td className="der">{s.cantidad !== 0 && <Borrar que={`${CLASE[s.clase].toLowerCase()} de ${s.nombre}`} ruta={'inventario/salidas/' + s.id} listo={cambio} aviso="El stock vuelve a como estaba." />}</td></tr>)}</tbody></table></div>{!d.salidas.length && <p className="meta">Todavía no hay movimientos.</p>}</div></div>;
}
