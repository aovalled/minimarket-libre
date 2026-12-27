import { useState } from 'react';
import { diaCL, mesDe, mesMas, type Asiento } from '#domain';
import './contabilidad.css';
import { pedir } from './tienda';
import { Borrar, Campo, Dialogo, Espera, Fallo, Plata, Q, fecha, p, useAccion, useDatos } from './ui';

const TIPOS = { activo: 'Lo que tienes', pasivo: 'Lo que debes', patrimonio: 'Lo tuyo en el negocio', ingreso: 'Lo que entra', gasto: 'Lo que sale' } as const;
type Cuenta = { codigo: string; nombre: string; tipo: keyof typeof TIPOS; debe: number; haber: number; mes_debe: number; mes_haber: number };
type Datos = { mes: string; cerrado: boolean; asientos: Asiento[]; cuentas: Cuenta[] };
type Linea = { cuenta: string; debe: number | null; haber: number | null };
type Borrador = { fecha: string; glosa: string; lineas: Linea[] };
const PESTANAS = ['Resultados', 'Balance', 'Libro diario', 'Libro mayor', 'IVA'] as const;
const nombreMes = (m: string) => { const s = new Intl.DateTimeFormat('es-CL', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${m}-15T12:00:00Z`)); return s[0].toUpperCase() + s.slice(1); };
const suma = <T,>(xs: T[], f: (x: T) => number) => xs.reduce((s, x) => s + f(x), 0), nada = (n: number) => (n ? p(n) : '–');

export function Contabilidad() {
  const hoy = mesDe(diaCL()), [mes, setMes] = useState(hoy), [ver, setVer] = useState<(typeof PESTANAS)[number]>('Resultados'), d = useDatos<Datos>('/contabilidad?mes=' + mes), k = d.datos?.mes === mes ? d.datos : null;
  const [asiento, setAsiento] = useState<Borrador | null>(null), [cuenta, setCuenta] = useState(false), [cierre, setCierre] = useState(false), [aviso, setAviso] = useState('');
  const listo = (t: string) => { setAsiento(null); setCuenta(false); setCierre(false); setAviso(t); void d.cargar(); };
  const nuevo = () => { setAviso(''); setAsiento({ fecha: mes === hoy ? diaCL() : `${mes}-28`, glosa: '', lineas: [{ cuenta: '', debe: null, haber: null }, { cuenta: '', debe: null, haber: null }] }); };
  return <><div className="panel"><div className="t"><h2>Contabilidad</h2><Q a="Se arma sola con tus ventas, compras, caja y gastos." /></div>
    <div className="fila"><select className="campo mes" aria-label="Mes" value={mes} onChange={(e) => { setMes(e.target.value); setAviso(''); }}>{Array.from({ length: 24 }, (_, i) => mesMas(hoy, -i)).map((m) => <option key={m} value={m}>{nombreMes(m)}</option>)}</select>
      {k && <span className={'pil' + (k.cerrado ? '' : ' w')}>{k.cerrado ? 'Mes cerrado' : 'Mes abierto'}</span>}
      {k && !k.cerrado && <button className="btn sec" onClick={() => nuevo()}>Agregar asiento</button>}
      {k && (k.cerrado || mes < hoy) && <button className="btn sec" onClick={() => setCierre(true)}>{k.cerrado ? 'Volver a abrir' : 'Cerrar el mes'}</button>}
      <button className="link" onClick={() => setCuenta(true)}>Agregar cuenta</button><a className="link" href={`/api/v1/reportes/csv?tipo=asientos&mes=${mes}`} download>Descargar para Excel</a></div>
    <p className="aviso sep">El contador debe aprobar las cuentas y revisar el resultado antes de usarlo de forma oficial.</p>{aviso && <p className="ult" role="status">{aviso}</p>}</div>
    <div className="tabs sep">{PESTANAS.map((x) => <button key={x} aria-pressed={x === ver} onClick={() => setVer(x)}>{x}</button>)}</div>
    {!k ? <Espera d={d} /> : ver === 'Resultados' ? <Resultados k={k} /> : ver === 'Balance' ? <Balance k={k} /> : ver === 'Libro diario' ? <Diario k={k} cargar={d.cargar} /> : ver === 'Libro mayor' ? <Mayor k={k} cargar={d.cargar} /> : <Iva k={k} />}
    {asiento && k && <FormAsiento de={asiento} cuentas={k.cuentas} cerrar={() => setAsiento(null)} listo={() => listo('Asiento guardado.')} />}
    {cuenta && <FormCuenta cerrar={() => setCuenta(false)} listo={() => listo('Cuenta guardada.')} />}
    {cierre && k && <Cierre k={k} cerrar={() => setCierre(false)} listo={() => listo(k.cerrado ? 'El mes quedó abierto.' : 'El mes quedó cerrado.')} />}</>;
}

function Resultados({ k }: { k: Datos }) {
  const delMes = (c: Cuenta) => c.mes_haber - c.mes_debe, de = (t: string) => k.cuentas.filter((c) => c.tipo === t), costo = suma(de('gasto').filter((c) => c.codigo === '5101'), delMes), gastos = de('gasto').filter((c) => c.codigo !== '5101' && delMes(c));
  const entra = suma(de('ingreso'), delMes), fila = (n: string, v: number, clase = '') => <tr key={n} className={clase}><td>{n}</td><td className={'der' + (v < 0 && clase ? ' neg' : '')}>{p(v)}</td></tr>;
  const saldo = (t: string, s: 1 | -1) => suma(de(t), (c) => s * (c.debe - c.haber));
  return <div className="dos contab"><div className="panel"><div className="t"><h2>Lo que ganaste en {nombreMes(k.mes).toLowerCase()}</h2><Q a="Ventas sin IVA, menos costos y gastos del mes." /></div><table><tbody>
    {de('ingreso').filter((c) => delMes(c) || c.codigo === '4101').map((c) => fila(c.nombre, delMes(c)))}{fila('Costo de lo vendido', costo)}{fila('Ganancia antes de gastos', entra + costo, 'sub')}{gastos.map((c) => fila(c.nombre, delMes(c)))}{fila('Ganancia del mes', entra + suma(de('gasto'), delMes), 'total')}</tbody></table></div>
    <div className="panel"><div className="t"><h2>Cómo está el negocio</h2><Q a="Al final del mes elegido, sumando todo desde el comienzo." /></div><table><tbody>
      {fila(TIPOS.activo, saldo('activo', 1))}{fila(TIPOS.pasivo, saldo('pasivo', -1))}{fila('Queda en el negocio', saldo('activo', 1) - saldo('pasivo', -1), 'total')}</tbody></table>
      <p className="meta sep">El IVA de las compras aparece como algo que tienes, porque se descuenta del IVA de las ventas.</p></div></div>;
}

/** Balance general de 8 columnas: el resultado cierra las cuatro últimas. */
function Balance({ k }: { k: Datos }) {
  const filas = k.cuentas.filter((c) => c.debe || c.haber).map((c) => { const s = c.debe - c.haber, deudor = Math.max(0, s), acreedor = Math.max(0, -s), r = c.tipo === 'ingreso' || c.tipo === 'gasto'; return { c, v: [c.debe, c.haber, deudor, acreedor, r ? 0 : deudor, r ? 0 : acreedor, r ? deudor : 0, r ? acreedor : 0] }; });
  const t = Array.from({ length: 8 }, (_, i) => suma(filas, (f) => f.v[i])), gana = t[7] - t[6], res = [0, 0, 0, 0, Math.max(0, -gana), Math.max(0, gana), Math.max(0, gana), Math.max(0, -gana)], fin = t.map((x, i) => x + res[i]), cuadra = [0, 2, 4, 6].every((i) => fin[i] === fin[i + 1]);
  const f = (n: string, v: number[], clase = '') => <tr key={n} className={clase}><td>{n}</td>{v.map((x, i) => <td key={i} className="der">{nada(x)}</td>)}</tr>;
  return <div className="panel contab"><div className="t"><h2>Balance de 8 columnas</h2><Q a="Suma todas las cuentas desde el comienzo hasta el mes elegido." /><span className={'pil fin' + (cuadra ? '' : ' r')}>{cuadra ? 'Cuadra' : 'No cuadra, pide ayuda'}</span></div>
    <div className="tw" tabIndex={0} role="region" aria-label="Balance"><table className="ocho"><thead><tr><th>Cuenta</th>{['Debe', 'Haber', 'Deudor', 'Acreedor', 'Activo', 'Pasivo', 'Pérdida', 'Ganancia'].map((x) => <th key={x} className="der">{x}</th>)}</tr></thead><tbody>
      {filas.map(({ c, v }) => f(`${c.codigo} ${c.nombre}`, v))}{f('Sumas', t, 'sub')}{f(gana < 0 ? 'Pérdida' : 'Ganancia', res)}{f('Totales', fin, 'total')}</tbody></table></div>{!filas.length && <p className="meta">Todavía no hay movimientos.</p>}</div>;
}

function Diario({ k, cargar }: { k: Datos; cargar: () => Promise<void> }) {
  const nombre = new Map(k.cuentas.map((c) => [c.codigo, c.nombre]));
  return <div className="panel"><div className="t"><h2>Libro diario</h2><Q a="Cada operación del mes, con las cuentas que movió." /></div>{!k.asientos.length ? <p className="meta">No hay asientos este mes.</p> : <div className="tw"><table className="diario"><thead><tr><th>Cuenta</th><th className="der">Debe</th><th className="der">Haber</th></tr></thead>
    {k.asientos.map((a, i) => <tbody key={i}><tr className="cabeza"><td colSpan={3}><b>{fecha(a.fecha)} · {a.glosa}</b>{a.origen === 'manual' && !k.cerrado && !a.ref.startsWith('anula-') && !k.asientos.some((x) => x.ref === 'anula-' + a.ref) && <> <Borrar que={`asiento ${a.glosa}`} ruta={'contabilidad/asientos/' + a.ref} listo={cargar} aviso="Se agrega el asiento inverso y ambos quedan en el libro." /></>}</td></tr>
      {a.lineas.map((l, j) => <tr key={j}><td className={l.haber ? 'hab' : ''}>{l.cuenta} {nombre.get(l.cuenta)}</td><td className="der">{l.debe ? p(l.debe) : ''}</td><td className="der">{l.haber ? p(l.haber) : ''}</td></tr>)}</tbody>)}</table></div>}</div>;
}

function Mayor({ k, cargar }: { k: Datos; cargar: () => Promise<void> }) {
  const [cod, setCod] = useState('1101'), c = k.cuentas.find((x) => x.codigo === cod) ?? k.cuentas[0];
  let saldo = c.debe - c.haber - (c.mes_debe - c.mes_haber);
  const inicial = saldo, filas = k.asientos.flatMap((a) => a.lineas.filter((l) => l.cuenta === c.codigo).map((l) => ({ a, l, saldo: (saldo += l.debe - l.haber) })));
  return <div className="panel contab"><div className="t"><h2>Libro mayor</h2><Q a="Todo lo que movió una cuenta y su saldo." /></div><select className="campo mes" aria-label="Cuenta" value={c.codigo} onChange={(e) => setCod(e.target.value)}>{k.cuentas.map((x) => <option key={x.codigo} value={x.codigo}>{x.codigo} {x.nombre}</option>)}</select>{!c.debe && !c.haber && <Borrar que={`cuenta ${c.nombre}`} ruta={'contabilidad/cuentas/' + c.codigo} listo={cargar} />}
    <div className="tw sep"><table><thead><tr><th>Detalle</th><th className="der">Debe</th><th className="der">Haber</th><th className="der">Saldo</th></tr></thead><tbody><tr className="sub"><td>Saldo anterior</td><td /><td /><td className="der">{p(inicial)}</td></tr>
      {filas.map(({ a, l, saldo: s }, i) => <tr key={i}><td>{a.glosa}<small>{fecha(a.fecha)}</small></td><td className="der">{l.debe ? p(l.debe) : ''}</td><td className="der">{l.haber ? p(l.haber) : ''}</td><td className="der">{p(s)}</td></tr>)}
      <tr className="total"><td>Saldo final</td><td className="der">{p(c.mes_debe)}</td><td className="der">{p(c.mes_haber)}</td><td className="der">{p(saldo)}</td></tr></tbody></table></div></div>;
}

function Iva({ k }: { k: Datos }) {
  const libro = (cuenta: string, s: 1 | -1) => k.asientos.flatMap((a) => { const de = (f: (c: string) => boolean) => s * suma(a.lineas.filter((l) => f(l.cuenta)), (l) => l.debe - l.haber), iva = de((c) => c === cuenta); return iva ? [{ a, iva, neto: de((c) => (s > 0 ? c === '1105' || c.startsWith('52') : c.startsWith('4'))) }] : []; });
  const ventas = libro('2102', -1), compras = libro('1106', 1), dif = suma(ventas, (x) => x.iva) - suma(compras, (x) => x.iva);
  const tabla = (titulo: string, ayuda: string, xs: typeof ventas, tipo: string) => <div className="panel"><div className="t"><h2>{titulo}</h2><Q a={ayuda} /><a className="link fin" href={`/api/v1/reportes/csv?tipo=${tipo}&mes=${k.mes}`} download aria-label={`Descargar ${tipo}`}>Descargar</a></div><div className="tw"><table><thead><tr><th>Detalle</th><th className="der">Neto</th><th className="der">IVA</th></tr></thead><tbody>
    {xs.map((x, i) => <tr key={i}><td>{x.a.glosa}<small>{fecha(x.a.fecha)}</small></td><td className="der">{p(x.neto)}</td><td className="der">{p(x.iva)}</td></tr>)}<tr className="total"><td>Total</td><td className="der">{p(suma(xs, (x) => x.neto))}</td><td className="der">{p(suma(xs, (x) => x.iva))}</td></tr></tbody></table></div></div>;
  return <div className="contab"><div className="panel"><p className="num">{dif >= 0 ? 'IVA estimado por pagar: ' : 'IVA a tu favor: '}<b>{p(Math.abs(dif))}</b></p><p className="meta">No incluye el saldo a favor de meses anteriores. Es una estimación: el contador confirma y declara el monto final.</p></div>
    <div className="dos sep">{tabla('Libro de ventas', 'Ventas sin IVA y su IVA, por turno.', ventas, 'ventas')}{tabla('Libro de compras', 'Solo documentos que dan IVA para descontar.', compras, 'compras')}</div></div>;
}

function FormAsiento({ de, cuentas, cerrar, listo }: { de: Borrador; cuentas: Cuenta[]; cerrar: () => void; listo: () => void }) {
  // El mismo id en cada intento: si se corta la conexión, no se guarda dos veces.
  const [id] = useState(() => crypto.randomUUID()), [f, setF] = useState(de), a = useAccion(), ls = f.lineas, debe = suma(ls, (l) => l.debe ?? 0), haber = suma(ls, (l) => l.haber ?? 0), dif = debe - haber, llenas = ls.filter((l) => l.debe || l.haber);
  const pon = (i: number, x: Partial<Linea>) => setF({ ...f, lineas: ls.map((l, j) => (j === i ? { ...l, ...x } : l)) });
  return <Dialogo titulo="Asiento nuevo" ayuda="Lo escribe el contador. Debe y haber tienen que sumar igual." cerrar={cerrar}><form onSubmit={a.enviar(async () => { if (llenas.some((l) => !l.cuenta)) throw new Error('Elige la cuenta de cada línea.'); await pedir('POST', '/contabilidad/asientos', { id, fecha: f.fecha, glosa: f.glosa.trim(), lineas: llenas.map((l) => ({ cuenta: l.cuenta, debe: l.debe ?? 0, haber: l.haber ?? 0 })) }); listo(); })}>
    <div className="campos"><Campo de="Fecha"><input className="campo" type="date" required value={f.fecha} onChange={(e) => setF({ ...f, fecha: e.target.value })} /></Campo><Campo de="Glosa" ayuda="Explica en pocas palabras a qué corresponde."><input className="campo" required maxLength={200} value={f.glosa} onChange={(e) => setF({ ...f, glosa: e.target.value })} /></Campo></div>
    <div className="sep">{ls.map((l, i) => <div className="asl" key={i}><select className="campo" aria-label={`Cuenta de la línea ${i + 1}`} value={l.cuenta} onChange={(e) => pon(i, { cuenta: e.target.value })}><option value="">Elige la cuenta</option>{cuentas.map((c) => <option key={c.codigo} value={c.codigo}>{c.codigo} {c.nombre}</option>)}</select>
      <Plata aria-label={`Debe de la línea ${i + 1}`} placeholder="Debe" valor={l.debe} cambia={(n) => pon(i, { debe: n, haber: n ? null : l.haber })} /><Plata aria-label={`Haber de la línea ${i + 1}`} placeholder="Haber" valor={l.haber} cambia={(n) => pon(i, { haber: n, debe: n ? null : l.debe })} />
      <button type="button" className="btn sec" aria-label={`Quitar la línea ${i + 1}`} disabled={ls.length < 3} onClick={() => setF({ ...f, lineas: ls.filter((_, j) => j !== i) })}>−</button></div>)}</div>
    <div className="fila"><button type="button" className="btn sec" onClick={() => setF({ ...f, lineas: [...ls, { cuenta: '', debe: dif < 0 ? -dif : null, haber: dif > 0 ? dif : null }] })}>Agregar línea</button><span className={'pil num' + (dif ? ' r' : '')} role="status">{dif ? `Falta ${p(Math.abs(dif))} en el ${dif > 0 ? 'haber' : 'debe'}` : debe ? `Cuadra: ${p(debe)}` : 'Escribe los montos'}</span></div>
    <Fallo de={a.error} /><button className="btn cobrar" disabled={a.ocupado || !debe || dif !== 0}>Guardar asiento</button></form></Dialogo>;
}
function FormCuenta({ cerrar, listo }: { cerrar: () => void; listo: () => void }) {
  const [f, setF] = useState({ codigo: '', nombre: '', tipo: 'gasto' }), a = useAccion();
  return <Dialogo titulo="Agregar cuenta" ayuda="Si el código ya existe, solo le cambia el nombre." cerrar={cerrar}><form onSubmit={a.enviar(async () => { await pedir('PUT', '/contabilidad/cuentas', { ...f, nombre: f.nombre.trim() }); listo(); })}><div className="campos">
    <Campo de="Código" ayuda="Entre 4 y 8 números. Por ejemplo, 5204."><input className="campo num" inputMode="numeric" required pattern="\d{4,8}" autoFocus value={f.codigo} onChange={(e) => setF({ ...f, codigo: e.target.value.replace(/\D/g, '').slice(0, 8) })} /></Campo><Campo de="Tipo"><select className="campo" value={f.tipo} onChange={(e) => setF({ ...f, tipo: e.target.value })}>{Object.entries({ activo: 'Activo', pasivo: 'Pasivo', patrimonio: 'Patrimonio', ingreso: 'Ingreso', gasto: 'Gasto' }).map(([v, n]) => <option key={v} value={v}>{n}</option>)}</select></Campo>
    <Campo de="Nombre" ancho><input className="campo" required maxLength={80} value={f.nombre} onChange={(e) => setF({ ...f, nombre: e.target.value })} /></Campo></div><Fallo de={a.error} /><button className="btn cobrar" disabled={a.ocupado}>Guardar cuenta</button></form></Dialogo>;
}
function Cierre({ k, cerrar, listo }: { k: Datos; cerrar: () => void; listo: () => void }) {
  const [motivo, setMotivo] = useState(''), a = useAccion(), m = nombreMes(k.mes).toLowerCase();
  return <Dialogo titulo={k.cerrado ? `Volver a abrir ${m}` : `Cerrar ${m}`} ayuda="Un mes cerrado no acepta compras, gastos ni asientos nuevos." cerrar={cerrar}><form onSubmit={a.enviar(async () => { await pedir('POST', '/contabilidad/mes', { mes: k.mes, cerrado: !k.cerrado, motivo: motivo.trim() }); listo(); })}>
    {k.cerrado ? <Campo de="¿Por qué se abre?" ayuda="Queda guardado en el historial."><input className="campo" required maxLength={200} autoFocus value={motivo} onChange={(e) => setMotivo(e.target.value)} /></Campo> : <p>Ciérralo cuando el contador lo haya revisado. Después, los errores se corrigen con un asiento en un mes abierto.</p>}
    <Fallo de={a.error} /><button className="btn cobrar" disabled={a.ocupado}>{k.cerrado ? 'Abrir el mes' : 'Cerrar el mes'}</button></form></Dialogo>;
}
