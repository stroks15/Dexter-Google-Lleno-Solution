-- Desactiva el cupón de Premium de por vida para nuevos canjes.
-- La validación en servidor (api/checkout/preference.js) consulta la tabla
-- public.dexter_coupons y rechaza el cupón si active = false, así que a partir
-- de aplicar esta migración ningún usuario nuevo podrá canjearlo.
-- NO toca public.dexter_user_entitlements ni public.dexter_coupon_redemptions:
-- el Premium ya otorgado a quien lo canjeó antes sigue vigente.
-- La migración 202611010001 que sembró el cupón no se reescribe: ya está aplicada
-- en producción y Supabase no la volvería a ejecutar; esta migración es la que
-- desactiva el cupón en la base real.
update public.dexter_coupons set active = false where code = 'LIAM-LIZ-FER-H4CK';
