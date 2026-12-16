/*
 * VALIDACIÓN DEL TOKEN EN LA APPS SCRIPT
 * =======================================
 *
 * Este archivo no forma parte de la web:
 * es el código que se pega en script.google.com.
 *
 * Pasos:
 *
 * 1. Escribir el valor real del token solo dentro de
 *    script.google.com, en configurarToken(), y ejecutarla
 *    una sola vez (guarda el token en las propiedades del
 *    script). El valor real nunca debe escribirse en este
 *    repositorio: aquí solo va el marcador de posición.
 *    Si un token llegó a publicarse en el repo, hay que
 *    cambiarlo por uno nuevo en la Apps Script, porque
 *    queda visible en el historial de git.
 *
 * 2. Pegar validarToken(e) y llamarlo como primera
 *    línea de tu doGet(e), antes de cualquier lógica.
 *
 * 3. Publicar: Implementar > Administrar implementaciones
 *    > lápiz > Versión: Versión nueva > Implementar.
 *    Eso conserva la misma URL.
 */


function configurarToken() {
  PropertiesService.getScriptProperties().setProperty(
    "TOKEN",
    "PEGA_AQUI_TU_TOKEN"
  );
}


function validarToken(e) {
  const esperado = PropertiesService
    .getScriptProperties()
    .getProperty("TOKEN");

  const recibido = (e && e.parameter && e.parameter.token) || "";

  if (!esperado || recibido !== esperado) {
    return ContentService
      .createTextOutput(
        JSON.stringify({ ok: false, mensaje: "No autorizado" })
      )
      .setMimeType(ContentService.MimeType.JSON);
  }

  return null; // token correcto: continuar con el doGet normal
}


/*
 * Uso dentro de tu doGet existente:
 *
 *   function doGet(e) {
 *     const rechazo = validarToken(e);
 *     if (rechazo) return rechazo;
 *
 *     // ... el resto de tu código, sin cambios
 *   }
 */
