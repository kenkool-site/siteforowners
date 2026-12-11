import { NextRequest } from "next/server";
import { chatDependencies } from "./chat-deps";
import { handleChatPost } from "./handle-chat";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export function POST(request: NextRequest) {
  return handleChatPost(request, chatDependencies);
}
