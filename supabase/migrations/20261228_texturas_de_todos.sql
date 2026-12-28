/*
 * TEXTURAS DE PARED Y PISO, DE TODOS. Una imagen que alguien sube queda en una lista que ven todos los
 * usuarios. El proyecto guarda sólo el id de la textura; la imagen se pide aparte (también desde el link
 * del cliente, que no tiene usuario: por eso sdc_texture no pide sesión, sólo el id, que no se adivina).
 * Sacarla de la lista no la borra: los proyectos que ya la usan la siguen mostrando.
 */
create table sdc.textures (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid references sdc.users (id) on delete set null,
  name text not null,
  image text not null,                       -- data:image/jpeg;base64,… (el navegador la achica antes)
  thumb text not null,                       -- la miniatura para la lista
  hidden boolean not null default false,     -- sacada de la lista
  created_at timestamptz not null default now()
);
create index textures_owner on sdc.textures (owner_id);
alter table sdc.textures enable row level security;

create function public.sdc_textures(p_token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare u sdc.users := sdc.who(p_token);
begin
  if u.id is null then return jsonb_build_object('ok', false, 'error', 'sesion'); end if;
  return jsonb_build_object('ok', true, 'textures', coalesce((
    select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'thumb', t.thumb, 'owner', o.full_name) order by t.created_at desc)
    from sdc.textures t left join sdc.users o on o.id = t.owner_id where not t.hidden), '[]'::jsonb));
end $$;

create function public.sdc_texture(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare img text;
begin
  select t.image into img from sdc.textures t where t.id = p_id;
  if img is null then return jsonb_build_object('ok', false, 'error', 'no_existe'); end if;
  return jsonb_build_object('ok', true, 'image', img);
end $$;

create function public.sdc_texture_save(p_token text, p_name text, p_image text, p_thumb text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare u sdc.users := sdc.who(p_token); nm text := left(btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g')), 40); tid uuid;
begin
  if u.id is null then return jsonb_build_object('ok', false, 'error', 'sesion'); end if;
  if u.role not in ('editor', 'admin') then return jsonb_build_object('ok', false, 'error', 'permiso'); end if;
  if nm = '' then nm := 'Textura'; end if;
  if p_image is null or p_thumb is null or char_length(p_image) > 1600000 or char_length(p_thumb) > 40000
    or p_image !~ '^data:image/jpeg;base64,[A-Za-z0-9+/]+=*$' or p_thumb !~ '^data:image/jpeg;base64,[A-Za-z0-9+/]+=*$' then
    return jsonb_build_object('ok', false, 'error', 'imagen'); end if;
  if (select count(*) from sdc.textures where not hidden) >= 100 or (select count(*) from sdc.textures) >= 300 then
    return jsonb_build_object('ok', false, 'error', 'muchas_texturas'); end if;
  insert into sdc.textures (owner_id, name, image, thumb) values (u.id, nm, p_image, p_thumb) returning id into tid;
  return jsonb_build_object('ok', true, 'id', tid);
end $$;

create function public.sdc_texture_hide(p_token text, p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare u sdc.users := sdc.who(p_token);
begin
  if u.id is null then return jsonb_build_object('ok', false, 'error', 'sesion'); end if;
  if u.role not in ('editor', 'admin') then return jsonb_build_object('ok', false, 'error', 'permiso'); end if;
  update sdc.textures set hidden = true where id = p_id and not hidden;
  if not found then return jsonb_build_object('ok', false, 'error', 'no_existe'); end if;
  return jsonb_build_object('ok', true);
end $$;

revoke all on function public.sdc_textures(text) from public;
revoke all on function public.sdc_texture(uuid) from public;
revoke all on function public.sdc_texture_save(text, text, text, text) from public;
revoke all on function public.sdc_texture_hide(text, uuid) from public;
grant execute on function public.sdc_textures(text) to anon, authenticated;
grant execute on function public.sdc_texture(uuid) to anon, authenticated;
grant execute on function public.sdc_texture_save(text, text, text, text) to anon, authenticated;
grant execute on function public.sdc_texture_hide(text, uuid) to anon, authenticated;
