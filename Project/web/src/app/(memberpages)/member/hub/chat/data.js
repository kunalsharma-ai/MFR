"use client";
// Team chat data (Dec 2026): the member's conversation with the MFR team (GET/POST /api/v1/chat, answered from MADP).
// The conversation refreshes every 15 s while the page is visible (30 s elsewhere for the menu badge).
import React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMember } from "@/Context";
import { api } from "@/util";

const ok = (r) => r && r.status !== "error";
const toMsg = (m) => ({ ...m, at: m.at ? new Date(m.at) : null, readAt: m.readAt ? new Date(m.readAt) : null });

export function useChat({ live = true } = {}) {
  const member = useMember();
  const qc = useQueryClient();
  const key = ["hub", "chat", member?._id];
  return useQuery({
    queryKey: key,
    enabled: Boolean(member?._id),
    queryFn: async () => {
      const r = await api.get("/api/v1/chat");
      if (!ok(r) || !r.data) throw new Error(r?.message || "chat");
      const items = (r.data.items || []).map(toMsg);
      // keep the earlier messages the member already loaded with "Show earlier messages"
      const prev = qc.getQueryData(key);
      const first = items[0];
      const older = first && prev?.items ? prev.items.filter((m) => m.at && first.at && m.at < first.at && !items.some((x) => x.id === m.id)) : [];
      return { thread: r.data.thread, items: [...older, ...items], more: older.length ? prev.more : Boolean(r.data.more), maxLength: r.data.maxLength || 2000 };
    },
    refetchInterval: live ? 15_000 : false,
    refetchIntervalInBackground: false,
    staleTime: 5_000,
  });
}

/** Team replies the member has not read (menu badge). */
export function useChatUnread() {
  const member = useMember();
  return useQuery({
    queryKey: ["hub", "chat-unread", member?._id],
    enabled: Boolean(member?._id),
    queryFn: async () => {
      const r = await api.get("/api/v1/chat/unread");
      if (!ok(r)) throw new Error("unread");
      return Number(r.data?.n) || 0;
    },
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
    staleTime: 15_000,
  });
}

const newId = () => `w${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

/** Send with an optimistic bubble; a failed one stays with "try again" (same clientId, so it lands once). */
export function useChatSend() {
  const member = useMember();
  const qc = useQueryClient();
  const key = ["hub", "chat", member?._id];
  const [pending, setPending] = React.useState([]);
  const send = React.useCallback(async (text, { topic, clientId } = {}) => {
    const cid = clientId || newId();
    setPending((p) => [...p.filter((x) => x.clientId !== cid), { id: cid, clientId: cid, from: "member", text, at: new Date(), state: "sending", topic }]);
    const r = await api.post("/api/v1/chat/messages", { text, topic, clientId: cid }).catch(() => null);
    if (!ok(r) || !r.data?.message) {
      setPending((p) => p.map((x) => (x.clientId === cid ? { ...x, state: "failed", error: r?.message } : x)));
      return false;
    }
    qc.setQueryData(key, (d) => {
      const base = d || { thread: null, items: [], more: false, maxLength: 2000 };
      if (base.items.some((m) => m.id === r.data.message.id)) return { ...base, thread: r.data.thread };
      return { ...base, thread: r.data.thread, items: [...base.items, toMsg(r.data.message)] };
    });
    setPending((p) => p.filter((x) => x.clientId !== cid));
    return true;
  }, [qc, member?._id]); // eslint-disable-line react-hooks/exhaustive-deps
  return { send, pending };
}

export async function markChatRead(qc, memberId) {
  const r = await api.post("/api/v1/chat/read", {}).catch(() => null);
  if (ok(r)) {
    qc.setQueryData(["hub", "chat-unread", memberId], 0);
    qc.setQueryData(["hub", "chat", memberId], (d) => (d ? { ...d, thread: r.data?.thread || d.thread } : d));
  }
}

/** Earlier messages, before the oldest one shown. */
export async function loadOlder(qc, memberId) {
  const key = ["hub", "chat", memberId];
  const d = qc.getQueryData(key);
  const first = d?.items?.[0];
  if (!first) return;
  const r = await api.get(`/api/v1/chat?before=${encodeURIComponent(first.id)}`).catch(() => null);
  if (!ok(r)) return;
  qc.setQueryData(key, (x) => ({ ...x, items: [...(r.data.items || []).map(toMsg), ...x.items], more: Boolean(r.data.more) }));
}
