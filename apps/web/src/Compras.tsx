import { useEffect, useMemo, useRef, useState } from 'react';
import { ADICIONALES, DOCUMENTOS, NOMBRE_DOCUMENTO, calcularCompra, diaCL, normCodigo, plano, precioPropuesto, puede, utilidad, type Documento } from '#domain';
import type { Categoria, Producto } from './aplicar';
import { BotonEscanear } from './Escaner';
import { useCodigo } from './codigo';
import './compras.css';
import { adivinaCategoria } from './dibujos';
import { leerDte, leerTimbre, rutPlano, textoXml } from './dte';
import { achicar, leerImagen } from './lector';
import { claveSii, juntar, leerSii, type DocSii } from './sii';
import { escribir, leer, pedir, refrescar, useTienda } from './tienda';
import { Borrar, Cabecera, Campo, Chk, Dialogo, Espera, Fallo, Plata, Q, ZonaBorrar, calza, cant, decimal, fecha, p, pct, useAccion, useDatos } from './ui';

export type Compra = { id: string; tipo: Documento; folio: string; fecha: string; vence: string | null; neto: number; exento: number; iva: number; otros: number; total: number; total_calculado: number; archivo: number; creada_en: number; proveedor: string; rut: string; registro: string; pagado: number };
type Detalle = Compra & { lineas: { n: number; producto_id: string; nombre: string; comprado: number; por_caja: number; cantidad: number; costo_unit: number; total: number; por_kilo: number; adicional: number }[]; pagos: { id: string; monto: number; medio: 'caja' | 'banco'; creado_en: number }[] };
export type Proveedor = { id: string; nombre: string; rut: string; telefono: string; compras: number; deuda: number; dias_entrega: number; dias_pedido: number };
const estado = (k: Compra): [string, string] => { const h = diaCL(); return k.pagado >= k.total ? ['Pagada', ''] : k.vence && k.vence < h ? ['Vencida', 'r'] : k.vence === h ? ['Vence hoy', 'r'] : ['Por pagar', 'w']; };

export function Compras({ sub }: { sub?: string }) {
  const { yo } = useTienda(), d = useDatos<Compra[]>('/compras'), [nueva, setNueva] = useState<Entrada | null>(null), [borrador, setBorrador] = useState<{ f: F } | null>(null), foto = useRef<HTMLInputElement>(null), xml = useRef<HTMLInputElement>(null), compra = puede(yo!.rol, 'comprar'), [sii, setSii] = useState<DocSii[]>([]), [aviso, setAviso] = useState(''), a = useAccion();
  useEffect(() => { if (!nueva) void leer<{ f: F }>('borrador-compra').then((x) => setBorrador(x ?? null)); }, [nueva]);
  useEffect(() => { void leer<DocSii[]>('compras-sii').then((x) => setSii(x ?? [])); }, []);
  // shortcut: lo pendiente del SII queda en este equipo, pasarlo al servidor si lo ingresan desde varios.
  const pendientes = async (x: DocSii[]) => { await escribir('compras-sii', x); setSii(x); };
  const ya = new Set((d.datos ?? []).map((k) => claveSii(k.rut, k.tipo, k.folio))), faltan = sii.filter((x) => !ya.has(x.k));
  const elige = (e: React.ChangeEvent<HTMLInputElement>) => { const x = e.target.files?.[0]; e.target.value = ''; if (x) setNueva({ foto: x }); };
  const subir = (e: React.ChangeEvent<HTMLInputElement>) => { const x = [...(e.target.files ?? [])]; e.target.value = ''; if (x.length) void a.hacer(async () => {
    setAviso('');
    const r = await leerSii(x), nuevas = r.docs.filter((y) => !ya.has(y.k));
    // Una sola factura se abre de inmediato, con su archivo original.
    if (x.length === 1 && r.docs.length === 1 && r.docs[0].xml && /\.xml$/i.test(x[0].name)) return setNueva({ xml: x[0] });
    if (!r.docs.length) throw new Error(r.notas ? 'Solo trae notas de crédito o débito. No se registran como compra.' : 'No encontramos facturas en ese archivo.');
    await pendientes(juntar(faltan, nuevas));
    setAviso([`Se leyeron ${r.docs.length} facturas.`, r.docs.length > nuevas.length && `${r.docs.length - nuevas.length} ya estaban registradas.`, r.notas && `${r.notas} notas de crédito o débito no se agregaron.`, r.malos.length && `No se pudo leer: ${r.malos.slice(0, 5).join(', ')}.`].filter(Boolean).join(' '));
  }); };
  if (nueva) return <Nueva entrada={nueva} compras={d.datos ?? []} volver={() => setNueva(null)} lista={async (id) => { const s = nueva.sii; if (s) await pendientes(sii.filter((x) => x.k !== s.k)); setNueva(null); await d.cargar(); void refrescar(); if (s) { setAviso(`Guardada la factura ${s.folio} de ${s.proveedor}.`); scrollTo(0, 0); } else location.hash = 'compras/' + id; }} />;
  const abrir = (id: string) => (location.hash = 'compras/' + id);
  return <><Cabecera titulo="Compras" ayuda="Registra lo que compras. Así suben el stock y los costos." />
    {compra && borrador ? <div className="panel borrador"><span className="pil w">A medias</span><p className="x">Tienes una factura sin guardar{borrador.f.proveedor && ` de ${borrador.f.proveedor}`}{borrador.f.folio && `, folio ${borrador.f.folio}`}.</p><button className="btn" onClick={() => setNueva({ seguir: true })}>Seguir</button><button className="btn sec" onClick={() => void olvidar().then(() => setBorrador(null))}>Descartar</button></div>
      : compra && <div className="tres"><button className="grande" onClick={() => foto.current!.click()}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></svg><span>Sacar foto<small>Lee proveedor, folio y total del timbre</small></span></button>
        <button className="grande l" onClick={() => xml.current!.click()}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3h8l4 4v14H6zM14 3v4h4M12 11v6M9.5 14.5L12 17l2.5-2.5" /></svg><span>Subir del SII<small>XML o ZIP con productos, o el CSV de compras</small></span></button>
        <button className="grande c" onClick={() => setNueva({})}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20l1-4L16 5l3 3L8 19zM14 7l3 3" /></svg><span>Ingresar a mano<small>Escribes o escaneas los productos</small></span></button>
        <input ref={foto} type="file" accept="image/jpeg,image/png,image/webp,application/pdf" hidden onChange={elige} /><input ref={xml} type="file" accept=".xml,.zip,.csv,text/xml,application/xml,application/zip,text/csv" multiple hidden onChange={subir} /></div>}
    {compra && <><Fallo de={a.error} />{aviso && <p className="aviso sep" role="status">{aviso}</p>}
      <Pendientes docs={faltan} libre={!borrador} abrir={(x) => setNueva({ sii: x })} quitar={(x) => void pendientes(sii.filter((y) => y.k !== x.k))} /></>}
    {!d.datos ? <div className="sep"><Espera d={d} /></div> : <div className="panel sep"><div className="t"><h2>Últimas facturas</h2><Q a="Toca una factura para abrir el documento." /></div><div className="tw"><table><thead><tr><th>Proveedor</th><th>Folio</th><th>Vence<Q a="Último día para pagar esa factura." /></th><th className="der">Con IVA</th><th className="der">Sin IVA</th><th className="der">Estado</th>{compra && <th />}</tr></thead>
      <tbody className="toca">{d.datos.map((k) => { const [n, c] = estado(k); return <tr key={k.id} onClick={() => abrir(k.id)}><td><button>{k.proveedor}</button></td><td>{k.tipo === 'nada' ? 'Sin documento' : k.folio}{k.tipo === 'boleta' && <small>Boleta</small>}</td><td>{k.vence ? fecha(k.vence) : '–'}</td><td className="der">{p(k.total)}</td><td className="der">{p(k.neto + k.exento)}</td><td className="der"><span className={'pil ' + c}>{n}</span></td>{compra && <td className="der" onClick={(e) => e.stopPropagation()}><Borrar que={`factura ${k.folio} de ${k.proveedor}`} ruta={'compras/' + k.id} listo={async () => { await d.cargar(); void refrescar(); }} aviso="También descuenta su stock y sus pagos." /></td>}</tr>; })}</tbody></table></div>{!d.datos.length && <p className="meta">Todavía no hay facturas registradas.</p>}</div>}
    {sub && <Documento key={sub} id={sub} edita={compra} cerrar={() => { location.hash = 'compras'; }} cambio={d.cargar} />}</>;
}

function Pendientes({ docs, libre, abrir, quitar }: { docs: DocSii[]; libre: boolean; abrir: (x: DocSii) => void; quitar: (x: DocSii) => void }) {
  const [todas, setTodas] = useState(false), con = docs.filter((x) => x.xml).length;
  return <div className="panel sep">{docs.length > 0 && <><div className="t"><h2>Facturas del SII por ingresar</h2><Q a="Ingresa primero las más antiguas. Así queda el último costo." /><span className="fin meta num">{docs.length} pendientes, {con} con productos</span></div>
    {!libre && <p className="aviso sep">Termina o descarta la factura a medias para seguir con estas.</p>}
    <div className="tw sep"><table><thead><tr><th>Proveedor</th><th>Folio</th><th className="der">Con IVA</th><th>Detalle<Q a="Sin productos: sube su XML y se completa sola." /></th><th /></tr></thead><tbody>{docs.slice(0, todas ? undefined : 10).map((x) => <tr key={x.k}><td>{x.proveedor}<small>{fecha(x.fecha)}</small></td><td>{x.folio}</td><td className="der">{p(x.total)}</td><td><span className={'pil' + (x.xml ? '' : ' w')}>{x.xml ? 'Con productos' : 'Solo total'}</span></td>
      <td className="der hacer"><button className="btn sec" disabled={!libre} aria-label={`Ingresar factura ${x.folio} de ${x.proveedor}`} onClick={() => abrir(x)}>Ingresar</button> <button className="link" aria-label={`Quitar factura ${x.folio} de ${x.proveedor} de la lista`} onClick={() => quitar(x)}>Quitar</button></td></tr>)}</tbody></table></div>
    {docs.length > 10 && <button className="link" onClick={() => setTodas(!todas)}>{todas ? 'Ver menos' : `Ver las ${docs.length}`}</button>}
    <p className="meta sep">Cada factura suma su stock completo. Como parte ya se vendió, al terminar <a className="link" href="#mas/inventario">cuenta lo que hay</a>.</p></>}
    <details className={docs.length ? 'sep' : ''}><summary>¿Cómo bajo las facturas con productos del SII?</summary><ol><li>Entra a sii.cl con el RUT y la clave de la empresa.</li><li>Servicios online, Factura electrónica, Sistema de facturación gratuito del SII.</li><li>Respaldo de DTE y/o IECV, Descargar información electrónica. Elige DTE.</li><li>En origen elige Recibidos y pon las fechas. Baja hasta 20 facturas por vez.</li><li>Toca Respaldar y sube aquí el ZIP, sin abrirlo.</li></ol><p className="meta">El CSV del Registro de Compras trae solo los totales. Sirve para ver cuáles faltan.</p></details></div>;
}

function Documento({ id, edita, cerrar, cambio }: { id: string; edita: boolean; cerrar: () => void; cambio: () => void }) {
  const d = useDatos<Detalle>('/compras/' + id), k = d.datos, a = useAccion(), [monto, setMonto] = useState<number | null>(null), [pagando, setPagando] = useState(false), [esPdf, setEsPdf] = useState(false), pago = useRef(crypto.randomUUID());
  if (!k) return <Dialogo titulo="Factura" cerrar={cerrar}><Espera d={d} /></Dialogo>;
  const [n, c] = estado(k), adic = Math.round(k.lineas.reduce((s, l) => s + (l.total * l.adicional) / 1000, 0)), debe = k.total - k.pagado, url = `/api/v1/compras/${k.id}/archivo`, listo = async () => { await d.cargar(); cambio(); void refrescar(); };
  const pagar = (medio: 'caja' | 'banco') => a.hacer(async () => { await pedir('POST', `/compras/${k.id}/pagos`, { id: pago.current, monto, medio }); pago.current = crypto.randomUUID(); setPagando(false); await listo(); });
  return <Dialogo id="doc" titulo={k.tipo === 'nada' ? 'Compra sin documento' : `${NOMBRE_DOCUMENTO[k.tipo]} ${k.folio}`} ayuda="El documento a la izquierda y su estado a la derecha." cerrar={cerrar}><div className="docu">
    <div className="papel">{k.archivo && !esPdf ? <a href={url} target="_blank" rel="noreferrer"><img src={url} alt={`Foto de la factura ${k.folio} de ${k.proveedor}`} onError={() => setEsPdf(true)} /></a> : k.archivo ? <p><a className="link" href={url} target="_blank" rel="noreferrer">Abrir el documento original</a></p> : null}
      <div className={'e' + (k.archivo ? ' sep' : '')}><p><b>{k.proveedor}</b><br />Fecha: {fecha(k.fecha)}</p>{!k.archivo && <p className="rut">{NOMBRE_DOCUMENTO[k.tipo].toUpperCase()}{k.tipo !== 'nada' && <><br />N° {k.folio}</>}</p>}</div>
      <table><thead><tr><th>Detalle</th><th className="der">Cant.</th><th className="der">Costo neto</th><th className="der">Total</th></tr></thead><tbody>{k.lineas.map((l) => <tr key={l.n}><td>{l.nombre}</td><td className="der">{l.por_kilo ? cant(l.comprado, true) : l.por_caja > 1 ? `${l.comprado} × ${l.por_caja}` : l.comprado}</td><td className="der">{p(l.total / (l.por_kilo ? l.comprado / 1000 : l.comprado))}</td><td className="der">{p(l.total)}</td></tr>)}</tbody></table>
      <div className="to num"><span>Neto</span><span className="der">{p(k.neto)}</span>{k.exento > 0 && <><span>Exento</span><span className="der">{p(k.exento)}</span></>}<span>IVA 19%</span><span className="der">{p(k.iva)}</span>{adic > 0 && <><span>Impuesto adicional</span><span className="der">{p(adic)}</span></>}{k.otros > 0 && <><span>Otros</span><span className="der">{p(k.otros)}</span></>}<b>Total</b><b className="der">{p(k.total)}</b></div></div>
    <div className="fic"><p>Estado<br /><span className={'pil ' + c}>{n}</span></p>{debe > 0 && <p>Debes<b className="num">{p(debe)}</b></p>}{k.vence && <p>Vence<b>{fecha(k.vence)}</b></p>}<p>Entró al stock<b>{k.lineas.map((l) => `${cant(l.cantidad, !!l.por_kilo)} de ${l.nombre}`).join(', ')}</b></p><p>Registró<b>{k.registro}{k.archivo ? ', con foto' : ', a mano'}</b></p>
      {k.total !== k.total_calculado && <p className="aviso num">La suma daba {p(k.total_calculado)} y se aceptó la diferencia.</p>}
      {k.pagos.length > 0 && <div>Pagos{k.pagos.map((q) => <div className="fila" key={q.id}><span className="x num">{p(q.monto)}<br /><span className="meta">{fecha(diaCL(q.creado_en))}, {q.medio}</span></span>{edita && <Borrar que={`pago de ${p(q.monto)}`} ruta={`compras/${k.id}/pagos/${q.id}`} listo={listo} aviso={q.medio === 'caja' ? 'La plata vuelve a la caja.' : undefined} />}</div>)}</div>}
      {edita && !!k.archivo && <div className="fila"><span className="x">Foto del documento</span><Borrar que="foto del documento" ruta={`compras/${k.id}/archivo`} listo={listo} /></div>}
      {edita && !k.archivo && <label className="btn sec fila">Agregar foto<input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" className="oculto" onChange={(e) => { const f = e.target.files?.[0]; if (f) void a.hacer(async () => { await pedir('PUT', `/compras/${k.id}/archivo`, f); await listo(); }); }} /></label>}
      {edita && debe > 0 && !pagando && <button className="btn" onClick={() => { setMonto(debe); setPagando(true); }}>Pagar</button>}
      {pagando && <><Campo de="¿Cuánto pagas?" ayuda="Puedes pagar una parte y dejar el resto pendiente."><Plata valor={monto} cambia={setMonto} /></Campo><button className="btn" disabled={!monto || a.ocupado} onClick={() => pagar('banco')}>Pagué por banco</button><button className="btn sec" disabled={!monto || a.ocupado} onClick={() => pagar('caja')}>Con plata de la caja</button></>}
      {k.tipo !== 'factura' && k.iva > 0 && <p className="aviso num">Sin factura no se recuperan {p(k.iva)} de IVA. Ya están sumados al costo.</p>}
      <Fallo de={a.error} /></div></div>
    {edita && <ZonaBorrar que={`factura ${k.folio}`} ruta={'compras/' + k.id} listo={() => { cambio(); void refrescar(); cerrar(); }} nota={`Descuenta del stock lo que entró${k.pagado ? ' y deshace sus pagos' : ''}. Después puedes ingresarla de nuevo con el mismo folio.`} />}</Dialogo>;
}

type Prod = Producto & { por_caja?: number };
type Datos = { provs: Proveedor[]; productos: Prod[]; categorias: Categoria[] };
/** precio nulo: en un producto nuevo usa el propuesto; en uno que ya existe, no lo cambia. orig: cómo lo nombra el proveedor. */
type L = { k: string; producto_id: string | null; texto: string; orig: string; codigos: string[]; cat: string; kg: boolean; exento: boolean; adicional: number; n: string; caja: string; costo: string; precio: number | null };
type F = { proveedor: string; rut: string; tipo: Documento; folio: string; fecha: string; vence: string; con_iva: boolean; otros: number | null; total: number | null; acepta: number | null };
type Borrador = { id: string; f: F; ls: L[]; avisos: string[]; archivo: Blob | null };
type Entrada = { foto?: File; xml?: File; sii?: DocSii; seguir?: boolean };
const linea = (x: Partial<L> = {}): L => ({ k: crypto.randomUUID(), producto_id: null, texto: '', orig: '', codigos: [], cat: '', kg: false, exento: false, adicional: 0, n: '', caja: '1', costo: '', precio: null, ...x });
const coma = (n: number) => String(n).replace('.', ',');
const vacia = (l: L) => !l.texto.trim() && !l.costo && !l.n;
const deProducto = (x: Prod): Partial<L> => ({ producto_id: x.id, texto: x.nombre, kg: x.por_kilo, exento: x.exento, precio: null, caja: String(x.por_caja ?? 1) });
const nuevoBorrador = (): Borrador => ({ id: crypto.randomUUID(), avisos: [], archivo: null, ls: [linea()], f: { proveedor: '', rut: '', tipo: 'factura', folio: '', fecha: diaCL(), vence: '', con_iva: false, otros: null, total: null, acepta: null } });
const deRut = (provs: Proveedor[], rut: string) => (rut ? provs.find((x) => rutPlano(x.rut) === rutPlano(rut)) : undefined);
// El archivo va aparte: así cada letra que se escribe no vuelve a guardar la foto completa.
const olvidar = () => Promise.all([escribir('borrador-compra', null), escribir('borrador-compra-archivo', null)]);

/** Deja el formulario lo más lleno posible con lo que trae el documento. */
async function preparar(e: Entrada, d: Datos): Promise<Borrador> {
  const b = nuevoBorrador();
  if (e.seguir) {
    const [g, archivo] = await Promise.all([leer<Omit<Borrador, 'archivo'>>('borrador-compra'), leer<Blob>('borrador-compra-archivo')]);
    return g ? { ...g, archivo: archivo ?? null } : b;
  }
  if (e.foto) {
    const pdf = e.foto.type === 'application/pdf';
    b.archivo = pdf ? e.foto : await achicar(e.foto, 2200).catch(() => e.foto!);
    const t = pdf ? null : (await leerImagen(e.foto, ['PDF417']).catch(() => [])).map((x) => leerTimbre(x.text)).find(Boolean);
    if (t) {
      const v = deRut(d.provs, t.rut);
      Object.assign(b.f, { tipo: t.tipo, con_iva: t.tipo === 'boleta', rut: t.rut, proveedor: v?.nombre ?? '', folio: t.folio, fecha: t.fecha || b.f.fecha, total: t.total || null });
      b.avisos.push(`Del timbre se leyó folio, fecha, RUT y total.${v ? '' : ' Escribe el nombre del proveedor.'} Los productos los copias mirando la foto.`);
    } else b.avisos.push(pdf ? 'Del PDF no se pueden leer los datos. Si tienes el XML, súbelo y se llena todo solo.' : 'No se alcanzó a leer el timbre. Copia los datos mirando la foto.');
  }
  if (e.sii && !e.sii.xml) {
    const { tipo, folio, fecha: dia, rut, otros, total, proveedor } = e.sii;
    Object.assign(b.f, { tipo, folio, fecha: dia, rut, otros: otros || null, total, proveedor: deRut(d.provs, rut)?.nombre ?? proveedor.slice(0, 120) });
    b.avisos.push('El CSV del SII no trae los productos. Escríbelos mirando la factura, o vuelve y sube su XML.');
  }
  const doc = e.xml ?? (e.sii?.xml ? new File([e.sii.xml], 'factura.xml', { type: 'text/xml' }) : null);
  if (doc) {
    if (doc.size > 5e6) throw new Error('Ese archivo es demasiado grande para ser una factura.');
    const x = leerDte(textoXml(await doc.arrayBuffer())), v = deRut(d.provs, x.rut) ?? d.provs.find((y) => plano(y.nombre) === plano(x.proveedor));
    const eq = v ? await pedir<{ texto: string; producto_id: string; por_caja: number; adicional: number }[]>('GET', `/proveedores/${v.id}/equivalencias`) : [];
    b.archivo = doc; b.avisos = x.avisos;
    b.f = { proveedor: v?.nombre ?? x.proveedor.slice(0, 120), rut: x.rut, tipo: x.tipo, folio: x.folio, fecha: x.fecha || b.f.fecha, vence: x.vence, con_iva: x.con_iva, otros: x.otros || null, total: x.total || null, acepta: null };
    b.ls = x.lineas.map((l) => {
      const q = eq.find((y) => y.texto === plano(l.nombre)), codigos = l.codigos.map(normCodigo);
      const y = d.productos.find((z) => z.id === q?.producto_id) ?? d.productos.find((z) => z.codigos.some((c) => codigos.includes(c))) ?? d.productos.find((z) => plano(z.nombre) === plano(l.nombre));
      return linea({ texto: l.nombre.slice(0, 120), codigos, kg: l.kg, exento: l.exento, ...(y && deProducto(y)), adicional: l.adicional, orig: l.nombre.slice(0, 200), caja: String((y && q?.por_caja) || 1), n: coma(l.n), costo: coma(l.costo) });
    });
    if (!b.ls.length) b.ls = [linea()];
  }
  return b;
}

function Nueva({ entrada, compras, volver, lista }: { entrada: Entrada; compras: Compra[]; volver: () => void; lista: (id: string) => void }) {
  const provs = useDatos<Proveedor[]>('/proveedores'), prods = useDatos<{ productos: Prod[]; categorias: Categoria[] }>('/productos'), [b, setB] = useState<Borrador | null>(null), [error, setError] = useState('');
  const d = useMemo(() => (provs.datos && prods.datos ? { provs: provs.datos, ...prods.datos } : null), [provs.datos, prods.datos]);
  useEffect(() => { if (d && !b) preparar(entrada, d).then(setB, (e) => setError((e as Error).message)); }, [d]);
  if (d && b) return <Formulario d={d} b={b} compras={compras} volver={volver} lista={lista} />;
  return <><Cabecera titulo="Nueva compra" ayuda="Copia los datos del documento y revisa que sume lo mismo."><button className="btn sec" onClick={volver}>Volver</button></Cabecera>
    {error ? <Fallo de={error} /> : provs.error || prods.error ? <Espera d={provs.error ? provs : prods} /> : <p className="meta" role="status">{entrada.foto || entrada.xml ? 'Leyendo el documento…' : 'Cargando…'}</p>}</>;
}

function Formulario({ d, b, compras, volver, lista }: { d: Datos; b: Borrador; compras: Compra[]; volver: () => void; lista: (id: string) => void }) {
  // El mismo id en cada intento, incluso al retomar el borrador: si se corta la conexión, la compra no se registra dos veces.
  const { id, archivo } = b, [f, setF] = useState(b.f), [ls, setLs] = useState(b.ls), a = useAccion(), cerrada = useRef(false), otros = d.categorias.find((x) => plano(x.nombre) === 'otros')?.id ?? '';
  const pon = (x: Partial<F>) => setF((v) => ({ ...v, ...x })), cambia = (k: string, x: Partial<L>) => setLs((v) => v.map((l) => (l.k === k ? { ...l, ...x } : l)));
  useEffect(() => { if (archivo) void escribir('borrador-compra-archivo', archivo); }, [archivo]);
  useEffect(() => { if (!cerrada.current && (archivo || f.proveedor || f.folio || ls.some((l) => !vacia(l)))) void escribir('borrador-compra', { id, f, ls, avisos: b.avisos }); }, [f, ls]);
  const url = useMemo(() => (archivo?.type.startsWith('image/') ? URL.createObjectURL(archivo) : null), [archivo]);
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);

  const prov = deRut(d.provs, f.rut) ?? d.provs.find((x) => plano(x.nombre) === plano(f.proveedor)), folio = (x: string) => x.replace(/\s/g, '').replace(/^0+(?=.)/, '').toUpperCase();
  const repetida = !!prov && !!f.folio.trim() && compras.some((k) => k.id !== id && k.proveedor === prov.nombre && k.tipo === f.tipo && folio(k.folio) === folio(f.folio));
  const usadas = ls.filter((l) => !vacia(l)), catDe = (l: L) => l.cat || adivinaCategoria(l.texto, d.categorias) || otros;
  const k = calcularCompra(usadas.map((l) => ({ k: l.k, n: Math.round(decimal(l.n) * (l.kg ? 1000 : 1)), por_caja: l.kg ? 1 : Math.max(1, +l.caja || 1), costo_m: Math.round(decimal(l.costo) * 1000), por_kilo: l.kg, exento: l.exento, adicional: l.adicional ?? 0 })), { conIvaIncluido: f.con_iva, recuperaIva: f.tipo === 'factura', otros: f.otros ?? 0 });
  const total = f.total ?? k.total, dif = total - k.total, redondeo = Math.abs(dif) <= 2, nuevos = usadas.filter((l) => !l.producto_id).length;
  const propuesto = (l: L) => { const c = k.detalle.find((x) => x.k === l.k)?.costo_unit_m ?? 0, x = d.productos.find((y) => y.id === l.producto_id); return c ? precioPropuesto(c, x?.margen ?? d.categorias.find((y) => y.id === (x?.categoria_id ?? catDe(l)))?.margen ?? 0, l.exento) : 0; };

  const sumar = (nueva: L) => setLs((v) => {
    const i = v.findIndex((l) => (nueva.producto_id ? l.producto_id === nueva.producto_id : nueva.codigos.some((c) => l.codigos.includes(c))));
    return i >= 0 ? v.map((l, j) => (j === i && !l.kg ? { ...l, n: coma(decimal(l.n) + 1) } : l)) : [...v.filter((l) => !vacia(l)), nueva];
  });
  const porCodigo = async (codigo: string) => {
    const c = normCodigo(codigo), x = d.productos.find((y) => y.codigos.includes(c));
    if (x) return sumar(linea({ ...deProducto(x), n: x.por_kilo ? '' : '1' }));
    if (ls.some((l) => l.codigos.includes(c))) return sumar(linea({ codigos: [c] }));
    const r = await pedir<{ nombre: string | null }>('GET', '/productos/publico/' + encodeURIComponent(c)).catch(() => null);
    sumar(linea({ codigos: [c], texto: r?.nombre ?? '', n: '1' }));
  };
  useCodigo((c) => void porCodigo(c));
  const repetir = () => a.hacer(async () => {
    const ult = compras.find((x) => x.proveedor === prov!.nombre);
    if (!ult) throw new Error('Todavía no hay compras de ese proveedor.');
    const det = await pedir<Detalle>('GET', '/compras/' + ult.id);
    setLs(det.lineas.flatMap((l) => { const x = d.productos.find((y) => y.id === l.producto_id), n = l.por_kilo ? l.comprado / 1000 : l.comprado; return x ? [linea({ ...deProducto(x), n: coma(n), caja: String(l.por_caja), adicional: l.adicional, costo: coma(Math.round((l.total * 1000) / n) / 1000) })] : []; }));
    pon({ con_iva: false }); // los costos guardados son netos
  });
  const guardar = a.enviar(async () => {
    if (!usadas.length) throw new Error('Agrega al menos un producto.');
    ls.forEach((l, i) => {
      const mal = (que: string) => { throw new Error(`Producto ${i + 1}${l.texto.trim() ? ` (${l.texto.trim()})` : ''}: ${que}`); };
      if (vacia(l)) return;
      if (!l.texto.trim()) mal('falta el nombre.');
      if (!decimal(l.n)) mal('falta la cantidad.');
      if (!l.kg && !Number.isInteger(decimal(l.n))) mal('la cantidad debe ser un número entero, porque se vende por unidad.');
      if (!decimal(l.costo)) mal('falta el costo.');
      if (!l.producto_id && !(l.precio ?? propuesto(l))) mal('falta el precio de venta.');
    });
    // El SII redondea el IVA a su manera: hasta $2 no es un error de la persona.
    if (!redondeo && f.acepta !== dif) throw new Error(`El total no coincide por ${p(Math.abs(dif))}. Corrige un dato o acepta la diferencia.`);
    await pedir('POST', '/compras', { id, proveedor_id: prov?.id ?? null, proveedor: prov ? null : { nombre: f.proveedor.trim(), rut: f.rut.trim() }, tipo: f.tipo, folio: f.folio, fecha: f.fecha, vence: f.vence || null, con_iva: f.con_iva, otros: f.otros ?? 0, total_impreso: total, acepta_diferencia: dif !== 0,
      lineas: usadas.map((l, i) => ({ producto_id: l.producto_id, nuevo: l.producto_id ? null : { nombre: l.texto.trim(), categoria_id: catDe(l), por_kilo: l.kg, exento: l.exento, codigos: l.codigos }, texto: l.orig || l.texto.trim(), precio: l.producto_id ? l.precio : (l.precio ?? propuesto(l)), n: k.detalle[i].n, por_caja: k.detalle[i].por_caja, costo_m: k.detalle[i].costo_m, adicional: k.detalle[i].adicional })) });
    if (archivo) await pedir('PUT', `/compras/${id}/archivo`, archivo).catch((e) => { throw new Error('La compra quedó guardada, pero el documento no subió. Toca Guardar otra vez. ' + (e as Error).message); });
    cerrada.current = true;
    await olvidar();
    lista(id);
  });
  return <><Cabecera titulo="Nueva compra" ayuda="Se guarda todo junto: proveedor, productos, costos y stock."><BotonEscanear /><button className="btn sec" onClick={volver}>Volver</button></Cabecera>
    <form onSubmit={guardar} className={'compra' + (url ? ' dos' : '')}>{url && <div className="panel papelfoto"><img src={url} alt="Foto de la factura" /></div>}<div>
      {b.avisos.length > 0 && <div className="aviso" role="status">{b.avisos.map((x) => <p key={x}>{x}</p>)}</div>}
      <div className={'panel' + (b.avisos.length ? ' sep' : '')}><div className="t"><h2>La compra</h2><Q a="Los datos de arriba de la factura o boleta. Si no te dieron nada, elige Sin documento." /></div><div className="campos">
        <Campo de="Proveedor" pie={f.proveedor.trim() && !prov ? 'Proveedor nuevo. Se crea al guardar.' : undefined}><input className="campo" list="provs" required maxLength={120} autoComplete="off" value={f.proveedor} onChange={(e) => pon({ proveedor: e.target.value, ...(prov && deRut(d.provs, f.rut) ? { rut: '' } : {}) })} /></Campo>
        <datalist id="provs">{d.provs.map((x) => <option key={x.id} value={x.nombre} />)}</datalist>
        <Campo de="¿Con qué lo compraste?" ayuda="La factura permite recuperar el IVA. Con boleta o sin documento se pierde."><select className="campo" value={f.tipo} onChange={(e) => { const tipo = e.target.value as Documento; pon({ tipo, con_iva: tipo !== 'factura', ...(tipo === 'nada' ? { folio: '' } : {}) }); }}>{DOCUMENTOS.map((x) => <option key={x} value={x}>{NOMBRE_DOCUMENTO[x]}</option>)}</select></Campo>
        {f.tipo !== 'nada' && <Campo de="Folio" ayuda="El número del documento. Evita registrarlo dos veces."><input className="campo num" required maxLength={30} value={f.folio} onChange={(e) => pon({ folio: e.target.value })} /></Campo>}
        {f.proveedor.trim() && !prov && <Campo de="RUT (opcional)" ayuda="Con el RUT, la próxima factura se reconoce sola."><input className="campo num" maxLength={20} value={f.rut} onChange={(e) => pon({ rut: e.target.value })} /></Campo>}
        {f.tipo !== 'nada' && <Campo de="Los costos vienen"><select className="campo" value={f.con_iva ? 'c' : 's'} onChange={(e) => pon({ con_iva: e.target.value === 'c' })}><option value="s">Sin IVA</option><option value="c">Con IVA</option></select></Campo>}
        <Campo de="Fecha"><input className="campo" type="date" required value={f.fecha} onChange={(e) => pon({ fecha: e.target.value })} /></Campo>
        <Campo de="Vence (opcional)" ayuda="Si pones fecha, Inicio te avisa antes de que venza."><input className="campo" type="date" value={f.vence} onChange={(e) => pon({ vence: e.target.value })} /></Campo></div>
        {repetida && <p className="error" role="alert">Esa factura de {prov!.nombre} ya está registrada. Revisa el folio.</p>}</div>
      <div className="panel lineas"><div className="t"><h2>Lo que compraste</h2><Q a="Escribe o escanea. Si el producto no existe, se crea solo al guardar." />{prov && !usadas.length && compras.some((x) => x.proveedor === prov.nombre) && <button type="button" className="link fin" onClick={repetir}>Repetir compra anterior</button>}</div>
        {ls.map((l, i) => <Fila key={l.k} l={l} i={i} d={d} cat={catDe(l)} propuesto={propuesto(l)} det={k.detalle.find((x) => x.k === l.k)} cambia={(x) => cambia(l.k, x)} codigo={(c) => { setLs((v) => { const r = v.filter((y) => y.k !== l.k); return r.length ? r : [linea()]; }); void porCodigo(c); }} quitar={() => setLs((v) => (v.length > 1 ? v.filter((x) => x.k !== l.k) : [linea()]))} />)}
        <button type="button" className="btn sec sep" onClick={() => setLs((v) => [...v, linea()])}>Agregar otro producto</button></div>
      <div className="panel"><div className="t"><h2>Total</h2><Q a="Se calcula solo. Cámbialo solo si el documento dice otra cosa." /></div><div className="campos">
        <Campo de={f.tipo === 'nada' ? 'Total que pagaste' : 'Total del documento, con IVA'} pie={!k.total ? undefined : dif ? (redondeo ? `Coincide, con ${p(Math.abs(dif))} de redondeo.` : `Lo que ingresaste suma ${p(k.total)}.`) : 'Coincide con lo que ingresaste.'}><Plata valor={total || null} cambia={(n) => pon({ total: n })} /></Campo>
        <Campo de="Flete u otros impuestos" ayuda="Lo que suma aparte del neto y el IVA. No cambia el costo. El de bebidas y alcoholes va en cada producto."><Plata valor={f.otros} cambia={(n) => pon({ otros: n })} placeholder="$0" /></Campo></div>
        <p className="sep num">Neto {p(k.neto)}{k.exento ? ` · Exento ${p(k.exento)}` : ''} · IVA {p(k.iva)}{k.adicional ? ` · Impuesto adicional ${p(k.adicional)}` : ''} · <b>Total {p(k.total)}</b></p>
        {f.tipo !== 'factura' && k.iva > 0 && <p className="aviso sep num">Sin factura pierdes {p(k.iva)} de IVA. Se suma al costo de los productos.</p>}
        {!redondeo && k.total > 0 && <Chk de={`El documento dice ${p(Math.abs(dif))} ${dif > 0 ? 'más' : 'menos'}. Guardar igual`} ayuda="Queda anotado en la compra y en el historial." valor={f.acepta === dif} cambia={(x) => pon({ acepta: x ? dif : null })} />}
        {usadas.length > 0 && <p className="meta sep">Al guardar sube el stock{!prov && f.proveedor.trim() ? `, se crea el proveedor ${f.proveedor.trim()}` : ''}{nuevos ? ` y se ${nuevos === 1 ? 'crea 1 producto nuevo' : `crean ${nuevos} productos nuevos`}` : ''}.</p>}
        <Fallo de={a.error} /><button className="btn cobrar" disabled={a.ocupado || repetida}>{a.ocupado ? 'Guardando…' : 'Guardar compra'}</button></div></div></form></>;
}

function Fila({ l, i, d, cat, propuesto, det, cambia, codigo, quitar }: { l: L; i: number; d: Datos; cat: string; propuesto: number; det?: { cantidad: number; costo_unit_m: number }; cambia: (x: Partial<L>) => void; codigo: (c: string) => void; quitar: () => void }) {
  const [foco, setFoco] = useState(false), caja = useRef<HTMLDivElement>(null), x = d.productos.find((y) => y.id === l.producto_id), t = l.texto.trim();
  const ops = foco && t && !x ? d.productos.filter((y) => calza(y.nombre, t)).slice(0, 5) : [], u = l.kg ? ' /kg' : '', precio = l.precio ?? (x ? x.precio : propuesto);
  const elegir = (y: Prod) => { cambia({ ...deProducto(y), ...(l.orig ? { caja: l.caja } : {}) }); caja.current!.querySelector<HTMLInputElement>('[name=n]')!.focus(); };
  const gana = det?.costo_unit_m && precio ? utilidad(precio, det.costo_unit_m, l.exento) : null, numero = (s: string) => s.replace(/[^\d.,]/g, '');
  return <div className="lc" ref={caja}>
    <div className="busco" onFocus={() => setFoco(true)} onBlur={(e) => { if (e.currentTarget.contains(e.relatedTarget)) return; setFoco(false); const y = !x && t && d.productos.find((z) => plano(z.nombre) === plano(t)); if (y) cambia(deProducto(y)); }}>
      <Campo de={`Producto ${i + 1}`} pie={l.orig && plano(l.orig) !== plano(l.texto) ? `En la factura: ${l.orig}` : undefined}><input className="campo" value={l.texto} autoComplete="off" maxLength={120} onChange={(e) => cambia({ texto: e.target.value, producto_id: null, ...(x ? { precio: null, exento: false } : {}) })} onKeyDown={(e) => { if (e.key !== 'Enter') return; e.preventDefault(); if (/^\d{8,14}$/.test(t)) codigo(t); else if (ops.length === 1) elegir(ops[0]); }} /></Campo>
      {ops.length > 0 && <div className="sugs"><p className="meta">¿Es uno de estos?</p>{ops.map((y) => <button type="button" key={y.id} onMouseDown={(e) => e.preventDefault()} onClick={() => elegir(y)}>{y.nombre}<span className="num meta">{p(y.precio)}</span></button>)}</div>}</div>
    <Campo de={l.kg ? 'Kilos' : 'Cantidad'}><input className="campo num" name="n" inputMode="decimal" value={l.n} onChange={(e) => cambia({ n: e.target.value.replace('.', ',').replace(/[^\d,]/g, '') })} /></Campo>
    {l.kg ? <span /> : <Campo de="Un. por caja" ayuda={i ? undefined : 'Si compraste cajas, cuántas unidades trae cada una.'}><input className="campo num" inputMode="numeric" value={l.caja} onChange={(e) => cambia({ caja: e.target.value.replace(/\D/g, '').slice(0, 4) })} /></Campo>}
    <Campo de={l.kg ? 'Costo por kilo' : +l.caja > 1 ? 'Costo por caja' : 'Costo c/u'}><input className="campo num" inputMode="decimal" value={l.costo} onChange={(e) => cambia({ costo: numero(e.target.value) })} /></Campo>
    <p className="num der monto">{p(decimal(l.n) * decimal(l.costo))}</p><button type="button" className="btn sec" aria-label={`Quitar producto ${i + 1}`} onClick={quitar}>−</button>
    {!l.exento && (!!l.adicional || /bebida|cerveza|vino|licor|botiller/.test(plano(d.categorias.find((c) => c.id === (x?.categoria_id ?? cat))?.nombre ?? ''))) && <div className="mas"><Campo de="Impuesto adicional" ayuda={i ? undefined : 'Lo llevan bebidas y alcoholes. Sale en la factura como ILA o impuesto adicional. Sube el costo.'}><select className="campo" value={l.adicional ?? 0} onChange={(e) => cambia({ adicional: +e.target.value })}>{Object.entries(ADICIONALES).map(([v, n]) => <option key={v} value={v}>{n}</option>)}</select></Campo></div>}
    {x && <div className="mas num"><span className="meta">Lo vendes a {p(x.precio)}{u}{gana && l.precio == null && `, ganas ${pct(gana.margen)}`}{+l.caja > 1 && !l.kg && det ? ` · Entran ${det.cantidad} un.` : ''}</span>
      {l.precio != null ? <><span className="pil">Cambia a {p(l.precio)}{u}</span><button type="button" className="link" onClick={() => cambia({ precio: null })}>Deshacer</button></> : propuesto > x.precio && <button type="button" className="sube" onClick={() => cambia({ precio: propuesto })}>Cambiar a {p(propuesto)}{u}</button>}</div>}
    {!x && t && !ops.length && <div className="nuevo"><span className="pil">Producto nuevo</span> <Q a="Se crea al guardar la compra. Revisa categoría y precio." />{l.exento && <span className="meta"> Exento de IVA</span>}{l.codigos.length > 0 && <span className="meta num"> Código {l.codigos.join(', ')}</span>}
      <div className="g"><Campo de="Categoría"><select className="campo" required value={cat} onChange={(e) => cambia({ cat: e.target.value })}><option value="">Elige una</option>{d.categorias.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}</select></Campo>
        <Campo de="Se vende por"><select className="campo" value={l.kg ? 'kg' : 'un'} onChange={(e) => cambia({ kg: e.target.value === 'kg' })}><option value="un">Unidad</option><option value="kg">Kilo</option></select></Campo>
        <Campo de={'Precio con IVA' + (l.kg ? ', por kilo' : '')} pie={gana ? `Ganas ${p(gana.gana)}, ${pct(gana.margen)}` : 'Se propone solo al poner el costo.'}><Plata valor={precio || null} cambia={(n) => cambia({ precio: n })} /></Campo></div></div>}
    {!x && !t && l.codigos.length > 0 && <p className="mas aviso">El código {l.codigos[0]} es nuevo. Escribe cómo se llama.</p>}
  </div>;
}
export function FormProveedor({ de, cerrar, guardado }: { de?: Proveedor; cerrar: () => void; guardado: (id: string) => void }) {
  const [f, setF] = useState({ nombre: de?.nombre ?? '', rut: de?.rut ?? '', telefono: de?.telefono ?? '', dias_entrega: String(de?.dias_entrega ?? 2), dias_pedido: String(de?.dias_pedido ?? 7) }), a = useAccion(), c = (k: keyof typeof f) => ({ className: 'campo', value: f[k], onChange: (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value }) });
  return <Dialogo titulo={de ? de.nombre : 'Proveedor nuevo'} ayuda="A quién le compras. Solo el nombre es obligatorio." cerrar={cerrar}><form onSubmit={a.enviar(async () => { const r = await pedir(de ? 'PUT' : 'POST', '/proveedores' + (de ? '/' + de.id : ''), { ...f, dias_entrega: +f.dias_entrega, dias_pedido: Math.max(1, +f.dias_pedido) }); guardado(de?.id ?? r.id); })}><div className="campos">
    <Campo de="Nombre" ancho><input {...c('nombre')} required maxLength={120} autoFocus /></Campo><Campo de="RUT (opcional)"><input {...c('rut')} maxLength={20} /></Campo><Campo de="Teléfono (opcional)"><input {...c('telefono')} type="tel" maxLength={30} /></Campo>
    <Campo de="Días que demora en llegar" ayuda="Desde que pides hasta que entregan. Sirve para avisarte a tiempo."><input {...c('dias_entrega')} type="number" min={0} max={60} required /></Campo><Campo de="Cada cuántos días le pides" ayuda="Con esto se calcula cuánto conviene pedir."><input {...c('dias_pedido')} type="number" min={1} max={60} required /></Campo></div><Fallo de={a.error} /><button className="btn cobrar" disabled={a.ocupado}>Guardar</button></form>
    {de && <ZonaBorrar que={de.nombre} ruta={'proveedores/' + de.id} listo={() => guardado(de.id)} nota="Desaparece de la lista. Sus facturas quedan guardadas." />}</Dialogo>;
}
