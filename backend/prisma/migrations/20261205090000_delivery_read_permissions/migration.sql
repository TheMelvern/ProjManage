-- These records were previously readable to every active organization member.
-- Preserve existing grants; the new permissions may subsequently be revoked explicitly.
UPDATE "CustomRole"
SET permissions = ARRAY(SELECT DISTINCT unnest(permissions || ARRAY['projects.view','raid.view','reports.view']));
UPDATE "Membership"
SET "permissionOverride" = "permissionOverride" || '["projects.view","raid.view","reports.view"]'::jsonb
WHERE jsonb_typeof("permissionOverride") = 'array' AND role <> 'UNASSIGNED';
