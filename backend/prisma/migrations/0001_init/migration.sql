-- CreateExtension
CREATE EXTENSION IF NOT EXISTS "vector";

-- CreateEnum
CREATE TYPE "Role" AS ENUM ('ADMIN', 'MANAGER', 'WORKER', 'CLIENT');

-- CreateEnum
CREATE TYPE "Region" AS ENUM ('RF', 'RK');

-- CreateTable
CREATE TABLE "User" (
    "id" SERIAL NOT NULL,
    "email" TEXT,
    "password" TEXT,
    "role" "Role" NOT NULL DEFAULT 'CLIENT',
    "phone" TEXT,
    "loginCode" TEXT,
    "loginCodeExpiresAt" TIMESTAMP(3),
    "loginAttempts" INTEGER NOT NULL DEFAULT 0,
    "telegramId" TEXT,
    "username" TEXT,
    "firstName" TEXT,
    "lastName" TEXT,
    "photoUrl" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Request" (
    "id" SERIAL NOT NULL,
    "fileName" TEXT,
    "origFileName" TEXT,
    "fileUrl" TEXT,
    "comment" TEXT,
    "status" TEXT NOT NULL DEFAULT 'NEW',
    "priority" TEXT NOT NULL DEFAULT 'ORDER',
    "clientId" INTEGER,
    "workerId" INTEGER,
    "authorId" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Request_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RequestItem" (
    "id" SERIAL NOT NULL,
    "requestId" INTEGER NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "rowNumber" INTEGER,
    "invoiceName" TEXT,
    "invoiceOriginalName" TEXT,
    "quantity" DOUBLE PRECISION,
    "weight" DOUBLE PRECISION,
    "seats" INTEGER DEFAULT 0,
    "photos" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "groupId" UUID,
    "isCombined" BOOLEAN NOT NULL DEFAULT false,
    "cheap" BOOLEAN NOT NULL DEFAULT false,
    "productId" INTEGER,
    "article" TEXT,
    "model" TEXT,
    "productName" TEXT,
    "originalName" TEXT,
    "manufacturer" TEXT,
    "trademark" TEXT,
    "tnvedCode" TEXT,
    "additionalCode" TEXT,
    "description31" TEXT,
    "marking" TEXT,
    "netWeightPerPiece" DOUBLE PRECISION,
    "ccNumber" TEXT,
    "ccDateFrom" TIMESTAMP(3),
    "ccDateTo" TIMESTAMP(3),
    "dcNumber" TEXT,
    "dcDateFrom" TIMESTAMP(3),
    "dcDateTo" TIMESTAMP(3),
    "sgrNumber" TEXT,
    "sgrDateFrom" TIMESTAMP(3),
    "sgrDateTo" TIMESTAMP(3),
    "workerId" INTEGER,
    "managerId" INTEGER,
    "status" TEXT NOT NULL DEFAULT 'NEW',
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "comment" TEXT,
    "history" JSONB NOT NULL DEFAULT '[]',

    CONSTRAINT "RequestItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RequestItemHistory" (
    "id" SERIAL NOT NULL,
    "itemId" INTEGER,
    "actor" TEXT NOT NULL,
    "actorName" TEXT,
    "type" TEXT NOT NULL,
    "title" TEXT,
    "content" TEXT NOT NULL,
    "payload" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RequestItemHistory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProductReference" (
    "id" SERIAL NOT NULL,
    "chineseName" TEXT,
    "additionalCode" TEXT,
    "article" TEXT,
    "model" TEXT,
    "tnvedCode" TEXT,
    "name" TEXT,
    "description31" TEXT,
    "marking" TEXT,
    "trademark" TEXT,
    "manufacturer" TEXT,
    "cleanName" TEXT,
    "ccNumber" TEXT,
    "ccDateFrom" TIMESTAMP(3),
    "ccDateTo" TIMESTAMP(3),
    "dcNumber" TEXT,
    "dcDateFrom" TIMESTAMP(3),
    "dcDateTo" TIMESTAMP(3),
    "eacSign" TEXT,
    "weightPerPiece" DOUBLE PRECISION,
    "netWeight" DOUBLE PRECISION,
    "quantity" DOUBLE PRECISION,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "cheap" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "ProductReference_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WhatsappConfig" (
    "id" SERIAL NOT NULL,
    "apiUrl" TEXT NOT NULL,
    "apiMediaUrl" TEXT NOT NULL,
    "idInstance" TEXT NOT NULL,
    "apiTokenInstance" TEXT NOT NULL,
    "userId" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WhatsappConfig_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserSettings" (
    "id" SERIAL NOT NULL,
    "userId" INTEGER NOT NULL,
    "apiKeys" JSONB DEFAULT '{}',
    "gatewayURL" TEXT,
    "modelVision" TEXT DEFAULT 'gemini-2.5-flash',
    "modelNormalization" TEXT DEFAULT 'gpt-5-nano',
    "modelClassification" TEXT DEFAULT 'o3-mini',
    "promptVision" TEXT,
    "promptNormalization" TEXT,
    "promptClassification" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UserSettings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ImportTemplate" (
    "id" SERIAL NOT NULL,
    "signature" TEXT NOT NULL,
    "name" TEXT,
    "mapping" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ImportTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tnved_embeddings" (
    "id" SERIAL NOT NULL,
    "code" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'OFFICIAL',
    "productReferenceId" INTEGER,
    "embedding" vector(1536),

    CONSTRAINT "tnved_embeddings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tnved_raw" (
    "code" TEXT NOT NULL,
    "fullDescription" TEXT NOT NULL,
    "cleanDescription" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "tnved_raw_pkey" PRIMARY KEY ("code")
);

-- CreateTable
CREATE TABLE "belarus_additional_codes" (
    "id" SERIAL NOT NULL,
    "tnvedCode" TEXT NOT NULL,
    "additionalCode" TEXT NOT NULL,
    "fullCode" TEXT,
    "description" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "belarus_additional_codes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_caches" (
    "id" SERIAL NOT NULL,
    "imageHash" TEXT,
    "visualDescription" TEXT,
    "metadata" JSONB,
    "embedding" vector(1536),
    "sourceItemId" INTEGER,
    "productId" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_caches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CalculationProfile" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "useExtraGoods" BOOLEAN NOT NULL DEFAULT true,
    "region" "Region" NOT NULL,
    "itsDictionaryId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CalculationProfile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WeightReductionRule" (
    "id" TEXT NOT NULL,
    "profileId" TEXT NOT NULL,
    "priority" INTEGER NOT NULL DEFAULT 0,
    "minThreshold" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "maxThreshold" DECIMAL(65,30),
    "reductionPercent" DOUBLE PRECISION NOT NULL,

    CONSTRAINT "WeightReductionRule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ItsDictionary" (
    "id" TEXT NOT NULL,
    "brokerName" TEXT NOT NULL,
    "region" "Region" NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ItsDictionary_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ItsItem" (
    "id" TEXT NOT NULL,
    "dictionaryId" TEXT NOT NULL,
    "hscode" TEXT NOT NULL,
    "pricePerKg" DOUBLE PRECISION NOT NULL,

    CONSTRAINT "ItsItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TaxRate" (
    "id" TEXT NOT NULL,
    "region" "Region" NOT NULL,
    "hscode" TEXT,
    "dutyRate" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "vatRate" DOUBLE PRECISION NOT NULL,
    "fixedFee" DECIMAL(65,30) NOT NULL DEFAULT 0,

    CONSTRAINT "TaxRate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CalculationHeader" (
    "id" TEXT NOT NULL,
    "requestId" INTEGER NOT NULL,
    "profileId" TEXT NOT NULL,
    "exchangeRate" DOUBLE PRECISION NOT NULL DEFAULT 1.0,
    "totalWeight" DECIMAL(65,30),
    "totalDuty" DECIMAL(65,30),
    "totalVat" DECIMAL(65,30),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CalculationHeader_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CalculationItem" (
    "id" TEXT NOT NULL,
    "calculationHeaderId" TEXT NOT NULL,
    "requestItemId" INTEGER NOT NULL,
    "appliedItsPrice" DECIMAL(65,30) NOT NULL,
    "appliedDutyRate" DOUBLE PRECISION NOT NULL,
    "appliedVatRate" DOUBLE PRECISION NOT NULL,
    "calculatedWeight" DECIMAL(65,30) NOT NULL,
    "dutyAmount" DECIMAL(65,30) NOT NULL,
    "vatAmount" DECIMAL(65,30) NOT NULL,
    "paymentPerKg" DECIMAL(65,30) NOT NULL,
    "isManuallyEdited" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "CalculationItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Certificate" (
    "id" TEXT NOT NULL,
    "fsaId" INTEGER,
    "number" TEXT NOT NULL,
    "issueDate" TIMESTAMP(3) NOT NULL,
    "endDate" TIMESTAMP(3) NOT NULL,
    "statusId" INTEGER,
    "statusName" TEXT,
    "technicalReglaments" TEXT,
    "applicantName" TEXT NOT NULL,
    "manufacterName" TEXT NOT NULL,
    "validateType" TEXT NOT NULL,
    "rawProductData" TEXT,
    "pdfPath" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Certificate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CertificateProduct" (
    "id" TEXT NOT NULL,
    "certificateId" TEXT NOT NULL,
    "productName" TEXT NOT NULL,
    "tnvedCodes" TEXT[],
    "brands" TEXT[],
    "models" TEXT[],
    "articles" TEXT[],
    "markings" TEXT[],
    "originalString" TEXT,

    CONSTRAINT "CertificateProduct_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RiskProfile" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "tnvedPrefixes" TEXT[],
    "keywords" TEXT[],
    "semanticDescription" TEXT,
    "embedding" vector(1536),
    "severity" INTEGER NOT NULL DEFAULT 100,
    "action" TEXT NOT NULL DEFAULT 'BLOCK',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RiskProfile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "_RequestCollaborators" (
    "A" INTEGER NOT NULL,
    "B" INTEGER NOT NULL
);

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE UNIQUE INDEX "User_phone_key" ON "User"("phone");

-- CreateIndex
CREATE UNIQUE INDEX "User_telegramId_key" ON "User"("telegramId");

-- CreateIndex
CREATE INDEX "ProductReference_chineseName_idx" ON "ProductReference"("chineseName");

-- CreateIndex
CREATE INDEX "ProductReference_tnvedCode_idx" ON "ProductReference"("tnvedCode");

-- CreateIndex
CREATE INDEX "ProductReference_article_idx" ON "ProductReference"("article");

-- CreateIndex
CREATE UNIQUE INDEX "WhatsappConfig_userId_key" ON "WhatsappConfig"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "UserSettings_userId_key" ON "UserSettings"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "ImportTemplate_signature_key" ON "ImportTemplate"("signature");

-- CreateIndex
CREATE UNIQUE INDEX "tnved_raw_code_key" ON "tnved_raw"("code");

-- CreateIndex
CREATE INDEX "belarus_additional_codes_tnvedCode_idx" ON "belarus_additional_codes"("tnvedCode");

-- CreateIndex
CREATE UNIQUE INDEX "belarus_additional_codes_tnvedCode_additionalCode_key" ON "belarus_additional_codes"("tnvedCode", "additionalCode");

-- CreateIndex
CREATE UNIQUE INDEX "ai_caches_imageHash_key" ON "ai_caches"("imageHash");

-- CreateIndex
CREATE INDEX "ai_caches_imageHash_idx" ON "ai_caches"("imageHash");

-- CreateIndex
CREATE INDEX "WeightReductionRule_profileId_priority_idx" ON "WeightReductionRule"("profileId", "priority");

-- CreateIndex
CREATE INDEX "ItsItem_dictionaryId_hscode_idx" ON "ItsItem"("dictionaryId", "hscode");

-- CreateIndex
CREATE UNIQUE INDEX "Certificate_fsaId_key" ON "Certificate"("fsaId");

-- CreateIndex
CREATE UNIQUE INDEX "Certificate_number_key" ON "Certificate"("number");

-- CreateIndex
CREATE UNIQUE INDEX "_RequestCollaborators_AB_unique" ON "_RequestCollaborators"("A", "B");

-- CreateIndex
CREATE INDEX "_RequestCollaborators_B_index" ON "_RequestCollaborators"("B");

-- AddForeignKey
ALTER TABLE "Request" ADD CONSTRAINT "Request_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Request" ADD CONSTRAINT "Request_workerId_fkey" FOREIGN KEY ("workerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Request" ADD CONSTRAINT "Request_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RequestItem" ADD CONSTRAINT "RequestItem_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "Request"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RequestItem" ADD CONSTRAINT "RequestItem_productId_fkey" FOREIGN KEY ("productId") REFERENCES "ProductReference"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RequestItem" ADD CONSTRAINT "RequestItem_workerId_fkey" FOREIGN KEY ("workerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RequestItem" ADD CONSTRAINT "RequestItem_managerId_fkey" FOREIGN KEY ("managerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RequestItemHistory" ADD CONSTRAINT "RequestItemHistory_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "RequestItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsappConfig" ADD CONSTRAINT "WhatsappConfig_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserSettings" ADD CONSTRAINT "UserSettings_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tnved_embeddings" ADD CONSTRAINT "tnved_embeddings_productReferenceId_fkey" FOREIGN KEY ("productReferenceId") REFERENCES "ProductReference"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_caches" ADD CONSTRAINT "ai_caches_productId_fkey" FOREIGN KEY ("productId") REFERENCES "ProductReference"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CalculationProfile" ADD CONSTRAINT "CalculationProfile_itsDictionaryId_fkey" FOREIGN KEY ("itsDictionaryId") REFERENCES "ItsDictionary"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WeightReductionRule" ADD CONSTRAINT "WeightReductionRule_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "CalculationProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ItsItem" ADD CONSTRAINT "ItsItem_dictionaryId_fkey" FOREIGN KEY ("dictionaryId") REFERENCES "ItsDictionary"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CalculationHeader" ADD CONSTRAINT "CalculationHeader_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "CalculationProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CalculationItem" ADD CONSTRAINT "CalculationItem_calculationHeaderId_fkey" FOREIGN KEY ("calculationHeaderId") REFERENCES "CalculationHeader"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CertificateProduct" ADD CONSTRAINT "CertificateProduct_certificateId_fkey" FOREIGN KEY ("certificateId") REFERENCES "Certificate"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_RequestCollaborators" ADD CONSTRAINT "_RequestCollaborators_A_fkey" FOREIGN KEY ("A") REFERENCES "Request"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_RequestCollaborators" ADD CONSTRAINT "_RequestCollaborators_B_fkey" FOREIGN KEY ("B") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

