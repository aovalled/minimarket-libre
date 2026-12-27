import { useTienda } from './tienda';
import { Marca } from './ui';

/** El saludo de quien hizo el sistema. Sale una vez, al crear la tienda, y se puede releer en Más. */
export function Bienvenida({ boton, cerrar }: { boton: string; cerrar: () => void }) {
  const { yo } = useTienda();
  return <dialog id="hola" aria-labelledby="hm" ref={(d) => { if (d && !d.open) { d.showModal(); d.querySelector('h1')?.focus(); } }} onCancel={(e) => { e.preventDefault(); cerrar(); }}>
    <div className="l"><Marca /></div>
    <div className="c"><div className="txt"><h1 id="hm" tabIndex={-1}>¡Hola, {yo?.nombre}!</h1>
      <p>Estoy muy feliz de que uses este punto de venta en tu negocio. Esto partió porque quería ayudar a mi mamá, y me llena de orgullo que ahora pueda ayudar a más familias a lo largo de Chile.</p>
      <p>Si lo usas todos los días, te va a ayudar a tener tu negocio en orden y, con el tiempo, ojalá también a tener menos tareas.</p>
      <p><b>De emprendedor a emprendedor:</b> a veces hay días duros. Yo sé lo que cuesta levantar un negocio propio todos los días. No bajes los brazos: los momentos difíciles pasan, y somos nosotros quienes salimos adelante.</p>
      <p>Mucho éxito. ¡Espero que la rompas en ventas todos los días!</p>
      <p>Un abrazo, <b>Andrés</b></p>
      <p><i>Si algo no te funciona o se te ocurre una mejora, escríbeme por Instagram a <b>@andresovallediaz</b>. Y si quieres ayudarme, sígueme y sube una historia usando el sistema.</i></p></div>
      <div className="pies"><button className="btn lima" onClick={cerrar}>{boton}</button><a className="ig" href="https://www.instagram.com/andresovallediaz/" target="_blank" rel="noopener">Instagram: @andresovallediaz</a></div></div></dialog>;
}
