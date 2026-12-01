let seSesion=null, seDispositivo='', seBloqueado=false;
let seSoloLector=false, seInicioEnCurso=false;
const SE_CLAVE='asistenciaQR.sesion.v1';
function seFinSemana(){const dia=new Date().getDay();return dia===0||dia===6;}
function seActivo(){return !seBloqueado && !!seSesion && Date.now()<seSesion.exp && (seSesion.rol==='MASTER'||!seFinSemana());}
function seValida(s){return s && typeof s.token==='string' && s.token.length===72 && Number.isFinite(s.exp) && s.exp>Date.now() && s.exp<=Date.now()+43200000 && ['MASTER','OPERADOR'].includes(s.rol) && s.dispositivo===seDispositivo;}
async function sePeticion(p,signal){return fetch(API_URL,{method:'POST',headers:{'Content-Type':'text/plain;charset=UTF-8'},body:JSON.stringify(p),cache:'no-store',signal});}
async function seFetch(action,opts={}){
  if(!seActivo()) throw new Error('Sesión no activa');
  const ses=seSesion;
  const inicio=performance.now();
  let r;
  try {r=await sePeticion({action,datos:opts.datos,token:ses.token,dispositivo:seDispositivo},opts.signal);}
  catch(e){seMonEvento('RED');throw e;}
  if(performance.now()-inicio>3000)seMonEvento('LENTITUD');
  if(!r.ok) {seMonEvento('RED');throw new Error('HTTP '+r.status);}
  const d=await r.clone().json();
  if(d.auth===false){seMonEvento('ACCESO_DENEGADO');if(seSesion===ses)seCerrar(d.mensaje||'Acceso revocado');throw new Error('Acceso no autorizado');}
  if(!d.ok && d.mensaje==='Error de servicio') throw new Error(d.mensaje);
  return r;
}
function seCerrar(mensaje='Sesión cerrada. Los pendientes se conservan.'){
  seBloqueado=true;seSesion=null;datosInicialesListos=false;bufferLector='';COLA_LECTOR.length=0;for(const dialog of document.querySelectorAll('dialog[open]'))dialog.dispatchEvent(new Event('cancel',{cancelable:true}));seModoAlta(false);
  try{localStorage.removeItem(SE_CLAVE);}catch(_){}
  document.querySelector('main.app').hidden=true;document.getElementById('seAcceso').hidden=false;document.getElementById('seMensaje').textContent=mensaje;void detenerCamara();
}
async function seAbrir(s){
  if(seInicioEnCurso)return;
  seInicioEnCurso=true;
  try{
    seSesion=s;seBloqueado=false;
    document.getElementById('seRol').textContent=s.rol==='MASTER'?(seFinSemana()?'MASTER · Pruebas no oficiales':'MASTER'):'OPERADOR';
    document.getElementById('seAcceso').hidden=true;document.querySelector('main.app').hidden=false;
    await iniciarAplicacion();
  }finally{seInicioEnCurso=false;}
}
function seModoAlta(alta){const f=document.getElementById('seForm');f.elements.nombre.closest('label').hidden=!alta;f.elements.nombre.required=alta;document.getElementById('seLogin').hidden=alta;document.getElementById('seAlta').hidden=!alta;document.getElementById('seCambiar').textContent=alta?'Ya tengo cuenta':'Registrar usuario nuevo';}
function seInicio(){
  registrarServiceWorker();
  try {seDispositivo=localStorage.getItem('seDispositivo')||Array.from(crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,'0')).join('');localStorage.setItem('seDispositivo',seDispositivo);}catch(e){document.getElementById('seMensaje').textContent='Almacenamiento local no disponible';return;}
  document.getElementById('seForm').addEventListener('submit',async e=>{
    e.preventDefault();const f=e.currentTarget,b=e.submitter,m=document.getElementById('seMensaje');if(!b||seInicioEnCurso||seUpdateAplicando)return;const action=b.value,pin=f.elements.pin.value;f.elements.pin.value='';
    for(const x of f.querySelectorAll('button'))x.disabled=true;
    const c=new AbortController(), timer=setTimeout(()=>c.abort(),45000);
    try{
      const r=await sePeticion({action,usuario:f.elements.usuario.value.trim(),nombre:f.elements.nombre.value.trim(),pin,dispositivo:seDispositivo},c.signal);
      if(!r.ok)throw new Error('HTTP '+r.status);
      const d=await r.json();m.textContent=d.mensaje||'';
      if(action==='login'&&d.ok){try{localStorage.setItem('asistenciaQR.usuario',f.elements.usuario.value.trim());}catch(_){} seModoAlta(false);const s={token:d.token,exp:Number(d.exp),rol:d.rol,dispositivo:seDispositivo};if(!seValida(s))throw new Error('Respuesta de sesión inválida');localStorage.setItem(SE_CLAVE,JSON.stringify(s));await seAbrir(s);}
    }catch(err){m.textContent=err.name==='AbortError'?'El servidor tardó demasiado. Intenta nuevamente.':'No fue posible iniciar sesión. Verifica conexión y almacenamiento.';}
    finally{clearTimeout(timer);for(const x of f.querySelectorAll('button'))x.disabled=false;}
  });
  seModoAlta(false);const f=document.getElementById('seForm');try{f.elements.usuario.value=localStorage.getItem('asistenciaQR.usuario')||'';}catch(_){} document.getElementById('seCambiar').onclick=()=>seModoAlta(f.elements.nombre.closest('label').hidden);document.getElementById('cameraButton').addEventListener('click',reanudarEscaneo);
  const lector=document.getElementById('seLector');
  try{seSoloLector=localStorage.getItem('asistenciaQR.lectorHID')==='1';}catch(_){}
  lector.checked=seSoloLector;
  lector.onchange=async e=>{seSoloLector=e.target.checked;try{localStorage.setItem('asistenciaQR.lectorHID',seSoloLector?'1':'0');}catch(_){}if(seSoloLector){await detenerCamara();document.getElementById('cameraStatus').textContent='Lector HID activo · cámara apagada';}else if(seActivo())await iniciarCamara();};
  document.getElementById('seSalir').onclick=async()=>{const s=seSesion;seCerrar();if(s&&navigator.onLine){const c=new AbortController(),t=setTimeout(()=>c.abort(),15000);try{const r=await sePeticion({action:'logout',token:s.token,dispositivo:seDispositivo},c.signal);const d=await r.json();if(!d.ok)throw new Error('No confirmado');}catch(_){document.getElementById('seMensaje').textContent='Sesión local cerrada. Revocación remota no confirmada.';}finally{clearTimeout(t);}}};
  setInterval(()=>{if(seSesion&&!seActivo())seCerrar('Sesión vencida o fuera de horario. Los pendientes se conservan.');},1000);
  try{const s=JSON.parse(localStorage.getItem(SE_CLAVE)||'null');if(seValida(s)&&(s.rol==='MASTER'||!seFinSemana()))void seAbrir(s);else localStorage.removeItem(SE_CLAVE);}catch(_){try{localStorage.removeItem(SE_CLAVE);}catch(__){}}
}
/* =====================================================
       CONFIGURACIÓN
       ===================================================== */
    const API_URL =
      "https://script.google.com/macros/s/AKfycbyCnVZ4mkq92Cx788c-FJFcnwxw4OW8IWAGWwIMv-sMB1iwz1E2eIwfqzBeTOG4Ootr/exec";
   
    /* =====================================================
       VARIABLES
       ===================================================== */

    let scanner = null;

    // Modos de cámara: no se guardan en IndexedDB ni afectan asistencias.
    const CLAVE_MODO = "asistenciaQR.modoEscaneo";
    let modoEscaneo = "normal";
    try { if (localStorage.getItem(CLAVE_MODO) === "rapido") modoEscaneo = "rapido"; } catch (_) {}
    let ultimoCodigoRapido = "";
    let ultimoCodigoRapidoEn = 0;
    let ultimoSinQR = 0;
    let inicioSinQR = 0;
    const ESPERA_MISMO_QR_MS = 2500;
    const AUSENCIA_QR_MS = 1400;
    let cambiandoModo = false;


    let procesando = false;

    let qrBloqueado = false;

    let sincronizando = false;

    let db = null;

    let internetReal = null; // null = verificando; true = backend disponible; false = sin respuesta

    let fallosRed = 0;
    function registrarEstadoRed(ok) {
      if (ok) { fallosRed = 0; internetReal = navigator.onLine ? true : false; }
      else if (!navigator.onLine) { fallosRed = 2; internetReal = false; }
      else if (++fallosRed >= 2) internetReal = false;
    }

    /* Evita aceptar lecturas antes de disponer de la lista local de alumnos. */
    let datosInicialesListos = false;

    let ultimaVerificacionInternet = 0;
    const registrosEnRevision = new Set();
    let temporizadorAvisoOffline = null;
    let revisionConexionEnCurso = false;
    const INTERVALO_REVISION_CONEXION = 25000;
    const DURACION_RESULTADO_OFFLINE = 4000;


    /* =====================================================
       LECTOR TIPO PISTOLA
       ===================================================== */

    /*
     * La pistola lectora (USB/OTG o Bluetooth) se
     * comporta como un teclado: escribe el código y
     * lo cierra con Enter. No usa la cámara ni
     * html5-qrcode.
     *
     * Estas variables acumulan esa escritura hasta
     * el Enter y la envían por la misma ruta que
     * usa la cámara.
     */

    let bufferLector = "";

    let temporizadorBufferLector = null;

    const COLA_LECTOR = [];

    let procesandoColaLector = false;

    let lectorDetectado = false;

    /* Evita dos recuperaciones de cámara al mismo tiempo. */
    let recuperandoCamara = false;

    /* Las teclas de un mismo código llegan en menos de este tiempo. */
    const ESPERA_BUFFER_LECTOR = 700;


    /*
     * Tiempo máximo de espera para una petición
     * al servidor.
     *
     * Si el servidor no responde, la asistencia
     * se guarda automáticamente en el dispositivo.
     */

    const TIMEOUT_RED = 30000; // margen para redes móviles lentas y Apps Script


    /* Cada cuánto se vuelve a descargar la lista de alumnos. */
    const INTERVALO_CARGA_ALUMNOS = 120000;

    let ultimaCargaAlumnos = 0;

    let ultimoResumen = 0;


    /*
     * QR genéricos para alumnos sin credencial.
     *
     * Se pueden escanear muchas veces: cada lectura
     * cuenta como un alumno sin credencial del día.
     */
    const QR_GENERICOS = {

      "SINCREDENCIAL-HOMBRE":
        "Sin credencial · Hombre",

      "SINCREDENCIAL-MUJER":
        "Sin credencial · Mujer"

    };


    /* =====================================================
       BASE DE DATOS
       ===================================================== */

    const DB_NAME =
      "AsistenciaQR";

    const DB_VERSION =
      1;


    /* =====================================================
       ABRIR BASE DE DATOS
       ===================================================== */

    function abrirBaseDatos() {

      return new Promise(
        function(resolve, reject) {

          const request =
            indexedDB.open(
              DB_NAME,
              DB_VERSION
            );


          request.onupgradeneeded =
            function(event) {

              const database =
                event.target.result;


              if (
                !database.objectStoreNames.contains(
                  "alumnos"
                )
              ) {

                database.createObjectStore(
                  "alumnos",
                  {
                    keyPath: "idQR"
                  }
                );

              }


              if (
                !database.objectStoreNames.contains(
                  "asistencias"
                )
              ) {

                const store =
                  database.createObjectStore(
                    "asistencias",
                    {
                      keyPath: "id",
                      autoIncrement: true
                    }
                  );


                store.createIndex(
                  "estado",
                  "estado",
                  {
                    unique: false
                  }
                );

              }

            };


          request.onsuccess =
            function(event) {

              db =
                event.target.result;


              /*
               * Si IndexedDB se cierra inesperadamente,
               * intentamos mantener la aplicación operativa.
               */

              db.onversionchange =
                function() {

                  db.close();

                };


              resolve(db);

            };


          request.onerror =
            function() {

              reject(
                request.error
              );

            };

        }
      );

    }


    /* Normaliza estados enviados por Apps Script (booleanos) y Sheets (texto). */
    function normalizarActivo(valor) {
      if (valor === true || valor === 1) return true;
      if (valor === false || valor === 0) return false;
      const texto = String(valor ?? "").trim().normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "").toLowerCase();
      if (["si", "true", "1", "activo", "activa", "yes"].includes(texto)) return true;
      if (["no", "false", "0", "inactivo", "inactiva"].includes(texto)) return false;
      return null;
    }

    /* =====================================================
       GUARDAR ALUMNOS
       ===================================================== */

    function guardarAlumnos(alumnos) {

      return new Promise(
        function(resolve, reject) {

          if (!db) {

            resolve();

            return;

          }


          const transaction =
            db.transaction(
              "alumnos",
              "readwrite"
            );


          const store =
            transaction.objectStore(
              "alumnos"
            );


          // Rechazar respuestas incompletas antes de borrar una caché válida.
          if (!Array.isArray(alumnos) || alumnos.length === 0 ||
              alumnos.some(a => !a || !String(a.idQR || "").trim() ||
                normalizarActivo(a.activo) === null)) {
            reject(new Error("Lista de alumnos incompleta o con estados inválidos; se conserva la caché local."));
            return;
          }

          /*
           * Eliminamos la caché anterior.
           *
           * Así un alumno eliminado de Google Sheets
           * no permanece en el dispositivo.
           */

          store.clear();


          /*
           * Guardamos solamente la lista actual.
           */

          alumnos.forEach(
            function(alumno) {

              store.put({

                idQR:
                  String(
                    alumno.idQR || ""
                  ).trim(),

                nombre:
                  alumno.nombre || "",

                grupo:
                  alumno.grupo || "",

                genero: alumno.genero || "",
                activo:
                  normalizarActivo(alumno.activo)

              });

            }
          );


          transaction.oncomplete =
            function() {

              resolve();

            };


          transaction.onerror =
            function() {

              reject(
                transaction.error
              );

            };

        }
      );

    }


    /* =====================================================
       OBTENER ALUMNO LOCAL
       ===================================================== */

    function obtenerAlumnoLocal(idQR) {

      return new Promise(
        function(resolve, reject) {

          if (!db) {

            resolve(null);

            return;

          }


          const transaction =
            db.transaction(
              "alumnos",
              "readonly"
            );


          const store =
            transaction.objectStore(
              "alumnos"
            );


          const request =
            store.get(
              String(idQR).trim()
            );


          request.onsuccess =
            function() {

              resolve(
                request.result ||
                null
              );

            };


          request.onerror =
            function() {

              reject(
                request.error
              );

            };

        }
      );

    }


    /* =====================================================
       OBTENER TODOS LOS ALUMNOS
       ===================================================== */

    function obtenerTodosLosAlumnos() {

      return new Promise(
        function(resolve, reject) {

          if (!db) {

            resolve([]);

            return;

          }


          const transaction =
            db.transaction(
              "alumnos",
              "readonly"
            );


          const store =
            transaction.objectStore(
              "alumnos"
            );


          const request =
            store.getAll();


          request.onsuccess =
            function() {

              resolve(
                request.result || []
              );

            };


          request.onerror =
            function() {

              reject(
                request.error
              );

            };

        }
      );

    }


    /* =====================================================
       OBTENER ASISTENCIAS
       ===================================================== */

    function obtenerTodasLasAsistencias() {

      return new Promise(
        function(resolve, reject) {

          if (!db) {

            resolve([]);

            return;

          }


          const transaction =
            db.transaction(
              "asistencias",
              "readonly"
            );


          const store =
            transaction.objectStore(
              "asistencias"
            );


          const request =
            store.getAll();


          request.onsuccess =
            function() {

              resolve(
                request.result || []
              );

            };


          request.onerror =
            function() {

              reject(
                request.error
              );

            };

        }
      );

    }


    /* =====================================================
       GUARDAR ASISTENCIA LOCAL
       ===================================================== */

    function guardarAsistenciaLocal(
      asistencia
    ) {

      return new Promise(
        function(resolve, reject) {

          if (!db) {

            reject(
              new Error(
                "IndexedDB no está disponible."
              )
            );

            return;

          }


          const transaction =
            db.transaction(
              "asistencias",
              "readwrite"
            );


          const store =
            transaction.objectStore(
              "asistencias"
            );


          const solicitud =
            store.add(
              asistencia
            );


          transaction.oncomplete =
            function() {

              /*
               * Se devuelve la clave generada para poder
               * actualizar el estado del registro después.
               */
              resolve(
                solicitud.result
              );

            };


          transaction.onerror =
            function() {

              reject(
                transaction.error
              );

            };

        }
      );

    }


    /* =====================================================
       OBTENER PENDIENTES
       ===================================================== */

    function obtenerPendientes() {

      return new Promise(
        function(resolve, reject) {

          if (!db) {

            resolve([]);

            return;

          }


          const transaction =
            db.transaction(
              "asistencias",
              "readonly"
            );


          const store =
            transaction.objectStore(
              "asistencias"
            );


          /*
           * Utilizamos el índice estado.
           *
           * Esto es más eficiente que getAll()
           * y filtrar después.
           */

          const indice =
            store.index(
              "estado"
            );


          const request =
            indice.getAll(
              "pendiente"
            );


          request.onsuccess =
            function() {

              resolve(
                request.result || []
              );

            };


          request.onerror =
            function() {

              reject(
                request.error
              );

            };

        }
      );

    }


    /* =====================================================
       ACTUALIZAR PENDIENTES
       ===================================================== */

    async function actualizarPendientes() {

      try {

        const pendientes =
          await obtenerPendientes();


        document.getElementById(
          "pendientes"
        ).textContent =
          pendientes.length;


        document.getElementById(
          "syncButton"
        ).disabled =
          pendientes.length === 0;


      }
      catch(error) {

        seMonEvento('ALMACENAMIENTO');
        console.error(
          "Error actualizando pendientes:",
          error
        );

      }

    }


    /* =====================================================
       MOSTRAR RESULTADO
       ===================================================== */

    let eventoVisible = null;
    function mostrarResultado(
      icono,
      titulo,
      detalle,
      clase
    ) {

      eventoVisible = null;
      const resultado =
        document.getElementById(
          "resultado"
        );

      // Un resultado nuevo cancela el aviso offline programado previamente.
      if (temporizadorAvisoOffline !== null) {
        clearTimeout(temporizadorAvisoOffline);
        temporizadorAvisoOffline = null;
      }

      resultado.className =
        "result " + (clase || "");


      /*
       * Se usa textContent y no innerHTML.
       *
       * El nombre y el mensaje vienen de
       * Google Sheets: si fueran HTML,
       * se interpretarían en el dispositivo.
       */

      function texto(tag, claseNodo, contenido) {

        const nodo =
          document.createElement(tag);

        nodo.className = claseNodo;
        nodo.textContent =
          contenido == null
            ? ""
            : String(contenido);

        return nodo;

      }


      const contenedor =
        document.createElement("div");

      contenedor.append(
        texto("div", "result-icon", icono),
        texto("div", "result-title", titulo),
        texto("div", "result-detail", detalle)
      );


      resultado.replaceChildren(contenedor);

    }

    function mostrarBannerOffline() {
      // Durante la verificación inicial no afirmamos que no hay conexión.
      if (navigator.onLine && internetReal !== false) return;
      mostrarResultado("📱", "Modo sin conexión",
        "Las nuevas asistencias se guardarán automáticamente en este dispositivo.", "offline");
    }

    function programarRetornoBannerOffline() {
      if (temporizadorAvisoOffline !== null) clearTimeout(temporizadorAvisoOffline);
      temporizadorAvisoOffline = setTimeout(function() {
        temporizadorAvisoOffline = null;
        if (!navigator.onLine || internetReal === false) mostrarBannerOffline();
      }, DURACION_RESULTADO_OFFLINE);
    }

    /* =====================================================
       CONEXIÓN
       ===================================================== */

    function actualizarConexion() {
      const estabaOffline = document.getElementById("connectionStatus")?.dataset?.modo === "offline";
      const ahoraOffline = !navigator.onLine || internetReal === false;
      const status = document.getElementById("connectionStatus");
      const texto = document.getElementById("connectionText");
      if (!status || !texto) return;
      if (!navigator.onLine) {
        status.classList.add("offline");
        texto.textContent = "Sin conexión";
      } else if (internetReal === null) {
        status.classList.add("offline");
        texto.textContent = "Verificando conexión...";
      } else if (internetReal === true) {
        status.classList.remove("offline");
        texto.textContent = "Conectado · V.SE";
      } else {
        status.classList.add("offline");
        texto.textContent = "Servidor sin respuesta · V.SE";
      }
      status.dataset.modo = ahoraOffline ? "offline" : "online";
      if (ahoraOffline && !estabaOffline && !procesando && !sincronizando) {
        mostrarBannerOffline();
      }
      if (!ahoraOffline && temporizadorAvisoOffline !== null) {
        clearTimeout(temporizadorAvisoOffline);
        temporizadorAvisoOffline = null;
      }
    }

    function actualizarEstadoLista() {
      const estado = document.getElementById("cameraStatus");
      if (!estado || !scanner || qrBloqueado) return;
      estado.textContent = datosInicialesListos
        ? "Cámara activa · lista local disponible"
        : "Cámara activa · cargando lista...";
    }

    /* =====================================================
       CARGAR ALUMNOS
       ===================================================== */

    async function cargarAlumnos() {

      /*
       * OFFLINE:
       *
       * No hacemos ninguna petición.
       */

      if (!navigator.onLine) {

        await actualizarTotalAlumnos();

        return;

      }


      try {

        const controller =
          new AbortController();


        const timeout =
          setTimeout(
            function() {

              controller.abort();

            },
            TIMEOUT_RED
          );


        const response =
          await seFetch(
            "alumnos",
            {
              method: "GET",
              cache: "no-store",
              signal:
                controller.signal
            }
          );


        clearTimeout(
          timeout
        );


        if (!response.ok) {

          throw new Error(
            "HTTP " +
            response.status
          );

        }


        const data =
          await response.json();


        if (
          data.ok &&
          Array.isArray(
            data.alumnos
          )
        ) {

          await guardarAlumnos(
            data.alumnos
          );


          registrarEstadoRed(true);


          actualizarConexion();
          return true;
        }
        return false;

      }
      catch(error) {

        console.warn(
          "No fue posible actualizar alumnos:",
          error
        );


        /*
         * No borramos la caché local.
         *
         * Se conserva para poder trabajar offline.
         */

        registrarEstadoRed(false);


        await actualizarTotalAlumnos();

        actualizarConexion();

      }

    }


    /* =====================================================
       CONTAR ALUMNOS ACTIVOS
       ===================================================== */

    async function actualizarTotalAlumnos() {

      try {

        const alumnos =
          await obtenerTodosLosAlumnos();


        const activos =
          alumnos.filter(
            function(alumno) {

              return normalizarActivo(alumno.activo) === true;

            }
          );


        document.getElementById(
          "totalAlumnos"
        ).textContent =
          activos.length;

      }
      catch(error) {

        console.error(
          "Error contando alumnos:",
          error
        );

      }

    }


    /* =====================================================
       FECHA
       ===================================================== */

    function obtenerFecha() {

      const ahora =
        new Date();


      const dia =
        String(
          ahora.getDate()
        ).padStart(
          2,
          "0"
        );


      const mes =
        String(
          ahora.getMonth() + 1
        ).padStart(
          2,
          "0"
        );


      const año =
        ahora.getFullYear();


      return (
        dia +
        "/" +
        mes +
        "/" +
        año
      );

    }


    /* =====================================================
       HORA
       ===================================================== */

    function obtenerHora() {

      const ahora =
        new Date();


      const horas =
        String(
          ahora.getHours()
        ).padStart(
          2,
          "0"
        );


      const minutos =
        String(
          ahora.getMinutes()
        ).padStart(
          2,
          "0"
        );


      const segundos =
        String(
          ahora.getSeconds()
        ).padStart(
          2,
          "0"
        );


      return (
        horas +
        ":" +
        minutos +
        ":" +
        segundos
      );

    }

    /* =====================================================
       CLASIFICACIÓN DE ENTRADA
       ===================================================== */

    function calcularEstatusEntrada(hora) {
      const texto = String(hora || "").trim();
      const partes = texto.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);

      if (!partes) return "Hora no disponible";

      const h = Number(partes[1]);
      const m = Number(partes[2]);
      const s = Number(partes[3] || 0);

      if (h > 23 || m > 59 || s > 59) {
        return "Hora no disponible";
      }

      return (h * 3600 + m * 60 + s) >= (14 * 3600 + 11 * 60)
        ? "Retardo"
        : "A tiempo";
    }


    /* =====================================================
       RESUMEN
       ===================================================== */

    let consultaResumen = null;
    let revisionConfirmaciones = 0;
    async function actualizarResumenAsistencia(forzar = false) {
      if (consultaResumen) {
        const anterior = await consultaResumen;
        if (!forzar) return anterior;
        if (consultaResumen) return consultaResumen;
      }
      const tarea = consultarResumen(forzar);
      consultaResumen = tarea;
      try { return await tarea; } finally { if (consultaResumen === tarea) consultaResumen = null; }
    }
    async function consultarResumen(forzar) {

      if (!navigator.onLine) {

        return;

      }


      /*
       * Varias lecturas seguidas comparten una sola
       * consulta: el contador se refresca con un margen
       * de segundos en lugar de pedirlo en cada registro.
       */

      if (
        !forzar && Date.now() - ultimoResumen < 4000
      ) {

        return;

      }


      ultimoResumen =
        Date.now();


      try {

        const revision = revisionConfirmaciones;
        const confirmadas = (await obtenerTodasLasAsistencias()).filter(a => a.estado === "sincronizada" && a.fecha === obtenerFecha());
        const controller =
          new AbortController();


        const timeout =
          setTimeout(
            function() {

              controller.abort();

            },
            TIMEOUT_RED
          );


        const response =
          await seFetch(
            "resumen",
            {
              method: "GET",
              cache: "no-store",
              signal:
                controller.signal
            }
          );


        clearTimeout(
          timeout
        );


        if (!response.ok) {

          throw new Error(
            "HTTP " +
            response.status
          );

        }


        const data =
          await response.json();


        if (!data.ok || data.version !== "V.SE" || data.fecha !== obtenerFecha() || !Array.isArray(data.idsRegistrados) || !Array.isArray(data.eventos)) {
          const texto = document.getElementById("connectionText");
          if (texto) texto.textContent = "Revisar servidor V.SE / fecha";
          throw new Error("Resumen incompatible: verificar implementación V.SE y zona horaria");
        }
        if (revision !== revisionConfirmaciones || sincronizando) return false;
        registrarEstadoRed(true);
        const idsServidor = new Set(data.idsRegistrados);
        const eventosServidor = new Set(data.eventos);
        // Solo retirar confirmaciones previas ausentes del resumen válido del día.
        // Nunca borrar pendientes ni confirmaciones creadas durante la consulta.
        for (const a of confirmadas) {
          const generico = Object.prototype.hasOwnProperty.call(QR_GENERICOS, a.idQR);
          if (generico ? (a.evento && !eventosServidor.has(a.evento)) : !idsServidor.has(a.idQR)) {
            await eliminarAsistencia(a.id);
          }
        }
        resumenServidor = data;
        const total =
          Number(
            data.totalActivos
          ) || 0;


        const ingresados =
          Number(
            data.hanIngresado
          ) || 0;


        const faltan =
          Number(
            data.faltan
          ) || 0;


        const porcentaje =
          Number(
            data.porcentaje
          ) || 0;


        document.getElementById(
          "totalAlumnos"
        ).textContent =
          total;


        document.getElementById(
          "totalActivos"
        ).textContent =
          total;


        document.getElementById(
          "hanIngresado"
        ).textContent =
          ingresados;


        document.getElementById(
          "faltanIngresar"
        ).textContent =
          faltan;


        document.getElementById(
          "porcentajeAsistencia"
        ).textContent =
          porcentaje +
          "%";


        document.getElementById(
          "barraProgreso"
        ).style.width =
          Math.min(
            100,
            Math.max(
              0,
              porcentaje
            )
          ) +
          "%";


        await refrescarContadoresLocales();
        actualizarConexion();
        return true;

      }
      catch(error) {

        console.warn(
          "No se pudo actualizar el resumen:",
          error
        );
        registrarEstadoRed(false);
        actualizarConexion();

      }

    }


    /* =====================================================
       DUPLICADO LOCAL
       ===================================================== */

    async function verificarDuplicadoLocal(
      idQR,
      fecha
    ) {

      const coincide = a => String(a.idQR).trim() === String(idQR).trim() && a.fecha === fecha;
      let locales = (await obtenerTodasLasAsistencias()).filter(coincide);
      if (locales.some(a => a.estado !== "sincronizada")) return true;
      if (navigator.onLine && (locales.length || (resumenServidor?.fecha === fecha && resumenServidor.idsRegistrados.includes(idQR)))) {
        const actualizado = await actualizarResumenAsistencia(true);
        locales = (await obtenerTodasLasAsistencias()).filter(coincide);
        if (locales.some(a => a.estado !== "sincronizada")) return true;
        if (actualizado && resumenServidor?.fecha === fecha) return resumenServidor.idsRegistrados.includes(idQR);
      }
      return locales.length > 0 || (resumenServidor?.fecha === fecha && resumenServidor.idsRegistrados.includes(idQR));

    }


    /* =====================================================
       ACTUALIZAR ESTADO DE UN REGISTRO
       ===================================================== */

    function actualizarEstadoAsistencia(
      id,
      estado
    ) {

      return new Promise(
        function(resolve, reject) {

          if (!db || id == null) {

            resolve();
            return;

          }


          const transaction =
            db.transaction(
              "asistencias",
              "readwrite"
            );


          const store =
            transaction.objectStore(
              "asistencias"
            );


          const request =
            store.get(id);


          request.onsuccess =
            function() {

              const registro =
                request.result;


              if (!registro) return;


              registro.estado =
                estado;


              store.put(registro);

            };


          transaction.oncomplete =
            function() {

              resolve();

            };


          transaction.onerror =
            function() {

              reject(
                transaction.error
              );

            };

        }
      );

    }


    /* =====================================================
       NORMALIZAR REGISTROS AL INICIAR
       ===================================================== */

    /*
     * Un registro "registrada" quedó mostrado al operador
     * pero sin respuesta del servidor (la app se cerró).
     * Se convierte en pendiente para no perderlo.
     *
     * Las confirmaciones "sincronizada" de días anteriores
     * solo servían para detectar duplicados: se borran.
     */
    async function normalizarRegistrosAlIniciar() {

      try {

        const asistencias =
          await obtenerTodasLasAsistencias();

        const hoy =
          obtenerFecha();


        for (const item of asistencias) {

          if (item.estado === "registrada") {

            await actualizarEstadoAsistencia(
              item.id,
              "pendiente"
            );

          }
          else if (
            item.estado === "sincronizada" &&
            item.fecha !== hoy
          ) {

            await eliminarAsistencia(
              item.id
            );

          }

        }

      }
      catch(error) {

        console.warn(
          "No se pudieron normalizar los registros:",
          error
        );

      }

    }


    /* =====================================================
       CONFIRMAR CON EL SERVIDOR (SEGUNDO PLANO)
       ===================================================== */

    /*
     * La asistencia ya se mostró al operador.
     * Aquí se confirma con Google Sheets sin hacerlo esperar.
     */
    /* =====================================================
       REGISTRO INMEDIATO
       ===================================================== */

    /*
     * Registra con la copia local del alumno y responde al
     * instante.
     *
     * Antes se esperaba a la Apps Script en cada lectura;
     * ahora la pantalla responde de inmediato y el servidor
     * se confirma en segundo plano.
     *
     * El tercer parámetro indica un QR genérico (sin
     * credencial): esos no se buscan como alumno y se pueden
     * escanear varias veces.
     */
    async function registrarAlInstante(
      alumno,
      idQR,
      nombreGenerico, sinCredencial = false, generoQR = ""
    ) {
      if (!seActivo()) return;

      const esGenerico =
        Boolean(nombreGenerico);


      /* ==========================================
         ACTIVO
         ========================================== */

      if (!esGenerico) {

        const activo =
          normalizarActivo(
            alumno.activo
          );


        if (activo === null) {

          mostrarResultado(
            "⚠️",
            "Estado local desconocido",
            alumno.nombre +
            " · " +
            alumno.grupo +
            "\nActualiza la lista de alumnos cuando recuperes la conexión.",
            "error"
          );

          return;

        }


        if (activo === false) {

          mostrarResultado(
            "🚫",
            "Alumno inactivo",
            alumno.nombre +
            " · " +
            alumno.grupo +
            "\nNo tiene autorización para registrar asistencia.",
            "error"
          );

          return;

        }

      }


      /* ==========================================
         FECHA / HORA
         ========================================== */

      const fecha =
        obtenerFecha();

      const hora =
        obtenerHora();

      const estatus =
        calcularEstatusEntrada(hora);

      const nombre =
        esGenerico
          ? nombreGenerico
          : alumno.nombre;

      const grupo = alumno.grupo;


      /* ==========================================
         DUPLICADO (SOLO ALUMNOS CON CREDENCIAL)
         ========================================== */

      if (!esGenerico) {

        const duplicado =
          await verificarDuplicadoLocal(
            idQR,
            fecha
          );


        if (duplicado) {

          mostrarResultado(
            "⚠️",
            "Asistencia duplicada",
            nombre +
            " · " +
            grupo +
            "\nID: " + idQR + " · Registro previo detectado (servidor o copia local).",
            "error"
          );

          return;

        }

      }


      /* ==========================================
         GUARDAR
         ========================================== */

      if (!seActivo()) return;
      const registro = {

        idQR:
          String(idQR).trim(),

        nombre:
          nombre,

        grupo:
          grupo,

        fecha:
          fecha,

        hora:
          hora,

        estatus:
          estatus,

        /* "registrada": mostrada, pendiente de confirmar. */
        estado:
          "pendiente",

        evento: crypto.randomUUID(),
        tipo: sinCredencial ? "Sin credencial" : "Con credencial",
        genero: sinCredencial ? generoQR : "",
        generico:
          esGenerico

      };


      const enLinea =
        navigator.onLine;


      try {

        registro.id =
          await guardarAsistenciaLocal(
            registro
          );

      }
      catch(error) {

        console.error(
          "No se pudo guardar en el dispositivo:",
          error
        );


        mostrarResultado(
          "❌",
          "Error local",
          "No fue posible guardar la asistencia en el dispositivo.",
          "error"
        );

        return;

      }


      mostrarResultado(
        esGenerico ? "🪪" : "✓",
        esGenerico
          ? nombre
          : "Asistencia guardada",
        (esGenerico
          ? "Alumno sin credencial · " + grupo
          : nombre + " · " + grupo + (sinCredencial ? " · Sin credencial · " + (generoQR === "H" ? "Hombre" : "Mujer") : "")) +
        "\nHora: " + hora +
        "\nEstado: " + estatus +
        (enLinea
          ? "\nPendiente de confirmación en Sheets."
          : "\nSin conexión. Pendiente de sincronizar."),
        "offline"
      );


      eventoVisible = registro.evento;
      await actualizarPendientes();
      await refrescarContadoresLocales();
      if (enLinea && internetReal !== false) void sincronizarPendientes();
      else programarRetornoBannerOffline();

    }


    /* =====================================================
       REGISTRAR OFFLINE
       ===================================================== */

    async function registrarOffline(
      idQR
    ) {
      if (!seActivo()) return;

      try {

        const alumno =
          await obtenerAlumnoLocal(
            idQR
          );


        /* ==========================================
           NO ENCONTRADO
           ========================================== */

        if (!alumno) {

          mostrarResultado(
            "❌",
            "Código no registrado",
            "Este alumno no está disponible en la información local del dispositivo.",
            "error"
          );

          return;

        }


        /* ==========================================
           ACTIVO
           ========================================== */

        const activo = normalizarActivo(alumno.activo);

        if (activo === null) {
          mostrarResultado("⚠️", "Estado local desconocido",
            alumno.nombre + " · " + alumno.grupo +
            "\nActualiza la lista de alumnos cuando recuperes la conexión.", "error");
          return;
        }

        if (activo === false) {

          mostrarResultado(
            "🚫",
            "Alumno inactivo",
            alumno.nombre +
            " · " +
            alumno.grupo +
            "\nNo tiene autorización para registrar asistencia.",
            "error"
          );

          return;

        }


        /* ==========================================
           FECHA / HORA
           ========================================== */

        // Fecha del dispositivo en el momento de la lectura; evita
        // reutilizar una fecha del servidor de un día anterior.
        const fecha = obtenerFecha();


        const hora =
          obtenerHora();

        const estatus =
          calcularEstatusEntrada(hora);


        /* ==========================================
           DUPLICADO
           ========================================== */

        const duplicado =
          await verificarDuplicadoLocal(
            idQR,
            fecha
          );


        if (duplicado) {

          mostrarResultado(
            "⚠️",
            "Asistencia duplicada",
            alumno.nombre +
            " · " +
            alumno.grupo +
            "\nID: " + idQR + " · Registro previo detectado (servidor o copia local).",
            "error"
          );

          return;

        }


        /* ==========================================
           GUARDAR
           ========================================== */

        await guardarAsistenciaLocal({

          idQR:
            String(idQR).trim(),

          nombre:
            alumno.nombre,

          grupo:
            alumno.grupo,

          fecha:
            fecha,

          hora:
            hora,

          estatus:
            estatus,

          estado:
            "pendiente"

        });


        await actualizarPendientes();


        mostrarResultado(
          "📱",
          "Asistencia guardada",
          alumno.nombre +
          " · " +
          alumno.grupo +
          "\nHora: " + hora + "\nEstado: " + estatus +
          "\nSin conexión. Pendiente de sincronizar.",
          "offline"
        );
        programarRetornoBannerOffline();

      }
      catch(error) {

        console.error(
          "Error guardando offline:",
          error
        );


        mostrarResultado(
          "❌",
          "Error local",
          "No fue posible guardar la asistencia en el dispositivo.",
          "error"
        );

      }

    }


    /* =====================================================
       PROCESAR QR
       ===================================================== */

    // Selector obligatorio, también disponible sin conexión.
    function seleccionarGrupoGenerico(nombre) {
      return new Promise(resolve => {
        const panel = document.createElement('dialog');
        panel.style.cssText = 'width:min(92vw,420px);border:0;border-radius:16px;padding:20px;background:white;color:#0f172a;box-shadow:0 8px 40px #0005';
        const titulo = document.createElement('h2');
        titulo.textContent = nombre;
        titulo.style.color = nombre.endsWith('Hombre') ? '#1d4ed8' : '#be185d';
        panel.append(titulo);
        const ayuda = document.createElement('p'); ayuda.textContent = 'Selecciona el grupo'; panel.append(ayuda);
        let terminado = false;
        function finalizar(grupo) { if (terminado) return; terminado = true; panel.close(); panel.remove(); resolve(grupo); }
        for (const grado of [1,2,3]) {
          const fila = document.createElement('div'); fila.style.cssText = 'display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;margin:10px 0';
          for (const letra of ['A','B','C','D']) {
            const grupo = grado + '°' + letra;
            const b = document.createElement('button'); b.type='button'; b.textContent=grupo;
            b.style.cssText='padding:14px 0;border:1px solid #94a3b8;border-radius:8px;background:#f1f5f9;color:#0f172a;font-size:16px;font-weight:700';
            b.onclick=()=>finalizar(grupo); fila.append(b);
          } panel.append(fila);
        }
        const cancelar=document.createElement('button'); cancelar.type='button'; cancelar.textContent='Cancelar registro'; cancelar.style.cssText='width:100%;padding:12px;margin-top:12px'; cancelar.onclick=()=>finalizar(null); panel.append(cancelar);
        panel.addEventListener('cancel', e=>{e.preventDefault(); finalizar(null);});
        document.body.append(panel); panel.showModal();
      });
    }

    async function procesarQR(
      idQR
    ) {
      if (seUpdateAplicando || !seActivo() || !datosInicialesListos) return;

      /*
       * Evita que el mismo QR sea procesado
       * varias veces por la cámara.
       */

      if (procesando) {

        return;

      }


      procesando =
        true;


      try {

        idQR =
          String(
            idQR || ""
          ).trim();


        if (!idQR) {

          return;

        }


        /* ==========================================
           QR GENÉRICO (SIN CREDENCIAL)
           ========================================== */

        const generico = Object.prototype.hasOwnProperty.call(QR_GENERICOS, idQR) ? QR_GENERICOS[idQR] : null;


        if (generico) {
          qrBloqueado = true;
          await detenerCamara();
          document.getElementById("cameraStatus").textContent = "Selecciona el grupo · cámara detenida";
          const grupo = await seleccionarGrupoGenerico(generico);
          document.getElementById("cameraButton").hidden = false;
          if (!grupo) {
            mostrarResultado("ℹ️", "Registro cancelado", "Escanea nuevamente cuando estés listo.", "");
            return;
          }
          const sexo = idQR.endsWith('HOMBRE') ? 'H' : 'M';
          const alumno = await seleccionarAlumnoSinCredencial(grupo, sexo);
          if (!alumno) { mostrarResultado('ℹ️','Registro cancelado','No se registró asistencia.',''); return; }
          await registrarAlInstante(alumno, alumno.idQR, null, true, sexo);

          return;

        }


        /* ==========================================
           RESPUESTA INMEDIATA CON LA COPIA LOCAL
           ========================================== */

        const alumnoLocal = await obtenerAlumnoLocal(idQR);
        if (alumnoLocal) { await registrarAlInstante(alumnoLocal, idQR); return; }

        /* ==========================================
           OFFLINE DIRECTO
           ========================================== */

        if (!navigator.onLine) {

          registrarEstadoRed(false);


          actualizarConexion();


          await registrarOffline(
            idQR
          );


          return;

        }


        // Un QR desconocido exige actualizar el catálogo, no escribir directamente.
        await cargarAlumnos();
        if (!seActivo()) return;
        const actualizado = await obtenerAlumnoLocal(idQR);
        if (actualizado) await registrarAlInstante(actualizado,idQR);
        else mostrarResultado("❌","Código no registrado","Verifica el catálogo de alumnos.","error");

      }
      catch(error) {

        console.error(
          "Error procesando QR:",
          error
        );


        mostrarResultado(
          "❌",
          "Error",
          "No fue posible procesar el código QR.",
          "error"
        );

      }
      finally {

        procesando = false;

      }

    }


    /* =====================================================
       ELIMINAR ASISTENCIA LOCAL
       ===================================================== */

    function eliminarAsistencia(
      id
    ) {

      return new Promise(
        function(resolve, reject) {

          if (!db) {

            resolve();

            return;

          }


          const transaction =
            db.transaction(
              "asistencias",
              "readwrite"
            );


          const store =
            transaction.objectStore(
              "asistencias"
            );


          store.delete(
            id
          );


          transaction.oncomplete =
            function() {

              resolve();

            };


          transaction.onerror =
            function() {

              reject(
                transaction.error
              );

            };

        }
      );

    }


    /* =====================================================
       SINCRONIZAR PENDIENTES
       ===================================================== */

    async function sincronizarPendientes() {
      if (seUpdateAplicando || !seActivo()) return;
      if (sincronizando || !navigator.onLine || !db) {
        await actualizarPendientes();
        return;
      }
      sincronizando = true;
      const boton = document.getElementById("syncButton");
      let registradas = 0;
      let duplicadas = 0;
      let requierenRevision = 0;
      let errorDeRed = false;
      
      try {
        const pendientes = await obtenerPendientes();
        if (boton) {
          boton.disabled = true;
          boton.textContent = "Sincronizando " + pendientes.length + "...";
        }
        for (const asistencia of pendientes) {
          if (!navigator.onLine || !seActivo()) { errorDeRed = true; break; }
          
          const controller = new AbortController();
          const timeout = setTimeout(() => controller.abort(), TIMEOUT_RED);
          try {
            if (!asistencia.evento) {
              asistencia.evento = crypto.randomUUID();
              await guardarEventoExistente(asistencia);
            }
            const datos = {
              idQR: asistencia.idQR,
              fecha: asistencia.fecha,
              hora: asistencia.hora,
              evento: asistencia.evento,
              grupo: asistencia.grupo,
              tipo: asistencia.tipo, genero: asistencia.genero
            };
            const url = "sincronizar";
            const response = await seFetch(url, {
              method: "GET", cache: "no-store", signal: controller.signal, datos
            });
            if (!response.ok) throw new Error("HTTP " + response.status);
            const data = await response.json();
            const coincide = data && data.ok === true &&
              String(data.idQR || "").trim() === String(asistencia.idQR).trim() &&
              data.fecha === asistencia.fecha && data.eventoSolicitud === asistencia.evento &&
              (data.duplicado === true || data.evento === asistencia.evento);
            if (coincide) {
              revisionConfirmaciones++;
              await actualizarEstadoAsistencia(asistencia.id, "sincronizada");
              const duplicadoReal = data.duplicado === true && data.evento !== asistencia.evento;
              if (duplicadoReal) duplicadas++; else registradas++;
              registrarEstadoRed(true);
              if (eventoVisible === asistencia.evento) {
                mostrarResultado(duplicadoReal ? "⚠️" : "✓", duplicadoReal ? "Asistencia previamente registrada" : "Asistencia confirmada",
                  asistencia.nombre + " · " + asistencia.grupo + " · " + asistencia.idQR +
                  "\nHora: " + (data.hora || asistencia.hora) + "\nEstado: " + (data.estatus || asistencia.estatus), duplicadoReal ? "error" : "success");
              }
            } else {
              seMonEvento('SYNC_REVISION');
              registrosEnRevision.add(asistencia.id);
              requierenRevision++;
              console.warn("Asistencia pendiente de revisión:", asistencia.id);
            }
          } catch (error) {
            console.warn("Sincronización interrumpida; se conserva el registro:", error);
            errorDeRed = true;
            registrarEstadoRed(false);
            break;
          } finally {
            clearTimeout(timeout);
          }
        }
        if (requierenRevision) console.warn("Pendientes por revisar:", requierenRevision);
      } catch (error) {
        console.error("Error sincronizando:", error);
      } finally {
        sincronizando = false;
        await actualizarPendientes();
        await refrescarContadoresLocales();
        actualizarConexion();
        if (navigator.onLine) await actualizarResumenAsistencia(true);
        if (boton) boton.textContent = "Sincronizar pendientes";
      }
    }

    /* =====================================================
       CAMARA RESPONSIVA Y CONTROL DE ESTADOS
       ===================================================== */

    let operacionCamara = Promise.resolve();
    let camaraIniciando = false;
    let recuperacionEnCurso = false;
    let ultimaRecuperacion = 0;
    let camaraDeseada = true;

    function estadoVisualCamara(activa) {
      const contenedor = document.querySelector(".camera-wrapper");
      if (contenedor) contenedor.classList.toggle("camera-inactive", !activa);
    }

    // Encadena operaciones: nunca ejecutar stop/start simultaneamente.
    function encolarOperacionCamara(operacion) {
      const siguiente = operacionCamara.catch(() => {}).then(operacion);
      operacionCamara = siguiente.catch(() => {});
      return siguiente;
    }

    function detenerCamara() {
      camaraDeseada = false;
      return encolarOperacionCamara(async () => {
        const instancia = scanner;
        if (!instancia) {
          estadoVisualCamara(false);
          return;
        }
        try {
          await instancia.stop();
        } catch (error) {
          console.warn("La camara no pudo detenerse normalmente:", error);
        }
        try {
          await instancia.clear();
        } catch (error) {
          console.warn("No se pudo limpiar el lector:", error);
        }
        if (scanner === instancia) scanner = null;
        estadoVisualCamara(false);
      });
    }

    async function reanudarEscaneo() {
      if (procesando || procesandoColaLector) return;
      if (modoEscaneo === "rapido" && scanner && !qrBloqueado) return;
      const boton = document.getElementById("cameraButton");
      if (boton) {
        boton.disabled = true;
        boton.textContent = "Activando camara...";
      }
      try {
        // Permitir la siguiente lectura antes de activar el decodificador.
        qrBloqueado = false;
        await iniciarCamara();
        actualizarInterfazModo();
      } finally {
        if (boton) {
          boton.disabled = false;
          boton.textContent = "Escanear siguiente alumno";
        }
      }
    }

    function iniciarCamara() {
      if (!seActivo() || seSoloLector) return;
      camaraDeseada = true;
      return encolarOperacionCamara(async () => {
        if (scanner || camaraIniciando) return;
        if (document.hidden) return;
        if (typeof Html5Qrcode === "undefined") {
          estadoVisualCamara(false);
          document.getElementById("cameraStatus").textContent = "Lector no disponible";
          mostrarResultado("❌", "Lector QR no disponible",
            "No se cargo html5-qrcode. Comprueba el archivo de la libreria y la conexion.", "error");
          return;
        }
        camaraIniciando = true;
        const esIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) ||
          (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
        const opciones = { verbose: false };
        if (typeof Html5QrcodeSupportedFormats !== "undefined") {
          opciones.formatsToSupport = [Html5QrcodeSupportedFormats.QR_CODE];
        }
        const instancia = new Html5Qrcode("reader", opciones);
        scanner = instancia;
        try {
          await instancia.start(
            { facingMode: "environment" },
            {
              // Perfil moderado para Safari y mayor frecuencia en Android.
              fps: esIOS ? 12 : 18,
              disableFlip: true,
              qrbox: (width, height) => {
                const lado = Math.min(Math.floor(Math.min(width, height)), Math.max(50, Math.min(280, Math.floor(Math.min(width, height) * 0.75))));
                return { width: lado, height: lado };
              }
            },
            async (decodedText) => {
              if (!datosInicialesListos) {
                mostrarResultado("⏳", "Cargando lista de alumnos",
                  "Espera un momento antes de escanear.", "");
                return;
              }
              if (qrBloqueado || procesando || cambiandoModo) return;
              const codigo = String(decodedText || "").trim();
              if (!codigo) return;
              if (modoEscaneo === "rapido" && !Object.prototype.hasOwnProperty.call(QR_GENERICOS, codigo)) {
                const ahora = Date.now();
                const mismo = codigo === ultimoCodigoRapido;
                // Un QR que permanece frente a la cámara no vuelve a procesarse.
                // Se requiere que haya desaparecido durante un intervalo sostenido.
                if (mismo && (ahora - ultimoCodigoRapidoEn < ESPERA_MISMO_QR_MS ||
                    !inicioSinQR || ahora - ultimoSinQR > 500 || ahora - inicioSinQR < AUSENCIA_QR_MS)) {
                  inicioSinQR = 0;
                  return;
                }
                qrBloqueado = true;
                ultimoCodigoRapido = codigo;
                ultimoCodigoRapidoEn = ahora;
                inicioSinQR = 0;
                document.getElementById("cameraStatus").textContent = "Validando · cámara continua";
                try {
                  await procesarQR(codigo);
                  // Pausa corta; el bloqueo del mismo QR sigue vigente.
                  await dormir(120);
                } finally {
                  if (modoEscaneo === "rapido") {
                    qrBloqueado = false;
                    document.getElementById("cameraStatus").textContent =
                      "Cámara activa · lista para otro QR";
                    actualizarInterfazModo();
                  }
                }
              } else {
                qrBloqueado = true;
                document.getElementById("cameraButton").hidden = false;
                await detenerCamara();
                document.getElementById("cameraStatus").textContent =
                  "QR detectado · cámara detenida";
                await procesarQR(codigo);
              }
            },
            () => {
              if (modoEscaneo !== "rapido" || qrBloqueado) return;
              const ahora = Date.now();
              // El callback de fallo puede ocurrir intermitentemente aun con QR visible.
              // Solo se usa como señal de ausencia sostenida, no como prueba absoluta.
              if (!inicioSinQR || ahora - ultimoSinQR > 500) inicioSinQR = ahora;
              ultimoSinQR = ahora;
            }
          );
          estadoVisualCamara(true);
          document.getElementById("cameraStatus").textContent = datosInicialesListos
            ? "Camara activa · esperando QR" : "Camara activa · cargando lista...";
          const boton = document.getElementById("cameraButton");
          if (boton) {
            boton.disabled = false;
            boton.textContent = "Escanear siguiente alumno";
          }
        } catch (error) {
          seMonEvento('CAMARA');
          console.error("Error iniciando camara:", error);
          try { await instancia.clear(); } catch (_) {}
          if (scanner === instancia) scanner = null;
          camaraDeseada = false;
          estadoVisualCamara(false);
          document.getElementById("cameraStatus").textContent = "Camara no disponible";
          actualizarInterfazModo();
          const detalle = String(error?.name || error || "Error desconocido");
          mostrarResultado("📷", "No se pudo iniciar la cámara",
            "Comprueba los permisos y pulsa Escanear siguiente alumno.\nDetalle: " + detalle.slice(0, 180), "error");
        } finally {
          camaraIniciando = false;
        }
      });
    }


    /* =====================================================
       LECTOR TIPO PISTOLA
       ===================================================== */

    function dormir(ms) {

      return new Promise(function(resolve) {
        setTimeout(resolve, ms);
      });

    }


    function normalizarCodigoLector(texto) {

      return String(texto || "")
        .replace(/[\r\n\t]/g, "")
        .trim();

    }


    async function procesarLecturaDelLector(codigo) {

      let espera = 0;

      while (!datosInicialesListos && espera < 6000) {
        await dormir(200);
        espera += 200;
      }

      if (!datosInicialesListos) {

        mostrarResultado(
          "⏳",
          "Cargando lista de alumnos",
          "Espera un momento antes de escanear.",
          ""
        );

        return;

      }

      let esperaProceso = 0;

      while (procesando && esperaProceso < 12000) {
        await dormir(150);
        esperaProceso += 150;
      }

      if (procesando) {

        mostrarResultado(
          "⏳",
          "Espera un momento",
          "Hay una lectura en curso.",
          ""
        );

        return;

      }

      qrBloqueado = true;

      if (scanner) {

        await detenerCamara();

        document.getElementById("cameraStatus").textContent =
          "Lector detectado · cámara detenida";

      }

      await procesarQR(codigo);

    }


    async function procesarColaDelLector() {

      if (procesandoColaLector) return;

      procesandoColaLector = true;

      try {

        while (COLA_LECTOR.length > 0) {

          const codigo = COLA_LECTOR.shift();

          await procesarLecturaDelLector(codigo);

        }

      }
      finally {

        procesandoColaLector = false;

      }

    }


    function encolarLecturaDelLector(codigo) {

      if (!codigo) return;

      COLA_LECTOR.push(codigo);

      if (!lectorDetectado) {

        lectorDetectado = true;

        document.getElementById("cameraStatus").textContent =
          "Lector detectado";

      }

      void procesarColaDelLector();

    }


    function manejarTeclaDelLector(evento) {
      if (seUpdateAplicando || !seActivo()) return;

      const destino = evento.target;

      if (
        destino &&
        (
          destino.tagName === "INPUT" ||
          destino.tagName === "TEXTAREA" ||
          destino.isContentEditable
        )
      ) {
        return;
      }

      if (
        evento.ctrlKey ||
        evento.altKey ||
        evento.metaKey
      ) {
        return;
      }

      if (evento.key === "Enter") {

        const codigo =
          normalizarCodigoLector(bufferLector);

        bufferLector = "";

        clearTimeout(temporizadorBufferLector);

        temporizadorBufferLector = null;

        if (codigo) {

          evento.preventDefault();

          encolarLecturaDelLector(codigo);

        }

        return;

      }

      if (evento.key.length !== 1) {
        return;
      }

      bufferLector += evento.key;

      clearTimeout(temporizadorBufferLector);

      temporizadorBufferLector = setTimeout(
        function() {
          bufferLector = "";
          temporizadorBufferLector = null;
        },
        ESPERA_BUFFER_LECTOR
      );

    }


    /* =====================================================
       EVENTO ONLINE
       ===================================================== */

     /* =====================================================
        MODOS DE ESCANEO Y RECUPERACIÓN MANUAL
        ===================================================== */

    function actualizarInterfazModo() {
      const boton = document.getElementById("cameraButton");
      const ayuda = document.getElementById("scanModeHelp");
      const interruptor = document.getElementById("scanModeToggle");
      if (interruptor) interruptor.checked = modoEscaneo === "rapido";
      if (boton) boton.hidden = modoEscaneo === "rapido" && !!scanner && !qrBloqueado;
      if (ayuda) ayuda.textContent = modoEscaneo === "rapido"
        ? "Rápido: cámara continua. Retira cada QR antes de presentar otro."
        : "Normal: detiene la cámara después de cada lectura.";
    }

    async function cambiarModoEscaneo(nuevoModo) {
      if (!["normal", "rapido"].includes(nuevoModo) || cambiandoModo) { actualizarInterfazModo(); return; }
      if (nuevoModo === modoEscaneo) return;
      if (procesando || sincronizando || procesandoColaLector) {
        actualizarInterfazModo();
        mostrarResultado("⏳", "Espera un momento", "Termina la lectura actual antes de cambiar de modo.", "");
        return;
      }
      cambiandoModo = true;
      try {
        modoEscaneo = nuevoModo;
        try { localStorage.setItem(CLAVE_MODO, nuevoModo); } catch (_) {}
        ultimoCodigoRapido = "";
        inicioSinQR = 0;
        actualizarInterfazModo();
        qrBloqueado = false;
        // Cambiar a rápido después de una lectura normal debe iniciar la cámara.
        if (!scanner) await iniciarCamara();
        if (scanner) document.getElementById("cameraStatus").textContent =
          nuevoModo === "rapido" ? "Cámara continua · lista" : "Cámara activa · modo normal";
      } finally {
        cambiandoModo = false;
      }
    }

    async function reiniciarCamaraManual() {
      if (cambiandoModo || procesando || procesandoColaLector) return;
      const boton = document.getElementById("recoverCameraButton");
      if (boton) { boton.disabled = true; boton.textContent = "Reiniciando..."; }
      try {
        await detenerCamara();
        qrBloqueado = false;
        inicioSinQR = 0;
        ultimoCodigoRapido = "";
        await iniciarCamara();
      } catch (error) {
        console.error("No fue posible reiniciar la cámara:", error);
        mostrarResultado("⚠️", "Error de cámara", "Cierra y abre la aplicación si el lector no responde.", "error");
      } finally {
        if (boton) { boton.disabled = false; boton.textContent = "Reiniciar cámara"; }
      }
    }

    document.getElementById("scanModeToggle")?.addEventListener("change", evento => {
      void cambiarModoEscaneo(evento.target.checked ? "rapido" : "normal");
    });
    document.getElementById("recoverCameraButton")?.addEventListener("click", reiniciarCamaraManual);
    actualizarInterfazModo();

    window.addEventListener(
      "online",
      function() {
        fallosRed = 0;
        internetReal = null;
        actualizarConexion();

        setTimeout(function() {
          void actualizarDatosEnSegundoPlano();
        }, 800);

      }
    );


    /* =====================================================
       EVENTO OFFLINE
       ===================================================== */

    window.addEventListener(
      "offline",
      function() {

        registrarEstadoRed(false);

        actualizarConexion();

        if (!procesando) mostrarBannerOffline();

      }
    );


    /* =====================================================
       REGRESAR DE SEGUNDO PLANO (SAFARI Y ANDROID)
       ===================================================== */

    async function recuperarAplicacion() {
      if (!seActivo()) return;
      if (document.hidden || recuperacionEnCurso) return;
      if (Date.now() - ultimaRecuperacion < 1500) return;
      ultimaRecuperacion = Date.now();
      recuperacionEnCurso = true;
      try {
        if (db) await actualizarPendientes();
        // No interferir con lecturas, sincronizacion ni resultados ya mostrados.
        if (!procesando && !procesandoColaLector && !sincronizando && !qrBloqueado && camaraDeseada) {
          // detenerCamara() desactiva camaraDeseada; iniciarCamara()
          // la restablece solo cuando corresponde reactivar el lector.
          await detenerCamara();
          if (!document.hidden && !qrBloqueado) {
            await iniciarCamara();
          }
        }
        if (db && navigator.onLine && !sincronizando) {
          void actualizarDatosEnSegundoPlano();
        } else {
          actualizarConexion();
        }
      } catch (error) {
        console.warn("No se pudo recuperar completamente la aplicacion:", error);
      } finally {
        recuperacionEnCurso = false;
      }
    }

    document.addEventListener("visibilitychange", function() {
      if (!document.hidden) void recuperarAplicacion();
    });
    window.addEventListener("pageshow", function(evento) {
      if (evento.persisted) void recuperarAplicacion();
    });
    window.addEventListener("android-app-resume", function() {
      void recuperarAplicacion();
    });


    /* =====================================================
       BOTÓN SINCRONIZACIÓN
       ===================================================== */

    document.getElementById(
      "syncButton"
    ).addEventListener(
      "click",
      sincronizarPendientes
    );


    /* =====================================================
       LECTOR TIPO PISTOLA
       ===================================================== */

    document.addEventListener(
      "keydown",
      manejarTeclaDelLector
    );


    /* =====================================================
       SERVICE WORKER
       ===================================================== */

    function registrarServiceWorker() {
      if (seUpdateRegistro || !('serviceWorker' in navigator) || location.protocol !== 'https:') return;
      seUpdateRegistro = navigator.serviceWorker.register('./service-worker.js', {updateViaCache:'none'}).then(reg => {
        reg.addEventListener('updatefound', () => {
          const w = reg.installing;
          if(w) w.addEventListener('statechange', () => { if(w.state === 'installed') seUpdateAviso(reg); });
        });
        seUpdateAviso(reg);
        void seUpdateBuscar();
        return reg;
      }).catch(error => { seUpdateRegistro=null; console.warn('Service Worker:',error); return null; });
    }

    /* =====================================================
       ACTUALIZACIÓN EN SEGUNDO PLANO
       ===================================================== */

    let actualizacionFondoEnCurso = false;
    async function actualizarDatosEnSegundoPlano() {
      if (!seActivo()) return;
      if (actualizacionFondoEnCurso) return;
      actualizacionFondoEnCurso = true;
      try { await ejecutarActualizacionFondo(); }
      finally { actualizacionFondoEnCurso = false; }
    }
    async function ejecutarActualizacionFondo() {
      if (!navigator.onLine) {
        registrarEstadoRed(false);
        actualizarConexion();
        actualizarEstadoLista();
        return;
      }
      try {
        /*
         * La lista completa se descarga como máximo cada
         * dos minutos: la revisión periódica de conexión
         * volvía a pedir los ~180 alumnos cada 25 segundos
         * cuando la red estaba inestable.
         */
        if (
          !ultimaCargaAlumnos ||
          Date.now() - ultimaCargaAlumnos > INTERVALO_CARGA_ALUMNOS
        ) {
          if (await cargarAlumnos()) ultimaCargaAlumnos = Date.now();
        }
        // La lista local ya se había habilitado al abrir IndexedDB.
        // La sincronización se hace aunque la consulta de alumnos falle.
        await sincronizarPendientes();
        await actualizarPendientes();
      } catch(error) {
        console.warn("La actualización en segundo plano no terminó:", error);
      } finally {
        actualizarEstadoLista();
        actualizarConexion();
      }
    }

    /* =====================================================
       RECUPERACIÓN PERIÓDICA DE CONECTIVIDAD
       ===================================================== */

    async function revisarConexionYPendientes() {
      if (!seActivo()) return;
      if (!db || document.hidden || revisionConexionEnCurso || sincronizando || procesando) return;
      if (!navigator.onLine) {
        if (internetReal !== false) {
          registrarEstadoRed(false);
          actualizarConexion();
        }
        return;
      }
      try {
        revisionConexionEnCurso = true;
        const pendientes = await obtenerPendientes();
        if (internetReal === true && pendientes.length === 0) {
          // Comprobar el backend incluso si Android sigue marcando online.
          // No descargar la lista de alumnos en cada revisión.
          await actualizarResumenAsistencia();
        } else {
          await actualizarDatosEnSegundoPlano();
        }
      } catch (error) {
        console.warn("No fue posible comprobar la recuperación de red:", error);
      } finally {
        revisionConexionEnCurso = false;
      }
    }

    setInterval(function() {
      void revisarConexionYPendientes();
    }, INTERVALO_REVISION_CONEXION);

    /* =====================================================
       INICIO RÁPIDO
       ===================================================== */

    async function iniciarAplicacion() {

      registrarServiceWorker();

      try {

        await abrirBaseDatos();

        await normalizarRegistrosAlIniciar();

        internetReal = navigator.onLine ? null : false;
        actualizarConexion();
        // IndexedDB ya está abierta: el lector puede consultar la caché
        // inmediatamente, sin esperar una respuesta del servidor.
        datosInicialesListos = true;
        await actualizarTotalAlumnos();
        await actualizarPendientes();
        await refrescarContadoresLocales();
        const alumnosLocales = await obtenerTodosLosAlumnos();
        if (alumnosLocales.length === 0 && !navigator.onLine) {
          mostrarResultado("⚠️", "Sin lista local de alumnos",
            "Conéctate una vez para descargar los alumnos antes de registrar asistencias offline.", "error");
        }
        await iniciarCamara();
        actualizarEstadoLista();

        void actualizarDatosEnSegundoPlano();

      }
      catch(error) {

        console.error(
          "Error iniciando aplicación:",
          error
        );

        datosInicialesListos = false;

        mostrarResultado(
          "⚠️",
          "Almacenamiento local no disponible",
          "Las asistencias no se guardarán sin conexión.",
          "error"
        );

        await detenerCamara();

      }

    }


    /* =====================================================
       INICIAR
       ===================================================== */

    window.addEventListener(
      "load",
      seInicio
    );
let resumenServidor = null;
function guardarEventoExistente(registro) {
  return new Promise((resolve,reject) => {
    const tx = db.transaction('asistencias','readwrite');
    tx.objectStore('asistencias').put(registro);
    tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error);
  });
}
async function refrescarContadoresLocales() {
  const hoy = obtenerFecha();
  const r = resumenServidor?.fecha === hoy ? resumenServidor : null;
  const ids = new Set(r?.idsRegistrados || []);
  const eventos = new Set(r?.eventos || []);
  let h = Number(r?.hombresSinCredencial || 0), m = Number(r?.mujeresSinCredencial || 0);
  let anonimos = Number(r?.anonimos || 0);
  const locales = await obtenerTodasLasAsistencias();
  const activos = (await obtenerTodosLosAlumnos()).filter(a => normalizarActivo(a.activo) === true);
  const activosIds = new Set(activos.map(a => a.idQR));
  for (const a of locales) {
    if (a.fecha !== hoy) continue;
    if (a.idQR === 'SINCREDENCIAL-HOMBRE' || a.idQR === 'SINCREDENCIAL-MUJER') {
      if (a.evento && eventos.has(a.evento)) continue;
      if (a.evento) eventos.add(a.evento);
      if (a.idQR.endsWith('HOMBRE')) h++; else m++; anonimos++;
    } else if (activosIds.has(a.idQR)) { if (!ids.has(a.idQR) && a.tipo === "Sin credencial") { if(a.genero === "H") h++; if(a.genero === "M") m++; } ids.add(a.idQR); }
  }
  const n = [...ids].filter(id => activosIds.has(id)).length;
  const total = activos.length;
  const pct = total ? Math.round(n / total * 100) : 0;
  const valores = {totalAlumnos:total,totalActivos:total,hanIngresado:n,faltanIngresar:Math.max(0,total-n),porcentajeAsistencia:pct+'%',sinCredencialH:h,sinCredencialM:m,totalAccesos:n+anonimos};
  for (const [id,v] of Object.entries(valores)) { const el=document.getElementById(id); if(el) el.textContent=v; }
  document.getElementById('barraProgreso').style.width=pct+'%';
}
async function seleccionarAlumnoSinCredencial(grupo, sexo) {
  const alumnos = (await obtenerTodosLosAlumnos()).filter(a => normalizarActivo(a.activo) === true && a.grupo === grupo);
  const normal = v => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
  return new Promise(resolve => {
    const panel = document.createElement('dialog'); panel.className='selector-alumno';
    const titulo = document.createElement('h2'); titulo.textContent = grupo+' · '+(sexo==='H'?'Hombres':'Mujeres'); panel.append(titulo);
    const input = document.createElement('input'); input.placeholder='Buscar nombre o apellido'; input.type='search'; panel.append(input);
    const lista = document.createElement('div'); lista.className='lista-alumnos'; panel.append(lista);
    const confirmar = document.createElement('button'); confirmar.textContent='Registrar asistencia'; confirmar.disabled=true;
    let elegido=null; let terminado=false;
    const cerrar = v => { if(terminado)return; terminado=true; panel.close();panel.remove();resolve(v); };
    function mostrar(){ elegido=null; confirmar.disabled=true; lista.replaceChildren(); const q=normal(input.value).trim().split(/\s+/); const encontrados=alumnos.filter(a=>q.every(x=>normal(a.nombre).includes(x))); if(!encontrados.length){lista.textContent='Sin coincidencias. Verifica el nombre, el grupo y que el catálogo esté actualizado.';return;} for(const a of encontrados){const b=document.createElement('button'); b.type='button'; b.textContent=a.nombre+' · '+a.idQR; b.onclick=()=>{elegido=a;confirmar.disabled=false;for(const otro of lista.children)otro.classList.toggle('seleccionado',otro===b);};lista.append(b);} }
    input.oninput=mostrar; confirmar.onclick=()=>{if(elegido)cerrar(elegido);};panel.append(confirmar);
    const cancelar=document.createElement('button'); cancelar.textContent='Cancelar';cancelar.onclick=()=>cerrar(null);panel.append(cancelar);panel.addEventListener('cancel',e=>{e.preventDefault();cerrar(null);});document.body.append(panel);panel.showModal();mostrar();
  });
}

// Telemetría agregada, sin identificadores de alumnos ni secretos.
const SE_MON_KEY='asistenciaQR.mon.v1';
let seMonBusy=false;
function seMonLeer(){try{return JSON.parse(localStorage.getItem(SE_MON_KEY)||'{}')||{};}catch(_){return {};}}
function seMonEvento(tipo){try{const m=seMonLeer();m[tipo]=Math.min(10000,(Number(m[tipo])||0)+1);localStorage.setItem(SE_MON_KEY,JSON.stringify(m));}catch(_){}}
async function seMonEnviar(){
 if(seMonBusy||!seActivo()||!db||document.hidden||!navigator.onLine||procesando||sincronizando)return;
 seMonBusy=true;const ses=seSesion,c=new AbortController(),t=setTimeout(()=>c.abort(),12000);
 try{const eventos=seMonLeer(), pendientes=(await obtenerPendientes()).length;
 const r=await sePeticion({action:'monitoreo',token:ses.token,dispositivo:seDispositivo,datos:{eventos,pendientes}},c.signal);
 const d=await r.json();if(r.ok&&d.ok){const actual=seMonLeer();for(const k of Object.keys(eventos))actual[k]=Math.max(0,(actual[k]||0)-eventos[k]);localStorage.setItem(SE_MON_KEY,JSON.stringify(actual));}
 }catch(_){}finally{clearTimeout(t);seMonBusy=false;}
}
setInterval(()=>void seMonEnviar(),60000);

// Actualización coordinada: nunca elimina IndexedDB ni almacenamiento de sesión.
let seUpdateRegistro=null, seUpdateBuscando=false, seUpdateAplicando=false;
let seUpdateCambio=false, seUpdateControlInicial=!!navigator.serviceWorker?.controller;
function seUpdateHorarioProtegido(){
  try {
    const partes=new Intl.DateTimeFormat('en-GB',{timeZone:'America/Mexico_City',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date());
    const m=Number(partes.find(x=>x.type==='hour').value)*60+Number(partes.find(x=>x.type==='minute').value);
    return m>=825 && m<=870;
  }catch(_){return true;}
}
function seUpdateSeguro(){return navigator.onLine&&!document.hidden&&!seUpdateHorarioProtegido()&&!procesando&&!sincronizando&&!procesandoColaLector&&!COLA_LECTOR.length&&!bufferLector&&!seInicioEnCurso&&!actualizacionFondoEnCurso&&!revisionConexionEnCurso&&!consultaResumen&&!camaraIniciando&&!recuperacionEnCurso&&!recuperandoCamara&&!cambiandoModo&&!seMonBusy&&!document.querySelector('dialog[open]')&&!document.querySelector('#seForm button:disabled')&&!document.querySelector('#seForm input:focus');}
function seUpdateAviso(reg){const el=document.getElementById('seUpdateAviso');if(el)el.hidden=!(reg?.waiting||seUpdateCambio||seUpdateAplicando);}
async function seUpdateBuscar(){
 if(seUpdateBuscando||!navigator.onLine||document.hidden||!seUpdateRegistro)return;
 seUpdateBuscando=true;
 try{const reg=await seUpdateRegistro;if(reg){await reg.update();seUpdateAviso(reg);}}catch(_){}finally{seUpdateBuscando=false;}
}
async function seUpdateIntentar(){
 if(seUpdateAplicando||!seUpdateRegistro||!seUpdateSeguro())return;
 const reg=await seUpdateRegistro;
 if(!reg||(!reg.waiting&&!seUpdateCambio)||!seUpdateSeguro())return;
 seUpdateAplicando=true;seUpdateAviso(reg);
 try{
   await detenerCamara();
   if(seUpdateCambio){location.reload();return;}
   if(!reg.waiting){seUpdateAplicando=false;return;}
   reg.waiting.postMessage({type:'SKIP_WAITING'});
   setTimeout(()=>{if(seUpdateAplicando){seUpdateAplicando=false;if(seActivo()&&!seSoloLector)void iniciarCamara();}},15000);
 }catch(_){seUpdateAplicando=false;if(seActivo()&&!seSoloLector)void iniciarCamara();}
}
if('serviceWorker' in navigator){
 navigator.serviceWorker.addEventListener('controllerchange',()=>{
   if(!seUpdateControlInicial){seUpdateControlInicial=true;return;}
   seUpdateCambio=true;
   if(seUpdateAplicando){location.reload();return;}
   void seUpdateIntentar();
 });
 window.addEventListener('online',()=>void seUpdateBuscar());
 window.addEventListener('pageshow',()=>void seUpdateBuscar());
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)void seUpdateBuscar();});
 setInterval(()=>void seUpdateBuscar(),300000);
 setInterval(()=>void seUpdateIntentar(),5000);
}
