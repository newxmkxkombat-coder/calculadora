/**
 * Link del formulario Preoperacional ya rellenado con las respuestas de siempre.
 * Si la empresa cambia el formulario, basta con pegar aquí el nuevo link rellenado.
 */
const PREFILLED_LINK =
  'https://docs.google.com/forms/d/e/1FAIpQLScOLIelV9FBvOWZL8aseQWFYxc1dL7fYNfnpRbRK3N3hSBKQA/viewform?usp=pp_url&entry.74085162=Si+Cumple&entry.159675045=Si+Cumple&entry.220097002=Si+Cumple&entry.272472659=Si+Cumple&entry.329913345=Si+Cumple&entry.467793536=Si+Cumple&entry.505663884=Si+Cumple&entry.602204696=Si+Cumple&entry.715794137=Si+Cumple&entry.771272373=Si+Cumple&entry.837176613=Si+Cumple&entry.862707359=Si+Cumple&entry.998217467=JORDY+ALEXANDER+RENGIFO+Q.&entry.1004432695=Si+Cumple&entry.1039803474=Si+Cumple&entry.1201363317=Si+Cumple&entry.1217477198=C2-+Vehiculo+pesado+no+articulado+Servicio+Publico&entry.1274679485=Sin+novedades&entry.1461129920=S%C3%AD&entry.1653454195=THQ009+-+15&entry.1667517091=S%C3%AD&entry.1731295706=Si+Cumple&entry.1860277907=Si+Cumple&entry.1890342019=Si+Cumple&entry.2060316116=Si+Cumple';

/** Correo que se registra con cada respuesta (el mismo del cuadrito "Registrar ... como el correo"). */
const PREOP_EMAIL = 'newxmkxkombat@gmail.com';

const PREOP_SUBMIT_URL = PREFILLED_LINK.split('/viewform')[0] + '/formResponse';

const getEntries = (): Record<string, string> => {
  const entries: Record<string, string> = {};
  new URL(PREFILLED_LINK).searchParams.forEach((value, key) => {
    if (key.startsWith('entry.')) entries[key] = value;
  });
  return entries;
};

/**
 * Le dice a Chrome a qué botón bajar: en la página 2 al botón "Enviar" (el que va después de "Atrás"); si Google
 * se queda en la página 1, al botón "Siguiente". Así nunca queda arriba (antes "Enviar" a secas encontraba la palabra
 * "enviar" del texto del correo en la página 1 y se quedaba arriba).
 */
const SCROLL_TO_BUTTON = '#:~:text=Atr%C3%A1s-,Enviar&text=Siguiente';

/** Número al azar que Google usa para identificar este borrador (como el "fbzx" que trae la página del formulario). */
const randomDraftId = () => '-' + Array.from({ length: 19 }, (_, i) => (i === 0 ? 1 + Math.floor(Math.random() * 9) : Math.floor(Math.random() * 10))).join('');

/**
 * Abre el formulario Preoperacional en el celular, ya lleno, en la página 2 y bajado hasta "Enviar".
 * Google exige la cuenta del conductor (por eso el robot no puede enviarlo), así que se abre en una pestaña nueva
 * con la sesión de Google del celular.
 * Truco: se le pide a Google lo mismo que pide su propio botón "Siguiente" de la página 1 (pageHistory=0 + continue=1),
 * con todas las respuestas. Google valida la página 1 y devuelve la página 2 ya llena.
 * Se abre como enlace normal (GET) para que el "#:~:text=Enviar" haga que Chrome baje solo hasta ese botón.
 * Historia: GET con "submit" (PR #23/#31) y POST (PR #30/#40) dejaron de funcionar en nov 2026: Google se quedaba en la página 1.
 * Dic 2026: Google sigue dejando la página 1 en el celular; entonces se baja hasta "Siguiente" (2 toques: Siguiente y Enviar).
 * Debe llamarse directo desde el toque del botón para que el navegador no bloquee la pestaña.
 */
export const sendPreoperacional = () => {
  const draftId = randomDraftId();
  const params = new URLSearchParams({
    ...getEntries(),
    emailAddress: PREOP_EMAIL,
    fvv: '1',
    partialResponse: JSON.stringify([null, null, draftId]),
    pageHistory: '0',
    fbzx: draftId,
    continue: '1',
  });
  window.open(`${PREOP_SUBMIT_URL}?${params.toString()}${SCROLL_TO_BUTTON}`, '_blank', 'noopener');
};
