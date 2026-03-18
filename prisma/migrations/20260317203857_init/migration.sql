-- CreateTable
CREATE TABLE "ConnectedService" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "service" TEXT NOT NULL,
    "specUrl" TEXT NOT NULL,
    "baseUrl" TEXT NOT NULL,
    "apiKeyEncrypted" TEXT NOT NULL,
    "apiKeyIv" TEXT NOT NULL,
    "toolCount" INTEGER NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "indexingStatus" TEXT NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ConnectedService_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ServiceTool" (
    "id" TEXT NOT NULL,
    "serviceId" TEXT NOT NULL,
    "toolId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "method" TEXT NOT NULL,
    "pathTemplate" TEXT NOT NULL,
    "inputSchema" JSONB NOT NULL,
    "cluster" TEXT NOT NULL,

    CONSTRAINT "ServiceTool_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NiaCluster" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "clusterName" TEXT NOT NULL,
    "niaSourceId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "NiaCluster_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ToolExecutionLog" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "toolId" TEXT NOT NULL,
    "service" TEXT NOT NULL,
    "statusCode" INTEGER NOT NULL,
    "responseMs" INTEGER NOT NULL,
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ToolExecutionLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ConnectedService_userId_service_key" ON "ConnectedService"("userId", "service");

-- CreateIndex
CREATE INDEX "ServiceTool_cluster_idx" ON "ServiceTool"("cluster");

-- CreateIndex
CREATE UNIQUE INDEX "ServiceTool_serviceId_name_key" ON "ServiceTool"("serviceId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "NiaCluster_userId_clusterName_key" ON "NiaCluster"("userId", "clusterName");

-- CreateIndex
CREATE INDEX "ToolExecutionLog_userId_createdAt_idx" ON "ToolExecutionLog"("userId", "createdAt");

-- AddForeignKey
ALTER TABLE "ServiceTool" ADD CONSTRAINT "ServiceTool_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "ConnectedService"("id") ON DELETE CASCADE ON UPDATE CASCADE;
