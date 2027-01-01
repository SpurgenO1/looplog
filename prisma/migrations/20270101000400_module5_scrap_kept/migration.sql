-- LOOPLOG module 5: a new kind of movement, for scrap that the job worker keeps.
-- PostgreSQL can use a new value only after it is saved, so it has a migration of its own.

ALTER TYPE "MovementKind" ADD VALUE 'SCRAP_KEPT';
