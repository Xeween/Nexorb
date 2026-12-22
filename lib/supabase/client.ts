import { createClient } from "@supabase/supabase-js";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

type AnyRecord = Record<string, any>;

type ListenerEntry = {
  event: string;
  table?: string;
  filter?: string;
  callback: (payload: AnyRecord) => void;
};

type MockStore = {
  authUsers: Array<{ id: string; email: string; password: string }>;
  profiles: AnyRecord[];
  conversations: AnyRecord[];
  conversation_members: AnyRecord[];
  messages: AnyRecord[];
  friends: AnyRecord[];
  friend_requests: AnyRecord[];
  notifications: AnyRecord[];
  sessionUserId: string | null;
};

const STORAGE_KEY = "nexora_mock_supabase_v1";

function createId() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return "id-" + Math.random().toString(36).slice(2) + "-" + Date.now();
}

function createInitialStore(): MockStore {
  return {
    authUsers: [],
    profiles: [],
    conversations: [],
    conversation_members: [],
    messages: [],
    friends: [],
    friend_requests: [],
    notifications: [],
    sessionUserId: null,
  };
}

function createMockSupabase() {
  const isBrowser = typeof window !== "undefined";
  let memoryStore: MockStore = createInitialStore();
  const blobUrls = new Map<string, string>();
  const authListeners = new Set<(event: string, session: AnyRecord | null) => void>();
  const channelListeners = new Map<string, ListenerEntry[]>();

  const loadStore = (): MockStore => {
    if (!isBrowser) return memoryStore;
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        memoryStore = { ...createInitialStore(), ...parsed };
      }
    } catch {
      // Fallback to in-memory store if storage is unavailable.
    }
    return memoryStore;
  };

  const saveStore = (store: MockStore) => {
    memoryStore = store;
    if (!isBrowser) return;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
    } catch {
      // Ignore storage quota or access errors.
    }
  };

  const makeSession = (store: MockStore) => {
    if (!store.sessionUserId) return null;
    const authUser = store.authUsers.find((u) => u.id === store.sessionUserId);
    if (!authUser) return null;
    const profile = store.profiles.find((p) => p.id === authUser.id);
    return {
      access_token: "mock-access-token-" + authUser.id,
      refresh_token: "mock-refresh-token-" + authUser.id,
      token_type: "bearer",
      expires_in: 3600,
      user: {
        id: authUser.id,
        email: authUser.email,
        user_metadata: {
          username: profile?.username || authUser.email.split("@")[0],
          display_name: profile?.display_name || authUser.email.split("@")[0],
        },
      },
    };
  };

  const emitAuth = (event: string, session: AnyRecord | null) => {
    authListeners.forEach((cb) => {
      try {
        cb(event, session);
      } catch {
        // Ignore subscriber errors.
      }
    });
  };

  const matchesFilter = (row: AnyRecord, filter?: string) => {
    if (!filter) return true;
    const eqIndex = filter.indexOf("=eq.");
    if (eqIndex === -1) return true;
    const field = filter.slice(0, eqIndex);
    const val = filter.slice(eqIndex + 4);
    return String(row[field]) === val;
  };

  const emitChange = (table: string, event: "INSERT" | "UPDATE" | "DELETE", row: AnyRecord) => {
    channelListeners.forEach((entries) => {
      entries.forEach((entry) => {
        if (entry.table && entry.table !== table) return;
        if (entry.event !== "*" && entry.event !== event) return;
        if (!matchesFilter(row, entry.filter)) return;
        setTimeout(() => {
          try {
            entry.callback({ eventType: event, table, new: row, old: row });
          } catch {
            // Ignore channel callback errors.
          }
        }, 0);
      });
    });
  };

  const getTable = (store: MockStore, table: string): AnyRecord[] => {
    const key = table as keyof MockStore;
    if (!Array.isArray(store[key])) return [];
    return store[key] as AnyRecord[];
  };

  const parseOrFilter = (expr: string, row: AnyRecord) => {
    return expr.split(",").some((part) => {
      const m = part.trim().match(/^([^.]+)\.ilike\.%?(.*?)%?$/i);
      if (m) {
        const [, field, needle] = m;
        return String(row[field] ?? "").toLowerCase().includes(needle.toLowerCase());
      }
      const eq = part.trim().match(/^([^.]+)\.eq\.(.+)$/i);
      if (eq) {
        const [, field, val] = eq;
        return String(row[field] ?? "") === val;
      }
      return false;
    });
  };

  const createQueryBuilder = (table: string) => {
    let op: "select" | "insert" | "update" | "delete" = "select";
    let payload: AnyRecord | AnyRecord[] | null = null;
    const predicates: Array<(row: AnyRecord) => boolean> = [];
    let orderBy: { column: string; ascending: boolean } | null = null;
    let limitCount: number | null = null;
    let mode: "many" | "single" | "maybeSingle" = "many";

    const execute = () => {
      const store = loadStore();
      const rows = getTable(store, table);

      if (op === "insert") {
        const items = Array.isArray(payload) ? payload : payload ? [payload] : [];
        const inserted: AnyRecord[] = [];
        for (const item of items) {
          if (table === "friend_requests") {
            if (item.sender_id === item.receiver_id) {
              return { data: null, error: { message: "O‘zingizga do‘stlik so‘rovi yubora olmaysiz." } };
            }
            const alreadyFriends = store.friends.some(
              (f) => f.user_id === item.sender_id && f.friend_id === item.receiver_id
            );
            if (alreadyFriends) {
              return { data: null, error: { message: "Bu foydalanuvchi allaqachon do‘stingiz." } };
            }
            const dup = store.friend_requests.some(
              (r) =>
                r.status === "pending" &&
                ((r.sender_id === item.sender_id && r.receiver_id === item.receiver_id) ||
                  (r.sender_id === item.receiver_id && r.receiver_id === item.sender_id))
            );
            if (dup) {
              return { data: null, error: { message: "Do‘stlik so‘rovi allaqachon yuborilgan." } };
            }
          }

          const row: AnyRecord = {
            id: item.id || createId(),
            created_at: item.created_at || new Date().toISOString(),
            ...item,
          };
          if (table === "messages") {
            row.edited_at = row.edited_at ?? null;
            row.deleted_at = row.deleted_at ?? null;
          }
          rows.push(row);
          emitChange(table, "INSERT", row);
          inserted.push(row);

          if (table === "friend_requests" && row.receiver_id) {
            const sender = store.profiles.find((p) => p.id === row.sender_id);
            const notice: AnyRecord = {
              id: createId(),
              user_id: row.receiver_id,
              type: "friend_request",
              title: "Yangi do‘stlik so‘rovi",
              body: `${sender?.display_name || "Foydalanuvchi"} sizga do‘stlik so‘rovi yubordi.`,
              is_read: false,
              created_at: new Date().toISOString(),
              data: { request_id: row.id, sender_id: row.sender_id },
            };
            store.notifications.push(notice);
            emitChange("notifications", "INSERT", notice);
          }
        }
        saveStore(store);
        if (mode === "single") {
          return { data: inserted[0] ?? null, error: inserted[0] ? null : { message: "Insert failed" } };
        }
        if (mode === "maybeSingle") {
          return { data: inserted[0] ?? null, error: null };
        }
        return { data: inserted, error: null };
      }

      if (op === "update") {
        const updated: AnyRecord[] = [];
        for (let i = 0; i < rows.length; i++) {
          if (predicates.every((fn) => fn(rows[i]))) {
            rows[i] = { ...rows[i], ...(payload as AnyRecord) };
            updated.push(rows[i]);
            emitChange(table, "UPDATE", rows[i]);
          }
        }
        saveStore(store);
        if (mode === "single") {
          return updated[0]
            ? { data: updated[0], error: null }
            : { data: null, error: { message: "Record not found" } };
        }
        if (mode === "maybeSingle") {
          return { data: updated[0] ?? null, error: null };
        }
        return { data: updated, error: null };
      }

      if (op === "delete") {
        const kept: AnyRecord[] = [];
        const removed: AnyRecord[] = [];
        for (const row of rows) {
          if (predicates.every((fn) => fn(row))) {
            removed.push(row);
            emitChange(table, "DELETE", row);
          } else {
            kept.push(row);
          }
        }
        (store as AnyRecord)[table] = kept;
        saveStore(store);
        return { data: removed, error: null };
      }

      let result = rows.filter((row) => predicates.every((fn) => fn(row)));
      if (orderBy) {
        const { column, ascending } = orderBy;
        result = [...result].sort((a, b) => {
          const av = a[column] ?? "";
          const bv = b[column] ?? "";
          if (av < bv) return ascending ? -1 : 1;
          if (av > bv) return ascending ? 1 : -1;
          return 0;
        });
      }
      if (limitCount !== null) {
        result = result.slice(0, limitCount);
      }

      if (mode === "single") {
        return result[0]
          ? { data: result[0], error: null }
          : { data: null, error: { message: "Row not found" } };
      }
      if (mode === "maybeSingle") {
        return { data: result[0] ?? null, error: null };
      }
      return { data: result, error: null };
    };

    const builder: AnyRecord = {
      select() {
        return builder;
      },
      insert(data: AnyRecord | AnyRecord[]) {
        op = "insert";
        payload = data;
        return builder;
      },
      update(data: AnyRecord) {
        op = "update";
        payload = data;
        return builder;
      },
      delete() {
        op = "delete";
        return builder;
      },
      eq(column: string, value: any) {
        predicates.push((row) => row[column] === value);
        return builder;
      },
      neq(column: string, value: any) {
        predicates.push((row) => row[column] !== value);
        return builder;
      },
      in(column: string, values: any[]) {
        const set = new Set(values);
        predicates.push((row) => set.has(row[column]));
        return builder;
      },
      is(column: string, value: any) {
        predicates.push((row) => (value === null ? row[column] == null : row[column] === value));
        return builder;
      },
      lt(column: string, value: any) {
        predicates.push((row) => (row[column] ?? "") < value);
        return builder;
      },
      or(expr: string) {
        predicates.push((row) => parseOrFilter(expr, row));
        return builder;
      },
      order(column: string, opts?: { ascending?: boolean }) {
        orderBy = { column, ascending: opts?.ascending !== false };
        return builder;
      },
      limit(count: number) {
        limitCount = count;
        return builder;
      },
      single() {
        mode = "single";
        return builder;
      },
      maybeSingle() {
        mode = "maybeSingle";
        return builder;
      },
      then(resolve: any, reject: any) {
        return Promise.resolve(execute()).then(resolve, reject);
      },
      catch(reject: any) {
        return Promise.resolve(execute()).catch(reject);
      },
      finally(cb: any) {
        return Promise.resolve(execute()).finally(cb);
      },
    };

    return builder;
  };

  return {
    auth: {
      async getSession() {
        const store = loadStore();
        return { data: { session: makeSession(store) }, error: null };
      },
      onAuthStateChange(cb: (event: string, session: AnyRecord | null) => void) {
        authListeners.add(cb);
        return {
          data: {
            subscription: {
              unsubscribe: () => {
                authListeners.delete(cb);
              },
            },
          },
        };
      },
      async signUp({ email, password, options }: AnyRecord) {
        const store = loadStore();
        const normalized = String(email).trim().toLowerCase();
        if (store.authUsers.some((u) => u.email === normalized)) {
          return { data: { user: null, session: null }, error: { message: "Bu email allaqachon ro‘yxatdan o‘tgan." } };
        }
        const username = String(options?.data?.username || normalized.split("@")[0]).trim().toLowerCase();
        if (store.profiles.some((p) => String(p.username || "").toLowerCase() === username)) {
          return { data: { user: null, session: null }, error: { message: "Bu username band. Boshqa username tanlang." } };
        }
        const id = createId();
        store.authUsers.push({ id, email: normalized, password: String(password) });
        const displayName = options?.data?.display_name || username;
        store.profiles.push({
          id,
          username,
          display_name: displayName,
          avatar_url: null,
          bio: null,
          is_admin: store.authUsers.length === 1,
          is_premium: false,
          name_color: "#a78bfa",
          profile_color: "#171324",
          banner_url: null,
          theme_settings: {},
          created_at: new Date().toISOString(),
        });
        store.sessionUserId = id;
        saveStore(store);
        const session = makeSession(store);
        emitAuth("SIGNED_IN", session);
        return { data: { user: session?.user ?? null, session }, error: null };
      },
      async signInWithPassword({ email, password }: AnyRecord) {
        const store = loadStore();
        const normalized = String(email).trim().toLowerCase();
        const authUser = store.authUsers.find((u) => u.email === normalized && u.password === String(password));
        if (!authUser) {
          return { data: { user: null, session: null }, error: { message: "Invalid login credentials" } };
        }
        store.sessionUserId = authUser.id;
        saveStore(store);
        const session = makeSession(store);
        emitAuth("SIGNED_IN", session);
        return { data: { user: session?.user ?? null, session }, error: null };
      },
      async signOut() {
        const store = loadStore();
        store.sessionUserId = null;
        saveStore(store);
        emitAuth("SIGNED_OUT", null);
        return { error: null };
      },
    },
    from: createQueryBuilder,
    async rpc(name: string, args: AnyRecord = {}) {
      const store = loadStore();
      const meId = store.sessionUserId;
      if (!meId) return { data: null, error: { message: "Not authenticated" } };

      switch (name) {
        case "create_direct_conversation": {
          const otherId = args.other_user_id;
          if (!otherId || otherId === meId) {
            return { data: null, error: { message: "O‘zingiz bilan shaxsiy chat ochib bo‘lmaydi." } };
          }
          const existing = store.conversations.find((c) => {
            if (c.type !== "direct") return false;
            const members = store.conversation_members
              .filter((m) => m.conversation_id === c.id)
              .map((m) => m.user_id);
            return members.includes(meId) && members.includes(otherId);
          });
          if (existing) return { data: existing.id, error: null };
          const convId = createId();
          store.conversations.push({
            id: convId,
            type: "direct",
            title: null,
            created_by: meId,
            created_at: new Date().toISOString(),
          });
          store.conversation_members.push(
            { id: createId(), conversation_id: convId, user_id: meId, role: "member" },
            { id: createId(), conversation_id: convId, user_id: otherId, role: "member" }
          );
          saveStore(store);
          return { data: convId, error: null };
        }
        case "accept_friend_request": {
          const req = store.friend_requests.find(
            (r) => r.id === args.request_id && r.receiver_id === meId && r.status === "pending"
          );
          if (!req) return { data: null, error: { message: "So‘rov topilmadi." } };
          req.status = "accepted";
          if (!store.friends.some((f) => f.user_id === req.sender_id && f.friend_id === req.receiver_id)) {
            store.friends.push({ id: createId(), user_id: req.sender_id, friend_id: req.receiver_id });
          }
          if (!store.friends.some((f) => f.user_id === req.receiver_id && f.friend_id === req.sender_id)) {
            store.friends.push({ id: createId(), user_id: req.receiver_id, friend_id: req.sender_id });
          }
          saveStore(store);
          emitChange("friend_requests", "UPDATE", req);
          return { data: true, error: null };
        }
        case "reject_friend_request": {
          const req = store.friend_requests.find(
            (r) => r.id === args.request_id && r.receiver_id === meId && r.status === "pending"
          );
          if (!req) return { data: null, error: { message: "So‘rov topilmadi." } };
          req.status = "rejected";
          saveStore(store);
          emitChange("friend_requests", "UPDATE", req);
          return { data: true, error: null };
        }
        case "create_group": {
          const convId = createId();
          store.conversations.push({
            id: convId,
            type: "group",
            title: String(args.group_title || "Guruh").trim() || "Guruh",
            created_by: meId,
            created_at: new Date().toISOString(),
          });
          store.conversation_members.push({
            id: createId(),
            conversation_id: convId,
            user_id: meId,
            role: "owner",
          });
          const members = [...new Set<string>(Array.isArray(args.member_ids) ? args.member_ids : [])];
          for (const uid of members) {
            if (!uid || uid === meId) continue;
            store.conversation_members.push({
              id: createId(),
              conversation_id: convId,
              user_id: uid,
              role: "member",
            });
          }
          saveStore(store);
          return { data: convId, error: null };
        }
        case "add_group_member": {
          const actor = store.conversation_members.find(
            (m) => m.conversation_id === args.target_group_id && m.user_id === meId
          );
          if (!actor || !["owner", "admin", "moderator"].includes(actor.role)) {
            return { data: null, error: { message: "A'zo qo‘shish uchun ruxsat yo‘q." } };
          }
          const exists = store.conversation_members.some(
            (m) => m.conversation_id === args.target_group_id && m.user_id === args.target_user_id
          );
          if (!exists) {
            store.conversation_members.push({
              id: createId(),
              conversation_id: args.target_group_id,
              user_id: args.target_user_id,
              role: "member",
            });
            saveStore(store);
          }
          return { data: true, error: null };
        }
        case "remove_group_member": {
          const actor = store.conversation_members.find(
            (m) => m.conversation_id === args.target_group_id && m.user_id === meId
          );
          const target = store.conversation_members.find(
            (m) => m.conversation_id === args.target_group_id && m.user_id === args.target_user_id
          );
          if (!target) return { data: null, error: { message: "A'zo topilmadi." } };
          if (target.role === "owner") {
            return { data: null, error: { message: "Guruh egasini chiqarib bo‘lmaydi." } };
          }
          if (!actor || !["owner", "admin", "moderator"].includes(actor.role)) {
            return { data: null, error: { message: "A'zoni chiqarish uchun ruxsat yo‘q." } };
          }
          store.conversation_members = store.conversation_members.filter(
            (m) => !(m.conversation_id === args.target_group_id && m.user_id === args.target_user_id)
          );
          saveStore(store);
          return { data: true, error: null };
        }
        case "set_group_member_role": {
          const actor = store.conversation_members.find(
            (m) => m.conversation_id === args.target_group_id && m.user_id === meId
          );
          if (!actor || actor.role !== "owner") {
            return { data: null, error: { message: "Rolni faqat guruh egasi o‘zgartira oladi." } };
          }
          const member = store.conversation_members.find(
            (m) => m.conversation_id === args.target_group_id && m.user_id === args.target_user_id
          );
          if (member && member.role !== "owner" && ["member", "moderator", "admin"].includes(args.new_role)) {
            member.role = args.new_role;
            saveStore(store);
          }
          return { data: true, error: null };
        }
        case "set_user_premium": {
          const meProfile = store.profiles.find((p) => p.id === meId);
          if (!meProfile?.is_admin) {
            return { data: null, error: { message: "Admin ruxsati talab qilinadi." } };
          }
          const profile = store.profiles.find((p) => p.id === args.target_user_id);
          if (profile) {
            profile.is_premium = !!args.premium_enabled;
            saveStore(store);
          }
          return { data: true, error: null };
        }
        case "admin_search_users": {
          const meProfile = store.profiles.find((p) => p.id === meId);
          if (!meProfile?.is_admin) {
            return { data: null, error: { message: "Admin ruxsati talab qilinadi." } };
          }
          const q = String(args.search_text || "").toLowerCase();
          const results = store.profiles.filter(
            (p) =>
              !q ||
              String(p.username || "").toLowerCase().includes(q) ||
              String(p.display_name || "").toLowerCase().includes(q)
          );
          return { data: results.slice(0, 50), error: null };
        }
        default:
          return { data: null, error: null };
      }
    },
    channel(name: string) {
      const entries: ListenerEntry[] = [];
      channelListeners.set(name, entries);
      const ch = {
        _name: name,
        _entries: entries,
        on(_type: string, opts: AnyRecord, callback: (payload: AnyRecord) => void) {
          entries.push({
            event: opts?.event || "*",
            table: opts?.table,
            filter: opts?.filter,
            callback,
          });
          return ch;
        },
        subscribe() {
          return ch;
        },
      };
      return ch;
    },
    removeChannel(channel: AnyRecord) {
      if (channel?._name && channelListeners.get(channel._name) === channel._entries) {
        channelListeners.delete(channel._name);
      }
    },
    storage: {
      from(bucket: string) {
        const audioStorageKey = "nexora_mock_audio_v1";
        const readAudioMap = (): Record<string, string> => {
          if (!isBrowser) return {};
          try {
            const raw = window.localStorage.getItem(audioStorageKey);
            return raw ? JSON.parse(raw) : {};
          } catch {
            return {};
          }
        };
        const saveAudioUrl = (key: string, dataUrl: string) => {
          if (!isBrowser) return;
          try {
            const map = readAudioMap();
            map[key] = dataUrl;
            window.localStorage.setItem(audioStorageKey, JSON.stringify(map));
          } catch {
            // Ignore quota errors; in-memory URL remains available.
          }
        };
        const getStoredUrl = (key: string) => {
          return blobUrls.get(key) || readAudioMap()[key] || "";
        };

        return {
          async upload(path: string, file: File) {
            const key = `${bucket}/${path}`;
            if (isBrowser && file) {
              const objectUrl = URL.createObjectURL(file);
              blobUrls.set(key, objectUrl);

              if (file.type.startsWith("audio/") && file.size <= 1_500_000) {
                try {
                  const dataUrl = await new Promise<string>((resolve, reject) => {
                    const reader = new FileReader();
                    reader.onload = () => resolve(String(reader.result || ""));
                    reader.onerror = () => reject(reader.error);
                    reader.readAsDataURL(file);
                  });
                  if (dataUrl) {
                    blobUrls.set(key, dataUrl);
                    saveAudioUrl(key, dataUrl);
                  }
                } catch {
                  // Keep object URL fallback.
                }
              }
            }
            return { data: { path }, error: null };
          },
          async createSignedUrl(path: string) {
            const key = `${bucket}/${path}`;
            return { data: { signedUrl: getStoredUrl(key) }, error: null };
          },
          getPublicUrl(path: string) {
            const key = `${bucket}/${path}`;
            return { data: { publicUrl: getStoredUrl(key) } };
          },
        };
      },
    },
  };
}

const useMock = !supabaseUrl || !supabaseKey;

if (useMock && typeof window !== "undefined") {
  console.warn(
    "[AI Studio] Supabase env vars not configured — running with local mock Supabase client."
  );
}

export const supabase: ReturnType<typeof createClient<any>> = useMock
  ? (createMockSupabase() as unknown as ReturnType<typeof createClient<any>>)
  : createClient(supabaseUrl, supabaseKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    });
