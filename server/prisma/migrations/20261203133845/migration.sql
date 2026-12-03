-- CreateEnum
CREATE TYPE "TournamentStatus" AS ENUM ('WAITING', 'IN_PROGRESS', 'FINISHED');

-- CreateEnum
CREATE TYPE "PairingMode" AS ENUM ('RANDOM', 'MANUAL');

-- CreateEnum
CREATE TYPE "PlayerRole" AS ENUM ('PLAYER', 'ADMIN');

-- CreateEnum
CREATE TYPE "MatchStatus" AS ENUM ('WAITING_PLAYERS', 'PENDING', 'REPORTED', 'DISPUTED', 'VALIDATED');

-- CreateEnum
CREATE TYPE "ChatSenderRole" AS ENUM ('PLAYER', 'ADMIN', 'SYSTEM');

-- CreateEnum
CREATE TYPE "NotificationLevel" AS ENUM ('INFO', 'WARNING', 'URGENT');

-- CreateTable
CREATE TABLE "tournaments" (
    "id" UUID NOT NULL,
    "code" VARCHAR(16) NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "status" "TournamentStatus" NOT NULL DEFAULT 'WAITING',
    "pairing_mode" "PairingMode" NOT NULL DEFAULT 'RANDOM',
    "max_players" INTEGER NOT NULL DEFAULT 16,
    "winner_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tournaments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "players" (
    "id" UUID NOT NULL,
    "tournament_id" UUID NOT NULL,
    "nickname" VARCHAR(32) NOT NULL,
    "role" "PlayerRole" NOT NULL DEFAULT 'PLAYER',
    "session_token" UUID NOT NULL,
    "is_online" BOOLEAN NOT NULL DEFAULT false,
    "is_eliminated" BOOLEAN NOT NULL DEFAULT false,
    "joined_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "players_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "matches" (
    "id" UUID NOT NULL,
    "tournament_id" UUID NOT NULL,
    "round" INTEGER NOT NULL,
    "position" INTEGER NOT NULL,
    "next_match_id" UUID,
    "next_match_slot" INTEGER,
    "player1_id" UUID,
    "player2_id" UUID,
    "status" "MatchStatus" NOT NULL DEFAULT 'WAITING_PLAYERS',
    "reported_by_id" UUID,
    "reported_winner_id" UUID,
    "score_p1" INTEGER,
    "score_p2" INTEGER,
    "disputed_by_id" UUID,
    "dispute_reason" TEXT,
    "winner_id" UUID,
    "resolved_by_admin" BOOLEAN NOT NULL DEFAULT false,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "matches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "chat_messages" (
    "id" UUID NOT NULL,
    "tournament_id" UUID NOT NULL,
    "sender_id" UUID,
    "sender_name" VARCHAR(32) NOT NULL,
    "sender_role" "ChatSenderRole" NOT NULL,
    "content" VARCHAR(500) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "chat_messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notifications" (
    "id" SERIAL NOT NULL,
    "tournament_id" UUID NOT NULL,
    "sender_id" UUID,
    "level" "NotificationLevel" NOT NULL DEFAULT 'INFO',
    "message" VARCHAR(300) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "tournaments_code_key" ON "tournaments"("code");

-- CreateIndex
CREATE UNIQUE INDEX "players_session_token_key" ON "players"("session_token");

-- CreateIndex
CREATE INDEX "players_tournament_id_idx" ON "players"("tournament_id");

-- CreateIndex
CREATE UNIQUE INDEX "players_tournament_id_nickname_key" ON "players"("tournament_id", "nickname");

-- CreateIndex
CREATE INDEX "matches_tournament_id_round_position_idx" ON "matches"("tournament_id", "round", "position");

-- CreateIndex
CREATE INDEX "chat_messages_tournament_id_created_at_idx" ON "chat_messages"("tournament_id", "created_at");

-- CreateIndex
CREATE INDEX "notifications_tournament_id_id_idx" ON "notifications"("tournament_id", "id");

-- AddForeignKey
ALTER TABLE "players" ADD CONSTRAINT "players_tournament_id_fkey" FOREIGN KEY ("tournament_id") REFERENCES "tournaments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "matches" ADD CONSTRAINT "matches_tournament_id_fkey" FOREIGN KEY ("tournament_id") REFERENCES "tournaments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "matches" ADD CONSTRAINT "matches_next_match_id_fkey" FOREIGN KEY ("next_match_id") REFERENCES "matches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chat_messages" ADD CONSTRAINT "chat_messages_tournament_id_fkey" FOREIGN KEY ("tournament_id") REFERENCES "tournaments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_tournament_id_fkey" FOREIGN KEY ("tournament_id") REFERENCES "tournaments"("id") ON DELETE CASCADE ON UPDATE CASCADE;
