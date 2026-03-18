-- AlterTable
ALTER TABLE "ConnectedService" ADD COLUMN     "integrationId" TEXT;

-- CreateTable
CREATE TABLE "IntegrationDefinition" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "displayName" TEXT NOT NULL,
    "specUrl" TEXT NOT NULL,
    "baseUrl" TEXT NOT NULL,
    "authUrl" TEXT NOT NULL,
    "tokenUrl" TEXT NOT NULL,
    "scopes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "defaultHeaders" JSONB NOT NULL DEFAULT '{}',
    "authHeaderStyle" TEXT NOT NULL DEFAULT 'bearer',
    "clientIdEnc" TEXT NOT NULL DEFAULT '',
    "clientIdIv" TEXT NOT NULL DEFAULT '',
    "clientSecretEnc" TEXT NOT NULL DEFAULT '',
    "clientSecretIv" TEXT NOT NULL DEFAULT '',
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "IntegrationDefinition_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "IntegrationDefinition_slug_key" ON "IntegrationDefinition"("slug");

-- AddForeignKey
ALTER TABLE "ConnectedService" ADD CONSTRAINT "ConnectedService_integrationId_fkey" FOREIGN KEY ("integrationId") REFERENCES "IntegrationDefinition"("id") ON DELETE SET NULL ON UPDATE CASCADE;
