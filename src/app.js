let supabaseClient=null,session=null,currentJobId=null;
let sourceConnected=false,destinationConnected=false;
const byId=id=>document.getElementById(id);
async function api(path,options={}){const headers={"Content-Type":"application/json",...(options.headers||{})};if(session?.access_token)headers.Authorization="Bearer "+session.access_token;const r=await fetch(path,{...options,headers});const d=await r.json().catch(()=>({}));if(!r.ok)throw new Error(d.message||d.detail||d.error||("HTTP "+r.status));return d}
function status(m){byId("statusMessage").textContent=m}
function updateNextStep(){
 const el=byId("nextStep");if(!el)return;
 if(!session){el.textContent="Inicia sesión con Google para empezar.";return}
 if(!sourceConnected||!destinationConnected){el.textContent="Conecta las dos cuentas de Google: la de origen y la de destino.";return}
 if(!currentJobId){el.textContent="Sigue la guía de Transferir y registra que iniciaste la configuración.";return}
 el.textContent="Haz la revisión manual en Verificar. Recuerda: nada se borra solo.";
}
function updateBadges(){
 const set=(id,t,ok)=>{const b=byId(id);if(!b)return;b.textContent=t;b.classList.toggle("done",!!ok)};
 set("sesionBadge",session?"Activa":"Pendiente",!!session);
 set("cuentasBadge",(sourceConnected&&destinationConnected)?"Conectadas":(sourceConnected||destinationConnected)?"1 de 2":"Pendiente",sourceConnected&&destinationConnected);
 const done=document.querySelectorAll("[data-guide]:checked").length;
 set("transferirBadge",currentJobId?"Registrado":done?done+"/10 pasos":"Pendiente",!!currentJobId);
 set("verificarBadge",currentJobId?"Revisión pendiente":"Pendiente",false);
}
async function refreshConnections(){if(!session)return;const d=await api("/api/auth/connections");for(const role of ["source","destination"]){const c=d.connections.find(x=>x.role===role&&x.connected);if(role==="source")sourceConnected=!!c;else destinationConnected=!!c;byId(role+"Connection").textContent=c?"Conectada · "+c.email:"No conectada";byId(role+"Connect").textContent=c?"Volver a conectar":"Conectar cuenta";byId(role==="source"?"circleSource":"circleDest").classList.toggle("connected",!!c)}updateBadges();updateNextStep()}
async function refreshAuth(){const r=await supabaseClient.auth.getSession();session=r.data.session;byId("googleSignInButton").hidden=!!session;byId("signOutButton").hidden=!session;byId("authState").textContent=session?"Sesión activa: "+(session.user.email||"usuario"):"Inicia sesión para guardar el estado del proceso.";updateBadges();updateNextStep();if(session)await refreshConnections().catch(e=>status(e.message))}
async function connect(role){if(!session){status("Inicia sesión primero.");return}const popup=window.open("about:blank","googleOAuth","popup,width=520,height=720");try{const d=await api("/api/auth/google",{method:"POST",body:JSON.stringify({role:role==="source"?"account_source":"account_target"})});if(popup)popup.location=d.url;else window.location.assign(d.url)}catch(e){if(popup)popup.close();status("No se pudo abrir la autorización: "+e.message)}}
byId("googleSignInButton").addEventListener("click",async()=>{try{byId("googleSignInButton").disabled=true;const r=await supabaseClient.auth.signInWithOAuth({provider:"google",options:{redirectTo:window.location.origin+"/",queryParams:{access_type:"offline",prompt:"select_account"}}});if(r.error)throw r.error}catch(e){status("No se pudo iniciar sesión: "+e.message);byId("googleSignInButton").disabled=false}});
byId("signOutButton").addEventListener("click",async()=>{await supabaseClient.auth.signOut();session=null;sourceConnected=false;destinationConnected=false;await refreshAuth()});
byId("sourceConnect").addEventListener("click",()=>connect("source"));byId("destinationConnect").addEventListener("click",()=>connect("destination"));
window.addEventListener("message",async e=>{if(e.origin===window.location.origin&&e.data?.type==="google-oauth-complete")await refreshConnections().catch(x=>status(x.message))});
byId("openSourcePhotos").addEventListener("click",()=>window.open("https://photos.google.com/settings/sharing","googlePhotosSource","noopener,noreferrer"));
byId("openDestinationPhotos").addEventListener("click",()=>window.open("https://photos.google.com/settings/sharing","googlePhotosDestination","noopener,noreferrer"));
byId("startPartnerSharing").addEventListener("click",async()=>{if(!session){status("Inicia sesión primero.");return}try{byId("startPartnerSharing").disabled=true;const d=await api("/api/migrations/partner-sharing",{method:"POST",body:JSON.stringify({action:"start"})});currentJobId=d.jobId;byId("jobPanel").hidden=false;byId("jobId").textContent=d.jobId;byId("jobState").textContent=d.status;byId("verifyButton").disabled=false;updateBadges();updateNextStep();status("Registro creado. Configura Partner Sharing directamente en Google Fotos; no se copian archivos a través de Vercel.")}catch(e){status("No se pudo guardar el registro: "+e.message)}finally{byId("startPartnerSharing").disabled=false}});
byId("verifyButton").addEventListener("click",async()=>{if(!session||!currentJobId)return;try{byId("verifyButton").disabled=true;const d=await api("/api/migrations/verify",{method:"POST",body:JSON.stringify({jobId:currentJobId})});byId("jobState").textContent=d.status;byId("verificationResult").textContent=d.reason+" No se habilita el borrado automático.";updateBadges();status("Revisión manual requerida. No se declaró una copia verificada ni segura para borrar.")}catch(e){status("No se pudo registrar la revisión: "+e.message);byId("verifyButton").disabled=false}});
async function init(){try{const r=await fetch("/api/config"),c=await r.json();if(!r.ok||!window.supabase?.createClient||!c.supabaseUrl||!c.supabaseAnonKey)throw new Error("Configuración de autenticación no disponible");supabaseClient=window.supabase.createClient(c.supabaseUrl,c.supabaseAnonKey);supabaseClient.auth.onAuthStateChange(()=>setTimeout(()=>refreshAuth().catch(e=>status(e.message)),0));await refreshAuth()}catch(e){status("La autenticación requiere configuración: "+e.message)}}init();

/* Dexter guided experience: vistas dedicadas + carruseles + tema/movimiento */
(()=>{
 const flowViews=["inicio","sesion","cuentas","transferir","verificar","final"];
 const titles=["Bienvenido a tu nueva bóveda","Conecta tu sesión Dexter","Prepara las dos cuentas","Transfiere, paso a paso","Verifica antes de continuar","Tu guía Dexter está lista"];
 const pages=[...document.querySelectorAll("#flowPanel .wizard-page")];
 const sideViews=[...document.querySelectorAll(".view[data-view]:not(.wizard-page)")];
 let step=0,feature=0,instruction=0,motion=true;
 const $=id=>document.getElementById(id);
 const setCarousel=(trackId,dotsId,index)=>{const track=$(trackId);if(!track)return;track.style.transform="translateX(-"+(index*100)+"%)";$(dotsId)?.querySelectorAll("button").forEach((b,i)=>b.classList.toggle("active",i===index))};
 const updateNav=view=>{document.querySelectorAll("[data-go]").forEach(el=>el.classList.toggle("active",el.dataset.go===view))};
 const showStep=n=>{step=Math.max(0,Math.min(pages.length-1,n));pages.forEach((p,i)=>{p.hidden=i!==step;p.classList.toggle("active",i===step)});$("stepHeading").textContent=titles[step];$("stepCounter").textContent=String(step+1).padStart(2,"0")+" / 06";$("wizardProgress").style.width=((step+1)/6*100)+"%";$("stepRail").querySelectorAll("span").forEach((s,i)=>{s.classList.toggle("current",i===step);s.classList.toggle("done",i<step)});$("wizardBack").disabled=step===0;$("wizardNext").innerHTML=step===5?"Volver a cuentas <span>↗</span>":step===0?"Comenzar <span>→</span>":step===4?"Finalizar revisión <span>→</span>":"Continuar <span>→</span>";if(step===5)$("finishState").textContent=currentJobId?"Registro creado · revisión manual requerida":"Guía completada · configuración de Google Fotos manual";updateNav(flowViews[step])};
 const go=view=>{
  if(flowViews.includes(view)){
   $("flowPanel").hidden=false;sideViews.forEach(v=>{v.hidden=true});showStep(flowViews.indexOf(view));
  }else{
   $("flowPanel").hidden=true;sideViews.forEach(v=>{const on=v.dataset.view===view;v.hidden=!on;v.classList.toggle("active",on)});updateNav(view);
  }
  window.scrollTo({top:0,behavior:motion?"smooth":"auto"});
 };
 window.goDexter=go;
 document.querySelectorAll("[data-go]").forEach(el=>el.addEventListener("click",e=>{e.preventDefault();go(el.dataset.go)}));
 $("wizardNext").addEventListener("click",()=>{if(step===5){go("cuentas");return}go(flowViews[step+1])});$("wizardBack").addEventListener("click",()=>go(flowViews[step-1]));$("restartWizard").addEventListener("click",()=>go("inicio"));$("finishSourcePhotos").addEventListener("click",()=>window.open("https://photos.google.com/settings/sharing","_blank","noopener,noreferrer"));
 const bindCarousel=(track,dots,prev,next,total,get,set)=>{prev?.addEventListener("click",()=>{set((get()-1+total)%total);});next?.addEventListener("click",()=>set((get()+1)%total));$(dots)?.querySelectorAll("button").forEach((b,i)=>b.addEventListener("click",()=>set(i)));};
 const setFeature=n=>{feature=n;setCarousel("featureTrack","featureDots",feature)};bindCarousel("featureTrack","featureDots",$("featurePrev"),$("featureNext"),3,()=>feature,setFeature);
 const setInstruction=n=>{instruction=n;setCarousel("instructionTrack","instructionDots",instruction)};bindCarousel("instructionTrack","instructionDots",$("instructionPrev"),$("instructionNext"),3,()=>instruction,setInstruction);
 let startX=0;document.querySelectorAll(".hero-carousel,.instruction-carousel").forEach(el=>{el.addEventListener("touchstart",e=>{startX=e.touches[0].clientX},{passive:true});el.addEventListener("touchend",e=>{const dx=e.changedTouches[0].clientX-startX;if(Math.abs(dx)>45){if(el.classList.contains("hero-carousel"))setFeature((feature+(dx<0?1:2))%3);else setInstruction((instruction+(dx<0?1:2))%3)}},{passive:true})});
 let applyMotion=enabled=>{motion=enabled;document.body.classList.toggle("reduce-motion",!enabled);$("motionPreference").checked=enabled;$("motionToggle").textContent=enabled?"✦":"Ⅱ";try{localStorage.setItem("dexter-motion",enabled?"on":"off")}catch{}};
 $("motionPreference").addEventListener("change",e=>applyMotion(e.target.checked));$("motionToggle").addEventListener("click",()=>applyMotion(!motion));
 document.querySelectorAll(".theme-choice").forEach(btn=>btn.addEventListener("click",()=>{document.body.dataset.theme=btn.dataset.theme;document.querySelectorAll(".theme-choice").forEach(b=>b.classList.toggle("active",b===btn));try{localStorage.setItem("dexter-theme",btn.dataset.theme)}catch{}}));
 try{const savedMotion=localStorage.getItem("dexter-motion");applyMotion(savedMotion!=="off");const theme=localStorage.getItem("dexter-theme");if(theme&&["green","cyan","violet"].includes(theme)){document.body.dataset.theme=theme;document.querySelectorAll(".theme-choice").forEach(b=>b.classList.toggle("active",b.dataset.theme===theme))}}catch{applyMotion(!window.matchMedia("(prefers-reduced-motion: reduce)").matches)}
 try{if(window.matchMedia("(prefers-reduced-motion: reduce)").matches&&!localStorage.getItem("dexter-motion"))applyMotion(false)}catch{}
 let carouselTimer=null;const startCarousel=()=>{if(carouselTimer)clearInterval(carouselTimer);if(motion)carouselTimer=setInterval(()=>{if(document.visibilityState==="visible"&&!document.querySelector(".hero-carousel:hover"))setFeature((feature+1)%3)},5200)};
 const originalApplyMotion=applyMotion;applyMotion=(enabled)=>{originalApplyMotion(enabled);startCarousel()};
 startCarousel();

 /* Guía: casillas persistentes */
 const guideKey="dexter-guide";
 let guideState={};try{guideState=JSON.parse(localStorage.getItem(guideKey)||"{}")}catch{guideState={}}
 document.querySelectorAll("[data-guide]").forEach(cb=>{cb.checked=!!guideState[cb.dataset.guide];cb.addEventListener("change",()=>{guideState[cb.dataset.guide]=cb.checked;try{localStorage.setItem(guideKey,JSON.stringify(guideState))}catch{};updateBadges()})});

 /* Medición real de Drive de origen (metadatos, sin descargar archivos) */
 const fmtGB=b=>b>=1e9?(b/1e9).toFixed(2)+" GB":b>=1e6?(b/1e6).toFixed(1)+" MB":Math.round(b/1024)+" KB";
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
   $("scanResult").textContent=m.includes("connect_source_account_first")?"Conecta primero la cuenta de origen.":m.includes("photos_partner_sharing_required")?"Google Fotos no se puede medir desde aquí; usa la revisión manual en Google Fotos.":"No se pudo medir Drive: "+m;
   status("No se pudo medir Drive: "+m);
  }finally{btn.disabled=false}
 }
 $("scanDriveBtn").addEventListener("click",measureDrive);
 $("scanSaveBefore").addEventListener("click",()=>{if(!lastScan){status("Primero pulsa «Medir mi Drive de origen».");return}try{localStorage.setItem("dexter-scan-before",JSON.stringify(lastScan))}catch{};paintSnaps();status("Medición guardada como ANTES.")});
 $("scanSaveAfter").addEventListener("click",()=>{if(!lastScan){status("Primero pulsa «Medir mi Drive de origen».");return}try{localStorage.setItem("dexter-scan-after",JSON.stringify(lastScan))}catch{};paintSnaps();status("Medición guardada como DESPUÉS.")});
 paintSnaps();updateBadges();updateNextStep();go("inicio");
})();
