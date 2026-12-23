# Arquitectura v6

```
 celular (PWA, único escritor del blob)
   │  GET/POST blob, meta, inbox, ai        (token compartido, body text/plain)
   ▼
 Google Apps Script  ──▶ Drive: fin_db_v5.json (la base)
   │                  ──▶ Sheet: Movimientos, Items, Recordatorios, Cuentas (solo lectura), Inbox (bandeja)
   │                  ──▶ api.anthropic.com (clave en Script Properties)
   ▲
   │  inboxAppend / meta / ai
 Cloudflare Worker  /mcp ◀──▶ Claude (conector propio, clave en el encabezado Authorization)
                    /webhook ◀──▶ Meta Cloud API (bot de WhatsApp, número de prueba)
```

## Principios

- **Un solo escritor del blob**: el teléfono. Cualquier otro origen (bot, futuros scripts) deja movimientos en la **Inbox** y la app los confirma. Así el sync "último escribe gana" nunca pisa datos externos.
- **Claude no escribe la base**: lee el blob y deja todo en la Inbox con `source:'claude'`. Las altas completas entran solas al abrir la app (`takeClaudeItems`); los cambios masivos (`draft.kind:'bulk'`) esperan aprobación, y el último se puede deshacer (`fin_claude_undo`, solo en el teléfono). Todo lleva el `epoch` del registro: después de "Empezar de nuevo" ya no se aplica solo. Los cálculos de `backend/whatsapp-worker/src/finance.js` repiten las reglas de `model.js`: si cambia uno, cambia el otro.
- **Sin build**: scripts clásicos cargados en orden desde `index.html`; variables globales compartidas como en la v55. Un archivo nuevo = agregarlo a `index.html` y a `ASSETS` en `sw.js`.
- **Config del dispositivo separada de los datos**: `fin_cfg_v5` (URL, token, modelo) no viaja en exports ni en la nube.
- **La IA es opcional**: sin `ANTHROPIC_API_KEY` el servidor responde `AI_UNCONFIGURED` y la app ofrece carga manual.
- **El servidor siempre responde 200**: los clientes miran `ok` y `code`.

## Modelo de datos (v5)

Ver `app/js/store.js` (`normalize`, `mergeDB`). Movimiento:

```js
{ id, date:'YYYY-MM-DD', type:'expense'|'income'|'transfer', account, category, sub, from, to,
  amount, currency, note, tags?:[], dueMonth?:'YYYY-MM', purchaseDate?, inst?:[n,N],
  rate?, currencyTo?, amountTo?, hist?,
  // v5
  merchant?, items?:[{desc,key,qty,unit:'u'|'kg'|'l'|'m',unitPrice,amount,discount?}],
  source?:'app'|'ticket'|'wa'|'claude'|'share'|'import', inboxId?, ticketId?, createdAt?, updatedAt? }
```

Cuentas y categorías se referencian por **nombre** (herencia de la v55). Renombrar una cuenta reescribe sus referencias.

## Versionado

- `APP_VERSION` en `app/js/store.js` (se muestra en el menú).
- `VERSION` en `app/sw.js`: al cambiar, el SW nuevo se instala en espera y la app muestra "Hay una versión nueva · Tocá para actualizar".
- `VERSION` en `backend/apps-script/Code.gs` (`gas-6.x`): la app verifica `^gas-6` antes de escribir por primera vez.

## Categorías y reinicio (6.11)

- **Categoría = qué es el gasto.** "Para quién" va en etiquetas (`DB.tagHints` son las sugeridas) y fijo/variable es una marca por subcategoría en `DB.fixed['categoría|sub']`.
- **Tipo de gasto** (`expKind` en `model.js`): el habitual sale de la subcategoría (`DB.fixed`: 1 fijo, 2 discrecional, sin marca variable; `discInit` indica que ya se aplicó la marca inicial de discrecionales). Un gasto puntual puede llevar otro tipo como etiqueta reservada (`KIND_TAGS`), que le gana al habitual. Se eligen en el formulario y valen para todas las cuotas de la compra.
- **Empezar de nuevo** (`views/fresh.js`): archiva la base completa en `localStorage['fin_archive']` y la descarga; arranca con `DEF_CATS`/`DEF_SUBS` y arrastra cuentas con el saldo que confirma el usuario, tarjetas, cuotas futuras, préstamos y recordatorios vigentes. "Volver a los datos anteriores" intercambia ambas bases.
- **`t.opening`**: consumo de tarjeta anterior al reinicio. Suma en deuda y vencimientos, nunca en gastos del mes.
- **`t.who`**: compra hecha para otra persona (gasto) o su devolución (ingreso). Mueve saldos, deuda de tarjeta y la vista "caja", pero no entra en gastos, ingresos ni categorías del mes. Va sin categoría. En los totales del mes usar siempre `offMonth(t)` (`app/js/views/owed.js`), que excluye `opening` y `who`; el conector repite la regla en `counts()` y `owed()` de `finance.js`.
- **`DB.epoch`**: instante del último reinicio. En el sync gana el epoch mayor y dos epochs distintos nunca se fusionan, para que la nube no reviva movimientos viejos.
- **`loan.paidBefore` / `interestBefore`**: lo pagado de un préstamo antes del reinicio.
