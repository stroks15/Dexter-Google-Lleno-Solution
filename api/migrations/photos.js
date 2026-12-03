import {apiError,json,method,requireUser,sb,googleApi} from "../../_lib/runtime.js";
import {getAccessToken} from "../../_lib/drive.js";
// Lista metadatos de Google Fotos de una cuenta (origen o destino).
// LÍMITE HONESTO DE LA PHOTOS API: no devuelve tamaño (bytes) ni hash
// por foto/video. Solo: nombre, tipo (foto/video), fecha de creación,
// dimensiones y enlace. Por eso la comparación de Fotos se hace por
// nombre + fecha + dimensiones, y nunca se muestra un tamaño por elemento.
// Requiere el scope photoslibrary.readonly otorgado al conectar la cuenta
// y la Photos Library API habilitada en el proyecto de Google Cloud.
// Si Google lo rechaza (403: scope no otorgado o API no habilitada),
// devuelve 502 google_photos_unavailable y la app lo muestra sin romperse.
export default async function handler(req,res){
 if(!method(req,res,["GET"]))return;
 try{
  const user=await requireUser(req);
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
 }catch(e){return apiError(res,e);}
}
