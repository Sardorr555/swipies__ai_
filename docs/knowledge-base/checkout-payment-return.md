# Returning from hosted payment pages

The checkout page and payment modal previously retained their busy state after a successful hosted redirect. A browser restoring the existing document could therefore leave all payment methods disabled until refresh.

Both entry points now release the busy state in `finally` after preparing the redirect and reset it on `pageshow`, including back/forward cache restoration. Request failures also release the controls; no purchase is marked paid by browser events.

Validation: full production frontend build and targeted formatting/lint passed. Browser checks against the actual components with isolated payment transport verified checkout navigation/back, period changes after return, modal navigation/back/close and retry after a preparation error. The in-app browser performed a fresh document restoration, so a native persisted BFCache restore was not independently reproduced. Deployed indexes in both frontend containers match the release. No card or charge was submitted.

Atmos recheck from Oracle 155.248.237.202: TLS connectivity and token authorization now work (HTTP 200). Creating a draft for store 100506 still returns STPIMS-ERR-037, Поставщик не найден, for both string and integer store IDs. The provider must verify the store and its association with the issued credentials. Payme checkout is now enabled after its official SWIPIES receipt was verified; Click's official hosted form was also verified.
