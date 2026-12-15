import { cerrarBase, respaldarBase } from "../server/src/db.js";

try {
  const respaldo = await respaldarBase();
  console.log(`Respaldo creado: ${respaldo.nombre}`);
  console.log("Quedó en la carpeta backups, junto a la base de la caja.");
} finally {
  await cerrarBase();
}
