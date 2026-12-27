import { useMemo, useState } from 'react';
import { leerPlanilla, texto } from './planilla';
import { pedir } from './tienda';
import { Chk, Dialogo, Fallo, p, useAccion } from './ui';

const DE_A = 200;
/** Sube una lista de productos guardada como CSV. Primero se muestra lo que se entendió; nada se guarda antes de confirmar. */
export function Importar({ cerrar, listo }: { cerrar: () => void; listo: () => void }) {
  const [t, setT] = useState(''), [iva, setIva] = useState(true), [fin, setFin] = useState<{ creados: number; saltados: string[] } | null>(null), a = useAccion();
  const leido = useMemo(() => { try { return t ? { ...leerPlanilla(t, iva), error: '' } : null; } catch (e) { return { filas: [], malas: [], error: (e as Error).message }; } }, [t, iva]);
  const abrir = (f: File) => a.hacer(async () => {
    setT('');
    if (/\.xlsx?$/i.test(f.name)) throw new Error('Este archivo es de Excel. Ábrelo y usa Guardar como, tipo CSV. Después sube ese archivo.');
    if (f.size > 2e6) throw new Error('El archivo es muy grande. Divídelo en partes.');
    setT(texto(await f.arrayBuffer()));
  });
  const subir = () => a.hacer(async () => {
    const r = { creados: 0, saltados: [] as string[] };
    for (let i = 0; i < leido!.filas.length; i += DE_A) { const x = await pedir<typeof r>('POST', '/productos/importar', { lineas: leido!.filas.slice(i, i + DE_A) }); r.creados += x.creados; r.saltados.push(...x.saltados); }
    setFin(r);
  });
  if (fin) return <Dialogo titulo="Planilla lista" cerrar={listo}><p>Se {fin.creados === 1 ? 'creó 1 producto' : `crearon ${fin.creados} productos`}.</p>{fin.saltados.length > 0 && <p className="sep">Ya existían y no se tocaron: {fin.saltados.slice(0, 20).join(', ')}{fin.saltados.length > 20 && ` y ${fin.saltados.length - 20} más`}.</p>}<button className="btn cobrar" onClick={listo}>Listo</button></Dialogo>;
  return <Dialogo titulo="Subir planilla" ayuda="Para crear muchos productos de una vez, desde Excel o Google Sheets." cerrar={cerrar}>
    <p>1. Baja la <a href="/planilla-productos.csv" download>planilla de ejemplo</a> y llénala. Solo el nombre y el precio son obligatorios.</p><p>2. Guárdala como CSV y súbela aquí. El precio va con IVA.</p>
    <div className="fila sep"><label className="btn sec">Elegir archivo<input type="file" accept=".csv,.txt,.xls,.xlsx,text/csv" className="oculto" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void abrir(f); }} /></label></div>
    <Chk de="El costo de la planilla incluye IVA" valor={iva} cambia={setIva} /><Fallo de={a.error || leido?.error || ''} />
    {leido && !leido.error && <><p className="sep"><b>{leido.filas.length} {leido.filas.length === 1 ? 'producto listo' : 'productos listos'} para subir.</b></p>
      <div className="tw"><table><thead><tr><th>Producto</th><th className="der">Precio</th><th className="der">Costo sin IVA</th><th className="der">Stock</th></tr></thead><tbody>{leido.filas.slice(0, 8).map((f) => <tr key={f.nombre}><td>{f.nombre}<small>{f.categoria || 'Otros'}{f.codigo && `, ${f.codigo}`}</small></td><td className="der">{p(f.precio)}</td><td className="der">{f.costo_m ? p(f.costo_m / 1000) : '–'}</td><td className="der">{f.stock}</td></tr>)}</tbody></table></div>{leido.filas.length > 8 && <p className="meta">Y {leido.filas.length - 8} más.</p>}
      {leido.malas.length > 0 && <div className="aviso sep"><b>Estas filas no se subirán:</b>{leido.malas.slice(0, 10).map((m) => <div key={m.fila}>Fila {m.fila}: {m.que}.</div>)}{leido.malas.length > 10 && <div>Y {leido.malas.length - 10} más.</div>}</div>}
      <button className="btn cobrar" disabled={a.ocupado || !leido.filas.length} onClick={() => void subir()}>{a.ocupado ? 'Subiendo…' : 'Crear estos productos'}</button></>}</Dialogo>;
}
