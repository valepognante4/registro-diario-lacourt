const API = "";

let tokenSesion = "";
let alPerderSesion = () => {};

export function alCerrarSesion(aviso) {
  alPerderSesion = aviso;
}

function encabezados(body, token = tokenSesion) {
  const headers = {};
  if (body) headers["Content-Type"] = "application/json";
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

async function request(path, { method = "GET", body, signal, token } = {}) {
  let response;
  try {
    response = await fetch(`${API}${path}`, {
      method,
      signal,
      credentials: "same-origin",
      cache: "no-store",
      headers: encabezados(body, token === undefined ? tokenSesion : token),
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (error) {
    if (error.name === "AbortError") throw error;
    throw new Error("No hay conexión con el servidor de la caja.");
  }

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401 && path !== "/api/sesion") alPerderSesion();
    throw new Error(data.error || "No se pudo completar la operación");
  }
  return data;
}

export async function obtenerSesion() {
  return Boolean(tokenSesion);
}

export async function ingresar(clave) {
  const data = await request("/api/sesion", { method: "POST", body: { clave } });
  tokenSesion = data.token || "";
  if (!tokenSesion) throw new Error("No se pudo abrir la sesión.");
  return data;
}

export async function cerrarSesion() {
  const token = tokenSesion;
  tokenSesion = "";
  if (!token) return;
  await request("/api/sesion", { method: "DELETE", token });
}

export function obtenerCatalogo(signal) {
  return request("/api/catalogo", { signal });
}

export function obtenerDia(fecha, signal) {
  return request(`/api/movimientos?fecha=${encodeURIComponent(fecha)}`, { signal });
}

function conFechaElegida(movimiento) {
  const fecha = String(movimiento.fecha ?? "").trim();
  return { ...movimiento, fecha: fecha.slice(0, 10) };
}

export function crearMovimiento(movimiento) {
  return request("/api/movimientos", { method: "POST", body: conFechaElegida(movimiento) });
}

export function actualizarMovimiento(id, movimiento) {
  return request(`/api/movimientos/${id}`, { method: "PUT", body: conFechaElegida(movimiento) });
}

export function eliminarMovimiento(id) {
  return request(`/api/movimientos/${id}`, { method: "DELETE" });
}
