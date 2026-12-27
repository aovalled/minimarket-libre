import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import qrcode from 'qrcode-generator';
import { api } from './api';
import { conectar, desconectar, emitir, useCelular } from './codigo';
import { BARRAS, leerImagen } from './lector';
import { Dialogo, Fallo, Marca, Q, useAccion } from './ui';

const pitar = (() => { let a: AudioContext | null = null; return (bien = true) => { try { a ??= new AudioContext(); void a.resume(); const o = a.createOscillator(), g = a.createGain(); o.frequency.value = bien ? 1200 : 300; g.gain.value = 0.15; o.connect(g).connect(a.destination); o.start(); o.stop(a.currentTime + 0.09); } catch { /* sin sonido */ } navigator.vibrate?.(bien ? 60 : [60, 60, 60]); }; })();

/** Cámara que lee sin parar. El mismo producto se vuelve a leer cuando sale de la imagen y entra otra vez. */
function Camara({ leido }: { leido: (c: string) => void }) {
  const video = useRef<HTMLVideoElement>(null), [error, setError] = useState(''), f = useRef(leido);
  f.current = leido;
  useEffect(() => {
    let viva = true, flujo: MediaStream | null = null, reloj = 0, antes = '', visto = 0;
    const lona = document.createElement('canvas'), x = lona.getContext('2d', { willReadFrequently: true })!;
    const mirar = async () => {
      const v = video.current, capas = document.querySelectorAll('dialog[open]');
      if (v?.videoWidth && document.visibilityState === 'visible' && (!capas.length || capas[capas.length - 1].contains(v))) {
        // Solo el centro, donde está el marco: es más rápido y evita leer el producto de al lado.
        const w = v.videoWidth * 0.86, h = v.videoHeight * 0.5, k = Math.min(1, 1000 / w);
        lona.width = w * k; lona.height = h * k;
        x.drawImage(v, (v.videoWidth - w) / 2, (v.videoHeight - h) / 2, w, h, 0, 0, lona.width, lona.height);
        const r = await leerImagen(x.getImageData(0, 0, lona.width, lona.height), BARRAS).catch(() => []), c = r[0]?.text, t = performance.now();
        if (viva && c) { if (c !== antes || t - visto > 1200) { pitar(); f.current(c); } antes = c; visto = t; }
      }
      if (viva) reloj = window.setTimeout(mirar, 110);
    };
    void (async () => {
      try {
        if (!navigator.mediaDevices) throw new Error();
        flujo = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } } });
        if (!viva) return flujo.getTracks().forEach((y) => y.stop());
        video.current!.srcObject = flujo;
        await video.current!.play();
        void mirar();
      } catch { if (viva) setError('No pudimos usar la cámara. Dale permiso en el navegador o saca una foto del código.'); }
    })();
    return () => { viva = false; clearTimeout(reloj); flujo?.getTracks().forEach((y) => y.stop()); };
  }, []);
  const foto = async (a?: File) => { if (!a) return; const c = (await leerImagen(a, BARRAS).catch(() => []))[0]?.text; if (c) { setError(''); pitar(); f.current(c); } else { pitar(false); setError('No se ve bien el código. Acércate, con luz, y saca otra foto.'); } };
  return <><div className="visor"><video ref={video} playsInline muted aria-label="Lo que ve la cámara" /><span /></div><Fallo de={error} />
    <label className="btn sec sep">Sacar foto del código<input type="file" accept="image/*" capture="environment" className="oculto" onChange={(e) => { void foto(e.target.files?.[0]); e.target.value = ''; }} /></label></>;
}

export function BotonEscanear() {
  const e = useCelular(), [ver, setVer] = useState(false);
  return <><button type="button" className={'btn sec escan' + (e === 'listo' ? ' on' : '')} onClick={() => setVer(true)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3M8 8v8M12 8v8M16 8v8" /></svg>{e === 'listo' ? 'Celular conectado' : 'Escanear'}</button>{ver && <Escanear cerrar={() => setVer(false)} />}</>;
}
function Escanear({ cerrar }: { cerrar: () => void }) {
  const e = useCelular(), [modo, setModo] = useState<'celular' | 'camara'>(() => (matchMedia('(pointer: coarse)').matches ? 'camara' : 'celular')), [url, setUrl] = useState(''), [ultimo, setUltimo] = useState(''), a = useAccion();
  const nuevo = useCallback(() => a.hacer(async () => setUrl(await conectar())), []); // eslint-disable-line
  useEffect(() => { if (modo === 'celular' && e !== 'listo' && !url) void nuevo(); }, [modo]); // eslint-disable-line
  // Al llegar la primera lectura del celular, se ve la pantalla de atrás.
  useEffect(() => { if (modo === 'camara') return; addEventListener('ml-codigo', cerrar); return () => removeEventListener('ml-codigo', cerrar); });
  // El código QR dura 2 minutos: se renueva solo mientras nadie lo lea.
  useEffect(() => { if (e !== 'esperando' || !url) return; const t = setTimeout(() => void nuevo(), 110_000); return () => clearTimeout(t); }, [e, url, nuevo]);
  return <Dialogo titulo="Escanear" ayuda="Usa tu celular como lector, o la cámara de este equipo." cerrar={cerrar}><div className="tabs"><button aria-pressed={modo === 'celular'} onClick={() => setModo('celular')}>Conectar otro celular</button><button aria-pressed={modo === 'camara'} onClick={() => setModo('camara')}>Usar esta cámara</button></div>
    {modo === 'camara' ? <><Camara leido={(c) => { setUltimo(c); emitir(c); }} /><p className="sep num" role="status">{ultimo ? `Leído: ${ultimo}` : 'Pon el código de barra dentro del marco.'}</p></>
      : e === 'listo' ? <><p className="ult" role="status">Tu celular está conectado.</p><p className="sep">Cada código que leas aparece en la pantalla que tengas abierta aquí.</p><div className="fila sep"><button className="btn x" onClick={cerrar}>Listo, a escanear</button><button className="btn sec" onClick={() => void desconectar().then(nuevo)}>Conectar otro</button><button className="btn sec" onClick={() => void desconectar().then(cerrar)}>Desconectar</button></div></>
        : <div className="qr">{url && <Qr de={url} />}<ol><li>Abre la cámara de tu celular.</li><li>Apunta a este código y toca el enlace.</li><li>Acepta usar la cámara y escanea.</li></ol></div>}
    <Fallo de={a.error} />{a.error && <button className="btn sec sep" onClick={() => void nuevo()}>Probar de nuevo</button>}</Dialogo>;
}
function Qr({ de }: { de: string }) {
  const [n, d] = useMemo(() => { const q = qrcode(0, 'M'); q.addData(de); q.make(); const n = q.getModuleCount(); let d = ''; for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x} ${y}h1v1h-1z`; return [n, d] as const; }, [de]);
  return <svg viewBox={`-3 -3 ${n + 6} ${n + 6}`} role="img" aria-label="Código QR para conectar el celular" data-url={de}><rect x="-3" y="-3" width={n + 6} height={n + 6} fill="#fff" /><path d={d} fill="#10291b" shapeRendering="crispEdges" /></svg>;
}

/** Pantalla del celular. No abre sesión: su llave solo sirve para mandar códigos a esta caja. */
export function Celular({ codigo }: { codigo: string }) {
  const [llave, setLlave] = useState(() => sessionStorage.getItem('llave') ?? ''), [error, setError] = useState(''), [aviso, setAviso] = useState(''), [leidos, setLeidos] = useState<{ n: number; codigo: string; que: string }[]>([]), n = useRef(0);
  const vincular = async () => {
    // El toque del botón también habilita el sonido y la cámara.
    pitar();
    try { const r = await api('POST', '/celular/vincular', { codigo }); sessionStorage.setItem('llave', r.llave); setLlave(r.llave); history.replaceState(null, '', '#escaner='); } catch (e) { setError((e as Error).message); }
  };
  useEffect(() => { if (llave && codigo) { sessionStorage.removeItem('llave'); setLlave(''); } }, []); // eslint-disable-line
  useEffect(() => { if (!llave) return; let w: { release(): Promise<void> } | null = null; void navigator.wakeLock?.request('screen').then((x) => (w = x), () => {}); return () => void w?.release(); }, [llave]);
  const enviar = async (c: string) => {
    const i = ++n.current, pon = (que: string) => setLeidos((l) => [{ n: i, codigo: c, que }, ...l.filter((x) => x.n !== i)].slice(0, 6));
    pon('Enviando…');
    try { const r = await api('POST', '/celular/leer', { llave, codigo: c }); pon(r.nombre ?? 'Producto nuevo, sigue en la caja'); setAviso(''); } catch (e) {
      pitar(false); pon('No se envió'); setAviso((e as Error).message);
      if ((e as { estado?: number }).estado === 401) { sessionStorage.removeItem('llave'); setLlave(''); setError((e as Error).message); }
    }
  };
  if (!llave) return <main className="entrar"><form onSubmit={(e) => { e.preventDefault(); void vincular(); }}><div className="l"><Marca /></div><div className="c"><h1>Usar como lector</h1>{error || !codigo ? <Fallo de={error || 'Vuelve a leer el código QR que muestra la caja.'} /> : <><p>Este celular va a leer códigos de barra y mandarlos a la caja.</p><button className="btn cobrar">Conectar</button></>}</div></form></main>;
  return <main className="celu"><div className="t"><h1>Escanea</h1><Q a="Pon el código dentro del marco. Se envía solo a la caja." /></div><Camara leido={(c) => void enviar(c)} /><Fallo de={aviso} />
    <ul aria-live="polite">{leidos.map((x) => <li key={x.n}><b>{x.que}</b><span className="meta num">{x.codigo}</span></li>)}{!leidos.length && <li className="meta">Lo que leas aparece aquí y en la caja.</li>}</ul></main>;
}
