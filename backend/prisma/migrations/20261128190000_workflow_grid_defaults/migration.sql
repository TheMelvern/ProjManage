UPDATE "Membership"
SET "permissionOverride" = "permissionOverride" || '["home.view","mywork.view","portfolio.view"]'::jsonb ||
  CASE WHEN role = 'ADMIN' THEN
    '["users.view","users.edit","parameters.view","parameters.edit","hr.view","hr.edit","audit.view","adminreviews.view","adminreviews.approve"]'::jsonb
  ELSE '[]'::jsonb END
WHERE jsonb_typeof("permissionOverride") = 'array';
