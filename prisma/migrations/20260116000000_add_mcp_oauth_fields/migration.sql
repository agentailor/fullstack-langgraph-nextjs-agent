-- MCP OAuth columns. They were added to schema.prisma (#7) without a migration file.
-- IF NOT EXISTS: a database where `prisma migrate dev` already generated its own migration for
-- these columns applies this one as a no-op.
ALTER TABLE "MCPServer" ADD COLUMN IF NOT EXISTS "authTokens" JSONB,
ADD COLUMN IF NOT EXISTS "clientInfo" JSONB,
ADD COLUMN IF NOT EXISTS "codeVerifier" TEXT,
ADD COLUMN IF NOT EXISTS "oauthStatus" TEXT DEFAULT 'UNKNOWN',
ADD COLUMN IF NOT EXISTS "requiresAuth" BOOLEAN DEFAULT false;
