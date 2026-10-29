import type { FastifyRequest } from 'fastify';

/** Returns true when the request may view a session. Replace with SSO/OIDC in Phase 4. */
export type ViewerAuth = (req: FastifyRequest) => Promise<boolean>;
export const allowAllViewers: ViewerAuth = async () => true;

/** Admin (start/stop) auth: open unless ADMIN_TOKEN is set, then a Bearer token is required. */
export function makeAdminAuth(token: string | undefined): ViewerAuth {
  if (!token) return async () => true;
  return async (req) => req.headers.authorization === `Bearer ${token}`;
}
