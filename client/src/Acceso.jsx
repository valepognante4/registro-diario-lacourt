import { useState } from "react";
import logo from "./assets/lacourt-logo.png";
import { ingresar } from "./api.js";

export default function Acceso({ onIngreso }) {
  const [clave, setClave] = useState("");
  const [error, setError] = useState("");
  const [enviando, setEnviando] = useState(false);

  async function onSubmit(event) {
    event.preventDefault();
    if (enviando) return;
    setEnviando(true);
    setError("");
    try {
      await ingresar(clave);
      onIngreso();
    } catch (err) {
      setError(err.message);
    } finally {
      setEnviando(false);
    }
  }

  return (
    <main className="acceso-pagina">
      <form className="acceso-tarjeta" onSubmit={onSubmit}>
        <img className="logo acceso-logo" src={logo} alt="Lacourt Automotores" />
        <h1>Registro diario de caja</h1>
        <p>Ingresá la clave para ver y cargar los movimientos.</p>
        <label className="campo">
          <span>Clave</span>
          <input
            type="password"
            name="clave"
            autoComplete="current-password"
            value={clave}
            onChange={(event) => setClave(event.target.value)}
            required
          />
        </label>
        {error ? (
          <p className="aviso aviso-form" role="alert">
            {error}
          </p>
        ) : null}
        <button type="submit" className="boton-registrar" disabled={enviando || clave.length === 0}>
          {enviando ? "Ingresando…" : "Ingresar"}
        </button>
      </form>
    </main>
  );
}
