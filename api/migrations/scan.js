import {apiError,json,method,requireUser,sb,googleApi} from "../_lib/runtime.js";
import {getAccessToken} from "../_lib/drive.js";
// Endpoint de escaneo fusionado (Drive + Fotos) en UNA sola función
// serverless: el plan Hobby de Vercel permite 12 funciones por despliegue
// y un endpoint separado para Fotos (photos.js) llevaba el
// total a 13 y rompía el despliegue del PR #18. Por eso el listado de
// Fotos vive aquí, detrás de ?kind=photos, y photos.js ya no existe.
// Drive (por defecto, sin kind): ?role=source|destination (default
// source) + ?limit=N (top N más pesados; el orden ya es quotaBytesUsed
// desc, así que la primera página son los más pesados). Sin limit, pagina
// con ?pageToken= como antes. Metadata only.
// Fotos (?kind=photos): ?role=source|destination + ?limit= (máx. 300,
// 100 por página) + ?pageToken=. Devuelve exactamente lo mismo que
// devolvía el endpoint anterior: por elemento {id, filename, mimeType,
// kind (photo|video), creationTime, width, height, productUrl, service:
// "photos"} + {items, nextPageToken, accountRole, count, truncated,
// mode:"metadata_only", note:"photos_no_size_or_hash"}. La Photos API no
// devuelve tamaño ni hash, solo nombre, fecha y dimensiones.
// Compatibilidad: ?service=photos sigue devolviendo el 409 histórico
// (photos_partner_sharing_required) para quien lo llamaba así antes.
export default async function handler(req,res){
 if(!method(req,res,["GET"]))return;
 try{
  const user=await requireUser(req);
  if(req.query?.kind==="quota")return quota(req,res,user);
  if(req.query?.kind==="photos")return listPhotos(req,res,user);
  if(req.query?.service==="photos")return json(res,409,{error:"photos_partner_sharing_required",status:"MANUAL_VERIFICATION_REQUIRED",message:"The public Google Photos API cannot enumerate and compare both complete libraries. Configure Partner Sharing in Google Photos."});
  const role=req.query?.role==="destination"?"destination":"source";
  const roleLabel=role==="destination"?"destination":"source";
  const connections=await sb("dexter_google_connections?select=role&user_id=eq."+encodeURIComponent(user.id)+"&revoked_at=is.null");
  if(!connections.some(x=>x.role===roleLabel))return json(res,409,{error:role==="destination"?"connect_destination_account_first":"connect_source_account_first"});
  const token=await getAccessToken(role,user.id);
  const limitRaw=parseInt(String(req.query?.limit||""),10);
  const limit=Number.isFinite(limitRaw)&&limitRaw>0?Math.min(limitRaw,1000):null;
  const pageToken=String(req.query?.pageToken||"");
  const params=new URLSearchParams({pageSize:"1000",orderBy:"quotaBytesUsed desc",q:"trashed = false",fields:"nextPageToken,files(id,name,mimeType,size,md5Checksum,modifiedTime,createdTime,webViewLink,quotaBytesUsed)"});
  if(pageToken)params.set("pageToken",pageToken);
  const response=await fetch("https://www.googleapis.com/drive/v3/files?"+params.toString(),{headers:{Authorization:"Bearer "+token}});
  const data=await response.json().catch(()=>({}));
  if(!response.ok)return json(res,response.status===429?429:502,{error:"google_drive_metadata_scan_failed",detail:data.error?.message||"Google Drive API error"});
  let files=(data.files||[]).map(f=>({fileId:f.id,name:f.name,mimeType:f.mimeType,sizeBytes:Number(f.size||f.quotaBytesUsed||0),md5Checksum:f.md5Checksum||null,createdTime:f.createdTime||null,modifiedTime:f.modifiedTime||null,webViewLink:f.webViewLink||null,service:"drive"}));
  const truncated=!!(limit&&files.length>limit);
  if(limit)files=files.slice(0,limit);
  const totalBytes=files.reduce((a,f)=>a+Number(f.sizeBytes||0),0);
  return json(res,200,{files,nextPageToken:truncated?null:(data.nextPageToken||null),accountRole:role,count:files.length,totalBytes,truncated,mode:"metadata_only"});
 }catch(e){return apiError(res,e);}
}
// Cuota real de Drive por cuenta (?kind=quota&role=source|destination).
// Usa Drive about.get (storageQuota), cubierto por el scope
// drive.readonly que ya tienen ambas cuentas. No crea una función
// serverless nueva: vive en este mismo endpoint, así que el total
// sigue en 12 (límite del plan Hobby). Devuelve {kind:"quota",
// accountRole, limit (null si Google no da límite), usage,
// usageInDrive, usageInDriveTrash, mode:"metadata_only"}.
// De Fotos no hay cuota por API: ahí solo se cuentan elementos.
async function quota(req,res,user){
 const role=req.query?.role==="destination"?"destination":"source";
 const roleLabel=role;
 const connections=await sb("dexter_google_connections?select=role&user_id=eq."+encodeURIComponent(user.id)+"&revoked_at=is.null");
 if(!connections.some(x=>x.role===roleLabel))return json(res,409,{error:role==="destination"?"connect_destination_account_first":"connect_source_account_first"});
 const token=await getAccessToken(role,user.id);
 const response=await fetch("https://www.googleapis.com/drive/v3/about?fields=storageQuota",{headers:{Authorization:"Bearer "+token}});
 const data=await response.json().catch(()=>({}));
 if(!response.ok)return json(res,response.status===429?429:502,{error:"google_drive_quota_failed",detail:data.error?.message||"Google Drive API error"});
 const q=data.storageQuota||{};
 return json(res,200,{kind:"quota",accountRole:role,limit:q.limit?Number(q.limit):null,usage:Number(q.usage||0),usageInDrive:Number(q.usageInDrive||0),usageInDriveTrash:Number(q.usageInDriveTrash||0),mode:"metadata_only"});
}
// Listado de Google Fotos (antes en photos.js, fusionado
// aquí para no superar el límite de 12 funciones del plan Hobby).
// LÍMITE HONESTO DE LA PHOTOS API: no devuelve tamaño (bytes) ni hash
// por foto/video. Solo: nombre, tipo (foto/video), fecha de creación,
// dimensiones y enlace. Por eso la comparación de Fotos se hace por
// nombre + fecha + dimensiones, y nunca se muestra un tamaño por elemento.
// Requiere el scope photoslibrary.readonly otorgado al conectar la cuenta
// y la Photos Library API habilitada en el proyecto de Google Cloud.
// Si Google lo rechaza (403: scope no otorgado o API no habilitada),
// devuelve 502 google_photos_unavailable y la app lo muestra sin romperse.
async function listPhotos(req,res,user){
 const role=req.query?.role==="destination"?"destination":"source";
 const roleLabel=role==="destination"?"destination":"source";
 const connections=await sb("dexter_google_connections?select=role&user_id=eq."+encodeURIComponent(user.id)+"&revoked_at=is.null");
 if(!connections.some(x=>x.role===roleLabel))return json(res,409,{error:role==="destination"?"connect_destination_account_first":"connect_source_account_first"});
 const token=await getAccessToken(role,user.id);
 const limitRaw=parseInt(String(req.query?.limit||""),10);
 const limit=Number.isFinite(limitRaw)&&limitRaw>0?Math.min(limitRaw,300):100;
 const params=new URLSearchParams({pageSize:"100"});
 if(req.query?.pageToken)params.set("pageToken",String(req.query.pageToken));
 let data;
 try{
  data=await googleApi("https://photoslibrary.googleapis.com/v1/mediaItems?"+params.toString(),token);
 }catch(e){
  if(e.status===403)return json(res,502,{error:"google_photos_unavailable",detail:"Google Fotos no permitió listar esta biblioteca. Revisa que la cuenta tenga el permiso de lectura de Fotos y vuelve a conectarla."});
  throw e;
 }
 let items=(data.mediaItems||[]).map(m=>{
  const meta=m.mediaMetadata||{};
  return {id:m.id,filename:m.filename||"Sin nombre",mimeType:m.mimeType||"",kind:meta.video?"video":"photo",creationTime:meta.creationTime||null,width:meta.width?Number(meta.width):null,height:meta.height?Number(meta.height):null,productUrl:m.productUrl||null,service:"photos"};
 });
 const truncated=items.length>limit;
 if(truncated)items=items.slice(0,limit);
 return json(res,200,{items,nextPageToken:truncated?null:(data.nextPageToken||null),accountRole:role,count:items.length,truncated,mode:"metadata_only",note:"photos_no_size_or_hash"});
}
