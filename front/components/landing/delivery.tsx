"use client";

import { useRef } from "react";
import { Bike, Check, MapPin, Receipt, Timer } from "lucide-react";
import { CON_MOVIMIENTO, gsap, pausarFueraDePantalla, useGSAP } from "./gsap";
import { Encabezado, Ilustrativo, Seccion } from "./ui";

/** Recorrido del local al domicilio sobre la grilla de calles (largo total: 648). */
const RUTA = "M96 300 H288 V150 H480 V100 H544";
const LARGO = 648;
/** Mitad del recorrido: donde se dibuja la moto sin JavaScript o con "reducir movimiento". */
const MITAD = { x: 288, y: 168 };
const ETA = 18;

const calles = {
  verticales: [32, 96, 160, 224, 288, 352, 416, 480, 544, 608],
  horizontales: [50, 100, 150, 200, 250, 300, 350],
};

const puntos = [
  { icon: MapPin, titulo: "Zonas que definís vos", texto: "Cargás los barrios o zonas donde llegás, cada una con su costo de envío." },
  { icon: Receipt, titulo: "El envío ya en el total", texto: "El bot lo informa antes de confirmar y se suma solo al pedido." },
  { icon: Timer, titulo: "Estado del pedido", texto: "Desde el panel marcás cuándo sale y cuándo se entregó." },
];

export function Delivery() {
  const root = useRef<HTMLDivElement>(null);

  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add(CON_MOVIMIENTO, () => {
        const q = gsap.utils.selector(root);
        const moto = q("[data-moto]")[0];
        const trazo = q("[data-trazo]");
        const base = q("[data-ruta]")[0] as unknown as SVGPathElement;
        const eta = q("[data-eta]")[0];
        const contador = { min: ETA };
        const tl = gsap.timeline({ repeat: -1, repeatDelay: 0.8, paused: true });

        tl.set(q("[data-estado=entregado]"), { autoAlpha: 0 })
          .set(q("[data-estado=camino]"), { autoAlpha: 1 })
          .set(q("[data-destino]"), { attr: { "data-llego": "no" } })
          .set(contador, { min: ETA })
          .set(trazo, { strokeDashoffset: LARGO })
          .add("salida")
          .to(
            moto,
            {
              duration: 6,
              ease: "power1.inOut",
              motionPath: { path: base, align: base, alignOrigin: [0.5, 0.5] },
            },
            "salida"
          )
          .to(trazo, { strokeDashoffset: 0, duration: 6, ease: "power1.inOut" }, "salida")
          .to(
            contador,
            {
              min: 0,
              duration: 6,
              ease: "power1.inOut",
              onUpdate: () => {
                if (eta) eta.textContent = `${Math.ceil(contador.min)} min`;
              },
            },
            "salida"
          )
          .set(q("[data-estado=camino]"), { autoAlpha: 0 })
          .set(q("[data-estado=entregado]"), { autoAlpha: 1 }, "<")
          .set(q("[data-destino]"), { attr: { "data-llego": "si" } }, "<")
          .to({}, { duration: 2 });

        // Arranca desde la mitad del recorrido, igual que el HTML estático.
        tl.seek(tl.labels.salida + 3);
        const st = pausarFueraDePantalla(root.current!, tl);
        return () => st.kill();
      });
    },
    { scope: root }
  );

  return (
    <Seccion id="delivery" tituloId="delivery-titulo">
      <Encabezado
        id="delivery-titulo"
        titulo="El delivery, con su costo de envío y su estado."
        bajada="Definís tus zonas y cuánto cobrás el envío. El bot lo informa, lo suma al total y el pedido sigue su camino hasta la puerta del cliente."
      />
      <div ref={root} className="mt-10 grid gap-8 md:mt-14 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] lg:gap-12">
        <figure className="overflow-hidden rounded-[4px] border border-lp-line bg-lp-panel">
          <svg
            viewBox="0 0 640 400"
            role="img"
            aria-label="Ejemplo ilustrativo: mapa con el recorrido del delivery desde el local hasta el domicilio del cliente"
            className="block h-auto w-full"
          >
            <g stroke="var(--lp-line)" strokeWidth="1" vectorEffect="non-scaling-stroke">
              {calles.verticales.map((x) => (
                <line key={`v${x}`} x1={x} y1="0" x2={x} y2="400" vectorEffect="non-scaling-stroke" />
              ))}
              {calles.horizontales.map((y) => (
                <line key={`h${y}`} x1="0" y1={y} x2="640" y2={y} vectorEffect="non-scaling-stroke" />
              ))}
            </g>
            {/* Avenida y plaza, para que se lea como mapa. */}
            <line x1="0" y1="380" x2="640" y2="20" stroke="var(--lp-line-strong)" strokeWidth="6" opacity="0.5" />
            <rect x="361" y="211" width="46" height="30" fill="var(--lp-raise)" stroke="var(--lp-line)" />

            <path data-ruta d={RUTA} fill="none" stroke="var(--lp-line-strong)" strokeWidth="2" strokeDasharray="4 6" />
            <path
              data-trazo
              d={RUTA}
              fill="none"
              stroke="var(--lp-gold)"
              strokeWidth="3"
              strokeDasharray={LARGO}
              strokeDashoffset={LARGO / 2}
            />

            {/* Local */}
            <g>
              <rect x="84" y="288" width="24" height="24" fill="var(--lp-gold)" />
              <text x="96" y="340" textAnchor="middle" fontSize="18" fontWeight="600" fill="var(--lp-fg)">
                Local
              </text>
            </g>
            {/* Domicilio */}
            <g data-destino data-llego="no" className="group/destino">
              <rect x="532" y="88" width="24" height="24" fill="var(--lp-panel)" stroke="var(--lp-fg)" strokeWidth="2" />
              <rect x="539" y="95" width="10" height="10" fill="var(--lp-gold)" className="opacity-0 transition-opacity group-data-[llego=si]/destino:opacity-100" />
              <text x="544" y="72" textAnchor="middle" fontSize="18" fontWeight="600" fill="var(--lp-fg)">
                Domicilio
              </text>
            </g>

            {/* Moto: en el HTML, a mitad de camino. */}
            <g data-moto transform={`translate(${MITAD.x - 16} ${MITAD.y - 16})`}>
              <rect width="32" height="32" rx="3" fill="var(--lp-fg)" />
              <Bike x="6" y="6" width="20" height="20" color="var(--lp-bg)" strokeWidth={2} aria-hidden="true" />
            </g>
          </svg>
        </figure>

        <div className="flex flex-col">
          <div aria-hidden="true" className="rounded-[4px] border border-lp-line bg-lp-panel">
            <div className="flex items-center justify-between border-b border-lp-line px-4 py-3 text-[13px]">
              <span className="font-semibold">Pedido #128</span>
              <span className="relative h-5 w-28 text-right font-semibold">
                <span data-estado="camino" className="absolute inset-0 inline-flex items-center justify-end gap-1.5">
                  <Bike className="size-4 text-lp-gold-ink" /> En camino
                </span>
                <span
                  data-estado="entregado"
                  className="absolute inset-0 inline-flex items-center justify-end gap-1.5"
                  style={{ opacity: 0, visibility: "hidden" }}
                >
                  <Check className="size-4 text-lp-gold-ink" strokeWidth={3} /> Entregado
                </span>
              </span>
            </div>
            <dl className="grid grid-cols-3 divide-x divide-lp-line text-[13px]">
              <div className="px-4 py-3">
                <dt className="text-xs text-lp-muted">Llega en</dt>
                <dd data-eta className="mt-0.5 text-lg font-semibold tabular-nums">
                  9 min
                </dd>
              </div>
              <div className="px-4 py-3">
                <dt className="text-xs text-lp-muted">Envío</dt>
                <dd className="mt-0.5 text-lg font-semibold">$ 1.500</dd>
              </div>
              <div className="px-4 py-3">
                <dt className="text-xs text-lp-muted">Zona</dt>
                <dd className="mt-0.5 text-lg font-semibold">Palermo</dd>
              </div>
            </dl>
          </div>
          <ul className="mt-6 divide-y divide-lp-line border-y border-lp-line">
            {puntos.map(({ icon: Icon, titulo, texto }) => (
              <li key={titulo} className="flex gap-3 py-3 md:py-4">
                <Icon className="mt-0.5 size-4 shrink-0 text-lp-gold-ink" aria-hidden="true" />
                <span>
                  <span className="block text-sm font-semibold">{titulo}</span>
                  <span className="mt-0.5 block text-sm leading-6 text-lp-muted">{texto}</span>
                </span>
              </li>
            ))}
          </ul>
          <Ilustrativo className="mt-3 text-right" />
        </div>
      </div>
    </Seccion>
  );
}
