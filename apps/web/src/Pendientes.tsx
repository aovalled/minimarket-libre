import { useState } from 'react';
import { diaCL, horaCL, puede } from '#domain';
import type { Op } from './aplicar';
import { corregir, descartar, reintentar, tienda, useTienda } from './tienda';
import { Dialogo, Fallo, fecha, p, useAccion } from './ui';

const QUE = { abrir: 'Abrir turno', venta: 'Venta', mov: 'Movimiento de caja', cerrar: 'Cerrar turno' } as const;
const monto = (o: Op) => (o.tipo === 'venta' ? o.cuerpo.pagos.reduce((s, x) => s + x.monto, 0) : o.tipo === 'mov' ? o.cuerpo.monto : o.tipo === 'abrir' ? o.cuerpo.inicial : o.cuerpo.contado);
const detalle = (o: Op) => (o.tipo === 'venta' ? o.cuerpo.lineas.map((l) => l.nombre).join(', ') : o.tipo === 'mov' ? o.cuerpo.motivo : '');

/** Lo que quedó guardado en este equipo y el servidor no aceptó: aquí se arregla o se descarta, nunca se pierde solo. */
export function Pendientes({ cerrar }: { cerrar: () => void }) {
  const { cola, vista, yo } = useTienda(), a = useAccion(), manda = !!yo && puede(yo.rol, 'anular');
  return <Dialogo titulo="Sin subir" ayuda="Está guardado en este equipo. No borres los datos del navegador hasta resolverlo." cerrar={cerrar}>
    {!cola.length ? <p>Listo. Ya no queda nada pendiente.</p> : <>
      <ul className="lista">{cola.map((o) => <Uno key={o.n} o={o} turno={vista.turno?.id} manda={manda} mio={o.dueno === yo?.id} a={a} />)}</ul>
      <Fallo de={a.error} />
      <button className="btn lima todo sep" disabled={a.ocupado} onClick={() => void a.hacer(reintentar)}>{a.ocupado ? 'Subiendo…' : 'Probar de nuevo'}</button></>}
  </Dialogo>;
}
function Uno({ o, turno, manda, mio, a }: { o: Op; turno?: string; manda: boolean; mio: boolean; a: ReturnType<typeof useAccion> }) {
  const [abre, setAbre] = useState<'nota' | 'descartar' | null>(null), [texto, setTexto] = useState(''), en = o.cuerpo.en, conTurno = o.tipo === 'venta' || o.tipo === 'mov';
  const pasar = () => corregir(o.n!, (x) => (x.tipo === 'venta' || x.tipo === 'mov' ? { ...x, cuerpo: { ...x.cuerpo, turno_id: turno!, en: Date.now() } } as Op : x));
  const guardar = () => (abre === 'nota' ? corregir(o.n!, (x) => ({ ...x, cuerpo: { ...x.cuerpo, nota: texto } }) as Op) : descartar(o, texto));
  return <li className="pend"><div><b>{QUE[o.tipo]} {p(monto(o))}</b><small className="meta">{fecha(diaCL(en))}, {horaCL(en)}, {o.nombre}{detalle(o) && `. ${detalle(o)}`}</small>{o.error ? <small className="malo">{o.error}</small> : !mio && <small>Falta subir lo de {o.nombre}.</small>}</div>
    {abre ? <form onSubmit={a.enviar(guardar)}><label className="lb">{abre === 'nota' ? 'Comentario' : 'Por qué se descarta'}<input className="campo" required maxLength={200} value={texto} onChange={(e) => setTexto(e.target.value)} /></label>
      <div className="fila sep"><button type="button" className="btn sec" onClick={() => setAbre(null)}>Volver</button><button className="btn osc" disabled={a.ocupado}>{abre === 'nota' ? 'Guardar y subir' : 'Descartar'}</button></div></form>
      : (o.error || !mio) && <div className="fila">
        {conTurno && turno && turno !== o.cuerpo.turno_id && (mio || manda) && <button className="btn sec" disabled={a.ocupado} onClick={() => void a.hacer(pasar)}>Pasar al turno de ahora</button>}
        {!conTurno && mio && <button className="btn sec" onClick={() => setAbre('nota')}>Agregar comentario</button>}
        {!mio && manda && o.tipo !== 'venta' && <button className="btn sec" disabled={a.ocupado} onClick={() => void a.hacer(() => corregir(o.n!, (x) => ({ ...x, dueno: tienda().yo!.id })))}>Subir a mi nombre</button>}
        {manda ? <button className="btn sec" onClick={() => setAbre('descartar')}>Descartar</button> : <small className="meta">Si no se arregla, pide ayuda a la dueña o al dueño.</small>}</div>}
  </li>;
}
