import { CarruselFunciones, CarruselRubros } from "./tarjetas";
import { Encabezado, Seccion } from "./ui";

const tambien = [
  ["Mostrador y comandas", "Cargá pedidos para retirar o con delivery desde el mostrador, con la comanda impresa desde el panel."],
  ["Menú, extras y promos", "Promos por día y horario: la vigente se cobra al precio de promo."],
  ["Un usuario para cada rol", "Administración, mostrador y cocina ven solo lo que les toca."],
] as const;

/** Rubros: para quién es Platto, cada uno con su ejemplo de pedido. */
export function Rubros() {
  return (
    <Seccion id="rubros" tituloId="rubros-titulo">
      <Encabezado
        id="rubros-titulo"
        compacto
        titulo="Para todo el rubro gastronómico."
        bajada="Cafés, pizzerías, restaurantes, rotiserías, hamburgueserías, cervecerías, heladerías y dark kitchens: cada local carga su menú y el bot vende lo que hay."
      />
      <div className="mt-10 md:mt-14">
        <CarruselRubros />
      </div>
    </Seccion>
  );
}

/** Funcionalidades del panel: carrusel con mini animaciones + el resto, en una lista corta. */
export function Features() {
  return (
    <Seccion id="funcionalidades" tituloId="funcionalidades-titulo">
      <Encabezado
        id="funcionalidades-titulo"
        compacto
        titulo="Todo el local en un solo panel."
        bajada="Lo que hoy anotás en papel, en planillas y en el chat del celular, ordenado en un lugar."
      />
      <div className="mt-10 md:mt-14">
        <CarruselFunciones />
      </div>
      <ul className="mt-12 grid gap-px overflow-hidden rounded-[4px] border border-lp-line bg-lp-line md:grid-cols-3">
        {tambien.map(([titulo, texto]) => (
          <li key={titulo} className="bg-lp-bg p-5">
            <h3 className="text-sm font-semibold">{titulo}</h3>
            <p className="mt-1 text-sm leading-6 text-lp-muted">{texto}</p>
          </li>
        ))}
      </ul>
    </Seccion>
  );
}
