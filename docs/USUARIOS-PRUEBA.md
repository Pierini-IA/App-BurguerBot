# Usuarios y locales de prueba (solo entorno local)

Creados el 2 de diciembre de 2026 para probar Platto por rubro, contra el stack local
(`docker compose -p dioburger_e2e -f backend/docker-compose.local.yml up`). La base de ese
stack es temporal (tmpfs): si se recrea el contenedor de Postgres hay que volver a crearlos
(por la API de superadmin o con el seed, ver más abajo).

**No usar estas contraseñas en ningún entorno accesible desde internet.**

## Locales por rubro

| Local | Rubro | Teléfono (ficticio) | Plan |
|---|---|---|---|
| Heladería Polo Sur (prueba) | Heladería | +5491140000001 | Estándar |
| Café Esquina (prueba) | Café | +5491140000002 | Estándar |
| Restaurante La Mesa (prueba) | Restaurante | +5491140000003 | Premium |
| Pizzería Don Tano (prueba) | Pizzería | +5491140000004 | Básico |

Los locales del seed (Burger Express Centro, Dio Burger & Pizza Palermo, Dio Gourmet Recoleta)
siguen como hamburgueserías.

## Usuarios

Un ADMIN, una COCINA y un MOSTRADOR por local: `admin_<rubro>`, `cocina_<rubro>`,
`mostrador_<rubro>` con `<rubro>` = `heladeria`, `cafe`, `restaurante`, `pizzeria`.
Todos con la contraseña `Prueba2026!` y email `<rol>.<rubro>@example.com`.

Los del seed (`superadmin`, `admin_palermo`, `admin_recoleta`, etc.) tienen sus contraseñas en
`backend/src/main/resources/data/initial-data.json`.
