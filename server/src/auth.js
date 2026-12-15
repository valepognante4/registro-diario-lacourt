import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const COOKIE = "lacourt_sesion";
const INTENTOS_MAX = 5;
const VENTANA_MS = 15 * 60 * 1000;
const SESION_MS = 12 * 60 * 60 * 1000;

const sesiones = new Map();
const fallos = new Map();

export function cargarEntorno() {
  const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
  const archivo = path.join(raiz, ".env");
  if (!fs.existsSync(archivo)) return;
  for (const linea of fs.readFileSync(archivo, "utf8").split(/\r?\n/)) {
    const limpia = linea.trim();
    if (!limpia || limpia.startsWith("#")) continue;
    const corte = limpia.indexOf("=");
    if (corte <= 0) continue;
    const nombre = limpia.slice(0, corte).trim();
    let valor = limpia.slice(corte + 1).trim();
    if (
      (valor.startsWith('"') && valor.endsWith('"')) ||
      (valor.startsWith("'") && valor.endsWith("'"))
    ) {
      valor = valor.slice(1, -1);
    }
    if (process.env[nombre] == null || process.env[nombre] === "") {
      process.env[nombre] = valor;
    }
  }
}

export function exigirClaveConfigurada() {
  const clave = process.env.APP_ACCESS_KEY ?? "";
  if (clave.length < 8) {
    console.error("Falta APP_ACCESS_KEY en .env (mínimo 8 caracteres). La caja no arranca sin clave.");
    process.exit(1);
  }
}

function origenDe(req) {
  const remoto = req.socket?.remoteAddress ?? "";
  const local = remoto === "127.0.0.1" || remoto === "::1" || remoto === "::ffff:127.0.0.1";
  if (local) {
    const reenviado = String(req.headers["x-forwarded-for"] ?? "")
      .split(",")[0]
      .trim();
    if (reenviado) return reenviado;
  }
  return remoto || "desconocido";
}

function minutosDeBloqueo(origen) {
  const estado = fallos.get(origen);
  if (!estado || estado.hasta <= Date.now()) return 0;
  return Math.max(1, Math.ceil((estado.hasta - Date.now()) / 60000));
}

function registrarFallo(origen) {
  const ahora = Date.now();
  const estado = fallos.get(origen) ?? { marcas: [], hasta: 0 };
  if (estado.hasta > ahora) return;
  estado.marcas = estado.marcas.filter((marca) => ahora - marca < VENTANA_MS);
  estado.marcas.push(ahora);
  if (estado.marcas.length >= INTENTOS_MAX) {
    estado.hasta = ahora + VENTANA_MS;
    estado.marcas = [];
  }
  fallos.set(origen, estado);
}

function claveValida(ingresada) {
  const esperada = Buffer.from(process.env.APP_ACCESS_KEY ?? "", "utf8");
  const recibida = Buffer.from(String(ingresada ?? ""), "utf8");
  if (recibida.length !== esperada.length) {
    crypto.timingSafeEqual(esperada, esperada);
    return false;
  }
  return crypto.timingSafeEqual(recibida, esperada);
}

export function tokenDe(req) {
  const bruto = req.headers.cookie ?? "";
  for (const parte of bruto.split(";")) {
    const [nombre, ...resto] = parte.trim().split("=");
    if (nombre === COOKIE) return resto.join("=");
  }
  return "";
}

export function tieneSesion(req) {
  const token = tokenDe(req);
  if (!token) return false;
  const vence = sesiones.get(token);
  if (!vence || vence <= Date.now()) {
    sesiones.delete(token);
    return false;
  }
  return true;
}

export function intentarIngreso(req, clave) {
  const origen = origenDe(req);
  const minutos = minutosDeBloqueo(origen);
  if (minutos) {
    return {
      status: 429,
      error: `Demasiados intentos fallidos. Probá de nuevo en ${minutos} minutos.`,
    };
  }
  if (!claveValida(clave)) {
    registrarFallo(origen);
    const bloqueado = minutosDeBloqueo(origen);
    if (bloqueado) {
      return {
        status: 429,
        error: `Demasiados intentos fallidos. Probá de nuevo en ${bloqueado} minutos.`,
      };
    }
    return { status: 401, error: "La clave no es correcta." };
  }
  fallos.delete(origen);
  const token = crypto.randomBytes(32).toString("hex");
  sesiones.set(token, Date.now() + SESION_MS);
  return { status: 200, token };
}

export function cerrarToken(token) {
  if (token) sesiones.delete(token);
}

export function cookieSesion(token) {
  const maxAge = Math.floor(SESION_MS / 1000);
  return `${COOKIE}=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}`;
}

export function cookieCerrada() {
  return `${COOKIE}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`;
}
