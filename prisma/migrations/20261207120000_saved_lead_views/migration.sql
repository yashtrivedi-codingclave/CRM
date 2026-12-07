CREATE TABLE "SavedLeadView" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "filters" JSONB NOT NULL,
    CONSTRAINT "SavedLeadView_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "SavedLeadView_userId_name_key" ON "SavedLeadView"("userId", "name");
ALTER TABLE "SavedLeadView" ADD CONSTRAINT "SavedLeadView_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
