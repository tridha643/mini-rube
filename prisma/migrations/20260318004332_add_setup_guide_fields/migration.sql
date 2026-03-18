-- AlterTable
ALTER TABLE "ConnectedService" ADD COLUMN     "refreshTokenEnc" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "refreshTokenIv" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "tokenExpiresAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "IntegrationDefinition" ADD COLUMN     "authType" TEXT NOT NULL DEFAULT 'oauth2',
ADD COLUMN     "setupManifest" JSONB NOT NULL DEFAULT '{}',
ADD COLUMN     "setupMethod" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "setupPortalLabel" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "setupPortalUrl" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "setupSteps" JSONB NOT NULL DEFAULT '[]';

-- AlterTable
ALTER TABLE "ServiceTool" ADD COLUMN     "mapper" JSONB NOT NULL DEFAULT '[]',
ADD COLUMN     "metadata" JSONB NOT NULL DEFAULT '{}';
