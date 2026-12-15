import fs from "node:fs";
import path from "node:path";
import { createClient } from "@libsql/client";
import { fileURLToPath, pathToFileURL } from "node:url";
import { cargarEntorno } from "./auth.js";
import { HttpError, redondearMonto } from "./validate.js";

cargarEntorno();

const BUSY_TIMEOUT_MS = 5000;
const RESPALDOS_A_CONSERVAR = 30;
const NOMBRE_RESPALDO = /^lacourt-\d{4}-\d{2}-\d{2}(?:-\d{6})?\.db$/;

const SQL_ESQUEMA = `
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
`;

const SQL_COLUMNAS = `id, fecha, hora, tipo, categoria, detalle, cliente_vehiculo, medio_pago, monto`;

const SQL_LISTAR = `
  SELECT ${SQL_COLUMNAS}
  FROM movimientos
  WHERE fecha >= ? AND fecha <= ?
  ORDER BY fecha ASC, hora ASC, id ASC
`;

const SQL_POR_ID = `
  SELECT ${SQL_COLUMNAS}
  FROM movimientos
  WHERE id = ?
`;

const SQL_INSERTAR = `
  INSERT INTO movimientos (
    fecha, hora, tipo, categoria, detalle, cliente_vehiculo, medio_pago, monto
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  RETURNING ${SQL_COLUMNAS}
`;

const SQL_ACTUALIZAR = `
  UPDATE movimientos
  SET fecha = ?, hora = ?, tipo = ?, categoria = ?, detalle = ?,
      cliente_vehiculo = ?, medio_pago = ?, monto = ?
  WHERE id = ?
`;

const SQL_ELIMINAR = `DELETE FROM movimientos WHERE id = ?`;

const SQL_TODO = `
  SELECT ${SQL_COLUMNAS}
  FROM movimientos
  ORDER BY id ASC
`;

const SQL_COPIAR = `
  INSERT INTO movimientos (
    id, fecha, hora, tipo, categoria, detalle, cliente_vehiculo, medio_pago, monto
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
`;

const serverDir = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.resolve(serverDir, "../../data");

const urlTurso = process.env.TURSO_DATABASE_URL?.trim() ?? "";
const tokenTurso = process.env.TURSO_AUTH_TOKEN?.trim() ?? "";

if (Boolean(urlTurso) !== Boolean(tokenTurso)) {
  throw new Error("Para usar Turso hacen falta TURSO_DATABASE_URL y TURSO_AUTH_TOKEN.");
}

export const origenBase = urlTurso ? "turso" : "sqlite";

function rutaEnDisco() {
  const elegida = process.env.DB_PATH?.trim();
  const ruta = elegida ? path.resolve(elegida) : path.join(dataDir, "lacourt.db");
  const nombre = path.basename(ruta).toLowerCase();
  if (!ruta || nombre === ":memory:" || ruta.toLowerCase().includes("mode=memory")) {
    throw new Error("La base de la caja tiene que guardarse en un archivo en disco.");
  }
  return ruta;
}

function urlPublica(url) {
  try {
    const limpia = new URL(url);
    limpia.searchParams.delete("authToken");
    limpia.username = "";
    limpia.password = "";
    return limpia.toString();
  } catch {
    return url.split("?")[0];
  }
}

if (origenBase === "turso" && /:memory:|mode=memory/i.test(urlTurso)) {
  throw new Error("La base de la caja tiene que guardarse en un archivo en disco.");
}

export const rutaBase = origenBase === "turso" ? urlPublica(urlTurso) : rutaEnDisco();

if (origenBase === "sqlite") {
  fs.mkdirSync(path.dirname(rutaBase), { recursive: true });
}

const client = origenBase === "turso"
  ? createClient({ url: urlTurso, authToken: tokenTurso, intMode: "number" })
  : createClient({
      url: pathToFileURL(rutaBase).href,
      intMode: "number",
      timeout: BUSY_TIMEOUT_MS,
    });

let inicio = null;

export function prepararBase() {
  if (!inicio) inicio = iniciar();
  return inicio;
}

async function iniciar() {
  if (origenBase === "sqlite") {
    const modo = await client.execute("PRAGMA journal_mode = WAL");
    const fila = modo.rows[0];
    const valor = String(fila?.journal_mode ?? fila?.[0] ?? "").toLowerCase();
    if (valor !== "wal") {
      throw new Error("No se pudo activar el modo WAL de la base de caja.");
    }
    await client.execute(`PRAGMA busy_timeout = ${BUSY_TIMEOUT_MS}`);
    await client.execute("PRAGMA synchronous = FULL");
  }
  await client.executeMultiple(SQL_ESQUEMA);
}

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

function esErrorSqlite(error) {
  const codigo = String(error?.code ?? "");
  const mensaje = String(error?.message ?? "");
  const nombre = String(error?.name ?? "");
  return codigo.startsWith("ERR_SQLITE")
    || codigo.startsWith("SQLITE_")
    || mensaje.includes("SQLITE_")
    || /sqlite|libsql/i.test(nombre);
}

function errorDeEscritura(error) {
  if (error instanceof HttpError || !esErrorSqlite(error)) return error;
  const detalle = `${error?.code ?? ""} ${error?.message ?? ""}`;
  if (/BUSY|LOCKED|IOERR|FULL|READONLY|CANTOPEN|disk|locked|readonly/i.test(detalle)) {
    return new HttpError(500, "No se pudo guardar el movimiento en disco. Reintentá en unos segundos.");
  }
  return new HttpError(500, "No se pudo guardar el movimiento.");
}

async function enTransaccion(accion) {
  await prepararBase();
  const tx = await client.transaction("write");
  try {
    const resultado = await accion(tx);
    await tx.commit();
    return resultado;
  } catch (error) {
    try {
      await tx.rollback();
    } catch {
      // La transacción ya estaba cerrada.
    }
    throw errorDeEscritura(error);
  } finally {
    tx.close();
  }
}

export async function listarMovimientos(desde, hasta) {
  await prepararBase();
  const resultado = await client.execute({ sql: SQL_LISTAR, args: [desde, hasta] });
  return resultado.rows.map(mapRow);
}

export async function crearMovimiento(data) {
  return enTransaccion(async (tx) => {
    const resultado = await tx.execute({
      sql: SQL_INSERTAR,
      args: [
        fechaGuardada(data.fecha),
        data.hora,
        data.tipo,
        data.categoria,
        data.detalle,
        data.cliente_vehiculo,
        data.medio_pago,
        data.monto,
      ],
    });
    const guardado = mapRow(resultado.rows[0]);
    if (!guardado) throw new HttpError(500, "No se pudo guardar el movimiento.");
    return guardado;
  });
}

export async function actualizarMovimiento(id, data) {
  return enTransaccion(async (tx) => {
    const existente = await tx.execute({ sql: SQL_POR_ID, args: [id] });
    if (existente.rows.length === 0) return null;
    await tx.execute({
      sql: SQL_ACTUALIZAR,
      args: [
        fechaGuardada(data.fecha),
        data.hora,
        data.tipo,
        data.categoria,
        data.detalle,
        data.cliente_vehiculo,
        data.medio_pago,
        data.monto,
        id,
      ],
    });
    const guardado = mapRow((await tx.execute({ sql: SQL_POR_ID, args: [id] })).rows[0]);
    if (!guardado) throw new HttpError(500, "No se pudo guardar el movimiento.");
    return guardado;
  });
}

export async function eliminarMovimiento(id) {
  return enTransaccion(async (tx) => {
    const resultado = await tx.execute({ sql: SQL_ELIMINAR, args: [id] });
    return Number(resultado.rowsAffected) > 0;
  });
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

async function filasCompletas() {
  await prepararBase();
  const tx = await client.transaction("read");
  try {
    const resultado = await tx.execute(SQL_TODO);
    await tx.commit();
    return resultado.rows.map(mapRow);
  } catch (error) {
    try {
      await tx.rollback();
    } catch {
      // La transacción ya estaba cerrada.
    }
    throw error;
  } finally {
    tx.close();
  }
}

async function escribirCopia(destino, filas) {
  const copia = createClient({ url: pathToFileURL(destino).href, intMode: "number" });
  try {
    await copia.executeMultiple(SQL_ESQUEMA);
    if (filas.length === 0) return;
    await copia.batch(
      filas.map((fila) => ({
        sql: SQL_COPIAR,
        args: [
          fila.id,
          fila.fecha,
          fila.hora,
          fila.tipo,
          fila.categoria,
          fila.detalle,
          fila.cliente_vehiculo,
          fila.medio_pago,
          fila.monto,
        ],
      })),
      "write",
    );
  } finally {
    copia.close();
  }
}

export async function respaldarBase({ diario = false } = {}) {
  const directorio = origenBase === "turso"
    ? path.join(dataDir, "backups")
    : path.join(path.dirname(rutaBase), "backups");
  fs.mkdirSync(directorio, { recursive: true });
  const marca = marcaLocal();
  const nombre = diario ? `lacourt-${marca.fecha}.db` : `lacourt-${marca.fecha}-${marca.hora}.db`;
  const destino = path.join(directorio, nombre);
  if (!NOMBRE_RESPALDO.test(nombre) || path.dirname(destino) !== directorio) {
    throw new Error("No se pudo preparar el respaldo.");
  }
  if (diario && fs.existsSync(destino)) return { nombre, creado: false };
  const filas = await filasCompletas();
  try {
    await escribirCopia(destino, filas);
  } catch (error) {
    fs.rmSync(destino, { force: true });
    throw error;
  }
  podarRespaldos(directorio);
  return { nombre, creado: true };
}

let baseCerrada = false;

export async function cerrarBase() {
  if (baseCerrada) return;
  baseCerrada = true;
  if (origenBase === "sqlite") {
    try {
      await client.execute("PRAGMA wal_checkpoint(TRUNCATE)");
    } catch {
      // Si el volcado falla, el diario WAL se recupera al abrir de nuevo.
    }
  }
  try {
    client.close();
  } catch {
    // La conexión ya estaba cerrada.
  }
}
