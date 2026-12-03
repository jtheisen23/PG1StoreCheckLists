-- AlterEnum
-- Config Admin: everything in Admin except Email. Placed beside ADMIN so the
-- enum reads in seniority order; nothing depends on that order.
ALTER TYPE "Role" ADD VALUE 'CONFIG_ADMIN' AFTER 'ADMIN';
