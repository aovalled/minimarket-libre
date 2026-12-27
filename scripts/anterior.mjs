/** Pasa a la versión nueva los datos de la tienda ya instalada (nombre, base y fotos), sin arrastrar el resto de la configuración vieja. */
export function pasarDatos(viejo, nuevo) {
  const saca = (re) => re.exec(viejo)?.[1], nombre = saca(/"name"\s*:\s*"([\w-]+)"/), base = saca(/"database_name"\s*:\s*"([\w-]+)"/), id = saca(/"database_id"\s*:\s*"([\w-]+)"/), fotos = saca(/"id"\s*:\s*"([\w-]+)"/);
  if (!nombre || !base) throw new Error('No se encontraron los datos de tu tienda en wrangler-anterior.jsonc. Revisa que sea el archivo wrangler.jsonc de tu instalación.');
  return nuevo.replace(/"name"\s*:\s*"[\w-]+"/, `"name": "${nombre}"`).replace(/"database_name"\s*:\s*"[\w-]+"(\s*,\s*"database_id"\s*:\s*"[\w-]+")?/, `"database_name": "${base}"${id ? `, "database_id": "${id}"` : ''}`).replace(/("binding"\s*:\s*"FOTOS")(\s*,\s*"id"\s*:\s*"[\w-]+")?/, `$1${fotos ? `, "id": "${fotos}"` : ''}`);
}
