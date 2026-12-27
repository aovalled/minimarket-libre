import { expect, test } from 'vitest';
import { calcularCompra } from '#domain';
import { leerDte, leerTimbre, rutPlano, textoXml } from './dte';

const dte = (tipo: number, totales: string, detalle: string, extra = '') => `<?xml version="1.0" encoding="ISO-8859-1"?><EnvioDTE xmlns="http://www.sii.cl/SiiDte"><DTE version="1.0"><Documento ID="F1"><Encabezado><IdDoc><TipoDTE>${tipo}</TipoDTE><Folio>123</Folio><FchEmis>2026-12-20</FchEmis><FchVenc>2027-01-20</FchVenc></IdDoc><Emisor><RUTEmisor>76000000-0</RUTEmisor><RznSoc>Lácteos &amp; Ñandú</RznSoc></Emisor><Receptor><RznSocRecep>Otra</RznSocRecep></Receptor><Totales>${totales}</Totales></Encabezado>${detalle}${extra}<TED version="1.0"><DD><F>999</F></DD></TED></Documento></DTE></EnvioDTE>`;
const item = (n: string, q: string, monto: number, mas = '') => `<Detalle><NroLinDet>1</NroLinDet><CdgItem><TpoCodigo>EAN13</TpoCodigo><VlrCodigo>7800000000011</VlrCodigo></CdgItem><CdgItem><TpoCodigo>INT1</TpoCodigo><VlrCodigo>A-1</VlrCodigo></CdgItem>${mas}<NmbItem>${n}</NmbItem><QtyItem>${q}</QtyItem><PrcItem>1</PrcItem><MontoItem>${monto}</MontoItem></Detalle>`;
const suma = (d: ReturnType<typeof leerDte>) => calcularCompra(d.lineas.map((l) => ({ n: l.kg ? l.n * 1000 : l.n, por_caja: 1, costo_m: Math.round(l.costo * 1000), por_kilo: l.kg, exento: l.exento, adicional: l.adicional })), { conIvaIncluido: d.con_iva, recuperaIva: d.tipo === 'factura', otros: d.otros }).total;

test('factura: datos, códigos, impuesto adicional y el total calza', () => {
  const xml = dte(33, '<MntNeto>10000</MntNeto><IVA>1900</IVA><ImptoReten><TipoImp>27</TipoImp><MontoImp>1000</MontoImp></ImptoReten><MntTotal>12900</MntTotal>', item('Leche 1 L', '7', 7000) + item('Queso', '2.5', 3000).replace('<PrcItem>', '<UnmdItem>Kg</UnmdItem><PrcItem>') + item('Regalo', '1', 0));
  const d = leerDte(textoXml(new Uint8Array([...xml].map((c) => c.charCodeAt(0))).buffer));
  expect(d).toMatchObject({ tipo: 'factura', folio: '123', fecha: '2026-12-20', vence: '2027-01-20', proveedor: 'Lácteos & Ñandú', rut: '76000000-0', otros: 1000, total: 12900, con_iva: false });
  expect(d.lineas).toEqual([{ nombre: 'Leche 1 L', n: 7, kg: false, exento: false, costo: 1000, adicional: 0, codigos: ['7800000000011'] }, { nombre: 'Queso', n: 2.5, kg: true, exento: false, costo: 1200, adicional: 0, codigos: ['7800000000011'] }]);
  expect(d.avisos).toHaveLength(1);
  expect(suma(d)).toBe(12900);
});
test('el impuesto adicional queda en su producto y sube su costo', () => {
  const con = (c: string) => `<CodImpAdic>${c}</CodImpAdic>`, d = leerDte(dte(33, '<MntNeto>3000</MntNeto><IVA>570</IVA><ImptoReten><TipoImp>271</TipoImp><MontoImp>180</MontoImp></ImptoReten><ImptoReten><TipoImp>18</TipoImp><MontoImp>50</MontoImp></ImptoReten><MntTotal>3800</MntTotal>', item('Bebida', '1', 1000, con('271')) + item('Carne', '1', 1000, con('18')) + item('Pan', '1', 1000)));
  expect([d.lineas.map((l) => l.adicional), d.otros, suma(d)]).toEqual([[180, 0, 0], 50, 3800]);
});
test('descuento global, exenta y boleta', () => {
  const g = leerDte(dte(33, '<MntNeto>9000</MntNeto><IVA>1710</IVA><MntTotal>10710</MntTotal>', item('A', '10', 10000), '<DscRcgGlobal><TpoMov>D</TpoMov><ValorDR>10</ValorDR></DscRcgGlobal>'));
  expect([g.lineas[0].costo, suma(g)]).toEqual([900, 10710]);
  const e = leerDte(dte(34, '<MntExe>5000</MntExe><MntTotal>5000</MntTotal>', item('Libro', '1', 5000)));
  expect([e.lineas[0].exento, suma(e)]).toEqual([true, 5000]);
  const m = leerDte(dte(33, '<MntNeto>1000</MntNeto><IVA>190</IVA><MntTotal>1190</MntTotal>', item('Con IVA', '1', 1190)).replace('</IdDoc>', '<MntBruto>1</MntBruto></IdDoc>'));
  expect([m.tipo, m.con_iva, suma(m)]).toEqual(['factura', true, 1190]);
  const b = leerDte(dte(39, '<MntTotal>1190</MntTotal>', item('Pan', '1', 1190)));
  expect([b.tipo, b.con_iva, suma(b)]).toEqual(['boleta', true, 1190]);
});
test('rechaza notas de crédito y archivos ajenos', () => {
  expect(() => leerDte(dte(61, '<MntTotal>1</MntTotal>', ''))).toThrow('nota de crédito');
  expect(() => leerDte('<html></html>')).toThrow('no es una factura');
});
test('timbre', () => {
  expect(leerTimbre('<TED version="1.0"><DD><RE>76000000-0</RE><TD>33</TD><F>123</F><FE>2026-12-20</FE><RR>1-9</RR><RSR>X</RSR><MNT>12900</MNT><IT1>Leche</IT1><CAF version="1.0"><DA><RE>76000000-0</RE><TD>33</TD></DA></CAF></DD></TED>')).toEqual({ tipo: 'factura', rut: '76000000-0', folio: '123', fecha: '2026-12-20', total: 12900 });
  expect(leerTimbre('hola')).toBeNull();
  expect(rutPlano('76.000.000-k')).toBe('76000000K');
});
