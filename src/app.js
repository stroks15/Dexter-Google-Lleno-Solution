let supabaseClient=null,session=null,currentJobId=null;
let sourceConnected=false,destinationConnected=false;
let heavyCompared=false;
/* En la APK (Capacitor) se ocultan los botones solo-web (descarga de la APK). */
if(window.Capacitor&&window.Capacitor.isNativePlatform&&window.Capacitor.isNativePlatform())document.documentElement.classList.add("dexter-native");
const fmtGB=b=>b>=1e9?(b/1e9).toFixed(2)+" GB":b>=1e6?(b/1e6).toFixed(1)+" MB":Math.round(b/1024)+" KB";
/* Cuota real de Drive por rol (viene de /api/migrations/scan?kind=quota). */
let connEmails={source:null,destination:null};
let quota={source:null,destination:null};
let heavySelectedBytes=0,heavySelectedCount=0;
/* Scopes otorgados por cuenta (los guarda el callback en dexter_google_connections
   y los expone /api/auth/connections). Las cuentas conectadas antes de esta
   versión no tienen los permisos nuevos: hay que volver a conectarlas. */
let connScopes={source:[],destination:[]};
const SCOPE_DRIVE="https://www.googleapis.com/auth/drive.readonly",SCOPE_PHOTOS="https://www.googleapis.com/auth/photoslibrary.readonly";
const hasScope=(role,s)=>(connScopes[role]||[]).includes(s);
const canCompareDrive=()=>sourceConnected&&destinationConnected&&hasScope("destination",SCOPE_DRIVE);
const canComparePhotos=()=>sourceConnected&&destinationConnected&&hasScope("source",SCOPE_PHOTOS)&&hasScope("destination",SCOPE_PHOTOS);
function updatePesadosHints(){
 const missing=(sourceConnected&&!hasScope("source",SCOPE_PHOTOS))||(destinationConnected&&!hasScope("destination",SCOPE_DRIVE))||(destinationConnected&&!hasScope("destination",SCOPE_PHOTOS));
 const h=byId("pesadosScopeHint");if(h)h.hidden=!missing;
 const n=byId("heavyScopeNote");if(n)n.hidden=!missing;
}
const byId=id=>document.getElementById(id);
async function api(path,options={}){const headers={"Content-Type":"application/json",...(options.headers||{})};if(session?.access_token)headers.Authorization="Bearer "+session.access_token;const r=await fetch(path,{...options,headers});const d=await r.json().catch(()=>({}));if(!r.ok)throw new Error(d.message||d.detail||d.error||("HTTP "+r.status));return d}
function status(m){byId("statusMessage").textContent=m}
function updateNextStep(){
 const el=byId("nextStep");if(!el)return;
 if(!session){el.textContent="Inicia sesión con Google para empezar.";return}
 if(!sourceConnected||!destinationConnected){el.textContent="Conecta las dos cuentas de Google: la de origen y la de destino.";return}
 if(sameAccountBlocked()){el.textContent="Las dos cuentas son la misma: conecta otra cuenta como destino.";return}
 if(!currentJobId){el.textContent="Sigue los pasos de Transferir y registra tu avance.";return}
 el.textContent="Confirma tu revisión en Verificar. Recuerda: nada se borra solo.";
}
function updateBadges(){
 const set=(id,t,ok)=>{const b=byId(id);if(!b)return;b.textContent=t;b.classList.toggle("done",!!ok);b.classList.toggle("warn",!ok&&t==="Pendiente")};
 set("cuentasBadge",(sourceConnected&&destinationConnected)?"Conectadas":(sourceConnected||destinationConnected)?"1 de 2":"Pendiente",sourceConnected&&destinationConnected);
 const done=document.querySelectorAll("[data-guide]:checked").length;
 set("transferirBadge",currentJobId?"Registrado":done?done+"/10 pasos":"Pendiente",!!currentJobId);
 if(heavySelectedCount>0){const b=byId("pesadosBadge");if(b){b.textContent=heavySelectedBytes>0?fmtGB(heavySelectedBytes)+" seleccionados":heavySelectedCount+" archivo(s) seleccionados";b.classList.toggle("done",true);b.classList.remove("warn")}}
 else set("pesadosBadge",heavyCompared?"Comparado":"Pendiente",heavyCompared);
 set("verificarBadge",currentJobId?"Revisión pendiente":"Pendiente",false);
}
function sameAccountBlocked(){
 return sourceConnected&&destinationConnected&&connEmails.source&&connEmails.destination&&connEmails.source.trim().toLowerCase()===connEmails.destination.trim().toLowerCase();
}
function updateSameAccountBlock(){
 const blocked=sameAccountBlocked();
 const warn=byId("sameAccountWarn");if(warn)warn.hidden=!blocked;
 const btn=byId("confirmAccountsBtn");if(btn)btn.disabled=blocked||!(sourceConnected&&destinationConnected);
 if(blocked)status("No se puede transferir una cuenta sobre sí misma: conecta otra cuenta como destino.");
}
async function fetchQuota(role){
 if((role==="source"&&!sourceConnected)||(role==="destination"&&!destinationConnected)){quota[role]=null;paintQuotaCards();return}
 try{
  const d=await api("/api/migrations/scan?kind=quota&role="+role);
  quota[role]=(d&&typeof d.usage==="number")?{limit:typeof d.limit==="number"?d.limit:null,usage:d.usage}:null;
 }catch(e){quota[role]=null}
 paintQuotaCards();
}
function paintQuotaCards(){
 document.querySelectorAll("[data-quota-card]").forEach(card=>{
  const role=card.dataset.quotaCard;
  const q=quota[role];
  const connected=role==="source"?sourceConnected:destinationConnected;
  const pctEl=card.querySelector("[data-quota-pct]");
  const barEl=card.querySelector("[data-quota-bar]");
  const detEl=card.querySelector("[data-quota-detail]");
  const measBtn=card.querySelector("[data-quota-measure]");
  if(!connected){
   if(pctEl)pctEl.textContent="—";
   if(barEl){barEl.style.width="0%";barEl.removeAttribute("data-level")}
   if(detEl)detEl.textContent="Cuenta sin conectar";
   if(measBtn)measBtn.hidden=true;
   card.classList.remove("full");return;
  }
  if(!q){
   if(pctEl)pctEl.textContent="Sin medir";
   if(barEl){barEl.style.width="0%";barEl.removeAttribute("data-level")}
   if(detEl)detEl.textContent="Pulsa Medir para ver cuánto ocupa tu Drive.";
   if(measBtn)measBtn.hidden=false;
   card.classList.remove("full");return;
  }
  if(measBtn)measBtn.hidden=true;
  if(q.limit&&q.limit>0){
   const pct=Math.min(100,Math.round(q.usage/q.limit*100));
   if(pctEl)pctEl.textContent=pct+"%";
   if(barEl){barEl.style.width=pct+"%";barEl.dataset.level=pct>=90?"full":pct>=70?"warn":"ok"}
   if(detEl)detEl.textContent=fmtGB(q.usage)+" / "+fmtGB(q.limit)+(pct>=90?" · Saturada":pct>=70?" · Casi llena":" · Con espacio");
   card.classList.toggle("full",pct>=90);
  }else{
   if(pctEl)pctEl.textContent=fmtGB(q.usage);
   if(barEl){barEl.style.width="100%";barEl.dataset.level="ok"}
   if(detEl)detEl.textContent="Uso en Drive: "+fmtGB(q.usage)+" · cuota sin límite conocido";
   card.classList.remove("full");
  }
 });
 const ab=byId("almacenBadge");
 if(ab){
  const q=quota.source;
  ab.textContent=(sourceConnected&&q&&q.limit)?Math.round(q.usage/q.limit*100)+"% usado":(sourceConnected?"Medido sin cuota":"Sin medir");
 }
 const totals=byId("almacenTotals");
 if(totals){
  const qs=quota.source,qd=quota.destination;
  if(!sourceConnected&&!destinationConnected)totals.textContent="Aún no hay ninguna medición de cuota.";
  else totals.textContent="Origen: "+(qs?(qs.limit?fmtGB(qs.usage)+" de "+fmtGB(qs.limit):fmtGB(qs.usage)+" (sin límite conocido)"):"sin medir")+" · Destino: "+(qd?(qd.limit?fmtGB(qd.usage)+" de "+fmtGB(qd.limit):fmtGB(qd.usage)+" (sin límite conocido)"):"sin medir")+".";
 }
}
let prevSourceConnected=false;
async function refreshConnections(){
 if(!session)return;
 const d=await api("/api/auth/connections");
 for(const role of ["source","destination"]){
  const c=d.connections.find(x=>x.role===role&&x.connected);
  connScopes[role]=c?(c.scopes||[]):[];
  connEmails[role]=c?(c.email||null):null;
  const connected=!!c;
  if(role==="source")sourceConnected=connected;else destinationConnected=connected;
  const stateEl=byId(role==="source"?"sourceAccountState":"destAccountState");
  if(stateEl){stateEl.textContent=c?("Conectada · "+c.email):"Sin conectar";stateEl.classList.toggle("connected",connected)}
  const btn=byId(role==="source"?"sourceConnect":"destinationConnect");
  if(btn){const t=btn.querySelector(".g-btn-text");if(t)t.textContent=c?"Volver a conectar":"Iniciar Sesión con Google"}
 }
 updateSameAccountBlock();
 /* Avance guiado: al conectar la Cuenta 1, se resalta la tarjeta de la
    Cuenta 2 (sin abrir el popup OAuth solo: se bloquearía sin gesto). */
 if(sourceConnected&&!prevSourceConnected&&!destinationConnected){
  const card=byId("destCard");
  if(card){card.classList.add("focus-next");try{card.scrollIntoView({block:"center"})}catch{}}
 }
 if(!sourceConnected){const card=byId("destCard");if(card)card.classList.remove("focus-next")}
 prevSourceConnected=sourceConnected;
 updatePesadosHints();updateBadges();updateNextStep();
 fetchQuota("source");fetchQuota("destination");
}
async function refreshAuth(){const r=await supabaseClient.auth.getSession();session=r.data.session;byId("googleSignInButton").hidden=!!session;byId("signOutButton").hidden=!session;byId("authState").textContent=session?"Sesión activa: "+(session.user.email||"usuario"):"Inicia sesión para guardar el estado del proceso.";updateBadges();updateNextStep();if(session)await refreshConnections().catch(e=>status(e.message))}
async function connect(role){if(!session){status("Inicia sesión primero.");return}const popup=window.open("about:blank","googleOAuth","popup,width=520,height=720");try{const d=await api("/api/auth/google",{method:"POST",body:JSON.stringify({role:role==="source"?"account_source":"account_target"})});if(popup)popup.location=d.url;else window.location.assign(d.url)}catch(e){if(popup)popup.close();status("No se pudo abrir la autorización: "+e.message)}}
byId("googleSignInButton").addEventListener("click",async()=>{try{byId("googleSignInButton").disabled=true;const r=await supabaseClient.auth.signInWithOAuth({provider:"google",options:{redirectTo:window.location.origin+"/",queryParams:{access_type:"offline",prompt:"select_account"}}});if(r.error)throw r.error}catch(e){status("No se pudo iniciar sesión: "+e.message);byId("googleSignInButton").disabled=false}});
byId("signOutButton").addEventListener("click",async()=>{await supabaseClient.auth.signOut();session=null;sourceConnected=false;destinationConnected=false;connEmails={source:null,destination:null};quota={source:null,destination:null};paintQuotaCards();updateBadges();updateNextStep();await refreshAuth()});
byId("sourceConnect").addEventListener("click",()=>connect("source"));byId("destinationConnect").addEventListener("click",()=>connect("destination"));
window.addEventListener("message",async e=>{if(e.origin===window.location.origin&&e.data?.type==="google-oauth-complete")await refreshConnections().catch(x=>status(x.message))});
byId("startPartnerSharing").addEventListener("click",async()=>{if(!session){status("Inicia sesión primero.");return}try{byId("startPartnerSharing").disabled=true;const d=await api("/api/migrations/partner-sharing",{method:"POST",body:JSON.stringify({action:"start"})});currentJobId=d.jobId;byId("jobPanel").hidden=false;byId("jobId").textContent=d.jobId;byId("jobState").textContent=d.status;byId("verifyButton").disabled=false;updateBadges();updateNextStep();status("Registro creado. Sigue los pasos del asistente en Google Fotos.")}catch(e){status("No se pudo guardar el registro: "+e.message)}finally{byId("startPartnerSharing").disabled=false}});
byId("verifyButton").addEventListener("click",async()=>{if(!session||!currentJobId)return;try{byId("verifyButton").disabled=true;const d=await api("/api/migrations/verify",{method:"POST",body:JSON.stringify({jobId:currentJobId})});byId("jobState").textContent=d.status;byId("verificationResult").textContent=d.reason+" No se habilita ningún borrado desde la app.";updateBadges();status("Revisión registrada. No se declaró una copia verificada ni segura para borrar.")}catch(e){status("No se pudo registrar la revisión: "+e.message);byId("verifyButton").disabled=false}});
async function init(){try{const r=await fetch("/api/config"),c=await r.json();if(!r.ok||!window.supabase?.createClient||!c.supabaseUrl||!c.supabaseAnonKey)throw new Error("Configuración de autenticación no disponible");supabaseClient=window.supabase.createClient(c.supabaseUrl,c.supabaseAnonKey);supabaseClient.auth.onAuthStateChange(()=>setTimeout(()=>refreshAuth().catch(e=>status(e.message)),0));await refreshAuth()}catch(e){status("La autenticación requiere configuración: "+e.message)}}init();

/* Dexter guided experience: vistas dedicadas + tema/movimiento */
(()=>{
 const flowViews=["inicio","sesion","cuentas","transferir","verificar","final"];
 const pages=[...document.querySelectorAll("#flowPanel .wizard-page")];
 const sideViews=[...document.querySelectorAll(".view[data-view]:not(.wizard-page)")];
 let step=0,motion=true;
 const $=id=>document.getElementById(id);
 const updateNav=view=>{document.querySelectorAll("[data-go]").forEach(el=>el.classList.toggle("active",el.dataset.go===view))};
 const showStep=n=>{step=Math.max(0,Math.min(pages.length-1,n));pages.forEach((p,i)=>{p.hidden=i!==step;p.classList.toggle("active",i===step)});$("wizardBack").disabled=step===0;$("wizardNext").innerHTML=step===5?"Volver a cuentas <span>↗</span>":step===0?"Comenzar <span>→</span>":step===4?"Finalizar revisión <span>→</span>":"Continuar <span>→</span>";if(step===5)$("finishState").textContent=currentJobId?"Registro creado · revisión pendiente de confirmar":"Guía completada · revisión pendiente de confirmar";updateNav(flowViews[step])};
 const go=view=>{
  if(sameAccountBlocked()&&["transferir","verificar","final"].includes(view)){status("No se puede transferir una cuenta sobre sí misma: conecta otra cuenta como destino.");return}
  if(flowViews.includes(view)){
   $("flowPanel").hidden=false;sideViews.forEach(v=>{v.hidden=true});showStep(flowViews.indexOf(view));
  }else{
   $("flowPanel").hidden=true;sideViews.forEach(v=>{const on=v.dataset.view===view;v.hidden=!on;v.classList.toggle("active",on)});updateNav(view);
  }
  window.scrollTo({top:0,behavior:motion?"smooth":"auto"});
 };
 window.goDexter=go;
 document.querySelectorAll("[data-go]").forEach(el=>el.addEventListener("click",e=>{e.preventDefault();go(el.dataset.go)}));
 $("wizardNext").addEventListener("click",()=>{if(step===5){go("cuentas");return}go(flowViews[step+1])});$("wizardBack").addEventListener("click",()=>go(flowViews[step-1]));$("restartWizard").addEventListener("click",()=>go("inicio"));$("finishSourcePhotos").addEventListener("click",()=>openGooglePopup("https://photos.google.com/settings/sharing","dexterGoogle"));
 let applyMotion=enabled=>{motion=enabled;document.body.classList.toggle("reduce-motion",!enabled);$("motionPreference").checked=enabled;$("motionToggle").textContent=enabled?"✦":"Ⅱ";try{localStorage.setItem("dexter-motion",enabled?"on":"off")}catch{}};
 $("motionPreference").addEventListener("change",e=>applyMotion(e.target.checked));$("motionToggle").addEventListener("click",()=>applyMotion(!motion));
 document.querySelectorAll(".theme-choice").forEach(btn=>btn.addEventListener("click",()=>{document.body.dataset.theme=btn.dataset.theme;document.querySelectorAll(".theme-choice").forEach(b=>b.classList.toggle("active",b===btn));try{localStorage.setItem("dexter-theme",btn.dataset.theme)}catch{}}));
 try{const savedMotion=localStorage.getItem("dexter-motion");applyMotion(savedMotion!=="off");const theme=localStorage.getItem("dexter-theme");if(theme&&["blue","green","violet"].includes(theme)){document.body.dataset.theme=theme;document.querySelectorAll(".theme-choice").forEach(b=>b.classList.toggle("active",b.dataset.theme===theme))}}catch{applyMotion(!window.matchMedia("(prefers-reduced-motion: reduce)").matches)}
 try{if(window.matchMedia("(prefers-reduced-motion: reduce)").matches&&!localStorage.getItem("dexter-motion"))applyMotion(false)}catch{}

 /* Asistente integrado (2b): pasos con ventana emergente, nunca iframe */
 /* Google bloquea Fotos/Drive en iframe (X-Frame-Options: SAMEORIGIN), así que
    cada paso se abre en una ventana emergente centrada, como el login OAuth.
    La app queda detrás con los pasos, el progreso y la confirmación. */
 /* Custom Tabs en la APK (@capacitor/browser 7.0.5, vendored en
    ./vendor/capacitor-browser.js): en la app nativa window.Capacitor
    existe y el plugin se carga solo ahí, perezosamente, al abrir el
    primer popup. En web no se carga nada y el flujo sigue siendo la
    ventana emergente centrada de siempre. El cierre del Custom Tab se
    detecta con el evento browserFinished del plugin, así que el
    sondeo de .closed que ya existe sigue funcionando igual. Si el
    plugin no está (APK vieja sin el plugin, o error al cargar), se
    cae a window.open como hasta ahora. */
 let browserPluginPromise=null;
 function loadBrowserPlugin(){
  if(browserPluginPromise)return browserPluginPromise;
  /* Sin Capacitor no hay nada que cargar: no se cachea el null, para
     no cerrar la puerta si el puente aparece después (y para que cada
     apertura vuelva a comprobarlo, que es una comprobación barata). */
  if(!(window.Capacitor&&window.Capacitor.isNativePlatform&&window.Capacitor.isNativePlatform()))return Promise.resolve(null);
  browserPluginPromise=new Promise(resolve=>{
   const existing=window.Capacitor.Plugins&&window.Capacitor.Plugins.Browser;
   if(existing){resolve(existing);return}
   const s=document.createElement("script");
   s.src="./vendor/capacitor-browser.js";
   s.onload=()=>resolve((window.Capacitor.Plugins&&window.Capacitor.Plugins.Browser)||null);
   s.onerror=()=>resolve(null);
   document.head.appendChild(s);
  });
  return browserPluginPromise;
 }
 let browserFinishedListener=null;
 async function openGooglePopup(url,name){
  const Browser=await loadBrowserPlugin();
  if(Browser&&Browser.open){
   try{
    if(browserFinishedListener){try{await browserFinishedListener.remove()}catch{}browserFinishedListener=null}
    const handle={closed:false,native:true};
    browserFinishedListener=await Browser.addListener("browserFinished",()=>{handle.closed=true});
    await Browser.open({url,toolbarColor:"#2563eb"});
    return handle;
   }catch(e){/* cae a la ventana emergente web */}
  }
  const w=Math.min(560,window.screen.width||560),h=Math.min(760,window.screen.height||760);
  const left=Math.max(0,Math.round(((window.screen.width||w)-w)/2));
  const top=Math.max(0,Math.round(((window.screen.height||h)-h)/2));
  try{return window.open(url,name||"dexterGoogle","popup,width="+w+",height="+h+",left="+left+",top="+top+",resizable=yes,scrollbars=yes")}catch(e){return null}
 }
 let activePopup=null,popupTimer=null,popupStepEl=null;
 function stopPopupWatch(){if(popupTimer){clearInterval(popupTimer);popupTimer=null}popupStepEl=null}
 function watchPopupClosed(stepEl){
  stopPopupWatch();popupStepEl=stepEl;
  popupTimer=setInterval(()=>{
   if(!activePopup||activePopup.closed){
    stopPopupWatch();
    const ret=stepEl.querySelector(".step-return");
    if(ret&&!stepEl.querySelector("[data-guide]").checked){
     ret.hidden=false;
     const t=ret.querySelector(".return-text");
     if(t)t.textContent="¿Ya lo hiciste en "+(stepEl.dataset.popup||"Google")+"?";
    }
   }
  },500);
 }
 async function openStepPopup(stepEl){
  const url=stepEl.dataset.url;
  if(activePopup&&!activePopup.closed){
   if(popupStepEl===stepEl){if(!activePopup.native){try{activePopup.focus()}catch{}}return activePopup}
  }
  const blocked=stepEl.querySelector(".popup-blocked"),ret=stepEl.querySelector(".step-return");
  if(blocked)blocked.hidden=true;if(ret)ret.hidden=true;
  activePopup=await openGooglePopup(url,"dexterGoogle");
  if(!activePopup){
   if(blocked)blocked.hidden=false;
   status("La ventana emergente fue bloqueada. Pulsa «Volver a intentar» o permite ventanas emergentes para este sitio.");
   return null;
  }
  if(ret){ret.hidden=false;const t=ret.querySelector(".return-text");if(t)t.textContent="Ventana abierta: completa el paso en "+(stepEl.dataset.popup||"Google")+" y vuelve aquí."}
  watchPopupClosed(stepEl);
  return activePopup;
 }

 /* Guía: casillas persistentes + stepper (un paso en foco por ruta) */
 const guideKey="dexter-guide";
 let guideState={};try{guideState=JSON.parse(localStorage.getItem(guideKey)||"{}")}catch{guideState={}}
 const saveGuide=()=>{try{localStorage.setItem(guideKey,JSON.stringify(guideState))}catch{}};
 const allSteps=[...document.querySelectorAll(".guide-step")];
 const routeOf=el=>el.closest("[data-route]")?.dataset.route||"fotos";
 let currentRoute="fotos";
 const stepsOf=route=>allSteps.filter(s=>routeOf(s)===route);
 const doneCount=()=>allSteps.filter(s=>s.querySelector("[data-guide]").checked).length;
 function renderSteps(){
  const total=allSteps.length,done=doneCount();
  const prog=$("guideProgressText");if(prog)prog.textContent=done+" de "+total+" pasos";
  const bar=$("guideProgressBar");if(bar)bar.style.width=(total?Math.round(done/total*100):0)+"%";
  for(const route of ["fotos","drive"]){
   const steps=stepsOf(route);
   const firstOpen=steps.findIndex(s=>!s.querySelector("[data-guide]").checked);
   steps.forEach((s,i)=>{
    const checked=s.querySelector("[data-guide]").checked;
    s.classList.toggle("done",checked);
    s.classList.toggle("current",!checked&&i===firstOpen);
    s.classList.toggle("locked",!checked&&i!==firstOpen);
    const acts=s.querySelector(".step-actions");if(acts)acts.hidden=checked||i!==firstOpen;
    if(checked){const ret=s.querySelector(".step-return");if(ret)ret.hidden=true;const blk=s.querySelector(".popup-blocked");if(blk)blk.hidden=true}
   });
   const routeEl=$("route"+(route==="fotos"?"Fotos":"Drive"));
   if(routeEl)routeEl.hidden=route!==currentRoute;
   if(route===currentRoute){
    const rc=$("routeComplete");
    const complete=firstOpen===-1;
    if(rc){
     rc.hidden=!complete;
     if(complete){
      const t=$("routeCompleteText");
      if(t)t.textContent=route==="drive"?"Terminaste los 5 pasos de Drive. Ahora mide tu Drive de origen para guardar el DESPUÉS y comparar con el ANTES, y registra tu avance abajo.":"Terminaste los 5 pasos de Fotos. Registra tu avance abajo y, si también vas a pasar archivos de Drive, cambia a la ruta Drive.";
     }
    }
    const rt=$("guideRouteText");
    if(rt)rt.textContent=complete?"Ruta "+(route==="fotos"?"Fotos":"Drive")+" · Completada":"Ruta "+(route==="fotos"?"Fotos":"Drive")+" · Paso "+(firstOpen+1)+" de 5";
   }
  }
  updateBadges();
 }
 function markStepDone(stepEl){
  const cb=stepEl.querySelector("[data-guide]");if(!cb||cb.checked)return;
  cb.checked=true;guideState[cb.dataset.guide]=true;saveGuide();stopPopupWatch();
  const ret=stepEl.querySelector(".step-return");if(ret)ret.hidden=true;
  renderSteps();status("Paso completado. Sigue con el siguiente paso del asistente.");
 }
 document.querySelectorAll("[data-route-tab]").forEach(btn=>btn.addEventListener("click",()=>{
  currentRoute=btn.dataset.routeTab;
  document.querySelectorAll("[data-route-tab]").forEach(b=>{b.classList.toggle("active",b===btn);b.setAttribute("aria-selected",b===btn?"true":"false")});
  renderSteps();
 }));
 allSteps.forEach(stepEl=>{
  const cb=stepEl.querySelector("[data-guide]");
  cb.checked=!!guideState[cb.dataset.guide];
  cb.addEventListener("change",()=>{guideState[cb.dataset.guide]=cb.checked;saveGuide();if(!cb.checked)stopPopupWatch();renderSteps()});
  stepEl.querySelector(".step-open")?.addEventListener("click",()=>openStepPopup(stepEl));
  stepEl.querySelector(".step-reopen")?.addEventListener("click",()=>openStepPopup(stepEl));
  stepEl.querySelector(".step-retry")?.addEventListener("click",()=>openStepPopup(stepEl));
  stepEl.querySelector(".step-confirm")?.addEventListener("click",()=>markStepDone(stepEl));
  stepEl.querySelector(".step-done-before")?.addEventListener("click",()=>markStepDone(stepEl));
 });
 $("routeScanBtn")?.addEventListener("click",()=>{measureDrive();const panel=document.querySelector(".scan-panel");if(panel)panel.scrollIntoView({behavior:motion?"smooth":"auto",block:"start"})});
 $("routeGoVerify")?.addEventListener("click",()=>go("verificar"));

 /* Medición real de Drive de origen (metadatos, sin descargar archivos) */
 const fmtSnap=s=>s?fmtGB(s.bytes)+" · "+s.count+" archivos · "+new Date(s.when).toLocaleDateString("es-MX"):"—";
 const loadSnap=k=>{try{return JSON.parse(localStorage.getItem(k)||"null")}catch{return null}};
 const paintSnaps=()=>{$("scanBefore").textContent=fmtSnap(loadSnap("dexter-scan-before"));$("scanAfter").textContent=fmtSnap(loadSnap("dexter-scan-after"))};
 let lastScan=null;
 async function measureDrive(){
  if(!session){status("Inicia sesión primero.");return}
  if(!sourceConnected){status("Conecta primero la cuenta de origen.");return}
  const btn=$("scanDriveBtn");btn.disabled=true;$("scanResult").textContent="Midiendo Drive de origen…";
  try{
   let total=0,count=0,pages=0,pageToken="";
   do{
    const d=await api("/api/migrations/scan"+(pageToken?"?pageToken="+encodeURIComponent(pageToken):""));
    for(const f of (d.files||[])){total+=Number(f.sizeBytes||0);count++}
    pageToken=d.nextPageToken||"";pages++;
   }while(pageToken&&pages<5);
   lastScan={bytes:total,count,when:new Date().toISOString()};
   $("scanResult").textContent="Drive de origen: "+fmtGB(total)+" en "+count+" archivos"+(pageToken?" (medición parcial: hay más de 5.000 archivos)":"")+". Esto mide solo el origen; no prueba copias en destino.";
   status("Medición lista. Guárdala como ANTES o como DESPUÉS para comparar.");
  }catch(e){
   const m=e.message||"";
   $("scanResult").textContent=m.includes("connect_source_account_first")?"Conecta primero la cuenta de origen.":m.includes("photos_partner_sharing_required")?"Google Fotos no se puede medir desde aquí; usa la revisión en Google Fotos.":"No se pudo medir Drive: "+m;
   status("No se pudo medir Drive: "+m);
  }finally{btn.disabled=false}
 }
 $("scanDriveBtn").addEventListener("click",measureDrive);
 $("scanSaveBefore").addEventListener("click",()=>{if(!lastScan){status("Primero pulsa «Medir mi Drive de origen».");return}try{localStorage.setItem("dexter-scan-before",JSON.stringify(lastScan))}catch{};paintSnaps();status("Medición guardada como ANTES.")});
 $("scanSaveAfter").addEventListener("click",()=>{if(!lastScan){status("Primero pulsa «Medir mi Drive de origen».");return}try{localStorage.setItem("dexter-scan-after",JSON.stringify(lastScan))}catch{};paintSnaps();status("Medición guardada como DESPUÉS.")});
 /* ===== Archivos más pesados: medir, comparar y liberar ===== */
 /* Drive sí da tamaño y huella (md5) por archivo: la comparación es por
    huella cuando existe y por nombre+tamaño cuando no. Los archivos
    nativos de Google (Docs, Hojas) no tienen tamaño ni huella: se
    comparan solo por nombre. Fotos NO da tamaño ni hash: se compara por
    nombre + fecha + dimensiones y nunca se muestra un tamaño por foto.
    La liberación NO borra por API: se abre Google en una ventana
    emergente, el cliente lo hace ahí y al volver se re-mide el Drive
    de origen para mostrar el espacio liberado medido. */
 const heavyKey="dexter-heavy-compare",heavySelKey="dexter-heavy-selection",heavyBeforeKey="dexter-heavy-before";
 let heavyDrive={source:[],dest:[]},heavyPhotos={source:[],dest:[]};
 let heavySelection={drive:{},photos:{}};
 try{heavySelection=JSON.parse(localStorage.getItem(heavySelKey)||'{"drive":{},"photos":{}}');if(!heavySelection.drive)heavySelection.drive={};if(!heavySelection.photos)heavySelection.photos={}}catch{heavySelection={drive:{},photos:{}}}
 const saveHeavySelection=()=>{try{localStorage.setItem(heavySelKey,JSON.stringify(heavySelection))}catch{}};
 let heavyCompareSummary=null;try{heavyCompareSummary=JSON.parse(localStorage.getItem(heavyKey)||"null")}catch{heavyCompareSummary=null}
 const loadHeavyBefore=()=>{try{return JSON.parse(localStorage.getItem(heavyBeforeKey)||"null")}catch{return null}};
 const heavyIcon=m=>{if(!m)return "📄";if(m.indexOf("image/")===0)return "📷";if(m.indexOf("video/")===0)return "🎬";if(m.indexOf("pdf")>=0)return "📕";if(m.indexOf("zip")>=0||m.indexOf("rar")>=0||m.indexOf("compressed")>=0)return "🗜️";return "📄"};
 const driveKey=f=>f.md5Checksum?("md5:"+f.md5Checksum):(Number(f.sizeBytes||0)>0?("ns:"+f.name+"|"+f.sizeBytes):("n:"+f.name+"|"+(f.mimeType||"")));
 const photoKey=p=>[(p.filename||""),(p.creationTime||"").slice(0,10),(p.width||""),(p.height||"")].join("|");
 const heavyIsBoth=(item,keyFn,otherList)=>otherList.some(o=>keyFn(o)===keyFn(item));
 function saveHeavyCompare(patch){
  try{
   const cur=JSON.parse(localStorage.getItem(heavyKey)||"null")||{};
   const next={...cur};
   for(const k of Object.keys(patch)){if(patch[k]!==null&&patch[k]!==undefined)next[k]=patch[k]}
   next.when=patch.when||cur.when||new Date().toISOString();
   localStorage.setItem(heavyKey,JSON.stringify(next));heavyCompareSummary=next;
  }catch{}
 }
 function paintHeavyMatch(){
  const t=$("heavyMatchText");if(!t)return;
  const s=heavyCompareSummary;
  if(!s||(!s.drive&&!s.photos)){t.textContent="Aún no has comparado tus archivos más pesados. Hazlo en la vista Pesados y vuelve aquí: el resultado se suma a tu revisión.";return}
  const parts=[];
  if(s.drive)parts.push(s.drive.both+" archivos de Drive coinciden en ambas cuentas (mismo tamaño y huella)");
  if(s.photos)parts.push(s.photos.both+" fotos y videos coinciden por nombre y fecha");
  t.textContent="Coincidencias en tus archivos más pesados: "+parts.join("; ")+". Esto es una señal parcial, no una prueba de copia idéntica: la verificación no habilita el borrado automático.";
 }
 function paintHeavySummary(){
  const s=heavyCompareSummary,box=$("heavySummary");
  if(!s||(!s.drive&&!s.photos)){if(box)box.hidden=true;paintHeavyMatch();return}
  heavyCompared=true;
  if(box){
   box.hidden=false;
   const parts=[];
   if(s.drive)parts.push("Drive (top 50): "+s.drive.both+" en ambas cuentas, "+s.drive.onlySource+" solo en origen y "+s.drive.onlyDest+" solo en destino.");
   if(s.photos)parts.push("Fotos: "+s.photos.both+" en ambas cuentas, "+s.photos.onlySource+" solo en origen y "+s.photos.onlyDest+" solo en destino (por nombre y fecha, sin tamaños).");
   $("heavySummaryText").textContent=parts.join(" ");
  }
  paintHeavyMatch();
 }
 function renderHeavyList(listEl,items,keyFn,otherList,side,kind){
  if(!listEl)return;
  listEl.innerHTML="";
  if(!items.length){const li=document.createElement("li");li.className="heavy-empty";li.textContent="Sin archivos para mostrar.";listEl.appendChild(li);return}
  for(const it of items){
   const li=document.createElement("li");li.className="heavy-row";
   const both=heavyIsBoth(it,keyFn,otherList);
   const badge=document.createElement("em");badge.className="heavy-badge "+(both?"both":"only");
   badge.textContent=both?"En ambas cuentas":(side==="source"?"Solo en origen":"Solo en destino");
   const info=document.createElement("div");info.className="heavy-info";
   const name=document.createElement("strong");name.textContent=heavyIcon(it.mimeType||"")+" "+(it.name||it.filename||"Sin nombre");
   const meta=document.createElement("small");
   if(kind==="drive")meta.textContent=(Number(it.sizeBytes||0)>0?fmtGB(it.sizeBytes):"Sin tamaño (archivo de Google)")+(it.createdTime?" · "+new Date(it.createdTime).toLocaleDateString("es-MX"):"");
   else meta.textContent=(it.kind==="video"?"Video":"Foto")+(it.creationTime?" · "+new Date(it.creationTime).toLocaleDateString("es-MX"):"")+(it.width&&it.height?" · "+it.width+"×"+it.height:"");
   info.appendChild(name);info.appendChild(document.createElement("br"));info.appendChild(meta);
   if(side==="source"){
    const cb=document.createElement("input");cb.type="checkbox";cb.className="heavy-select";
    cb.setAttribute("aria-label","Seleccionar para liberar: "+(it.name||it.filename||""));
    const id=kind==="drive"?it.fileId:it.id;
    cb.checked=!!heavySelection[kind][id];
    cb.addEventListener("change",()=>{if(cb.checked)heavySelection[kind][id]=it;else delete heavySelection[kind][id];saveHeavySelection();renderHeavyRelease()});
    li.appendChild(cb);
   }
   li.appendChild(info);li.appendChild(badge);
   listEl.appendChild(li);
  }
 }
 function paintHeavyLists(){
  renderHeavyList($("heavySourceList"),heavyDrive.source,driveKey,heavyDrive.dest,"source","drive");
  renderHeavyList($("heavyDestList"),heavyDrive.dest,driveKey,heavyDrive.source,"dest","drive");
  renderHeavyList($("heavyPhotosSourceList"),heavyPhotos.source,photoKey,heavyPhotos.dest,"source","photos");
  renderHeavyList($("heavyPhotosDestList"),heavyPhotos.dest,photoKey,heavyPhotos.source,"dest","photos");
 }
 async function measureSourceTotal(){
  let total=0,count=0,pages=0,pageToken="";
  do{
   const d=await api("/api/migrations/scan"+(pageToken?"?pageToken="+encodeURIComponent(pageToken):""));
   for(const f of (d.files||[])){total+=Number(f.sizeBytes||0);count++}
   pageToken=d.nextPageToken||"";pages++;
  }while(pageToken&&pages<5);
  return {bytes:total,count};
 }
 async function compareDrive(){
  if(!session){status("Inicia sesión primero.");return}
  if(!canCompareDrive()){$("heavyDriveStatus").textContent="Conecta las dos cuentas y vuelve a conectar la Cuenta 2 para activar la comparación (necesita el permiso de lectura).";updatePesadosHints();return}
  const btn=$("heavyCompareDriveBtn");btn.disabled=true;$("heavyDriveStatus").textContent="Midiendo los archivos más pesados de las dos cuentas…";
  try{
   const [s,d]=await Promise.all([api("/api/migrations/scan?role=source&limit=50"),api("/api/migrations/scan?role=destination&limit=50")]);
   heavyDrive={source:s.files||[],dest:d.files||[]};
   const before=await measureSourceTotal();
   try{localStorage.setItem(heavyBeforeKey,JSON.stringify({when:new Date().toISOString(),driveSourceBytes:before.bytes,driveSourceCount:before.count}))}catch{}
   paintHeavyLists();
   const sum=a=>a.reduce((x,f)=>x+Number(f.sizeBytes||0),0);
   $("heavySourceTotal").textContent="Top 50: "+fmtGB(sum(heavyDrive.source));
   $("heavyDestTotal").textContent="Top 50: "+fmtGB(sum(heavyDrive.dest));
   const both=heavyDrive.source.filter(f=>heavyIsBoth(f,driveKey,heavyDrive.dest)).length;
   const onlySrc=heavyDrive.source.length-both;
   const onlyDst=heavyDrive.dest.filter(f=>!heavyIsBoth(f,driveKey,heavyDrive.source)).length;
   saveHeavyCompare({when:new Date().toISOString(),drive:{both,onlySource:onlySrc,onlyDest:onlyDst,topSource:heavyDrive.source.length,topDest:heavyDrive.dest.length}});
   paintHeavySummary();
   $("heavyDriveStatus").textContent="Comparación lista: "+both+" en ambas cuentas, "+onlySrc+" solo en origen y "+onlyDst+" solo en destino (top 50 por cuenta). Total medido del origen guardado para medir lo liberado después.";
   renderHeavyRelease();updateBadges();
  }catch(e){$("heavyDriveStatus").textContent="No se pudo comparar Drive: "+(e.message||"");status("No se pudo comparar Drive: "+(e.message||""))}
  finally{btn.disabled=false}
 }
 async function comparePhotos(){
  if(!session){status("Inicia sesión primero.");return}
  if(!canComparePhotos()){$("heavyPhotosStatus").textContent="Conecta las dos cuentas y vuelve a conectarlas para activar la comparación de Fotos (necesita el permiso de lectura de Fotos).";updatePesadosHints();return}
  const btn=$("heavyComparePhotosBtn");btn.disabled=true;$("heavyPhotosStatus").textContent="Comparando fotos y videos de las dos cuentas…";
  try{
   const fetchAll=async role=>{let items=[],pt="",pages=0;do{const d=await api("/api/migrations/scan?kind=photos&role="+role+"&limit=300"+(pt?"&pageToken="+encodeURIComponent(pt):""));items=items.concat(d.items||[]);pt=d.nextPageToken||"";pages++}while(pt&&pages<3);return items};
   const [s,d]=await Promise.all([fetchAll("source"),fetchAll("destination")]);
   heavyPhotos={source:s,dest:d};
   paintHeavyLists();
   $("heavyPhotosSourceTotal").textContent=s.length+" elementos";
   $("heavyPhotosDestTotal").textContent=d.length+" elementos";
   const both=heavyPhotos.source.filter(p=>heavyIsBoth(p,photoKey,heavyPhotos.dest)).length;
   const onlySrc=heavyPhotos.source.length-both;
   const onlyDst=heavyPhotos.dest.filter(p=>!heavyIsBoth(p,photoKey,heavyPhotos.source)).length;
   saveHeavyCompare({when:new Date().toISOString(),photos:{both,onlySource:onlySrc,onlyDest:onlyDst,countSource:heavyPhotos.source.length,countDest:heavyPhotos.dest.length}});
   paintHeavySummary();
   $("heavyPhotosStatus").textContent="Comparación lista: "+both+" en ambas cuentas, "+onlySrc+" solo en origen y "+onlyDst+" solo en destino. Sin tamaños: Google Fotos no da ese dato.";
   renderHeavyRelease();updateBadges();
  }catch(e){const m=e.message||"";$("heavyPhotosStatus").textContent=m.indexOf("google_photos_unavailable")>=0?"Google Fotos no permitió listar esta biblioteca. Vuelve a conectar la cuenta con el permiso de lectura de Fotos.":"No se pudo comparar Fotos: "+m;status("No se pudo comparar Fotos: "+m)}
  finally{btn.disabled=false}
 }
 let currentHeavyTab="drive";
 document.querySelectorAll("[data-heavy-tab]").forEach(btn=>btn.addEventListener("click",()=>{
  currentHeavyTab=btn.dataset.heavyTab;
  document.querySelectorAll("[data-heavy-tab]").forEach(b=>{b.classList.toggle("active",b===btn);b.setAttribute("aria-selected",b===btn?"true":"false")});
  $("heavyDrivePanel").hidden=currentHeavyTab!=="drive";
  $("heavyPhotosPanel").hidden=currentHeavyTab!=="fotos";
 }));
 $("heavyCompareDriveBtn").addEventListener("click",compareDrive);
 $("heavyComparePhotosBtn").addEventListener("click",comparePhotos);
 const heavySelectedDrive=()=>Object.values(heavySelection.drive);
 const heavySelectedPhotos=()=>Object.values(heavySelection.photos);
 function renderHeavyRelease(){
  const panel=$("heavyReleasePanel"),list=$("heavyReleaseList");
  if(!panel||!list)return;
  const dSel=heavySelectedDrive(),pSel=heavySelectedPhotos(),total=dSel.length+pSel.length;
  panel.hidden=total===0;
  if(total===0){heavySelectedBytes=0;heavySelectedCount=0;updateBadges();return}
  list.innerHTML="";
  const addRow=(icon,it,meta)=>{const li=document.createElement("li");li.className="heavy-row";const s=document.createElement("strong");s.textContent=icon+" "+(it.name||it.filename||"Sin nombre");const m=document.createElement("small");m.textContent=meta;const info=document.createElement("div");info.className="heavy-info";info.appendChild(s);info.appendChild(document.createElement("br"));info.appendChild(m);li.appendChild(info);list.appendChild(li)};
  dSel.forEach(f=>addRow("📁",f,Number(f.sizeBytes||0)>0?fmtGB(f.sizeBytes):"Sin tamaño"));
  pSel.forEach(p=>addRow("📷",p,(p.kind==="video"?"Video":"Foto")+" · sin tamaño medible"));
  const driveBytes=dSel.reduce((a,f)=>a+Number(f.sizeBytes||0),0);
  heavySelectedBytes=driveBytes;heavySelectedCount=total;updateBadges();
  $("heavyReleaseIntro").textContent="Vas a liberar "+total+" archivo(s) de la Cuenta 1"+(driveBytes>0?" ("+fmtGB(driveBytes)+" en Drive)":"")+". Se abrirá Google en una ventana desde el asistente y lo confirmarás ahí; al volver, Dexter mide cuánto espacio se liberó de verdad.";
  const onlySrc=dSel.filter(f=>!heavyIsBoth(f,driveKey,heavyDrive.dest)).length+pSel.filter(p=>!heavyIsBoth(p,photoKey,heavyPhotos.dest)).length;
  const warn=$("heavyReleaseWarn");
  if(onlySrc>0){warn.hidden=false;warn.textContent="Ojo: "+onlySrc+" de lo seleccionado no se ve en la Cuenta 2. Si lo liberas de la Cuenta 1, se pierde."}
  else warn.hidden=true;
  const ack=$("heavyReleaseAck");
  $("heavyReleaseDriveBtn").disabled=!(ack.checked&&dSel.length>0);
  $("heavyReleasePhotosBtn").disabled=!(ack.checked&&pSel.length>0);
 }
 $("heavyReleaseAck").addEventListener("change",renderHeavyRelease);
 let releasePopup=null,releaseTimer=null,releaseKind="drive";
 function watchReleasePopup(){
  if(releaseTimer)clearInterval(releaseTimer);
  releaseTimer=setInterval(()=>{
   if(!releasePopup||releasePopup.closed){
    clearInterval(releaseTimer);releaseTimer=null;
    const ret=$("heavyReleaseReturn");
    if(ret){ret.hidden=false;$("heavyReleaseReturnText").textContent="¿Ya lo liberaste en "+(releaseKind==="drive"?"Drive":"Google Fotos")+"?"}
   }
  },500);
 }
 async function openReleasePopup(kind){
  releaseKind=kind;
  const url=kind==="drive"?"https://drive.google.com/drive/my-drive":"https://photos.google.com";
  const blocked=$("heavyReleaseBlocked"),ret=$("heavyReleaseReturn");
  if(blocked)blocked.hidden=true;if(ret)ret.hidden=true;
  if(releasePopup&&!releasePopup.closed){if(!releasePopup.native){try{releasePopup.focus()}catch{}}return}
  releasePopup=await openGooglePopup(url,"dexterGoogle");
  if(!releasePopup){if(blocked)blocked.hidden=false;status("La ventana emergente fue bloqueada. Pulsa «Volver a intentar».");return}
  if(ret){ret.hidden=false;$("heavyReleaseReturnText").textContent="Ventana abierta: libera los archivos en "+(kind==="drive"?"Drive":"Google Fotos")+" y vuelve aquí."}
  watchReleasePopup();
 }
 $("heavyReleaseDriveBtn").addEventListener("click",()=>openReleasePopup("drive"));
 $("heavyReleasePhotosBtn").addEventListener("click",()=>openReleasePopup("photos"));
 $("heavyReleaseReopen").addEventListener("click",()=>openReleasePopup(releaseKind));
 $("heavyReleaseRetry").addEventListener("click",()=>openReleasePopup(releaseKind));
 $("heavyReleaseConfirm").addEventListener("click",async()=>{
  const ret=$("heavyReleaseReturn");if(ret)ret.hidden=true;
  if(releaseTimer){clearInterval(releaseTimer);releaseTimer=null}
  const dSel=heavySelectedDrive(),pSel=heavySelectedPhotos();
  const res=$("heavyFreedResult");
  if(dSel.length>0){
   res.textContent="Midiendo de nuevo el Drive de origen…";
   try{
    const after=await measureSourceTotal();
    const before=loadHeavyBefore();
    if(before&&Number(before.driveSourceBytes||0)>0){
     const freed=Number(before.driveSourceBytes)-after.bytes;
     res.textContent=freed>0?"Espacio liberado medido: "+fmtGB(freed)+" menos en el Drive de origen.":"Aún no se refleja espacio liberado: revisa que los archivos estén en la papelera de Drive.";
    }else res.textContent="Medición nueva del Drive de origen: "+fmtGB(after.bytes)+".";
    try{localStorage.setItem("dexter-scan-after",JSON.stringify({bytes:after.bytes,count:after.count,when:new Date().toISOString()}))}catch{}
    paintSnaps();
    for(const f of dSel)delete heavySelection.drive[f.fileId];
   }catch(e){res.textContent="No se pudo medir de nuevo: "+(e.message||"")}
  }else{
   res.textContent="Liberación de Fotos guardada. Confirma en Verificar que los elementos ya se ven en la Cuenta 2: de Fotos no hay tamaño que medir.";
   for(const p of pSel)delete heavySelection.photos[p.id];
  }
  saveHeavySelection();renderHeavyRelease();paintHeavyLists();updateBadges();status("Liberación registrada.");
 });

 /* Modal de bienvenida (primera apertura) + Confirmar cuentas + Medir cuota */
 const welcomeKey="dexter-welcome";
 const closeWelcome=()=>{const wm=$("welcomeModal");if(wm)wm.hidden=true;try{localStorage.setItem(welcomeKey,"seen")}catch{}};
 $("welcomeClose")?.addEventListener("click",closeWelcome);
 $("welcomeStart")?.addEventListener("click",closeWelcome);
 try{if(localStorage.getItem(welcomeKey)!=="seen"){const wm=$("welcomeModal");if(wm)wm.hidden=false}}catch{const wm=$("welcomeModal");if(wm)wm.hidden=false}
 $("confirmAccountsBtn")?.addEventListener("click",()=>{if(sameAccountBlocked()){status("No se puede transferir una cuenta sobre sí misma: conecta otra cuenta como destino.");return}if(!sourceConnected||!destinationConnected){status("Conecta las dos cuentas primero.");return}go("transferir")});
 document.querySelectorAll("[data-quota-measure]").forEach(b=>b.addEventListener("click",()=>fetchQuota(b.dataset.quotaMeasure)));
 $("measureQuotaBtn")?.addEventListener("click",()=>{fetchQuota("source");fetchQuota("destination")});

 paintSnaps();renderSteps();updateBadges();updateNextStep();paintHeavySummary();renderHeavyRelease();paintQuotaCards();go("inicio");
})();
