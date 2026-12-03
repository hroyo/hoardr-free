import type { Principal } from "@hoardr/contracts";
import type { AuthResolutionInput, AuthPort } from "../interfaces.js";
import type { IdentityService } from "../../domains/identity/service.js";

export type SenderResolution = {
  principal: Principal;
  credentialKind: "session" | "apiKey" | "bearer" | "webhook" | "internal";
};

export class ServiceAuthPort implements AuthPort {
  constructor(
    private readonly identity: IdentityService,
    private readonly internalWorkerToken?: string,
    private readonly verifyBearerToken?: (token: string) => Promise<Record<string, unknown> | undefined>
  ) {}

  async resolvePrincipal(input: AuthResolutionInput): Promise<Principal> {
    const resolution = await this.resolveSender(input);
    if (!resolution) throw new Error("Authentication failed.");
    return resolution.principal;
  }

  requireScope(principal: Principal, scope: string): void {
    if (!principal.scopes.includes(scope) && !principal.scopes.includes("system:*") && !principal.scopes.includes("*")) {
      throw new Error(`Missing required scope: ${scope}`);
    }
  }

  async resolveSender(input: AuthResolutionInput): Promise<SenderResolution | undefined> {
    if (input.internalWorkerToken) {
      if (!this.internalWorkerToken || input.internalWorkerToken !== this.internalWorkerToken) return undefined;
      return {
        credentialKind: "internal",
        principal: {
          actorId: "system:worker",
          actorType: "system",
          scopes: ["*"],
          trustTier: 100
        }
      };
    }
    if (input.apiKey) {
      const principal = await this.identity.resolveApiKeyPrincipal(input.apiKey);
      return principal ? { principal, credentialKind: "apiKey" } : undefined;
    }
    if (input.authorizationHeader) {
      const token = /^Bearer\s+(.+)$/i.exec(input.authorizationHeader)?.[1];
      if (!token) return undefined;
      if (!this.verifyBearerToken) return undefined;
      const claims = await this.verifyBearerToken(token);
      if (!claims) return undefined;
      const principal = await this.identity.resolveOAuthClaimsPrincipal(claims);
      return principal ? { principal, credentialKind: "bearer" } : undefined;
    }
    if (input.sessionToken) {
      const principal = await this.identity.resolveSessionPrincipal(input.sessionToken);
      return principal ? { principal, credentialKind: "session" } : undefined;
    }
    return undefined;
  }
}
