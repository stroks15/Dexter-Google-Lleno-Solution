import crypto from "node:crypto";
import {apiError,baseUrl,env,json,method,redisSet,requireUser} from "../_lib/runtime.js";
/* Scopes de solo lectura. La Cuenta 2 (destino) antes tenía cero permisos
   (TARGET_SCOPES = []): sin drive.readonly no se puede medir ni comparar
   nada de su lado. Ningún scope de escritura: la app nunca escribe ni
   borra por API; la liberación se hace en las pantallas oficiales de
   Google desde el asistente. Las cuentas ya conectadas deben volver a
   conectar para otorgar los scopes nuevos (el flujo usa prompt=consent). */
const SOURCE_SCOPES=["https://www.googleapis.com/auth/drive.readonly","https://www.googleapis.com/auth/photoslibrary.readonly"];
const TARGET_SCOPES=["https://www.googleapis.com/auth/drive.readonly","https://www.googleapis.com/auth/photoslibrary.readonly"];
export default async function handler(req,res){
 if(!method(req,res,["POST"]))return;
 try{
  const user=await requireUser(req);const role=req.body?.role;
  if(!["account_source","account_target"].includes(role))return json(res,400,{error:"role_must_be_account_source_or_account_target"});
  const state=crypto.randomBytes(32).toString("base64url");
  const scopes=role==="account_source"?SOURCE_SCOPES:TARGET_SCOPES;
  await redisSet("dexter:oauth:state:"+state,{userId:user.id,role,createdAt:Date.now()},600);
  const params=new URLSearchParams({client_id:env("GOOGLE_CLIENT_ID"),redirect_uri:baseUrl(req)+"/api/auth/callback/google",response_type:"code",scope:["openid","email","profile",...scopes].join(" "),access_type:"offline",prompt:"consent select_account",include_granted_scopes:"false",state});
  if(role==="account_source"&&user.email)params.set("login_hint",user.email);
  return json(res,200,{url:"https://accounts.google.com/o/oauth2/v2/auth?"+params.toString(),expiresIn:600,role});
 }catch(e){return apiError(res,e);}
}
