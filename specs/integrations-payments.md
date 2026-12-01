# Integration: Pagos (Stripe Checkout) — SwingMate

> **Parte del set de integrations.** Ver overview en [integrations.md](./integrations.md).
>
> **Propósito.** Cobrar el pase para escribir (`business-rules.md` §13b) sin que SwingMate toque datos de tarjeta. Hoy solo en modo prueba, para la UAT (`DEC-020`).

---

## Identificación

- **ID:** INT-008
- **Proveedor:** Stripe, con Checkout alojado por Stripe (stripe.com/docs/payments/checkout). Sin Stripe Connect: SwingMate cobra solo su pase y nunca mueve plata entre usuarios.
- **Use cases:** UC-008, UC-042.
- **Reglas:** BR-PAY-001 a BR-PAY-006, SEC-28, T-11.

## Flujo

1. La web llama a la Edge Function `checkout` con la sesión del usuario y el id del aviso.
2. `checkout` valida el cobro `on`, el perfil mínimo y que la clave sea `sk_test_` (`BR-PAY-006`). Crea una Checkout Session por la API REST de Stripe con `mode=payment`, una línea con `price_data` (AUD, `price_cents` de `billing_settings`, nombre "SwingMate message pass · 30 days"), `client_reference_id` = id del usuario, `customer_email` = su email y las URLs de vuelta al aviso (`?pass=paid` y `?pass=cancelled`). Devuelve la URL de Stripe.
3. La web redirige a esa URL. La persona paga en Stripe.
4. Stripe llama a la Edge Function `stripe-webhook` con `checkout.session.completed`. La función verifica la firma (`SEC-28`) y, si `payment_status = paid`, llama a `grant_pass`.
5. Con `charge.refunded`, llama a `refund_pass` con el `payment_intent`.
6. La web, de vuelta en el aviso, consulta `billing_status()` hasta ver el pase (UC-008 paso 6).

La llamada a Stripe se hace con `fetch` y la clave en el header; no se vendoriza la librería de Stripe. La verificación de firma es lógica pura en `supabase/functions/_shared/` con test unitario (regla hard 4).

## Configuración

- Cuenta de Stripe a nombre de SwingMate, en Test mode, sin activar (no pide datos bancarios). Maxi la crea en diciembre de 2026 (elegido en la UAT el 1 Dic).
- `STRIPE_SECRET_KEY` (`sk_test_…`) y `STRIPE_WEBHOOK_SECRET` (`whsec_…`) en los secretos de las Edge Functions.
- Webhook en Stripe → Developers → Webhooks apuntando a `https://<proyecto>.supabase.co/functions/v1/stripe-webhook`, con los eventos `checkout.session.completed` y `charge.refunded`.
- Recibos: en modo prueba Stripe no manda emails; en real se activan los recibos de Stripe y SwingMate no manda uno propio.
- CSP: no cambia. Checkout es una redirección a `checkout.stripe.com`, sin scripts de Stripe en nuestras páginas (`SEC-22`).

## Errores

| Caso | Comportamiento |
|---|---|
| Stripe no responde al crear la sesión | "Payments aren't available right now. Try again in a few minutes." Nada se cobra. |
| Clave `sk_live_` | `checkout` no llama a Stripe y responde el mismo error (`BR-PAY-006`). |
| Firma inválida en el webhook | 400, sin crear nada, y se registra `client_error` del lado servidor. |
| Evento repetido | 200 sin crear otro pase (`stripe_checkout_id` único). |

## Modo local y CI

Nunca se llama a Stripe real desde un test (CLAUDE.md §4.4). `checkout` recibe el cliente HTTP por parámetro; los tests usan uno falso. El webhook se prueba con eventos firmados con un secreto de prueba.

## Costo

Modo prueba: gratis. En real, Stripe cobra un porcentaje más un fijo por pago con tarjeta, sin costo mensual; la tarifa australiana cambió en octubre de 2026 y se confirma en stripe.com/au/pricing antes de activar (Q-29).

## Criterios de aceptación

- AC-1: un evento con firma válida crea el pase y uno con firma falsa no.
- AC-2: `checkout` no crea sesiones con una clave `sk_live_`.

---

*Detalle de INT-008. Si cambia el proveedor o los datos que recibe, se actualiza la tabla de inventario.*
