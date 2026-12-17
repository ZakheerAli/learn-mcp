import { cimd } from "@better-auth/cimd";
import { mcp } from "@better-auth/mcp";
import { betterAuth } from "better-auth";
import { jwt, organization } from "better-auth/plugins";
import { ensurePersonalCompany, resolveTenant } from "./tenant";

import { fetchClientMetadataResource } from "./client-metadata";
import { hashPassword, verifyPassword } from "./password";

export function authOptions(database: D1Database, baseURL: string, secret: string) {
  const resource = new URL("/mcp", baseURL).href;
  return {
    database,
    baseURL,
    secret,
    emailAndPassword: { enabled: true, password: { hash: hashPassword, verify: verifyPassword } },
    rateLimit: { storage: "database" },
    plugins: [
      jwt(),
      organization({ allowUserToCreateOrganization: false, requireEmailVerificationOnInvitation: true }),
      mcp({
        resource,
        loginPage: "/login",
        consentPage: "/consent",
        allowDynamicClientRegistration: true,
        allowUnauthenticatedClientRegistration: true,
        clientRegistrationDefaultScopes: ["openid", "profile", "email", "offline_access"],
        customAccessTokenClaims: ({ referenceId }) =>
          referenceId ? { stockroom_company_id: referenceId } : {},
        postLogin: {
          page: "/company",
          shouldRedirect: async ({ user, session, isContinuation }) => {
            await ensurePersonalCompany(database, user.id);
            return !isContinuation || typeof session.activeOrganizationId !== "string" ||
              !await resolveTenant(database, user.id, session.activeOrganizationId);
          },
          consentReferenceId: async ({ user, session }) => {
            const id = session.activeOrganizationId;
            return typeof id === "string" && await resolveTenant(database, user.id, id) ? id : undefined;
          },
        },
      }),
      cimd({ metadataProfile: "mcp-2026-07-28", fetchClientMetadataResource }),
    ],
  } satisfies Parameters<typeof betterAuth>[0];
}

export function createAuth(database: D1Database, baseURL: string, secret: string) {
  return betterAuth(authOptions(database, baseURL, secret));
}
