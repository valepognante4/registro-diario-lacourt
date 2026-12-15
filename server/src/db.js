import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { redondearMonto } from "./validate.js";

const serverDir = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.resolve(serverDir, "../../data");

export const rutaBase = process.env.DB_PATH
  ? path.resolve(process.env.DB_PATH)
  : path.join(dataDir, "lacourt.db");

fs.mkdirSync(path.dirname(rutaBase), { recursive: true });

const db = new DatabaseSync(rutaBase);

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA busy_timeout = 5000;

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

export function crearMovimiento(data) {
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
  return mapRow(stmtPorId.get(Number(result.lastInsertRowid)));
}

export function actualizarMovimiento(id, data) {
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
  return mapRow(stmtPorId.get(id));
}

export function eliminarMovimiento(id) {
  return stmtEliminar.run(id).changes > 0;
}
