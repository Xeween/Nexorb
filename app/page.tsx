
"use client";

import {
  useCallback, useEffect, useMemo, useRef, useState,
} from "react";
import { useRouter } from "next/navigation";
import {
  Search, Send, Plus, Paperclip, Smile, Image as ImageIcon,
  Bell, Settings, LogOut, Users, MessageCircle, Shield, Crown,
  X, Check, UserPlus, MoreVertical, File, Menu, Film,
  Pencil, Trash2, Loader2, ChevronUp, Palette, Sparkles,
  UserMinus, ShieldCheck, RefreshCw, Hash, Mic, Square,
} from "lucide-react";
import { supabase } from "@/lib/supabase/client";
import VoiceMessagePlayer from "@/components/VoiceMessagePlayer";

type Profile = {
  id: string;
  username: string;
  display_name: string;
  avatar_url: string | null;
  bio: string | null;
  is_admin: boolean;
  is_premium: boolean;
  name_color: string | null;
  profile_color: string | null;
  banner_url: string | null;
  theme_settings?: Record<string, any> | null;
};

type Message = {
  id: string;
  conversation_id: string;
  sender_id: string;
  content: string;
  message_type: string;
  created_at: string;
  edited_at?: string | null;
  deleted_at?: string | null;
  sender?: Profile;
};

type Conversation = {
  id: string;
  type: string;
  title: string | null;
  created_at: string;
  created_by?: string;
  members: Profile[];
  lastMessage?: Message | null;
};

type Notice = {
  id: string;
  type: string;
  title: string;
  body: string | null;
  is_read: boolean;
  created_at: string;
  data?: Record<string, any>;
};

const EMOJIS = [
  "😀","😂","😍","🥰","😎","😭","🔥","❤️","👍","👎",
  "💀","🤝","🎉","🚀","💜","✨","😈","🤔","🙏","🤣",
  "🥹","😴","🤯","💯","👏","🙌","💎","🌙","⭐","🫶",
];

const COLORS = [
  "#a78bfa","#8b5cf6","#c084fc","#e879f9","#f472b6",
  "#fb7185","#f97316","#facc15","#4ade80","#2dd4bf",
  "#38bdf8","#60a5fa","#818cf8","#ffffff","#ff3366",
  "#00e5ff","#00ff99","#ff9900",
];

const BUCKET = "chat-files";
const PAGE_SIZE = 50;
const RECORDING_BARS = 18;

const formatRecordingTime = (seconds: number) => {
  const total = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${secs.toString().padStart(2, "0")}`;
};

const pickAudioMime = () => {
  if (typeof MediaRecorder === "undefined") {
    return { mime: "audio/webm", ext: "webm" };
  }
  const candidates = [
    { mime: "audio/webm;codecs=opus", ext: "webm" },
    { mime: "audio/webm", ext: "webm" },
    { mime: "audio/mp4", ext: "m4a" },
    { mime: "audio/ogg;codecs=opus", ext: "ogg" },
  ];
  for (const candidate of candidates) {
    if (MediaRecorder.isTypeSupported(candidate.mime)) {
      return candidate;
    }
  }
  return { mime: "", ext: "webm" };
};

const sanitizeSearch = (value: string) =>
  value.trim().replace(/[,()*%\\]/g, "");

const isSafeMediaUrl = (url: string) =>
  /^https?:\/\//i.test(url) || url.startsWith("blob:") || url.startsWith("data:");

const safeCssUrl = (url?: string | null) => {
  if (!url || !isSafeMediaUrl(url)) return undefined;
  return `url("${url.replace(/"/g, "%22")}")`;
};

const showPremiumBadge = (profile?: Profile | null) =>
  Boolean(profile?.is_premium && profile?.theme_settings?.showBadge !== false);

const formatLastMessage = (msg?: Message | null) => {
  if (!msg) return "Suhbatni boshlang";
  if (msg.deleted_at) return "Xabar o‘chirildi";
  switch (msg.message_type) {
    case "audio":
      return "Ovozli xabar";
    case "image":
      return "Rasm";
    case "video":
      return "Video";
    case "gif":
      return "GIF";
    case "file": {
      try {
        const parsed = JSON.parse(msg.content);
        return parsed?.name || "Fayl";
      } catch {
        return "Fayl";
      }
    }
    default:
      return msg.content || "Suhbatni boshlang";
  }
};

type ConfirmDialogState = {
  title: string;
  message: string;
  confirmLabel?: string;
  onConfirm: () => Promise<void> | void;
};

export default function HomePage() {
  const router = useRouter();

  const [userId, setUserId] = useState("");
  const [me, setMe] = useState<Profile | null>(null);
  const [chats, setChats] = useState<Conversation[]>([]);
  const [activeChat, setActiveChat] = useState<Conversation | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [text, setText] = useState("");
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [search, setSearch] = useState("");
  const [users, setUsers] = useState<Profile[]>([]);
  const [friends, setFriends] = useState<Profile[]>([]);
  const [notices, setNotices] = useState<Notice[]>([]);
  const [requests, setRequests] = useState<any[]>([]);
  const [tab, setTab] = useState<"chats" | "users" | "friends">("chats");

  const [showProfile, setShowProfile] = useState(false);
  const [viewProfile, setViewProfile] = useState<Profile | null>(null);
  const [showNotices, setShowNotices] = useState(false);
  const [showEmoji, setShowEmoji] = useState(false);
  const [showMenu, setShowMenu] = useState(false);
  const [showGroup, setShowGroup] = useState(false);
  const [showGroupManage, setShowGroupManage] = useState(false);
  const [showAdmin, setShowAdmin] = useState(false);
  const [showPremium, setShowPremium] = useState(false);

  const [groupTitle, setGroupTitle] = useState("");
  const [groupSearch, setGroupSearch] = useState("");
  const [groupCandidates, setGroupCandidates] = useState<Profile[]>([]);
  const [selectedMembers, setSelectedMembers] = useState<string[]>([]);
  const [groupMembers, setGroupMembers] = useState<Profile[]>([]);
  const [groupRoles, setGroupRoles] = useState<Record<string, string>>({});

  const [adminSearch, setAdminSearch] = useState("");
  const [adminUsers, setAdminUsers] = useState<Profile[]>([]);
  const [adminLoading, setAdminLoading] = useState(false);

  const [profileName, setProfileName] = useState("");
  const [profileBio, setProfileBio] = useState("");
  const [profileColor, setProfileColor] = useState("#a78bfa");
  const [profileBackground, setProfileBackground] = useState("#171324");
  const [themeSettings, setThemeSettings] = useState<Record<string, any>>({});
  const [uploadingKind, setUploadingKind] = useState("");

  const [mobileSidebar, setMobileSidebar] = useState(false);
  const [error, setError] = useState("");
  const [noticeToast, setNoticeToast] = useState("");
  const [confirmState, setConfirmState] = useState<ConfirmDialogState | null>(null);
  const [lightbox, setLightbox] = useState("");
  const [hasMore, setHasMore] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [attachmentUrls, setAttachmentUrls] = useState<Record<string, string>>({});
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [liveLevels, setLiveLevels] = useState<number[]>(() =>
    Array(RECORDING_BARS).fill(18)
  );
  const [recordedVoice, setRecordedVoice] = useState<{
    blob: Blob;
    url: string;
    duration: number;
    mime: string;
    ext: string;
  } | null>(null);

  const bottomRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const avatarRef = useRef<HTMLInputElement>(null);
  const bannerRef = useRef<HTMLInputElement>(null);
  const messageAreaRef = useRef<HTMLDivElement>(null);
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const groupSearchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const adminSearchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeChatIdRef = useRef("");
  const skipAutoScrollRef = useRef(false);
  const attachmentUrlsRef = useRef<Record<string, string>>({});
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordingStreamRef = useRef<MediaStream | null>(null);
  const recordingChunksRef = useRef<Blob[]>([]);
  const recordingTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const recordingStartRef = useRef(0);
  const recordingActionRef = useRef<"preview" | "send" | "cancel">("preview");
  const audioContextRef = useRef<AudioContext | null>(null);
  const levelRafRef = useRef<number | null>(null);
  const recordedVoiceRef = useRef<typeof recordedVoice>(null);

  const notifyError = useCallback((e: any) => {
    console.error("NEXORA ERROR:", e);

    const message =
      e?.message ||
      e?.error_description ||
      e?.details ||
      "Noma'lum xatolik yuz berdi.";

    setError(String(message));
  }, []);

  const syncMyProfile = useCallback((updatedProfile: Profile) => {
    setMe(updatedProfile);
    setProfileName(updatedProfile.display_name || "");
    setProfileBio(updatedProfile.bio || "");
    setProfileColor(updatedProfile.name_color || "#a78bfa");
    setProfileBackground(updatedProfile.profile_color || "#171324");
    setThemeSettings(updatedProfile.theme_settings || {});
    setChats(current =>
      current.map(chat => ({
        ...chat,
        members: chat.members.map(m =>
          m.id === updatedProfile.id ? updatedProfile : m
        ),
      }))
    );
    setActiveChat(current =>
      current
        ? {
            ...current,
            members: current.members.map(m =>
              m.id === updatedProfile.id ? updatedProfile : m
            ),
          }
        : null
    );
    setMessages(current =>
      current.map(m =>
        m.sender_id === updatedProfile.id
          ? { ...m, sender: updatedProfile }
          : m
      )
    );
  }, []);

  useEffect(() => {
    if (!error) return;
    const t = setTimeout(() => setError(""), 6000);
    return () => clearTimeout(t);
  }, [error]);

  useEffect(() => {
    if (!noticeToast) return;
    const t = setTimeout(() => setNoticeToast(""), 3500);
    return () => clearTimeout(t);
  }, [noticeToast]);

  useEffect(() => {
    return () => {
      if (searchTimer.current) clearTimeout(searchTimer.current);
      if (groupSearchTimer.current) clearTimeout(groupSearchTimer.current);
      if (adminSearchTimer.current) clearTimeout(adminSearchTimer.current);
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (lightbox) setLightbox("");
      else if (confirmState) setConfirmState(null);
      else if (showGroupManage) setShowGroupManage(false);
      else if (showGroup) setShowGroup(false);
      else if (showAdmin) setShowAdmin(false);
      else if (showPremium) setShowPremium(false);
      else if (showProfile) setShowProfile(false);
      else if (viewProfile) setViewProfile(null);
      else if (showNotices) setShowNotices(false);
      else if (showMenu) setShowMenu(false);
      else if (showEmoji) setShowEmoji(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    lightbox,
    confirmState,
    showGroupManage,
    showGroup,
    showAdmin,
    showPremium,
    showProfile,
    viewProfile,
    showNotices,
    showMenu,
    showEmoji,
  ]);

  const loadProfile = useCallback(async (id: string) => {
    const { data, error } = await supabase
      .from("profiles")
      .select("*")
      .eq("id", id)
      .single();

    if (error) throw error;

    const profile = data as Profile;

    setMe(profile);
    setProfileName(profile.display_name || "");
    setProfileBio(profile.bio || "");
    setProfileColor(profile.name_color || "#a78bfa");
    setProfileBackground(profile.profile_color || "#171324");
    setThemeSettings(profile.theme_settings || {});

    return profile;
  }, []);

  const loadChats = useCallback(async (id: string) => {
    const { data: memberships, error: memberError } = await supabase
      .from("conversation_members")
      .select("conversation_id")
      .eq("user_id", id);

    if (memberError) throw memberError;

    const ids = (memberships || []).map((x: any) => x.conversation_id);

    if (!ids.length) {
      setChats([]);
      setActiveChat(null);
      return;
    }

    const { data: convs, error: convError } = await supabase
      .from("conversations")
      .select("*")
      .in("id", ids)
      .order("created_at", { ascending: false });

    if (convError) throw convError;

    const conversationIds = (convs || []).map((c: any) => c.id);

    const [membersResult, messagesResult] = await Promise.all([
      supabase
        .from("conversation_members")
        .select("conversation_id,user_id")
        .in("conversation_id", conversationIds),

      supabase
        .from("messages")
        .select("*")
        .in("conversation_id", conversationIds)
        .is("deleted_at", null)
        .order("created_at", { ascending: false }),
    ]);

    if (membersResult.error) throw membersResult.error;
    if (messagesResult.error) throw messagesResult.error;

    const allUserIds = [
      ...new Set((membersResult.data || []).map((m: any) => m.user_id)),
    ];

    const { data: people, error: peopleError } = allUserIds.length
      ? await supabase
          .from("profiles")
          .select("*")
          .in("id", allUserIds)
      : { data: [], error: null };

    if (peopleError) throw peopleError;

    const profileMap = new Map(
      (people || []).map((p: any) => [p.id, p as Profile])
    );

    const latestMap = new Map<string, Message>();

    for (const msg of messagesResult.data || []) {
      if (!latestMap.has(msg.conversation_id)) {
        latestMap.set(msg.conversation_id, msg as Message);
      }
    }

    const memberMap = new Map<string, Profile[]>();

    for (const member of membersResult.data || []) {
      const profile = profileMap.get(member.user_id);

      if (!profile) continue;

      const arr = memberMap.get(member.conversation_id) || [];
      arr.push(profile);
      memberMap.set(member.conversation_id, arr);
    }

    const result = ((convs || []).map((conv: any) => ({
      ...conv,
      members: memberMap.get(conv.id) || [],
      lastMessage: latestMap.get(conv.id) || null,
    })) as Conversation[]).sort((a, b) => {
      const at = a.lastMessage?.created_at || a.created_at;
      const bt = b.lastMessage?.created_at || b.created_at;
      return at < bt ? 1 : at > bt ? -1 : 0;
    });

    setChats(result);

    setActiveChat(current =>
      current
        ? result.find(c => c.id === current.id) || current
        : null
    );
  }, []);

  const loadFriends = useCallback(async (id: string) => {
    const { data, error } = await supabase
      .from("friends")
      .select("friend_id")
      .eq("user_id", id);

    if (error) throw error;

    const ids = (data || []).map((x: any) => x.friend_id);

    if (!ids.length) {
      setFriends([]);
      return;
    }

    const { data: people, error: peopleError } = await supabase
      .from("profiles")
      .select("*")
      .in("id", ids);

    if (peopleError) throw peopleError;

    setFriends((people || []) as Profile[]);
  }, []);

  const loadNotices = useCallback(async (id: string) => {
    const { data, error } = await supabase
      .from("notifications")
      .select("*")
      .eq("user_id", id)
      .order("created_at", { ascending: false })
      .limit(40);

    if (error) throw error;

    setNotices((data || []) as Notice[]);
  }, []);

  const loadRequests = useCallback(async (id: string) => {
    const { data, error } = await supabase
      .from("friend_requests")
      .select("*")
      .eq("receiver_id", id)
      .eq("status", "pending")
      .order("created_at", { ascending: false });

    if (error) throw error;

    const rows = data || [];
    const senderIds = [...new Set(rows.map((r: any) => r.sender_id).filter(Boolean))];
    if (senderIds.length) {
      const { data: senders } = await supabase
        .from("profiles")
        .select("*")
        .in("id", senderIds);
      const senderMap = new Map((senders || []).map((p: any) => [p.id, p as Profile]));
      setRequests(rows.map((r: any) => ({ ...r, sender: senderMap.get(r.sender_id) })));
    } else {
      setRequests([]);
    }
  }, []);

  useEffect(() => {
    let alive = true;

    (async () => {
      try {
        const {
          data: { session },
        } = await supabase.auth.getSession();

        if (!session) {
          router.replace("/login");
          return;
        }

        if (!alive) return;

        const id = session.user.id;

        setUserId(id);

        await loadProfile(id);

        await Promise.all([
          loadChats(id),
          loadFriends(id),
          loadNotices(id),
          loadRequests(id),
        ]);
      } catch (e) {
        notifyError(e);
      } finally {
        if (alive) setLoading(false);
      }
    })();

    const { data: listener } = supabase.auth.onAuthStateChange(
      (_event, session) => {
        if (!session) router.replace("/login");
      }
    );

    return () => {
      alive = false;
      listener.subscription.unsubscribe();
    };
  }, [
    router,
    loadProfile,
    loadChats,
    loadFriends,
    loadNotices,
    loadRequests,
    notifyError,
  ]);

  const loadMessages = useCallback(async (
    chatId: string,
    olderThan?: string
  ) => {
    let query = supabase
      .from("messages")
      .select("*")
      .eq("conversation_id", chatId)
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .limit(PAGE_SIZE);

    if (olderThan) {
      query = query.lt("created_at", olderThan);
    }

    const { data, error } = await query;

    if (error) throw error;

    const rows = (data || []).reverse();

    const senderIds = [
      ...new Set(rows.map((m: any) => m.sender_id)),
    ];

    const { data: people, error: peopleError } = senderIds.length
      ? await supabase
          .from("profiles")
          .select("*")
          .in("id", senderIds)
      : { data: [], error: null };

    if (peopleError) throw peopleError;

    const map = new Map(
      (people || []).map((p: any) => [p.id, p])
    );

    const prepared = rows.map((m: any) => ({
      ...m,
      sender: map.get(m.sender_id),
    })) as Message[];

    if (olderThan) {
      setMessages(current => [...prepared, ...current]);
    } else {
      setMessages(prepared);
    }

    setHasMore(rows.length === PAGE_SIZE);
  }, []);

  const loadOlderMessages = async () => {
    if (
      !activeChat ||
      !messages.length ||
      loadingOlder ||
      !hasMore
    ) return;

    setLoadingOlder(true);

    const area = messageAreaRef.current;
    const oldHeight = area?.scrollHeight || 0;

    try {
      skipAutoScrollRef.current = true;
      await loadMessages(activeChat.id, messages[0].created_at);

      requestAnimationFrame(() => {
        if (area) {
          area.scrollTop = area.scrollHeight - oldHeight;
        }
      });
    } catch (e) {
      skipAutoScrollRef.current = false;
      notifyError(e);
    } finally {
      setLoadingOlder(false);
    }
  };

  useEffect(() => {
    if (!activeChat) {
      setMessages([]);
      setGroupMembers([]);
      setGroupRoles({});
      setShowEmoji(false);
      setShowMenu(false);
      activeChatIdRef.current = "";
      return;
    }

    activeChatIdRef.current = activeChat.id;
    attachmentUrlsRef.current = {};
    setMessages([]);
    setAttachmentUrls({});
    setGroupMembers([]);
    setGroupRoles({});
    setShowEmoji(false);
    setShowMenu(false);

    loadMessages(activeChat.id).catch(notifyError);

    const channel = supabase
      .channel("nexora-messages-" + activeChat.id)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "messages",
          filter: `conversation_id=eq.${activeChat.id}`,
        },
        async payload => {
          const msg = payload.new as Message;

          const { data: sender } = await supabase
            .from("profiles")
            .select("*")
            .eq("id", msg.sender_id)
            .maybeSingle();

          if (activeChatIdRef.current !== msg.conversation_id) return;

          setMessages(current => {
            if (current.some(m => m.id === msg.id)) return current;

            return [
              ...current,
              { ...msg, sender: sender as Profile },
            ];
          });

          setChats(current => {
            const updated = current.map(c =>
              c.id === msg.conversation_id
                ? { ...c, lastMessage: msg }
                : c
            );
            return updated.sort((a, b) => {
              const at = a.lastMessage?.created_at || a.created_at;
              const bt = b.lastMessage?.created_at || b.created_at;
              return at < bt ? 1 : at > bt ? -1 : 0;
            });
          });
        }
      )
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "messages",
          filter: `conversation_id=eq.${activeChat.id}`,
        },
        payload => {
          const updated = payload.new as Message;

          setMessages(current =>
            current.map(m =>
              m.id === updated.id
                ? { ...m, ...updated }
                : m
            )
          );

          setChats(current =>
            current.map(c =>
              c.id === updated.conversation_id && c.lastMessage?.id === updated.id
                ? { ...c, lastMessage: { ...c.lastMessage, ...updated } }
                : c
            )
          );
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [activeChat?.id, loadMessages, notifyError]);

  useEffect(() => {
    if (skipAutoScrollRef.current) {
      skipAutoScrollRef.current = false;
      return;
    }
    bottomRef.current?.scrollIntoView({
      behavior: "smooth",
    });
  }, [messages.length]);

  useEffect(() => {
    if (!userId) return;

    const channel = supabase
      .channel("nexora-notices-" + userId)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "notifications",
          filter: `user_id=eq.${userId}`,
        },
        () => loadNotices(userId).catch(notifyError)
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "friend_requests",
          filter: `receiver_id=eq.${userId}`,
        },
        () => loadRequests(userId).catch(notifyError)
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [userId, loadNotices, loadRequests, notifyError]);

  const chatName = (chat: Conversation) => {
    if (chat.type !== "direct") {
      return chat.title || "Guruh";
    }

    return (
      chat.members.find(p => p.id !== userId)?.display_name ||
      "NEXORA User"
    );
  };

  const chatAvatar = (chat: Conversation) =>
    chat.members.find(p => p.id !== userId)?.avatar_url || "";

  const unreadCount = notices.filter(n => !n.is_read).length + requests.length;

  const sendMessage = async (
    content = text,
    type = "text"
  ) => {
    const trimmed = content.trim();
    if (
      !activeChat ||
      !trimmed ||
      sending
    ) return;

    const finalType =
      type === "text" && /^https?:\/\/\S+\.gif(\?\S*)?$/i.test(trimmed)
        ? "gif"
        : type;

    setSending(true);

    try {
      const { error } = await supabase
        .from("messages")
        .insert({
          conversation_id: activeChat.id,
          sender_id: userId,
          content: trimmed,
          message_type: finalType,
        });

      if (error) throw error;

      setText("");
      setShowEmoji(false);
    } catch (e) {
      notifyError(e);
    } finally {
      setSending(false);
    }
  };

  const openDirect = async (otherId: string) => {
    try {
      const { data, error } = await supabase.rpc(
        "create_direct_conversation",
        { other_user_id: otherId }
      );

      if (error) throw error;

      const id = typeof data === "string" ? data : data?.id;

      if (!id) {
        throw new Error("Chat ID olinmadi");
      }

      await loadChats(userId);

      const { data: conv, error: convError } = await supabase
        .from("conversations")
        .select("*")
        .eq("id", id)
        .single();

      if (convError) throw convError;

      const { data: members, error: membersError } = await supabase
        .from("conversation_members")
        .select("user_id")
        .eq("conversation_id", id);

      if (membersError) throw membersError;

      const ids = (members || []).map((m: any) => m.user_id);

      const { data: people, error: peopleError } = ids.length
        ? await supabase
            .from("profiles")
            .select("*")
            .in("id", ids)
        : { data: [], error: null };

      if (peopleError) throw peopleError;

      const chat = {
        ...conv,
        members: (people || []) as Profile[],
      } as Conversation;

      setActiveChat(chat);
      setTab("chats");
      setMobileSidebar(false);
    } catch (e) {
      notifyError(e);
    }
  };

  const searchUsers = useCallback(async (value: string) => {
    const clean = sanitizeSearch(value);
    if (clean.length < 2) {
      setUsers([]);
      return;
    }

    const { data, error } = await supabase
      .from("profiles")
      .select("*")
      .neq("id", userId)
      .or(
        `username.ilike.%${clean}%,display_name.ilike.%${clean}%`
      )
      .limit(25);

    if (error) {
      notifyError(error);
    } else {
      setUsers((data || []) as Profile[]);
    }
  }, [userId, notifyError]);

  useEffect(() => {
    if (tab !== "users" || !userId) return;
    if (search.trim().length < 2) {
      setUsers([]);
      return;
    }
    searchUsers(search);
  }, [tab, search, userId, searchUsers]);

  const handleSearch = (value: string) => {
    setSearch(value);

    if (searchTimer.current) {
      clearTimeout(searchTimer.current);
    }

    if (tab === "users") {
      searchTimer.current = setTimeout(() => {
        searchUsers(value);
      }, 300);
    }
  };

  const addFriend = async (id: string) => {
    try {
      const { error } = await supabase
        .from("friend_requests")
        .insert({
          sender_id: userId,
          receiver_id: id,
          status: "pending",
        });

      if (error) throw error;

      setNoticeToast("Do‘stlik so‘rovi yuborildi!");
    } catch (e) {
      notifyError(e);
    }
  };

  const acceptRequest = async (id: string) => {
    const { error } = await supabase.rpc(
      "accept_friend_request",
      { request_id: id }
    );

    if (error) {
      notifyError(error);
    } else {
      await loadFriends(userId);
      await loadRequests(userId);
    }
  };

  const rejectRequest = async (id: string) => {
    const { error } = await supabase.rpc(
      "reject_friend_request",
      { request_id: id }
    );

    if (error) {
      notifyError(error);
    } else {
      await loadRequests(userId);
    }
  };

  const uploadFile = useCallback(
    async (file: File, extraMeta?: Record<string, any>) => {
      if (!activeChat) return;

      setUploading(true);

      try {
        const safeName = file.name.replace(
          /[^a-zA-Z0-9._-]/g,
          "_"
        );

        const path =
          `${activeChat.id}/${Date.now()}-${safeName}`;

        const { error } = await supabase.storage
          .from(BUCKET)
          .upload(path, file, { upsert: false });

        if (error) throw error;

        const kind = file.type.startsWith("image/")
          ? "image"
          : file.type.startsWith("video/")
            ? "video"
            : file.type.startsWith("audio/")
              ? "audio"
              : "file";

        await sendMessage(
          JSON.stringify({
            path,
            name: file.name,
            mime: file.type,
            size: file.size,
            ...extraMeta,
          }),
          kind
        );
      } catch (e) {
        notifyError(e);
      } finally {
        setUploading(false);
      }
    },
    [activeChat, sendMessage, notifyError]
  );

  useEffect(() => {
    recordedVoiceRef.current = recordedVoice;
  }, [recordedVoice]);

  const releaseRecordingResources = useCallback(() => {
    if (recordingTimerRef.current) {
      clearInterval(recordingTimerRef.current);
      recordingTimerRef.current = null;
    }
    if (levelRafRef.current !== null) {
      cancelAnimationFrame(levelRafRef.current);
      levelRafRef.current = null;
    }
    if (audioContextRef.current) {
      audioContextRef.current.close().catch(() => {});
      audioContextRef.current = null;
    }
    if (recordingStreamRef.current) {
      recordingStreamRef.current.getTracks().forEach(track => track.stop());
      recordingStreamRef.current = null;
    }
  }, []);

  const clearRecordedVoice = useCallback(() => {
    setRecordedVoice(current => {
      if (current?.url) {
        URL.revokeObjectURL(current.url);
      }
      return null;
    });
  }, []);

  useEffect(() => {
    return () => {
      recordingActionRef.current = "cancel";
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
        mediaRecorderRef.current.stop();
      }
      releaseRecordingResources();
      if (recordedVoiceRef.current?.url) {
        URL.revokeObjectURL(recordedVoiceRef.current.url);
      }
    };
  }, [releaseRecordingResources]);

  useEffect(() => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
      recordingActionRef.current = "cancel";
      mediaRecorderRef.current.stop();
    }
    releaseRecordingResources();
    setIsRecording(false);
    setRecordingSeconds(0);
    clearRecordedVoice();
  }, [activeChat?.id, releaseRecordingResources, clearRecordedVoice]);

  const sendVoiceBlob = async (voice: {
    blob: Blob;
    url: string;
    duration: number;
    mime: string;
    ext: string;
  }) => {
    const cleanMime = voice.mime.split(";")[0] || "audio/webm";
    const file = new globalThis.File(
      [voice.blob],
      `voice-note-${Date.now()}.${voice.ext}`,
      { type: cleanMime }
    );
    await uploadFile(file, {
      duration: Math.max(1, Math.round(voice.duration)),
    });
    URL.revokeObjectURL(voice.url);
  };

  const startRecording = async () => {
    if (!activeChat || uploading || sending || isRecording) return;

    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === "undefined"
    ) {
      setError("Brauzeringiz mikrofon orqali ovoz yozishni qo‘llab-quvvatlamaydi.");
      return;
    }

    clearRecordedVoice();
    setShowEmoji(false);
    setError("");

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      recordingStreamRef.current = stream;

      const { mime, ext } = pickAudioMime();
      const recorder = mime
        ? new MediaRecorder(stream, { mimeType: mime })
        : new MediaRecorder(stream);

      mediaRecorderRef.current = recorder;
      recordingChunksRef.current = [];
      recordingActionRef.current = "preview";
      recordingStartRef.current = Date.now();
      setRecordingSeconds(0);
      setLiveLevels(Array(RECORDING_BARS).fill(18));

      recorder.ondataavailable = event => {
        if (event.data && event.data.size > 0) {
          recordingChunksRef.current.push(event.data);
        }
      };

      recorder.onstop = async () => {
        const action = recordingActionRef.current;
        const duration = (Date.now() - recordingStartRef.current) / 1000;
        const finalMime = recorder.mimeType || mime || "audio/webm";
        const chunks = recordingChunksRef.current;
        recordingChunksRef.current = [];
        mediaRecorderRef.current = null;
        releaseRecordingResources();
        setIsRecording(false);
        setRecordingSeconds(0);
        setLiveLevels(Array(RECORDING_BARS).fill(18));

        if (action === "cancel" || !chunks.length) {
          return;
        }

        const blob = new Blob(chunks, { type: finalMime });
        if (blob.size === 0) return;

        const url = URL.createObjectURL(blob);
        const voice = {
          blob,
          url,
          duration: Math.max(1, duration),
          mime: finalMime,
          ext: finalMime.includes("mp4")
            ? "m4a"
            : finalMime.includes("ogg")
              ? "ogg"
              : ext,
        };

        if (action === "send") {
          await sendVoiceBlob(voice);
        } else {
          setRecordedVoice(voice);
        }
      };

      recorder.start(200);
      setIsRecording(true);

      recordingTimerRef.current = setInterval(() => {
        setRecordingSeconds((Date.now() - recordingStartRef.current) / 1000);
      }, 250);

      try {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext })
            .webkitAudioContext;
        if (AudioCtx) {
          const ctx = new AudioCtx();
          const source = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 64;
          source.connect(analyser);
          audioContextRef.current = ctx;

          const data = new Uint8Array(analyser.frequencyBinCount);
          let lastSample = 0;
          const tick = (now: number) => {
            if (now - lastSample >= 90) {
              lastSample = now;
              analyser.getByteFrequencyData(data);
              let sum = 0;
              for (let i = 0; i < data.length; i++) sum += data[i];
              const avg = sum / Math.max(1, data.length);
              const normalized = Math.min(100, Math.max(16, Math.round((avg / 140) * 100)));
              setLiveLevels(prev => [...prev.slice(1), normalized]);
            }
            levelRafRef.current = requestAnimationFrame(tick);
          };
          levelRafRef.current = requestAnimationFrame(tick);
        }
      } catch {
        // Metering is optional; recording continues cleanly without it.
      }
    } catch (e: any) {
      releaseRecordingResources();
      setIsRecording(false);
      if (e?.name === "NotAllowedError" || e?.name === "PermissionDeniedError") {
        setError("Mikrofonga ruxsat berilmadi. Brauzer sozlamalaridan ruxsat bering.");
      } else if (e?.name === "NotFoundError") {
        setError("Mikrofon topilmadi.");
      } else {
        notifyError(e);
      }
    }
  };

  const stopRecording = (action: "preview" | "send" | "cancel" = "preview") => {
    const recorder = mediaRecorderRef.current;
    if (!recorder || recorder.state === "inactive") return;
    recordingActionRef.current = action;
    recorder.stop();
  };

  const sendRecordedVoice = async () => {
    if (!recordedVoice || uploading || sending) return;
    const voice = recordedVoice;
    setRecordedVoice(null);
    await sendVoiceBlob(voice);
  };

  useEffect(() => {
    let cancelled = false;

    const resolveAttachments = async () => {
      const files = messages.filter(
        m =>
          !m.deleted_at &&
          ["image", "video", "audio", "file"].includes(m.message_type) &&
          !attachmentUrlsRef.current[m.id]
      );

      if (!files.length) return;

      const next: Record<string, string> = {};

      for (const msg of files) {
        try {
          const item = JSON.parse(msg.content);

          if (item.url && isSafeMediaUrl(item.url)) {
            next[msg.id] = item.url;
          } else if (item.path) {
            const { data, error } = await supabase.storage
              .from(BUCKET)
              .createSignedUrl(item.path, 60 * 60);

            if (!error && data?.signedUrl) {
              next[msg.id] = data.signedUrl;
            }
          }
        } catch {
          // Noto'g'ri attachment JSON o'tkazib yuboriladi.
        }
      }

      if (!cancelled && Object.keys(next).length) {
        attachmentUrlsRef.current = {
          ...attachmentUrlsRef.current,
          ...next,
        };
        setAttachmentUrls(current => ({
          ...current,
          ...next,
        }));
      }
    };

    resolveAttachments();

    return () => {
      cancelled = true;
    };
  }, [messages]);

  const uploadProfileImage = async (
    file: File,
    kind: "avatars" | "banners"
  ) => {
    if (!me) return;

    setUploading(true);
    setUploadingKind(kind);

    try {
      const extension =
        file.name.split(".").pop() || "png";

      const path =
        `${userId}/${Date.now()}.${extension}`;

      const { error } = await supabase.storage
        .from(kind)
        .upload(path, file, { upsert: true });

      if (error) throw error;

      const { data } = supabase.storage
        .from(kind)
        .getPublicUrl(path);

      const field =
        kind === "avatars" ? "avatar_url" : "banner_url";

      const { error: updateError } = await supabase
        .from("profiles")
        .update({ [field]: data.publicUrl })
        .eq("id", userId);

      if (updateError) throw updateError;

      const updatedProfile = await loadProfile(userId);
      syncMyProfile(updatedProfile);
      setNoticeToast(kind === "avatars" ? "Avatar yangilandi!" : "Banner yangilandi!");
    } catch (e) {
      notifyError(e);
    } finally {
      setUploading(false);
      setUploadingKind("");
    }
  };

  // PROFILNI SAQLASH — yangilangan versiya.
  const saveProfile = async (): Promise<boolean> => {
    if (!me || !userId) {
      setError("Foydalanuvchi ma'lumotlari topilmadi.");
      return false;
    }

    const displayName = profileName.trim();
    const bio = profileBio.trim();

    if (!displayName) {
      setError("Ism bo‘sh bo‘lishi mumkin emas.");
      return false;
    }

    try {
      setError("");

      const updates: Record<string, any> = {
        display_name: displayName,
        bio,
        updated_at: new Date().toISOString(),
      };

      if (me.is_premium) {
        updates.name_color = profileColor;
        updates.profile_color = profileBackground;
        updates.theme_settings = themeSettings;
      }

      const { data, error } = await supabase
        .from("profiles")
        .update(updates)
        .eq("id", userId)
        .select("*")
        .single();

      if (error) {
        console.error("PROFILE SAVE ERROR:", {
          message: error.message,
          code: error.code,
          details: error.details,
          hint: error.hint,
        });

        throw new Error(
          `${error.message}` +
          (error.details ? ` | ${error.details}` : "") +
          (error.hint ? ` | ${error.hint}` : "")
        );
      }

      const updatedProfile = data as Profile;

      syncMyProfile(updatedProfile);
      setShowProfile(false);
      setShowPremium(false);
      setError("");
      setNoticeToast("Profil saqlandi!");

      return true;
    } catch (e: any) {
      console.error("NEXORA PROFILE ERROR:", e);

      setError(
        e?.message ||
        "Profilni saqlashda xatolik yuz berdi."
      );

      return false;
    }
  };

  const createGroup = async () => {
    if (!groupTitle.trim()) return;

    try {
      const { data, error } = await supabase.rpc(
        "create_group",
        {
          group_title: groupTitle.trim(),
          member_ids: selectedMembers,
        }
      );

      if (error) throw error;

      const groupId = typeof data === "string" ? data : data?.id;
      if (!groupId) throw new Error("Guruh ID olinmadi");

      setGroupTitle("");
      setGroupSearch("");
      setGroupCandidates([]);
      setSelectedMembers([]);
      setShowGroup(false);

      await loadChats(userId);

      const { data: conv, error: convError } = await supabase
        .from("conversations")
        .select("*")
        .eq("id", groupId)
        .single();

      if (convError) throw convError;

      const { data: memberRows } = await supabase
        .from("conversation_members")
        .select("user_id")
        .eq("conversation_id", groupId);

      const ids = (memberRows || []).map(
        (m: any) => m.user_id
      );

      const { data: people } = ids.length
        ? await supabase
            .from("profiles")
            .select("*")
            .in("id", ids)
        : { data: [] };

      setActiveChat({
        ...conv,
        members: (people || []) as Profile[],
      } as Conversation);
    } catch (e) {
      notifyError(e);
    }
  };

  const searchGroupPeople = async (value: string) => {
    setGroupSearch(value);

    if (groupSearchTimer.current) {
      clearTimeout(groupSearchTimer.current);
    }

    groupSearchTimer.current = setTimeout(async () => {
      const clean = sanitizeSearch(value);
      if (clean.length < 2) {
        setGroupCandidates([]);
        return;
      }

      const { data, error } = await supabase
        .from("profiles")
        .select("*")
        .neq("id", userId)
        .or(
          `username.ilike.%${clean}%,display_name.ilike.%${clean}%`
        )
        .limit(15);

      if (error) {
        notifyError(error);
      } else {
        setGroupCandidates((data || []) as Profile[]);
      }
    }, 300);
  };

  const toggleGroupMember = (id: string) => {
    setSelectedMembers(current =>
      current.includes(id)
        ? current.filter(x => x !== id)
        : [...current, id]
    );
  };

  const openGroupManage = async () => {
    if (!activeChat || activeChat.type !== "group") return;

    try {
      const { data, error } = await supabase
        .from("conversation_members")
        .select("user_id,role")
        .eq("conversation_id", activeChat.id);

      if (error) throw error;

      const ids = (data || []).map(
        (m: any) => m.user_id
      );

      const { data: people, error: peopleError } = ids.length
        ? await supabase
            .from("profiles")
            .select("*")
            .in("id", ids)
        : { data: [], error: null };

      if (peopleError) throw peopleError;

      const roles: Record<string, string> = {};

      (data || []).forEach((m: any) => {
        roles[m.user_id] = m.role;
      });

      setGroupSearch("");
      setGroupCandidates([]);
      setGroupMembers((people || []) as Profile[]);
      setGroupRoles(roles);
      setShowGroupManage(true);
    } catch (e) {
      notifyError(e);
    }
  };

  const addGroupMember = async (id: string) => {
    if (!activeChat) return;

    const { error } = await supabase.rpc(
      "add_group_member",
      {
        target_group_id: activeChat.id,
        target_user_id: id,
      }
    );

    if (error) {
      notifyError(error);
    } else {
      await openGroupManage();
      await loadChats(userId);
    }
  };

  const removeGroupMember = (id: string) => {
    if (!activeChat) return;
    const chatId = activeChat.id;
    setConfirmState({
      title: "A'zoni chiqarish",
      message: "Bu a'zoni guruhdan chiqarmoqchimisiz?",
      confirmLabel: "Chiqarish",
      onConfirm: async () => {
        const { error } = await supabase.rpc(
          "remove_group_member",
          {
            target_group_id: chatId,
            target_user_id: id,
          }
        );

        if (error) {
          notifyError(error);
        } else {
          await openGroupManage();
          await loadChats(userId);
        }
      },
    });
  };

  const changeGroupRole = async (
    id: string,
    role: string
  ) => {
    if (!activeChat) return;

    const { error } = await supabase.rpc(
      "set_group_member_role",
      {
        target_group_id: activeChat.id,
        target_user_id: id,
        new_role: role,
      }
    );

    if (error) {
      notifyError(error);
    } else {
      await openGroupManage();
    }
  };

  const markRead = async () => {
    const { error } = await supabase
      .from("notifications")
      .update({ is_read: true })
      .eq("user_id", userId);

    if (error) {
      notifyError(error);
    } else {
      await loadNotices(userId);
    }
  };

  const grantPremium = async (
    targetId: string,
    enabled: boolean
  ) => {
    const { error } = await supabase.rpc(
      "set_user_premium",
      {
        target_user_id: targetId,
        premium_enabled: enabled,
      }
    );

    if (error) {
      notifyError(error);
      return;
    }

    setViewProfile(current =>
      current?.id === targetId
        ? { ...current, is_premium: enabled }
        : current
    );

    setAdminUsers(current =>
      current.map(p =>
        p.id === targetId
          ? { ...p, is_premium: enabled }
          : p
      )
    );

    await loadChats(userId);

    setNoticeToast(
      enabled
        ? "Premium berildi!"
        : "Premium olib tashlandi!"
    );
  };

  const searchAdminUsers = async (value: string) => {
    setAdminSearch(value);

    if (adminSearchTimer.current) {
      clearTimeout(adminSearchTimer.current);
    }

    adminSearchTimer.current = setTimeout(async () => {
      setAdminLoading(true);

      const { data, error } = await supabase.rpc(
        "admin_search_users",
        { search_text: value.trim() }
      );

      if (error) {
        notifyError(error);
      } else {
        setAdminUsers((data || []) as Profile[]);
      }

      setAdminLoading(false);
    }, 300);
  };

  const deleteMessage = (messageId: string) => {
    setConfirmState({
      title: "Xabarni o‘chirish",
      message: "Bu xabarni o‘chirmoqchimisiz?",
      confirmLabel: "O‘chirish",
      onConfirm: async () => {
        const deletedAt = new Date().toISOString();

        const { error } = await supabase
          .from("messages")
          .update({
            deleted_at: deletedAt,
            content: "Xabar o‘chirildi",
          })
          .eq("id", messageId)
          .eq("sender_id", userId);

        if (error) {
          notifyError(error);
        } else {
          setMessages(current =>
            current.map(m =>
              m.id === messageId
                ? {
                    ...m,
                    content: "Xabar o‘chirildi",
                    deleted_at: deletedAt,
                  }
                : m
            )
          );
          setChats(current =>
            current.map(c =>
              c.lastMessage?.id === messageId
                ? {
                    ...c,
                    lastMessage: {
                      ...c.lastMessage,
                      content: "Xabar o‘chirildi",
                      deleted_at: deletedAt,
                    },
                  }
                : c
            )
          );
        }
      },
    });
  };

  const filteredChats = useMemo(
    () =>
      chats.filter(c =>
        chatName(c)
          .toLowerCase()
          .includes(search.trim().toLowerCase())
      ),
    [chats, search, userId]
  );

  const signOut = async () => {
    await supabase.auth.signOut();
    router.replace("/login");
  };

  const canManageGroup =
    !!activeChat &&
    activeChat.type === "group" &&
    ["owner", "admin", "moderator"].includes(
      groupRoles[userId] ||
      (activeChat.created_by === userId ? "owner" : "")
    );

  if (loading) {
    return (
      <div className="loading-screen">
        <Loader2 className="spin" size={34}/>
        <span>NEXORA yuklanmoqda...</span>
      </div>
    );
  }

  return (
    <main className="nexora">
      {error && (
        <div
          className="toast-error"
          onClick={() => setError("")}
        >
          {error}
          <X size={16}/>
        </div>
      )}

      {noticeToast && (
        <div
          className="toast-success"
          onClick={() => setNoticeToast("")}
        >
          {noticeToast}
          <X size={16}/>
        </div>
      )}

      <aside className={`sidebar ${mobileSidebar ? "sidebar-open" : ""}`}>
        <div className="brand">
          <div className="brand-mark">N</div>
          <span>NEXORA</span>
          <button
            className="icon-btn mobile-close"
            onClick={() => setMobileSidebar(false)}
          >
            <X/>
          </button>
        </div>

        <div className="side-search">
          <Search size={17}/>
          <input
            placeholder="Qidirish..."
            value={search}
            onChange={e => handleSearch(e.target.value)}
          />
        </div>

        <div className="side-tabs">
          <button
            className={tab === "chats" ? "selected" : ""}
            onClick={() => setTab("chats")}
          >
            <MessageCircle size={17}/> Chatlar
          </button>

          <button
            className={tab === "users" ? "selected" : ""}
            onClick={() => setTab("users")}
          >
            <Users size={17}/> Odamlar
          </button>

          <button
            className={tab === "friends" ? "selected" : ""}
            onClick={() => setTab("friends")}
          >
            <UserPlus size={17}/> Do‘stlar
          </button>
        </div>

        <div className="side-heading">
          <span>
            {tab === "chats"
              ? "XABARLAR"
              : tab === "users"
                ? "FOYDALANUVCHILAR"
                : "DO‘STLAR"}
          </span>

          {tab === "chats" && (
            <button
              className="tiny-icon"
              title="Guruh yaratish"
              onClick={() => {
                setGroupTitle("");
                setGroupSearch("");
                setGroupCandidates([]);
                setSelectedMembers([]);
                setShowGroup(true);
              }}
            >
              <Plus size={17}/>
            </button>
          )}
        </div>

        <div className="chat-list">
          {tab === "chats" &&
            filteredChats.map(chat => (
              <button
                key={chat.id}
                className={`chat-item ${activeChat?.id === chat.id ? "active" : ""}`}
                onClick={() => {
                  setActiveChat(chat);
                  setMobileSidebar(false);
                }}
              >
                <div className="avatar">
                  {chat.type === "group" ? (
                    <Hash size={19}/>
                  ) : chatAvatar(chat) ? (
                    <img src={chatAvatar(chat)} alt=""/>
                  ) : (
                    chatName(chat).slice(0, 1).toUpperCase()
                  )}
                </div>

                <div className="chat-item-text">
                  <strong>{chatName(chat)}</strong>
                  <small>
                    {formatLastMessage(chat.lastMessage)}
                  </small>
                </div>

                <span className="chat-time">
                  {chat.lastMessage
                    ? new Date(
                        chat.lastMessage.created_at
                      ).toLocaleTimeString([], {
                        hour: "2-digit",
                        minute: "2-digit",
                      })
                    : ""}
                </span>
              </button>
            ))}

          {tab === "users" &&
            users.map(p => (
              <div className="person-item" key={p.id}>
                <button
                  className="person-main"
                  onClick={() => setViewProfile(p)}
                >
                  <div className="avatar">
                    {p.avatar_url ? (
                      <img src={p.avatar_url} alt=""/>
                    ) : (
                      p.display_name?.[0] || "U"
                    )}
                  </div>

                  <span>
                    <b style={{ color: p.name_color || undefined }}>
                      {p.display_name}
                    </b>
                    <small>@{p.username}</small>
                  </span>
                </button>

                <button
                  className="small-action"
                  title="Do‘st qo‘shish"
                  onClick={() => addFriend(p.id)}
                >
                  <UserPlus size={16}/>
                </button>

                <button
                  className="small-action"
                  title="Xabar yozish"
                  onClick={() => openDirect(p.id)}
                >
                  <MessageCircle size={16}/>
                </button>
              </div>
            ))}

          {tab === "friends" &&
            friends.map(p => (
              <div className="person-item" key={p.id}>
                <button
                  className="person-main"
                  onClick={() => setViewProfile(p)}
                >
                  <div className="avatar">
                    {p.avatar_url ? (
                      <img src={p.avatar_url} alt=""/>
                    ) : (
                      p.display_name?.[0] || "U"
                    )}
                  </div>

                  <span>
                    <b style={{ color: p.name_color || undefined }}>
                      {p.display_name}
                    </b>
                    <small>@{p.username}</small>
                  </span>
                </button>

                <button
                  className="small-action"
                  onClick={() => openDirect(p.id)}
                >
                  <MessageCircle size={16}/>
                </button>
              </div>
            ))}

          {tab === "chats" && !filteredChats.length && (
            <div className="empty-small">
              Hozircha chat yo‘q. Odamlar bo‘limidan suhbat boshlang.
            </div>
          )}

          {tab === "users" && search.trim().length < 2 && (
            <div className="empty-small">
              Foydalanuvchini topish uchun kamida 2 ta harf yozing.
            </div>
          )}

          {tab === "users" && search.trim().length >= 2 && !users.length && (
            <div className="empty-small">
              Foydalanuvchi topilmadi.
            </div>
          )}

          {tab === "friends" && !friends.length && (
            <div className="empty-small">
              Do‘stlaringiz hozircha yo‘q.
            </div>
          )}
        </div>

        <div className="sidebar-bottom">
          <button
            className="profile-mini"
            onClick={() => setShowProfile(true)}
          >
            <div className="avatar">
              {me?.avatar_url ? (
                <img src={me.avatar_url} alt=""/>
              ) : (
                me?.display_name?.[0] || "U"
              )}
            </div>

            <span>
              <b>{me?.display_name}</b>
              <small>@{me?.username}</small>
            </span>

            {me?.is_premium && (
              <Crown size={16} className="premium-icon"/>
            )}
          </button>

          <button
            className="icon-btn mobile-only"
            title="Bildirishnomalar"
            onClick={() => {
              setMobileSidebar(false);
              setShowNotices(true);
            }}
          >
            <Bell size={18}/>
            {unreadCount > 0 && <i className="notification-dot"/>}
          </button>

          {me?.is_admin && (
            <button
              className="icon-btn mobile-only admin-rail"
              title="Admin panel"
              onClick={() => {
                setMobileSidebar(false);
                setShowAdmin(true);
                searchAdminUsers("");
              }}
            >
              <Shield size={18}/>
            </button>
          )}

          <button
            className="icon-btn"
            title="Chiqish"
            onClick={signOut}
          >
            <LogOut size={18}/>
          </button>
        </div>
      </aside>

      <section className="chat-panel">
        {activeChat ? (
          <>
            <header className="chat-header">
              <button
                className="icon-btn mobile-menu"
                onClick={() => setMobileSidebar(true)}
              >
                <Menu/>
              </button>

              <button
                className="chat-header-person"
                onClick={() => {
                  if (activeChat.type === "direct") {
                    setViewProfile(
                      activeChat.members.find(
                        p => p.id !== userId
                      ) || null
                    );
                  } else {
                    openGroupManage();
                  }
                }}
              >
                <div className="avatar">
                  {activeChat.type === "group" ? (
                    <Hash size={19}/>
                  ) : chatAvatar(activeChat) ? (
                    <img src={chatAvatar(activeChat)} alt=""/>
                  ) : (
                    chatName(activeChat)[0]
                  )}
                </div>

                <span>
                  <b>{chatName(activeChat)}</b>
                  <small>
                    {activeChat.type === "group"
                      ? `${activeChat.members.length} a’zo · Guruh`
                      : "NEXORA foydalanuvchisi"}
                  </small>
                </span>
              </button>

              <div className="header-actions">
                {activeChat.type === "group" && (
                  <button
                    className="icon-btn"
                    title="Guruhni boshqarish"
                    onClick={openGroupManage}
                  >
                    <Users/>
                  </button>
                )}

                <button
                  className="icon-btn"
                  title="GIF URL qo‘shish"
                  onClick={() => setText(t => t + " https://")}
                >
                  <Film/>
                </button>

                <button
                  className="icon-btn"
                  title="Bildirishnomalar"
                  onClick={() => setShowNotices(true)}
                >
                  <Bell/>
                  {unreadCount > 0 && (
                    <i className="notification-dot"/>
                  )}
                </button>

                <button
                  className="icon-btn"
                  title="Menyu"
                  onClick={() => setShowMenu(!showMenu)}
                >
                  <MoreVertical/>
                </button>

                {showMenu && (
                  <div className="dropdown">
                    <button
                      onClick={() => {
                        setShowMenu(false);

                        if (activeChat.type === "group") {
                          openGroupManage();
                        } else {
                          setViewProfile(
                            activeChat.members.find(
                              p => p.id !== userId
                            ) || null
                          );
                        }
                      }}
                    >
                      {activeChat.type === "group"
                        ? "Guruhni boshqarish"
                        : "Profilni ko‘rish"}
                    </button>

                    <button onClick={() => setShowMenu(false)}>
                      Yopish
                    </button>
                  </div>
                )}
              </div>
            </header>

            <div
              className="messages-area"
              ref={messageAreaRef}
              onClick={() => {
                if (showEmoji) setShowEmoji(false);
                if (showMenu) setShowMenu(false);
              }}
            >
              {hasMore && (
                <button
                  className="load-older"
                  onClick={loadOlderMessages}
                  disabled={loadingOlder}
                >
                  {loadingOlder ? (
                    <Loader2 className="spin" size={15}/>
                  ) : (
                    <ChevronUp size={15}/>
                  )}
                  Eski xabarlarni yuklash
                </button>
              )}

              <div className="date-divider">
                <span>NEXORA suhbat</span>
              </div>

              {messages.map(msg => {
                const own = msg.sender_id === userId;

                let attachment: any = null;

                if (
                  ["image", "video", "audio", "file"].includes(
                    msg.message_type
                  )
                ) {
                  try {
                    attachment = JSON.parse(msg.content);
                  } catch {
                    attachment = null;
                  }
                }

                const mediaUrl =
                  attachmentUrls[msg.id] ||
                  attachment?.url ||
                  "";

                return (
                  <div
                    key={msg.id}
                    className={`message-row ${own ? "mine" : ""}`}
                  >
                    {!own && (
                      <div className="message-avatar">
                        {msg.sender?.avatar_url ? (
                          <img
                            src={msg.sender.avatar_url}
                            alt=""
                          />
                        ) : (
                          msg.sender?.display_name?.[0] || "U"
                        )}
                      </div>
                    )}

                    <div className="message-body">
                      {!own && (
                        <div
                          className="message-author"
                          style={{
                            color:
                              msg.sender?.name_color ||
                              "#c4b5fd",
                          }}
                        >
                          {msg.sender?.display_name || "Foydalanuvchi"}
                          {showPremiumBadge(msg.sender) && " 🔰"}
                        </div>
                      )}

                      <div
                        className={`bubble ${
                          msg.deleted_at ? "deleted-bubble" : ""
                        }`}
                      >
                        {msg.deleted_at ? (
                          <span>Xabar o‘chirildi</span>
                        ) : (
                          <>
                            {msg.message_type === "image" &&
                              (mediaUrl ? (
                                <img
                                  className="message-image"
                                  src={mediaUrl}
                                  alt={attachment?.name || "Rasm"}
                                  onClick={() => setLightbox(mediaUrl)}
                                />
                              ) : (
                                <span className="muted">Rasm yuklanmoqda...</span>
                              ))}

                            {msg.message_type === "video" &&
                              (mediaUrl ? (
                                <video
                                  className="message-video"
                                  src={mediaUrl}
                                  controls
                                />
                              ) : (
                                <span className="muted">Video yuklanmoqda...</span>
                              ))}

                            {msg.message_type === "audio" &&
                              (mediaUrl ? (
                                <VoiceMessagePlayer
                                  src={mediaUrl}
                                  duration={attachment?.duration}
                                  seed={msg.id}
                                />
                              ) : (
                                <span className="muted">Ovozli xabar yuklanmoqda...</span>
                              ))}

                            {msg.message_type === "file" &&
                              (mediaUrl ? (
                                <a
                                  className="file-link"
                                  href={mediaUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                >
                                  <File size={18}/>
                                  {attachment?.name || "Fayl"}
                                </a>
                              ) : (
                                <span className="muted">
                                  {attachment?.name || "Fayl yuklanmoqda..."}
                                </span>
                              ))}

                            {msg.message_type === "gif" &&
                              (isSafeMediaUrl(msg.content) ? (
                                <img
                                  className="message-image"
                                  src={msg.content}
                                  alt="GIF"
                                  onClick={() => setLightbox(msg.content)}
                                />
                              ) : (
                                <span>{msg.content}</span>
                              ))}

                            {msg.message_type === "text" && (
                              <span>{msg.content}</span>
                            )}

                            {msg.message_type === "sticker" && (
                              <span className="sticker">
                                {msg.content}
                              </span>
                            )}
                          </>
                        )}

                        <div className="bubble-meta">
                          {new Date(
                            msg.created_at
                          ).toLocaleTimeString([], {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                          {msg.edited_at && !msg.deleted_at && " · tahrirlangan"}
                        </div>
                      </div>

                      {own && !msg.deleted_at && (
                        <button
                          className="delete-message"
                          title="Xabarni o‘chirish"
                          onClick={() => deleteMessage(msg.id)}
                        >
                          <Trash2 size={12}/>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}

              <div ref={bottomRef}/>
            </div>

            <div className="composer-wrap">
              {showEmoji && (
                <div className="emoji-picker">
                  {EMOJIS.map(e => (
                    <button
                      key={e}
                      onClick={() => setText(t => t + e)}
                    >
                      {e}
                    </button>
                  ))}
                </div>
              )}

              <div className={`composer ${isRecording ? "composer-recording" : ""} ${recordedVoice ? "composer-preview" : ""}`}>
                {isRecording ? (
                  <>
                    <button
                      type="button"
                      className="icon-btn voice-cancel-btn"
                      title="Bekor qilish"
                      onClick={() => stopRecording("cancel")}
                    >
                      <Trash2 size={18}/>
                    </button>

                    <div className="recording-indicator">
                      <span className="recording-dot"/>
                      <span className="recording-timer">
                        {formatRecordingTime(recordingSeconds)}
                      </span>
                      <div className="recording-bars" aria-hidden="true">
                        {liveLevels.map((level, idx) => (
                          <span
                            key={idx}
                            style={{ height: `${level}%` }}
                          />
                        ))}
                      </div>
                    </div>

                    <button
                      type="button"
                      className="icon-btn voice-stop-btn"
                      title="To‘xtatish va tinglash"
                      onClick={() => stopRecording("preview")}
                    >
                      <Square size={15}/>
                    </button>

                    <button
                      type="button"
                      className="send-btn"
                      title="To‘xtatish va yuborish"
                      onClick={() => stopRecording("send")}
                      disabled={uploading}
                    >
                      <Send size={19}/>
                    </button>
                  </>
                ) : recordedVoice ? (
                  <>
                    <button
                      type="button"
                      className="icon-btn voice-cancel-btn"
                      title="O‘chirish"
                      onClick={clearRecordedVoice}
                      disabled={uploading}
                    >
                      <Trash2 size={18}/>
                    </button>

                    <div className="recording-preview-wrap">
                      <VoiceMessagePlayer
                        src={recordedVoice.url}
                        duration={recordedVoice.duration}
                        seed={recordedVoice.url}
                        compact
                      />
                    </div>

                    <button
                      type="button"
                      className="send-btn"
                      title="Ovozli xabarni yuborish"
                      onClick={sendRecordedVoice}
                      disabled={uploading || sending}
                    >
                      {uploading || sending ? (
                        <Loader2 className="spin"/>
                      ) : (
                        <Send size={19}/>
                      )}
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      className="icon-btn"
                      title="Fayl biriktirish"
                      onClick={() => fileRef.current?.click()}
                      disabled={uploading}
                    >
                      {uploading ? (
                        <Loader2 className="spin"/>
                      ) : (
                        <Paperclip/>
                      )}
                    </button>

                    <input
                      ref={fileRef}
                      type="file"
                      hidden
                      onChange={e => {
                        const f = e.target.files?.[0];

                        if (f) uploadFile(f);

                        e.target.value = "";
                      }}
                    />

                    <button
                      className="icon-btn"
                      title="Emoji"
                      onClick={() => setShowEmoji(!showEmoji)}
                    >
                      <Smile/>
                    </button>

                    <input
                      value={text}
                      onChange={e => setText(e.target.value)}
                      onKeyDown={e => {
                        if (e.key === "Enter" && !e.shiftKey) {
                          e.preventDefault();
                          sendMessage();
                        }
                      }}
                      placeholder={
                        uploading
                          ? "Fayl yuklanmoqda..."
                          : "Xabar yozing..."
                      }
                    />

                    {text.trim() ? (
                      <button
                        className="send-btn"
                        title="Yuborish"
                        onClick={() => sendMessage()}
                        disabled={sending || uploading}
                      >
                        {sending ? (
                          <Loader2 className="spin"/>
                        ) : (
                          <Send size={19}/>
                        )}
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="send-btn mic-btn"
                        title="Ovozli xabar yozish"
                        aria-label="Ovozli xabar yozish"
                        onClick={startRecording}
                        disabled={uploading || sending}
                      >
                        <Mic size={19}/>
                      </button>
                    )}
                  </>
                )}
              </div>

              <div className="composer-hint">
                {isRecording
                  ? "Ovoz yozilmoqda · To‘xtatib tinglang yoki darhol yuboring"
                  : recordedVoice
                    ? "Ovozli xabarni tinglab ko‘ring, so‘ng yuboring"
                    : "Enter — yuborish · Mikrofon — ovozli xabar"}
              </div>
            </div>
          </>
        ) : (
          <div className="welcome-screen">
            <div className="welcome-logo">N</div>
            <h1>NEXORA</h1>
            <p>O‘z odamlari bilan bog‘laning.</p>
            <span>
              Chap tomondan chat tanlang yoki foydalanuvchi qidiring.
            </span>

            <button
              className="primary-btn"
              onClick={() => {
                setTab("users");
                setMobileSidebar(true);
              }}
            >
              Foydalanuvchilarni topish
            </button>

            <button
              className="icon-btn mobile-menu"
              onClick={() => setMobileSidebar(true)}
            >
              <Menu/>
            </button>
          </div>
        )}
      </section>

      <aside className="right-rail">
        <button
          className="rail-btn"
          title="Bildirishnomalar"
          onClick={() => setShowNotices(true)}
        >
          <Bell/>
          {unreadCount > 0 && <i/>}
        </button>

        <button
          className="rail-btn"
          title="Profil"
          onClick={() => setShowProfile(true)}
        >
          <Settings/>
        </button>

        {me?.is_admin && (
          <button
            className="rail-btn admin-rail"
            title="Admin panel"
            onClick={() => {
              setShowAdmin(true);
              searchAdminUsers("");
            }}
          >
            <Shield/>
          </button>
        )}

        {me?.is_premium && (
          <button
            className="rail-btn premium-rail"
            title="Premium sozlamalari"
            onClick={() => setShowPremium(true)}
          >
            <Crown/>
          </button>
        )}

        <div className="rail-spacer"/>

        <button
          className="rail-avatar"
          onClick={() => setShowProfile(true)}
        >
          {me?.avatar_url ? (
            <img src={me.avatar_url} alt=""/>
          ) : (
            me?.display_name?.[0] || "U"
          )}
        </button>
      </aside>

      {/* PROFILE SETTINGS */}
      {showProfile && me && (
        <div
          className="modal-backdrop"
          onClick={() => setShowProfile(false)}
        >
          <div
            className="modal profile-modal"
            onClick={e => e.stopPropagation()}
          >
            <button
              className="modal-close"
              onClick={() => setShowProfile(false)}
            >
              <X/>
            </button>

            <div
              className="profile-banner"
              style={{
                backgroundImage: safeCssUrl(me.banner_url),
              }}
            >
              <button onClick={() => bannerRef.current?.click()}>
                <ImageIcon size={15}/> Banner
              </button>

              <input
                ref={bannerRef}
                hidden
                type="file"
                accept="image/*,.gif"
                onChange={e => {
                  const file = e.target.files?.[0];

                  if (file) {
                    uploadProfileImage(file, "banners");
                  }

                  e.target.value = "";
                }}
              />
            </div>

            <div className="profile-edit-avatar">
              <div className="avatar big">
                {me.avatar_url ? (
                  <img src={me.avatar_url} alt=""/>
                ) : (
                  me.display_name?.[0]
                )}
              </div>

              <button onClick={() => avatarRef.current?.click()}>
                <Pencil size={14}/>
              </button>

              <input
                ref={avatarRef}
                hidden
                type="file"
                accept="image/*,.gif"
                onChange={e => {
                  const file = e.target.files?.[0];

                  if (file) {
                    uploadProfileImage(file, "avatars");
                  }

                  e.target.value = "";
                }}
              />
            </div>

            <h2>Profil sozlamalari</h2>

            <label>
              Ism
              <input
                value={profileName}
                onChange={e => setProfileName(e.target.value)}
                maxLength={40}
              />
            </label>

            <label>
              Bio
              <textarea
                value={profileBio}
                onChange={e => setProfileBio(e.target.value)}
                maxLength={160}
              />
            </label>

            <label>
              Username
              <input value={"@" + me.username} disabled/>
            </label>

            <div className="profile-status">
              {me.is_admin
                ? "🛡 Administrator"
                : me.is_premium
                  ? "🔰 Premium"
                  : "Oddiy foydalanuvchi"}
            </div>

            {me.is_premium && (
              <button
                className="secondary-btn full"
                onClick={() => {
                  setShowProfile(false);
                  setShowPremium(true);
                }}
              >
                <Crown size={17}/>
                Premium dizayn sozlamalari
              </button>
            )}

            <button
              className="primary-btn full"
              onClick={saveProfile}
            >
              <Check size={17}/>
              Saqlash
            </button>

            {uploading && (
              <p className="muted">
                Yuklanmoqda...
              </p>
            )}
          </div>
        </div>
      )}

      {/* PREMIUM CUSTOMIZATION */}
      {showPremium && me?.is_premium && (
        <div
          className="modal-backdrop"
          onClick={() => setShowPremium(false)}
        >
          <div
            className="modal premium-modal"
            onClick={e => e.stopPropagation()}
          >
            <button
              className="modal-close"
              onClick={() => setShowPremium(false)}
            >
              <X/>
            </button>

            <div className="premium-heading">
              <div className="premium-crown">
                <Crown size={25}/>
              </div>

              <div>
                <h2>Premium Studio</h2>
                <p>Profilingizni o‘zingizga moslang</p>
              </div>
            </div>

            <div
              className="premium-preview"
              style={{ background: profileBackground }}
            >
              <div className="preview-avatar">
                {me.avatar_url ? (
                  <img src={me.avatar_url} alt=""/>
                ) : (
                  me.display_name?.[0]
                )}
              </div>

              <div>
                <strong style={{ color: profileColor }}>
                  {profileName || me.display_name} 🔰
                </strong>
                <small>@{me.username} · Premium</small>
              </div>

              <Sparkles className="preview-sparkle"/>
            </div>

            <label>Username rangi</label>

            <div className="color-grid">
              {COLORS.map(color => (
                <button
                  key={color}
                  className={`color-dot ${
                    profileColor === color ? "chosen" : ""
                  }`}
                  style={{ background: color }}
                  onClick={() => setProfileColor(color)}
                  title={color}
                />
              ))}
            </div>

            <label>Profil fon rangi</label>

            <div className="color-grid">
              {COLORS.map(color => (
                <button
                  key={color}
                  className={`color-dot ${
                    profileBackground === color ? "chosen" : ""
                  }`}
                  style={{ background: color }}
                  onClick={() => setProfileBackground(color)}
                  title={color}
                />
              ))}
            </div>

            <div className="premium-options">
              <label className="switch-row">
                <span>
                  <Sparkles size={17}/>
                  Yaltiroq profil effekti
                </span>

                <input
                  type="checkbox"
                  checked={!!themeSettings.glow}
                  onChange={e =>
                    setThemeSettings(s => ({
                      ...s,
                      glow: e.target.checked,
                    }))
                  }
                />
              </label>

              <label className="switch-row">
                <span>
                  <Crown size={17}/>
                  Premium badge
                </span>

                <input
                  type="checkbox"
                  checked={themeSettings.showBadge !== false}
                  onChange={e =>
                    setThemeSettings(s => ({
                      ...s,
                      showBadge: e.target.checked,
                    }))
                  }
                />
              </label>

              <label className="switch-row">
                <span>
                  <Palette size={17}/>
                  Gradient profil
                </span>

                <input
                  type="checkbox"
                  checked={!!themeSettings.gradient}
                  onChange={e =>
                    setThemeSettings(s => ({
                      ...s,
                      gradient: e.target.checked,
                    }))
                  }
                />
              </label>
            </div>

            <button
              className="primary-btn full"
              onClick={saveProfile}
            >
              <Check size={17}/>
              Sozlamalarni saqlash
            </button>
          </div>
        </div>
      )}

      {/* OTHER USER PROFILE */}
      {viewProfile && (
        <div
          className="modal-backdrop"
          onClick={() => setViewProfile(null)}
        >
          <div
            className="modal view-profile-modal"
            onClick={e => e.stopPropagation()}
          >
            <button
              className="modal-close"
              onClick={() => setViewProfile(null)}
            >
              <X/>
            </button>

            <div
              className="profile-banner view-banner"
              style={{
                backgroundImage: safeCssUrl(viewProfile.banner_url),
              }}
            />

            <div className="view-avatar avatar big">
              {viewProfile.avatar_url ? (
                <img src={viewProfile.avatar_url} alt=""/>
              ) : (
                viewProfile.display_name?.[0]
              )}
            </div>

            <h2
              style={{
                color: viewProfile.name_color || "#fff",
              }}
            >
              {viewProfile.display_name}
              {showPremiumBadge(viewProfile) && " 🔰"}
            </h2>

            <p className="muted">@{viewProfile.username}</p>

            <p className="profile-bio">
              {viewProfile.bio || "Bio mavjud emas."}
            </p>

            <div className="profile-status">
              {viewProfile.is_admin
                ? "🛡 Administrator"
                : viewProfile.is_premium
                  ? "🔰 Premium"
                  : "NEXORA foydalanuvchisi"}
            </div>

            <button
              className="primary-btn full"
              onClick={() => {
                openDirect(viewProfile.id);
                setViewProfile(null);
              }}
            >
              <MessageCircle size={17}/>
              Xabar yozish
            </button>

            {me?.is_admin && viewProfile.id !== userId && (
              <button
                className="secondary-btn full"
                onClick={() =>
                  grantPremium(
                    viewProfile.id,
                    !viewProfile.is_premium
                  )
                }
              >
                <Crown size={17}/>
                {viewProfile.is_premium
                  ? "Premiumni olib tashlash"
                  : "Premium berish"}
              </button>
            )}
          </div>
        </div>
      )}

      {/* NOTIFICATIONS */}
      {showNotices && (
        <div
          className="modal-backdrop"
          onClick={() => setShowNotices(false)}
        >
          <div
            className="modal notices-modal"
            onClick={e => e.stopPropagation()}
          >
            <button
              className="modal-close"
              onClick={() => setShowNotices(false)}
            >
              <X/>
            </button>

            <div className="modal-title">
              <h2>Bildirishnomalar</h2>

              <button
                className="text-btn"
                onClick={markRead}
              >
                Barchasini o‘qilgan qilish
              </button>
            </div>

            {requests.map(r => (
              <div className="notice-item" key={r.id}>
                <div>
                  <b>Do‘stlik so‘rovi</b>
                  <p>
                    {r.sender
                      ? `${r.sender.display_name} (@${r.sender.username}) sizga so‘rov yubordi.`
                      : "Yangi foydalanuvchi sizga so‘rov yubordi."}
                  </p>
                </div>

                <button
                  className="small-action"
                  onClick={() => acceptRequest(r.id)}
                >
                  <Check/>
                </button>

                <button
                  className="small-action"
                  onClick={() => rejectRequest(r.id)}
                >
                  <X/>
                </button>
              </div>
            ))}

            {notices.map(n => (
              <div
                className={`notice-item ${
                  n.is_read ? "" : "unread"
                }`}
                key={n.id}
              >
                <div>
                  <b>{n.title}</b>
                  <p>{n.body}</p>
                  <small>
                    {new Date(n.created_at).toLocaleString()}
                  </small>
                </div>
              </div>
            ))}

            {!notices.length && !requests.length && (
              <div className="empty-small">
                Bildirishnomalar yo‘q.
              </div>
            )}
          </div>
        </div>
      )}

      {/* CREATE GROUP */}
      {showGroup && (
        <div
          className="modal-backdrop"
          onClick={() => setShowGroup(false)}
        >
          <div
            className="modal group-modal"
            onClick={e => e.stopPropagation()}
          >
            <button
              className="modal-close"
              onClick={() => setShowGroup(false)}
            >
              <X/>
            </button>

            <div className="modal-title">
              <h2>
                <Users size={21}/>
                Yangi guruh
              </h2>
            </div>

            <label>
              Guruh nomi
              <input
                value={groupTitle}
                onChange={e => setGroupTitle(e.target.value)}
                placeholder="Masalan: Do‘stlar"
                maxLength={60}
              />
            </label>

            <label>A'zolarni qo‘shish</label>

            <div className="side-search group-search">
              <Search size={16}/>
              <input
                value={groupSearch}
                onChange={e => searchGroupPeople(e.target.value)}
                placeholder="Username yoki ism..."
              />
            </div>

            {selectedMembers.length > 0 && (
              <div className="selected-count">
                {selectedMembers.length} ta a'zo tanlandi
              </div>
            )}

            <div className="group-candidates">
              {groupCandidates.map(p => (
                <button
                  key={p.id}
                  className={`candidate-item ${
                    selectedMembers.includes(p.id)
                      ? "candidate-selected"
                      : ""
                  }`}
                  onClick={() => toggleGroupMember(p.id)}
                >
                  <div className="avatar">
                    {p.avatar_url ? (
                      <img src={p.avatar_url} alt=""/>
                    ) : (
                      p.display_name?.[0] || "U"
                    )}
                  </div>

                  <span>
                    <b>{p.display_name}</b>
                    <small>@{p.username}</small>
                  </span>

                  {selectedMembers.includes(p.id) ? (
                    <Check size={18}/>
                  ) : (
                    <Plus size={18}/>
                  )}
                </button>
              ))}
            </div>

            <button
              className="primary-btn full"
              onClick={createGroup}
              disabled={!groupTitle.trim()}
            >
              <Plus size={17}/>
              Guruh yaratish
            </button>
          </div>
        </div>
      )}

      {/* GROUP MANAGEMENT */}
      {showGroupManage && activeChat?.type === "group" && (
        <div
          className="modal-backdrop"
          onClick={() => setShowGroupManage(false)}
        >
          <div
            className="modal group-modal"
            onClick={e => e.stopPropagation()}
          >
            <button
              className="modal-close"
              onClick={() => setShowGroupManage(false)}
            >
              <X/>
            </button>

            <h2>
              <Users size={21}/>
              {activeChat.title}
            </h2>

            <p className="muted">
              {groupMembers.length} ta guruh a'zosi
            </p>

            <div className="group-member-list">
              {groupMembers.map(p => (
                <div className="group-member" key={p.id}>
                  <div className="avatar">
                    {p.avatar_url ? (
                      <img src={p.avatar_url} alt=""/>
                    ) : (
                      p.display_name?.[0] || "U"
                    )}
                  </div>

                  <div className="group-member-info">
                    <b>{p.display_name}</b>
                    <small>
                      @{p.username} · {groupRoles[p.id] || "member"}
                    </small>
                  </div>

                  {groupRoles[userId] === "owner" &&
                    p.id !== userId &&
                    groupRoles[p.id] !== "owner" && (
                      <select
                        value={groupRoles[p.id] || "member"}
                        onChange={e =>
                          changeGroupRole(p.id, e.target.value)
                        }
                      >
                        <option value="member">A'zo</option>
                        <option value="moderator">Moderator</option>
                        <option value="admin">Admin</option>
                      </select>
                    )}

                  {canManageGroup &&
                    p.id !== userId &&
                    groupRoles[p.id] !== "owner" && (
                      <button
                        className="small-action danger-action"
                        title="Guruhdan chiqarish"
                        onClick={() => removeGroupMember(p.id)}
                      >
                        <UserMinus size={16}/>
                      </button>
                    )}
                </div>
              ))}
            </div>

            {canManageGroup && (
              <>
                <div className="divider-label">
                  A'zo qo‘shish
                </div>

                <div className="side-search group-search">
                  <Search size={16}/>
                  <input
                    value={groupSearch}
                    onChange={e => searchGroupPeople(e.target.value)}
                    placeholder="Foydalanuvchi qidirish..."
                  />
                </div>

                <div className="group-candidates">
                  {groupCandidates
                    .filter(
                      p => !groupMembers.some(m => m.id === p.id)
                    )
                    .map(p => (
                      <button
                        className="candidate-item"
                        key={p.id}
                        onClick={() => addGroupMember(p.id)}
                      >
                        <div className="avatar">
                          {p.avatar_url ? (
                            <img src={p.avatar_url} alt=""/>
                          ) : (
                            p.display_name?.[0] || "U"
                          )}
                        </div>

                        <span>
                          <b>{p.display_name}</b>
                          <small>@{p.username}</small>
                        </span>

                        <Plus size={18}/>
                      </button>
                    ))}
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* ADMIN DASHBOARD */}
      {showAdmin && me?.is_admin && (
        <div
          className="modal-backdrop"
          onClick={() => setShowAdmin(false)}
        >
          <div
            className="modal admin-modal"
            onClick={e => e.stopPropagation()}
          >
            <button
              className="modal-close"
              onClick={() => setShowAdmin(false)}
            >
              <X/>
            </button>

            <div className="admin-heading">
              <div className="admin-icon">
                <ShieldCheck size={25}/>
              </div>

              <div>
                <h2>NEXORA Admin</h2>
                <p>Platform boshqaruvi</p>
              </div>
            </div>

            <div className="admin-stats">
              <div>
                <Users size={19}/>
                <b>{adminUsers.length}</b>
                <small>Natijalar</small>
              </div>

              <div>
                <Crown size={19}/>
                <b>
                  {adminUsers.filter(p => p.is_premium).length}
                </b>
                <small>Premium</small>
              </div>

              <div>
                <Shield size={19}/>
                <b>
                  {adminUsers.filter(p => p.is_admin).length}
                </b>
                <small>Adminlar</small>
              </div>
            </div>

            <label>Foydalanuvchilarni qidirish</label>

            <div className="side-search admin-search">
              <Search size={17}/>

              <input
                value={adminSearch}
                onChange={e => searchAdminUsers(e.target.value)}
                placeholder="Username yoki ism..."
              />

              <button
                className="tiny-icon"
                onClick={() => searchAdminUsers(adminSearch)}
              >
                <RefreshCw size={15}/>
              </button>
            </div>

            {adminLoading && (
              <div className="admin-loading">
                <Loader2 className="spin"/>
                Qidirilmoqda...
              </div>
            )}

            <div className="admin-user-list">
              {adminUsers.map(p => (
                <div className="admin-user" key={p.id}>
                  <div className="avatar">
                    {p.avatar_url ? (
                      <img src={p.avatar_url} alt=""/>
                    ) : (
                      p.display_name?.[0] || "U"
                    )}
                  </div>

                  <div className="admin-user-info">
                    <b>{p.display_name}</b>
                    <small>@{p.username}</small>
                    <small>
                      {p.is_admin
                        ? "🛡 Admin"
                        : p.is_premium
                          ? "🔰 Premium"
                          : "Oddiy"}
                    </small>
                  </div>

                  {!p.is_admin && (
                    <button
                      className={
                        p.is_premium
                          ? "secondary-btn mini"
                          : "primary-btn mini"
                      }
                      onClick={() =>
                        grantPremium(p.id, !p.is_premium)
                      }
                    >
                      <Crown size={14}/>
                      {p.is_premium ? "Olish" : "Premium"}
                    </button>
                  )}
                </div>
              ))}

              {!adminUsers.length && !adminLoading && (
                <div className="empty-small">
                  Foydalanuvchilar topilmadi. Qidiruvni o‘zgartiring.
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {confirmState && (
        <div
          className="modal-backdrop"
          onClick={() => setConfirmState(null)}
        >
          <div
            className="modal confirm-modal"
            onClick={e => e.stopPropagation()}
          >
            <button
              className="modal-close"
              onClick={() => setConfirmState(null)}
            >
              <X/>
            </button>
            <h2>{confirmState.title}</h2>
            <p className="muted">{confirmState.message}</p>
            <div className="confirm-actions">
              <button
                type="button"
                className="secondary-btn"
                onClick={() => setConfirmState(null)}
              >
                Bekor qilish
              </button>
              <button
                type="button"
                className="primary-btn danger-btn"
                onClick={async () => {
                  const action = confirmState.onConfirm;
                  setConfirmState(null);
                  await action();
                }}
              >
                {confirmState.confirmLabel || "Tasdiqlash"}
              </button>
            </div>
          </div>
        </div>
      )}

      {lightbox && (
        <div
          className="lightbox"
          onClick={() => setLightbox("")}
        >
          <button type="button" aria-label="Yopish">
            <X/>
          </button>
          <img
            src={lightbox}
            alt="Media"
            onClick={e => e.stopPropagation()}
          />
        </div>
      )}
    </main>
  );
}
