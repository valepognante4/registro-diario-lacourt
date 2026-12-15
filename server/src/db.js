import fs from "node:fs";
import path from "node:path";
import { backup, DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { HttpError, redondearMonto } from "./validate.js";

const BUSY_TIMEOUT_MS = 5000;
const RESPALDOS_A_CONSERVAR = 30;
const NOMBRE_RESPALDO = /^lacourt-\d{4}-\d{2}-\d{2}(?:-\d{6})?\.db$/;

const serverDir = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.resolve(serverDir, "../../data");

function rutaEnDisco() {
  const elegida = process.env.DB_PATH?.trim();
  const ruta = elegida ? path.resolve(elegida) : path.join(dataDir, "lacourt.db");
  const nombre = path.basename(ruta).toLowerCase();
  if (!ruta || nombre === ":memory:" || ruta.toLowerCase().includes("mode=memory")) {
    throw new Error("La base de la caja tiene que guardarse en un archivo en disco.");
  }
  return ruta;
}

export const rutaBase = rutaEnDisco();

fs.mkdirSync(path.dirname(rutaBase), { recursive: true });

const db = new DatabaseSync(rutaBase);

const modoDiario = db.prepare("PRAGMA journal_mode = WAL").get();
if (String(modoDiario?.journal_mode).toLowerCase() !== "wal") {
  throw new Error("No se pudo activar el modo WAL de la base de caja.");
}

db.exec(`
  PRAGMA busy_timeout = ${BUSY_TIMEOUT_MS};
  PRAGMA synchronous = FULL;

  CREATE TABLE IF NOT EXISTS movimientos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    fecha TEXT NOT NULL,
    hora TEXT NOT NULL,
    tipo TEXT NOT NULL CHECK (tipo IN ('ENTRADA', 'SALIDA')),
    categoria TEXT NOT NULL,
    detalle TEXT NOT NULL DEFAULT '',
    cliente_vehiculo TEXT NOT NULL DEFAULT '',
    medio_pago TEXT NOT NULL,
    monto REAL NOT NULL CHECK (monto >= 0)
  );

  CREATE INDEX IF NOT EXISTS idx_movimientos_fecha ON movimientos (fecha);
`);

const stmtListar = db.prepare(`
  SELECT id, fecha, hora, tipo, categoria, detalle, cliente_vehiculo, medio_pago, monto
  FROM movimientos
  WHERE fecha >= ? AND fecha <= ?
  ORDER BY fecha ASC, hora ASC, id ASC
`);

const stmtPorId = db.prepare(`
  SELECT id, fecha, hora, tipo, categoria, detalle, cliente_vehiculo, medio_pago, monto
  FROM movimientos
  WHERE id = ?
`);

const stmtInsertar = db.prepare(`
  INSERT INTO movimientos (
    fecha, hora, tipo, categoria, detalle, cliente_vehiculo, medio_pago, monto
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
`);

const stmtActualizar = db.prepare(`
  UPDATE movimientos
  SET fecha = ?, hora = ?, tipo = ?, categoria = ?, detalle = ?,
      cliente_vehiculo = ?, medio_pago = ?, monto = ?
  WHERE id = ?
`);

const stmtEliminar = db.prepare(`DELETE FROM movimientos WHERE id = ?`);

function fechaGuardada(fecha) {
  const match = /^(\d{4}-\d{2}-\d{2})$/.exec(String(fecha ?? "").trim());
  if (!match) throw new Error("La fecha guardada no es YYYY-MM-DD");
  return match[1];
}

function mapRow(row) {
  if (!row) return null;
  return {
    id: Number(row.id),
    fecha: typeof row.fecha === "string" ? row.fecha.slice(0, 10) : fechaGuardada(row.fecha),
    hora: row.hora,
    tipo: row.tipo,
    categoria: row.categoria,
    detalle: row.detalle,
    cliente_vehiculo: row.cliente_vehiculo,
    medio_pago: row.medio_pago,
    monto: redondearMonto(row.monto),
  };
}

export function listarMovimientos(desde, hasta) {
  return stmtListar.all(desde, hasta).map(mapRow);
}

function esErrorSqlite(error) {
  const codigo = String(error?.code ?? "");
  const mensaje = String(error?.message ?? "");
  return codigo.startsWith("ERR_SQLITE") || mensaje.includes("SQLITE_") || /sqlite/i.test(error?.name ?? "");
}

function errorDeEscritura(error) {
  if (error instanceof HttpError || !esErrorSqlite(error)) return error;
  const detalle = `${error?.code ?? ""} ${error?.message ?? ""}`;
  if (/BUSY|LOCKED|IOERR|FULL|READONLY|CANTOPEN|disk|locked|readonly/i.test(detalle)) {
    return new HttpError(500, "No se pudo guardar el movimiento en disco. Reintentá en unos segundos.");
  }
  return new HttpError(500, "No se pudo guardar el movimiento.");
}

function enTransaccion(accion) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const resultado = accion();
    db.exec("COMMIT");
    return resultado;
  } catch (error) {
    try {
      db.exec("ROLLBACK");
    } catch {
      // La transacción ya estaba cerrada.
    }
    throw errorDeEscritura(error);
  }
}

export function crearMovimiento(data) {
  return enTransaccion(() => {
    const result = stmtInsertar.run(
      fechaGuardada(data.fecha),
      data.hora,
      data.tipo,
      data.categoria,
      data.detalle,
      data.cliente_vehiculo,
      data.medio_pago,
      data.monto,
    );
    const guardado = mapRow(stmtPorId.get(Number(result.lastInsertRowid)));
    if (!guardado) throw new HttpError(500, "No se pudo guardar el movimiento.");
    return guardado;
  });
}

export function actualizarMovimiento(id, data) {
  return enTransaccion(() => {
    if (!stmtPorId.get(id)) return null;
    stmtActualizar.run(
      fechaGuardada(data.fecha),
      data.hora,
      data.tipo,
      data.categoria,
      data.detalle,
      data.cliente_vehiculo,
      data.medio_pago,
      data.monto,
      id,
    );
    const guardado = mapRow(stmtPorId.get(id));
    if (!guardado) throw new HttpError(500, "No se pudo guardar el movimiento.");
    return guardado;
  });
}

export function eliminarMovimiento(id) {
  return enTransaccion(() => stmtEliminar.run(id).changes > 0);
}

function marcaLocal(ahora = new Date()) {
  const mes = String(ahora.getMonth() + 1).padStart(2, "0");
  const dia = String(ahora.getDate()).padStart(2, "0");
  const hora = String(ahora.getHours()).padStart(2, "0");
  const minuto = String(ahora.getMinutes()).padStart(2, "0");
  const segundo = String(ahora.getSeconds()).padStart(2, "0");
  return {
    fecha: `${ahora.getFullYear()}-${mes}-${dia}`,
    hora: `${hora}${minuto}${segundo}`,
  };
}

function podarRespaldos(directorio) {
  const archivos = fs
    .readdirSync(directorio)
    .filter((nombre) => NOMBRE_RESPALDO.test(nombre))
    .map((nombre) => ({
      nombre,
      modificado: fs.statSync(path.join(directorio, nombre)).mtimeMs,
    }))
    .sort((a, b) => b.modificado - a.modificado);

  for (const viejo of archivos.slice(RESPALDOS_A_CONSERVAR)) {
    fs.rmSync(path.join(directorio, viejo.nombre), { force: true });
  }
}

export async function respaldarBase({ diario = false } = {}) {
  const directorio = path.join(path.dirname(rutaBase), "backups");
  fs.mkdirSync(directorio, { recursive: true });
  const marca = marcaLocal();
  const nombre = diario ? `lacourt-${marca.fecha}.db` : `lacourt-${marca.fecha}-${marca.hora}.db`;
  const destino = path.join(directorio, nombre);
  if (!NOMBRE_RESPALDO.test(nombre) || path.dirname(destino) !== directorio) {
    throw new Error("No se pudo preparar el respaldo.");
  }
  if (diario && fs.existsSync(destino)) return { nombre, creado: false };
  await backup(db, destino);
  podarRespaldos(directorio);
  return { nombre, creado: true };
}

let baseCerrada = false;

export function cerrarBase() {
  if (baseCerrada) return;
  baseCerrada = true;
  try {
    db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
  } catch {
    // Si el volcado falla, el diario WAL se recupera al abrir de nuevo.
  }
  try {
    db.close();
  } catch {
    // La conexión ya estaba cerrada.
  }
}
