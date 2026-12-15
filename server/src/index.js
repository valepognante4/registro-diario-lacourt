import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  cargarEntorno,
  cookieCerrada,
  cerrarToken,
  exigirClaveConfigurada,
  intentarIngreso,
  tieneSesion,
  tokenDe,
} from "./auth.js";
import { CATEGORIAS, MEDIOS_PAGO, TIPOS } from "./constants.js";
import {
  actualizarMovimiento,
  cerrarBase,
  crearMovimiento,
  eliminarMovimiento,
  listarMovimientos,
  origenBase,
  prepararBase,
  respaldarBase,
  rutaBase,
} from "./db.js";
import { HttpError, normalizarMovimiento, parseRango, resumir } from "./validate.js";

cargarEntorno();
exigirClaveConfigurada();

const enProduccion = process.env.NODE_ENV === "production";
const PORT = Number(process.env.PORT) || 3000;
const HOST = enProduccion ? "0.0.0.0" : "127.0.0.1";
const distDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../client/dist");

const tiposEstaticos = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
  ".webmanifest": "application/manifest+json",
};

function archivoPublico(urlPath) {
  let decoded;
  try {
    decoded = decodeURIComponent(urlPath);
  } catch {
    return null;
  }
  const absoluto = path.resolve(distDir, decoded.replace(/^\/+/, ""));
  const raiz = distDir.endsWith(path.sep) ? distDir : `${distDir}${path.sep}`;
  if (absoluto !== distDir && !absoluto.startsWith(raiz)) return null;
  return absoluto;
}

function enviarArchivo(res, req, archivo) {
  const datos = fs.readFileSync(archivo);
  const ext = path.extname(archivo).toLowerCase();
  res.writeHead(200, {
    "Content-Type": tiposEstaticos[ext] || "application/octet-stream",
    "Content-Length": datos.length,
    "Cache-Control": ext === ".html" ? "no-cache" : "public, max-age=3600",
  });
  res.end(req.method === "HEAD" ? undefined : datos);
}

function servirFrontend(req, res, urlPath) {
  if (!enProduccion || (req.method !== "GET" && req.method !== "HEAD")) return false;
  if (urlPath === "/api" || urlPath.startsWith("/api/")) return false;

  const pedido = archivoPublico(urlPath);
  if (!pedido) return false;

  let archivo = null;
  try {
    archivo = fs.statSync(pedido).isDirectory() ? path.join(pedido, "index.html") : pedido;
    if (!fs.existsSync(archivo)) archivo = null;
  } catch {
    archivo = null;
  }

  if (!archivo) {
    if (path.extname(urlPath)) return false;
    const indice = path.join(distDir, "index.html");
    if (!fs.existsSync(indice)) return false;
    archivo = indice;
  }

  enviarArchivo(res, req, archivo);
  return true;
}

function corsHeaders(req) {
  const headers = {
    "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    Vary: "Origin",
  };
  const origin = req.headers.origin;
  if (origin && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
  }
  return headers;
}

function send(res, req, status, body, extra) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    ...corsHeaders(req),
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(payload),
    "Cache-Control": "no-store",
    ...extra,
  });
  res.end(payload);
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;

    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > 1_000_000) {
        reject(new HttpError(413, "El cuerpo de la solicitud es demasiado grande"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on("end", () => {
      if (chunks.length === 0) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch {
        reject(new HttpError(400, "El cuerpo no es JSON válido"));
      }
    });

    req.on("error", () => {
      reject(new HttpError(400, "No se pudo leer la solicitud"));
    });
  });
}

const server = http.createServer(async (req, res) => {
  try {
    if (req.method === "OPTIONS") {
      res.writeHead(204, corsHeaders(req));
      res.end();
      return;
    }

    const url = new URL(req.url ?? "/", `http://${HOST}`);
    const path = url.pathname.replace(/\/+$/, "") || "/";

    if (req.method === "GET" && path === "/api/health") {
      send(res, req, 200, { ok: true, servicio: "registro-diario-lacourt" });
      return;
    }

    if (req.method === "GET" && path === "/api/sesion") {
      if (!tieneSesion(req)) throw new HttpError(401, "Tenés que ingresar para usar la caja.");
      send(res, req, 200, { ok: true });
      return;
    }

    if (req.method === "POST" && path === "/api/sesion") {
      const cuerpo = await readJson(req);
      const resultado = intentarIngreso(req, cuerpo.clave);
      if (resultado.status === 200) {
        send(res, req, 200, { ok: true, token: resultado.token }, { "Set-Cookie": cookieCerrada() });
        return;
      }
      send(res, req, resultado.status, { error: resultado.error });
      return;
    }

    if (req.method === "DELETE" && path === "/api/sesion") {
      cerrarToken(tokenDe(req));
      send(res, req, 200, { ok: true }, { "Set-Cookie": cookieCerrada() });
      return;
    }

    if (path.startsWith("/api/") && !tieneSesion(req)) {
      throw new HttpError(401, "Tenés que ingresar para usar la caja.");
    }

    if (req.method === "GET" && path === "/api/catalogo") {
      send(res, req, 200, {
        tipos: TIPOS,
        categorias: CATEGORIAS,
        mediosPago: MEDIOS_PAGO,
      });
      return;
    }

    if (req.method === "GET" && path === "/api/movimientos") {
      const rango = parseRango(url.searchParams);
      const movimientos = await listarMovimientos(rango.desde, rango.hasta);
      send(res, req, 200, {
        desde: rango.desde,
        hasta: rango.hasta,
        movimientos,
        resumen: resumir(movimientos),
      });
      return;
    }

    if (req.method === "POST" && path === "/api/movimientos") {
      const movimiento = await crearMovimiento(normalizarMovimiento(await readJson(req)));
      send(res, req, 201, movimiento);
      return;
    }

    const idMatch = path.match(/^\/api\/movimientos\/(\d+)$/);
    if (idMatch) {
      const id = Number(idMatch[1]);

      if (req.method === "PUT") {
        const movimiento = await actualizarMovimiento(id, normalizarMovimiento(await readJson(req)));
        if (!movimiento) throw new HttpError(404, "Movimiento no encontrado");
        send(res, req, 200, movimiento);
        return;
      }

      if (req.method === "DELETE") {
        if (!(await eliminarMovimiento(id))) throw new HttpError(404, "Movimiento no encontrado");
        send(res, req, 200, { ok: true, id });
        return;
      }
    }

    if (servirFrontend(req, res, path)) return;

    throw new HttpError(404, "Ruta no encontrada");
  } catch (error) {
    const status = error instanceof HttpError ? error.status : 500;
    if (!(error instanceof HttpError)) console.error(error);
    if (!res.headersSent) {
      send(res, req, status, {
        error: error instanceof HttpError ? error.message : "Error interno",
      });
    }
  }
});

async function apagar() {
  server.close();
  await cerrarBase();
  process.exit(0);
}

process.on("SIGINT", apagar);
process.on("SIGTERM", apagar);

server.on("error", (error) => {
  if (error.code === "EADDRINUSE") {
    console.error(`El puerto ${PORT} ya está en uso.`);
  } else {
    console.error(error);
  }
  cerrarBase().finally(() => process.exit(1));
});

await prepararBase();

server.listen(PORT, HOST, () => {
  console.log("Registro diario Lacourt");
  console.log(`API en http://${HOST}:${PORT}`);
  console.log(origenBase === "turso" ? `Base Turso: ${rutaBase}` : `Base SQLite: ${rutaBase}`);
  respaldarBase({ diario: true })
    .then((respaldo) => {
      if (respaldo.creado) console.log(`Respaldo del día listo: ${respaldo.nombre}`);
    })
    .catch(() => {
      console.error("No se pudo crear el respaldo del día. La caja sigue guardando en la base principal.");
    });
});
