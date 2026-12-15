import { useEffect, useMemo, useRef, useState } from "react";
import logo from "./assets/lacourt-logo.png";
import {
  actualizarMovimiento,
  alCerrarSesion,
  cerrarSesion,
  crearMovimiento,
  eliminarMovimiento,
  obtenerCatalogo,
  obtenerDia,
  obtenerSesion,
} from "./api.js";
import Acceso from "./Acceso.jsx";
import { exportarCsv, exportarExcel } from "./exportar.js";
import {
  CATEGORIAS,
  FECHA_MAX,
  FECHA_MIN,
  MEDIOS_PAGO,
  desplazarFecha,
  fechaHoy,
  formatFechaCorta,
  formatFechaNav,
  formatFechaNavCorta,
  avisoTopeMonto,
  filtrarMonto,
  filtrarTexto,
  formatMonto,
  formatPesos,
  horaAhora,
  mensajeFecha,
  mensajeMonto,
  parseMonto,
} from "./formato.js";

const AVISO_DESCRIPCION = "Completá el detalle o el cliente / vehículo.";

const RESUMEN_VACIO = {
  totalEntradas: 0,
  totalSalidas: 0,
  balanceNeto: 0,
  cantidad: 0,
};

const FILTROS = [
  { id: "venta", etiqueta: "Venta de auto", coincide: (categoria) => categoria === "Venta de auto" },
  { id: "transferencia", etiqueta: "Transferencia de auto", coincide: (categoria) => categoria === "Transferencia de auto" },
  { id: "taller", etiqueta: "Taller", coincide: (categoria) => categoria.toLowerCase().includes("taller") },
];

function formularioInicial() {
  return {
    tipo: "ENTRADA",
    categoria: CATEGORIAS[0],
    detalle: "",
    cliente_vehiculo: "",
    medio_pago: MEDIOS_PAGO[0],
    monto: "",
    fecha: fechaHoy(),
    hora: horaAhora(),
  };
}

function leerFecha(event) {
  const campo = event.currentTarget?.elements?.namedItem("fechaRegistro");
  const valor = campo && "value" in campo ? String(campo.value).trim() : "";
  const validity = campo && "validity" in campo ? campo.validity : null;
  if (validity?.badInput || validity?.rangeUnderflow || validity?.rangeOverflow) {
    return { fecha: valor, problema: "El año tiene que estar entre 2020 y 2030." };
  }
  return { fecha: valor, problema: mensajeFecha(valor) };
}

function Icono({ children }) {
  return (
    <svg className="icono" viewBox="0 0 16 16" aria-hidden="true">
      {children}
    </svg>
  );
}

function cantidadTexto(cantidad, uno, varios) {
  return `${cantidad} ${cantidad === 1 ? uno : varios}`;
}

export default function App() {
  const hoy = fechaHoy();
  const [fecha, setFecha] = useState(hoy);
  const [categorias, setCategorias] = useState(CATEGORIAS);
  const [mediosPago, setMediosPago] = useState(MEDIOS_PAGO);
  const [dia, setDia] = useState(null);
  const [cargando, setCargando] = useState(true);
  const [errorCarga, setErrorCarga] = useState("");
  const [form, setForm] = useState(formularioInicial);
  const [errorForm, setErrorForm] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [eliminandoId, setEliminandoId] = useState(null);
  const [busqueda, setBusqueda] = useState("");
  const [filtro, setFiltro] = useState("");
  const [editando, setEditando] = useState(null);
  const [errorEdicion, setErrorEdicion] = useState("");
  const [guardandoEdicion, setGuardandoEdicion] = useState(false);
  const [confirmacion, setConfirmacion] = useState(null);
  const [verMovimientos, setVerMovimientos] = useState(false);
  const [menuAcciones, setMenuAcciones] = useState(false);
  const [sesion, setSesion] = useState("revisando");
  const confirmacionRef = useRef(null);

  useEffect(() => {
    alCerrarSesion(() => setSesion("no"));
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    obtenerSesion(controller.signal)
      .then((ok) => {
        if (!controller.signal.aborted) setSesion(ok ? "ok" : "no");
      })
      .catch((error) => {
        if (error.name === "AbortError") return;
        setSesion("no");
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (sesion !== "ok") return undefined;
    const controller = new AbortController();
    obtenerCatalogo(controller.signal)
      .then((catalogo) => {
        if (catalogo.categorias?.length) setCategorias(catalogo.categorias);
        if (catalogo.mediosPago?.length) setMediosPago(catalogo.mediosPago);
      })
      .catch((error) => {
        if (error.name === "AbortError") return;
      });
    return () => controller.abort();
  }, [sesion]);

  useEffect(() => {
    if (sesion !== "ok") return undefined;
    const controller = new AbortController();
    setCargando(true);
    setErrorCarga("");
    setDia(null);
    obtenerDia(fecha, controller.signal)
      .then((data) => {
        setDia(data);
        setCargando(false);
      })
      .catch((error) => {
        if (error.name === "AbortError") return;
        setDia(null);
        setErrorCarga(error.message);
        setCargando(false);
      });
    return () => controller.abort();
  }, [fecha, sesion]);

  useEffect(() => {
    if (!editando) return undefined;
    function onKey(event) {
      if (event.key === "Escape" && !guardandoEdicion && !confirmacionRef.current) {
        setEditando(null);
        setErrorEdicion("");
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [editando, guardandoEdicion]);

  useEffect(() => {
    if (!confirmacion) return undefined;
    function onKey(event) {
      if (event.key !== "Escape") return;
      responderConfirmacion(false);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [confirmacion]);

  useEffect(() => {
    if (!menuAcciones) return undefined;
    function onKey(event) {
      if (event.key === "Escape") setMenuAcciones(false);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [menuAcciones]);

  async function recargar() {
    const data = await obtenerDia(fecha);
    setDia(data);
    setErrorCarga("");
  }

  function actualizarCampo(campo, valor) {
    setForm((actual) => ({ ...actual, [campo]: valor }));
  }

  async function onSubmit(event) {
    event.preventDefault();
    if (guardando) return;
    const { fecha: fechaRegistro, problema: problemaFecha } = leerFecha(event);
    const problemaMonto = mensajeMonto(form.monto);
    const monto = parseMonto(form.monto);
    if (!form.categoria || !form.medio_pago) {
      setErrorForm("Completá categoría y medio de pago.");
      return;
    }
    if (problemaMonto) {
      setErrorForm(avisoTopeMonto(form.monto) ? "" : problemaMonto);
      return;
    }
    if (!form.hora) {
      setErrorForm("Indicá la fecha y la hora del movimiento.");
      return;
    }
    if (problemaFecha) {
      if (fechaRegistro && mensajeFecha(fechaRegistro)) {
        actualizarCampo("fecha", fechaRegistro);
        setErrorForm("");
      } else {
        setErrorForm(problemaFecha);
      }
      return;
    }
    const detalle = filtrarTexto(form.detalle).trim();
    const cliente = filtrarTexto(form.cliente_vehiculo).trim();
    if (!detalle && !cliente) {
      setErrorForm(AVISO_DESCRIPCION);
      return;
    }
    setErrorForm("");
    if (fechaRegistro !== hoy) {
      const aceptado = await pedirConfirmacion({
        titulo: "Registrar en otra fecha",
        texto: `Se va a guardar el ${formatFechaNav(fechaRegistro)}, no en el día de hoy.`,
        aceptar: "Registrar igual",
        cancelar: "Cancelar",
      });
      if (!aceptado) return;
    }

    setGuardando(true);
    setErrorForm("");
    try {
      await crearMovimiento({
        fecha: fechaRegistro,
        hora: form.hora,
        tipo: form.tipo,
        categoria: form.categoria,
        detalle,
        cliente_vehiculo: cliente,
        medio_pago: form.medio_pago,
        monto,
      });
      setForm((actual) => ({
        ...actual,
        detalle: "",
        cliente_vehiculo: "",
        monto: "",
        fecha: fechaHoy(),
        hora: horaAhora(),
      }));
      if (fechaRegistro === fecha) await recargar();
      else setFecha(fechaRegistro);
    } catch (error) {
      setErrorForm(error.message);
    } finally {
      setGuardando(false);
    }
  }

  function abrirEdicion(movimiento) {
    setErrorEdicion("");
    setEditando({
      id: movimiento.id,
      tipo: movimiento.tipo,
      categoria: movimiento.categoria,
      detalle: movimiento.detalle,
      cliente_vehiculo: movimiento.cliente_vehiculo,
      medio_pago: movimiento.medio_pago,
      monto: formatMonto(movimiento.monto),
      fecha: movimiento.fecha,
      hora: movimiento.hora,
    });
  }

  function actualizarEdicion(campo, valor) {
    setEditando((actual) => (actual ? { ...actual, [campo]: valor } : actual));
  }

  async function guardarEdicion(event) {
    event.preventDefault();
    if (!editando) return;
    const problemaMonto = mensajeMonto(editando.monto);
    const monto = parseMonto(editando.monto);
    if (!editando.categoria || !editando.medio_pago) {
      setErrorEdicion("Completá categoría y medio de pago.");
      return;
    }
    if (problemaMonto) {
      setErrorEdicion(avisoTopeMonto(editando.monto) ? "" : problemaMonto);
      return;
    }
    if (guardandoEdicion) return;
    const { fecha: fechaElegida, problema: problemaFecha } = leerFecha(event);
    if (problemaFecha) {
      if (fechaElegida && mensajeFecha(fechaElegida)) {
        actualizarEdicion("fecha", fechaElegida);
        setErrorEdicion("");
      } else {
        setErrorEdicion(problemaFecha);
      }
      return;
    }
    if (!editando.hora) {
      setErrorEdicion("Indicá la fecha y la hora del movimiento.");
      return;
    }
    const detalle = filtrarTexto(editando.detalle).trim();
    const cliente = filtrarTexto(editando.cliente_vehiculo).trim();
    if (!detalle && !cliente) {
      setErrorEdicion(AVISO_DESCRIPCION);
      return;
    }
    setErrorEdicion("");
    if (fechaElegida !== hoy) {
      const aceptado = await pedirConfirmacion({
        titulo: "Guardar en otra fecha",
        texto: `Se va a guardar el ${formatFechaNav(fechaElegida)}, no en el día de hoy.`,
        aceptar: "Guardar igual",
        cancelar: "Cancelar",
      });
      if (!aceptado) return;
    }

    setGuardandoEdicion(true);
    try {
      await actualizarMovimiento(editando.id, {
        fecha: fechaElegida,
        hora: editando.hora,
        tipo: editando.tipo,
        categoria: editando.categoria,
        detalle,
        cliente_vehiculo: cliente,
        medio_pago: editando.medio_pago,
        monto,
      });
      setEditando(null);
      await recargar();
    } catch (error) {
      setErrorEdicion(error.message);
    } finally {
      setGuardandoEdicion(false);
    }
  }

  function pedirConfirmacion(opciones) {
    return new Promise((resolve) => {
      const pendiente = { ...opciones, resolver: resolve };
      confirmacionRef.current = pendiente;
      setConfirmacion(pendiente);
    });
  }

  function responderConfirmacion(aceptado) {
    const pendiente = confirmacionRef.current;
    confirmacionRef.current = null;
    setConfirmacion(null);
    pendiente?.resolver(aceptado);
  }

  async function quitar(id) {
    const aceptado = await pedirConfirmacion({
      titulo: "Eliminar movimiento",
      texto: "¿Eliminar este movimiento del día?",
      aceptar: "Eliminar",
      cancelar: "Cancelar",
      peligro: true,
    });
    if (!aceptado) return;
    setEliminandoId(id);
    setErrorCarga("");
    try {
      await eliminarMovimiento(id);
      await recargar();
    } catch (error) {
      setErrorCarga(error.message);
    } finally {
      setEliminandoId(null);
    }
  }

  const fechaFormulario = form.fecha || hoy;
  const problemaFechaForm = mensajeFecha(fechaFormulario);
  const problemaFechaEdicion = editando ? mensajeFecha(editando.fecha) : "";
  const avisoMontoForm = avisoTopeMonto(form.monto);
  const avisoMontoEdicion = editando ? avisoTopeMonto(editando.monto) : "";
  const resumen = dia?.resumen ?? RESUMEN_VACIO;
  const movimientos = dia?.movimientos ?? [];
  const cuando = fecha === hoy ? "hoy" : "en el día";

  const filtrados = useMemo(() => {
    const texto = busqueda.trim().toLowerCase();
    const filtroActivo = FILTROS.find((item) => item.id === filtro);
    return movimientos.filter((movimiento) => {
      if (filtroActivo && !filtroActivo.coincide(movimiento.categoria)) return false;
      if (!texto) return true;
      const contenido = [movimiento.detalle, movimiento.cliente_vehiculo, movimiento.medio_pago, movimiento.categoria]
        .join(" ")
        .toLowerCase();
      return contenido.includes(texto);
    });
  }, [movimientos, busqueda, filtro]);

  const ingresos = movimientos.filter((movimiento) => movimiento.tipo === "ENTRADA").length;
  const egresos = movimientos.filter((movimiento) => movimiento.tipo === "SALIDA").length;
  const notaBalance =
    resumen.balanceNeto > 0 ? "nota-positiva" : resumen.balanceNeto < 0 ? "nota-negativa" : "nota-neutra";
  const textoBalance =
    resumen.balanceNeto > 0
      ? `+${formatPesos(resumen.balanceNeto)} positivo`
      : resumen.balanceNeto < 0
        ? `${formatPesos(resumen.balanceNeto)} negativo`
        : "En cero";

  const mensajeVacio = cargando
    ? "Buscando movimientos…"
    : movimientos.length === 0
      ? fecha === hoy
        ? "Sin movimientos registrados hoy."
        : "Sin movimientos registrados en este día."
      : "Ningún movimiento coincide con la búsqueda.";

  async function salir() {
    setMenuAcciones(false);
    try {
      await cerrarSesion();
    } catch {
      // Igual se bloquea la pantalla.
    }
    setSesion("no");
  }

  function fila(movimiento) {
    const entrada = movimiento.tipo === "ENTRADA";
    return {
      fecha: formatFechaCorta(movimiento.fecha),
      monto: `${entrada ? "+" : "−"}${formatPesos(movimiento.monto)}`,
      claseMonto: entrada ? "num monto-entrada" : "num monto-salida",
    };
  }

  if (sesion !== "ok") {
    return sesion === "revisando" ? (
      <main className="acceso-pagina">
        <p className="acceso-espera">Abriendo la caja…</p>
      </main>
    ) : (
      <Acceso onIngreso={() => setSesion("ok")} />
    );
  }

  return (
    <div className={verMovimientos ? "pagina vista-movimientos" : "pagina"}>
      <header className="encabezado">
        <div className="marca">
          <img className="logo" src={logo} alt="Lacourt Automotores" />
          <p className="marca-texto">
            Registro diario
            <br />
            de caja
          </p>
        </div>

        <button type="button" className="boton-linea boton-salir-movil" onClick={salir}>
          Salir
        </button>

        <div className="menu-movil">
          <button
            type="button"
            className={menuAcciones ? "menu-hamburguesa abierto" : "menu-hamburguesa"}
            aria-label={menuAcciones ? "Cerrar menú" : "Abrir menú"}
            aria-expanded={menuAcciones}
            aria-controls="menu-exportar"
            onClick={() => setMenuAcciones((abierto) => !abierto)}
          >
            <Icono>
              {menuAcciones ? (
                <path d="M4 4 12 12M12 4 4 12" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
              ) : (
                <path d="M2.5 4.5h11M2.5 8h11M2.5 11.5h11" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
              )}
            </Icono>
          </button>
          {menuAcciones ? (
            <>
              <button type="button" className="menu-fondo" aria-label="Cerrar menú" onClick={() => setMenuAcciones(false)} />
              <div id="menu-exportar" className="menu-panel" role="menu">
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    exportarCsv(fecha, movimientos);
                    setMenuAcciones(false);
                  }}
                  disabled={movimientos.length === 0}
                >
                  <Icono>
                    <path d="M8 2.5v7M5.5 7 8 9.5 10.5 7M3.5 12.5h9" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                  </Icono>
                  Exportar CSV
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    exportarExcel(fecha, movimientos);
                    setMenuAcciones(false);
                  }}
                  disabled={movimientos.length === 0}
                >
                  <Icono>
                    <path d="M8 2.5v7M5.5 7 8 9.5 10.5 7M3.5 12.5h9" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                  </Icono>
                  Exportar Excel
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={salir}
                >
                  Salir
                </button>
              </div>
            </>
          ) : null}
        </div>

        <div className="nav-fecha">
          <button
            type="button"
            className="boton-nav"
            aria-label="Día anterior"
            disabled={Boolean(mensajeFecha(desplazarFecha(fecha, -1)))}
            onClick={() => {
              const destino = desplazarFecha(fecha, -1);
              if (!mensajeFecha(destino)) setFecha(destino);
            }}
          >
            <Icono>
              <path d="M10 3.5 5.5 8 10 12.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
            </Icono>
          </button>
          <label className="fecha-pill">
            <Icono>
              <rect x="2.5" y="3.5" width="11" height="10" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
              <path d="M2.5 6.5h11M5.5 2.5v2M10.5 2.5v2" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            </Icono>
            <span className="fecha-larga">{formatFechaNav(fecha)}</span>
            <span className="fecha-corta">{formatFechaNavCorta(fecha)}</span>
            <input
              type="date"
              value={fecha}
              min={FECHA_MIN}
              max={FECHA_MAX}
              aria-label="Elegir fecha"
              onChange={(event) => {
                const valor = event.target.value;
                if (valor && !mensajeFecha(valor)) setFecha(valor);
              }}
            />
          </label>
          <button
            type="button"
            className="boton-nav"
            aria-label="Día siguiente"
            disabled={Boolean(mensajeFecha(desplazarFecha(fecha, 1)))}
            onClick={() => {
              const destino = desplazarFecha(fecha, 1);
              if (!mensajeFecha(destino)) setFecha(destino);
            }}
          >
            <Icono>
              <path d="M6 3.5 10.5 8 6 12.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
            </Icono>
          </button>
          <button type="button" className="boton-linea" onClick={() => setFecha(hoy)} disabled={fecha === hoy}>
            Hoy
          </button>
        </div>

        <div className="acciones">
          <button type="button" className="boton-linea" onClick={() => exportarCsv(fecha, movimientos)} disabled={movimientos.length === 0}>
            <Icono>
              <path d="M8 2.5v7M5.5 7 8 9.5 10.5 7M3.5 12.5h9" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
            </Icono>
            Exportar CSV
          </button>
          <button type="button" className="boton-linea" onClick={() => exportarExcel(fecha, movimientos)} disabled={movimientos.length === 0}>
            <Icono>
              <path d="M8 2.5v7M5.5 7 8 9.5 10.5 7M3.5 12.5h9" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
            </Icono>
            Exportar Excel
          </button>
          <button type="button" className="boton-linea" onClick={salir}>
            Salir
          </button>
        </div>
      </header>

      {errorCarga ? (
        <p className="aviso" role="alert">
          {errorCarga}
        </p>
      ) : null}

      <section className="metricas" aria-label="Totales del día">
        <article className="metrica">
          <p className="metrica-etiqueta">Entradas</p>
          <p className={resumen.totalEntradas > 0 ? "metrica-monto monto-entrada" : "metrica-monto"}>
            {cargando && !dia ? "…" : formatPesos(resumen.totalEntradas)}
          </p>
          <p className="metrica-nota">{cargando && !dia ? "Calculando" : `+${cantidadTexto(ingresos, "ingreso", "ingresos")} ${cuando}`}</p>
        </article>
        <article className="metrica">
          <p className="metrica-etiqueta">Salidas</p>
          <p className={resumen.totalSalidas > 0 ? "metrica-monto monto-salida" : "metrica-monto"}>
            {cargando && !dia ? "…" : formatPesos(resumen.totalSalidas)}
          </p>
          <p className="metrica-nota">{cargando && !dia ? "Calculando" : cantidadTexto(egresos, "egreso", "egresos") + ` ${cuando}`}</p>
        </article>
        <article className="metrica">
          <p className="metrica-etiqueta">Balance</p>
          <p className="metrica-monto">{cargando && !dia ? "…" : formatPesos(resumen.balanceNeto)}</p>
          <p className={notaBalance}>{cargando && !dia ? "Calculando" : textoBalance}</p>
        </article>
        <article className="metrica">
          <p className="metrica-etiqueta">Operaciones</p>
          <p className="metrica-monto">{cargando && !dia ? "…" : resumen.cantidad}</p>
          <p className="metrica-nota">{cargando && !dia ? "Calculando" : `${cantidadTexto(resumen.cantidad, "movimiento", "movimientos")} ${cuando}`}</p>
        </article>
      </section>

      <button
        type="button"
        className="boton-ver-dia"
        onClick={() => {
          setVerMovimientos(true);
          window.scrollTo({ top: 0, behavior: "smooth" });
        }}
      >
        Ver los movimientos del día ({movimientos.length})
      </button>

      <div className="cuerpo">
        <section className="panel panel-alta">
          <h2>Nuevo movimiento</h2>
          <p className="panel-ayuda">
            {problemaFechaForm
              ? "Elegí una fecha entre 2020 y 2030."
              : fechaFormulario === hoy
                ? "Se registra en el día de hoy."
                : `Se registra el ${formatFechaNav(fechaFormulario)}.`}
          </p>
          <form className="formulario" onSubmit={onSubmit} noValidate>
            <div className="campo-tipo">
              <span id="etiqueta-tipo">Tipo</span>
              <div className="tipos" role="group" aria-labelledby="etiqueta-tipo">
                <button
                  type="button"
                  className={form.tipo === "ENTRADA" ? "tipo tipo-entrada" : "tipo"}
                  aria-pressed={form.tipo === "ENTRADA"}
                  onClick={() => actualizarCampo("tipo", "ENTRADA")}
                >
                  Entrada
                </button>
                <button
                  type="button"
                  className={form.tipo === "SALIDA" ? "tipo tipo-salida" : "tipo"}
                  aria-pressed={form.tipo === "SALIDA"}
                  onClick={() => actualizarCampo("tipo", "SALIDA")}
                >
                  Salida
                </button>
              </div>
            </div>

            <label className="campo">
              <span>Categoría</span>
              <select value={form.categoria} onChange={(event) => actualizarCampo("categoria", event.target.value)}>
                {categorias.map((categoria) => (
                  <option key={categoria} value={categoria}>
                    {categoria}
                  </option>
                ))}
              </select>
            </label>

            <label className={errorForm === AVISO_DESCRIPCION ? "campo invalido" : "campo"}>
              <span>Detalle</span>
              <input
                value={form.detalle}
                onChange={(event) => {
                  actualizarCampo("detalle", filtrarTexto(event.target.value));
                  setErrorForm((actual) => (actual === AVISO_DESCRIPCION ? "" : actual));
                }}
                placeholder="Transferencia del vehículo"
                maxLength={500}
                aria-invalid={errorForm === AVISO_DESCRIPCION ? true : undefined}
              />
            </label>

            <label className={errorForm === AVISO_DESCRIPCION ? "campo invalido" : "campo"}>
              <span>Cliente / vehículo</span>
              <input
                value={form.cliente_vehiculo}
                onChange={(event) => {
                  actualizarCampo("cliente_vehiculo", filtrarTexto(event.target.value));
                  setErrorForm((actual) => (actual === AVISO_DESCRIPCION ? "" : actual));
                }}
                placeholder="Cliente o modelo"
                maxLength={200}
                aria-invalid={errorForm === AVISO_DESCRIPCION ? true : undefined}
              />
            </label>

            <label className="campo">
              <span>Medio de pago</span>
              <select value={form.medio_pago} onChange={(event) => actualizarCampo("medio_pago", event.target.value)}>
                {mediosPago.map((medio) => (
                  <option key={medio} value={medio}>
                    {medio}
                  </option>
                ))}
              </select>
            </label>

            <label className={problemaFechaForm ? "campo invalido" : "campo"}>
              <span>Fecha</span>
              <input
                type="date"
                name="fechaRegistro"
                value={fechaFormulario}
                min={FECHA_MIN}
                max={FECHA_MAX}
                aria-invalid={problemaFechaForm ? true : undefined}
                onChange={(event) => {
                  const valor = event.target.value;
                  if (valor) {
                    actualizarCampo("fecha", valor);
                    setErrorForm("");
                    return;
                  }
                  if (event.target.validity.badInput) {
                    setErrorForm("El año tiene que estar entre 2020 y 2030.");
                  }
                }}
                required
              />
            </label>

            {problemaFechaForm ? (
              <p className="aviso aviso-form aviso-fecha-error" role="alert">
                {problemaFechaForm}
              </p>
            ) : form.fecha && form.fecha !== hoy ? (
              <p className="aviso-fecha" role="status">
                <span>Otra fecha: {formatFechaNav(form.fecha)}</span>
                <button type="button" onClick={() => actualizarCampo("fecha", hoy)}>
                  Volver a hoy
                </button>
              </p>
            ) : null}

            <div className="fila-doble">
              <label className={avisoMontoForm ? "campo invalido" : "campo"}>
                <span>Monto</span>
                <input
                  value={form.monto}
                  onChange={(event) => {
                    actualizarCampo("monto", filtrarMonto(event.target.value));
                    setErrorForm("");
                  }}
                  inputMode="decimal"
                  placeholder="150000"
                  autoComplete="off"
                  aria-invalid={avisoMontoForm ? true : undefined}
                  required
                />
              </label>
              <label className="campo">
                <span>Hora</span>
                <input type="time" value={form.hora} onChange={(event) => actualizarCampo("hora", event.target.value)} required />
              </label>
            </div>

            {avisoMontoForm ? (
              <p className="aviso aviso-form aviso-fecha-error" role="alert">
                {avisoMontoForm}
              </p>
            ) : null}

            {errorForm ? (
              <p className="aviso aviso-form" role="alert">
                {errorForm}
              </p>
            ) : null}

            <button type="submit" className="boton-registrar" disabled={guardando}>
              {guardando ? "Guardando…" : "Registrar movimiento"}
            </button>
          </form>
        </section>

        <section className="panel panel-movimientos">
          <button
            type="button"
            className="boton-volver"
            onClick={() => {
              setVerMovimientos(false);
              window.scrollTo({ top: 0, behavior: "smooth" });
            }}
          >
            <Icono>
              <path d="M10 3.5 5.5 8 10 12.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
            </Icono>
            Volver
          </button>
          <div className="tabla-cabeza">
            <div>
              <h2>Movimientos del día</h2>
              <p className="panel-ayuda">{formatFechaCorta(fecha)}</p>
            </div>
            <label className="buscar">
              <Icono>
                <circle cx="7" cy="7" r="4.25" fill="none" stroke="currentColor" strokeWidth="1.5" />
                <path d="m10.2 10.2 3 3" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
              </Icono>
              <span className="sr-only">Buscar</span>
              <input
                value={busqueda}
                onChange={(event) => setBusqueda(event.target.value)}
                placeholder="Buscar detalle, cliente o medio"
              />
            </label>
          </div>

          <div className="etiquetas" role="group" aria-label="Filtrar por categoría">
            {FILTROS.map((item) => (
              <button
                key={item.id}
                type="button"
                className={filtro === item.id ? "etiqueta etiqueta-activa" : "etiqueta"}
                aria-pressed={filtro === item.id}
                onClick={() => setFiltro((actual) => (actual === item.id ? "" : item.id))}
              >
                {item.etiqueta}
              </button>
            ))}
          </div>

          <ul className="lista-movil">
            {filtrados.length === 0 ? (
              <li className="tabla-vacia">{mensajeVacio}</li>
            ) : (
              filtrados.map((movimiento) => {
                const datos = fila(movimiento);
                return (
                  <li key={movimiento.id} className="movil-item">
                    <div className="movil-top">
                      <span className="fecha-celda">
                        <span>{datos.fecha}</span>
                        <span>{movimiento.hora}</span>
                      </span>
                      <span className="estado">Completado</span>
                      <span className={datos.claseMonto}>{datos.monto}</span>
                    </div>
                    <p>{movimiento.categoria}</p>
                    <p>{movimiento.detalle || "—"}</p>
                    <p className="movil-meta">
                      {movimiento.cliente_vehiculo || "—"} · {movimiento.medio_pago}
                    </p>
                    <div className="acciones-fila">
                      <button
                        type="button"
                        className="boton-icono"
                        title="Editar movimiento"
                        aria-label={`Editar ${movimiento.tipo === "ENTRADA" ? "entrada" : "salida"} de ${formatMonto(movimiento.monto)}`}
                        onClick={() => abrirEdicion(movimiento)}
                      >
                        <Icono>
                          <path d="M9.2 3.2 12.8 6.8 5.6 14H2v-3.6L9.2 3.2Z" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
                          <path d="m8 4.4 3.6 3.6" fill="none" stroke="currentColor" strokeWidth="1.4" />
                        </Icono>
                      </button>
                      <button
                        type="button"
                        className="boton-texto"
                        onClick={() => quitar(movimiento.id)}
                        disabled={eliminandoId === movimiento.id}
                      >
                        {eliminandoId === movimiento.id ? "…" : "Eliminar"}
                      </button>
                    </div>
                  </li>
                );
              })
            )}
          </ul>

          <div className="tabla-contenedor">
            <table>
              <thead>
                <tr>
                  <th scope="col">Fecha</th>
                  <th scope="col">Categoría</th>
                  <th scope="col">Detalle</th>
                  <th scope="col">Cliente / vehículo</th>
                  <th scope="col">Medio</th>
                  <th scope="col" className="num">
                    Entrada
                  </th>
                  <th scope="col" className="num">
                    Salida
                  </th>
                  <th scope="col">Estado</th>
                  <th scope="col">
                    <span className="sr-only">Acciones</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {filtrados.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="tabla-vacia">
                      {mensajeVacio}
                    </td>
                  </tr>
                ) : (
                  filtrados.map((movimiento) => {
                    const datos = fila(movimiento);
                    const entrada = movimiento.tipo === "ENTRADA";
                    return (
                      <tr key={movimiento.id}>
                        <td>
                          <span className="fecha-celda">
                            <span>{datos.fecha}</span>
                            <span>{movimiento.hora}</span>
                          </span>
                        </td>
                        <td>{movimiento.categoria}</td>
                        <td>{movimiento.detalle || "—"}</td>
                        <td>{movimiento.cliente_vehiculo || "—"}</td>
                        <td>{movimiento.medio_pago}</td>
                        <td className={entrada ? "num monto-entrada" : "num vacio"}>{entrada ? datos.monto : "—"}</td>
                        <td className={entrada ? "num vacio" : "num monto-salida"}>{entrada ? "—" : datos.monto}</td>
                        <td>
                          <span className="estado">Completado</span>
                        </td>
                        <td>
                          <div className="acciones-fila">
                            <button
                              type="button"
                              className="boton-icono"
                              title="Editar movimiento"
                              aria-label={`Editar ${entrada ? "entrada" : "salida"} de ${formatMonto(movimiento.monto)}`}
                              onClick={() => abrirEdicion(movimiento)}
                            >
                              <Icono>
                                <path d="M9.2 3.2 12.8 6.8 5.6 14H2v-3.6L9.2 3.2Z" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
                                <path d="m8 4.4 3.6 3.6" fill="none" stroke="currentColor" strokeWidth="1.4" />
                              </Icono>
                            </button>
                            <button
                              type="button"
                              className="boton-texto"
                              onClick={() => quitar(movimiento.id)}
                              disabled={eliminandoId === movimiento.id}
                              aria-label={`Eliminar ${entrada ? "entrada" : "salida"} de ${formatMonto(movimiento.monto)}`}
                            >
                              {eliminandoId === movimiento.id ? "…" : "Eliminar"}
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {editando ? (
        <div
          className="modal-fondo"
          onClick={() => {
            if (!guardandoEdicion) {
              setEditando(null);
              setErrorEdicion("");
            }
          }}
        >
          <form
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="titulo-edicion"
            onClick={(event) => event.stopPropagation()}
            onSubmit={guardarEdicion}
            noValidate
          >
            <h2 id="titulo-edicion">Editar movimiento</h2>
            <div className="formulario">
              <div className="campo-tipo">
                <span id="etiqueta-tipo-edicion">Tipo</span>
                <div className="tipos" role="group" aria-labelledby="etiqueta-tipo-edicion">
                  <button
                    type="button"
                    className={editando.tipo === "ENTRADA" ? "tipo tipo-entrada" : "tipo"}
                    aria-pressed={editando.tipo === "ENTRADA"}
                    onClick={() => actualizarEdicion("tipo", "ENTRADA")}
                  >
                    Entrada
                  </button>
                  <button
                    type="button"
                    className={editando.tipo === "SALIDA" ? "tipo tipo-salida" : "tipo"}
                    aria-pressed={editando.tipo === "SALIDA"}
                    onClick={() => actualizarEdicion("tipo", "SALIDA")}
                  >
                    Salida
                  </button>
                </div>
              </div>

              <label className="campo">
                <span>Categoría</span>
                <select value={editando.categoria} onChange={(event) => actualizarEdicion("categoria", event.target.value)}>
                  {(categorias.includes(editando.categoria) ? categorias : [editando.categoria, ...categorias]).map((categoria) => (
                    <option key={categoria} value={categoria}>
                      {categoria}
                    </option>
                  ))}
                </select>
              </label>

              <label className={errorEdicion === AVISO_DESCRIPCION ? "campo invalido" : "campo"}>
                <span>Detalle</span>
                <input
                  value={editando.detalle}
                  onChange={(event) => {
                    actualizarEdicion("detalle", filtrarTexto(event.target.value));
                    setErrorEdicion((actual) => (actual === AVISO_DESCRIPCION ? "" : actual));
                  }}
                  maxLength={500}
                  aria-invalid={errorEdicion === AVISO_DESCRIPCION ? true : undefined}
                />
              </label>

              <label className={errorEdicion === AVISO_DESCRIPCION ? "campo invalido" : "campo"}>
                <span>Cliente / vehículo</span>
                <input
                  value={editando.cliente_vehiculo}
                  onChange={(event) => {
                    actualizarEdicion("cliente_vehiculo", filtrarTexto(event.target.value));
                    setErrorEdicion((actual) => (actual === AVISO_DESCRIPCION ? "" : actual));
                  }}
                  maxLength={200}
                  aria-invalid={errorEdicion === AVISO_DESCRIPCION ? true : undefined}
                />
              </label>

              <label className="campo">
                <span>Medio de pago</span>
                <select value={editando.medio_pago} onChange={(event) => actualizarEdicion("medio_pago", event.target.value)}>
                  {(mediosPago.includes(editando.medio_pago) ? mediosPago : [editando.medio_pago, ...mediosPago]).map((medio) => (
                    <option key={medio} value={medio}>
                      {medio}
                    </option>
                  ))}
                </select>
              </label>

              <label className={avisoMontoEdicion ? "campo invalido" : "campo"}>
                <span>Monto</span>
                <input
                  value={editando.monto}
                  onChange={(event) => {
                    actualizarEdicion("monto", filtrarMonto(event.target.value));
                    setErrorEdicion("");
                  }}
                  inputMode="decimal"
                  autoComplete="off"
                  aria-invalid={avisoMontoEdicion ? true : undefined}
                  required
                />
              </label>

              {avisoMontoEdicion ? (
                <p className="aviso aviso-form aviso-fecha-error" role="alert">
                  {avisoMontoEdicion}
                </p>
              ) : null}

              <div className="fila-doble">
                <label className={problemaFechaEdicion ? "campo invalido" : "campo"}>
                  <span>Fecha</span>
                  <input
                    type="date"
                    name="fechaRegistro"
                    value={editando.fecha}
                    min={FECHA_MIN}
                    max={FECHA_MAX}
                    aria-invalid={problemaFechaEdicion ? true : undefined}
                    onChange={(event) => {
                      const valor = event.target.value;
                      if (valor) {
                        actualizarEdicion("fecha", valor);
                        setErrorEdicion("");
                        return;
                      }
                      if (event.target.validity.badInput) {
                        setErrorEdicion("El año tiene que estar entre 2020 y 2030.");
                      }
                    }}
                    required
                  />
                </label>
                <label className="campo">
                  <span>Hora</span>
                  <input
                    type="time"
                    value={editando.hora}
                    onChange={(event) => actualizarEdicion("hora", event.target.value)}
                    required
                  />
                </label>
              </div>

              {problemaFechaEdicion ? (
                <p className="aviso aviso-form aviso-fecha-error" role="alert">
                  {problemaFechaEdicion}
                </p>
              ) : editando.fecha !== hoy ? (
                <p className="aviso-fecha" role="status">
                  <span>Otra fecha: {formatFechaNav(editando.fecha)}</span>
                  <button type="button" onClick={() => actualizarEdicion("fecha", hoy)}>
                    Volver a hoy
                  </button>
                </p>
              ) : null}

              {errorEdicion ? (
                <p className="aviso aviso-form" role="alert">
                  {errorEdicion}
                </p>
              ) : null}

              <div className="modal-acciones">
                <button
                  type="button"
                  className="boton-linea"
                  onClick={() => {
                    setEditando(null);
                    setErrorEdicion("");
                  }}
                  disabled={guardandoEdicion}
                >
                  Cancelar
                </button>
                <button type="submit" className="boton-registrar" disabled={guardandoEdicion}>
                  {guardandoEdicion ? "Guardando…" : "Guardar cambios"}
                </button>
              </div>
            </div>
          </form>
        </div>
      ) : null}

      {confirmacion ? (
        <div className="modal-fondo confirmacion-fondo" onClick={() => responderConfirmacion(false)}>
          <div
            className="confirmacion"
            role="dialog"
            aria-modal="true"
            aria-labelledby="titulo-confirmacion"
            onClick={(event) => event.stopPropagation()}
          >
            <h2 id="titulo-confirmacion">{confirmacion.titulo}</h2>
            <p>{confirmacion.texto}</p>
            <div className="confirmacion-acciones">
              <button type="button" className="boton-linea" onClick={() => responderConfirmacion(false)}>
                {confirmacion.cancelar}
              </button>
              <button
                type="button"
                className={confirmacion.peligro ? "boton-peligro" : "boton-registrar"}
                onClick={() => responderConfirmacion(true)}
              >
                {confirmacion.aceptar}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
