-- Accès, Communauté et Session sont la même offre : un lien livré après paiement.
-- Les lignes existantes sont normalisées, sans perte.

update products
   set digital_kind = 'access'
 where digital_kind in ('community', 'event', 'session');

update digital_entitlements
   set kind = 'access'
 where kind in ('community', 'event', 'session');

-- L'ancien lien unique (invitation / session) devient le lien de l'accès.
update products
   set digital_links = jsonb_build_array(
         jsonb_build_object('label', 'Rejoindre', 'url', digital_join_url)
       )
 where digital_kind = 'access'
   and coalesce(digital_join_url, '') <> ''
   and (digital_links is null or digital_links = '[]'::jsonb);

-- Un accès ne dépose pas de fichier : le dépôt éventuel est retiré.
update products
   set digital_file_key = null,
       digital_file_name = null,
       digital_file_size = null,
       digital_file_type = null
 where digital_kind = 'access';
