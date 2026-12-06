# User Management Phase 1 — implementation and deployment notes

## Current implementation

The repository contains a React/TypeScript user directory and account-creation interface, plus the Supabase Edge Function `admin-create-user`.

Supported account categories in the interface are Super Admin (existing accounts only), District Admin, Zone Admin, School Admin, Teacher, Parent and Student. New account provisioning is restricted by the server-side `provision_user_access` RPC and the caller's assigned organizational scope.

The Edge Function:
- validates the caller's Supabase access token and active profile;
- validates role, name, login identifier and initial password;
- creates the Auth account with the service-role key on the server only;
- assigns the role and scope through the caller's JWT and the protected RPC;
- attempts to remove the newly-created Auth user if role provisioning fails.

The service-role key must exist only as a Supabase Edge Function secret. It must never be placed in `.env` variables prefixed with `VITE_`, committed to Git, or sent to the browser.

## Required deployment

1. Confirm the live schema contains `profiles`, `roles`, `user_roles`, `district_admin_assignments`, `zone_admin_assignments`, `school_memberships`, and `parent_student_links` with the columns expected by migration `0002_hierarchical_provisioning.sql`.
2. Review the migration against the live database before applying it. Do not apply the historical `0001_phase1_foundation.sql` to the current live project.
3. Apply the reviewed provisioning migration if its objects are not already present.
4. Deploy `supabase/functions/admin-create-user` using the Supabase CLI.
5. Configure the Edge Function's standard Supabase environment variables. Never expose `SUPABASE_SERVICE_ROLE_KEY` to frontend builds.
6. Test each actor role against both permitted and forbidden district, zone and school scopes before enabling account creation for real users.

## Intentionally limited

- Student username mapping and student self-service login are not enabled.
- Parent-child linking is not a complete user-facing workflow.
- Phone/password login requires the Supabase phone provider and a suitable SMS configuration.
- Password reset, account suspension/reactivation, account deletion, invitation expiry and audit review need additional UX and tests.
- A successful frontend build does not prove that the live schema, Edge Function, RLS policies or account provisioning are operational.

## Current role hierarchy

District Admin → Zone Admin → School Admin → Teacher / Student. Parent accounts use phone/password authentication and require a separately verified parent-child relationship. Super Admin remains the platform-level authority.

The live Supabase project is the source of truth. Repository SQL is not evidence that a migration has already been applied.
