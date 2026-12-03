-- User rights: being an administrator is no longer a job title. A person has
-- a role (their job) and, separately, rights (what they may configure), so a
-- Vice President can be given the checklists and still be a Vice President.
-- Everything below moves today's administrators across without any of them
-- losing anything they have.

-- CreateEnum
CREATE TYPE "UserRights" AS ENUM ('EMPLOYEE', 'CONFIG_ADMIN', 'ADMIN');

-- AlterTable
ALTER TABLE "User" ADD COLUMN "rights" "UserRights" NOT NULL DEFAULT 'EMPLOYEE';

UPDATE "User" SET "rights" = 'ADMIN' WHERE "role" = 'ADMIN';
UPDATE "User" SET "rights" = 'CONFIG_ADMIN' WHERE "role" = 'CONFIG_ADMIN';

-- An administrator used to see every store by holding the role. Which stores
-- someone sees is now their scopes alone, so each existing administrator is
-- given the whole organization in so many words.
INSERT INTO "UserScope" ("id", "userId", "level")
SELECT 'mig' || md5(random()::text || clock_timestamp()::text || u."id"), u."id", 'ORG'
FROM "User" u
WHERE u."rights" <> 'EMPLOYEE'
  AND NOT EXISTS (
    SELECT 1 FROM "UserScope" s WHERE s."userId" = u."id" AND s."level" = 'ORG'
  );

-- An email rule could name the two administrator roles. Those people are named
-- by address instead: an administrator covered every store, and so does a
-- fixed address, so each keeps getting exactly what they got. Existing
-- addresses keep their order.
UPDATE "EmailRule" r
SET "emails" = ARRAY(
  SELECT t.e
  FROM unnest(
    r."emails" || ARRAY(
      SELECT lower(u."email")
      FROM "User" u
      WHERE u."orgId" = r."orgId"
        AND u."active"
        AND u."role" IN ('ADMIN', 'CONFIG_ADMIN')
        AND u."role" = ANY (r."roles")
      ORDER BY u."email"
    )
  ) WITH ORDINALITY AS t(e, n)
  GROUP BY t.e
  ORDER BY min(t.n)
)
WHERE r."roles" && ARRAY['ADMIN', 'CONFIG_ADMIN']::"Role"[];

UPDATE "EmailRule"
SET "roles" = array_remove(array_remove("roles", 'ADMIN'::"Role"), 'CONFIG_ADMIN'::"Role")
WHERE "roles" && ARRAY['ADMIN', 'CONFIG_ADMIN']::"Role"[];

-- Their job is Team Member until somebody sets it: the one title no email
-- rule or leadership view picks up by default, so nobody starts receiving
-- mail meant for a President they are not. Being an administrator still gives
-- them every leadership view.
UPDATE "User" SET "role" = 'STAFF' WHERE "role" IN ('ADMIN', 'CONFIG_ADMIN');

-- AlterEnum: Postgres cannot drop an enum value, so the type is rebuilt.
ALTER TYPE "Role" RENAME TO "Role_old";
CREATE TYPE "Role" AS ENUM ('PRESIDENT', 'VICE_PRESIDENT', 'DIRECTOR_OF_OPS', 'REGIONAL', 'DISTRICT', 'OPERATOR', 'GM', 'MANAGER', 'STAFF');
ALTER TABLE "User" ALTER COLUMN "role" DROP DEFAULT;
ALTER TABLE "User" ALTER COLUMN "role" TYPE "Role" USING ("role"::text::"Role");
ALTER TABLE "User" ALTER COLUMN "role" SET DEFAULT 'STAFF';
ALTER TABLE "EmailRule" ALTER COLUMN "roles" TYPE "Role"[] USING ("roles"::text[]::"Role"[]);
DROP TYPE "Role_old";
