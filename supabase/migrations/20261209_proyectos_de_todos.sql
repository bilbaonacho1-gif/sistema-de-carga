-- PROYECTOS DE TODOS: la solapa "Proyectos" muestra los proyectos de todos los usuarios (con un buscador
-- y un filtro por usuario), y cualquiera que pueda editar los abre, los sigue y les cambia el nombre.
-- Cada proyecto tiene ahora un segundo nombre (ej. "Frávega" / "Terraza") y un comentario.
alter table sdc.projects add column subtitle text;
alter table sdc.projects add column comment text;
-- quién lo guardó por última vez (puede no ser el dueño)
alter table sdc.projects add column updated_by uuid references sdc.users (id) on delete set null;

-- la lista: todos los proyectos, con de quién es cada uno
create or replace function public.sdc_projects(p_token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare u sdc.users := sdc.who(p_token);
begin
  if u.id is null then return jsonb_build_object('ok', false, 'error', 'sesion'); end if;
  return jsonb_build_object('ok', true, 'projects', coalesce((
    select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'subtitle', p.subtitle, 'comment', p.comment,
      'owner_id', p.owner_id, 'owner', o.full_name, 'owner_user', o.username, 'mine', p.owner_id = u.id,
      'updated_by', (select full_name from sdc.users where id = p.updated_by),
      'share_code', p.share_code, 'view_code', p.view_code, 'created_at', p.created_at, 'updated_at', p.updated_at) order by p.updated_at desc)
    from sdc.projects p join sdc.users o on o.id = p.owner_id), '[]'::jsonb));
end $$;

-- abrir: cualquiera que esté adentro (quien es de "solo ver" lo mira, no lo guarda)
create or replace function public.sdc_project_get(p_token text, p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare u sdc.users := sdc.who(p_token); p sdc.projects;
begin
  if u.id is null then return jsonb_build_object('ok', false, 'error', 'sesion'); end if;
  select * into p from sdc.projects where id = p_id;
  if p.id is null then return jsonb_build_object('ok', false, 'error', 'no_existe'); end if;
  return jsonb_build_object('ok', true, 'project', jsonb_build_object('id', p.id, 'name', p.name, 'subtitle', p.subtitle, 'comment', p.comment,
    'owner', (select full_name from sdc.users where id = p.owner_id), 'mine', p.owner_id = u.id, 'data', p.data, 'share_code', p.share_code, 'updated_at', p.updated_at));
end $$;

-- guardar: los que editan guardan cualquier proyecto (el dueño sigue siendo el que lo creó); uno nuevo puede traer segundo nombre
-- (la de cuatro parámetros queda, por si hay un navegador con la versión anterior abierta, y llama a esta)
create function public.sdc_project_save(p_token text, p_id uuid, p_name text, p_data jsonb, p_subtitle text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare u sdc.users := sdc.who(p_token); nm text := left(btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g')), 80);
  sub text := nullif(left(btrim(regexp_replace(coalesce(p_subtitle, ''), '\s+', ' ', 'g')), 80), ''); pid uuid; ts timestamptz := now();
begin
  if u.id is null then return jsonb_build_object('ok', false, 'error', 'sesion'); end if;
  if u.role not in ('editor', 'admin') then return jsonb_build_object('ok', false, 'error', 'permiso'); end if;
  if p_data is null or jsonb_typeof(p_data) <> 'object' or pg_column_size(p_data) > 4000000 then return jsonb_build_object('ok', false, 'error', 'dato'); end if;
  if p_id is null then
    if nm = '' then return jsonb_build_object('ok', false, 'error', 'nombre'); end if;
    if (select count(*) from sdc.projects where owner_id = u.id) >= 300 then return jsonb_build_object('ok', false, 'error', 'muchos'); end if;
    insert into sdc.projects (owner_id, name, subtitle, data, updated_by) values (u.id, nm, sub, p_data, u.id) returning id into pid;
  else
    update sdc.projects set data = p_data, name = case when nm = '' then name else nm end, updated_at = ts, updated_by = u.id where id = p_id returning id into pid;
    if pid is null then return jsonb_build_object('ok', false, 'error', 'no_existe'); end if;
  end if;
  return jsonb_build_object('ok', true, 'id', pid, 'updated_at', ts);
end $$;

create or replace function public.sdc_project_save(p_token text, p_id uuid, p_name text, p_data jsonb) returns jsonb
language sql security definer set search_path = '' as $$
  select public.sdc_project_save(p_token, p_id, p_name, p_data, null)
$$;

-- nombre, segundo nombre y comentario: los cambia cualquiera que edite
create function public.sdc_project_edit(p_token text, p_id uuid, p_name text, p_subtitle text, p_comment text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare u sdc.users := sdc.who(p_token); nm text := left(btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g')), 80);
  sub text := nullif(left(btrim(regexp_replace(coalesce(p_subtitle, ''), '\s+', ' ', 'g')), 80), ''); com text := nullif(left(btrim(coalesce(p_comment, '')), 600), '');
begin
  if u.id is null then return jsonb_build_object('ok', false, 'error', 'sesion'); end if;
  if u.role not in ('editor', 'admin') then return jsonb_build_object('ok', false, 'error', 'permiso'); end if;
  if nm = '' then return jsonb_build_object('ok', false, 'error', 'nombre'); end if;
  update sdc.projects set name = nm, subtitle = sub, comment = com where id = p_id;
  if not found then return jsonb_build_object('ok', false, 'error', 'no_existe'); end if;
  return jsonb_build_object('ok', true);
end $$;

-- eliminar: el dueño o un administrador
create or replace function public.sdc_project_delete(p_token text, p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare u sdc.users := sdc.who(p_token);
begin
  if u.id is null then return jsonb_build_object('ok', false, 'error', 'sesion'); end if;
  delete from sdc.projects where id = p_id and (owner_id = u.id or u.role = 'admin');
  if not found then return jsonb_build_object('ok', false, 'error', case when exists (select 1 from sdc.projects where id = p_id) then 'permiso' else 'no_existe' end); end if;
  return jsonb_build_object('ok', true);
end $$;

-- compartir con código y link para el cliente: cualquiera que edite, de cualquier proyecto
create or replace function public.sdc_project_share(p_token text, p_id uuid, p_on boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare u sdc.users := sdc.who(p_token); code text; abc constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; i int;
begin
  if u.id is null then return jsonb_build_object('ok', false, 'error', 'sesion'); end if;
  if u.role not in ('editor', 'admin') then return jsonb_build_object('ok', false, 'error', 'permiso'); end if;
  if not exists (select 1 from sdc.projects where id = p_id) then return jsonb_build_object('ok', false, 'error', 'no_existe'); end if;
  if not p_on then
    update sdc.projects set share_code = null where id = p_id;
    return jsonb_build_object('ok', true, 'share_code', null);
  end if;
  select share_code into code from sdc.projects where id = p_id;
  if code is null then
    loop
      code := '';
      for i in 1..8 loop code := code || substr(abc, 1 + (get_byte(extensions.gen_random_bytes(1), 0) % 32), 1); end loop;
      exit when not exists (select 1 from sdc.projects where share_code = code);
    end loop;
    update sdc.projects set share_code = code where id = p_id;
  end if;
  return jsonb_build_object('ok', true, 'share_code', code);
end $$;

create or replace function public.sdc_project_client(p_token text, p_id uuid, p_on boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare u sdc.users := sdc.who(p_token); code text; abc constant text := 'abcdefghjkmnpqrstuvwxyz23456789'; i int;
begin
  if u.id is null then return jsonb_build_object('ok', false, 'error', 'sesion'); end if;
  if u.role not in ('editor', 'admin') then return jsonb_build_object('ok', false, 'error', 'permiso'); end if;
  if not exists (select 1 from sdc.projects where id = p_id) then return jsonb_build_object('ok', false, 'error', 'no_existe'); end if;
  if not p_on then
    update sdc.projects set view_code = null where id = p_id;
    return jsonb_build_object('ok', true, 'view_code', null);
  end if;
  select view_code into code from sdc.projects where id = p_id;
  if code is null then
    loop
      code := '';
      for i in 1..14 loop code := code || substr(abc, 1 + (get_byte(extensions.gen_random_bytes(1), 0) % 31), 1); end loop;
      exit when not exists (select 1 from sdc.projects where view_code = code);
    end loop;
    update sdc.projects set view_code = code where id = p_id;
  end if;
  return jsonb_build_object('ok', true, 'view_code', code);
end $$;

-- el que abre con un código un proyecto ajeno ahora lo puede seguir en el mismo proyecto (no hace falta la copia)
create or replace function public.sdc_project_shared(p_token text, p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare u sdc.users := sdc.who(p_token); p sdc.projects; c text := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
begin
  if u.id is null then return jsonb_build_object('ok', false, 'error', 'sesion'); end if;
  if char_length(c) <> 8 then return jsonb_build_object('ok', false, 'error', 'codigo'); end if;
  select * into p from sdc.projects where share_code = c;
  if p.id is null then return jsonb_build_object('ok', false, 'error', 'codigo'); end if;
  return jsonb_build_object('ok', true, 'project', jsonb_build_object('name', p.name, 'subtitle', p.subtitle, 'data', p.data, 'updated_at', p.updated_at,
    'owner', (select full_name from sdc.users where id = p.owner_id), 'mine', p.owner_id = u.id, 'id', p.id));
end $$;

revoke all on function public.sdc_project_save(text, uuid, text, jsonb, text) from public;
revoke all on function public.sdc_project_edit(text, uuid, text, text, text) from public;
grant execute on function public.sdc_project_save(text, uuid, text, jsonb, text) to anon, authenticated;
grant execute on function public.sdc_project_edit(text, uuid, text, text, text) to anon, authenticated;
